"""Prepara una APK firmada para el PC y la tablet del propietario."""

import argparse
from datetime import datetime, timedelta, timezone
import ipaddress
import json
import os
from pathlib import Path
import re
import secrets
import shutil
import subprocess
import sys
from tempfile import TemporaryDirectory
from urllib.parse import urlsplit
from zipfile import ZIP_DEFLATED, ZipFile

from cryptography import x509
from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import rsa
from cryptography.x509.oid import NameOID

from empaquetar_estudio import ASSETS
from servir_tablet import PACKAGE, PAIRING, private_address


ROOT = Path(__file__).resolve().parents[1]
APK = ROOT / "publicacion" / "opofuente-tablet.apk"
PUBLIC_APK = ROOT / "publicacion" / "testario-publico.apk"
PUBLIC_AAB = ROOT / "publicacion" / "testario-publico.aab"
PUBLIC_PACKAGE = "es.testario.app"
PRIVATE_PACKAGE = "es.opofuente.tablet"
PUBLIC_MANIFEST = ROOT / "android" / "AndroidManifest.publico.xml"
PUBLIC_SOURCE = ROOT / "android" / "publico" / "MainActivity.java"
PUBLIC_RES = ROOT / "android" / "res-publico"
MAX_PUBLIC_APK_MB = 200.0


def validate_public_package(package):
    if not re.fullmatch(r"[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*)+", package or ""):
        raise ValueError("El paquete público no tiene un formato válido.")
    if package == PRIVATE_PACKAGE or "opofuente" in package:
        raise ValueError("El paquete público debe ser distinto del privado.")
    return package


def validate_update_url(url):
    if not url:
        return ""
    parsed = urlsplit(url)
    host = parsed.hostname or ""
    if parsed.scheme != "https" or not host or parsed.username or parsed.password:
        raise ValueError("La URL de actualizaciones debe ser HTTPS pública y sin credenciales.")
    if host.endswith((".ts.net", ".local", ".home", ".lan", ".internal")):
        raise ValueError("La URL de actualizaciones no puede ser una dirección privada.")
    try:
        address = ipaddress.ip_address(host)
    except ValueError:
        address = None
    if address is not None and (not address.is_global or private_address(host)):
        raise ValueError("La URL de actualizaciones no puede ser una dirección privada.")
    return url


def public_manifest(package, version_code, version_name, with_network):
    text = PUBLIC_MANIFEST.read_text(encoding="utf-8")
    text = re.sub(r'package="[^"]+"', f'package="{package}"', text, count=1)
    text = re.sub(r'android:versionCode="[^"]+"', f'android:versionCode="{version_code}"', text, count=1)
    text = re.sub(r'android:versionName="[^"]+"', f'android:versionName="{version_name}"', text, count=1)
    if not with_network:
        text = "\n".join(line for line in text.splitlines()
                         if "android.permission.INTERNET" not in line
                         and "android.permission.ACCESS_NETWORK_STATE" not in line) + "\n"
    return text


def resolve_public_source(explicit):
    candidates = [explicit] if explicit else [ROOT / "publicacion" / "web", ROOT / "app"]
    for candidate in candidates:
        if candidate and candidate.is_dir():
            if (candidate / "estudio.html").is_file() and (candidate / "estudio-datos" / "indice.json").is_file():
                return candidate
            if explicit:
                raise ValueError("El origen público debe contener estudio.html y estudio-datos/indice.json.")
    raise ValueError("No se encontró el origen público (publicacion/web o app).")


def bundletool_candidates(directory):
    directory = Path(directory)
    if not directory.is_dir():
        return []
    found = set(directory.glob("bundletool-all-*.jar")) | set(directory.glob("**/bundletool-all-*.jar"))
    return sorted(found)


def bundletool_version_key(path):
    match = re.search(r"(\d+(?:\.\d+)+)", Path(path).name)
    return tuple(int(part) for part in match.group(1).split(".")) if match else ()


def latest_bundletool_jar(paths):
    jars = [Path(path) for path in paths]
    return max(jars, key=bundletool_version_key) if jars else None


