"""Pruebas unitarias de herramientas/rag_estudio.py usando bases y bancos temporales."""
from __future__ import annotations

from contextlib import closing
import hashlib
import json
import os
from pathlib import Path
import sqlite3
import subprocess
import sys

import pytest

import rag_estudio
import rag_telegram


SCHEMA = """
CREATE TABLE routes(
    path TEXT NOT NULL, member INTEGER NOT NULL, name TEXT NOT NULL,
    size INTEGER NOT NULL, stamp INTEGER NOT NULL, ext TEXT NOT NULL, crc INTEGER,
    exam TEXT NOT NULL, official_url TEXT, active INTEGER NOT NULL DEFAULT 1,
    sha TEXT, state TEXT NOT NULL, detail TEXT, PRIMARY KEY(path,member));
CREATE INDEX route_sha ON routes(sha,active);
CREATE TABLE documents(
    sha TEXT PRIMARY KEY, method TEXT NOT NULL, state TEXT NOT NULL, detail TEXT,
    section_count INTEGER NOT NULL);
CREATE VIRTUAL TABLE passages USING fts5(
    sha UNINDEXED, page UNINDEXED, anchor UNINDEXED, method UNINDEXED,
    matter UNINDEXED, topic UNINDEXED, title, body,
    tokenize='unicode61 remove_diacritics 2');
CREATE TABLE passage_ids(
    sha TEXT NOT NULL, passage INTEGER PRIMARY KEY);
CREATE INDEX passage_sha ON passage_ids(sha);
CREATE TABLE inventory_errors(path TEXT PRIMARY KEY, detail TEXT NOT NULL);
"""

SHA_TAI_SQL = "a" * 64
SHA_TAI_UNTAGGED = "b" * 64
SHA_GSI_BD = "c" * 64
SHA_SHARED = "d" * 64
SHA_OTHER = "e" * 64


@pytest.fixture()
def mini_db(tmp_path: Path) -> Path:
    db_path = tmp_path / "mini-rag.sqlite3"
    with closing(sqlite3.connect(db_path)) as conn:
        conn.executescript(SCHEMA)
        routes = [
            (str(tmp_path / "tai-sql.pdf"), -1, "apuntes/tai-sql.pdf", 1200, 1, ".pdf", None,
             "TAI", "https://sede.inap.gob.es/tai-sql", 1, SHA_TAI_SQL, "indexed", None),
            (str(tmp_path / "tai-libre.pdf"), -1, "apuntes/tai-libre.pdf", 900, 1, ".pdf", None,
             "TAI", None, 1, SHA_TAI_UNTAGGED, "indexed", None),
            (str(tmp_path / "g2-t05-bd.pdf"), -1, "gsi/g2-t05-bd.pdf", 1500, 1, ".pdf", None,
             "GSI", "https://sede.inap.gob.es/gsi-g2-t05", 1, SHA_GSI_BD, "indexed", None),
            (str(tmp_path / "boe-comun.pdf"), -1, "normativa/BOE-A-2026-24839.pdf", 2000, 1, ".pdf", None,
             "TAI/GSI", "https://www.boe.es/diario_boe/txt.php?id=BOE-A-2026-24839", 1, SHA_SHARED, "indexed", None),
            (str(tmp_path / "otro.pdf"), -1, "otro/ajeno.pdf", 500, 1, ".pdf", None,
             "OTRO", None, 1, SHA_OTHER, "indexed", None),
            (str(tmp_path / "pendiente.pdf"), -1, "tai/pendiente.pdf", 300, 1, ".pdf", None,
             "TAI", None, 1, None, "pending", None),
        ]
        conn.executemany("INSERT INTO routes VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)", routes)
        docs = [
            (SHA_TAI_SQL, "PDF", "indexed", "{}", 1),
            (SHA_TAI_UNTAGGED, "PDF", "indexed", "{}", 1),
            (SHA_GSI_BD, "PDF", "indexed", "{}", 1),
            (SHA_SHARED, "PDF", "indexed", "{}", 1),
            (SHA_OTHER, "PDF", "indexed", "{}", 1),
        ]
        conn.executemany("INSERT INTO documents VALUES(?,?,?,?,?)", docs)
        passages = [
            (SHA_TAI_SQL, 12, "sec-1", "PDF", "bases de datos", "3.1",
             "tai-sql.pdf", "El modelo relacional organiza los datos en relaciones con clave primaria y normalización 3FN."),
            (SHA_TAI_UNTAGGED, 4, "", "PDF", "bases de datos", "",
             "tai-libre.pdf", "La integridad referencial en el modelo relacional exige claves foráneas válidas."),
            (SHA_GSI_BD, 7, "apartado-2", "PDF", "bases de datos", "",
             "g2-t05.pdf", "La arquitectura ANSI/SPARC separa nivel externo, conceptual e interno en un SGBD relacional."),
            (SHA_SHARED, 1, "", "PDF", "legislación", "1.1",
             "BOE-A-2026-24839.pdf", "Convocatoria común TAI y GSI sobre derechos fundamentales y Constitución Española."),
            (SHA_OTHER, 1, "", "PDF", "bases de datos", "3.1",
             "ajeno.pdf", "Documento de otra oposición sobre modelo relacional excluido de TAI y GSI."),
        ]
        for sha, page, anchor, method, matter, topic, title, body in passages:
            cur = conn.execute(
                "INSERT INTO passages VALUES(?,?,?,?,?,?,?,?)",
                (sha, page, anchor, method, matter, topic, title, body),
            )
            conn.execute("INSERT INTO passage_ids VALUES(?,?)", (sha, cur.lastrowid))
        conn.execute("INSERT INTO inventory_errors VALUES(?,?)", ("E:/inaccesible", "permiso denegado"))
        conn.commit()
    return db_path


