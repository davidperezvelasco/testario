"""Pruebas del endpoint POST /api/duda y del tutor de dudas en /rag."""
from __future__ import annotations

from contextlib import closing, contextmanager
from functools import partial
from http.client import HTTPConnection
from http.server import ThreadingHTTPServer
import json
from pathlib import Path
import sqlite3
import sys
import threading

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parent))
import rag_local
import servir_estudio as srv


@pytest.fixture()
def doc_db(tmp_path: Path) -> Path:
    db_path = tmp_path / "duda-rag.sqlite3"
    with closing(sqlite3.connect(db_path)) as conn:
        conn.executescript(rag_local.SCHEMA)
        rows = [
            ("a" * 64, "TAI", "3.1", "bases de datos", "tai-sql-1.pdf", 3, "sec-1", "PDF",
             "https://sede.inap.gob.es/tai-sql-1",
             "El modelo relacional SQL utiliza claves primarias y foráneas para integridad referencial."),
            ("b" * 64, "TAI", "3.2", "bases de datos", "tai-sql-2.pdf", 7, "sec-2", "PDF",
             "https://www.boe.es/diario_boe/txt.php?id=BOE-A-2026-10",
             "La normalización SQL reduce la redundancia mediante formas normales en el modelo relacional."),
            ("c" * 64, "TAI", "3.3", "bases de datos", "tai-sql-3.pdf", 11, "", "PDF",
             "javascript:alert(1)",
             "Las transacciones SQL garantizan propiedades ACID en bases de datos relacionales."),
            ("d" * 64, "GSI", "g2-t05", "bases de datos", "gsi-sql-4.pdf", 14, "", "PDF",
             "https://administracionelectronica.gob.es/gsi-sql",
             "El optimizador SQL de consultas evalúa planes de ejecución y costes en GSI."),
            ("e" * 64, "TAI/GSI", "3.4", "bases de datos", "comun-sql-5.pdf", 2, "", "PDF",
             "https://sede.inap.gob.es/comun-sql-5",
             "Los índices SQL tipo B-tree aceleran búsquedas en tablas grandes para TAI y GSI."),
            ("f" * 64, "TAI/GSI", "3.5", "bases de datos", "comun-sql-6.pdf", 21, "", "PDF",
             None,
             "El aislamiento SQL controla lecturas sucias, no repetibles y fantasmas entre transacciones."),
        ]
        for sha, exam, topic, matter, title, page, anchor, method, url, body in rows:
            path = str(tmp_path / title)
            conn.execute(
                "INSERT INTO routes VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)",
                (path, -1, title, 100, 1, ".pdf", None, exam, url, 1, sha, "indexed", None),
            )
            conn.execute("INSERT INTO documents VALUES(?,?,?,?,?)", (sha, method, "indexed", "{}", 1))
            cur = conn.execute(
                "INSERT INTO passages VALUES(?,?,?,?,?,?,?,?)",
                (sha, page, anchor, method, matter, topic, title, body),
            )
            conn.execute("INSERT INTO passage_ids VALUES(?,?)", (sha, cur.lastrowid))
        conn.commit()
    return db_path


@contextmanager
def run_server(monkeypatch: pytest.MonkeyPatch, doc_path: Path, tg_path: Path):
    monkeypatch.setattr(srv, "DEFAULT_DB", doc_path)
    monkeypatch.setattr(srv, "DEFAULT_TELEGRAM_DB", tg_path)
    server = ThreadingHTTPServer(("127.0.0.1", 0), partial(srv.Handler, directory=str(srv.ROOT)))
    thread = threading.Thread(target=server.serve_forever, daemon=True)
    thread.start()
    try:
        yield server.server_port
    finally:
        server.shutdown()
        server.server_close()
        thread.join(timeout=2)