def find_bundletool(home=None, sdk=None):
    profile = Path(home).expanduser() if home else Path.home()
    bases = [profile / ".android" / "bundletool"]
    if sdk:
        bases.append(Path(sdk) / "cmdline-tools")
    return latest_bundletool_jar([jar for base in bases for jar in bundletool_candidates(base)])


def base_module_entry(name):
    if name == "AndroidManifest.xml":
        return "manifest/AndroidManifest.xml"
    if name == "resources.pb" or name.startswith(("res/", "assets/", "lib/")):
        return name
    return "root/" + name


def build_base_module(proto_apk, dex_files, output):
    with ZipFile(proto_apk) as archive, ZipFile(output, "w", compression=ZIP_DEFLATED) as module:
        for name in archive.namelist():
            if not name.endswith("/"):
                module.writestr(base_module_entry(name), archive.read(name))
        for dex in dex_files:
            module.write(dex, "dex/" + Path(dex).name)
    return output


def signing_alias_from_keytool(output):
    for line in (output or "").splitlines():
        if "PrivateKeyEntry" in line:
            alias = line.split(",", 1)[0].strip()
            if alias:
                return alias
    return None


def prepare_pairing():
    PAIRING.mkdir(parents=True, exist_ok=True)
    config = PAIRING / "conexion.json"
    cert = PAIRING / "servidor.pem"
    key = PAIRING / "clave.pem"
    if not any(path.exists() for path in (config, cert, key)):
        secret = rsa.generate_private_key(public_exponent=65537, key_size=2048)
        name = x509.Name([x509.NameAttribute(NameOID.COMMON_NAME, "Opofuente en casa")])
        now = datetime.now(timezone.utc)
        certificate = (x509.CertificateBuilder().subject_name(name).issuer_name(name).public_key(secret.public_key())
                       .serial_number(x509.random_serial_number()).not_valid_before(now - timedelta(days=1))
                       .not_valid_after(now + timedelta(days=3650)).sign(secret, hashes.SHA256()))
        key.write_bytes(secret.private_bytes(serialization.Encoding.PEM, serialization.PrivateFormat.PKCS8,
                                             serialization.NoEncryption()))
        cert.write_bytes(certificate.public_bytes(serialization.Encoding.PEM))
        config.write_text(json.dumps({"token": secrets.token_urlsafe(32), "discovery": secrets.token_hex(16)}),
                          encoding="utf-8")
    return json.loads(config.read_text(encoding="utf-8"))