@pytest.fixture()
def mini_bank(tmp_path: Path) -> Path:
    bank_dir = tmp_path / "estudio-datos"
    bank_dir.mkdir()
    b1 = [
        {
            "id": "tai-q1",
            "e": "¿Cuál de las siguientes funciones NO corresponde al Rey según la Constitución?",
            "o": ["Sancionar leyes", "Aprobar presupuestos", "Convocar referéndum", "Expedir decretos"],
            "c": 1,
            "b": "b1",
            "t": "b1-t01",
            "exam": "web:TAI_ejer_libre_AGE_2024",
            "f": "TAI 2024",
            "year": 2024,
            "proof": "oficial",
            "keyState": "definitiva",
            "x": "Aprobar los Presupuestos corresponde a las Cortes Generales según la Constitución.",
        },
        {
            "id": "tai-bad-key",
            "e": "Pregunta sin clave válida para excluir en perfil.",
            "o": ["A", "B", "C", "D"],
            "c": None,
            "b": "b1",
            "t": "b1-t01",
            "exam": "web:TAI_ejer_libre_AGE_2024",
            "year": 2024,
        },
        {
            "id": "tai-unverified",
            "e": "Pregunta sin verificar.",
            "o": ["A", "B", "C", "D"],
            "c": 0,
            "b": "b1",
            "t": "b1-t01",
            "exam": "web:TAI_ejer_libre_AGE_2024",
            "proof": "sin verificar",
            "keyState": "sin_verificar",
            "year": 2024,
        },
        {
            "id": "gsi-q1",
            "e": "Según el artículo 62 de la Constitución Española, señale la afirmación correcta:",
            "o": ["Opción uno", "Opción dos", "Opción tres", "Opción cuatro"],
            "c": 2,
            "b": "b1",
            "t": "g1-t01",
            "exam": "INAP · GSI libre 2025 · primer ejercicio",
            "f": "INAP · GSI libre 2025 · pregunta 1",
            "year": 2025,
            "proof": "oficial",
            "keyState": "definitiva",
            "x": "Justificación de la opción tres conforme al artículo 62 de la Constitución.",
        },
        {
            "id": "gsi-discrepancia",
            "e": "Pregunta antigua con discrepancia normativa.",
            "o": ["A", "B", "C", "D"],
            "c": 0,
            "b": "b1",
            "t": "g1-t01",
            "exam": "INAP · GSI libre 2003 · primer ejercicio",
            "year": 2003,
            "proof": "oficial",
            "keyState": "definitiva",
            "vigencia": "discrepancia",
        },
    ]
    b3 = [
        {
            "id": "tai-q2",
            "e": "¿Qué forma normal elimina las dependencias transitivas en el modelo relacional?",
            "o": ["Primera forma normal", "Segunda forma normal", "Tercera forma normal", "Forma normal de dominio"],
            "c": 2,
            "b": "b3",
            "t": "b3-t01",
            "f": "Exámenes TAI 2023",
            "year": 2023,
            "proof": "fuente",
            "keyState": "cotejada_fuente",
            "x": "La tercera forma normal (3FN) exige 2FN y elimina las dependencias transitivas entre atributos no clave.",
        },
        {
            "id": "tai-outside",
            "e": "Pregunta marcada fuera de programa.",
            "o": ["A", "B", "C", "D"],
            "c": 0,
            "b": "b3",
            "t": "b3-t01",
            "exam": "acid-tai-li-2019",
            "outsideProgram": True,
        },
        {
            "id": "gsi-q2",
            "e": "¿Qué nivel de la arquitectura ANSI/SPARC describe la estructura global de la base de datos?",
            "o": ["Nivel físico", "Nivel conceptual", "Nivel externo", "Nivel lógico de usuario"],
            "c": 1,
            "b": "b3",
            "t": "g2-t05",
            "exam": "INAP · GSI libre 2024 · primer ejercicio",
            "f": "INAP · GSI libre 2024 · pregunta 20",
            "year": 2024,
            "proof": "oficial",
            "keyState": "definitiva",
            "x": "El nivel conceptual representa el esquema lógico global independiente del almacenamiento físico.",
        },
        {
            "id": "otro-q1",
            "e": "Pregunta de otro proceso selectivo distinta de TAI y GSI.",
            "o": ["A", "B", "C", "D"],
            "c": 3,
            "b": "b3",
            "t": "b3-t01",
            "exam": "ayuntamiento-local-2025",
            "year": 2025,
            "proof": "oficial",
            "keyState": "definitiva",
        },
    ]
    (bank_dir / "b1.json").write_text(json.dumps(b1, ensure_ascii=False), encoding="utf-8")
    (bank_dir / "b3.json").write_text(json.dumps(b3, ensure_ascii=False), encoding="utf-8")
    index = {
        "schema": 1,
        "blocks": [
            {"id": "b1", "name": "Bloque 1", "file": "b1.json"},
            {"id": "b3", "name": "Bloque 3", "file": "b3.json"},
        ],
    }
    (bank_dir / "indice.json").write_text(json.dumps(index, ensure_ascii=False), encoding="utf-8")
    return bank_dir


def test_stats_present_and_missing(mini_db: Path, tmp_path: Path):
    stats = rag_estudio.collect_stats(mini_db)
    assert stats["available"] is True
    assert stats["passages_total"] == 5
    assert stats["passages_active_indexed"] == 5
    assert stats["routes"]["by_exam"]["TAI"] == 3
    assert stats["routes"]["by_exam"]["GSI"] == 1
    assert stats["routes"]["by_exam"]["TAI/GSI"] == 1
    assert stats["routes"]["by_state"]["indexed"] == 5
    assert stats["routes"]["by_state"]["pending"] == 1
    assert stats["passages_without_topic"] == 2
    assert stats["inventory_errors"] == 1
    assert "Pasajes totales: 5" in rag_estudio.format_stats(stats)

    missing = rag_estudio.collect_stats(tmp_path / "no-existe.sqlite3")
    assert missing["available"] is False
    assert missing["exists"] is False
    assert "no disponible" in rag_estudio.format_stats(missing).lower()


def test_context_filters_exam_topic_and_fallback(mini_db: Path):
    res_tai = rag_estudio.retrieve_context(mini_db, exam="TAI", topic="b3-t01", query="modelo relacional", limit=5)
    assert res_tai["available"] is True
    assert res_tai["total"] == 2
    files = {r["file"] for r in res_tai["results"]}
    assert "apuntes/tai-sql.pdf" in files
    assert "apuntes/tai-libre.pdf" in files
    assert "otro/ajeno.pdf" not in files
    assert "gsi/g2-t05-bd.pdf" not in files
    assert res_tai["results"][0]["match_mode"] == "fts_and_topic"
    assert res_tai["results"][0]["official_url"] == "https://sede.inap.gob.es/tai-sql"
    assert res_tai["results"][0]["page"] == 12

    # Fallback cuando el tema no está etiquetado en passages.topic
    res_untagged = rag_estudio.retrieve_context(mini_db, exam="TAI", topic="b2-t05", query="integridad referencial", limit=3)
    assert res_untagged["total"] == 1
    assert res_untagged["results"][0]["file"] == "apuntes/tai-libre.pdf"
    assert res_untagged["results"][0]["match_mode"] == "fts_and_exam"
    assert res_untagged["notes"]

    # Filtro GSI con prefijo g2-t05 en título + compartido TAI/GSI
    res_gsi = rag_estudio.retrieve_context(mini_db, exam="GSI", topic="g2-t05", limit=3)
    assert res_gsi["total"] == 1
    assert res_gsi["results"][0]["topic"] == "g2-t05"
    assert res_gsi["results"][0]["exam"] == "GSI"

    res_shared = rag_estudio.retrieve_context(mini_db, exam="GSI", query="Constitución", limit=3)
    assert res_shared["total"] == 1
    assert res_shared["results"][0]["exam"] == "TAI/GSI"
    assert res_shared["results"][0]["official_url"].startswith("https://www.boe.es/")


