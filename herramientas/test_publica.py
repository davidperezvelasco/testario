"""La politica publica excluye terceros, limpia rastros y deja indices coherentes.

Los test de integracion leen publicacion/web/estudio-datos; si aun no existe
el build publico se omiten (generarlo con:
python -B herramientas/publicar_estudio.py --publica
python -B herramientas/empaquetar_web.py).
"""

import collections
import json
from pathlib import Path
import re

import pytest

from publicar_estudio import (PUBLIC_OUT, aplicar_politica_publica, cargar_politica,
                              familia_caso, familia_de, limpiar_publico)

ROOT = Path(__file__).resolve().parents[1]
WEB = ROOT / "publicacion" / "web"
DATOS = WEB / "estudio-datos"

PREFIJOS_PROHIBIDOS = ("telegram-", "drive-", "adams-", "sup3-", "sup4-", "sup-foto-",
                       "acid-", "astro-", "pastilla-", "preparador-", "rest28-")
RASTROS = ("@PERDIDO", "datos/fondo", "informes/", "Plantilla de academia",
           "AcidClawX", "drive-preparatai")
RUTA_ENTRADA = re.compile(r"\bentrada/(?!salida\b|internos\b)[\w./-]+")


@pytest.fixture(scope="module")
def politica():
    return cargar_politica()


@pytest.fixture(scope="module")
def build():
    if not (DATOS / "indice.json").is_file():
        pytest.skip("sin build publico: ejecuta publicar_estudio.py --publica y empaquetar_web.py")
    return json.loads((DATOS / "indice.json").read_text(encoding="utf-8"))


def _cargar(nombre):
    return json.loads((DATOS / nombre).read_text(encoding="utf-8"))


def _filas_bloques(indice):
    return [q for b in indice["blocks"] for q in _cargar(b["file"])]


def test_politica_declara_las_familias_pedidas(politica):
    por_id = {f["id"]: f for f in politica["familias"]}
    for fid in ("telegram", "drive-preparatai", "adams", "acid", "astro", "pastilla",
                "preparador", "rest28"):
        assert por_id[fid]["publicar_en_build_publico"] is False, fid
        assert por_id[fid]["estado"] == "terceros_sin_licencia_clara", fid
    for fid in ("oficial-gsi", "oficial-tai", "oficial-cyl", "practica-propia"):
        assert por_id[fid]["publicar_en_build_publico"] is True, fid
    assert por_id["haddouche"]["publicar_en_build_publico"] is True
    assert por_id["haddouche"]["estado"] == "licencia_abierta_con_atribucion"
    for familia in politica["familias"]:
        assert familia["licencia"] and familia["estado"]


def test_familia_por_prefijo_proof_y_autor(politica):
    casos = [
        ({"id": "telegram-tai-2026-b1-t01-001", "f": "@PERDIDO · B1"}, "telegram", False),
        ({"id": "p-0123456789", "f": "pastilla-verde", "proof": "oficial"}, "pastilla", False),
        ({"id": "p-0123456789", "f": "TAI ejer libre AGE 2008", "proof": "oficial"}, "oficial-generica", True),
        ({"id": "gsi-2026-2003pi-046", "proof": "oficial"}, "oficial-gsi", True),
        ({"id": "haddouche-b1-t01-001", "collectionAuthor": "haddouche"}, "haddouche", True),
        ({"id": "practica-b1-t01-01", "proof": "practica"}, "practica-propia", True),
        ({"id": "acid-tai-li-2015-p1-001", "exam": "acid-tai-li-2015"}, "acid", False),
        ({"id": "sup4-supuesto-03-031", "exam": "sup4-supuesto-03"}, "adams", False),
    ]
    for item, fid, publicable in casos:
        familia = familia_de(item, politica)
        assert familia is not None and familia["id"] == fid, item
        assert familia["publicar_en_build_publico"] is publicable, item


