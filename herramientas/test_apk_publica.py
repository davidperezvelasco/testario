"""La variante pública no debe contener datos privados ni permisos de más."""

from pathlib import Path
import re

import pytest

from compilar_tablet import (PRIVATE_PACKAGE, PUBLIC_PACKAGE, public_manifest,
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
        if path.is_file():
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


def test_public_adaptive_icon_resources_exist():
    assert (RES / "mipmap-anydpi-v26" / "ic_launcher.xml").is_file()
    assert (RES / "mipmap-anydpi-v26" / "ic_launcher_round.xml").is_file()
    assert (RES / "xml" / "network_security_config.xml").is_file()
    strings = (RES / "values" / "strings.xml").read_text(encoding="utf-8")
    assert ">Testario<" in strings