def test_perfil_tai_and_gsi_excludes_unusable(mini_bank: Path, tmp_path: Path):
    tai_out = tmp_path / "perfil-tai.json"
    rc = rag_estudio.main(["perfil", "--exam", "TAI", "--bank-dir", str(mini_bank), "--out", str(tai_out)])
    assert rc == 0
    tai = json.loads(tai_out.read_text(encoding="utf-8"))
    assert tai["total_matched_exam"] == 5
    assert tai["total_usable"] == 2
    assert tai["excluded_count"] == 3
    assert tai["by_block"]["b1"]["count"] == 1
    assert tai["by_block"]["b3"]["count"] == 1
    assert tai["stem_types"]["negative_or_exception"]["count"] == 1
    assert tai["stem_types"]["direct_question"]["count"] == 2
    assert tai["representative_examples"]

    gsi_out = tmp_path / "perfil-gsi.json"
    rc = rag_estudio.main(["perfil", "--exam", "GSI", "--bank-dir", str(mini_bank), "--out", str(gsi_out)])
    assert rc == 0
    gsi = json.loads(gsi_out.read_text(encoding="utf-8"))
    assert gsi["total_matched_exam"] == 3
    assert gsi["total_usable"] == 2
    assert gsi["excluded_reasons"]["vigencia:discrepancia"] == 1
    assert gsi["stem_types"]["legal_reference"]["count"] == 1
    assert gsi["by_year"] == {"2024": 1, "2025": 1}


def test_prompt_markdown_and_json(mini_db: Path, mini_bank: Path, tmp_path: Path):
    prof_path = tmp_path / "perfil-tai.json"
    rag_estudio.main(["perfil", "--exam", "TAI", "--bank-dir", str(mini_bank), "--out", str(prof_path)])

    md_out = tmp_path / "prompt.md"
    rc = rag_estudio.main([
        "--db", str(mini_db),
        "prompt", "--exam", "TAI", "--topic", "b3-t01", "--query", "modelo relacional",
        "--profile", str(prof_path), "--out", str(md_out),
    ])
    assert rc == 0
    md = md_out.read_text(encoding="utf-8")
    assert "[C1]" in md
    assert "revisión humana" in md.lower()
    assert "No inventes claves" in md
    assert "TAI" in md and "b3-t01" in md
    assert "tai-sql.pdf" in md

    json_out = tmp_path / "prompt.json"
    rc = rag_estudio.main([
        "--db", str(mini_db),
        "prompt", "--exam", "GSI", "--topic", "g2-t05", "--mode", "supuesto", "--format", "json", "--out", str(json_out),
    ])
    assert rc == 0
    pkg = json.loads(json_out.read_text(encoding="utf-8"))
    assert pkg["requires_human_review"] is True
    assert pkg["mode"] == "supuesto"
    assert pkg["context"]["total"] >= 1
    assert pkg["output_schema"]["items"][0]["type"] == "supuesto"


def test_validate_valid_invalid_and_duplicates(mini_db: Path, mini_bank: Path, tmp_path: Path):
    valid_batch = {
        "exam": "TAI",
        "items": [
            {
                "id": "draft-ok-1",
                "type": "test",
                "b": "b3",
                "t": "b3-t01",
                "e": "¿Qué restricción garantiza que una clave foránea apunte a una tupla existente?",
                "o": ["Dominio", "Integridad referencial", "Atomicidad", "Aislamiento"],
                "c": 1,
                "x": "La integridad referencial asegura la correspondencia entre claves foráneas y claves primarias [C1].",
                "sources": [{"ref": "C1", "file": "apuntes/tai-libre.pdf", "page": 4, "sha": SHA_TAI_UNTAGGED}],
            }
        ],
    }
    valid_file = tmp_path / "valid.json"
    valid_file.write_text(json.dumps(valid_batch, ensure_ascii=False), encoding="utf-8")
    rep_ok = rag_estudio.validate_drafts(valid_file, exam="TAI", db_path=mini_db, bank_dir=mini_bank)
    assert rep_ok["error_count"] == 0
    assert rep_ok["valid_items"] == 1
    assert rep_ok["items"][0]["verified_sources"] == 1
    assert rag_estudio.main([
        "validate", "--file", str(valid_file), "--exam", "TAI",
        "--db", str(mini_db), "--bank-dir", str(mini_bank),
    ]) == 0

    invalid_batch = {
        "items": [
            {
                "id": "bad-key",
                "t": "b3-t01",
                "e": "Pregunta con índice de clave fuera de rango.",
                "o": ["Uno", "Dos", "Tres", "Cuatro"],
                "c": 4,
                "x": "Explicación suficientemente extensa para pasar longitud mínima.",
                "sources": [{"file": "apuntes/tai-sql.pdf"}],
            },
            {
                "id": "bad-opts-and-source",
                "t": "b3-t01",
                "e": "Pregunta con tres opciones y sin fuente.",
                "o": ["Uno", "Dos", "Tres"],
                "c": 0,
                "x": "Corta",
                "sources": [],
            },
            {
                "id": "dup-bank",
                "t": "b3-t01",
                "e": "Que forma normal elimina las dependencias transitivas en el modelo relacional?",
                "o": ["Primera forma normal", "Segunda forma normal", "Tercera forma normal", "Forma normal de dominio"],
                "c": 2,
                "x": "Repite exactamente un enunciado del banco existente.",
                "sources": [{"sha": "f" * 64}],
            },
            {
                "id": "dup-draft-a",
                "t": "b3-t01",
                "e": "Enunciado nuevo repetido en el propio lote de borradores de prueba.",
                "o": ["A1", "B1", "C1", "D1"],
                "c": 0,
                "x": "Explicación válida sobre el concepto de bases de datos relacionales.",
                "sources": ["https://sede.inap.gob.es/tai-sql"],
            },
            {
                "id": "dup-draft-b",
                "t": "b3-t01",
                "e": "Enunciado nuevo repetido en el propio lote de borradores de prueba.",
                "o": ["A1", "B1", "C1", "D1"],
                "c": 0,
                "x": "Explicación válida sobre el concepto de bases de datos relacionales.",
                "sources": ["https://sede.inap.gob.es/tai-sql"],
            },
        ]
    }
    invalid_file = tmp_path / "invalid.json"
    invalid_file.write_text(json.dumps(invalid_batch, ensure_ascii=False), encoding="utf-8")
    rep_bad = rag_estudio.validate_drafts(invalid_file, exam="TAI", db_path=mini_db, bank_dir=mini_bank)
    assert rep_bad["error_count"] >= 6
    joined = "\n".join(rep_bad["errors"])
    assert "clave" in joined.lower()
    assert "4 opciones" in joined
    assert "falta al menos una fuente" in joined.lower()
    assert "sha de fuente no encontrado" in joined.lower()
    assert "banco existente" in joined.lower()
    assert "dentro del lote" in joined.lower()
    assert rag_estudio.main([
        "validate", "--file", str(invalid_file), "--exam", "TAI",
        "--db", str(mini_db), "--bank-dir", str(mini_bank),
    ]) == 1

    supuestos_batch = {
        "supuestos": [
            {
                "context": "Organismo público que migra su base de datos transaccional.",
                "items": [
                    {
                        "id": "sup-1",
                        "e": "¿Qué propiedad ACID garantiza que una transacción se confirme por completo o se revierta?",
                        "o": ["Atomicidad", "Escalabilidad", "Replicación", "Particionado"],
                        "c": 0,
                        "x": "La atomicidad asegura el comportamiento todo o nada en las transacciones de bases de datos.",
                        "sources": ["apuntes/tai-sql.pdf"],
                    }
                ],
            }
        ]
    }
    sup_file = tmp_path / "sup.json"
    sup_file.write_text(json.dumps(supuestos_batch, ensure_ascii=False), encoding="utf-8")
    rep_sup = rag_estudio.validate_drafts(sup_file, exam="TAI", db_path=mini_db, bank_dir=mini_bank)
    assert rep_sup["error_count"] == 0
    assert rep_sup["container"] == "supuestos"
    assert rep_sup["valid_items"] == 1


