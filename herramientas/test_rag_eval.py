"""Pruebas de rag_eval con SQLite/FTS5 temporal (nunca toca las bases reales)."""

from __future__ import annotations

import json
import sqlite3
import sys
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parent))
import rag_eval as E  # noqa: E402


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
        ("s1", "TAI", "1.2", "Tribunal Constitucional",
         "El Tribunal Constitucional se compone de 12 miembros nombrados por el Rey."),
        ("s2", "TAI", "4.3", "Correo",
         "IMAP usa el puerto 143 y 993 con TLS; POP3 usa 110 y 995."),
        ("s3", "GSI", "g2-t05", "ANSI/SPARC",
         "La arquitectura ANSI/SPARC tiene nivel externo, conceptual e interno."),
        ("s4", "GSI", "g4-t10", "WAN", "MPLS y SD-WAN en redes de área extensa."),
        ("s5", "TAI", "", "Otro", "Las pilas siguen el criterio LIFO y las colas FIFO."),
    ]
    for sha, exam, topic, title, body in docs:
        conn.execute("INSERT INTO routes VALUES(?,?,?,?,?,1,?,'indexed')",
                     (f"/x/{sha}.txt", -1, f"{sha}.txt", exam, None, sha))
        conn.execute(
            "INSERT INTO passages(sha,page,anchor,method,matter,topic,title,body) VALUES(?,?,?,?,?,?,?,?)",
            (sha, 1, "", "txt", "", topic, title, body))
    conn.commit()
    conn.close()
    return path


@pytest.fixture()
def db(tmp_path):
    return make_db(tmp_path / "rag.sqlite3")


def q(**kw):
    base = {"id": "t-1", "oposicion": "TAI", "examen": "TAI", "tema": None, "tipo": "palabras",
            "consulta": "x", "terminos": ["x"], "autoridad": None, "nota": ""}
    base.update(kw)
    return base


# ---- relevancia ------------------------------------------------------------

def test_terms_match_requires_all_and_supports_alternatives_and_accents():
    text = E.normalize("El Tribunal Constitucional: 12 miembros, Sesión")
    assert E.terms_match(text, ["12 miembros", "sesion"])
    assert E.terms_match(text, ["nada|tribunal"])
    assert not E.terms_match(text, ["12 miembros", "ausente"])
    assert not E.terms_match(text, [])


def test_topic_aliases_map_program_ids_to_index_labels():
    assert E.topic_aliases("b1-t02") == {"b1-t02", "1.2"}
    assert E.topic_aliases("g2-t05") == {"g2-t05"}
    assert E.topic_aliases(None) == set()
    assert E.topic_hit({"topic": "1.2"}, q(tema="b1-t02"))
    assert not E.topic_hit({"topic": "2.2"}, q(tema="b1-t02"))


def test_authority_hit_uses_regex_on_path_and_url():
    query = q(autoridad=r"(?i)magerit")
    assert E.authority_hit({"path": "guias/MAGERIT/libro.pdf"}, query)
    assert not E.authority_hit({"path": "otro.pdf"}, query)
    assert not E.authority_hit({"path": "magerit"}, q())


# ---- métricas --------------------------------------------------------------

def fake_retriever(ranked_by_query):
    def run(query, limit, con_tema=False, con_telegram=False):
        hits = [{"title": t, "excerpt": e, "topic": tp} for t, e, tp in ranked_by_query[query["id"]]][:limit]
        out = {"results": hits, "error": None, "notas": []}
        if con_telegram:
            out["telegram"] = [{"extract": "comentario sobre pilas LIFO"}]
            out["telegram_disponible"] = True
        return out
    return run


