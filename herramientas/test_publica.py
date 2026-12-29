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
                              exam_catalog, familia_caso, familia_de, limpiar_publico)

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
    data = json.loads((DATOS / "indice.json").read_text(encoding="utf-8"))
    if "pdfTopics" not in data and data.get("pdfTopicsFile"):
        data["pdfTopics"] = json.loads((DATOS / data["pdfTopicsFile"]).read_text(encoding="utf-8"))
    return data


def _cargar(nombre):
    return json.loads((DATOS / nombre).read_text(encoding="utf-8"))


def _filas_bloques(indice):
    return [q for b in indice["blocks"] for q in _cargar(b["file"])]


def _lazy(indice, campo, fichero):
    """Campo perezoso del índice: inline en snapshots viejos, fichero en los nuevos."""
    if campo in indice:
        return indice[campo]
    return _cargar(indice[fichero]) if indice.get(fichero) else []


def test_politica_declara_las_familias_pedidas(politica):
    por_id = {f["id"]: f for f in politica["familias"]}
    # 16-12-2026: David declara autorizacion para publicar todas las preguntas
    # y supuestos del banco, incluidas las familias de terceros.
    for fid in ("telegram", "drive-preparatai", "adams", "acid", "astro", "pastilla",
                "preparador", "rest28", "etests", "estudiatai", "1600-preguntas",
                "c-pre-res-mal", "tomo-fotografiado", "historico-sin-acreditar"):
        assert por_id[fid]["publicar_en_build_publico"] is True, fid
    for fid in ("oficial-gsi", "oficial-tai", "oficial-cyl", "practica-propia"):
        assert por_id[fid]["publicar_en_build_publico"] is True, fid
    assert por_id["haddouche"]["publicar_en_build_publico"] is True
    assert por_id["haddouche"]["estado"] == "licencia_abierta_con_atribucion"
    # Los PDF de la coleccion de Telegram y los anexos literales siguen fuera.
    assert por_id["pdf-coleccion-telegram"]["publicar_en_build_publico"] is False
    assert por_id["material-anexos-terceros"]["publicar_en_build_publico"] is False
    for familia in politica["familias"]:
        assert familia["licencia"] and familia["estado"]