@pytest.mark.parametrize("args", [
    ["--help"],
    ["stats", "--help"],
    ["context", "--help"],
    ["perfil", "--help"],
    ["prompt", "--help"],
    ["validate", "--help"],
    ["cobertura", "--help"],
])
def test_cli_help_subcommands(args: list[str]):
    script = Path(__file__).resolve().with_name("rag_estudio.py")
    proc = subprocess.run(
        [sys.executable, "-B", "-X", "utf8", str(script), *args],
        capture_output=True,
        text=True,
        encoding="utf-8",
        check=False,
    )
    assert proc.returncode == 0
    assert "usage:" in proc.stdout.lower()


def _snapshot_files(paths: list[Path]) -> dict[str, tuple[str, int, int]]:
    snap: dict[str, tuple[str, int, int]] = {}
    for p in paths:
        st = p.stat()
        digest = hashlib.sha256(p.read_bytes()).hexdigest()
        snap[str(p)] = (digest, st.st_size, st.st_mtime_ns)
    return snap


def test_read_only_and_no_mutation_on_db_and_bank(mini_db: Path, mini_bank: Path, tmp_path: Path):
    tracked = [mini_db, *sorted(mini_bank.glob("*.json"))]
    before = _snapshot_files(tracked)

    with closing(rag_estudio.read_only(mini_db)) as conn:
        for stmt in (
            "CREATE TABLE forbidden(id INT)",
            "INSERT INTO inventory_errors VALUES('x', 'y')",
            "DELETE FROM documents",
            "UPDATE routes SET active=0",
        ):
            with pytest.raises(sqlite3.OperationalError):
                conn.execute(stmt)

    out_dir = tmp_path / "salidas"
    prof_path = out_dir / "perfil-tai.json"
    prompt_path = out_dir / "prompt-tai.md"
    draft_path = out_dir / "draft.json"
    draft_path.parent.mkdir(parents=True, exist_ok=True)
    draft_path.write_text(
        json.dumps({
            "items": [{
                "id": "ro-1",
                "t": "b3-t01",
                "e": "¿Qué garantiza la clave primaria en una tabla del modelo relacional?",
                "o": ["Unicidad y no nulidad", "Duplicados", "Cifrado", "Compresión"],
                "c": 0,
                "x": "La clave primaria identifica de forma única cada tupla y no admite nulos [C1].",
                "sources": [{"sha": SHA_TAI_SQL}],
            }]
        }, ensure_ascii=False),
        encoding="utf-8",
    )

    script = Path(__file__).resolve().with_name("rag_estudio.py")
    env = dict(os.environ)
    env["PYTHONUTF8"] = "0"
    env.pop("PYTHONIOENCODING", None)

    commands = [
        ["--db", str(mini_db), "stats", "--json"],
        ["stats", "--db", str(mini_db)],
        ["context", "--db", str(mini_db), "--exam", "TAI", "--topic", "b3-t01", "--query", "modelo relacional"],
        ["context", "--db", str(mini_db), "--exam", "GSI", "--topic", "g2-t05"],
        ["perfil", "--exam", "TAI", "--bank-dir", str(mini_bank), "--out", str(prof_path)],
        ["prompt", "--db", str(mini_db), "--exam", "TAI", "--topic", "b3-t01", "--profile", str(prof_path), "--out", str(prompt_path)],
        ["validate", "--db", str(mini_db), "--file", str(draft_path), "--exam", "TAI", "--bank-dir", str(mini_bank)],
    ]
    for cmd in commands:
        proc = subprocess.run(
            [sys.executable, "-B", str(script), *cmd],
            capture_output=True,
            text=True,
            encoding="utf-8",
            env=env,
            check=False,
        )
        assert proc.returncode == 0, f"Fallo en {cmd}: stderr={proc.stderr!r} stdout={proc.stdout!r}"

    after = _snapshot_files(tracked)
    assert after == before


def test_stats_empty_tables_nulls_and_bad_schema(tmp_path: Path):
    empty_db = tmp_path / "empty.sqlite3"
    with closing(sqlite3.connect(empty_db)) as conn:
        conn.executescript(SCHEMA)
        conn.execute(
            "INSERT INTO passages VALUES(?,?,?,?,?,?,?,?)",
            ("0" * 64, None, None, None, None, None, "t1", "cuerpo uno"),
        )
        conn.execute(
            "INSERT INTO passages VALUES(?,?,?,?,?,?,?,?)",
            ("0" * 64, None, None, "", "", "", "t2", "cuerpo dos"),
        )
        conn.commit()
    stats = rag_estudio.collect_stats(empty_db)
    assert stats["available"] is True
    assert stats["routes"]["physical"]["files"] == 0
    assert stats["routes"]["archive_members"]["files"] == 0
    assert stats["routes"]["by_exam"] == {}
    assert stats["passages_by_matter"] == [{"matter": "(sin materia)", "count": 2}]
    assert "(ninguna)" in rag_estudio.format_stats(stats)

    bad_db = tmp_path / "bad.sqlite3"
    with closing(sqlite3.connect(bad_db)) as conn:
        conn.execute("CREATE TABLE unrelated(x INT)")
        conn.commit()
    assert rag_estudio.main(["stats", "--db", str(bad_db)]) == 1
    assert rag_estudio.main(["stats", "--db", str(tmp_path / "no-existe.sqlite3")]) == 0


