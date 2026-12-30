"""Pruebas unitarias de herramientas/rag_local.py (clasificación CyL, OTRO, SIN_CLASIFICAR y búsqueda)."""
from __future__ import annotations

from contextlib import closing
from pathlib import Path
import sqlite3
import sys

sys.path.insert(0, str(Path(__file__).resolve().parent))
import rag_local  # noqa: E402


def test_classification_cyl_tai_gsi_otro():
    # Material de Soporte Informático de Castilla y León -> CYL (no OTRO)
    assert rag_local.classification("soporte cyl tema 1.pdf", "SIN_CLASIFICAR") == "CYL"
    assert rag_local.classification("cyl-soporte-2026/cyl-c02.pdf", "SIN_CLASIFICAR") == "CYL"
    assert rag_local.classification("lecturas/cyl-e14.pdf", "SIN_CLASIFICAR") == "CYL"
    assert rag_local.classification("TSI_ejer_1_libre_jcyl_2016.pdf", "TAI") == "CYL"
    assert rag_local.classification("jcyl2026/resolucion-10-02-2026.pdf", "SIN_CLASIFICAR") == "CYL"
    assert rag_local.classification(
        "s-f - Tecnico de Soporte Informatico promocion interna - cuestionario.pdf", "TAI"
    ) == "CYL"
    assert rag_local.classification("Estatuto de Autonomía de Castilla y León.pdf", "SIN_CLASIFICAR") == "CYL"

    # Castilla-La Mancha no debe confundirse con CyL
    assert rag_local.classification(
        "Junta de Comunidades de Castilla-La Mancha/cuestionario.pdf", "SIN_CLASIFICAR"
    ) == "SIN_CLASIFICAR"

    # TAI, GSI y TAI/GSI se mantienen intactos
    assert rag_local.classification("TAI_ejer_1_2025.pdf", "SIN_CLASIFICAR") == "TAI"
    assert rag_local.classification("TAI_A_ejer_1_libre_jcyl_2026.pdf", "SIN_CLASIFICAR") == "TAI"
    assert rag_local.classification("GSI_supuesto_2025.pdf", "SIN_CLASIFICAR") == "GSI"
    assert rag_local.classification("BOE_TAI_y_GSI_2026.pdf", "SIN_CLASIFICAR") == "TAI/GSI"

    # Guardia Civil (con espacio o guion) y celador -> OTRO
    assert rag_local.classification("GUARDIA-CIVIL/APUNTES/tema1.md", "SIN_CLASIFICAR") == "OTRO"
    assert rag_local.classification("BANCO/por-tema-de-la-app/GUARDIA-CIVIL/1.md", "TAI") == "OTRO"
    assert rag_local.classification("temario celador sacyl.pdf", "SIN_CLASIFICAR") == "OTRO"

    # Documentos transversales sin marca de oposición -> default
    assert rag_local.classification("estandares/rfc9110_HTTP_Semantics.txt", "SIN_CLASIFICAR") == "SIN_CLASIFICAR"


def test_topic_data_detects_cyl_and_tai():
    matter, topic = rag_local.topic_data("cyl-soporte-2026/cyl-e14.pdf", "Servidores Windows y Linux.")
    assert topic == "cyl-e14"
    assert matter == "sistemas"

    _, topic_tai = rag_local.topic_data("Bloque 3/Tema 01 - SQL.pdf", "Modelo relacional SQL")
    assert topic_tai == "3.1"


def test_inventory_and_search_cyl_and_sin_clasificar(tmp_path: Path):
    root = tmp_path / "corpus"
    (root / "cyl-soporte-2026").mkdir(parents=True)
    (root / "GUARDIA-CIVIL").mkdir(parents=True)
    (root / "estandares").mkdir(parents=True)
    (root / "tai").mkdir(parents=True)

    f_cyl = root / "cyl-soporte-2026" / "cyl-c02.txt"
    f_cyl.write_text("El Estatuto de Autonomía de Castilla y León regula las Cortes de Castilla y León.", encoding="utf-8")
    f_gc = root / "GUARDIA-CIVIL" / "tema1.txt"
    f_gc.write_text("Tema de Guardia Civil sobre Estatuto y normativa.", encoding="utf-8")
    f_std = root / "estandares" / "rfc9110.txt"
    f_std.write_text("HTTP Semantics RFC 9110 y códigos de estado en Castilla y León.", encoding="utf-8")
    f_tai = root / "tai" / "tai-redes.txt"
    f_tai.write_text("Redes TCP/IP y modelo OSI para TAI.", encoding="utf-8")

    db_path = tmp_path / "rag.sqlite3"
    with closing(sqlite3.connect(db_path)) as conn:
        conn.row_factory = sqlite3.Row
        conn.executescript(rag_local.SCHEMA)
        rag_local.inventory(conn, [(root, "SIN_CLASIFICAR")])
        rows = {Path(r["path"]).name: (r["exam"], r["state"]) for r in conn.execute("SELECT path, exam, state FROM routes")}
        assert rows["cyl-c02.txt"] == ("CYL", "pending")
        assert rows["tema1.txt"] == ("OTRO", "excluded")
        assert rows["rfc9110.txt"] == ("SIN_CLASIFICAR", "pending")
        assert rows["tai-redes.txt"] == ("TAI", "pending")

        # Indexamos manualmente los 3 pendientes no excluidos para probar search()
        for fname, sha in [("cyl-c02.txt", "1" * 64), ("rfc9110.txt", "2" * 64), ("tai-redes.txt", "3" * 64)]:
            r = conn.execute("SELECT * FROM routes WHERE path LIKE ?", (f"%{fname}",)).fetchone()
            text = Path(r["path"]).read_text(encoding="utf-8")
            rag_local.index_document(conn, r, sha, [(1, "", text, "Texto")])
            conn.execute("UPDATE routes SET sha=?, state='indexed' WHERE path=?", (sha, r["path"]))
        conn.commit()

    hits_cyl = rag_local.search(db_path, "Estatuto Castilla", exam="CYL", limit=5)
    assert len(hits_cyl) == 1
    assert hits_cyl[0]["exam"] == "CYL"
    assert hits_cyl[0]["topic"] == "cyl-c02"

    # SIN_CLASIFICAR también es recuperable en CYL y en filtro directo SIN_CLASIFICAR
    hits_cyl_rfc = rag_local.search(db_path, "RFC 9110", exam="CYL", limit=5)
    assert len(hits_cyl_rfc) == 1
    assert hits_cyl_rfc[0]["exam"] == "SIN_CLASIFICAR"

    hits_sin = rag_local.search(db_path, "RFC 9110", exam="SIN_CLASIFICAR", limit=5)
    assert len(hits_sin) == 1
    assert hits_sin[0]["title"] == "rfc9110.txt"

    # TAI no devuelve CYL, y CYL no devuelve TAI
    assert rag_local.search(db_path, "TCP/IP", exam="CYL", limit=5) == []
    assert rag_local.search(db_path, "Estatuto Castilla", exam="TAI", limit=5) == []
