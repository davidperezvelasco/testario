"""Pruebas de la ruta /rag y el menú local en herramientas/servir_estudio.py."""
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
from urllib.parse import quote

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parent))
import rag_local
import rag_telegram
import servir_estudio as srv


DOC_SCHEMA = rag_local.SCHEMA


@pytest.fixture()
def doc_db(tmp_path: Path) -> Path:
    db_path = tmp_path / "doc-rag.sqlite3"
    with closing(sqlite3.connect(db_path)) as conn:
        conn.executescript(DOC_SCHEMA)
        rows = [
            ("1" * 64, "TAI", "3.1", "bases de datos", "tai-bd.pdf", 5, "sec-a", "PDF",
             "https://sede.inap.gob.es/tai-bd",
             "El modelo relacional SQL usa claves primarias y foráneas."),
            ("2" * 64, "GSI", "g2-t05", "bases de datos", "gsi-bd.pdf", 9, "", "PDF",
             "javascript:alert(1)",
             "Arquitectura ANSI/SPARC en bases de datos SQL para GSI."),
            ("3" * 64, "TAI/GSI", "1.1", "legislación", "comun-boe.pdf", 1, "", "PDF",
             "https://www.boe.es/diario_boe/txt.php?id=BOE-A-2026-1",
             "Convocatoria común TAI y GSI sobre modelo relacional SQL."),
            ("4" * 64, "TAI", "", "redes", "xss.pdf", 2, "", "PDF",
             None,
             "<b>TCP/IP</b> <script>alert('doc')</script> y redes."),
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


@pytest.fixture()
def tg_db(tmp_path: Path) -> Path:
    db_path = tmp_path / "tg-rag.sqlite3"
    with closing(sqlite3.connect(db_path)) as conn:
        rag_telegram.init_db(conn)
        messages = [
            ("101", "chat-tai.jsonl", "2025-03-10 09:30:00+01:00", "TAI",
             "Apuntes de modelo relacional SQL y normalización para examen TAI.",
             json.dumps(["https://ejemplo.es/recurso", "javascript:alert(2)", "data:text/html,hi"]),
             json.dumps(["resumen_sql.pdf", "nota<img src=x>.txt"])),
            ("102", "chat-gsi.jsonl", "2025-04-12 18:00:00+02:00", "GSI",
             "Duda sobre SQL avanzado y vistas materializadas en GSI.",
             json.dumps(["http://insecure.ejemplo.es/info"]),
             json.dumps([])),
            ("103", "chat-mixto.jsonl", "2025-05-01 12:00:00+02:00", "TAI/GSI",
             "Resumen compartido TAI/GSI sobre modelo relacional SQL y transacciones.",
             json.dumps([]),
             json.dumps(["tabla_comun.xlsx"])),
            ("104", "chat-otro.jsonl", "2025-05-02 10:00:00+02:00", "OTRO",
             "Consulta de otra oposición sobre SQL general.",
             json.dumps([]),
             json.dumps([])),
            ("105", "chat-xss.jsonl", "2025-05-03 10:00:00+02:00", "TAI",
             "Mensaje redes <script>alert('tg')</script> con JSON roto.",
             "{not-json",
             None),
        ]
        for mid, source_file, date, exam, text, links, attachments in messages:
            conn.execute(
                """INSERT INTO messages(
                    id, source_file, html, date, date_raw, academic_hint, exam,
                    text, links, attachments, char_count
                ) VALUES(?,?,?,?,?,?,?,?,?,?,?)""",
                (mid, source_file, "", date, date, 1, exam, text, links, attachments or "[]", len(text)),
            )
        conn.execute(
            """INSERT INTO telegram_fts(id, source_file, date, exam, text)
               SELECT id, source_file, date, exam, text FROM messages"""
        )
        conn.commit()
    return db_path


@contextmanager
def run_server(monkeypatch: pytest.MonkeyPatch, doc_path: Path, tg_path: Path, root: Path | None = None):
    monkeypatch.setattr(srv, "DEFAULT_DB", doc_path)
    monkeypatch.setattr(srv, "DEFAULT_TELEGRAM_DB", tg_path)
    if root is not None:
        monkeypatch.setattr(srv, "ROOT", root)
    directory = str(root if root is not None else srv.ROOT)
    server = ThreadingHTTPServer(("127.0.0.1", 0), partial(srv.Handler, directory=directory))
    thread = threading.Thread(target=server.serve_forever, daemon=True)
    thread.start()
    try:
        yield server.server_port
    finally:
        server.shutdown()
        server.server_close()
        thread.join(timeout=2)


def http_get(port: int, path: str, host: str | None = None) -> tuple[int, dict[str, str], str]:
    conn = HTTPConnection("127.0.0.1", port, timeout=5)
    try:
        headers = {"Host": host if host is not None else f"127.0.0.1:{port}"}
        conn.request("GET", path, headers=headers)
        resp = conn.getresponse()
        body = resp.read().decode("utf-8", errors="replace")
        hdrs = {k.lower(): v for k, v in resp.getheaders()}
        return resp.status, hdrs, body
    finally:
        conn.close()


def test_rag_combined_results_and_labels(monkeypatch: pytest.MonkeyPatch, doc_db: Path, tg_db: Path):
    with run_server(monkeypatch, doc_db, tg_db) as port:
        status, headers, body = http_get(port, "/rag?q=SQL")
        assert status == 200
        assert headers["cache-control"] == "no-store"
        assert headers["referrer-policy"] == "no-referrer"
        assert "default-src 'none'" in headers["content-security-policy"]

        # Sección Documentos
        assert 'id="documentos"' in body
        assert "tai-bd.pdf" in body
        assert "https://sede.inap.gob.es/tai-bd" in body
        assert "javascript:alert(1)" not in body  # official_url inseguro ignorado

        # Sección Telegram etiquetada
        assert 'id="telegram"' in body
        assert "Telegram (4)" in body
        assert "chat-tai.jsonl#101" in body
        assert "<strong>Fecha:</strong> 2025-03-10 09:30:00+01:00" in body
        assert "<strong>Archivo fuente:</strong> chat-tai.jsonl" in body
        assert "<strong>Examen:</strong> TAI" in body
        assert '<a href="https://ejemplo.es/recurso" rel="noopener noreferrer">https://ejemplo.es/recurso</a>' in body
        assert '<a href="http://insecure.ejemplo.es/info" rel="noopener noreferrer">http://insecure.ejemplo.es/info</a>' in body
        assert "<strong>Adjuntos:</strong> resumen_sql.pdf · nota&lt;img src=x&gt;.txt" in body
        # Esquemas peligrosos NO generan enlaces
        assert '<a href="javascript:' not in body
        assert '<a href="data:' not in body
        assert "<span>javascript:alert(2)</span>" in body
        assert "<span>data:text/html,hi</span>" in body


def test_rag_exam_filter_includes_shared_and_rejects_other(monkeypatch: pytest.MonkeyPatch, doc_db: Path, tg_db: Path):
    with run_server(monkeypatch, doc_db, tg_db) as port:
        status, _, body_tai = http_get(port, "/rag?q=SQL&exam=TAI")
        assert status == 200
        assert "tai-bd.pdf" in body_tai
        assert "comun-boe.pdf" in body_tai
        assert "gsi-bd.pdf" not in body_tai
        assert "chat-tai.jsonl#101" in body_tai
        assert "chat-mixto.jsonl#103" in body_tai
        assert "chat-gsi.jsonl#102" not in body_tai
        assert "chat-otro.jsonl#104" not in body_tai

        status, _, body_gsi = http_get(port, "/rag?q=SQL&exam=GSI")
        assert status == 200
        assert "gsi-bd.pdf" in body_gsi
        assert "comun-boe.pdf" in body_gsi
        assert "tai-bd.pdf" not in body_gsi
        assert "chat-gsi.jsonl#102" in body_gsi
        assert "chat-mixto.jsonl#103" in body_gsi
        assert "chat-tai.jsonl#101" not in body_gsi
        assert "chat-otro.jsonl#104" not in body_gsi

        # Examen no reconocido no rompe y vuelve a "Todo el fondo"
        status, _, body_any = http_get(port, "/rag?q=SQL&exam=INVALIDO")
        assert status == 200
        assert "chat-otro.jsonl#104" in body_any


def test_rag_html_escape_or_fallback_and_bad_json(monkeypatch: pytest.MonkeyPatch, doc_db: Path, tg_db: Path):
    with run_server(monkeypatch, doc_db, tg_db) as port:
        q = quote("redes <script>alert('q')</script>")
        status, _, body = http_get(port, f"/rag?q={q}")
        assert status == 200
        assert "<script>" not in body
        assert "&lt;script&gt;alert(&#x27;q&#x27;)&lt;/script&gt;" in body

        # Fallback OR para Telegram y escape de contenido de ambas bases
        status, _, body_redes = http_get(port, "/rag?q=" + quote("redes inexistente"))
        assert status == 200
        assert "mostrando resultados con alguna" in body_redes
        assert "chat-xss.jsonl#105" in body_redes
        assert "<script>alert('tg')</script>" not in body_redes
        assert "&lt;script&gt;alert(&#x27;tg&#x27;)&lt;/script&gt;" in body_redes

        status, _, body_doc = http_get(port, "/rag?q=redes")
        assert status == 200
        assert "<script>alert('doc')</script>" not in body_doc
        assert "&lt;script&gt;alert(&#x27;doc&#x27;)&lt;/script&gt;" in body_doc


def test_rag_host_validation(monkeypatch: pytest.MonkeyPatch, doc_db: Path, tg_db: Path):
    with run_server(monkeypatch, doc_db, tg_db) as port:
        status, _, _ = http_get(port, "/rag?q=SQL", host="evil.example")
        assert status == 404
        status, _, _ = http_get(port, "/rag?q=SQL", host="127.0.0.1:1")
        assert status == 404
        status, _, _ = http_get(port, "/rag?q=SQL", host=f"localhost:{port}")
        assert status == 200


def test_rag_missing_and_corrupt_databases(monkeypatch: pytest.MonkeyPatch, doc_db: Path, tg_db: Path, tmp_path: Path):
    missing_doc = tmp_path / "no-doc.sqlite3"
    missing_tg = tmp_path / "no-tg.sqlite3"
    corrupt_doc = tmp_path / "corrupt-doc.sqlite3"
    corrupt_tg = tmp_path / "corrupt-tg.sqlite3"
    corrupt_doc.write_bytes(b"no es sqlite")
    corrupt_tg.write_bytes(b"tampoco es sqlite")

    # Solo documental presente
    with run_server(monkeypatch, doc_db, missing_tg) as port:
        status, _, body = http_get(port, "/rag?q=SQL")
        assert status == 200
        assert "tai-bd.pdf" in body
        assert "El índice de Telegram no está disponible." in body

    # Solo Telegram presente
    with run_server(monkeypatch, missing_doc, tg_db) as port:
        status, _, body = http_get(port, "/rag?q=SQL")
        assert status == 200
        assert "El índice documental no está disponible." in body
        assert "chat-tai.jsonl#101" in body

    # Telegram corrupto, documental sano
    with run_server(monkeypatch, doc_db, corrupt_tg) as port:
        status, _, body = http_get(port, "/rag?q=SQL")
        assert status == 200
        assert "tai-bd.pdf" in body
        assert "El índice de Telegram no está disponible." in body

    # Documental corrupto, Telegram sano
    with run_server(monkeypatch, corrupt_doc, tg_db) as port:
        status, _, body = http_get(port, "/rag?q=SQL")
        assert status == 200
        assert "El índice documental no está disponible." in body
        assert "chat-tai.jsonl#101" in body

    # Ambas ausentes
    with run_server(monkeypatch, missing_doc, missing_tg) as port:
        status, _, body = http_get(port, "/rag?q=SQL")
        assert status == 503
        assert "El índice documental no está disponible." in body
        assert "El índice de Telegram no está disponible." in body

    # Ambas corruptas
    with run_server(monkeypatch, corrupt_doc, corrupt_tg) as port:
        status, _, _ = http_get(port, "/rag?q=SQL")
        assert status == 503


def test_menu_links_in_estudio_html(monkeypatch: pytest.MonkeyPatch, doc_db: Path, tg_db: Path, tmp_path: Path):
    fake_root = tmp_path / "web"
    app_dir = fake_root / "app"
    app_dir.mkdir(parents=True)
    (app_dir / "estudio.html").write_text(
        '<!doctype html><html><body><h3 class="mas-group-title">Consulta</h3></body></html>',
        encoding="utf-8",
    )
    missing = tmp_path / "absent.sqlite3"

    with run_server(monkeypatch, doc_db, tg_db, root=fake_root) as port:
        status, _, body = http_get(port, "/app/estudio.html")
        assert status == 200
        assert 'href="/rag"' in body
        assert 'href="/rag#telegram"' in body

    with run_server(monkeypatch, missing, tg_db, root=fake_root) as port:
        status, _, body = http_get(port, "/app/estudio.html")
        assert status == 200
        assert 'href="/rag"' in body
        assert 'href="/rag#telegram"' in body

    with run_server(monkeypatch, doc_db, missing, root=fake_root) as port:
        status, _, body = http_get(port, "/app/estudio.html")
        assert status == 200
        assert 'href="/rag"' in body
        assert 'href="/rag#telegram"' not in body

    with run_server(monkeypatch, missing, missing, root=fake_root) as port:
        status, _, body = http_get(port, "/app/estudio.html")
        assert status == 200
        assert 'href="/rag"' not in body


def test_search_telegram_helper_and_read_only(tg_db: Path):
    assert srv.search_telegram(tg_db, "   ") == ([], False)
    results, used_or = srv.search_telegram(tg_db, "vistas materializadas", exam="GSI")
    assert used_or is False
    assert [r["id"] for r in results] == ["102"]

    # Debe coincidir con rag_telegram.search_with_fallback y respetar TAI/GSI
    expected_tai, expected_or = rag_telegram.search_with_fallback(tg_db, "SQL", exam="TAI")
    assert srv.search_telegram(tg_db, "SQL", exam="TAI") == (expected_tai, expected_or)
    assert {r["id"] for r in expected_tai} == {"101", "103"}

    results_or, used_or = srv.search_telegram(tg_db, "vistas normalización", exam="")
    assert used_or is True
    assert {r["id"] for r in results_or} == {"101", "102"}

    # JSON roto no rompe la búsqueda
    broken, _ = srv.search_telegram(tg_db, "redes", exam="TAI")
    assert broken[0]["links"] == []
    assert broken[0]["attachments"] == []

    # Verifica modo solo lectura
    with closing(rag_telegram.read_only(tg_db)) as conn:
        with pytest.raises(sqlite3.OperationalError):
            conn.execute("DELETE FROM messages")