def build(host, verify_webview=False):
    config = {**prepare_pairing(), "host": host}
    sdk = Path(os.environ["ANDROID_HOME"])
    jdk = Path(os.environ["JAVA_HOME"])
    build_tools = sdk / "build-tools" / "35.0.0"
    android_jar = sdk / "platforms" / "android-35" / "android.jar"

    def run(*command):
        subprocess.run([str(part) for part in command], check=True)

    signing_key = PAIRING / "tablet.p12"
    password = PAIRING / "firma.txt"
    if not signing_key.exists():
        if not password.exists():
            password.write_text(secrets.token_hex(24), encoding="ascii")
        run(jdk / "bin/keytool.exe", "-genkeypair", "-keystore", signing_key, "-storetype", "PKCS12",
            "-storepass:file", password, "-alias", "opofuente", "-keyalg", "RSA", "-keysize", "2048",
            "-validity", "10000", "-dname", "CN=Opofuente Tablet")

    with TemporaryDirectory(prefix="opofuente-apk-") as temporary:
        stage = Path(temporary)
        web = stage / "assets" / "web"
        web.mkdir(parents=True)
        (web.parent / "conexion.json").write_text(json.dumps(config), encoding="utf-8")
        shutil.copy(PAIRING / "servidor.pem", web.parent)
        with ZipFile(PACKAGE) as edition:
            for name in (*ASSETS, "estudio-datos/indice.json"):
                target = web / name
                target.parent.mkdir(parents=True, exist_ok=True)
                target.write_bytes(edition.read(name))
        icon = stage / "res/mipmap-xxhdpi/ic_launcher.png"
        icon.parent.mkdir(parents=True)
        shutil.copy(web / "estudio-icon-192.png", icon)
        manifest = ROOT / "android" / "AndroidManifest.xml"
        source = ROOT / "android" / "MainActivity.java"
        if verify_webview:
            manifest = stage / "AndroidManifest.xml"
            manifest.write_text((ROOT / "android" / "AndroidManifest.xml").read_text(encoding="utf-8")
                                .replace('android:allowBackup="false"', 'android:allowBackup="false" android:debuggable="true"'),
                                encoding="utf-8")
        run(build_tools / "aapt2.exe", "compile", "--dir", stage / "res", "-o", stage / "res.zip")
        resources = stage / "resources.apk"
        run(build_tools / "aapt2.exe", "link", "-o", resources, "-I", android_jar,
            "--manifest", manifest, "-A", web.parent, stage / "res.zip")
        classes = stage / "classes"
        classes.mkdir()
        run(jdk / "bin/javac.exe", "--release", "8", "-encoding", "UTF-8", "-cp", android_jar, "-d", classes, source)
        run(build_tools / "d8.bat", "--lib", android_jar, "--min-api", "26", "--output", stage,
            *sorted(classes.rglob("*.class")))
        unsigned = stage / "unsigned.apk"
        with ZipFile(resources) as archive, ZipFile(unsigned, "w") as output:
            for entry in archive.infolist():
                output.writestr(entry.filename, archive.read(entry), compress_type=entry.compress_type)
            output.write(stage / "classes.dex", "classes.dex")
        aligned = stage / "aligned.apk"
        run(build_tools / "zipalign.exe", "-f", "4", unsigned, aligned)
        target = stage / "signed.apk"
        run(build_tools / "apksigner.bat", "sign", "--ks", signing_key, "--ks-pass", f"file:{password}",
            "--out", target, aligned)
        run(build_tools / "apksigner.bat", "verify", target)
        shutil.copy(target, APK)
    print(APK)


