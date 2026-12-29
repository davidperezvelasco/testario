"""El validador del paquete público detecta ausencias y enlaces rotos.

El test de integración corre sobre publicacion/web real (generarlo con
publicar_estudio.py --publica + empaquetar_web.py); si no existe, se omite.
"""

import io
import json
from contextlib import redirect_stdout
from pathlib import Path

import pytest

import empaquetar_web
import verificar_web

ROOT = Path(__file__).resolve().parents[1]
WEB = ROOT / "publicacion" / "web"


def web_minima(dest, indice_extra=None, sw_extra="", pagina_extra=""):
    (dest / "estudio-datos").mkdir(parents=True, exist_ok=True)
    indice = {"pdfBase": None, "topics": [{"id": "b1-t01"}], "theoryFile": "t.json"}
    indice.update(indice_extra or {})
    (dest / "estudio-datos" / "indice.json").write_text(json.dumps(indice), encoding="utf-8")
    (dest / "estudio-datos" / "t.json").write_text("{}", encoding="utf-8")
    (dest / "estudio-sw.mjs").write_text(
        'const SHELL = ["estudio.html", "estudio-datos/indice.json"%s];' % sw_extra,
        encoding="utf-8")
    html = ('<link rel="canonical" href="./estudio.html">'
            '<img src="estudio-icon-192.png">%s' % pagina_extra)
    for page in ("estudio.html", "legal.html", "404.html"):
        (dest / page).write_text(html, encoding="utf-8")
    for name, content in (
            (".nojekyll", ""), ("robots.txt", "User-agent: *\n"),
            ("sitemap.xml", '<?xml version="1.0"?><urlset></urlset>'),
            ("estudio.webmanifest", '{"icons": [{"src": "estudio-icon-192.png"}]}'),
            ("config-publica.json", "{}"), ("estudio.mjs", ""),
            ("estudio-icon-192.png", "x")):
        (dest / name).write_text(content, encoding="utf-8")


def correr(web, inventario):
    buf = io.StringIO()
    with redirect_stdout(buf):
        codigo = verificar_web.main(["--web", str(web), "--inventario", str(inventario)])
    return codigo, json.loads(buf.getvalue())


def test_web_minima_sin_problemas(tmp_path):
    web_minima(tmp_path)
    codigo, salida = correr(tmp_path, tmp_path / "inv.json")
    assert codigo == 0
    assert salida["problemas"] == []
    inv = json.loads((tmp_path / "inv.json").read_text(encoding="utf-8"))
    assert inv["ficheros"] and all("sha256" in f for f in inv["ficheros"])


def test_detecta_indice_privado_referencia_enlace_y_json(tmp_path):
    web_minima(tmp_path,
               indice_extra={"pdfBase": "../biblioteca/", "theoryFile": "falta.json"},
               sw_extra=', "ausente.mjs"',
               pagina_extra='<a href="/absoluto">x</a><a href="roto.html">y</a>')
    (tmp_path / "estudio-datos" / "roto.json").write_text("{no", encoding="utf-8")
    codigo, salida = correr(tmp_path, tmp_path / "inv.json")
    assert codigo == 1
    texto = "\n".join(salida["problemas"])
    assert "pdfBase" in texto
    assert "falta.json" in texto
    assert "ausente.mjs" in texto
    assert "enlace absoluto" in texto
    assert "roto.html" in texto
    assert "roto.json" in texto


@pytest.mark.skipif(not (WEB / "estudio-datos" / "indice.json").is_file(),
                    reason="sin build público")
def test_build_publico_real_sin_problemas(tmp_path):
    codigo, salida = correr(WEB, tmp_path / "inv.json")
    assert salida["problemas"] == []
    assert codigo == 0
    assert salida["ficheros"] > 400


def test_detecta_subpaginas_tai_ausentes_o_con_enlace_roto(tmp_path):
    web_minima(tmp_path)
    (tmp_path / "tai").mkdir(parents=True, exist_ok=True)
    (tmp_path / "tai" / "index.html").write_text('<a href="../estudio.html">e</a>', encoding="utf-8")
    codigo, salida = correr(tmp_path, tmp_path / "inv.json")
    assert codigo == 1
    texto = "\n".join(salida["problemas"])
    assert "falta tai/test/index.html" in texto
    assert "falta tai/supuestos/index.html" in texto
    assert "falta tai/convocatoria/index.html" in texto

    for sub in ("test", "supuestos", "convocatoria"):
        d = tmp_path / "tai" / sub
        d.mkdir(parents=True, exist_ok=True)
        (d / "index.html").write_text(
            '<a href="../">TAI</a><a href="../../estudio.html?programa=tai">Estudio</a>',
            encoding="utf-8")
    codigo, salida = correr(tmp_path, tmp_path / "inv.json")
    assert codigo == 0
    assert salida["problemas"] == []

    (tmp_path / "tai" / "test" / "index.html").write_text(
        '<a href="../no-existe/">Roto</a>', encoding="utf-8")
    codigo, salida = correr(tmp_path, tmp_path / "inv.json")
    assert codigo == 1
    assert any("tai/test/index.html: enlace roto" in p for p in salida["problemas"])


def test_el_empaquetado_rechaza_caracteres_rotos(tmp_path):
    bueno, roto = tmp_path / "bien.mjs", tmp_path / "mal.css"
    bueno.write_text("// explicación · último", encoding="utf-8")
    roto.write_text("/* puntuaci\ufffdn */", encoding="utf-8")
    empaquetar_web.verificar_sin_caracteres_rotos([bueno])
    with pytest.raises(ValueError, match="mal.css"):
        empaquetar_web.verificar_sin_caracteres_rotos([bueno, roto])
