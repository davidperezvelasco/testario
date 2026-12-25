"""La APK solo sirve a su WebView los ficheros que casan con la lista blanca de MainActivity."""

from pathlib import Path
import re
from zipfile import ZipFile

from empaquetar_estudio import ASSETS
from ronda_claude_auto import APKS, estado_apks

JAVA = Path(__file__).resolve().parents[1] / "android" / "MainActivity.java"


def test_every_packaged_web_asset_is_served_by_the_apk():
    fuente = JAVA.read_text(encoding="utf-8")
    patron = re.search(r'resource\.matches\("(\(\?:estudio[^"]+)"\)', fuente).group(1).replace("\\\\", "\\")
    sin_servir = [name for name in ASSETS if not name.startswith("vendor/") and not re.fullmatch(patron, name)]
    assert sin_servir == []


def test_the_round_summary_reports_apks_behind_the_web_shell(tmp_path):
    def apk(nombre, version):
        with ZipFile(tmp_path / "publicacion" / nombre, "w") as archivo:
            archivo.writestr("assets/web/estudio-sw.mjs", f'const SHELL_CACHE = "opofuente-estudio-shell-{version}";')

    (tmp_path / "app").mkdir()
    (tmp_path / "publicacion").mkdir()
    (tmp_path / "app" / "estudio-sw.mjs").write_text('"opofuente-estudio-shell-v62"', encoding="utf-8")
    apk(APKS[0], "v34")
    apk(APKS[1], "v62")
    assert estado_apks(tmp_path) == f"- AVISO, APK desfasadas: app/ va por v62; {APKS[0]} lleva v34."
    apk(APKS[0], "v62")
    assert estado_apks(tmp_path) == "- APK al día (v62)."
