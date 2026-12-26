"""Rendimiento C: packs de bloque sin duplicar, teoría por referencia,
índice partido (carga acotada en la app) y build público sin comentarios
de agentes. Los tests de carga acotada de la app viven en
herramientas/test_estudio_shell.mjs (bloque C)."""

import hashlib
import json
from pathlib import Path

import pytest

from descargas_estudio import build_downloads
from empaquetar_web import MARCADORES_AGENTE, quitar_comentarios_agente

ROOT = Path(__file__).resolve().parents[1]
WEB = ROOT / "publicacion" / "web"


def _chunk_fake(out_dir):
    def chunk(name, data):
        content = json.dumps(data, ensure_ascii=False, separators=(",", ":")).encode()
        filename = f"{name}-{hashlib.sha256(content).hexdigest()[:16]}.json"
        (out_dir / filename).write_bytes(content)
        return filename
    return chunk


def test_bloque_sin_descarga_duplicada_y_teoria_referenciada(tmp_path):
    out = tmp_path / "estudio-datos"
    (out / "figuras").mkdir(parents=True)
    main_rows = [
        {"id": "b1-q1", "c": 0, "keyState": "oficial", "theory": "b1-t01", "b": "b1"},
        {"id": "b1-q2", "c": 1, "keyState": "sin_verificar", "b": "b1"},
        {"id": "b1-q3", "c": 2, "keyState": "oficial", "outsideProgram": True, "b": "b1"},
    ]
    (out / "temario-x.json").write_text(json.dumps({"b1-t01": {"title": "Tema"}}), encoding="utf-8")
    directory = {
        "pdfTopics": [], "figureFiles": [], "theoryFile": "temario-x.json",
        "examenesFile": None, "repositoryCollection": {}, "exams": [],
        "blocks": [{"id": "b1", "name": "Bloque 1"}],
    }
    questions = {"b1": main_rows}
    cases = [{"id": "caso-1", "number": 1, "studyTitle": "Supuesto", "track": "tai-2026",
              "questions": [{"id": "caso-1-001", "c": 0, "theory": "b1-t01", "t": "b1-t01"}],
              "guide": {"topics": []}}]
    downloads = build_downloads(tmp_path, _chunk_fake(out), directory, questions,
                                cases, [], {"b1-t01": {"title": "Tema", "text": "x" * 80}},
                                out_dir=out)
    por_id = {pack["id"]: pack for pack in downloads}
    # Bloque: apunta al fichero principal, count = jugables, sin fichero nuevo.
    bloque = por_id["bloque-b1"]
    principal = directory["blocks"][0]["file"]
    assert bloque["file"] == principal
    assert json.loads((out / principal).read_text(encoding="utf-8")) == main_rows
    assert bloque["count"] == 1
    assert bloque["files"][f"estudio-datos/{principal}"] == (out / principal).stat().st_size
    assert bloque["files"]["estudio-datos/temario-x.json"] == (out / "temario-x.json").stat().st_size
    assert not list(out.glob("descarga-bloque-*.json"))
    # Caso: sin teoría incrustada; referencia al fichero de temario y lo incluye.
    caso = por_id["caso-caso-1"]
    payload = json.loads((out / caso["file"]).read_text(encoding="utf-8"))
    assert "theory" not in payload
    assert payload["theoryFile"] == "temario-x.json"
    assert "estudio-datos/temario-x.json" in caso["files"]
    assert "x" * 80 not in (out / caso["file"]).read_text(encoding="utf-8")


def test_apartado_pdf_identico_en_tema_y_bloque(tmp_path, monkeypatch):
    topic = {"id": "t", "studyTopic": "t", "program": "tai", "block": "b1", "label": "T", "title": "Tema",
             "pdf": "t.pdf", "version": "1", "sections": [{"heading": "Redes", "page": 12, "offset": .4}]}
    (tmp_path / "biblioteca").mkdir()
    (tmp_path / "biblioteca" / "t.pdf").write_bytes(b"pdf")
    directory = {"pdfTopics": [topic], "figureFiles": [], "blocks": [{"id": "b1", "name": "Bloque"}]}
    rows = [{"id": "a", "t": "t", "c": 0}, {"id": "b", "t": "t", "c": 1, "pdfSection": "Manual"},
            {"id": "c", "t": "t", "c": 2}]
    route = {"sections": [{"id": "s", "title": "Redes"}], "primarySections": {"a": "s", "b": "s"}}
    monkeypatch.setattr("descargas_estudio.build_routes", lambda *args: {"t": route})
    packs = build_downloads(tmp_path, _chunk_fake(tmp_path), directory, {"b1": rows}, [], [], {}, out_dir=tmp_path)
    data = {pack["kind"]: json.loads((tmp_path / pack["file"]).read_text(encoding="utf-8")) for pack in packs}
    for copy in (data["bloque"], data["tema"]["rows"]):
        assert {q["id"]: q.get("pdfSection") for q in copy} == {"a": "Redes", "b": "Manual", "c": None}


