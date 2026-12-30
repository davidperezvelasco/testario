"""Pruebas de rag_topicos con SQLite/FTS5 temporal (nunca toca la base real)."""

from __future__ import annotations

import json
import sqlite3
import sys
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parent))
import rag_topicos as T  # noqa: E402

PROGRAMAS_DIR = Path(__file__).resolve().parent.parent / "biblioteca" / "programas"


def make_db(path: Path) -> Path:
    conn = sqlite3.connect(path)
    conn.executescript(
        """
        CREATE TABLE routes(path TEXT, member INTEGER, name TEXT, exam TEXT, official_url TEXT,
                            active INTEGER DEFAULT 1, sha TEXT, state TEXT);
        CREATE VIRTUAL TABLE passages USING fts5(
            sha UNINDEXED, page UNINDEXED, anchor UNINDEXED, method UNINDEXED,
            matter UNINDEXED, topic UNINDEXED, title, body,
            tokenize='unicode61 remove_diacritics 2');
        """
    )
    docs = [
        # Ya etiquetado: no debe reasignarse ni incluirse en asignaciones.
        ("s0", "TAI", "legislación", "1.1", "Constitución",
         "La Constitución Española de 1978 garantiza los derechos fundamentales."),
        # TAI sin topic, señal clara de b1-t07 (protección de datos / RGPD).
        ("s1", "TAI", "legislación", "", "RGPD y derechos digitales",
         "La protección de datos personales exige un delegado de protección de datos según el RGPD y la LOPDGDD (LO 3/2018)."),
        # TAI sin topic, señal clara de b4-t07 (TCP/IP y OSI).
        ("s2", "TAI", "redes", "", "rfc9293_TCP.txt",
         "El modelo TCP/IP y el modelo OSI de ISO definen protocolos IPv4, IPv6, UDP y TCP."),
        # GSI sin topic, pista explícita de archivo g2-t11 y contenido de auditoría/COBIT.
        ("s3", "GSI", "", "", "g2-t11.pdf",
         "La auditoría informática se apoya en COBIT e ISACA para el gobierno de TI."),
        # GSI sin topic, señal clara de g1-t08 (LPAC, LRJSP, TREBEP).
        ("s4", "GSI", "legislación", "", "BOE-A-2015-10565_Ley_39_2015_LPAC.txt",
         "La Ley 39/2015 de procedimiento administrativo común y la Ley 40/2015 de régimen jurídico del sector público."),
        # SIN_CLASIFICAR sin topic, señal clara de Reglamento IA (debe evaluar ambos sin colisión).
        ("s5", "SIN_CLASIFICAR", "", "", "Reglamento_UE_2024_1689_IA.html",
         "El Reglamento europeo de inteligencia artificial 2024/1689 regula los sistemas de alto riesgo y la protección de datos."),
        # Ruido genérico: debe quedarse sin asignar.
        ("s6", "TAI", "", "", "requirements.txt",
         "beautifulsoup4==4.9.3 joblib==1.2.0 lxml==4.9.1 Markdown==3.2.1"),
        # Texto demasiado corto/genérico: por debajo de umbral.
        ("s7", "GSI", "", "", "_.md",
         "---\ntitle: Otros recursos\n---"),
        # Texto de correo electrónico en TAI (b4-t03).
        ("s8", "TAI", "redes", "", "correo.md",
         "Administración de servidores de correo electrónico SMTP, IMAP y POP3 con SPF, DKIM y DMARC."),
    ]
    for sha, exam, matter, topic, title, body in docs:
        conn.execute(
            "INSERT INTO routes VALUES(?,?,?,?,?,1,?,'indexed')",
            (f"/corpus/{sha}/{title}", -1, title, exam, None, sha),
        )
        conn.execute(
            "INSERT INTO passages(sha,page,anchor,method,matter,topic,title,body) VALUES(?,?,?,?,?,?,?,?)",
            (sha, 1, "", "txt", matter, topic, title, body),
        )
    conn.commit()
    conn.close()
    return path


