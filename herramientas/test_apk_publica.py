"""La variante pública no debe contener datos privados ni permisos de más."""

from pathlib import Path
import inspect
import re
from zipfile import ZipFile

import pytest

from compilar_tablet import (PRIVATE_PACKAGE, PUBLIC_AAB, PUBLIC_APK, PUBLIC_PACKAGE,
                             base_module_entry, build_base_module, build_public,
                             bundletool_candidates, bundletool_version_key, find_bundletool,
                             latest_bundletool_jar, public_manifest, signing_alias_from_keytool,
                             validate_public_package, validate_update_url)

ROOT = Path(__file__).resolve().parents[1]
JAVA = ROOT / "android" / "publico" / "MainActivity.java"
MANIFEST = ROOT / "android" / "AndroidManifest.publico.xml"
RES = ROOT / "android" / "res-publico"

PRIVATE_STRINGS = ("ts.net", "192.168", "10.", "david", "opofuente-tablet")


def packaged_texts():
    texts = {
        "manifest": MANIFEST.read_text(encoding="utf-8"),
        "java": JAVA.read_text(encoding="utf-8"),
    }
    for path in sorted(RES.rglob("*")):
        if path.is_file() and path.suffix.lower() in {".xml", ".txt", ".json"}:
            texts[str(path.relative_to(ROOT))] = path.read_text(encoding="utf-8")
    return texts


def test_public_variant_has_no_private_strings():
    for name, text in packaged_texts().items():
        folded = text.casefold()
        for forbidden in PRIVATE_STRINGS:
            assert forbidden not in folded, f"{forbidden!r} en {name}"


def test_public_manifest_is_public_and_locked_down():
    manifest = MANIFEST.read_text(encoding="utf-8")
    assert f'package="{PUBLIC_PACKAGE}"' in manifest
    assert PRIVATE_PACKAGE not in manifest
    assert 'android:versionCode="21"' in manifest
    assert 'android:targetSdkVersion="36"' in manifest
    assert 'android:allowBackup="false"' in manifest
    assert 'android:usesCleartextTraffic="false"' in manifest
    assert 'android:label="@string/app_name"' in manifest
    without_network = public_manifest(PUBLIC_PACKAGE, 21, "1.0.0", with_network=False)
    assert "android.permission.INTERNET" not in without_network
    assert "android.permission.ACCESS_NETWORK_STATE" not in without_network
    with_network = public_manifest(PUBLIC_PACKAGE, 22, "1.1.0", with_network=True)
    assert 'android.permission.INTERNET' in with_network
    assert 'android.permission.ACCESS_NETWORK_STATE' in with_network
    assert 'android:versionCode="22"' in with_network


def test_public_package_must_differ_from_private():
    assert validate_public_package(PUBLIC_PACKAGE) == PUBLIC_PACKAGE
    with pytest.raises(ValueError):
        validate_public_package(PRIVATE_PACKAGE)
    with pytest.raises(ValueError):
        validate_public_package("sinpuntos")


def test_update_url_must_be_public_https():
    assert validate_update_url("") == ""
    assert (validate_update_url("https://actualizaciones.example.org/testario/manifest.json")
            == "https://actualizaciones.example.org/testario/manifest.json")
    for bad in ("http://actualizaciones.example.org/manifest.json",
                "https://192.168.1.10/manifest.json",
                "https://equipo.tail1234.ts.net/manifest.json",
                "https://user@example.org/manifest.json"):
        with pytest.raises(ValueError):
            validate_update_url(bad)


def test_public_webview_is_locked_down():
    java = JAVA.read_text(encoding="utf-8")
    assert "setAllowFileAccess(false)" in java
    assert "setAllowContentAccess(false)" in java
    assert "MIXED_CONTENT_NEVER_ALLOW" in java
    assert "addJavascriptInterface" not in java
    assert "setHostnameVerifier" not in java
    assert "setSSLSocketFactory" not in java
    assert "DatagramSocket" not in java
    assert "Intent.ACTION_VIEW" in java
    assert re.search(r'"https"\.equals\(target\.getScheme\(\)\)', java)
    assert '"mailto".equals(target.getScheme())' in java
    assert "setSafeBrowsingEnabled(true)" in java
    assert "OnBackInvokedDispatcher" in java
    assert "registerOnBackInvokedCallback" in java
    manifest = MANIFEST.read_text(encoding="utf-8")
    assert 'android:enableOnBackInvokedCallback="true"' in manifest


def test_public_adaptive_icon_resources_exist():
    for name in ("ic_launcher.xml", "ic_launcher_round.xml"):
        ruta = RES / "mipmap-anydpi-v26" / name
        assert ruta.is_file()
        xml = ruta.read_text(encoding="utf-8")
        assert "@drawable/ic_launcher_background" in xml
        assert "@drawable/ic_launcher_foreground" in xml
        assert "@drawable/ic_launcher_monochrome" in xml
    for layer in ("ic_launcher_foreground.png", "ic_launcher_background.png", "ic_launcher_monochrome.png"):
        ruta = RES / "drawable-nodpi" / layer
        assert ruta.is_file() and ruta.stat().st_size > 0
    assert (RES / "xml" / "network_security_config.xml").is_file()
    strings = (RES / "values" / "strings.xml").read_text(encoding="utf-8")
    assert ">Testario<" in strings


