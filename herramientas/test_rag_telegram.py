"""Tests unitarios para herramientas/rag_telegram.py."""

from __future__ import annotations

from contextlib import closing
import json
import sqlite3
import sys
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parent))
import rag_telegram as rt


def _write_jsonl(path: Path, records: list[dict]) -> Path:
    with path.open("w", encoding="utf-8") as fh:
        for rec in records:
            fh.write(json.dumps(rec, ensure_ascii=False) + "\n")
    return path


def test_index_dedupe_filter_and_html_entities(tmp_path: Path, capsys: pytest.CaptureFixture[str]) -> None:
    db_path = tmp_path / "tg.sqlite3"
    jsonl_path = _write_jsonl(
        tmp_path / "sample.jsonl",
        [
            {
                "id": "m1",
                "html": "messages.html",
                "date": "2024-01-10 10:00:00",
                "academic_hint": True,
                "links": ["https://ejemplo.es/tai"],
                "attachments": [],
                "text": "Temario oficial de TAI bloque III sobre redes y TCP/IP.",
            },
            # Duplicado por (source_file, id)
            {
                "id": "m1",
                "html": "messages.html",
                "date": "2024-01-10 10:00:00",
                "academic_hint": True,
                "links": [],
                "attachments": [],
                "text": "Temario oficial de TAI bloque III sobre redes y TCP/IP.",
            },
            # Duplicado exacto de texto con distinto id
            {
                "id": "m1_dup",
                "html": "messages.html",
                "date": "2024-01-10 10:01:00",
                "academic_hint": True,
                "links": [],
                "attachments": [],
                "text": "Temario oficial de TAI bloque III sobre redes y TCP/IP.",
            },
            # Sin text, derivado de html con entidades
            {
                "id": "m2",
                "html": "<p>Examen <b>GSI</b> &amp; gesti&oacute;n de sistemas e inform&aacute;tica</p>",
                "date": "2024-02-15 12:00:00",
                "academic_hint": False,
                "links": [],
                "attachments": ["supuesto.pdf"],
            },
            # Ambos TAI y GSI
            {
                "id": "m3",
                "html": "messages.html",
                "date": "2024-03-01 09:00:00",
                "academic_hint": False,
                "links": [],
                "attachments": [],
                "text": "Comparativa entre plazas de TAI y GSI en la convocatoria AGE.",
            },
            # Ruido corto sin academic_hint
            {
                "id": "m_noise",
                "html": "messages.html",
                "date": "2024-03-02 09:00:00",
                "academic_hint": False,
                "links": [],
                "attachments": [],
                "text": "ok gracias",
            },
        ],
    )

    rc = rt.main(["--db", str(db_path), "index", str(jsonl_path)])
    assert rc == 0
    out = json.loads(capsys.readouterr().out)
    assert out["total_read"] == 6
    assert out["indexed"] == 3
    assert out["skipped_dup_key"] == 1
    assert out["skipped_dup_text"] == 1
    assert out["skipped_noise"] == 1

    # Con --all debe incluir el ruido
    rc_all = rt.main(["--db", str(tmp_path / "tg_all.sqlite3"), "index", "--all", str(jsonl_path)])
    assert rc_all == 0
    out_all = json.loads(capsys.readouterr().out)
    assert out_all["indexed"] == 4