def test_context_no_cross_exam_topic_collision_and_nulls(tmp_path: Path):
    db_path = tmp_path / "cross.sqlite3"
    sha_shared = "1" * 64
    sha_gsi = "2" * 64
    with closing(sqlite3.connect(db_path)) as conn:
        conn.executescript(SCHEMA)
        conn.execute(
            "INSERT INTO routes VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)",
            (str(tmp_path / "comun.pdf"), -1, "comun/tai-3.1.pdf", 100, 1, ".pdf", None, "TAI/GSI", None, 1, sha_shared, "indexed", None),
        )
        conn.execute(
            "INSERT INTO routes VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)",
            (str(tmp_path / "g3-t01.pdf"), -1, "gsi/g3-t01.pdf", 100, 1, ".pdf", None, "GSI", None, 1, sha_gsi, "indexed", None),
        )
        cur1 = conn.execute(
            "INSERT INTO passages VALUES(?,?,?,?,?,?,?,?)",
            (sha_shared, None, None, None, None, "3.1", None, "Modelado entidad relación y AND OR NOT literal."),
        )
        cur2 = conn.execute(
            "INSERT INTO passages VALUES(?,?,?,?,?,?,?,?)",
            (sha_gsi, 2, "", "PDF", "desarrollo", "", "g3-t01.pdf", "Ciclo de vida de los sistemas de información y fases."),
        )
        conn.execute("INSERT INTO passage_ids VALUES(?,?)", (sha_shared, cur1.lastrowid))
        conn.execute("INSERT INTO passage_ids VALUES(?,?)", (sha_gsi, cur2.lastrowid))
        conn.commit()

    # GSI g3-t01 NO debe mezclarse con TAI topic='3.1'
    res_gsi = rag_estudio.retrieve_context(db_path, exam="GSI", topic="g3-t01", limit=5)
    assert res_gsi["total"] == 1
    assert res_gsi["results"][0]["file"] == "gsi/g3-t01.pdf"

    # GSI numérico '3.1' resuelve a g3-t01, no a TAI 3.1
    res_gsi_num = rag_estudio.retrieve_context(db_path, exam="GSI", topic="3.1", limit=5)
    assert res_gsi_num["topic"] == "g3-t01"
    assert res_gsi_num["results"][0]["file"] == "gsi/g3-t01.pdf"

    # Palabras reservadas FTS5 se buscan como literales sin romper la consulta
    res_kw = rag_estudio.retrieve_context(db_path, exam="TAI", query="AND OR NOT", limit=3)
    assert res_kw["available"] is True
    assert res_kw["total"] == 1


def test_cli_errors_and_invalid_arguments(mini_db: Path, mini_bank: Path, tmp_path: Path):
    missing_db = tmp_path / "missing.sqlite3"
    assert rag_estudio.main(["context", "--db", str(missing_db), "--exam", "TAI", "--query", "sql"]) == 1
    assert rag_estudio.main(["prompt", "--db", str(missing_db), "--exam", "TAI", "--topic", "b3-t01"]) == 1

    with pytest.raises(SystemExit) as exc:
        rag_estudio.main(["context", "--db", str(mini_db), "--exam", "TAI", "--query", "sql", "--limit", "0"])
    assert exc.value.code == 2

    with pytest.raises(SystemExit) as exc:
        rag_estudio.main(["context", "--db", str(mini_db), "--exam", "TAI", "--query", "sql", "--limit", "51"])
    assert exc.value.code == 2

    with pytest.raises(SystemExit) as exc:
        rag_estudio.main(["context", "--db", str(mini_db), "--exam", "TAI"])
    assert exc.value.code == 2

    with pytest.raises(SystemExit) as exc:
        rag_estudio.main(["prompt", "--db", str(mini_db), "--exam", "TAI", "--topic", "   "])
    assert exc.value.code == 2

    bad_prof = tmp_path / "bad-profile.json"
    bad_prof.write_text('{"foo": "bar"}', encoding="utf-8")
    assert rag_estudio.main([
        "prompt", "--db", str(mini_db), "--exam", "TAI", "--topic", "b3-t01", "--profile", str(bad_prof)
    ]) == 1

    assert rag_estudio.main([
        "perfil", "--exam", "TAI", "--bank-dir", str(tmp_path / "sin-banco"), "--out", str(tmp_path / "p.json")
    ]) == 1

    bad_schema_db = tmp_path / "bad-schema.sqlite3"
    with closing(sqlite3.connect(bad_schema_db)) as conn:
        conn.execute("CREATE TABLE only_one(a INT)")
        conn.commit()
    assert rag_estudio.main(["context", "--db", str(bad_schema_db), "--exam", "TAI", "--query", "sql"]) == 1


def test_validate_security_wildcards_and_malformed_inputs(tmp_path: Path):
    # BD mínima sin tabla `documents`
    db_path = tmp_path / "no-docs.sqlite3"
    with closing(sqlite3.connect(db_path)) as conn:
        conn.execute(
            "CREATE TABLE routes(path TEXT, member INTEGER, name TEXT, size INTEGER, stamp INTEGER, "
            "ext TEXT, crc INTEGER, exam TEXT, official_url TEXT, active INTEGER, sha TEXT, state TEXT, detail TEXT)"
        )
        conn.execute(
            "INSERT INTO routes VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)",
            (str(tmp_path / "tema1Xredes.pdf"), -1, "apuntes/tema1Xredes.pdf", 10, 1, ".pdf", None,
             "TAI", None, 1, "abcdef1234567890" + "0" * 48, "indexed", None),
        )
        conn.commit()

    # SHA con comodines LIKE y nombre con '_' no deben dar falsos positivos
    batch = {
        "items": [
            {
                "id": "wild-sha",
                "t": "b3-t01",
                "e": "Pregunta con sha comodín que no debe verificar en la base RAG.",
                "o": ["Uno", "Dos", "Tres", "Cuatro"],
                "c": 0,
                "x": "Explicación suficientemente larga para validar comodines en SHA.",
                "sources": [{"sha": "____________"}],
            },
            {
                "id": "short-sha",
                "t": "b3-t01",
                "e": "Pregunta con sha demasiado corto que no debe pasar por válido.",
                "o": ["Uno", "Dos", "Tres", "Cuatro"],
                "c": 1,
                "x": "Explicación suficientemente larga para validar longitud de SHA.",
                "sources": [{"sha": "abc123"}],
            },
            {
                "id": "underscore-file",
                "t": "b3-t01",
                "e": "Pregunta con archivo con guion bajo que no coincide con tema1Xredes.",
                "o": ["Uno", "Dos", "Tres", "Cuatro"],
                "c": 2,
                "x": "Explicación suficientemente larga para validar escape LIKE en nombre.",
                "sources": ["tema1_redes.pdf"],
            },
            "entrada-corrupta-no-dict",
        ]
    }
    f = tmp_path / "wild.json"
    f.write_text(json.dumps(batch, ensure_ascii=False), encoding="utf-8")
    rep = rag_estudio.validate_drafts(f, exam="TAI", db_path=db_path, bank_dir=tmp_path / "no-bank")
    assert rep["db_checked"] is True
    assert rep["bank_checked"] is False
    assert rep["error_count"] >= 3
    assert any("no válidas" in e for e in rep["errors"])
    assert any("wild-sha" in e and "SHA" in e for e in rep["errors"])
    assert any("short-sha" in e and "SHA" in e for e in rep["errors"])
    assert rep["items"][2]["verified_sources"] == 0
    assert any("indice.json" in w for w in rep["warnings"])

    # BD ausente y ruta de archivo que es un directorio
    rep_dir = rag_estudio.validate_drafts(tmp_path, exam="TAI", db_path=tmp_path / "missing.sqlite3", bank_dir=tmp_path)
    assert rep_dir["error_count"] == 1