def test_ranks_hits_mrr_and_summary():
    queries = [
        q(id="a", terminos=["alfa"], tema="b1-t01"),
        q(id="b", terminos=["beta"]),
        q(id="c", terminos=["gamma"]),
        q(id="d", terminos=["delta"]),
    ]
    ranked = {
        "a": [("t", "alfa", "1.1")],                                       # rank 1
        "b": [("t", "-", ""), ("t", "-", ""), ("t", "beta", "")],          # rank 3
        "c": [("t", "-", "")] * 5 + [("t", "gamma", "")],                  # rank 6 (fallo top-5)
        "d": [("t", "-", "")],                                             # sin acierto
    }
    res = E.run_eval(queries, fake_retriever(ranked), depth=10)
    by_id = {r["id"]: r for r in res["consultas"]}
    assert [by_id[i]["rank"] for i in "abcd"] == [1, 3, 6, None]
    assert by_id["b"]["hit"] == {"1": False, "3": True, "5": True}
    s = res["resumen"]
    assert (s["hit@1"], s["hit@3"], s["hit@5"]) == (0.25, 0.5, 0.5)
    assert s["recall@depth"] == 0.75
    assert s["mrr"] == round((1 + 1 / 3 + 1 / 6 + 0) / 4, 4)
    assert s["tema_hit@5"] == 1.0 and s["n_con_tema"] == 1
    assert {f["id"] for f in res["fallos"]} == {"c", "d"}
    assert "fallo de ranking" in next(f for f in res["fallos"] if f["id"] == "c")["diagnostico"]
    assert s["tiempo_ms"]["max"] >= s["tiempo_ms"]["mediana"] >= 0


def test_retriever_exception_counts_as_failure_not_crash():
    def boom(query, limit, con_tema=False, con_telegram=False):
        raise RuntimeError("fallo simulado")
    res = E.run_eval([q(id="z", terminos=["x"])], boom)
    assert res["resumen"]["errores"] == 1
    assert res["consultas"][0]["rank"] is None
    assert res["fallos"][0]["diagnostico"] == "error del recuperador"


def test_empty_results_summary_is_zero_not_error():
    assert E.summarize([])["hit@5"] == 0.0


def test_group_summaries_by_oposicion_and_tipo():
    queries = [q(id="a", oposicion="TAI", terminos=["alfa"]),
               q(id="b", oposicion="GSI", examen="GSI", tipo="natural", terminos=["beta"])]
    ranked = {"a": [("t", "alfa", "")], "b": [("t", "-", "")]}
    res = E.run_eval(queries, fake_retriever(ranked))
    assert res["por_oposicion"]["TAI"]["hit@1"] == 1.0
    assert res["por_oposicion"]["GSI"]["hit@1"] == 0.0
    assert set(res["por_tipo"]) == {"palabras", "natural"}


def test_telegram_union_and_rescue():
    queries = [q(id="a", terminos=["lifo"]), q(id="b", terminos=["inexistente"])]
    ranked = {"a": [("t", "-", "")], "b": [("t", "-", "")]}
    res = E.run_eval(queries, fake_retriever(ranked), comparar_telegram=True)
    tg = res["telegram"]
    assert tg["documentos_hit@5"] == 0.0
    assert tg["telegram_hit@5"] == 0.5
    assert tg["union_hit@5"] == 0.5
    assert tg["rescatadas_por_telegram"] == ["a"]


# ---- filtros ---------------------------------------------------------------

def test_select_queries_filters():
    qs = [q(id="a", oposicion="TAI", tema="b1-t01"),
          q(id="b", oposicion="GSI", examen="GSI", tipo="natural"),
          q(id="c", oposicion="CyL", examen="TAI/GSI")]
    assert [x["id"] for x in E.select_queries(qs, examen="GSI")] == ["b"]
    assert [x["id"] for x in E.select_queries(qs, oposicion="cyl")] == ["c"]
    assert [x["id"] for x in E.select_queries(qs, tema="B1-T01")] == ["a"]
    assert [x["id"] for x in E.select_queries(qs, tipo="natural")] == ["b"]
    assert [x["id"] for x in E.select_queries(qs, ids=["a", "c"])] == ["a", "c"]
    assert E.select_queries(qs, examen="TAI", tipo="natural") == []


def test_curated_set_is_valid_and_big_enough():
    assert E.validate_queries(E.CONSULTAS) == []
    assert len(E.CONSULTAS) >= 30
    assert {q["oposicion"] for q in E.CONSULTAS} == {"TAI", "GSI", "CyL"}
    assert E.validate_queries([q(id="d"), q(id="d")])
    assert E.validate_queries([q(examen="XX")])
    assert E.validate_queries([q(terminos=[])])