def build_public(package=PUBLIC_PACKAGE, version_name="1.0.0", version_code=21,
                 update_url="", origin=None):
    package = validate_public_package(package)
    update_url = validate_update_url(update_url)
    if not isinstance(version_code, int) or version_code <= 20:
        raise ValueError("El código de versión público debe ser mayor que 20.")
    if not version_name or not re.fullmatch(r"[0-9A-Za-z][0-9A-Za-z._-]*", version_name):
        raise ValueError("El nombre de versión público no es válido.")
    source_dir = resolve_public_source(origin)
    sdk = Path(os.environ["ANDROID_HOME"])
    jdk = Path(os.environ["JAVA_HOME"])
    build_tools = sdk / "build-tools" / "35.0.0"
    android_jar = sdk / "platforms" / "android-35" / "android.jar"

    def run(*command):
        subprocess.run([str(part) for part in command], check=True)

    def run_capture(*command):
        return subprocess.run([str(part) for part in command], check=True, capture_output=True,
                              text=True, encoding="utf-8", errors="replace").stdout

    bundle_generated = False
    with TemporaryDirectory(prefix="testario-publico-") as temporary:
        stage = Path(temporary)
        assets = stage / "assets"
        web = assets / "web"
        assets.mkdir(parents=True)
        shutil.copytree(source_dir, web)
        (assets / "publico.json").write_text(json.dumps({"url": update_url}), encoding="utf-8")
        res = stage / "res"
        shutil.copytree(PUBLIC_RES, res)
        legacy_source = next((source_dir / name for name in (
            "estudio-icon-maskable-512.png", "estudio-icon-maskable-192.png",
            "estudio-icon-512.png", "estudio-icon-192.png") if (source_dir / name).is_file()), None)
        if legacy_source is None:
            raise ValueError("El origen público no trae un icono de Testario.")
        foreground = res / "drawable-nodpi" / "ic_launcher_foreground.png"
        if not foreground.is_file():
            foreground.parent.mkdir(parents=True, exist_ok=True)
            shutil.copy(legacy_source, foreground)
        legacy = res / "mipmap-xxhdpi" / "ic_launcher.png"
        legacy.parent.mkdir(parents=True, exist_ok=True)
        shutil.copy(legacy_source, legacy)
        manifest = stage / "AndroidManifest.xml"
        manifest.write_text(public_manifest(package, version_code, version_name, bool(update_url)),
                            encoding="utf-8")
        run(build_tools / "aapt2.exe", "compile", "--dir", res, "-o", stage / "res.zip")
        resources = stage / "resources.apk"
        run(build_tools / "aapt2.exe", "link", "-o", resources, "-I", android_jar,
            "--manifest", manifest, "-A", assets, stage / "res.zip")
        # En aapt2 35 la entrada para bundletool es --proto-format (sin --output-format).
        proto_resources = stage / "resources-proto.apk"
        run(build_tools / "aapt2.exe", "link", "--proto-format", "-o", proto_resources, "-I", android_jar,
            "--manifest", manifest, "-A", assets, stage / "res.zip")
        classes = stage / "classes"
        classes.mkdir()
        java_source = stage / "java" / "MainActivity.java"
        java_source.parent.mkdir(parents=True, exist_ok=True)
        java_source.write_text(
            re.sub(r"^package [^;]+;", f"package {package};",
                   PUBLIC_SOURCE.read_text(encoding="utf-8"), count=1, flags=re.M),
            encoding="utf-8")
        run(jdk / "bin/javac.exe", "--release", "8", "-encoding", "UTF-8", "-cp", android_jar,
            "-d", classes, java_source)
        run(build_tools / "d8.bat", "--lib", android_jar, "--min-api", "26", "--output", stage,
            *sorted(classes.rglob("*.class")))
        unsigned = stage / "unsigned.apk"
        with ZipFile(resources) as archive, ZipFile(unsigned, "w") as output:
            for entry in archive.infolist():
                output.writestr(entry.filename, archive.read(entry), compress_type=entry.compress_type)
            output.write(stage / "classes.dex", "classes.dex")
        aligned = stage / "aligned.apk"
        run(build_tools / "zipalign.exe", "-f", "4", unsigned, aligned)
        signing_key = PAIRING / "tablet.p12"
        password = PAIRING / "firma.txt"
        debug_signing = not (signing_key.is_file() and password.is_file())
        if debug_signing:
            print("AVISO: no se encontró la clave de firma en el perfil local. "
                  "Se firma con una clave de depuración temporal. NO APTO PARA TIENDA.", file=sys.stderr)
            signing_key = stage / "depuracion.p12"
            password = stage / "depuracion.txt"
            password.write_text(secrets.token_hex(24), encoding="ascii")
            run(jdk / "bin/keytool.exe", "-genkeypair", "-keystore", signing_key, "-storetype", "PKCS12",
                "-storepass:file", password, "-alias", "testario", "-keyalg", "RSA", "-keysize", "2048",
                "-validity", "10000", "-dname", "CN=Testario")
        target = stage / "signed.apk"
        run(build_tools / "apksigner.bat", "sign", "--ks", signing_key, "--ks-pass", f"file:{password}",
            "--out", target, aligned)
        run(build_tools / "apksigner.bat", "verify", target)
        PUBLIC_APK.parent.mkdir(parents=True, exist_ok=True)
        shutil.copy(target, PUBLIC_APK)
        bundletool = find_bundletool(sdk=sdk)
        if bundletool is None:
            print("AAB no generado: no se encontró bundletool-all-*.jar en el perfil local "
                  "(%USERPROFILE%\\.android\\bundletool) ni en el SDK. "
                  "Descarga oficial y pasos en ESTUDIO.md («Android público: compilación y tiendas»).")
        else:
            base_module = stage / "base.zip"
            build_base_module(proto_resources, sorted(stage.glob("classes*.dex")), base_module)
            unsigned_bundle = stage / "unsigned.aab"
            run(jdk / "bin/java.exe", "-jar", bundletool, "build-bundle",
                f"--modules={base_module}", f"--output={unsigned_bundle}")
            listing = run_capture(jdk / "bin/keytool.exe", "-list", "-keystore", signing_key,
                                  "-storetype", "PKCS12", "-storepass:file", password)
            alias = signing_alias_from_keytool(listing)
            if not alias:
                raise ValueError("No se pudo determinar el alias de la clave de firma para el AAB.")
            signed_bundle = stage / "signed.aab"
            run(jdk / "bin/jarsigner.exe", "-keystore", signing_key, "-storetype", "PKCS12",
                "-storepass:file", password, "-digestalg", "SHA-256", "-sigalg", "SHA256withRSA",
                "-signedjar", signed_bundle, unsigned_bundle, alias)
            run_capture(jdk / "bin/java.exe", "-jar", bundletool, "validate", f"--bundle={signed_bundle}")
            run(jdk / "bin/java.exe", "-jar", bundletool, "build-apks", f"--bundle={signed_bundle}",
                f"--output={stage / 'derivado.apks'}", "--mode=universal", f"--ks={signing_key}",
                f"--ks-key-alias={alias}", f"--ks-pass=file:{password}")
            PUBLIC_AAB.parent.mkdir(parents=True, exist_ok=True)
            shutil.copy(signed_bundle, PUBLIC_AAB)
            bundle_generated = True
            print(f"Bundletool: {bundletool.name}")
    size_mb = PUBLIC_APK.stat().st_size / 1_000_000
    print(PUBLIC_APK)
    print(f"Paquete: {package}  versión: {version_name} ({version_code})  origen: {source_dir}")
    print(f"Tamaño APK: {size_mb:.1f} MB")
    if size_mb > MAX_PUBLIC_APK_MB:
        print("Aviso: supera los 200 MB del módulo base de un AAB de Play. "
              "Para Play usa asset packs o descarga diferida; el APK directo no tiene ese límite.")
    if bundle_generated:
        bundle_mb = PUBLIC_AAB.stat().st_size / 1_000_000
        print(PUBLIC_AAB)
        print(f"Tamaño AAB: {bundle_mb:.1f} MB")
        if bundle_mb > MAX_PUBLIC_APK_MB:
            print("Aviso: el módulo base supera los 200 MB de Play. "
                  "Para Play usa asset packs o descarga diferida; el APK directo no tiene ese límite.")
    return PUBLIC_APK


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--host", help="IP privada actual del PC. Se usa junto al descubrimiento automático.")
    parser.add_argument("--configurar", action="store_true", help="Prepara la conexión Wi-Fi sin compilar la APK.")
    parser.add_argument("--verificar-webview", action="store_true", help="Genera una compilación con depuración para pruebas USB.")
    parser.add_argument("--publico", action="store_true", help="Compila la variante pública (biblioteca empotrada, sin servidor privado).")
    parser.add_argument("--url-actualizaciones", default="", help="URL HTTPS pública del manifiesto de actualizaciones (opcional).")
    parser.add_argument("--version-name", default="1.0.0", help="Nombre de versión público (defecto: 1.0.0).")
    parser.add_argument("--version-code", type=int, default=21, help="Código de versión público, mayor que 20 (defecto: 21).")
    parser.add_argument("--paquete", default=PUBLIC_PACKAGE, help="Paquete público (defecto: es.testario.app).")
    parser.add_argument("--origen", type=Path, help="Directorio web público (defecto: publicacion/web si existe, si no app/).")
    args = parser.parse_args()
    if args.publico:
        if args.configurar or args.host or args.verificar_webview:
            parser.error("--publico no admite --configurar, --host ni --verificar-webview.")
        try:
            validate_public_package(args.paquete)
            validate_update_url(args.url_actualizaciones)
            if args.version_code <= 20:
                raise ValueError("El código de versión público debe ser mayor que 20.")
            build_public(package=args.paquete, version_name=args.version_name,
                         version_code=args.version_code, update_url=args.url_actualizaciones,
                         origin=args.origen)
        except ValueError as failure:
            parser.error(str(failure))
    elif args.paquete != PUBLIC_PACKAGE or args.url_actualizaciones or args.origen is not None:
        parser.error("--paquete, --url-actualizaciones y --origen solo valen con --publico.")
    elif args.configurar:
        prepare_pairing()
    else:
        if not args.host or not private_address(args.host):
            parser.error("Indica la dirección privada del PC con --host.")
        build(args.host, args.verificar_webview)