def test_search_and_stats(tmp_path: Path, capsys: pytest.CaptureFixture[str]) -> None:
    db_path = tmp_path / "tg.sqlite3"
    jsonl_path = _write_jsonl(
        tmp_path / "sample.jsonl",
        [
            {
                "id": "m1",
                "html": "messages.html",
                "date": "2024-01-10 10:00:00",
                "academic_hint": True,
                "links": ["https://ejemplo.es/tai"],
                "attachments": [],
                "text": 'Pregunta sobre "protocolo HTTP" y arquitectura TAI.',
            },
            {
                "id": "m2",
                "html": "messages.html",
                "date": "2024-02-20 11:00:00",
                "academic_hint": False,
                "links": [],
                "attachments": ["doc.pdf"],
                "text": "Supuesto práctico de GSI sobre bases de datos relacionales.",
            },
        ],
    )

    assert rt.main(["--db", str(db_path), "index", str(jsonl_path)]) == 0
    capsys.readouterr()

    # Búsqueda con filtro --exam y comillas
    assert rt.main(["--db", str(db_path), "search", '"protocolo"', "--exam", "TAI", "--json"]) == 0
    res = json.loads(capsys.readouterr().out)
    assert len(res) == 1
    assert res[0]["id"] == "m1"
    assert res[0]["exam"] == "TAI"
    assert res[0]["links"] == ["https://ejemplo.es/tai"]

    # Consulta vacía debe fallar
    assert rt.main(["--db", str(db_path), "search", "   "]) == 2
    capsys.readouterr()

    # Stats
    assert rt.main(["--db", str(db_path), "stats"]) == 0
    stats = json.loads(capsys.readouterr().out)
    assert stats["total"] == 2
    assert stats["by_exam"] == {"TAI": 1, "GSI": 1}
    assert stats["academic_hint"] == {"with": 1, "without": 1}
    assert stats["date_range"] == {"min": "2024-01-10 10:00:00", "max": "2024-02-20 11:00:00"}
    assert stats["with_links"] == 1
    assert stats["with_attachments"] == 1


def test_html_dates_classification_and_or_fallback(
    tmp_path: Path, capsys: pytest.CaptureFixture[str]
) -> None:
    # strip_html elimina script/style y respeta br/entidades
    cleaned = rt.strip_html(
        "<style>.x{color:red}</style><script>alert(1)</script><p>Hola<br>Espa&ntilde;a &amp; TAI</p>"
    )
    assert cleaned == "Hola España & TAI"

    # Truncado seguro sin partir palabra
    long_text = ("palabra " * 2050).strip()
    truncated = rt._safe_truncate(long_text, max_len=100)
    assert len(truncated) <= 100
    assert not truncated.endswith("palabr")

    # Clasificación robusta con acentos, eñes y HTML
    assert rt.classify_exam("técnicos auxiliares de informática", "", [], False) == "TAI"
    assert rt.classify_exam("tecnicos auxiliares de informatica", "", [], False) == "TAI"
    assert rt.classify_exam("", "<p>Gesti&oacute;n de sistemas</p>", [], False) == "GSI"
    assert rt.classify_exam("oposición en España", "", [], False) == "OTRO"
    assert rt.classify_exam("mensaje cualquiera sin contexto", "", [], False) == "SIN_CLASIFICAR"

    # Normalización de fechas DD.MM.YYYY HH:MM:SS UTC+01:00 y orden cronológico real
    db_path = tmp_path / "tg_dates.sqlite3"
    jsonl_path = _write_jsonl(
        tmp_path / "dates.jsonl",
        [
            {
                "id": "d1",
                "html": "messages.html",
                "date": "31.12.2019 23:59:59 UTC+01:00",
                "academic_hint": True,
                "links": [],
                "attachments": [],
                "text": "Convocatoria TAI sobre redes y protocolos de comunicación.",
            },
            {
                "id": "d2",
                "html": "messages.html",
                "date": "01.02.2024 09:00:00 UTC+01:00",
                "academic_hint": True,
                "links": [],
                "attachments": [],
                "text": "Resumen de bases de datos relacionales para examen TAI.",
            },
        ],
    )
    assert rt.main(["--db", str(db_path), "index", str(jsonl_path)]) == 0
    capsys.readouterr()

    assert rt.main(["--db", str(db_path), "stats"]) == 0
    stats = json.loads(capsys.readouterr().out)
    assert stats["date_range"] == {
        "min": "2019-12-31 23:59:59+01:00",
        "max": "2024-02-01 09:00:00+01:00",
    }

    # Fallback OR cuando AND no da resultados
    assert rt.main(["--db", str(db_path), "search", "redes relacionales", "--exam", "TAI"]) == 0
    out_txt = capsys.readouterr().out
    assert "mostrando resultados con OR" in out_txt
    assert "d1" in out_txt or "d2" in out_txt

    assert rt.main(["--db", str(db_path), "search", "redes relacionales", "--exam", "TAI", "--json"]) == 0
    out_json = json.loads(capsys.readouterr().out)
    assert len(out_json) == 2