def http_request(
    port: int,
    method: str,
    path: str,
    *,
    body: bytes | str | None = None,
    headers: dict[str, str] | None = None,
) -> tuple[int, dict[str, str], str]:
    conn = HTTPConnection("127.0.0.1", port, timeout=5)
    try:
        req_headers = {"Host": f"127.0.0.1:{port}"}
        if headers:
            req_headers.update(headers)
        if isinstance(body, str):
            body_bytes = body.encode("utf-8")
        else:
            body_bytes = body
        conn.request(method, path, body=body_bytes, headers=req_headers)
        resp = conn.getresponse()
        raw = resp.read().decode("utf-8", errors="replace")
        hdrs = {k.lower(): v for k, v in resp.getheaders()}
        return resp.status, hdrs, raw
    finally:
        conn.close()


def _assert_api_security_headers(headers: dict[str, str]) -> None:
    assert headers.get("cache-control") == "no-store"
    assert headers.get("x-content-type-options") == "nosniff"
    assert headers.get("content-security-policy") == "default-src 'none'"


def test_duda_200_with_citations_and_limit_5(monkeypatch: pytest.MonkeyPatch, doc_db: Path, tmp_path: Path):
    missing_tg = tmp_path / "no-tg.sqlite3"
    with run_server(monkeypatch, doc_db, missing_tg) as port:
        payload = json.dumps({"consulta": "SQL"}).encode("utf-8")
        status, headers, raw = http_request(
            port,
            "POST",
            "/api/duda",
            body=payload,
            headers={
                "Content-Type": "application/json; charset=utf-8",
                "Origin": f"http://127.0.0.1:{port}",
            },
        )
        assert status == 200
        _assert_api_security_headers(headers)
        assert headers["content-type"].startswith("application/json")

        data = json.loads(raw)
        assert data["consulta"] == "SQL"
        assert data["respuesta_tipo"] == "recuperacion"
        assert isinstance(data["aviso"], str) and "sin generación con LLM" in data["aviso"]
        fuentes = data["fuentes"]
        assert 1 <= len(fuentes) <= 5
        expected_keys = {"titulo", "archivo", "pagina", "extracto", "sha", "official_url", "score"}
        for fuente in fuentes:
            assert set(fuente.keys()) == expected_keys
            assert not fuente["official_url"].startswith("javascript:")
            if fuente["official_url"]:
                assert fuente["official_url"].startswith("https://")
            assert isinstance(fuente["sha"], str) and len(fuente["sha"]) == 64


def test_duda_exam_filter_and_empty_results(monkeypatch: pytest.MonkeyPatch, doc_db: Path, tmp_path: Path):
    missing_tg = tmp_path / "no-tg.sqlite3"
    with run_server(monkeypatch, doc_db, missing_tg) as port:
        status, _, raw = http_request(
            port,
            "POST",
            "/api/duda",
            body=json.dumps({"consulta": "SQL", "exam": "GSI"}),
            headers={"Content-Type": "application/json", "Origin": f"http://localhost:{port}"},
        )
        assert status == 200
        archivos = {f["archivo"] for f in json.loads(raw)["fuentes"]}
        assert "gsi-sql-4.pdf" in archivos
        assert "tai-sql-1.pdf" not in archivos

        status, _, raw_empty = http_request(
            port,
            "POST",
            "/api/duda",
            body=json.dumps({"consulta": "zxqvbnm_inexistente"}),
            headers={"Content-Type": "application/json"},
        )
        assert status == 200
        data_empty = json.loads(raw_empty)
        assert data_empty["fuentes"] == []
        assert "No se encontraron pasajes relevantes" in data_empty["aviso"]