def test_familia_por_prefijo_proof_y_autor(politica):
    casos = [
        ({"id": "telegram-tai-2026-b1-t01-001", "f": "@PERDIDO · B1"}, "telegram", True),
        ({"id": "p-0123456789", "f": "pastilla-verde", "proof": "oficial"}, "pastilla", True),
        ({"id": "p-0123456789", "f": "TAI ejer libre AGE 2008", "proof": "oficial"}, "oficial-generica", True),
        ({"id": "gsi-2026-2003pi-046", "proof": "oficial"}, "oficial-gsi", True),
        ({"id": "haddouche-b1-t01-001", "collectionAuthor": "haddouche"}, "haddouche", True),
        ({"id": "practica-b1-t01-01", "proof": "practica"}, "practica-propia", True),
        ({"id": "acid-tai-li-2015-p1-001", "exam": "acid-tai-li-2015"}, "acid", True),
        ({"id": "sup4-supuesto-03-031", "exam": "sup4-supuesto-03"}, "adams", True),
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


def test_aplicar_politica_publica_todas_las_familias(politica):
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
    assert [q["id"] for q in questions["b1"]] == ["telegram-tai-2026-b1-t01-001", "gsi-2026-2003pi-046"]
    # El caso conserva el rescate a su id de Haddouche (previousCaseId).
    assert cases[0]["id"] == "haddouche-caso-01"
    assert cases[0]["questions"][0]["id"] == "haddouche-caso-01-001"
    assert "previousId" not in cases[0]["questions"][0]
    assert "previousCaseId" not in cases[0]
    assert "previousChoices" not in cases[0]["questions"][0]
    assert cases[0]["questions"][0]["keyStateLabel"] == "Clave por confirmar"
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


def test_build_incluye_todas_las_familias_publicadas(build):
    filas = _filas_bloques(build)
    ids = [q["id"] for q in filas]
    # Las familias de terceros autorizadas entran en el build publico.
    for prefijo in ("telegram-", "drive-", "adams-", "sup4-"):
        assert any(i.startswith(prefijo) for i in ids), prefijo
    assert build["counts"]["estructura_valida"] == len(filas)
    assert build["counts"]["con_clave"] == sum("c" in q for q in filas)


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
    for exam in _lazy(build, "exams", "examsFile"):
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

    # Índice partido: si hay ficheros perezosos, los campos ya no van inline.
    if build.get("downloadsFile"):
        assert "downloads" not in build and "exams" not in build and "glossary" not in build
    if build.get("pdfTopicsFile"):
        assert build.get("guidedSummary"), "el indice debe traer guidedSummary"
        assert "pdfTopicsFile" in build
    pdf_base = build.get("pdfBase")
    for pack in _lazy(build, "downloads", "downloadsFile"):
        for pdf in pack["pdfs"]:
            ruta_pdf = pdf["path"]
            assert ruta_pdf.startswith(("pdf/tai-2026/", "pdf/cyl-soporte-2026/",
                                        "pdf/gsi-2026/", "pdf/lecturas/", "pdf/resumenes/")), ruta_pdf
            archivo = WEB / ruta_pdf
            assert pdf_base == "./" and archivo.is_file(), (pack["id"], ruta_pdf)
            assert archivo.stat().st_size == pdf["bytes"], (pack["id"], ruta_pdf)
        payload = _cargar(pack["file"])
        if pack["kind"] == "caso":
            assert pack["count"] == len(payload["case"]["questions"])
        elif pack["kind"] == "escrito":
            assert pack["count"] == len(payload["written"]["questions"])
        elif pack["kind"] == "bloque" and build.get("downloadsFile"):
            # Sin descarga-bloque-*: el pack apunta al bloque principal y su
            # count es el de preguntas jugables de ese fichero.
            assert not pack["file"].startswith("descarga-bloque-"), pack["id"]
            assert pack["file"] in {b["file"] for b in build["blocks"]}, pack["id"]
            assert pack["count"] == sum(
                type(q.get("c")) is int and q.get("keyState") != "sin_verificar"
                and not q.get("outsideProgram") for q in payload), pack["id"]
        else:
            assert pack["count"] == len(payload["rows"])
        if isinstance(payload, dict) and payload.get("theoryFile"):
            # Teoría por referencia: sin texto incrustado y con su fichero en el pack.
            assert "theory" not in payload, pack["id"]
            assert payload["theoryFile"] == build["theoryFile"], pack["id"]
            assert f"estudio-datos/{build['theoryFile']}" in pack["files"], pack["id"]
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
    assert set(creditos["familias_publicadas"]) <= publicables | {"preparacion-drive"}
    assert creditos["atribuciones"], "haddouche conservado exige atribucion"
    for atribucion in creditos["atribuciones"]:
        assert atribucion["autor"] == "Ismail Haddouche Rhali"
        assert atribucion["licencia_repo"] == "MIT"
        assert atribucion["licencia_casos"] == "CC BY-NC-SA 4.0"
    assert build.get("pdfBase") == "./"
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


def test_web_publica_incluye_los_pdf_propios_del_temario(build):
    assert build.get("pdfBase") == "./"
    assert not build.get("pdfCollection")
    esperadas = set()
    for topic in build.get("pdfTopics") or []:
        for pdf in (topic.get("pdf"), (topic.get("reading") or {}).get("pdf"),
                    (topic.get("summary") or {}).get("pdf")):
            if pdf:
                esperadas.add(pdf)
    assert esperadas, "el indice publico no referencia ningun PDF"
    for rel in esperadas:
        partes = rel.split("/")
        assert partes[0] == "pdf" and partes[1] in {
            "tai-2026", "cyl-soporte-2026", "gsi-2026", "lecturas", "resumenes"}, rel
        archivo = WEB / rel
        assert archivo.is_file() and archivo.read_bytes()[:5] == b"%PDF-", rel
    carpeta = WEB / "pdf"
    for archivo in carpeta.rglob("*"):
        if archivo.is_file():
            partes = archivo.relative_to(WEB).as_posix().split("/")
            assert partes[1] in {"tai-2026", "cyl-soporte-2026", "gsi-2026",
                                 "lecturas", "resumenes"}, archivo
    assert not (WEB / "pdf" / "telegram-tai-2026").exists()
    assert not (WEB / "pdf" / "colecciones").exists()


def test_empaquetar_web_absolutiza_seo_solo_con_url_web(tmp_path):
    from empaquetar_web import aplicar_url_web, base_web
    assert base_web("") == ""
    assert base_web("http://testario.example") == ""
    assert base_web("https://testario.example") == "https://testario.example/"
    assert base_web("https://testario.example/sub/") == "https://testario.example/sub/"
    (tmp_path / "estudio.html").write_text(
        '<link rel="canonical" href="./estudio.html">'
        '<meta property="og:image" content="./og-image.png">', encoding="utf-8")
    (tmp_path / "legal.html").write_text(
        '<link rel="canonical" href="./legal.html">'
        '<meta property="og:image" content="./og-image.png">', encoding="utf-8")
    for sub in ("test", "supuestos", "convocatoria"):
        d = tmp_path / "tai" / sub
        d.mkdir(parents=True, exist_ok=True)
        (d / "index.html").write_text(
            '<link rel="canonical" href="./">'
            '<meta property="og:url" content="./">'
            '<meta property="og:image" content="../../og-image.png">', encoding="utf-8")
    (tmp_path / "sitemap.xml").write_text("<urlset><url><loc>/estudio.html</loc></url></urlset>", encoding="utf-8")
    (tmp_path / "robots.txt").write_text("User-agent: *\nDisallow: /estudio-datos/\n", encoding="utf-8")
    aplicar_url_web(tmp_path, base_web("https://testario.example"))
    assert '<link rel="canonical" href="https://testario.example/estudio.html">' in (
        tmp_path / "estudio.html").read_text(encoding="utf-8")
    assert 'content="https://testario.example/og-image.png"' in (
        tmp_path / "legal.html").read_text(encoding="utf-8")
    sitemap_text = (tmp_path / "sitemap.xml").read_text(encoding="utf-8")
    for sub in ("test", "supuestos", "convocatoria"):
        html_sub = (tmp_path / "tai" / sub / "index.html").read_text(encoding="utf-8")
        assert f'<link rel="canonical" href="https://testario.example/tai/{sub}/">' in html_sub
        assert f'<meta property="og:url" content="https://testario.example/tai/{sub}/">' in html_sub
        assert 'content="https://testario.example/og-image.png"' in html_sub
        assert f"https://testario.example/tai/{sub}/" in sitemap_text
    assert "https://testario.example/legal.html" in sitemap_text
    assert "Sitemap: https://testario.example/sitemap.xml" in (
        tmp_path / "robots.txt").read_text(encoding="utf-8")
    # Sin urlWeb no se inventa dominio: los ficheros quedan relativos.
    (tmp_path / "estudio.html").write_text(
        '<link rel="canonical" href="./estudio.html">', encoding="utf-8")
    aplicar_url_web(tmp_path, base_web(""))
    assert 'href="./estudio.html"' in (tmp_path / "estudio.html").read_text(encoding="utf-8")


def test_catalogo_cuenta_solo_preguntas_utilizables():
    exams = [{"id": "a", "keyOrigin": "propuesta"}, {"id": "b", "keyOrigin": "tribunal"}, {"id": "c"}]
    rows = {"uno": [{"exam": "a", "keyState": "propuesta", "c": 1},
                    {"exam": "b", "keyState": "cotejada_fuente", "proof": "fuente", "c": 0}],
            "dos": [{"exam": "a", "keyState": "sin_verificar", "c": 0},
                    {"exam": "b", "keyState": "propuesta", "c": 2}, {"exam": "c", "proof": "oficial"}]}
    catalog = list(exam_catalog(exams, rows))
    assert [(e["id"], e["count"], e["blocks"]) for e in catalog] == [("a", 1, ["uno"]), ("b", 1, ["uno"])]
    assert catalog[0]["keyCounts"] == {"propuesta": 1}