def test_load_bank_traversal_and_empty_profile(tmp_path: Path):
    bank = tmp_path / "bank"
    bank.mkdir()
    (bank / "indice.json").write_text(
        json.dumps({"blocks": [{"id": "x", "file": "../outside.json"}]}),
        encoding="utf-8",
    )
    (tmp_path / "outside.json").write_text("[]", encoding="utf-8")
    with pytest.raises(ValueError, match="fuera del directorio"):
        rag_estudio.load_bank_questions(bank)

    empty_bank = tmp_path / "empty-bank"
    empty_bank.mkdir()
    (empty_bank / "b1.json").write_text("[]", encoding="utf-8")
    (empty_bank / "indice.json").write_text(json.dumps({"blocks": [{"id": "b1", "file": "b1.json"}]}), encoding="utf-8")
    prof = rag_estudio.build_style_profile("TAI", empty_bank)
    assert prof["total_usable"] == 0
    assert prof["stem_length"]["chars"]["mean"] == 0.0
    assert rag_estudio._parse_year("²") == 0
    assert rag_estudio._parse_year("2025") == 2025


@pytest.fixture()
def mini_tg_db(tmp_path: Path) -> Path:
    tg_path = tmp_path / "mini-tg.sqlite3"
    with closing(sqlite3.connect(tg_path)) as conn:
        rag_telegram.init_db(conn)
        rows = [
            ("t1", "tg-1.jsonl", "2025-05-10 10:00:00+02:00", "TAI",
             "Duda sobre el modelo relacional y normalización en bases de datos TAI.",
             json.dumps(["https://ejemplo.es/bd"]), json.dumps(["esquema.pdf"])),
            ("t2", "tg-2.jsonl", "2025-05-11 11:00:00+02:00", "GSI",
             "Pregunta de arquitectura ANSI/SPARC en sistemas de gestión GSI.",
             json.dumps([]), json.dumps([])),
            ("t3", "tg-3.jsonl", "2025-05-12 12:00:00+02:00", "TAI/GSI",
             "Derechos fundamentales de la Constitución Española para TAI y GSI.",
             json.dumps([]), json.dumps(["constitucion.pdf"])),
            ("t4", "tg-4.jsonl", "2025-05-13 13:00:00+02:00", "OTRO",
             "Mensaje de otra oposición sobre modelo relacional y Constitución.",
             json.dumps([]), json.dumps([])),
        ]
        for mid, src, dt, ex, txt, links, atts in rows:
            conn.execute(
                """INSERT INTO messages(
                    id, source_file, html, date, date_raw, academic_hint, exam,
                    text, links, attachments, char_count
                ) VALUES(?,?,?,?,?,?,?,?,?,?,?)""",
                (mid, src, "", dt, dt, 1, ex, txt, links, atts, len(txt)),
            )
        conn.execute(
            """INSERT INTO telegram_fts(id, source_file, date, exam, text)
               SELECT id, source_file, date, exam, text FROM messages"""
        )
        conn.commit()
    return tg_path


def test_context_and_prompt_with_telegram_and_missing_db(
    mini_db: Path, mini_tg_db: Path, mini_bank: Path, tmp_path: Path, capsys: pytest.CaptureFixture[str]
):
    # context --telegram con base presente
    rc = rag_estudio.main([
        "--db", str(mini_db), "context", "--exam", "TAI", "--topic", "b3-t01",
        "--query", "modelo relacional", "--telegram", "--telegram-db", str(mini_tg_db), "--json",
    ])
    assert rc == 0
    ctx = json.loads(capsys.readouterr().out)
    assert ctx["telegram"]["available"] is True
    assert ctx["telegram"]["total"] == 1
    assert ctx["telegram"]["results"][0]["ref"] == "T1"
    assert ctx["telegram"]["results"][0]["id"] == "t1"
    assert ctx["telegram"]["results"][0]["links"] == ["https://ejemplo.es/bd"]
    assert "tg-1.jsonl#t1" in rag_estudio.format_context(ctx)

    # context --con-telegram con examen TAI/GSI excluye OTRO
    rc_both = rag_estudio.main([
        "--db", str(mini_db), "context", "--exam", "TAI/GSI",
        "--query", "modelo relacional", "--con-telegram", "--telegram-db", str(mini_tg_db), "--json",
    ])
    assert rc_both == 0
    ctx_both = json.loads(capsys.readouterr().out)
    assert {r["id"] for r in ctx_both["telegram"]["results"]} == {"t1"}

    # context --con-telegram con base Telegram ausente: aviso y sigue (rc=0)
    missing_tg = tmp_path / "no-tg.sqlite3"
    rc_miss = rag_estudio.main([
        "--db", str(mini_db), "context", "--exam", "TAI", "--topic", "b3-t01",
        "--query", "modelo relacional", "--con-telegram", "--telegram-db", str(missing_tg),
    ])
    captured = capsys.readouterr()
    assert rc_miss == 0
    assert "no encontrada" in captured.err.lower()
    assert "Hallazgos de Telegram" in captured.out
    assert "[C1]" in captured.out

    # prompt --telegram (Markdown y JSON)
    prof_path = tmp_path / "perfil-tai.json"
    rag_estudio.main(["perfil", "--exam", "TAI", "--bank-dir", str(mini_bank), "--out", str(prof_path)])
    capsys.readouterr()

    md_out = tmp_path / "prompt-tg.md"
    rc_p = rag_estudio.main([
        "--db", str(mini_db), "prompt", "--exam", "TAI", "--topic", "b3-t01",
        "--query", "modelo relacional", "--profile", str(prof_path),
        "--telegram", "--telegram-db", str(mini_tg_db), "--out", str(md_out),
    ])
    assert rc_p == 0
    md_text = md_out.read_text(encoding="utf-8")
    assert "## Hallazgos de Telegram" in md_text
    assert "[T1] tg-1.jsonl#t1" in md_text
    assert "no sustituye" in md_text.lower()

    json_out = tmp_path / "prompt-tg-miss.json"
    rc_pm = rag_estudio.main([
        "--db", str(mini_db), "prompt", "--exam", "TAI", "--topic", "b3-t01",
        "--query", "modelo relacional", "--con-telegram", "--telegram-db", str(missing_tg),
        "--format", "json", "--out", str(json_out),
    ])
    err_pm = capsys.readouterr().err
    assert rc_pm == 0
    assert "no encontrada" in err_pm.lower()
    pkg = json.loads(json_out.read_text(encoding="utf-8"))
    assert pkg["context"]["telegram"]["available"] is False
    assert pkg["context"]["telegram"]["notes"]