def test_duda_validation_errors(monkeypatch: pytest.MonkeyPatch, doc_db: Path, tmp_path: Path):
    missing_tg = tmp_path / "no-tg.sqlite3"
    with run_server(monkeypatch, doc_db, missing_tg) as port:
        # Consulta vacía
        status, headers, _ = http_request(
            port, "POST", "/api/duda",
            body=json.dumps({"consulta": "   "}),
            headers={"Content-Type": "application/json"},
        )
        assert status == 400
        _assert_api_security_headers(headers)

        # Consulta > 500 caracteres
        status, headers, _ = http_request(
            port, "POST", "/api/duda",
            body=json.dumps({"consulta": "a" * 501}),
            headers={"Content-Type": "application/json"},
        )
        assert status == 400
        _assert_api_security_headers(headers)

        # Content-Type incorrecto
        status, headers, _ = http_request(
            port, "POST", "/api/duda",
            body=json.dumps({"consulta": "SQL"}),
            headers={"Content-Type": "text/plain"},
        )
        assert status == 415
        _assert_api_security_headers(headers)

        # JSON inválido
        status, headers, _ = http_request(
            port, "POST", "/api/duda",
            body="{roto",
            headers={"Content-Type": "application/json"},
        )
        assert status == 400
        _assert_api_security_headers(headers)

        # JSON no objeto
        status, _, _ = http_request(
            port, "POST", "/api/duda",
            body=json.dumps(["SQL"]),
            headers={"Content-Type": "application/json"},
        )
        assert status == 400

        # Cuerpo > 8 KB
        big_body = json.dumps({"consulta": "SQL", "relleno": "x" * 9000}).encode("utf-8")
        assert len(big_body) > 8192
        status, headers, _ = http_request(
            port, "POST", "/api/duda",
            body=big_body,
            headers={"Content-Type": "application/json"},
        )
        assert status == 413
        _assert_api_security_headers(headers)


def test_duda_method_host_and_origin_guards(monkeypatch: pytest.MonkeyPatch, doc_db: Path, tmp_path: Path):
    missing_tg = tmp_path / "no-tg.sqlite3"
    with run_server(monkeypatch, doc_db, missing_tg) as port:
        # Método incorrecto GET / HEAD
        status, headers, _ = http_request(port, "GET", "/api/duda")
        assert status == 405
        assert headers.get("allow") == "POST"
        _assert_api_security_headers(headers)

        status, headers, _ = http_request(port, "HEAD", "/api/duda")
        assert status == 405
        assert headers.get("allow") == "POST"
        _assert_api_security_headers(headers)

        # Host ajeno
        status, _, _ = http_request(
            port, "POST", "/api/duda",
            body=json.dumps({"consulta": "SQL"}),
            headers={"Host": "evil.example", "Content-Type": "application/json"},
        )
        assert status == 404

        # Origin ajeno / null / puerto distinto
        for bad_origin in ("https://evil.example", "null", "http://127.0.0.1:1"):
            status, headers, _ = http_request(
                port, "POST", "/api/duda",
                body=json.dumps({"consulta": "SQL"}),
                headers={"Origin": bad_origin, "Content-Type": "application/json"},
            )
            assert status == 403
            _assert_api_security_headers(headers)


def test_duda_missing_and_corrupt_rag_returns_503(monkeypatch: pytest.MonkeyPatch, tmp_path: Path):
    missing_doc = tmp_path / "no-doc.sqlite3"
    corrupt_doc = tmp_path / "corrupt-doc.sqlite3"
    corrupt_doc.write_bytes(b"no es sqlite")
    missing_tg = tmp_path / "no-tg.sqlite3"

    for bad_db in (missing_doc, corrupt_doc):
        with run_server(monkeypatch, bad_db, missing_tg) as port:
            status, headers, raw = http_request(
                port, "POST", "/api/duda",
                body=json.dumps({"consulta": "SQL"}),
                headers={"Content-Type": "application/json"},
            )
            assert status == 503
            _assert_api_security_headers(headers)
            data = json.loads(raw)
            assert data.get("error")


def test_rag_page_contains_tutor_section_and_csp_nonce(monkeypatch: pytest.MonkeyPatch, doc_db: Path, tmp_path: Path):
    missing_tg = tmp_path / "no-tg.sqlite3"
    with run_server(monkeypatch, doc_db, missing_tg) as port:
        status, headers, body = http_request(port, "GET", "/rag")
        assert status == 200
        assert headers.get("x-content-type-options") == "nosniff"
        csp = headers.get("content-security-policy", "")
        assert "default-src 'none'" in csp
        assert "connect-src 'self'" in csp
        assert "script-src 'nonce-" in csp
        assert 'id="tutor-dudas"' in body
        assert 'id="duda-form"' in body
        assert 'action="/api/duda"' in body
        assert "<script>" not in body