def test_familia_caso_haddouche_rescatado_de_telegram(politica):
    caso = {"id": "telegram-tai-2026-caso-01-enunciado", "previousCaseId": "haddouche-caso-01",
            "questions": [{"id": "telegram-x-001", "previousId": "haddouche-caso-01-001",
                           "collectionAuthor": "haddouche"}]}
    assert familia_caso(caso, politica)["id"] == "haddouche"


def test_prefijo_desconocido_falla(politica):
    desconocido = {"id": "academia-nueva-xyz-001", "f": "Material nuevo", "proof": "oficial"}
    assert familia_de(desconocido, politica) is None
    questions = {"b1": [desconocido]}
    with pytest.raises(ValueError, match="sin familia"):
        aplicar_politica_publica(politica, questions, [], {}, {}, {}, {})


def test_aplicar_politica_excluye_y_rescata(politica):
    questions = {"b1": [
        {"id": "telegram-tai-2026-b1-t01-001", "f": "@PERDIDO"},
        {"id": "gsi-2026-2003pi-046", "proof": "oficial"},
    ]}
    cases = [{"id": "telegram-tai-2026-caso-01-enunciado", "previousCaseId": "haddouche-caso-01",
              "category": "Ismail Haddouche Rhali (@PERDIDO)",
              "questions": [{"id": "telegram-x-001", "previousId": "haddouche-caso-01-001",
                             "collectionAuthor": "haddouche", "previousChoices": [0],
                             "keyState": "provisional"}]}]
    resumen = aplicar_politica_publica(politica, questions, cases, {}, {}, {}, {})
    assert [q["id"] for q in questions["b1"]] == ["gsi-2026-2003pi-046"]
    assert cases[0]["id"] == "haddouche-caso-01"
    assert cases[0]["questions"][0]["id"] == "haddouche-caso-01-001"
    assert "previousId" not in cases[0]["questions"][0]
    assert "previousCaseId" not in cases[0]
    assert cases[0]["questions"][0]["keyStateLabel"] == "Clave por confirmar"
    assert "@PERDIDO" not in cases[0]["category"]
    assert resumen["preguntas_por_familia"]["telegram"] == 1


def test_limpiar_publico_preserva_terminologia_legitima():
    limpio = limpiar_publico({
        "e": "dispositivos de entrada/salida y C:\\Windows\\System32 (lote bloque4)",
        "proof": "Plantilla de academia (espejo del tomo)",
        "sourceUrl": "https://github.com/AcidClawX41/repo",
        "x": "ver datos/fondo/aportes/x.json e informes/cobertura.json",
    }, {"previousId"})
    assert "entrada/salida" in limpio["e"]
    assert "C:\\Windows\\System32" in limpio["e"]
    assert "lote bloque4" not in limpio["e"]
    assert limpio["proof"] == "Clave de referencia"
    assert "sourceUrl" not in limpio
    assert "datos/fondo" not in limpio["x"] and "informes/" not in limpio["x"]


def test_build_sin_prefijos_prohibidos(build):
    filas = _filas_bloques(build)
    casos = _cargar(build["caseFile"])
    abiertos = _cargar(build["openFile"]) if build.get("openFile") else []
    ids = ([q["id"] for q in filas] + [c["id"] for c in casos]
           + [q["id"] for c in casos for q in c["questions"]] + [c["id"] for c in abiertos]
           + [e["id"] for e in build["exams"]]
           + [q["exam"] for q in filas if q.get("exam")])
    prohibidos = [i for i in ids if i.startswith(PREFIJOS_PROHIBIDOS)]
    assert prohibidos == []


def test_build_sin_rastros_internos(build):
    for path in DATOS.rglob("*.json"):
        texto = path.read_text(encoding="utf-8")
        for rastro in RASTROS:
            assert rastro not in texto, (path.name, rastro)
        assert not RUTA_ENTRADA.search(texto), path.name

    def claves_sospechosas(valor):
        if isinstance(valor, dict):
            for clave, contenido in valor.items():
                assert clave not in ("previousId", "previousCaseId", "previousChoices", "provenance")
                yield from claves_sospechosas(contenido)
        elif isinstance(valor, list):
            for elemento in valor:
                yield from claves_sospechosas(elemento)

    for q in _filas_bloques(build):
        list(claves_sospechosas(q))


