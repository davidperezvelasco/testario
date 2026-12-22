"""Índices de texto y nombres por contenido de optimizar_pdfs (sin Rust)."""
import hashlib
import json

import pytest

from empaquetar_web import verificar_sin_rastros
from optimizar_pdfs import VERSION_TEXTO, actualizar_catalogos, normalizar


def test_une_palabras_cortadas_a_final_de_linea():
    assert normalizar("La Admi-\nnistración sin discrimina- \n ción") == "la administracion sin discriminacion"
    assert normalizar("conti\u00ad\nnuidad y soft\u00adware") == "continuidad y software"
    assert normalizar("LA ADMINIS-\nTRACIÓN") == "la administracion"


def test_conserva_los_guiones_legitimos():
    assert normalizar("teórico-\npráctico", {"teorico-practico"}) == "teorico-practico"
    assert normalizar("Castilla-\nLeón") == "castilla-leon"
    assert normalizar("pre-\ny posproducción") == "pre- y posproduccion"
    assert normalizar("ISO-\n27001 y coste-beneficio") == "iso- 27001 y coste-beneficio"


def test_no_publica_alias_ni_rutas_internas():
    texto = normalizar("Criterios. (@PERDIDO · B1) Ver entrada/lote/a.pdf y entrada/salida")
    assert "@perdido" not in texto and "entrada/lote" not in texto and "entrada/salida" in texto


@pytest.fixture
def web(tmp_path):
    pymupdf = pytest.importorskip("pymupdf")
    datos = tmp_path / "estudio-datos"
    datos.mkdir()
    rel = "pdf/tai-2026/b1-t01.pdf"
    (tmp_path / rel).parent.mkdir(parents=True)
    with pymupdf.open() as doc:
        doc.new_page().insert_text((72, 72), "Admi-\nnistraciones teorico-\npractico")
        doc.new_page().insert_text((72, 72), "Un enfoque teorico-practico")
        doc.save(tmp_path / rel)
    temas = [{"id": "b1-t01", "pdf": rel, "version": "0" * 16, "textFile": "pdf-texto-" + "0" * 16 + ".json"}]
    packs = [{"id": "tema-b1-t01", "pdfs": [{"path": rel, "version": "0" * 16, "bytes": 1}]}]
    for nombre, data in (("pdf-catalogo-" + "0" * 16, temas), ("descargas-" + "0" * 16, packs),
                         ("pdf-texto-" + "0" * 16, {"pages": []})):
        (datos / f"{nombre}.json").write_text(json.dumps(data), encoding="utf-8")
    indice = {"pdfTopicsFile": "pdf-catalogo-" + "0" * 16 + ".json",
              "downloadsFile": "descargas-" + "0" * 16 + ".json"}
    (datos / "indice.json").write_text(json.dumps(indice), encoding="utf-8")
    return tmp_path, rel


def publicar(web_dir, rel):
    datos = web_dir / "estudio-datos"
    indice = json.loads((datos / "indice.json").read_text(encoding="utf-8"))
    temas = json.loads((datos / indice["pdfTopicsFile"]).read_text(encoding="utf-8"))
    actualizar_catalogos(web_dir, indice, temas, {rel: "a" * 16}, {rel: 1234})
    return {p.name: p.read_bytes() for p in datos.iterdir()}


def test_nombres_por_contenido_final_sin_huerfanos_e_idempotente(web):
    web_dir, rel = web
    primero = publicar(web_dir, rel)
    indice = json.loads(primero["indice.json"])
    temas = json.loads(primero[indice["pdfTopicsFile"]])
    packs = json.loads(primero[indice["downloadsFile"]])
    assert packs[0]["pdfs"][0] == {"path": rel, "version": "a" * 16, "bytes": 1234}
    assert temas[0]["version"] == "a" * 16
    texto = temas[0]["textFile"]
    assert texto.startswith(f"pdf-texto-v{VERSION_TEXTO}-")
    paginas = json.loads(primero[texto])["pages"]
    assert paginas[0] == "administraciones teorico-practico"
    assert set(primero) == {"indice.json", indice["pdfTopicsFile"], indice["downloadsFile"], texto}
    for nombre, contenido in primero.items():
        if nombre != "indice.json":
            assert nombre.endswith(f"-{hashlib.sha256(contenido).hexdigest()[:16]}.json"), nombre
    assert publicar(web_dir, rel) == primero


@pytest.mark.parametrize("rastro", ["@perdido", "datos/fondo/x", "plantilla de academia",
                                    "previouscaseid", "informes/publicacion/a.md", "entrada/lote/a.pdf"])
def test_rastros_en_indices_en_minusculas(tmp_path, rastro):
    (tmp_path / "pdf-texto-v2-0123456789abcdef.json").write_text(
        json.dumps({"pages": [rastro]}), encoding="utf-8")
    with pytest.raises(ValueError):
        verificar_sin_rastros(tmp_path)


def test_prosa_del_temario_no_es_rastro(tmp_path):
    (tmp_path / "pdf-texto-v2-0123456789abcdef.json").write_text(
        json.dumps({"pages": ["dictamenes e informes/memorias de entrada/salida"]}), encoding="utf-8")
    verificar_sin_rastros(tmp_path)