# ---- FTS5 temporal ---------------------------------------------------------

def test_fts_retriever_on_temp_db_filters_exam_and_ranks(db):
    run = E.retriever_fts(db)
    out = run(q(consulta="Tribunal Constitucional miembros", terminos=["12 miembros"]), 5)
    assert out["results"][0]["title"] == "Tribunal Constitucional"
    # el examen GSI no debe devolver pasajes TAI
    gsi = run(q(examen="GSI", consulta="Tribunal Constitucional"), 5)
    assert gsi["results"] == []
    # fallback OR cuando el AND estricto no devuelve nada
    out = run(q(consulta="puerto IMAP inexistente"), 5)
    assert "fallback OR" in out["notas"] and out["results"]


def test_corpus_presence_distinguishes_ranking_from_coverage_gap(db):
    assert E.corpus_presence(db, ["lifo", "fifo"]) == 1
    assert E.corpus_presence(db, ["12 miembros|nada"]) == 1
    assert E.corpus_presence(db, ["kubernetes"]) == 0
    assert E.corpus_presence(db, []) is None


def test_end_to_end_with_temp_db_diagnoses_gap(db):
    queries = [q(id="ok", consulta="pilas colas LIFO FIFO", terminos=["lifo"]),
               q(id="hueco", consulta="kubernetes pods", terminos=["kubernetes"])]
    res = E.run_eval(queries, E.retriever_fts(db), db_for_presence=db)
    assert res["resumen"]["hit@1"] == 0.5
    fallo = res["fallos"][0]
    assert fallo["id"] == "hueco" and fallo["existe_en_corpus"] == 0
    assert "hueco de cobertura" in fallo["diagnostico"]


def test_read_only_connection_refuses_writes(db):
    with pytest.raises(sqlite3.OperationalError):
        conn = E.read_only(db)
        try:
            conn.execute("INSERT INTO routes(path) VALUES('x')")
        finally:
            conn.close()


# ---- CLI y JSON ------------------------------------------------------------

def test_cli_json_out_and_filters(db, tmp_path, capsys, monkeypatch):
    monkeypatch.setattr(E, "CONSULTAS", [
        q(id="a", consulta="pilas colas LIFO FIFO", terminos=["lifo"]),
        q(id="b", oposicion="GSI", examen="GSI", consulta="ANSI/SPARC niveles", terminos=["conceptual"]),
    ])
    out = tmp_path / "res" / "eval.json"
    rc = E.main(["eval", "--db", str(db), "--retriever", "fts", "--json", "--out", str(out), "--examen", "GSI"])
    assert rc == 0
    printed = json.loads(capsys.readouterr().out)
    saved = json.loads(out.read_text(encoding="utf-8"))
    assert printed["resumen"]["n"] == saved["resumen"]["n"] == 1
    assert saved["consultas"][0]["id"] == "b" and saved["consultas"][0]["hit"]["1"] is True
    assert saved["meta"]["retriever"] == "fts" and saved["meta"]["filtros"]["examen"] == "GSI"
    assert set(saved) >= {"meta", "resumen", "por_oposicion", "por_tema", "por_tipo", "consultas", "fallos"}


def test_cli_text_report_and_errors(db, tmp_path, capsys, monkeypatch):
    monkeypatch.setattr(E, "CONSULTAS", [q(id="a", consulta="pilas LIFO", terminos=["lifo"])])
    assert E.main(["eval", "--db", str(db), "--retriever", "fts"]) == 0
    assert "hit@1=100.00%" in capsys.readouterr().out
    assert E.main(["eval", "--db", str(db), "--retriever", "fts", "--id", "nope"]) == 2
    assert E.main(["eval", "--db", str(tmp_path / "no.sqlite3")]) == 2
    assert E.main(["eval", "--db", str(db), "--profundidad", "2"]) == 2


def test_listar_json(capsys):
    assert E.main(["listar", "--json"]) == 0
    assert len(json.loads(capsys.readouterr().out)) == len(E.CONSULTAS)