def test_cobertura_json_markdown_and_missing_telegram(
    mini_db: Path, mini_tg_db: Path, tmp_path: Path, capsys: pytest.CaptureFixture[str]
):
    tracked = [mini_db, mini_tg_db]
    before = _snapshot_files(tracked)

    json_out = tmp_path / "cobertura.json"
    md_out = tmp_path / "cobertura.md"
    rc = rag_estudio.main([
        "cobertura", "--db", str(mini_db), "--telegram-db", str(mini_tg_db),
        "--out", str(json_out), "--md-out", str(md_out),
    ])
    assert rc == 0
    capsys.readouterr()

    rep = json.loads(json_out.read_text(encoding="utf-8"))
    assert rep["doc_available"] is True
    assert rep["telegram_available"] is True
    assert rep["summary"]["by_exam"]["TAI"]["topics_total"] == 34
    assert rep["summary"]["by_exam"]["GSI"]["topics_total"] == 58
    by_key = {(t["exam"], t["topic_id"]): t for t in rep["topics"]}
    assert by_key[("TAI", "b3-t01")]["doc_passages_exact"] == 1
    assert by_key[("TAI", "b3-t01")]["doc_docs_exact"] == 1
    assert by_key[("TAI", "b1-t01")]["doc_passages_exact"] == 1
    assert by_key[("TAI", "b1-t01")]["telegram_messages_or"] >= 1
    assert by_key[("TAI", "b2-t06")]["doc_passages_exact"] == 0
    assert by_key[("TAI", "b2-t06")]["priority"] == "P1_critico"
    assert by_key[("GSI", "g2-t05")]["doc_passages_exact"] == 1
    assert by_key[("GSI", "g2-t05")]["telegram_messages_or"] >= 1
    assert by_key[("GSI", "g1-t01")]["telegram_messages_or"] >= 1

    md = md_out.read_text(encoding="utf-8")
    assert "# Cobertura por temas TAI/GSI" in md
    assert "`b2-t06`" in md
    assert "P1_critico" in md

    # Sin base Telegram: aviso y valores null (n/d en Markdown), sin fallar
    missing_tg = tmp_path / "no-tg.sqlite3"
    json_no_tg = tmp_path / "cobertura-no-tg.json"
    md_no_tg = tmp_path / "cobertura-no-tg.md"
    rc_no_tg = rag_estudio.main([
        "cobertura", "--db", str(mini_db), "--telegram-db", str(missing_tg),
        "--exam", "TAI", "--out", str(json_no_tg), "--md-out", str(md_no_tg),
    ])
    err_no_tg = capsys.readouterr().err
    assert rc_no_tg == 0
    assert "no encontrada" in err_no_tg.lower()
    rep_no_tg = json.loads(json_no_tg.read_text(encoding="utf-8"))
    assert rep_no_tg["telegram_available"] is False
    assert rep_no_tg["summary"]["telegram_messages_by_exam"] is None
    assert all(t["telegram_messages_or"] is None for t in rep_no_tg["topics"])
    assert "n/d" in md_no_tg.read_text(encoding="utf-8")

    # Sin base documental: error controlado
    rc_bad = rag_estudio.main(["cobertura", "--db", str(tmp_path / "no-doc.sqlite3")])
    assert rc_bad == 1

    # Ninguna base real o temporal fue mutada
    assert _snapshot_files(tracked) == before


# --- Reranking léxico -------------------------------------------------------

def _rerank_db(tmp_path: Path) -> Path:
    db_path = tmp_path / "rerank.sqlite3"
    shas = [chr(ord("c") + i) * 64 for i in range(4)]
    bodies = [
        # BM25 puede favorecer términos sueltos y repetidos; el exacto está en el 3º
        ("generico.pdf", "firma electronica firma electronica firma firma documento generico servicio electronico electronica firma"),
        ("disperso.pdf", "La firma aparece aquí. " + "relleno " * 40 + "y mucho después una cuestión electronica."),
        ("exacto.pdf", "Firma electrónica avanzada: requisitos de la firma electrónica reconocida."),
        ("exacto2.pdf", "La firma electrónica avanzada permite identificar al firmante."),
    ]
    with closing(sqlite3.connect(db_path)) as conn:
        conn.executescript(SCHEMA)
        for i, (sha, (title, body)) in enumerate(zip(shas, bodies)):
            conn.execute(
                "INSERT INTO routes VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)",
                (str(tmp_path / title), -1, f"tai/{title}", 100, 1, ".pdf", None,
                 "TAI", None, 1, sha, "indexed", None),
            )
            cur = conn.execute(
                "INSERT INTO passages VALUES(?,?,?,?,?,?,?,?)",
                (sha, 1, "", "PDF", "x", "", title, body),
            )
            conn.execute("INSERT INTO passage_ids VALUES(?,?)", (sha, cur.lastrowid))
        conn.commit()
    return db_path


def test_rerank_features_prefer_exact_phrase_and_proximity():
    terms = rag_estudio._rerank_terms("firma electrónica avanzada")
    exact = rag_estudio._lexical_features(terms, "", "La firma electrónica avanzada es válida")
    spread = rag_estudio._lexical_features(
        terms, "", "firma " + "x " * 30 + "electronica " + "y " * 30 + "avanzada"
    )
    assert exact["phrase_body"] == 1.0 and spread["phrase_body"] == 0.0
    assert exact["proximity"] > spread["proximity"]
    assert exact["bigram"] > spread["bigram"]


def test_rerank_hits_promotes_exact_and_diversifies_sources():
    hits = [
        {"title": "a", "excerpt": "firma firma electronica", "sha": "s1", "path": "p1"},
        {"title": "b", "excerpt": "firma electrónica avanzada", "sha": "s2", "path": "p2"},
        {"title": "c", "excerpt": "firma electrónica avanzada completa", "sha": "s2", "path": "p2"},
        {"title": "d", "excerpt": "firma electrónica avanzada otra", "sha": "s3", "path": "p3"},
    ]
    out = rag_estudio.rerank_hits(hits, "firma electrónica avanzada", limit=3)
    assert out[0]["title"] in {"b", "c", "d"} and out[0]["title"] != "a"
    assert len({h["sha"] for h in out}) >= 2
    assert rag_estudio.rerank_hits(hits, "", limit=2) == hits[:2]  # sin términos: orden intacto


def test_retrieve_context_default_unchanged_and_rerank_optional(tmp_path, monkeypatch):
    db = _rerank_db(tmp_path)
    monkeypatch.delenv(rag_estudio.RERANK_ENV, raising=False)
    base = rag_estudio.retrieve_context(db, exam="TAI", query="firma electrónica avanzada", limit=3)
    assert base["rerank"] is False
    rr = rag_estudio.retrieve_context(db, exam="TAI", query="firma electrónica avanzada", limit=3, rerank=True)
    assert rr["rerank"] is True
    assert rr["total"] <= 3 and [r["ref"] for r in rr["results"]] == ["C1", "C2", "C3"][: rr["total"]]
    assert rr["results"][0]["title"] in {"exacto.pdf", "exacto2.pdf"}
    # el entorno activa el reranking; el argumento explícito lo anula
    monkeypatch.setenv(rag_estudio.RERANK_ENV, "1")
    assert rag_estudio.retrieve_context(db, exam="TAI", query="firma electrónica", limit=2)["rerank"] is True
    assert rag_estudio.retrieve_context(db, exam="TAI", query="firma electrónica", limit=2, rerank=False)["rerank"] is False


def test_cli_context_rerank_flag(tmp_path, capsys, monkeypatch):
    db = _rerank_db(tmp_path)
    monkeypatch.delenv(rag_estudio.RERANK_ENV, raising=False)
    rc = rag_estudio.main(["context", "--db", str(db), "--exam", "TAI", "--query", "firma electrónica avanzada",
                           "--limit", "3", "--rerank", "--json"])
    assert rc == 0
    data = json.loads(capsys.readouterr().out)
    assert data["rerank"] is True and data["total"] >= 1