@pytest.fixture()
def temp_db(tmp_path: Path) -> Path:
    return make_db(tmp_path / "rag.sqlite3")


@pytest.fixture(scope="module")
def indices():
    return {pid: T.load_programa_index(PROGRAMAS_DIR, pid) for pid in T.PROGRAMA_IDS}


def test_normalize_and_tokenize():
    assert T.normalize_text("  Constitución Española  de 1978 ") == "constitucion espanola de 1978"
    toks = T.tokenize("Ley 39/2015 de procedimiento administrativo común y gestión de sistemas")
    assert "39/2015" in toks
    assert "procedimiento" in toks
    assert "administrativo" in toks
    # Stopwords, meses, años sueltos y genéricos filtrados
    assert "de" not in toks
    assert "gestion" not in toks
    assert "sistemas" not in toks
    assert "2015" not in toks
    assert "diciembre" not in T.tokenize("9 de diciembre de 2007")


def test_bare_year_and_month_rejected(indices):
    # Evita el falso positivo real visto en "Test B3 Exámenes TAI 2007-2017.docx"
    # con cuerpo corto sin relación con LO 3/2007.
    assert T.classify_passage(
        "Test B3 Exámenes TAI 2007-2017.docx",
        "TEST B3/Test B3 Exámenes TAI 2007-2017.docx",
        "b) Una entidad externa.",
        "", "TAI", indices,
    ) is None


def test_threshold_rejects_noise_and_short(indices):
    assert T.classify_passage(
        "requirements.txt", "repo/requirements.txt",
        "beautifulsoup4==4.9.3 lxml==4.9.1", "", "TAI", indices,
    ) is None
    assert T.classify_passage(
        "_.md", "docs/_.md", "--- title: Otros recursos ---", "", "GSI", indices,
    ) is None


def test_threshold_rejects_ambiguous_tie():
    # Si hay empate exacto entre dos candidatos, margen=0 => None.
    ranked = [
        {"programa": "tai-2026", "tema": "b1-t01", "bloque": 1, "score": 6.0, "n_terminos": 3, "terminos": ["a", "b", "c"]},
        {"programa": "tai-2026", "tema": "b1-t02", "bloque": 1, "score": 6.0, "n_terminos": 3, "terminos": ["a", "b", "c"]},
    ]
    assert T._pick_assignment(
        ranked,
        min_score=3.2, min_score_alta=5.5,
        min_margin=0.15, min_margin_alta=0.25,
        min_terms=2, min_terms_alta=3,
    ) is None


def test_tai_and_gsi_no_collision(indices):
    res_tai = T.classify_passage(
        "RGPD", "b1/rgpd.md",
        "Protección de datos personales, derechos digitales y delegado de protección de datos.",
        "legislación", "TAI", indices,
    )
    assert res_tai is not None
    assert res_tai["programa"] == "tai-2026"
    assert res_tai["tema"] == "b1-t07"
    assert res_tai["confianza"] == "alta"

    res_gsi = T.classify_passage(
        "g2-t05.pdf", "gsi/g2-t05.pdf",
        "La arquitectura ANSI/SPARC y el lenguaje SQL en gestores relacionales.",
        "bases de datos", "GSI", indices,
    )
    assert res_gsi is not None
    assert res_gsi["programa"] == "gsi-2026"
    assert res_gsi["tema"] == "g2-t05"
    assert res_gsi["confianza"] == "alta"

    # En examen ambiguo (SIN_CLASIFICAR), el resultado sigue claramente namespaced
    # y conserva la alternativa del otro programa bajo 'alt'.
    res_amb = T.classify_passage(
        "Reglamento_UE_2024_1689_IA.html", "normativa/Reglamento_UE_2024_1689_IA.html",
        "Reglamento europeo de inteligencia artificial 2024/1689 y sistemas de alto riesgo.",
        "", "SIN_CLASIFICAR", indices,
    )
    assert res_amb is not None
    assert res_amb["programa"] in ("tai-2026", "gsi-2026")
    assert res_amb["tema"].startswith("b" if res_amb["programa"] == "tai-2026" else "g")
    if "alt" in res_amb:
        assert res_amb["alt"]["programa"] != res_amb["programa"]