def test_descargas_incluyen_todas_las_variantes_del_catalogo(tmp_path, monkeypatch):
    datos = ROOT / "app" / "estudio-datos"
    if not (datos / "indice.json").is_file():
        pytest.skip("Sin catálogo local")
    index = json.loads((datos / "indice.json").read_bytes())
    topics = json.loads((datos / index["pdfTopicsFile"]).read_bytes())
    monkeypatch.setattr("descargas_estudio.build_routes", lambda *args: {})
    directory = {"pdfTopics": topics, "figureFiles": [], "blocks": []}
    packs = build_downloads(ROOT, _chunk_fake(tmp_path), directory, {}, [], [], {}, out_dir=tmp_path)
    by_id = {pack["id"]: pack["pdfs"] for pack in packs}
    assert len(by_id) == len(topics) >= 124
    for topic in topics:
        docs = [topic, topic["summary"]]
        if topic.get("reading"):
            docs.append(topic["reading"])
        expected = {doc["pdf"]: (doc["version"], (ROOT / "biblioteca" / doc["pdf"]).stat().st_size)
                    for doc in docs}
        pdfs = by_id["tema-" + topic["id"]]
        assert len(pdfs) == len(expected)
        assert {pdf["path"]: (pdf["version"], pdf["bytes"]) for pdf in pdfs} == expected


def test_strip_agente_js_respeta_literales_y_division():
    entrada = (
        '// U8 (deepseek 1): fuera\n'
        'const url = "https://ejemplo.test/a//b"; // normal se queda\n'
        "const r = /a\\/\\/b/; const n = 6 / 2; // consenso astra: fuera\n"
        'rememberIds = `plantilla ${1 / 2} fin`; /* U2a bloque fuera */\n'
        'const s = "spark en cadena no es comentario";\n'
    )
    salida = quitar_comentarios_agente("estudio.mjs", entrada)
    # Solo puede quedar el «spark» dentro de la cadena literal.
    assert MARCADORES_AGENTE.findall(salida) == ["spark"]
    assert "https://ejemplo.test/a//b" in salida
    assert "// normal se queda" in salida
    assert "/a\\/\\/b/" in salida
    assert "6 / 2" in salida
    assert "plantilla ${1 / 2} fin" in salida
    assert '"spark en cadena no es comentario"' in salida
    assert "deepseek" not in salida and "consenso" not in salida


def test_strip_agente_js_casos_adversarios():
    from empaquetar_web import quitar_comentarios_agente_js
    # Regex con comillas tras condición de control (antes desincronizaba el lexer).
    salida = quitar_comentarios_agente_js('if (a) /"deepseek/.test(x); const s = "ok"; // astra')
    assert 'if (a) /"deepseek/.test(x); const s = "ok"; ' == salida
    # Regex tras bloque y postfijo ++ (división, no regex).
    salida = quitar_comentarios_agente_js('function f(){}\n/"deepseek/.test(x); const s = "ok"; // astra')
    assert "asta" not in salida and 'const s = "ok"; ' in salida
    salida = quitar_comentarios_agente_js("x++ / 2 // astra")
    assert salida == "x++ / 2 "
    # Plantilla con expresión anidada, cadena con URL y objeto/arrow.
    salida = quitar_comentarios_agente_js(
        'const a = `x ${ `y ${ z /* astra */ }` }`; // ember\n'
        'const u = "https://a.test/x//y"; // deepseek\n'
        "const f = () => /x'deepseek/.test(s); // spark\n"
        'const o = {a: 1}; // consenso\n')
    # Los marcadores dentro de literales/regex se conservan: son código, no comentarios.
    assert "// ember" not in salida and "// deepseek" not in salida and "// spark" not in salida and "// consenso" not in salida
    assert '"https://a.test/x//y"' in salida and "/x'deepseek/" in salida
    # HTML: comenta también dentro de <script>/<style> y no toca URLs de atributos.
    from empaquetar_web import quitar_comentarios_agente_html
    html = '<a href="https://a.test/x//y">x</a><script>// deepseek\nconst u="https://b.test/"; // normal</script>'
    out = quitar_comentarios_agente_html(html)
    assert "deepseek" not in out and "https://a.test/x//y" in out and "https://b.test/" in out
    assert "// normal" in out


def test_strip_agente_css_y_html():
    css = '/* U3b: fuera */\na { content: "/* no */"; }\n/* normal */\n'
    salida = quitar_comentarios_agente("estudio.css", css)
    assert "U3b" not in salida
    assert '"/* no */"' in salida and "/* normal */" in salida
    html = '<script>/* Tema (U2a) */ var x = "https://a.test/"; // normal\n</script>'
    salida = quitar_comentarios_agente("estudio.html", html)
    assert "U2a" not in salida
    assert "https://a.test/" in salida and "// normal" in salida


def test_fuentes_propias_sin_marcadores_tras_strip():
    for path in sorted(ROOT.glob("app/estudio*.*")):
        if path.suffix not in {".mjs", ".js", ".css", ".html"}:
            continue
        salida = quitar_comentarios_agente(path.name, path.read_text(encoding="utf-8"))
        restos = [line for line in salida.splitlines() if MARCADORES_AGENTE.search(line)]
        assert restos == [], (path.name, restos[:2])


def test_web_publica_sin_comentarios_de_agentes():
    if not (WEB / "estudio.mjs").is_file():
        pytest.skip("sin build público: ejecuta publicar_estudio.py --publica y empaquetar_web.py")
    for path in sorted(WEB.glob("estudio*.*")):
        if path.suffix not in {".mjs", ".js", ".css", ".html"}:
            continue
        texto = path.read_text(encoding="utf-8")
        restos = [line.strip()[:120] for line in texto.splitlines() if MARCADORES_AGENTE.search(line)]
        assert restos == [], (path.name, restos[:2])
    # Sin packs de bloque duplicados en el build (cuando el índice es el nuevo).
    indice = WEB / "estudio-datos" / "indice.json"
    if indice.is_file():
        datos = json.loads(indice.read_text(encoding="utf-8"))
        assert not list((WEB / "estudio-datos").glob("descarga-bloque-*.json")) \
            if datos.get("downloadsFile") else True