# --- Soporte CyL y SIN_CLASIFICAR -------------------------------------------

def _cyl_and_unclassified_db(tmp_path: Path) -> Path:
    db_path = tmp_path / "cyl-rag.sqlite3"
    sha_cyl_c02 = "a1" * 32
    sha_cyl_e14 = "a2" * 32
    sha_sin = "a3" * 32
    sha_tai = "a4" * 32
    sha_otro = "a5" * 32
    with closing(sqlite3.connect(db_path)) as conn:
        conn.executescript(SCHEMA)
        routes = [
            (str(tmp_path / "cyl-c02.pdf"), -1, "cyl-soporte-2026/cyl-c02.pdf", 1200, 1, ".pdf", None,
             "CYL", None, 1, sha_cyl_c02, "indexed", None),
            (str(tmp_path / "cyl-e14.pdf"), -1, "cyl-soporte-2026/cyl-e14.pdf", 1500, 1, ".pdf", None,
             "CYL", None, 1, sha_cyl_e14, "indexed", None),
            (str(tmp_path / "rfc9110.txt"), -1, "estandares/rfc/rfc9110.txt", 900, 1, ".txt", None,
             "SIN_CLASIFICAR", None, 1, sha_sin, "indexed", None),
            (str(tmp_path / "tai-only.pdf"), -1, "tai/tai-only.pdf", 800, 1, ".pdf", None,
             "TAI", None, 1, sha_tai, "indexed", None),
            (str(tmp_path / "guardia.pdf"), -1, "GUARDIA-CIVIL/tema.pdf", 700, 1, ".pdf", None,
             "OTRO", None, 1, sha_otro, "excluded", None),
        ]
        conn.executemany("INSERT INTO routes VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)", routes)
        passages = [
            (sha_cyl_c02, 2, "", "PDF", "legislación", "",
             "cyl-c02.pdf", "El Estatuto de Autonomía de Castilla y León regula las Cortes de Castilla y León."),
            (sha_cyl_e14, 5, "", "PDF", "sistemas", "",
             "cyl-e14.pdf", "El Visor de eventos en servidores Windows permite supervisar sucesos del sistema."),
            (sha_sin, 1, "", "Texto", "redes", "",
             "rfc9110.txt", "RFC 9110 especifica la semántica HTTP y el código 404 Not Found."),
            (sha_tai, 1, "", "PDF", "desarrollo", "3.2",
             "tai-only.pdf", "Recursividad exclusiva de TAI en el bloque de desarrollo."),
            (sha_otro, 1, "", "PDF", "legislación", "",
             "guardia.pdf", "Temario excluido de Guardia Civil sobre Cortes de Castilla y León."),
        ]
        for sha, page, anchor, method, matter, topic, title, body in passages:
            cur = conn.execute(
                "INSERT INTO passages VALUES(?,?,?,?,?,?,?,?)",
                (sha, page, anchor, method, matter, topic, title, body),
            )
            conn.execute("INSERT INTO passage_ids VALUES(?,?)", (sha, cur.lastrowid))
        conn.commit()
    return db_path


def test_cyl_and_sin_clasificar_context_prompt_and_cobertura(tmp_path: Path, capsys: pytest.CaptureFixture[str]):
    db = _cyl_and_unclassified_db(tmp_path)

    # context --exam CYL recupera por tema cyl-c02, expone topic='cyl-c02' y excluye OTRO/TAI
    res_cyl = rag_estudio.retrieve_context(db, exam="CYL", topic="cyl-c02", query="Cortes Castilla", limit=5)
    assert res_cyl["available"] is True
    assert res_cyl["topic"] == "cyl-c02"
    assert "Estatuto de Autonomía" in res_cyl["topic_epigrafe"]
    assert res_cyl["total"] == 1
    assert res_cyl["results"][0]["exam"] == "CYL"
    assert res_cyl["results"][0]["topic"] == "cyl-c02"

    # SIN_CLASIFICAR transversal visible desde TAI, CYL y filtro directo SIN_CLASIFICAR
    res_tai_rfc = rag_estudio.retrieve_context(db, exam="TAI", query="RFC 9110 404", limit=5)
    assert res_tai_rfc["total"] == 1
    assert res_tai_rfc["results"][0]["exam"] == "SIN_CLASIFICAR"

    res_sin_only = rag_estudio.retrieve_context(db, exam="SIN_CLASIFICAR", query="Cortes Castilla", limit=5)
    assert res_sin_only["total"] == 0

    # TAI/GSI (usado en rag_eval y tutor general) también ve CYL sin mezclar OTRO
    res_all = rag_estudio.retrieve_context(db, exam="TAI/GSI", query="Visor de eventos Windows", limit=5)
    assert res_all["total"] >= 1
    assert res_all["results"][0]["exam"] == "CYL"
    assert res_all["results"][0]["topic"] == "cyl-e14"
    assert all(r["exam"] != "OTRO" for r in res_all["results"])

    # CLI prompt --exam CYL --topic cyl-e14
    prompt_out = tmp_path / "prompt-cyl.md"
    rc_p = rag_estudio.main([
        "--db", str(db), "prompt", "--exam", "CYL", "--topic", "cyl-e14", "--out", str(prompt_out)
    ])
    assert rc_p == 0
    md_prompt = prompt_out.read_text(encoding="utf-8")
    assert "cyl-e14" in md_prompt
    assert "Visor de eventos" in md_prompt

    # CLI cobertura --exam CYL y --exam TAI/GSI/CYL
    cov_cyl_json = tmp_path / "cov-cyl.json"
    cov_cyl_md = tmp_path / "cov-cyl.md"
    rc_cov = rag_estudio.main([
        "cobertura", "--db", str(db), "--telegram-db", str(tmp_path / "no-tg.sqlite3"),
        "--exam", "CYL", "--out", str(cov_cyl_json), "--md-out", str(cov_cyl_md),
    ])
    assert rc_cov == 0
    capsys.readouterr()
    rep_cyl = json.loads(cov_cyl_json.read_text(encoding="utf-8"))
    assert rep_cyl["summary"]["by_exam"]["CYL"]["topics_total"] == 32
    assert rep_cyl["summary"]["by_exam"]["CYL"]["doc_passages_exact_total"] == 2
    by_tid = {t["topic_id"]: t for t in rep_cyl["topics"]}
    assert by_tid["cyl-c02"]["doc_passages_exact"] == 1
    assert by_tid["cyl-e14"]["doc_passages_exact"] == 1
    assert "# Cobertura por temas CYL" in cov_cyl_md.read_text(encoding="utf-8")

    rep_all = rag_estudio.compute_coverage(db, telegram_db=tmp_path / "no-tg.sqlite3", exam="TAI/GSI/CYL")
    assert set(rep_all["summary"]["by_exam"].keys()) == {"TAI", "GSI", "CYL"}
    assert rep_all["summary"]["topics_total"] == 124