def test_public_aab_is_sibling_of_public_apk():
    assert PUBLIC_AAB.name == "testario-publico.aab"
    assert PUBLIC_AAB.parent == PUBLIC_APK.parent
    assert PUBLIC_AAB != PUBLIC_APK
    assert "opofuente-tablet" not in PUBLIC_AAB.name


def test_latest_bundletool_jar_uses_numeric_version():
    jars = [Path("bundletool-all-1.9.0.jar"), Path("bundletool-all-1.18.3.jar"),
            Path("bundletool-all-1.18.10.jar"), Path("bundletool-all-0.99.9.jar")]
    assert latest_bundletool_jar(jars) == Path("bundletool-all-1.18.10.jar")
    assert latest_bundletool_jar([]) is None
    assert bundletool_version_key(Path("bundletool-all-1.18.3.jar")) == (1, 18, 3)


def test_find_bundletool_without_download(tmp_path):
    assert find_bundletool(home=tmp_path, sdk=tmp_path / "sdk") is None
    profile = tmp_path / ".android" / "bundletool"
    profile.mkdir(parents=True)
    (profile / "bundletool-all-1.9.0.jar").write_bytes(b"")
    (profile / "bundletool-all-1.18.3.jar").write_bytes(b"")
    (profile / "otro.jar").write_bytes(b"")
    found = find_bundletool(home=tmp_path, sdk=tmp_path / "sdk")
    assert found == profile / "bundletool-all-1.18.3.jar"
    assert bundletool_candidates(profile) == [
        profile / "bundletool-all-1.18.3.jar", profile / "bundletool-all-1.9.0.jar"]


def test_base_module_entry_mapping():
    assert base_module_entry("AndroidManifest.xml") == "manifest/AndroidManifest.xml"
    assert base_module_entry("resources.pb") == "resources.pb"
    assert base_module_entry("res/drawable/icon.png") == "res/drawable/icon.png"
    assert base_module_entry("assets/web/estudio.html") == "assets/web/estudio.html"
    assert base_module_entry("lib/arm64/libx.so") == "lib/arm64/libx.so"
    assert base_module_entry("META-INF/MANIFEST.MF") == "root/META-INF/MANIFEST.MF"


def test_build_base_module_layout(tmp_path):
    proto = tmp_path / "resources-proto.apk"
    with ZipFile(proto, "w") as archive:
        archive.writestr("AndroidManifest.xml", b"proto-manifest")
        archive.writestr("resources.pb", b"pb")
        archive.writestr("res/values/strings.xml", b"<x/>")
        archive.writestr("assets/web/estudio.html", b"<html/>")
    dex = tmp_path / "classes.dex"
    dex.write_bytes(b"dex")
    module = tmp_path / "base.zip"
    assert build_base_module(proto, [dex], module) == module
    with ZipFile(module) as archive:
        assert archive.namelist() == [
            "manifest/AndroidManifest.xml", "resources.pb",
            "res/values/strings.xml", "assets/web/estudio.html", "dex/classes.dex"]
        assert archive.read("manifest/AndroidManifest.xml") == b"proto-manifest"


def test_signing_alias_from_keytool():
    assert signing_alias_from_keytool("prueba, 1 ene 2026, PrivateKeyEntry,") == "prueba"
    assert signing_alias_from_keytool("prueba, Jan 1, 2026, PrivateKeyEntry,") == "prueba"
    assert signing_alias_from_keytool("sin clave privada") is None
    assert signing_alias_from_keytool("") is None
    assert signing_alias_from_keytool(None) is None


def test_bundle_helpers_have_no_private_strings():
    helpers = (bundletool_candidates, bundletool_version_key, latest_bundletool_jar,
               find_bundletool, base_module_entry, build_base_module,
               signing_alias_from_keytool)
    for helper in helpers:
        source = inspect.getsource(helper).casefold()
        for forbidden in ("ts.net", "192.168", "david", "opofuente-tablet"):
            assert forbidden not in source, f"{forbidden!r} en {helper.__name__}"
    assert "testario-publico.aab" in PUBLIC_AAB.name.casefold()


def test_build_public_generates_aab_only_with_bundletool():
    source = inspect.getsource(build_public)
    assert "find_bundletool" in source
    assert "build-bundle" in source
    assert "jarsigner.exe" in source
    assert '"validate"' in source
    assert "build-apks" in source
    assert "--proto-format" in source
    assert "publicacion/web" not in source or "resolve_public_source" in source