def test_cli_asignar_and_stats_readonly(temp_db: Path, tmp_path: Path, capsys):
    out_json = tmp_path / "topic-map.json"
    size_before = temp_db.stat().st_size
    mtime_before = temp_db.stat().st_mtime_ns

    rc = T.main([
        "asignar",
        "--db", str(temp_db),
        "--programas-dir", str(PROGRAMAS_DIR),
        "--out", str(out_json),
    ])
    assert rc == 0
    assert out_json.exists()

    # La base temporal no se ha mutado.
    assert temp_db.stat().st_size == size_before
    assert temp_db.stat().st_mtime_ns == mtime_before

    payload = json.loads(out_json.read_text(encoding="utf-8"))
    meta = payload["meta"]
    resumen = meta["resumen"]
    asig = payload["asignaciones"]

    assert meta["modo_db"] == "ro"
    assert resumen["total_passages"] == 9
    assert resumen["con_topic_antes"] == 1
    assert resumen["sin_topic_antes"] == 8
    # Rowid 1 (ya etiquetado) no debe aparecer.
    assert "1" not in asig
    # Los de señal clara deben quedar asignados con programa correcto.
    assert asig["2"]["programa"] == "tai-2026"
    assert asig["2"]["tema"] == "b1-t07"
    assert asig["4"]["programa"] == "gsi-2026"
    assert asig["4"]["tema"] == "g2-t11"
    assert asig["9"]["programa"] == "tai-2026"
    assert asig["9"]["tema"] == "b4-t03"
    # El ruido y el stub corto deben quedarse fuera.
    assert "7" not in asig
    assert "8" not in asig

    # Comprueba que stats --map funciona y reporta los conteos.
    rc_stats = T.main(["stats", "--db", str(temp_db), "--map", str(out_json)])
    assert rc_stats == 0
    out_text = capsys.readouterr().out
    assert "Asignados:" in out_text
    assert "Cobertura final:" in out_text


def test_cli_solo_alta(temp_db: Path, tmp_path: Path):
    out_json = tmp_path / "topic-map-alta.json"
    rc = T.main([
        "asignar",
        "--db", str(temp_db),
        "--programas-dir", str(PROGRAMAS_DIR),
        "--out", str(out_json),
        "--solo-alta",
    ])
    assert rc == 0
    payload = json.loads(out_json.read_text(encoding="utf-8"))
    for entry in payload["asignaciones"].values():
        assert entry["confianza"] == "alta"
    assert payload["meta"]["resumen"]["asignados_media"] == 0


def test_cyl_and_otro_classification(indices):
    res_cyl = T.classify_passage(
        "cyl-c02.pdf", "cyl-soporte-2026/cyl-c02.pdf",
        "El Estatuto de Autonomía de Castilla y León regula las Cortes de Castilla y León (LO 14/2007).",
        "legislación", "CYL", indices,
    )
    assert res_cyl is not None
    assert res_cyl["programa"] == "cyl-soporte-2026"
    assert res_cyl["tema"] == "cyl-c02"
    assert res_cyl["confianza"] == "alta"

    res_cyl_e14 = T.classify_passage(
        "TSI_ejer_1_libre_jcyl_2016.pdf", "baquedano/TSI_ejer_1_libre_jcyl_2016.pdf",
        "Servidores Windows, Directorio Activo, usuarios y supervisión del visor de eventos en Microsoft 365.",
        "sistemas", "CYL", indices,
    )
    assert res_cyl_e14 is not None
    assert res_cyl_e14["programa"] == "cyl-soporte-2026"
    assert res_cyl_e14["tema"] == "cyl-e14"

    # OTRO (excluido) nunca recibe asignación temática
    assert T.classify_passage(
        "guardia-civil.pdf", "GUARDIA-CIVIL/guardia-civil.pdf",
        "La Constitución Española de 1978 y los derechos fundamentales.",
        "legislación", "OTRO", indices,
    ) is None