def test_build_indices_coherentes(build):
    filas_por_bloque = {b["id"]: _cargar(b["file"]) for b in build["blocks"]}
    filas = [q for qs in filas_por_bloque.values() for q in qs]
    for bloque in build["blocks"]:
        qs = filas_por_bloque[bloque["id"]]
        assert bloque["playable"] == sum("c" in q for q in qs)
        assert bloque["explained"] == sum("x" in q for q in qs)
    assert build["counts"]["estructura_valida"] == len(filas)
    assert build["counts"]["con_clave"] == sum("c" in q for q in filas)

    conteo_exams = collections.Counter(q["exam"] for q in filas if q.get("exam") and "c" in q)
    for exam in build["exams"]:
        assert exam["count"] == conteo_exams[exam["id"]], exam["id"]

    conteo_temas = collections.Counter(q["t"] for q in filas if "c" in q and q.get("t"))
    for tema in build["topics"]:
        assert tema["count"] == conteo_temas.get(tema["id"], 0), tema["id"]

    teoria = _cargar(build["theoryFile"])
    pdf_ids = {t["id"] for t in build["pdfTopics"]} | {t["studyTopic"] for t in build["pdfTopics"]}
    for q in filas:
        for campo in ("theory", "t", "pdfTopic"):
            if q.get(campo):
                assert q[campo] in teoria or q[campo] in pdf_ids, (q["id"], campo, q[campo])

    ids_pregunta = {q["id"] for q in filas}
    casos = _cargar(build["caseFile"])
    ids_pregunta |= {q["id"] for c in casos for q in c["questions"]}
    if build.get("examenesFile"):
        for items in _cargar(build["examenesFile"]).values():
            for item in items:
                assert item[-1] in ids_pregunta, item

    for figura in build["figureFiles"]:
        assert (DATOS / "figuras" / figura).is_file(), figura

    for pack in build["downloads"]:
        assert pack["pdfs"] == [], pack["id"]
        payload = _cargar(pack["file"])
        if pack["kind"] == "caso":
            assert pack["count"] == len(payload["case"]["questions"])
        elif pack["kind"] == "escrito":
            assert pack["count"] == len(payload["written"]["questions"])
        else:
            assert pack["count"] == len(payload["rows"])
        for relativo, tamano in pack["files"].items():
            ruta = DATOS / relativo.removeprefix("estudio-datos/")
            assert ruta.is_file() and ruta.stat().st_size == tamano, (pack["id"], relativo)

    repo = build.get("repositoryCollection") or {}
    for meta in repo.get("topics", {}).values():
        assert len(_cargar(meta["file"])["rows"]) == meta["count"]


def test_build_creditos_y_clave_por_confirmar(build):
    creditos = _cargar(build["creditosFile"])
    assert build["creditosFile"] == "creditos.json"
    publicables = {f["id"] for f in cargar_politica()["familias"] if f["publicar_en_build_publico"]}
    assert set(creditos["familias_publicadas"]) <= publicables
    assert creditos["atribuciones"], "haddouche conservado exige atribucion"
    for atribucion in creditos["atribuciones"]:
        assert atribucion["autor"] == "Ismail Haddouche Rhali"
        assert atribucion["licencia_repo"] == "MIT"
        assert atribucion["licencia_casos"] == "CC BY-NC-SA 4.0"
    assert build.get("pdfBase") is None
    assert not build.get("pdfCollection")
    for q in _filas_bloques(build):
        if q.get("keyState") == "provisional":
            assert q.get("keyStateLabel") == "Clave por confirmar", q["id"]
        else:
            assert "keyStateLabel" not in q, q["id"]


def test_web_publica_no_copia_el_privado(build):
    assert (WEB / "estudio.html").is_file()
    indice_privado = ROOT / "app" / "estudio-datos" / "indice.json"
    if indice_privado.is_file():
        privado = json.loads(indice_privado.read_text(encoding="utf-8"))
        assert {b["file"] for b in build["blocks"]} != {b["file"] for b in privado["blocks"]}