def test_public_search_api_read_only_shared_exam_and_bad_json(tmp_path: Path) -> None:
    db_path = tmp_path / "tg_api.sqlite3"
    with closing(sqlite3.connect(db_path)) as conn:
        rt.init_db(conn)
        rows = [
            ("1", "c1.jsonl", "2025-01-10 10:00:00+01:00", "TAI",
             "Duda sobre SQL y normalización en TAI.",
             json.dumps(["https://ejemplo.es/a"]), json.dumps(["guia.pdf"])),
            ("2", "c2.jsonl", "2025-02-10 10:00:00+01:00", "GSI",
             "Duda sobre SQL avanzado y triggers en GSI.",
             "{json-roto", None),
            ("3", "c3.jsonl", "2025-03-10 10:00:00+01:00", "TAI/GSI",
             "Resumen compartido TAI/GSI sobre SQL y transacciones.",
             json.dumps([]), json.dumps(["tabla.xlsx"])),
            ("4", "c4.jsonl", "2025-04-10 10:00:00+01:00", "OTRO",
             "Mensaje ajeno sobre SQL general.",
             json.dumps([]), json.dumps([])),
        ]
        for mid, src, dt, ex, txt, links, atts in rows:
            conn.execute(
                """INSERT INTO messages(
                    id, source_file, html, date, date_raw, academic_hint, exam,
                    text, links, attachments, char_count
                ) VALUES(?,?,?,?,?,?,?,?,?,?,?)""",
                (mid, src, "", dt, dt, 1, ex, txt, links, atts or "[]", len(txt)),
            )
        conn.execute(
            """INSERT INTO telegram_fts(id, source_file, date, exam, text)
               SELECT id, source_file, date, exam, text FROM messages"""
        )
        conn.commit()

    # API pública: lista homogénea y filtro exam incluyendo TAI/GSI
    res_tai = rt.search(db_path, "SQL", exam="TAI", limit=10)
    assert {r["id"] for r in res_tai} == {"1", "3"}
    expected_keys = {"id", "date", "source_file", "exam", "extract", "links", "attachments", "score"}
    for item in res_tai:
        assert set(item.keys()) == expected_keys
        assert isinstance(item["links"], list)
        assert isinstance(item["attachments"], list)

    res_gsi = rt.search(db_path, "SQL", exam="GSI", limit=10)
    assert {r["id"] for r in res_gsi} == {"2", "3"}
    broken = next(r for r in res_gsi if r["id"] == "2")
    assert broken["links"] == []
    assert broken["attachments"] == []

    # Fallback AND -> OR y consulta vacía
    assert rt.search_with_fallback(db_path, "   ") == ([], False)
    res_or, used_or = rt.search_with_fallback(db_path, "normalización triggers", exam="")
    assert used_or is True
    assert {r["id"] for r in res_or} == {"1", "2"}

    # Filtro exacto TAI/GSI y límite válido
    res_shared, used_or_s = rt.search_with_fallback(db_path, "SQL", exam="TAI/GSI", limit=100)
    assert used_or_s is False
    assert [r["id"] for r in res_shared] == ["3"]

    with pytest.raises(ValueError):
        rt.search(db_path, "SQL", limit=True)

    # Modo solo lectura real
    with closing(rt.read_only(db_path)) as ro_conn:
        with pytest.raises(sqlite3.OperationalError):
            ro_conn.execute("DELETE FROM messages")
