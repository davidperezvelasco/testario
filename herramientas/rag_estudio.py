"""Capa de estudio, perfilado de estilo y validación sobre el índice RAG local."""
from __future__ import annotations

import argparse
from collections import Counter
from contextlib import closing
from datetime import datetime, timezone
import json
import math
import os
from pathlib import Path, PurePosixPath
import re
import sqlite3
import statistics
import sys
import unicodedata

import rag_telegram


ROOT = Path(__file__).resolve().parents[1]
DEFAULT_DATA_DIR = Path("E:/OpoFuente-datos")
DEFAULT_DB = DEFAULT_DATA_DIR / "rag" / "opofuente-rag.sqlite3"
DEFAULT_TELEGRAM_DB = rag_telegram.DEFAULT_DB_PATH
DEFAULT_RAG_DIR = DEFAULT_DATA_DIR / "rag"
DEFAULT_BANK_DIR = ROOT / "app" / "estudio-datos"
PROGRAMS_DIR = ROOT / "biblioteca" / "programas"

VALID_EXAMS = ("TAI", "GSI", "TAI/GSI", "CYL", "TAI/GSI/CYL", "SIN_CLASIFICAR")
COVERAGE_EXAMS = ("TAI", "GSI", "CYL", "TAI/GSI", "TAI/GSI/CYL")
PROFILE_EXAMS = ("TAI", "GSI")
PROGRAM_FILES = {
    "TAI": "tai-2026.json",
    "GSI": "gsi-2026.json",
    "CYL": "cyl-soporte-2026.json",
}
UNUSABLE_KEY_STATES = {"sin_verificar", "anulada", "errata", "excluida", "pendiente", "descartada"}
UNUSABLE_PROOFS = {"sin verificar", "anulada", "descartada"}
UNUSABLE_KEY_STATUSES = {"anulada", "sin_verificar", "descartada"}
UNUSABLE_VIGENCIAS = {"anulada", "discrepancia"}

STOPWORDS = {
    "a", "al", "algo", "alguna", "algunas", "alguno", "algunos", "ante", "antes", "aquel",
    "aquella", "aquellas", "aquello", "aquellos", "como", "con", "contra", "cual", "cuales",
    "cuando", "de", "del", "desde", "donde", "dos", "e", "el", "ella", "ellas", "ello",
    "ellos", "en", "entre", "era", "es", "esa", "esas", "ese", "eso", "esos", "esta", "estan",
    "estas", "este", "esto", "estos", "fue", "ha", "han", "hasta", "hay", "la", "las", "le",
    "les", "lo", "los", "mas", "me", "mediante", "mi", "mis", "mismo", "misma", "mucho",
    "muy", "nada", "ni", "no", "nos", "o", "otra", "otras", "otro", "otros", "para", "pero",
    "poco", "por", "porque", "puede", "pueden", "que", "quien", "quienes", "se", "sea",
    "segun", "ser", "si", "sin", "sino", "sobre", "solo", "son", "su", "sus", "tambien",
    "tanto", "te", "tiene", "tienen", "todo", "todos", "toda", "todas", "tras", "tu", "tus",
    "un", "una", "unas", "uno", "unos", "y", "ya", "tema", "bloque", "regimen", "juridico",
    "caracteristicas", "funciones", "conceptos", "principios", "elementos", "componentes",
    "tipos", "tecnicas", "diferentes", "generales", "basica", "basico", "basicos", "basicas",
    "asociadas", "asociados", "relacionados", "relacionadas", "respecto", "marco", "ambito",
    "espanol", "espana", "publica", "publicas", "publico", "publicos", "administracion",
    "administraciones",
}
SHORT_ACRONYMS = {
    "ia", "sql", "uml", "xml", "api", "dns", "tcp", "udp", "ip", "lan", "wan", "man", "vpn",
    "ens", "eni", "osi", "ssl", "tls", "ssh", "ftp", "cpd", "nas", "san", "sla", "pki", "jwt",
    "soa", "etl", "php", "css", "dom", "rdf", "oid", "cpu", "ram", "rom", "erp", "crm", "git",
    "dni", "pdf", "nat", "bgp", "arp", "ntp", "url", "uri", "ejb", "jpa", "jsf", "net", "bsd",
    "ids", "ips", "waf", "dmz", "qos", "voip", "sip", "ldap", "saml", "csrf", "xss", "soc",
}

NEGATIVE_RE = re.compile(
    r"\b(?:no|excepto|incorrecta|incorrecto|falsa|falso|salvo|excluid[oa]|no\s+corresponde|"
    r"no\s+es\s+ciert[oa]|no\s+es\s+correct[oa])\b",
    re.IGNORECASE,
)
LEGAL_RE = re.compile(
    r"\b(?:art[íi]culo|art\.|ley\s+\d+|real\s+decreto|\brd\s+\d+|decreto|reglamento|"
    r"constituci[óo]n|ebep|trebep|rgpd|lopdgdd|lpac|lrjsp|ens|eni|lgtbi|boe|directiva)\b",
    re.IGNORECASE,
)
TECH_RE = re.compile(
    r"(?:\bselect\b|\bfrom\b|\bwhere\b|\bjoin\b|\bcommit\b|\bgit\b|\blinux\b|\bchmod\b|"
    r"\bipv[46]\b|\bcidr\b|\bvlan\b|\btcp\b|\budp\b|\bhttp[s]?\b|\bxml\b|\bjson\b|\bhtml\b|"
    r"\bjava\b|\bpython\b|\bclase\b|\bm[ée]todo\b|[{};]|/24|/16|/8|0x[0-9a-f]+)",
    re.IGNORECASE,
)


def normalized(text: str) -> str:
    decomposed = unicodedata.normalize("NFKD", text.casefold())
    return "".join(ch for ch in decomposed if not unicodedata.combining(ch))


def normalize_for_dedup(text: str) -> str:
    clean = re.sub(r"[^\w]+", " ", normalized(text or ""), flags=re.UNICODE)
    return re.sub(r"\s+", " ", clean).strip()


def tokenize(text: str, max_tokens: int = 24) -> list[str]:
    return re.findall(r"[^\W_]+", (text or "")[:600], flags=re.UNICODE)[:max_tokens]


def _parse_year(value) -> int:
    text = str(value).strip() if value is not None else ""
    return int(text) if text.isascii() and text.isdigit() else 0


def _escape_like(text: str) -> str:
    return text.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")


def _configure_stdio_utf8() -> None:
    for stream in (sys.stdout, sys.stderr):
        reconfigure = getattr(stream, "reconfigure", None)
        if callable(reconfigure):
            try:
                reconfigure(encoding="utf-8", errors="replace")
            except (OSError, ValueError):
                pass


def read_only(db_path: Path, timeout: float = 10.0) -> sqlite3.Connection:
    resolved = db_path.resolve()
    conn = sqlite3.connect(f"{resolved.as_uri()}?mode=ro", uri=True, timeout=timeout)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA query_only = ON")
    return conn


def existing_tables(conn: sqlite3.Connection) -> set[str]:
    return {r[0] for r in conn.execute("SELECT name FROM sqlite_master WHERE type IN ('table','view')")}


def exam_filter_values(exam: str) -> tuple[str, ...]:
    if exam == "TAI":
        return ("TAI", "TAI/GSI", "SIN_CLASIFICAR")
    if exam == "GSI":
        return ("GSI", "TAI/GSI", "SIN_CLASIFICAR")
    if exam == "CYL":
        return ("CYL", "TAI/GSI", "SIN_CLASIFICAR")
    if exam == "SIN_CLASIFICAR":
        return ("SIN_CLASIFICAR",)
    return ("TAI", "GSI", "TAI/GSI", "CYL", "SIN_CLASIFICAR")


def load_program(exam: str) -> dict | None:
    fname = PROGRAM_FILES.get(exam)
    if not fname:
        return None
    path = PROGRAMS_DIR / fname
    if not path.is_file():
        return None
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return None


def program_topics_map(exam: str) -> dict[str, dict]:
    if exam == "TAI/GSI":
        exams: tuple[str, ...] = ("TAI", "GSI")
    elif exam in ("TAI/GSI/CYL", "SIN_CLASIFICAR"):
        exams = ("TAI", "GSI", "CYL")
    else:
        exams = (exam,)
    result: dict[str, dict] = {}
    for ex in exams:
        prog = load_program(ex)
        if not prog:
            continue
        bloques_raw = prog.get("bloques")
        block_titles: dict[str, str] = {}
        if isinstance(bloques_raw, dict):
            block_titles = {str(k): str(v) for k, v in bloques_raw.items()}
        elif isinstance(bloques_raw, list):
            for entry in bloques_raw:
                if isinstance(entry, dict) and "bloque" in entry:
                    block_titles[str(entry["bloque"])] = str(entry.get("titulo") or "")
        for tema in prog.get("temas") or []:
            tid = str(tema.get("id") or "").strip()
            if not tid:
                continue
            enriched = dict(tema)
            enriched["exam"] = ex
            enriched["bloque_titulo"] = block_titles.get(str(tema.get("bloque", "")), "")
            result[tid.casefold()] = enriched
    return result


def resolve_topic(exam: str, topic_id: str) -> dict:
    raw = (topic_id or "").strip()
    if not raw:
        return {"id": "", "variants": [], "gsi_prefix": "", "cyl_prefix": "", "meta": None}
    topics = program_topics_map(exam)
    low = raw.casefold()
    variants: list[str] = [low]
    gsi_prefix = ""
    cyl_prefix = ""

    m_tai = re.match(r"^b([1-4])-t0?(\d{1,2})$", low)
    m_num = re.match(r"^([1-4])\.(\d{1,2})$", low)
    m_gsi = re.match(r"^g([1-4])-t0?(\d{1,2})$", low)
    m_cyl = re.match(r"^cyl-([ce])0?(\d{1,2})$", low)

    canonical = low
    if m_tai:
        b, n = int(m_tai.group(1)), int(m_tai.group(2))
        canonical = f"b{b}-t{n:02d}"
        if exam == "GSI":
            variants = [canonical, f"b{b}-t{n}"]
        else:
            variants = [canonical, f"{b}.{n}", f"b{b}-t{n}"]
    elif m_num:
        b, n = int(m_num.group(1)), int(m_num.group(2))
        num_form = f"{b}.{n}"
        tai_form = f"b{b}-t{n:02d}"
        gsi_form = f"g{b}-t{n:02d}"
        if exam == "GSI":
            canonical = gsi_form
            gsi_prefix = gsi_form
            variants = [gsi_form]
        else:
            canonical = tai_form
            variants = [tai_form, num_form, f"b{b}-t{n}"]
            if exam in ("TAI/GSI", "TAI/GSI/CYL"):
                gsi_prefix = gsi_form
                variants.append(gsi_form)
    elif m_gsi:
        b, n = int(m_gsi.group(1)), int(m_gsi.group(2))
        canonical = f"g{b}-t{n:02d}"
        gsi_prefix = canonical
        variants = [canonical]
    elif m_cyl:
        kind, n = m_cyl.group(1), int(m_cyl.group(2))
        canonical = f"cyl-{kind}{n:02d}"
        cyl_prefix = canonical
        variants = [canonical]

    meta = topics.get(canonical) or topics.get(low)
    seen = set()
    ordered_variants = []
    for item in variants:
        if item not in seen:
            seen.add(item)
            ordered_variants.append(item)
    return {
        "id": canonical,
        "input": raw,
        "variants": ordered_variants,
        "gsi_prefix": gsi_prefix,
        "cyl_prefix": cyl_prefix,
        "meta": meta,
    }


def keywords_from_epigrafe(epigrafe: str, max_words: int = 8) -> list[str]:
    if not epigrafe:
        return []
    words = []
    seen = set()
    for token in re.findall(r"[^\W_]+", epigrafe, flags=re.UNICODE):
        norm = normalized(token)
        if norm in seen or norm in STOPWORDS or norm.isdigit():
            continue
        if len(norm) >= 4 or norm in SHORT_ACRONYMS:
            seen.add(norm)
            words.append(token)
        if len(words) >= max_words:
            break
    return words


def fts_expression(query: str, operator: str = "AND") -> str:
    tokens = tokenize(query, max_tokens=20)
    if not tokens:
        return ""
    sep = f" {operator} "
    return sep.join('"' + tok.replace('"', "") + '"' for tok in tokens)


def collect_stats(db_path: Path, include_passages_breakdown: bool = True) -> dict:
    result: dict = {
        "db": str(db_path),
        "available": False,
        "exists": db_path.is_file(),
    }
    if not db_path.is_file():
        result["error"] = f"Base RAG no encontrada: {db_path}"
        return result
    try:
        size_bytes = db_path.stat().st_size
        result["size_bytes"] = size_bytes
        result["size_mib"] = round(size_bytes / (1024 * 1024), 2)
        with closing(read_only(db_path)) as conn:
            tables = existing_tables(conn)
            result["tables"] = sorted(tables)
            if "routes" not in tables or "passages" not in tables:
                result["error"] = "La base no contiene el esquema mínimo (routes, passages)."
                return result
            result["available"] = True
            physical = dict(conn.execute(
                "SELECT count(*) AS files, coalesce(sum(size),0) AS bytes FROM routes WHERE active=1 AND member<0"
            ).fetchone())
            members = dict(conn.execute(
                "SELECT count(*) AS files, coalesce(sum(size),0) AS bytes FROM routes WHERE active=1 AND member>=0"
            ).fetchone())
            result["routes"] = {
                "physical": physical,
                "archive_members": members,
                "by_exam": {
                    r[0]: r[1] for r in conn.execute(
                        "SELECT COALESCE(NULLIF(exam, ''), '(sin examen)') AS exam_label, count(*) "
                        "FROM routes WHERE active=1 GROUP BY exam_label ORDER BY count(*) DESC, exam_label"
                    )
                },
                "by_state": {
                    r[0]: r[1] for r in conn.execute(
                        "SELECT COALESCE(NULLIF(state, ''), '(sin estado)') AS state_label, count(*) "
                        "FROM routes WHERE active=1 GROUP BY state_label ORDER BY count(*) DESC, state_label"
                    )
                },
                "by_exam_state": [
                    dict(r) for r in conn.execute(
                        "SELECT COALESCE(NULLIF(exam, ''), '(sin examen)') AS exam, "
                        "COALESCE(NULLIF(state, ''), '(sin estado)') AS state, "
                        "count(*) AS paths, count(DISTINCT sha) AS unique_hashes "
                        "FROM routes WHERE active=1 GROUP BY 1, 2 ORDER BY 1, 2"
                    )
                ],
                "unique_indexed_hashes": conn.execute(
                    "SELECT count(DISTINCT sha) FROM routes WHERE active=1 AND state IN ('indexed','partial')"
                ).fetchone()[0],
            }
            if "documents" in tables:
                result["documents_by_state"] = {
                    r[0]: r[1] for r in conn.execute(
                        "SELECT COALESCE(NULLIF(state, ''), '(sin estado)') AS state_label, count(*) "
                        "FROM documents GROUP BY state_label ORDER BY count(*) DESC, state_label"
                    )
                }
            else:
                result["documents_by_state"] = {}
            if "passage_ids" in tables:
                result["passages_total"] = conn.execute("SELECT count(*) FROM passage_ids").fetchone()[0]
                result["passages_active_indexed"] = conn.execute(
                    "SELECT count(*) FROM passage_ids pi WHERE EXISTS ("
                    "SELECT 1 FROM routes r WHERE r.sha=pi.sha AND r.active=1 AND r.state IN ('indexed','partial'))"
                ).fetchone()[0]
            else:
                result["passages_total"] = conn.execute("SELECT count(*) FROM passages").fetchone()[0]
                result["passages_active_indexed"] = result["passages_total"]

            if include_passages_breakdown:
                result["passages_by_matter"] = [
                    {"matter": r[0], "count": r[1]}
                    for r in conn.execute(
                        "SELECT COALESCE(NULLIF(matter, ''), '(sin materia)') AS matter_label, count(*) "
                        "FROM passages GROUP BY matter_label ORDER BY 2 DESC, 1"
                    )
                ]
                result["passages_without_topic"] = conn.execute(
                    "SELECT count(*) FROM passages WHERE topic = '' OR topic IS NULL"
                ).fetchone()[0]
                result["passages_by_topic_top"] = [
                    {"topic": r[0], "count": r[1]}
                    for r in conn.execute(
                        "SELECT topic, count(*) FROM passages WHERE topic != '' AND topic IS NOT NULL "
                        "GROUP BY topic ORDER BY 2 DESC LIMIT 25"
                    )
                ]
                result["distinct_topics"] = conn.execute(
                    "SELECT count(DISTINCT topic) FROM passages WHERE topic != '' AND topic IS NOT NULL"
                ).fetchone()[0]
            if "inventory_errors" in tables:
                result["inventory_errors"] = conn.execute("SELECT count(*) FROM inventory_errors").fetchone()[0]
    except (OSError, sqlite3.Error) as exc:
        result["available"] = False
        result["error"] = f"Error al leer la base RAG: {exc}"
    return result


def format_stats(data: dict) -> str:
    if not data.get("available"):
        return f"Base RAG no disponible: {data.get('error', data.get('db'))}"
    lines = [
        f"Base RAG: {data['db']} ({data.get('size_mib', 0)} MiB)",
        f"Rutas activas: {data['routes']['physical']['files']} archivos físicos, "
        f"{data['routes']['archive_members']['files']} miembros ZIP",
        f"Contenidos únicos indexados/parciales: {data['routes']['unique_indexed_hashes']}",
        f"Pasajes totales: {data['passages_total']} (activos indexados/parciales: {data['passages_active_indexed']})",
    ]
    by_exam = ", ".join(f"{k}={v}" for k, v in data["routes"]["by_exam"].items()) or "(ninguna)"
    by_state = ", ".join(f"{k}={v}" for k, v in data["routes"]["by_state"].items()) or "(ninguna)"
    lines.append("Rutas por examen: " + by_exam)
    lines.append("Rutas por estado: " + by_state)
    if data.get("documents_by_state"):
        lines.append("Documentos por estado: " + ", ".join(f"{k}={v}" for k, v in data["documents_by_state"].items()))
    if data.get("passages_by_matter"):
        lines.append("Pasajes por materia:")
        for row in data["passages_by_matter"][:12]:
            lines.append(f"  - {row['matter']}: {row['count']}")
    if "distinct_topics" in data:
        lines.append(
            f"Temas etiquetados distintos: {data['distinct_topics']} "
            f"(pasajes sin tema: {data.get('passages_without_topic', 0)})"
        )
    if data.get("passages_by_topic_top"):
        top = ", ".join(f"{r['topic']}={r['count']}" for r in data["passages_by_topic_top"][:12])
        lines.append(f"Top temas: {top}")
    if "inventory_errors" in data:
        lines.append(f"Errores de inventario: {data['inventory_errors']}")
    return "\n".join(lines)


def _topic_sql_clause(topic_info: dict) -> tuple[str, list]:
    variants = topic_info.get("variants") or []
    gsi_prefix = topic_info.get("gsi_prefix") or ""
    cyl_prefix = topic_info.get("cyl_prefix") or ""
    clauses = []
    params: list = []
    if variants:
        placeholders = ",".join("?" for _ in variants)
        clauses.append(f"lower(COALESCE(p.topic, '')) IN ({placeholders})")
        params.extend(variants)
    if gsi_prefix:
        clauses.append("lower(COALESCE(p.title, '')) GLOB ?")
        params.append(f"{gsi_prefix}.*")
    if cyl_prefix:
        clauses.append("lower(COALESCE(p.title, '')) GLOB ?")
        params.append(f"{cyl_prefix}.*")
    if not clauses:
        return "", []
    return "(" + " OR ".join(clauses) + ")", params


def _query_fts(
    conn: sqlite3.Connection,
    expression: str,
    exams: tuple[str, ...],
    topic_clause: str,
    topic_params: list,
    limit: int,
    match_mode: str,
    preferred_exam: str = "",
) -> list[dict]:
    if not expression or limit <= 0:
        return []
    exam_placeholders = ",".join("?" for _ in exams)
    where_topic = f"WHERE {topic_clause}" if topic_clause else ""
    shortlists = (max(200, limit * 15), 2000, 6000)
    hits: list[dict] = []
    for shortlist in shortlists:
        sql = f"""
            WITH ranked AS MATERIALIZED (
                SELECT rowid, rank FROM passages
                WHERE passages MATCH ? AND rank MATCH 'bm25(0,0,0,0,0,0,2,1)'
                ORDER BY rank LIMIT ?
            )
            SELECT p.title, p.page, p.anchor,
                   replace(COALESCE(p.method, ''), 'hist?rico', 'histórico') AS method,
                   COALESCE(p.matter, '') AS matter,
                   CASE WHEN r.exam='GSI' AND lower(COALESCE(p.title, '')) GLOB 'g[1-4]-t[0-9][0-9].*'
                        THEN substr(lower(p.title), 1, 6)
                        WHEN r.exam='CYL' AND lower(COALESCE(p.title, '')) GLOB 'cyl-[ce][0-9][0-9].*'
                        THEN substr(lower(p.title), 1, 7)
                        ELSE COALESCE(p.topic, '') END AS topic,
                   substr(COALESCE(p.body, ''), 1, 1200) AS excerpt,
                   r.path, r.name AS file, r.member, r.exam, r.official_url, p.sha,
                   ranked.rank AS score
            FROM ranked
            JOIN passages p ON p.rowid = ranked.rowid
            JOIN routes r ON r.rowid = (
                SELECT x.rowid FROM routes x
                WHERE x.sha = p.sha AND x.active = 1 AND x.state IN ('indexed', 'partial')
                  AND x.exam IN ({exam_placeholders})
                ORDER BY CASE x.exam
                             WHEN ? THEN 0
                             WHEN 'SIN_CLASIFICAR' THEN 2
                             ELSE 1
                         END, x.member >= 0, x.path LIMIT 1
            )
            {where_topic}
            ORDER BY ranked.rank, p.rowid LIMIT ?
        """
        params = [expression, shortlist, *exams, preferred_exam, *topic_params, limit]
        rows = conn.execute(sql, params).fetchall()
        hits = []
        for row in rows:
            item = dict(row)
            item["match_mode"] = match_mode
            hits.append(item)
        if len(hits) >= limit:
            break
    return hits


def _query_topic_only(
    conn: sqlite3.Connection,
    exams: tuple[str, ...],
    topic_clause: str,
    topic_params: list,
    limit: int,
    preferred_exam: str = "",
) -> list[dict]:
    if not topic_clause or limit <= 0:
        return []
    exam_placeholders = ",".join("?" for _ in exams)
    sql = f"""
        SELECT p.title, p.page, p.anchor,
               replace(COALESCE(p.method, ''), 'hist?rico', 'histórico') AS method,
               COALESCE(p.matter, '') AS matter,
               CASE WHEN r.exam='GSI' AND lower(COALESCE(p.title, '')) GLOB 'g[1-4]-t[0-9][0-9].*'
                    THEN substr(lower(p.title), 1, 6)
                    WHEN r.exam='CYL' AND lower(COALESCE(p.title, '')) GLOB 'cyl-[ce][0-9][0-9].*'
                    THEN substr(lower(p.title), 1, 7)
                    ELSE COALESCE(p.topic, '') END AS topic,
               substr(COALESCE(p.body, ''), 1, 1200) AS excerpt,
               r.path, r.name AS file, r.member, r.exam, r.official_url, p.sha,
               NULL AS score
        FROM passages p
        JOIN routes r ON r.rowid = (
            SELECT x.rowid FROM routes x
            WHERE x.sha = p.sha AND x.active = 1 AND x.state IN ('indexed', 'partial')
              AND x.exam IN ({exam_placeholders})
            ORDER BY CASE x.exam
                         WHEN ? THEN 0
                         WHEN 'SIN_CLASIFICAR' THEN 2
                         ELSE 1
                     END, x.member >= 0, x.path LIMIT 1
        )
        WHERE {topic_clause}
        LIMIT ?
    """
    rows = conn.execute(sql, [*exams, preferred_exam, *topic_params, limit]).fetchall()
    out = []
    for row in rows:
        item = dict(row)
        item["match_mode"] = "topic_only"
        out.append(item)
    return out


# --- Reranking léxico opcional (sin embeddings) -----------------------------
RERANK_ENV = "OPOFUENTE_RAG_RERANK"
RERANK_WEIGHTS = {
    "prior": 0.5,      # posición BM25 original (1/(1+pos))
    "title": 1.2,      # cobertura de términos en el título
    "body": 1.0,       # cobertura de términos en el cuerpo
    "phrase_title": 1.5,
    "phrase_body": 1.0,
    "bigram": 0.8,     # fracción de bigramas consecutivos de la consulta presentes
    "proximity": 0.8,  # términos juntos en una ventana corta
    "specific": 0.3,   # densidad: pasajes cortos y centrados
    "diversity": 0.25, # penalización por fuente repetida (por selección previa)
}


def rerank_enabled(rerank: bool | None = None) -> bool:
    """``rerank`` explícito manda; si es None se consulta la variable de entorno."""
    if rerank is not None:
        return bool(rerank)
    return os.environ.get(RERANK_ENV, "").strip().casefold() in {"1", "true", "si", "sí", "on", "lexico"}


def _stem(word: str) -> str:
    return word[:6] if len(word) > 6 else word


def _rerank_terms(query: str) -> list[str]:
    out: list[str] = []
    for tok in re.findall(r"[^\W_]+", normalized(query or ""), flags=re.UNICODE):
        if tok in STOPWORDS or tok.isdigit() and len(tok) < 2:
            continue
        if len(tok) >= 3 or tok in SHORT_ACRONYMS or tok.isdigit():
            out.append(tok)
    return out


def _lexical_features(terms: list[str], title: str, body: str) -> dict:
    stems = [_stem(t) for t in terms]
    uniq = list(dict.fromkeys(stems))
    t_words = [_stem(w) for w in re.findall(r"[^\W_]+", normalized(title), flags=re.UNICODE)]
    b_words = [_stem(w) for w in re.findall(r"[^\W_]+", normalized(body), flags=re.UNICODE)]
    n = max(1, len(uniq))
    t_set, b_set = set(t_words), set(b_words)
    feats = {
        "title": sum(1 for s in uniq if s in t_set) / n,
        "body": sum(1 for s in uniq if s in b_set) / n,
    }
    t_join, b_join = " " + " ".join(t_words) + " ", " " + " ".join(b_words) + " "
    phrase = " " + " ".join(stems) + " "
    feats["phrase_title"] = 1.0 if len(stems) >= 2 and phrase in t_join else 0.0
    feats["phrase_body"] = 1.0 if len(stems) >= 2 and phrase in b_join else 0.0
    bigrams = [f" {a} {b} " for a, b in zip(stems, stems[1:])]
    feats["bigram"] = (
        sum(1 for g in bigrams if g in b_join or g in t_join) / len(bigrams) if bigrams else 0.0
    )
    # proximidad: ventana mínima de body que contiene todos los términos presentes
    present = [s for s in uniq if s in b_set]
    prox = 0.0
    if len(present) >= 2:
        need = set(present)
        positions = [(i, w) for i, w in enumerate(b_words) if w in need]
        best = None
        counts: dict[str, int] = {}
        left = 0
        for right in range(len(positions)):
            w = positions[right][1]
            counts[w] = counts.get(w, 0) + 1
            while len(counts) == len(need):
                span = positions[right][0] - positions[left][0] + 1
                best = span if best is None else min(best, span)
                lw = positions[left][1]
                counts[lw] -= 1
                if counts[lw] == 0:
                    del counts[lw]
                left += 1
        if best:
            prox = len(need) / best * (len(need) / n)
    feats["proximity"] = prox
    matched = len(set(b_words) & set(uniq))
    feats["specific"] = min(1.0, matched / math.sqrt(max(len(b_words), 1)) / 2.0)
    return feats


def rerank_hits(hits: list[dict], query: str, limit: int, weights: dict | None = None) -> list[dict]:
    """Reordena candidatos por coincidencia léxica exacta, proximidad y diversidad de fuentes."""
    w = {**RERANK_WEIGHTS, **(weights or {})}
    terms = _rerank_terms(query)
    if not terms or len(hits) < 2:
        return hits[:limit]
    scored = []
    for pos, hit in enumerate(hits):
        feats = _lexical_features(terms, hit.get("title") or "", hit.get("excerpt") or "")
        base = w["prior"] / (1 + pos)
        base += sum(w[k] * v for k, v in feats.items())
        scored.append((base, pos, hit))
    chosen: list[dict] = []
    per_source: Counter = Counter()
    remaining = scored[:]
    while remaining and len(chosen) < limit:
        best = max(
            remaining,
            key=lambda r: (r[0] - w["diversity"] * per_source[r[2].get("sha") or r[2].get("path")], -r[1]),
        )
        remaining.remove(best)
        per_source[best[2].get("sha") or best[2].get("path")] += 1
        chosen.append(best[2])
    return chosen


def retrieve_telegram_context(
    telegram_db: Path,
    exam: str,
    query: str,
    limit: int = 5,
) -> dict:
    if isinstance(limit, bool):
        raise ValueError("telegram_limit debe ser un entero entre 1 y 50.")
    limit = min(50, max(1, int(limit)))
    payload: dict = {
        "db": str(telegram_db),
        "available": False,
        "exists": telegram_db.is_file(),
        "exam": exam,
        "query": (query or "").strip(),
        "limit": limit,
        "total": 0,
        "used_or_fallback": False,
        "results": [],
        "notes": [],
    }
    if not telegram_db.is_file():
        payload["notes"].append(
            f"Aviso: base de Telegram no encontrada ({telegram_db}); se continúa sin hallazgos de Telegram."
        )
        return payload
    if not payload["query"]:
        payload["notes"].append("Aviso: sin consulta efectiva para buscar en Telegram.")
        return payload
    try:
        if exam in ("TAI/GSI", "TAI/GSI/CYL"):
            tg_exams = ("TAI", "GSI") if exam == "TAI/GSI" else ("TAI", "GSI", "CYL")
            merged: dict[tuple[str, str], dict] = {}
            used_or = False
            for ex_item in tg_exams:
                res_ex, or_ex = rag_telegram.search_with_fallback(
                    telegram_db, payload["query"], exam=ex_item, limit=limit
                )
                if or_ex and res_ex:
                    used_or = True
                for item in res_ex:
                    key = (item["source_file"], item["id"])
                    if key not in merged or item["score"] < merged[key]["score"]:
                        merged[key] = item
            results = sorted(merged.values(), key=lambda x: (x["score"], x["date"]))[:limit]
        else:
            results, used_or = rag_telegram.search_with_fallback(
                telegram_db, payload["query"], exam=exam, limit=limit
            )
    except (sqlite3.Error, OSError, ValueError) as exc:
        payload["notes"].append(
            f"Aviso: no se pudo consultar la base de Telegram ({exc}); se continúa sin hallazgos de Telegram."
        )
        return payload

    payload["available"] = True
    payload["used_or_fallback"] = bool(used_or)
    for idx, item in enumerate(results, start=1):
        enriched = dict(item)
        enriched["ref"] = f"T{idx}"
        payload["results"].append(enriched)
    payload["total"] = len(payload["results"])
    if not results:
        payload["notes"].append("No se recuperaron mensajes de Telegram para los criterios indicados.")
    elif used_or:
        payload["notes"].append(
            "Sin coincidencias exactas AND en Telegram; se amplió con consulta OR."
        )
    return payload


def retrieve_context(
    db_path: Path,
    exam: str,
    topic: str = "",
    query: str = "",
    limit: int = 8,
    include_telegram: bool = False,
    telegram_db: Path | None = None,
    telegram_limit: int = 5,
    rerank: bool | None = None,
) -> dict:
    if isinstance(limit, bool):
        raise ValueError("limit debe ser un entero entre 1 y 50.")
    limit = min(50, max(1, int(limit)))
    topic_info = resolve_topic(exam, topic)
    meta = topic_info.get("meta")
    epigrafe = (meta or {}).get("epigrafe") or ""
    explicit_query = (query or "").strip()
    derived_keywords = keywords_from_epigrafe(epigrafe) if not explicit_query and epigrafe else []
    effective_query = explicit_query or " ".join(derived_keywords)
    payload: dict = {
        "db": str(db_path),
        "available": False,
        "exam": exam,
        "topic": topic_info["id"],
        "topic_input": topic,
        "topic_epigrafe": epigrafe,
        "topic_novelty": (meta or {}).get("novedad_2026") or "",
        "query": explicit_query,
        "effective_query": effective_query,
        "limit": limit,
        "total": 0,
        "results": [],
        "notes": [],
    }
    if not db_path.is_file():
        payload["error"] = f"Base RAG no encontrada: {db_path}"
        if include_telegram:
            payload["telegram"] = retrieve_telegram_context(
                telegram_db or DEFAULT_TELEGRAM_DB, exam, effective_query, limit=telegram_limit
            )
        return payload

    exams = exam_filter_values(exam)
    topic_clause, topic_params = _topic_sql_clause(topic_info)
    hits: list[dict] = []
    seen: set[tuple] = set()
    use_rerank = rerank_enabled(rerank) and bool(effective_query)
    payload["rerank"] = use_rerank
    # con rerank se reúne un conjunto mayor de candidatos y luego se recorta a `limit`
    pool = min(50, max(limit * 3, limit + 15)) if use_rerank else limit
    pool = max(pool, limit)
    limit_real, limit = limit, pool

    def add_hits(candidates: list[dict]) -> None:
        for item in candidates:
            excerpt_key = normalize_for_dedup(item.get("excerpt") or "")[:160]
            key = excerpt_key or (item.get("sha"), item.get("page"), item.get("title"))
            if key in seen:
                continue
            seen.add(key)
            hits.append(item)
            if len(hits) >= limit:
                break

    try:
        with closing(read_only(db_path)) as conn:
            tables = existing_tables(conn)
            if "routes" not in tables or "passages" not in tables:
                payload["error"] = "La base no contiene el esquema mínimo (routes, passages)."
                return payload
            payload["available"] = True
            and_expr = fts_expression(effective_query, "AND")
            or_expr = fts_expression(effective_query, "OR")
            fetch_limit = min(50, max(limit * 4, limit + 12))

            if explicit_query and topic_clause:
                add_hits(_query_fts(conn, and_expr, exams, topic_clause, topic_params, fetch_limit, "fts_and_topic", preferred_exam=exam))
            elif derived_keywords and topic_clause:
                add_hits(_query_fts(conn, or_expr, exams, topic_clause, topic_params, fetch_limit, "fts_epigrafe_topic", preferred_exam=exam))

            if len(hits) < limit and topic_clause and not explicit_query:
                add_hits(_query_topic_only(conn, exams, topic_clause, topic_params, fetch_limit, preferred_exam=exam))

            if len(hits) < limit and and_expr:
                before = len(hits)
                add_hits(_query_fts(conn, and_expr, exams, "", [], fetch_limit, "fts_and_exam", preferred_exam=exam))
                if topic_clause and before == 0 and len(hits) > 0:
                    payload["notes"].append(
                        "Sin coincidencias etiquetadas directamente en el tema; se usó respaldo FTS filtrado por examen."
                    )

            if len(hits) < limit and or_expr and or_expr != and_expr:
                before = len(hits)
                add_hits(_query_fts(conn, or_expr, exams, "", [], fetch_limit, "fts_or_exam", preferred_exam=exam))
                if before == 0 and len(hits) > 0:
                    payload["notes"].append(
                        "Sin coincidencias estrictas (AND); se amplió con consulta flexible (OR) filtrada por examen."
                    )

            if len(hits) < limit and topic_clause and explicit_query:
                add_hits(_query_topic_only(conn, exams, topic_clause, topic_params, fetch_limit, preferred_exam=exam))

            if not hits:
                payload["notes"].append("No se recuperaron pasajes para los criterios indicados.")
    except (OSError, sqlite3.Error) as exc:
        payload["available"] = False
        payload["error"] = f"Error al consultar la base RAG: {exc}"
        return payload

    limit = limit_real
    if use_rerank:
        hits = rerank_hits(hits, effective_query, limit)
    hits = hits[:limit]
    for idx, item in enumerate(hits, start=1):
        item["ref"] = f"C{idx}"
        item["excerpt"] = re.sub(r"\s+", " ", (item.get("excerpt") or "").strip())
    payload["results"] = hits
    payload["total"] = len(hits)
    if include_telegram:
        payload["telegram"] = retrieve_telegram_context(
            telegram_db or DEFAULT_TELEGRAM_DB, exam, effective_query, limit=telegram_limit
        )
    return payload


def format_context(data: dict) -> str:
    if not data.get("available"):
        lines = [f"Base RAG no disponible: {data.get('error', data.get('db'))}"]
        tg = data.get("telegram")
        if tg:
            lines.extend(_format_telegram_lines(tg))
        return "\n".join(lines)
    header = [f"Contexto RAG · examen={data['exam']}"]
    if data.get("topic"):
        header.append(f"tema={data['topic']}")
    if data.get("query"):
        header.append(f"consulta=\"{data['query']}\"")
    lines = [" | ".join(header)]
    if data.get("topic_epigrafe"):
        lines.append(f"Epígrafe: {data['topic_epigrafe']}")
    for note in data.get("notes") or []:
        lines.append(f"Nota: {note}")
    lines.append(f"Resultados: {data['total']}")
    for item in data.get("results") or []:
        page = f"p. {item['page']}" if item.get("page") is not None else "sin pág."
        topic_tag = f" | tema:{item['topic']}" if item.get("topic") else ""
        lines.append(
            f"\n[{item['ref']}] {item.get('title') or '(sin título)'} — {item.get('file') or item.get('path')} "
            f"({page} | {item.get('method') or '?'} | {item.get('exam')}{topic_tag} | {item.get('match_mode')})"
        )
        if item.get("official_url"):
            lines.append(f"  URL oficial: {item['official_url']}")
        excerpt = (item.get("excerpt") or "")[:450]
        lines.append(f"  Extracto: {excerpt}")
    tg = data.get("telegram")
    if tg:
        lines.extend(_format_telegram_lines(tg))
    return "\n".join(lines)


def _format_telegram_lines(tg: dict) -> list[str]:
    lines = ["", "Hallazgos de Telegram (complemento citado):"]
    for note in tg.get("notes") or []:
        lines.append(f"Nota: {note}")
    if tg.get("available"):
        lines.append(f"Mensajes Telegram: {tg.get('total', 0)}")
        for item in tg.get("results") or []:
            date_text = item.get("date") or "sin fecha"
            lines.append(
                f"\n[{item['ref']}] {item.get('source_file')}#{item.get('id')} "
                f"({date_text} | {item.get('exam')} | score={item.get('score')})"
            )
            lines.append(f"  Extracto: {item.get('extract') or ''}")
            if item.get("links"):
                lines.append(f"  Enlaces: {', '.join(item['links'])}")
            if item.get("attachments"):
                lines.append(f"  Adjuntos: {', '.join(item['attachments'])}")
    return lines


def load_bank_questions(bank_dir: Path) -> tuple[list[dict], list[str]]:
    index_path = bank_dir / "indice.json"
    if not index_path.is_file():
        raise FileNotFoundError(f"No se encontró indice.json en {bank_dir}")
    idx = json.loads(index_path.read_text(encoding="utf-8"))
    if not isinstance(idx, dict):
        raise ValueError("indice.json debe contener un objeto JSON.")
    blocks = idx.get("blocks")
    if blocks is None:
        blocks = []
    if not isinstance(blocks, list):
        raise ValueError("El campo 'blocks' de indice.json debe ser una lista.")
    bank_root = bank_dir.resolve()
    questions: list[dict] = []
    block_ids: list[str] = []
    for block in blocks:
        if not isinstance(block, dict):
            continue
        fname = block.get("file")
        if not isinstance(fname, str) or not fname.strip():
            continue
        bpath = (bank_dir / fname).resolve()
        if not bpath.is_relative_to(bank_root):
            raise ValueError(f"Ruta de bloque fuera del directorio del banco: {fname}")
        if not bpath.is_file():
            continue
        bid = str(block.get("id") or fname)
        block_ids.append(bid)
        raw = json.loads(bpath.read_text(encoding="utf-8"))
        if isinstance(raw, list):
            items = raw
        elif isinstance(raw, dict):
            items = raw.get("questions") or raw.get("items") or []
        else:
            items = []
        if not isinstance(items, list):
            continue
        for q in items:
            if isinstance(q, dict):
                if not q.get("b") and bid:
                    q = dict(q)
                    q["b"] = bid
                questions.append(q)
    if blocks and not block_ids:
        raise ValueError(f"Ninguno de los bloques declarados en indice.json existe en {bank_dir}")
    return questions, block_ids


def question_matches_exam(q: dict, exam: str) -> bool:
    ex = str(q.get("exam") or "")
    src = str(q.get("f") or "")
    ex_low = ex.casefold().replace("_", " ")
    src_low = src.casefold().replace("_", " ")
    is_gsi = bool(re.search(r"\bgsi\b|gestion de sistemas|gestión de sistemas", ex_low))
    if not ex and re.search(r"\bgsi\b", src_low) and not re.search(r"\btai\b", src_low):
        is_gsi = True
    if exam == "GSI":
        return is_gsi
    if exam == "TAI":
        if is_gsi:
            return False
        if re.search(r"\btai\b", ex_low):
            return True
        return (not ex) and bool(re.search(r"\btai\b", src_low))
    return is_gsi or bool(re.search(r"\btai\b", ex_low)) or ((not ex) and bool(re.search(r"\btai\b", src_low)))


def usability_reason(q: dict) -> str | None:
    stem = q.get("e")
    if not isinstance(stem, str) or not stem.strip():
        return "enunciado_vacio"
    options = q.get("o")
    if not isinstance(options, list) or len(options) < 2:
        return "opciones_insuficientes"
    if any(not isinstance(opt, str) or not opt.strip() for opt in options):
        return "opcion_vacia"
    key = q.get("c")
    if isinstance(key, bool) or not isinstance(key, int) or not (0 <= key < len(options)):
        return "clave_invalida_o_ausente"
    if q.get("outsideProgram") is True:
        return "fuera_de_programa"
    if q.get("usable") is False or q.get("discarded") is True or q.get("anulada") is True:
        return "marcada_no_utilizable"
    key_state = str(q.get("keyState") or "").strip().casefold()
    if key_state in UNUSABLE_KEY_STATES:
        return f"keyState:{key_state}"
    proof = str(q.get("proof") or "").strip().casefold()
    if proof in UNUSABLE_PROOFS:
        return f"proof:{proof}"
    key_status = str(q.get("keyStatus") or "").strip().casefold()
    if key_status in UNUSABLE_KEY_STATUSES:
        return f"keyStatus:{key_status}"
    vigencia = str(q.get("vigencia") or "").strip().casefold()
    if vigencia in UNUSABLE_VIGENCIAS:
        return f"vigencia:{vigencia}"
    return None


def _numeric_stats(values: list[int | float]) -> dict:
    if not values:
        return {"count": 0, "mean": 0.0, "median": 0.0, "min": 0, "max": 0, "p90": 0}
    ordered = sorted(values)
    p90_idx = min(len(ordered) - 1, math.ceil(len(ordered) * 0.9) - 1)
    return {
        "count": len(ordered),
        "mean": round(statistics.fmean(ordered), 2),
        "median": round(statistics.median(ordered), 2),
        "min": ordered[0],
        "max": ordered[-1],
        "p90": ordered[p90_idx],
    }


def _classify_opening(stem: str) -> str:
    clean = re.sub(r"\s+", " ", (stem or "").strip())
    low = normalized(clean)
    patterns = (
        (r"^¿?\s*cual de las siguientes", "¿Cuál de las siguientes..."),
        (r"^¿?\s*cual de los siguientes", "¿Cuál de los siguientes..."),
        (r"^¿?\s*que\b", "¿Qué..."),
        (r"^¿?\s*cual\b", "¿Cuál..."),
        (r"^¿?\s*como\b", "¿Cómo..."),
        (r"^¿?\s*quien\b", "¿Quién..."),
        (r"^¿?\s*donde\b", "¿Dónde..."),
        (r"^¿?\s*cuando\b", "¿Cuándo..."),
        (r"^¿?\s*cuanto|^¿?\s*cuantos|^¿?\s*cuantas", "¿Cuánto/s..."),
        (r"^senale\b|^indique\b|^marque\b", "Señale / Indique..."),
        (r"^segun\b|^de acuerdo con\b|^conforme\b", "Según / Conforme a..."),
        (r"^en relacion con\b|^respecto a\b|^con respecto\b", "En relación con / Respecto a..."),
        (r"^en el contexto\b|^en un[a]?\b|^en el modelo\b", "En el contexto / En un/el..."),
        (r"^para\b", "Para..."),
        (r"^el\b|^la\b|^los\b|^las\b", "Enunciado declarativo (El/La/Los/Las...)"),
    )
    for regex, label in patterns:
        if re.search(regex, low):
            return label
    return "Otros"


def _select_examples(questions: list[dict], limit: int = 8) -> list[dict]:
    by_block: dict[str, list[dict]] = {}
    for q in questions:
        block = str(q.get("b") or "sin")
        by_block.setdefault(block, []).append(q)
    for block_items in by_block.values():
        block_items.sort(
            key=lambda item: (
                0 if str(item.get("proof") or "") == "oficial" else 1,
                -_parse_year(item.get("year")),
                abs(len(item.get("e") or "") - 140),
            )
        )
    picked: list[dict] = []
    blocks = sorted(by_block.keys())
    round_idx = 0
    while len(picked) < limit and blocks:
        added = False
        for block in blocks:
            items = by_block[block]
            if round_idx < len(items):
                q = items[round_idx]
                stem = re.sub(r"\s+", " ", (q.get("e") or "").strip())
                picked.append({
                    "id": q.get("id") or "",
                    "b": block,
                    "t": q.get("t") or "",
                    "year": q.get("year"),
                    "exam": q.get("exam") or "",
                    "proof": q.get("proof") or "",
                    "stem_chars": len(stem),
                    "option_count": len(q.get("o") or []),
                    "c": q.get("c"),
                    "excerpt": stem[:260] + ("…" if len(stem) > 260 else ""),
                    "source_ref": q.get("f") or q.get("exam") or "",
                })
                added = True
                if len(picked) >= limit:
                    break
        if not added:
            break
        round_idx += 1
    return picked


def build_style_profile(exam: str, bank_dir: Path) -> dict:
    questions, block_ids = load_bank_questions(bank_dir)
    matched = [q for q in questions if question_matches_exam(q, exam)]
    usable: list[dict] = []
    excluded: Counter[str] = Counter()
    for q in matched:
        reason = usability_reason(q)
        if reason:
            excluded[reason] += 1
        else:
            usable.append(q)

    by_block: Counter[str] = Counter()
    by_topic: Counter[str] = Counter()
    by_proof: Counter[str] = Counter()
    by_key_state: Counter[str] = Counter()
    by_vigencia: Counter[str] = Counter()
    by_year: Counter[str] = Counter()
    by_exam: Counter[str] = Counter()
    opt_counts: Counter[str] = Counter()
    answer_counts: Counter[str] = Counter()
    openings: Counter[str] = Counter()
    stem_chars: list[int] = []
    stem_words: list[int] = []
    opt_chars: list[int] = []
    opt_words: list[int] = []
    exp_words: list[int] = []

    direct_question = 0
    completion_stem = 0
    negative_stem = 0
    legal_stem = 0
    tech_stem = 0
    with_explanation = 0

    for q in usable:
        stem = re.sub(r"\s+", " ", q["e"].strip())
        options = [re.sub(r"\s+", " ", opt.strip()) for opt in q["o"]]
        by_block[str(q.get("b") or "sin")] += 1
        by_topic[str(q.get("t") or "(sin tema)")] += 1
        by_proof[str(q.get("proof") or "(sin proof)")] += 1
        by_key_state[str(q.get("keyState") or "(sin keyState)")] += 1
        by_vigencia[str(q.get("vigencia") or "vigente_o_sin_marca")] += 1
        year = q.get("year")
        by_year[str(year) if year is not None and str(year).strip() else "sin_anio"] += 1
        exam_name = str(q.get("exam") or q.get("f") or "(sin etiqueta)")
        by_exam[exam_name] += 1
        opt_counts[str(len(options))] += 1
        answer_counts[str(q["c"])] += 1
        openings[_classify_opening(stem)] += 1

        stem_chars.append(len(stem))
        stem_words.append(len(stem.split()))
        for opt in options:
            opt_chars.append(len(opt))
            opt_words.append(len(opt.split()))
        exp = q.get("x")
        if isinstance(exp, str) and exp.strip():
            with_explanation += 1
            exp_words.append(len(exp.split()))

        if "?" in stem or "¿" in stem:
            direct_question += 1
        elif stem.endswith((":", "...", "…")) or not stem.endswith("."):
            completion_stem += 1
        if NEGATIVE_RE.search(stem):
            negative_stem += 1
        if LEGAL_RE.search(stem):
            legal_stem += 1
        if TECH_RE.search(stem):
            tech_stem += 1

    total = len(usable)

    def pct(count: int) -> float:
        return round((count / total) * 100.0, 2) if total else 0.0

    year_items = sorted(by_year.items(), key=lambda kv: (kv[0] == "sin_anio", kv[0]))
    return {
        "schema": 1,
        "exam": exam,
        "generated_at": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "bank_dir": str(bank_dir),
        "blocks_scanned": block_ids,
        "total_scanned": len(questions),
        "total_matched_exam": len(matched),
        "total_usable": total,
        "excluded_count": sum(excluded.values()),
        "excluded_reasons": dict(excluded.most_common()),
        "by_block": {k: {"count": v, "pct": pct(v)} for k, v in sorted(by_block.items())},
        "distinct_topics": len([k for k in by_topic if k != "(sin tema)"]),
        "by_topic_top": [{"topic": k, "count": v, "pct": pct(v)} for k, v in by_topic.most_common(25)],
        "by_proof": dict(by_proof.most_common()),
        "by_key_state": dict(by_key_state.most_common()),
        "by_vigencia": dict(by_vigencia.most_common()),
        "by_year": dict(year_items),
        "distinct_exams": len(by_exam),
        "top_exams": [{"exam": k, "count": v} for k, v in by_exam.most_common(20)],
        "stem_length": {
            "chars": _numeric_stats(stem_chars),
            "words": _numeric_stats(stem_words),
        },
        "option_length": {
            "chars": _numeric_stats(opt_chars),
            "words": _numeric_stats(opt_words),
        },
        "option_count_distribution": dict(sorted(opt_counts.items(), key=lambda kv: int(kv[0]))),
        "answer_distribution": {
            k: {"index": int(k), "letter": "ABCD"[int(k)] if int(k) < 4 else k, "count": v, "pct": pct(v)}
            for k, v in sorted(answer_counts.items(), key=lambda kv: int(kv[0]))
        },
        "stem_types": {
            "direct_question": {"count": direct_question, "pct": pct(direct_question)},
            "completion_or_open": {"count": completion_stem, "pct": pct(completion_stem)},
            "negative_or_exception": {"count": negative_stem, "pct": pct(negative_stem)},
            "legal_reference": {"count": legal_stem, "pct": pct(legal_stem)},
            "technical_or_code": {"count": tech_stem, "pct": pct(tech_stem)},
        },
        "top_openings": [{"pattern": k, "count": v, "pct": pct(v)} for k, v in openings.most_common(12)],
        "explanations": {
            "with_explanation": with_explanation,
            "pct": pct(with_explanation),
            "words": _numeric_stats(exp_words),
        },
        "representative_examples": _select_examples(usable, limit=8),
    }


def format_profile_summary(profile: dict, out_path: Path | None = None) -> str:
    lines = [
        f"Perfil de estilo · examen={profile['exam']}",
        f"Preguntas analizadas: {profile['total_usable']} utilizables de {profile['total_matched_exam']} "
        f"coincidentes ({profile['excluded_count']} excluidas; banco total {profile['total_scanned']}).",
        f"Bloques: " + ", ".join(f"{k}={v['count']} ({v['pct']}%)" for k, v in profile["by_block"].items()),
        f"Longitud enunciado: media {profile['stem_length']['chars']['mean']} car. / "
        f"mediana {profile['stem_length']['chars']['median']} car. "
        f"({profile['stem_length']['words']['mean']} palabras de media)",
        f"Longitud opciones: media {profile['option_length']['chars']['mean']} car. / "
        f"mediana {profile['option_length']['chars']['median']} car.",
        f"Nº de opciones: " + ", ".join(f"{k}={v}" for k, v in profile["option_count_distribution"].items()),
        f"Distribución de clave: " + ", ".join(
            f"{v['letter']}={v['count']} ({v['pct']}%)" for v in profile["answer_distribution"].values()
        ),
        f"Tipos: pregunta directa {profile['stem_types']['direct_question']['pct']}%, "
        f"negativa/excepción {profile['stem_types']['negative_or_exception']['pct']}%, "
        f"referencia normativa {profile['stem_types']['legal_reference']['pct']}%, "
        f"técnica/código {profile['stem_types']['technical_or_code']['pct']}%",
        f"Exámenes distintos: {profile['distinct_exams']} | Temas distintos: {profile['distinct_topics']}",
    ]
    if profile["excluded_reasons"]:
        lines.append("Exclusiones: " + ", ".join(f"{k}={v}" for k, v in profile["excluded_reasons"].items()))
    if out_path is not None:
        lines.append(f"Guardado en: {out_path}")
    return "\n".join(lines)


def _is_valid_style_profile(obj: object) -> bool:
    if not isinstance(obj, dict):
        return False
    required_top = ("exam", "total_usable", "distinct_exams", "stem_length", "option_length", "stem_types")
    if any(k not in obj for k in required_top):
        return False
    stem_chars = (obj.get("stem_length") or {}).get("chars") if isinstance(obj.get("stem_length"), dict) else None
    opt_chars = (obj.get("option_length") or {}).get("chars") if isinstance(obj.get("option_length"), dict) else None
    stem_types = obj.get("stem_types")
    if not isinstance(stem_chars, dict) or not isinstance(opt_chars, dict) or not isinstance(stem_types, dict):
        return False
    if "mean" not in stem_chars or "median" not in stem_chars:
        return False
    if "mean" not in opt_chars or "median" not in opt_chars:
        return False
    for key in ("direct_question", "negative_or_exception", "legal_reference"):
        entry = stem_types.get(key)
        if not isinstance(entry, dict) or "pct" not in entry:
            return False
    return True


def _load_optional_profiles(exam: str, profile_path: Path | None) -> list[dict]:
    if profile_path is not None:
        if profile_path.is_file():
            loaded_profile = json.loads(profile_path.read_text(encoding="utf-8"))
            if not _is_valid_style_profile(loaded_profile):
                raise ValueError(f"El perfil de estilo no tiene la estructura esperada: {profile_path}")
            return [loaded_profile]
        raise FileNotFoundError(f"No se encontró el perfil de estilo: {profile_path}")
    if exam == "TAI/GSI":
        exams: tuple[str, ...] = ("TAI", "GSI")
    elif exam == "TAI/GSI/CYL":
        exams = ("TAI", "GSI", "CYL")
    elif exam == "SIN_CLASIFICAR":
        exams = ()
    else:
        exams = (exam,)
    loaded = []
    for ex in exams:
        candidate = DEFAULT_RAG_DIR / f"perfil-estilo-{ex.lower()}.json"
        if candidate.is_file():
            try:
                loaded_profile = json.loads(candidate.read_text(encoding="utf-8"))
                if _is_valid_style_profile(loaded_profile):
                    loaded.append(loaded_profile)
            except (OSError, ValueError):
                continue
    return loaded


def build_prompt_package(
    db_path: Path,
    exam: str,
    topic: str,
    query: str = "",
    limit: int = 8,
    mode: str = "test",
    profile_path: Path | None = None,
    include_telegram: bool = False,
    telegram_db: Path | None = None,
    telegram_limit: int = 5,
    rerank: bool | None = None,
) -> dict:
    context = retrieve_context(
        db_path,
        exam=exam,
        topic=topic,
        query=query,
        limit=limit,
        include_telegram=include_telegram,
        telegram_db=telegram_db,
        telegram_limit=telegram_limit,
        rerank=rerank,
    )
    profiles = _load_optional_profiles(exam, profile_path)
    rules = [
        "Redacta exclusivamente en español claro y técnico propio de la oposición indicada.",
        "No inventes claves, artículos, plazos, cifras ni comportamientos no respaldados por el contexto citado o una norma primaria verificable.",
        "Cada afirmación factual y cada explicación debe incluir su cita explícita ([C1], [C2]..., archivo, página o URL oficial).",
        "Separa estrictamente enunciado (`e`), opciones (`o`), clave (`c`), explicación (`x`) y fuentes (`sources`).",
        "Para preguntas tipo test o preguntas de supuesto, usa exactamente 4 opciones distintas, un único índice de clave entero en 0..3 y una explicación que justifique por qué la correcta es válida y por qué fallan los distractores principales.",
        "Si el contexto recuperado es insuficiente para sostener una clave inequívoca, omite la pregunta o marca la carencia en vez de rellenar.",
        "Todo borrador requiere revisión humana obligatoria antes de incorporarse al banco de estudio o publicarse.",
    ]
    output_schema = {
        "exam": exam,
        "topic": context.get("topic") or topic,
        "mode": mode,
        "requires_human_review": True,
        "items": [
            {
                "id": f"borrador-{exam.lower().replace('/', '-')}-{(context.get('topic') or topic or 'general')}-001",
                "type": "supuesto" if mode == "supuesto" else "test",
                "b": (context.get("topic") or "")[:2] if re.match(r"^[bg][1-4]", context.get("topic") or "") else "",
                "t": context.get("topic") or topic,
                "context": "Escenario práctico breve (obligatorio si type='supuesto')." if mode == "supuesto" else "",
                "e": "Enunciado de la pregunta...",
                "o": ["Opción A", "Opción B", "Opción C", "Opción D"],
                "c": 0,
                "x": "Explicación razonada que cita la evidencia [C1].",
                "sources": [
                    {
                        "ref": "C1",
                        "title": "Título del documento",
                        "file": "ruta/relativa/al/documento",
                        "page": 1,
                        "sha": "sha256-del-pasaje",
                        "official_url": "",
                    }
                ],
            }
        ],
    }
    if mode == "apuntes":
        output_schema = {
            "exam": exam,
            "topic": context.get("topic") or topic,
            "mode": "apuntes",
            "requires_human_review": True,
            "sections": [
                {
                    "title": "Apartado",
                    "summary": "Desarrollo técnico conciso con citas [C1].",
                    "key_points": ["Regla o concepto clave [C1]."],
                    "exam_traps": ["Error frecuente en examen [C2]."],
                    "sources": [{"ref": "C1", "title": "...", "file": "...", "page": 1, "sha": "..."}],
                }
            ],
        }
    pkg_context = {
        "db": context.get("db"),
        "available": context.get("available"),
        "total": context.get("total", 0),
        "notes": context.get("notes") or [],
        "error": context.get("error"),
        "citations": context.get("results") or [],
    }
    if context.get("telegram") is not None:
        pkg_context["telegram"] = context["telegram"]
    return {
        "schema": 1,
        "generated_at": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "exam": exam,
        "mode": mode,
        "topic": context.get("topic") or topic,
        "topic_epigrafe": context.get("topic_epigrafe") or "",
        "topic_novelty": context.get("topic_novelty") or "",
        "query": context.get("query") or "",
        "effective_query": context.get("effective_query") or "",
        "requires_human_review": True,
        "rules": rules,
        "style_profiles": profiles,
        "context": pkg_context,
        "output_schema": output_schema,
    }


def render_prompt_markdown(pkg: dict) -> str:
    mode_labels = {"test": "preguntas tipo test", "supuesto": "supuesto práctico con preguntas", "apuntes": "apuntes verificables"}
    lines = [
        f"# Paquete de prompt · {pkg['exam']} · {pkg['topic'] or '(sin tema)'} ({pkg['mode']})",
        "",
        f"> **Aviso obligatorio:** todo el contenido generado a partir de este prompt debe someterse a **revisión humana** "
        f"contra la fuente primaria o plantilla oficial antes de incorporarse al banco.",
        "",
        f"Actúa como redactor técnico especializado en oposiciones **{pkg['exam']}**. "
        f"Genera **{mode_labels.get(pkg['mode'], pkg['mode'])}** basándote únicamente en la evidencia citada a continuación.",
        "",
        "## Tema objetivo",
        f"- **ID:** `{pkg['topic'] or '(no especificado)'}`",
    ]
    if pkg.get("topic_epigrafe"):
        lines.append(f"- **Epígrafe oficial:** {pkg['topic_epigrafe']}")
    if pkg.get("topic_novelty"):
        lines.append(f"- **Novedad 2026:** {pkg['topic_novelty']}")
    if pkg.get("effective_query"):
        lines.append(f"- **Consulta de recuperación:** `{pkg['effective_query']}`")

    lines.extend(["", "## Reglas estrictas"])
    for rule in pkg["rules"]:
        lines.append(f"- {rule}")

    lines.extend(["", "## Perfil de estilo de referencia"])
    if not pkg.get("style_profiles"):
        suggested_exam = pkg["exam"] if pkg["exam"] in PROFILE_EXAMS else "TAI"
        lines.append(
            "- Perfil de estilo no disponible localmente. Genera uno con "
            f"`python -B -X utf8 herramientas/rag_estudio.py perfil --exam {suggested_exam}`."
        )
    else:
        for prof in pkg["style_profiles"]:
            lines.append(
                f"- **{prof['exam']}** ({prof['total_usable']} preguntas utilizables; "
                f"{prof['distinct_exams']} exámenes): enunciado medio {prof['stem_length']['chars']['mean']} car. "
                f"(mediana {prof['stem_length']['chars']['median']}), opciones media "
                f"{prof['option_length']['chars']['mean']} car. (mediana {prof['option_length']['chars']['median']})."
            )
            ans = ", ".join(
                f"{v['letter']} {v['pct']}%" for v in prof.get("answer_distribution", {}).values()
            )
            lines.append(
                f"  - Distribución de clave: {ans} | Pregunta directa: "
                f"{prof['stem_types']['direct_question']['pct']}% | Negativa/excepción: "
                f"{prof['stem_types']['negative_or_exception']['pct']}% | Normativa: "
                f"{prof['stem_types']['legal_reference']['pct']}%."
            )
            openings = ", ".join(f"{o['pattern']} ({o['pct']}%)" for o in prof.get("top_openings", [])[:5])
            if openings:
                lines.append(f"  - Fórmulas frecuentes: {openings}.")

    lines.extend(["", "## Contexto recuperado con citas"])
    ctx = pkg["context"]
    if ctx.get("error"):
        lines.append(f"- Error de base: {ctx['error']}")
    for note in ctx.get("notes") or []:
        lines.append(f"- Nota: {note}")
    citations = ctx.get("citations") or []
    if not citations:
        lines.append("- No se recuperaron pasajes citables.")
    for item in citations:
        page = f"p. {item['page']}" if item.get("page") is not None else "sin pág."
        lines.extend([
            "",
            f"### [{item['ref']}] {item.get('title') or '(sin título)'}",
            f"- **Archivo:** `{item.get('file') or item.get('path')}` | **Página:** {page} | "
            f"**Método:** {item.get('method') or '?'} | **Examen:** {item.get('exam')} | "
            f"**SHA:** `{(item.get('sha') or '')[:16]}`",
        ])
        if item.get("official_url"):
            lines.append(f"- **URL oficial:** {item['official_url']}")
        lines.append(f"- **Extracto:** {item.get('excerpt') or ''}")

    tg = ctx.get("telegram")
    if tg is not None:
        lines.extend([
            "",
            "## Hallazgos de Telegram (complemento citado)",
            "> Contexto informal de comunidad: **no sustituye** normativa primaria ni plantillas oficiales.",
        ])
        for note in tg.get("notes") or []:
            lines.append(f"- Nota: {note}")
        if tg.get("available"):
            for item in tg.get("results") or []:
                date_text = item.get("date") or "sin fecha"
                lines.extend([
                    "",
                    f"### [{item['ref']}] {item.get('source_file')}#{item.get('id')}",
                    f"- **Archivo fuente:** `{item.get('source_file')}` | **ID:** `{item.get('id')}` | "
                    f"**Fecha:** {date_text} | **Examen:** {item.get('exam')}",
                    f"- **Extracto:** {item.get('extract') or ''}",
                ])
                if item.get("links"):
                    lines.append(f"- **Enlaces:** {', '.join(item['links'])}")
                if item.get("attachments"):
                    lines.append(f"- **Adjuntos:** {', '.join(item['attachments'])}")

    lines.extend([
        "",
        "## Formato JSON de salida requerido",
        "```json",
        json.dumps(pkg["output_schema"], ensure_ascii=False, indent=2),
        "```",
        "",
    ])
    return "\n".join(lines)


def _extract_draft_items(data) -> tuple[list[dict], str, int]:
    if isinstance(data, list):
        items = [x for x in data if isinstance(x, dict)]
        return items, "array", len(data) - len(items)
    if isinstance(data, dict):
        for key in ("items", "questions", "preguntas", "borradores"):
            val = data.get(key)
            if isinstance(val, list):
                items = [x for x in val if isinstance(x, dict)]
                return items, key, len(val) - len(items)
        if isinstance(data.get("supuestos"), list):
            out = []
            bad_entries = 0
            for case_idx, case in enumerate(data["supuestos"], start=1):
                if not isinstance(case, dict):
                    bad_entries += 1
                    continue
                ctx = case.get("context") or case.get("enunciado_caso") or case.get("scenario") or ""
                case_items = case.get("items")
                if case_items is None:
                    case_items = case.get("questions")
                if case_items is None:
                    case_items = case.get("preguntas") or []
                if not isinstance(case_items, list):
                    bad_entries += 1
                    continue
                for item in case_items:
                    if isinstance(item, dict):
                        merged = dict(item)
                        merged.setdefault("type", "supuesto")
                        if ctx and not merged.get("context"):
                            merged["context"] = ctx
                        merged.setdefault("_case_index", case_idx)
                        out.append(merged)
                    else:
                        bad_entries += 1
            return out, "supuestos", bad_entries
    raise ValueError("Formato JSON no reconocido: se espera lista o dict con items/questions/preguntas/supuestos.")


def _source_entries(item: dict) -> list:
    raw = item.get("sources")
    if raw is None:
        raw = item.get("fuentes")
    if raw is None:
        single = item.get("citation") or item.get("cita") or item.get("source")
        if isinstance(single, str) and single.strip():
            return [single.strip()]
        if isinstance(single, dict) and single:
            return [single]
        return []
    if isinstance(raw, list):
        return raw
    if isinstance(raw, (str, dict)):
        return [raw]
    return []


SHA_HEX_RE = re.compile(r"^[0-9a-fA-F]{12,64}$")


def _verify_source_in_db(
    conn: sqlite3.Connection | None,
    source,
    has_documents_table: bool = False,
) -> tuple[str, str]:
    if isinstance(source, str):
        text = source.strip()
        if not text:
            return "empty", "referencia vacía"
        if conn is None:
            return "unchecked", text
        row = conn.execute(
            "SELECT 1 FROM routes WHERE active=1 AND (official_url=? OR name=? OR path=? OR lower(sha)=?) LIMIT 1",
            (text, text, text, text.lower()),
        ).fetchone()
        if row:
            return "verified", text
        base = PurePosixPath(text.replace("\\", "/")).name
        if len(base) >= 4:
            pat = f"%{_escape_like(base)}"
            row = conn.execute(
                "SELECT 1 FROM routes WHERE active=1 AND (name LIKE ? ESCAPE '\\' OR path LIKE ? ESCAPE '\\') LIMIT 1",
                (pat, pat),
            ).fetchone()
            if row:
                return "verified", text
        return "unverified", text
    if isinstance(source, dict):
        sha = str(source.get("sha") or source.get("sha256") or "").strip()
        url = str(source.get("official_url") or source.get("url") or "").strip()
        file_ref = str(source.get("file") or source.get("path") or source.get("name") or "").strip()
        title = str(source.get("title") or source.get("titulo") or "").strip()
        ref = str(source.get("ref") or "").strip()
        if not any((sha, url, file_ref, title, ref)):
            return "empty", "objeto fuente vacío"
        if conn is None:
            return "unchecked", file_ref or title or url or sha or ref
        if sha:
            if not SHA_HEX_RE.fullmatch(sha):
                return "bad_sha", sha
            sha_low = sha.lower()
            if len(sha_low) == 64:
                row = conn.execute(
                    "SELECT 1 FROM routes WHERE active=1 AND lower(sha)=? LIMIT 1",
                    (sha_low,),
                ).fetchone()
                if not row and has_documents_table:
                    row = conn.execute(
                        "SELECT 1 FROM documents WHERE lower(sha)=? LIMIT 1",
                        (sha_low,),
                    ).fetchone()
            else:
                pat = f"{sha_low}%"
                row = conn.execute(
                    "SELECT 1 FROM routes WHERE active=1 AND lower(sha) LIKE ? ESCAPE '\\' LIMIT 1",
                    (pat,),
                ).fetchone()
                if not row and has_documents_table:
                    row = conn.execute(
                        "SELECT 1 FROM documents WHERE lower(sha) LIKE ? ESCAPE '\\' LIMIT 1",
                        (pat,),
                    ).fetchone()
            if row:
                return "verified", sha
            return "bad_sha", sha
        if url:
            row = conn.execute(
                "SELECT 1 FROM routes WHERE active=1 AND official_url=? LIMIT 1",
                (url,),
            ).fetchone()
            if row:
                return "verified", url
        for candidate in (file_ref, title):
            if not candidate:
                continue
            row = conn.execute(
                "SELECT 1 FROM routes WHERE active=1 AND (name=? OR path=?) LIMIT 1",
                (candidate, candidate),
            ).fetchone()
            if row:
                return "verified", candidate
            base = PurePosixPath(candidate.replace("\\", "/")).name
            if len(base) >= 4:
                pat = f"%{_escape_like(base)}"
                row = conn.execute(
                    "SELECT 1 FROM routes WHERE active=1 AND (name LIKE ? ESCAPE '\\' OR path LIKE ? ESCAPE '\\') LIMIT 1",
                    (pat, pat),
                ).fetchone()
                if row:
                    return "verified", candidate
        return "unverified", file_ref or title or url or sha or ref
    return "empty", "tipo de fuente no válido"


def _jaccard_similarity(a: set[str], b: set[str]) -> float:
    if not a or not b:
        return 0.0
    return len(a & b) / len(a | b)


def validate_drafts(
    file_path: Path,
    exam: str,
    db_path: Path,
    bank_dir: Path,
) -> dict:
    report: dict = {
        "file": str(file_path),
        "exam": exam,
        "db_checked": False,
        "bank_checked": False,
        "total_items": 0,
        "valid_items": 0,
        "error_count": 0,
        "warning_count": 0,
        "errors": [],
        "warnings": [],
        "items": [],
    }
    if not file_path.is_file():
        report["errors"].append(f"No se encontró el archivo de borradores: {file_path}")
        report["error_count"] = 1
        return report
    try:
        raw_data = json.loads(file_path.read_text(encoding="utf-8"))
        items, container, bad_entries = _extract_draft_items(raw_data)
    except (OSError, ValueError) as exc:
        report["errors"].append(f"Error al leer o parsear JSON: {exc}")
        report["error_count"] = 1
        return report

    report["container"] = container
    report["total_items"] = len(items)
    if bad_entries > 0:
        report["errors"].append(
            f"Se encontraron {bad_entries} entradas no válidas (no objeto/estructura incorrecta) en `{container}`."
        )
    if not items:
        if bad_entries == 0:
            report["errors"].append("El archivo no contiene preguntas/borradores.")
        report["error_count"] = len(report["errors"])
        return report

    bank_stems: dict[str, str] = {}
    bank_tokens_by_prefix: dict[str, list[tuple[str, set[str]]]] = {}
    if bank_dir.is_dir() and (bank_dir / "indice.json").is_file():
        try:
            bank_questions, _ = load_bank_questions(bank_dir)
            report["bank_checked"] = True
            report["bank_question_count"] = len(bank_questions)
            for q in bank_questions:
                raw_stem = q.get("e")
                if not isinstance(raw_stem, str):
                    continue
                stem_norm = normalize_for_dedup(raw_stem)
                qid = str(q.get("id") or "?")
                if stem_norm:
                    bank_stems.setdefault(stem_norm, qid)
                    toks = {t for t in stem_norm.split() if len(t) >= 4}
                    if len(toks) >= 6:
                        key_tok = sorted(toks, key=len, reverse=True)[0]
                        bank_tokens_by_prefix.setdefault(key_tok, []).append((qid, toks))
        except (OSError, ValueError) as exc:
            report["warnings"].append(f"No se pudo cargar el banco existente para deduplicación: {exc}")
    else:
        report["warnings"].append(
            f"No se encontró indice.json en {bank_dir}; se omite la deduplicación contra el banco."
        )

    topics_map = program_topics_map(exam)
    conn = None
    has_documents_table = False
    try:
        if db_path.is_file():
            try:
                conn = read_only(db_path)
                tables = existing_tables(conn)
                if "routes" in tables:
                    report["db_checked"] = True
                    has_documents_table = "documents" in tables
                else:
                    report["warnings"].append(
                        f"La base RAG no contiene la tabla 'routes': {db_path}; se omite la verificación de fuentes."
                    )
                    conn.close()
                    conn = None
            except sqlite3.Error as exc:
                report["warnings"].append(f"No se pudo abrir la base RAG en solo lectura: {exc}")
                conn = None
        else:
            report["warnings"].append(
                f"Base RAG no encontrada ({db_path}); se omite la verificación de fuentes en SQLite."
            )

        seen_ids: set[str] = set()
        seen_drafts: dict[str, str] = {}
        seen_draft_tokens: list[tuple[str, set[str]]] = []
        answer_counter: Counter[int] = Counter()

        for pos, item in enumerate(items, start=1):
            explicit_id = item.get("id")
            item_id = str(explicit_id).strip() if isinstance(explicit_id, str) and explicit_id.strip() else f"item-{pos}"
            item_errors: list[str] = []
            item_warnings: list[str] = []
            if isinstance(explicit_id, str) and explicit_id.strip():
                if item_id in seen_ids:
                    item_warnings.append(f"ID `{item_id}` repetido dentro del lote.")
                else:
                    seen_ids.add(item_id)

            stem = item.get("e")
            if not isinstance(stem, str) or not stem.strip():
                item_errors.append("Enunciado (`e`) vacío o ausente.")
                stem_norm = ""
            else:
                stem_clean = stem.strip()
                stem_norm = normalize_for_dedup(stem_clean)
                if len(stem_clean) < 12:
                    item_warnings.append("Enunciado muy corto (< 12 caracteres).")

            options = item.get("o")
            if not isinstance(options, list):
                item_errors.append("Opciones (`o`) debe ser una lista de exactamente 4 textos.")
            elif len(options) != 4:
                item_errors.append(f"Se esperan exactamente 4 opciones (`o`), recibidas: {len(options)}.")
            else:
                opt_norms = []
                for idx, opt in enumerate(options):
                    if not isinstance(opt, str) or not opt.strip():
                        item_errors.append(f"Opción {idx} vacía o no textual.")
                    else:
                        opt_norms.append(normalize_for_dedup(opt))
                if len(opt_norms) == 4 and len(set(opt_norms)) < 4:
                    item_errors.append("Existen opciones duplicadas tras normalizar el texto.")

            key = item.get("c")
            if isinstance(key, bool) or not isinstance(key, int) or not (0 <= key <= 3):
                item_errors.append(f"Índice de clave (`c`) inválido: {key!r} (debe ser entero 0..3).")
            else:
                answer_counter[key] += 1

            explanation = item.get("x")
            if not isinstance(explanation, str) or not explanation.strip():
                item_errors.append("Explicación (`x`) vacía o ausente.")
            else:
                exp_clean = explanation.strip()
                if len(exp_clean) < 15:
                    item_errors.append("Explicación (`x`) demasiado corta (< 15 caracteres).")
                elif len(exp_clean.split()) < 10:
                    item_warnings.append("Explicación breve (< 10 palabras).")

            item_type = str(item.get("type") or "test").casefold()
            if item_type == "supuesto":
                ctx_text = item.get("context") or item.get("enunciado_caso") or item.get("scenario")
                if not isinstance(ctx_text, str) or not ctx_text.strip():
                    item_warnings.append("Supuesto sin contexto/escenario (`context`).")

            topic_tag = str(item.get("t") or "").strip().casefold()
            if topic_tag and topics_map and topic_tag not in topics_map:
                resolved = resolve_topic(exam, topic_tag)
                if not resolved.get("meta"):
                    item_warnings.append(f"Tema `{item.get('t')}` no figura en el temario oficial {exam}.")

            sources = _source_entries(item)
            verified_count = 0
            unverified_refs = []
            if not sources:
                item_errors.append("Falta al menos una fuente o cita (`sources`/`fuentes`/`citation`).")
            else:
                for src in sources:
                    status, detail = _verify_source_in_db(conn, src, has_documents_table=has_documents_table)
                    if status == "empty":
                        item_errors.append(f"Fuente inválida: {detail}.")
                    elif status == "bad_sha":
                        item_errors.append(f"SHA de fuente no encontrado en la base RAG: {detail}.")
                    elif status == "verified":
                        verified_count += 1
                    elif status == "unverified":
                        unverified_refs.append(detail)
                if unverified_refs:
                    item_warnings.append(
                        f"Referencias no localizadas en el índice RAG local: {', '.join(unverified_refs[:3])}."
                    )

            if stem_norm:
                if stem_norm in seen_drafts:
                    item_errors.append(f"Duplicado exacto dentro del lote (coincide con `{seen_drafts[stem_norm]}`).")
                else:
                    seen_drafts[stem_norm] = item_id
                if stem_norm in bank_stems:
                    item_errors.append(f"Duplicado exacto contra el banco existente (`{bank_stems[stem_norm]}`).")
                toks = {t for t in stem_norm.split() if len(t) >= 4}
                if len(toks) >= 6:
                    for prev_id, prev_toks in seen_draft_tokens:
                        if _jaccard_similarity(toks, prev_toks) >= 0.85 and prev_id != item_id:
                            item_warnings.append(f"Alta similitud con otro borrador del lote (`{prev_id}`).")
                            break
                    seen_draft_tokens.append((item_id, toks))
                    if stem_norm not in bank_stems:
                        key_tok = sorted(toks, key=len, reverse=True)[0]
                        for qid, btoks in bank_tokens_by_prefix.get(key_tok, ()):
                            if _jaccard_similarity(toks, btoks) >= 0.88:
                                item_warnings.append(f"Posible duplicado cercano en el banco (`{qid}`).")
                                break

            if not item_errors:
                report["valid_items"] += 1
            for err in item_errors:
                report["errors"].append(f"[{item_id}] {err}")
            for warn in item_warnings:
                report["warnings"].append(f"[{item_id}] {warn}")
            report["items"].append({
                "id": item_id,
                "valid": not item_errors,
                "verified_sources": verified_count,
                "errors": item_errors,
                "warnings": item_warnings,
            })

        if len(items) >= 8 and len(answer_counter) == 1:
            only_key = next(iter(answer_counter))
            report["warnings"].append(
                f"Todas las preguntas ({len(items)}) tienen la misma clave ({'ABCD'[only_key]})."
            )
    finally:
        if conn is not None:
            conn.close()

    report["error_count"] = len(report["errors"])
    report["warning_count"] = len(report["warnings"])
    return report


def format_validation_report(report: dict) -> str:
    status = "VÁLIDO" if report["error_count"] == 0 else "CON ERRORES"
    lines = [
        f"Validación de borradores · {status}",
        f"Archivo: {report['file']} | Examen: {report['exam']}",
        f"Items: {report['valid_items']}/{report['total_items']} válidos | "
        f"Errores: {report['error_count']} | Avisos: {report['warning_count']}",
        f"Comprobación contra banco: {'sí' if report['bank_checked'] else 'no'} | "
        f"Comprobación contra base RAG: {'sí' if report['db_checked'] else 'no'}",
    ]
    if report["errors"]:
        lines.append("\nErrores:")
        for err in report["errors"]:
            lines.append(f"  - {err}")
    if report["warnings"]:
        lines.append("\nAvisos:")
        for warn in report["warnings"]:
            lines.append(f"  - {warn}")
    return "\n".join(lines)


def _write_output(path: Path, text: str) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(text, encoding="utf-8")


PRIORITY_RANK = {
    "P1_critico": 1,
    "P2_alto": 2,
    "P3_medio": 3,
    "P4_cubierto": 4,
}


def _classify_coverage_gap(
    doc_passages_exact: int,
    doc_docs_exact: int,
    telegram_messages_or: int | None,
    novedad_2026: str,
) -> tuple[str, list[str]]:
    reasons: list[str] = []
    if doc_passages_exact == 0:
        reasons.append("sin_pasajes_documentales_etiquetados")
        if novedad_2026:
            reasons.append("novedad_2026")
        if telegram_messages_or == 0:
            reasons.append("sin_mensajes_telegram")
        return "P1_critico", reasons

    if novedad_2026:
        reasons.append("novedad_2026")
    if doc_passages_exact < 30:
        reasons.append("pocos_pasajes_documentales(<30)")
    elif doc_passages_exact < 100:
        reasons.append("cobertura_documental_baja(<100)")
    if doc_docs_exact <= 1:
        reasons.append("fuente_documental_unica")
    if telegram_messages_or == 0:
        reasons.append("sin_mensajes_telegram")

    if novedad_2026 or doc_passages_exact < 30 or (doc_docs_exact <= 1 and telegram_messages_or == 0):
        return "P2_alto", reasons
    if doc_docs_exact <= 1 or doc_passages_exact < 100 or telegram_messages_or == 0:
        return "P3_medio", reasons
    return "P4_cubierto", reasons


def compute_coverage(
    db_path: Path,
    telegram_db: Path | None = None,
    exam: str = "TAI/GSI",
) -> dict:
    tg_path = telegram_db if telegram_db is not None else DEFAULT_TELEGRAM_DB
    if exam == "TAI/GSI":
        exams_to_scan: tuple[str, ...] = ("TAI", "GSI")
    elif exam == "TAI/GSI/CYL":
        exams_to_scan = ("TAI", "GSI", "CYL")
    else:
        exams_to_scan = (exam,)
    report: dict = {
        "schema": 1,
        "generated_at": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "doc_db": str(db_path),
        "doc_available": False,
        "telegram_db": str(tg_path),
        "telegram_available": False,
        "exams": list(exams_to_scan),
        "methodology": {
            "doc_exact": (
                "Conteo de pasajes en `passages` vinculados a rutas activas `indexed`/`partial` "
                "del examen (o `TAI/GSI`), emparejados por etiqueta exacta `topic` (TAI: p. ej. `3.1`, "
                "`b3-t01`), prefijo de título `g[1-4]-t[0-9][0-9].*` (GSI) o prefijo/etiqueta "
                "`cyl-[ce][0-9][0-9]` (CYL)."
            ),
            "telegram_keywords": (
                "Conteo heurístico en `telegram_fts` usando hasta 4 palabras clave derivadas de "
                "`epigrafe` (`keywords_from_epigrafe`), filtrado por `exam IN (examen, 'TAI/GSI')`. "
                "`telegram_messages_or` usa operador OR; `telegram_messages_and2` usa AND sobre las "
                "dos primeras palabras clave. No sustituye revisión documental."
            ),
            "priority_rules": {
                "P1_critico": "doc_passages_exact == 0",
                "P2_alto": "novedad_2026 no vacío, o doc_passages_exact < 30, o (doc_docs_exact <= 1 y telegram_messages_or == 0)",
                "P3_medio": "doc_docs_exact <= 1, o doc_passages_exact < 100, o telegram_messages_or == 0",
                "P4_cubierto": "resto",
            },
        },
        "warnings": [],
        "summary": {},
        "topics": [],
        "prioritized_gaps": [],
    }
    if not db_path.is_file():
        report["error"] = f"Base RAG documental no encontrada: {db_path}"
        return report

    tg_conn: sqlite3.Connection | None = None
    if tg_path.is_file():
        try:
            tg_conn = rag_telegram.read_only(tg_path)
            tg_tables = existing_tables(tg_conn)
            if "telegram_fts" in tg_tables and "messages" in tg_tables:
                report["telegram_available"] = True
            else:
                report["warnings"].append(
                    f"La base de Telegram ({tg_path}) no contiene telegram_fts/messages; conteos Telegram en null."
                )
                tg_conn.close()
                tg_conn = None
        except (sqlite3.Error, OSError) as exc:
            report["warnings"].append(
                f"No se pudo abrir la base de Telegram ({tg_path}): {exc}; conteos Telegram en null."
            )
            tg_conn = None
    else:
        report["warnings"].append(
            f"Base de Telegram no encontrada ({tg_path}); conteos Telegram en null."
        )

    try:
        with closing(read_only(db_path)) as doc_conn:
            tables = existing_tables(doc_conn)
            if "routes" not in tables or "passages" not in tables:
                report["error"] = "La base documental no contiene el esquema mínimo (routes, passages)."
                return report
            report["doc_available"] = True

            sha_exams: dict[str, set[str]] = {}
            for r_sha, r_exam in doc_conn.execute(
                "SELECT sha, exam FROM routes WHERE active = 1 AND state IN ('indexed', 'partial') AND sha IS NOT NULL"
            ):
                sha_exams.setdefault(str(r_sha), set()).add(str(r_exam))

            want_tai = "TAI" in exams_to_scan
            want_gsi = "GSI" in exams_to_scan
            want_cyl = "CYL" in exams_to_scan

            doc_total_passages = 0
            doc_untagged_passages = 0
            tai_exact_counts: Counter[str] = Counter()
            tai_exact_shas: dict[str, set[str]] = {}
            gsi_exact_counts: Counter[str] = Counter()
            gsi_exact_shas: dict[str, set[str]] = {}
            cyl_exact_counts: Counter[str] = Counter()
            cyl_exact_shas: dict[str, set[str]] = {}

            gsi_title_re = re.compile(r"^(g[1-4]-t[0-9]{2})\.")
            gsi_topic_re = re.compile(r"^g[1-4]-t[0-9]{2}$")
            cyl_title_re = re.compile(r"^(cyl-[ce][0-9]{2})\.")
            cyl_topic_re = re.compile(r"^cyl-[ce][0-9]{2}$")

            for p_sha, p_topic, p_title in doc_conn.execute("SELECT sha, topic, title FROM passages"):
                doc_total_passages += 1
                topic_low = (p_topic or "").strip().casefold()
                if not topic_low:
                    doc_untagged_passages += 1
                exams_for_sha = sha_exams.get(str(p_sha))
                if not exams_for_sha:
                    continue
                title_low = (p_title or "").strip().casefold()

                if want_tai and topic_low and ("TAI" in exams_for_sha or "TAI/GSI" in exams_for_sha):
                    tai_exact_counts[topic_low] += 1
                    tai_exact_shas.setdefault(topic_low, set()).add(str(p_sha))

                if want_gsi and ("GSI" in exams_for_sha or "TAI/GSI" in exams_for_sha):
                    m_gt = gsi_title_re.match(title_low)
                    gsi_tid = m_gt.group(1) if m_gt else (topic_low if gsi_topic_re.match(topic_low) else "")
                    if gsi_tid:
                        gsi_exact_counts[gsi_tid] += 1
                        gsi_exact_shas.setdefault(gsi_tid, set()).add(str(p_sha))

                if want_cyl and ("CYL" in exams_for_sha or "TAI/GSI" in exams_for_sha):
                    m_ct = cyl_title_re.match(title_low)
                    cyl_tid = m_ct.group(1) if m_ct else (topic_low if cyl_topic_re.match(topic_low) else "")
                    if cyl_tid:
                        cyl_exact_counts[cyl_tid] += 1
                        cyl_exact_shas.setdefault(cyl_tid, set()).add(str(p_sha))

            tg_by_exam: dict[str, int] = {}
            if tg_conn is not None:
                tg_by_exam = {
                    str(r[0]): int(r[1])
                    for r in tg_conn.execute("SELECT exam, COUNT(*) FROM messages GROUP BY exam").fetchall()
                }

            per_exam_summary: dict[str, dict] = {}
            all_topics: list[dict] = []

            for ex in exams_to_scan:
                prog = load_program(ex)
                if not prog:
                    report["warnings"].append(f"No se pudo cargar el temario oficial para {ex}.")
                    continue
                temas = prog.get("temas") or []
                prio_counter: Counter[str] = Counter()
                zero_doc = 0
                zero_tg = 0
                doc_passages_sum = 0
                for tema in temas:
                    tid = str(tema.get("id") or "").strip()
                    if not tid:
                        continue
                    epigrafe = str(tema.get("epigrafe") or "")
                    novedad = str(tema.get("novedad_2026") or "")
                    tinfo = resolve_topic(ex, tid)
                    variants = tinfo.get("variants") or [tid.casefold()]

                    doc_passages_exact = 0
                    doc_docs_exact = 0
                    if ex == "TAI":
                        shas_union: set[str] = set()
                        for v in variants:
                            if v in tai_exact_counts:
                                doc_passages_exact += tai_exact_counts[v]
                                shas_union |= tai_exact_shas.get(v, set())
                        doc_docs_exact = len(shas_union)
                    elif ex == "GSI":
                        tid_low = tid.casefold()
                        doc_passages_exact = gsi_exact_counts.get(tid_low, 0)
                        doc_docs_exact = len(gsi_exact_shas.get(tid_low, set()))
                    elif ex == "CYL":
                        tid_low = tid.casefold()
                        doc_passages_exact = cyl_exact_counts.get(tid_low, 0)
                        doc_docs_exact = len(cyl_exact_shas.get(tid_low, set()))

                    keywords = keywords_from_epigrafe(epigrafe, max_words=4)
                    tg_or: int | None = None
                    tg_and2: int | None = None
                    if tg_conn is not None:
                        if keywords:
                            q_or = rag_telegram.escape_fts_query(" ".join(keywords), operator="OR")
                            tg_or = int(
                                tg_conn.execute(
                                    "SELECT COUNT(*) FROM telegram_fts WHERE telegram_fts MATCH ? "
                                    "AND exam IN (?, 'TAI/GSI')",
                                    (q_or, ex),
                                ).fetchone()[0]
                            )
                            if len(keywords) >= 2:
                                q_and2 = rag_telegram.escape_fts_query(" ".join(keywords[:2]), operator="AND")
                                tg_and2 = int(
                                    tg_conn.execute(
                                        "SELECT COUNT(*) FROM telegram_fts WHERE telegram_fts MATCH ? "
                                        "AND exam IN (?, 'TAI/GSI')",
                                        (q_and2, ex),
                                    ).fetchone()[0]
                                )
                            else:
                                tg_and2 = tg_or
                        else:
                            tg_or = 0
                            tg_and2 = 0

                    priority, reasons = _classify_coverage_gap(
                        doc_passages_exact, doc_docs_exact, tg_or, novedad
                    )
                    prio_counter[priority] += 1
                    doc_passages_sum += doc_passages_exact
                    if doc_passages_exact == 0:
                        zero_doc += 1
                    if tg_or == 0:
                        zero_tg += 1

                    all_topics.append({
                        "exam": ex,
                        "topic_id": tid,
                        "bloque": tema.get("bloque"),
                        "n": tema.get("n"),
                        "epigrafe": epigrafe,
                        "novedad_2026": novedad,
                        "query_keywords": keywords,
                        "doc_passages_exact": doc_passages_exact,
                        "doc_docs_exact": doc_docs_exact,
                        "telegram_messages_or": tg_or,
                        "telegram_messages_and2": tg_and2,
                        "priority": priority,
                        "gap_reasons": reasons,
                    })

                per_exam_summary[ex] = {
                    "topics_total": sum(prio_counter.values()),
                    "doc_passages_exact_total": doc_passages_sum,
                    "topics_without_doc_exact": zero_doc,
                    "topics_without_telegram_or": zero_tg if tg_conn is not None else None,
                    "by_priority": {k: prio_counter.get(k, 0) for k in PRIORITY_RANK},
                }

            report["topics"] = all_topics
            report["prioritized_gaps"] = sorted(
                (t for t in all_topics if t["priority"] != "P4_cubierto"),
                key=lambda t: (
                    PRIORITY_RANK[t["priority"]],
                    t["doc_passages_exact"],
                    t["doc_docs_exact"],
                    -1 if t["telegram_messages_or"] is None else t["telegram_messages_or"],
                    t["exam"],
                    t["topic_id"],
                ),
            )
            report["summary"] = {
                "topics_total": len(all_topics),
                "doc_passages_total_db": int(doc_total_passages),
                "doc_passages_untagged_db": int(doc_untagged_passages),
                "telegram_messages_by_exam": tg_by_exam if tg_conn is not None else None,
                "by_exam": per_exam_summary,
                "gaps_total": len(report["prioritized_gaps"]),
            }
    except (sqlite3.Error, OSError) as exc:
        report["doc_available"] = False
        report["error"] = f"Error al calcular cobertura: {exc}"
    finally:
        if tg_conn is not None:
            tg_conn.close()
    return report


def render_coverage_markdown(report: dict) -> str:
    exams_label = "/".join(report.get("exams") or ["TAI", "GSI"])
    if not report.get("doc_available"):
        return f"# Cobertura {exams_label}\n\nError: {report.get('error', report.get('doc_db'))}\n"
    summary = report.get("summary") or {}
    lines = [
        f"# Cobertura por temas {exams_label}",
        "",
        f"- **Generado:** `{report['generated_at']}`",
        f"- **Base documental:** `{report['doc_db']}` (pasajes totales: **{summary.get('doc_passages_total_db', 0)}**, sin etiqueta `topic`: **{summary.get('doc_passages_untagged_db', 0)}**)",
        f"- **Base Telegram:** `{report['telegram_db']}` ({'disponible' if report.get('telegram_available') else 'no disponible'})",
    ]
    tg_by_exam = summary.get("telegram_messages_by_exam")
    if isinstance(tg_by_exam, dict):
        dist = ", ".join(f"`{k}`={v}" for k, v in sorted(tg_by_exam.items()))
        lines.append(f"- **Mensajes Telegram por examen:** {dist}")
    for warn in report.get("warnings") or []:
        lines.append(f"- **Aviso:** {warn}")

    lines.extend(["", "## Resumen por oposición", "", "| Examen | Temas | Pasajes exactos | Sin doc | Sin TG (OR) | P1 | P2 | P3 | P4 |", "| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |"])
    for ex, info in (summary.get("by_exam") or {}).items():
        bp = info["by_priority"]
        no_tg = "n/d" if info["topics_without_telegram_or"] is None else str(info["topics_without_telegram_or"])
        lines.append(
            f"| {ex} | {info['topics_total']} | {info['doc_passages_exact_total']} | "
            f"{info['topics_without_doc_exact']} | {no_tg} | "
            f"{bp['P1_critico']} | {bp['P2_alto']} | {bp['P3_medio']} | {bp['P4_cubierto']} |"
        )

    lines.extend(["", "## Huecos priorizados", ""])
    gaps = report.get("prioritized_gaps") or []
    if not gaps:
        lines.append("Sin huecos detectados según las reglas actuales.")
    else:
        lines.append("| Prioridad | Examen | Tema | Pasajes doc | Docs | TG (OR) | TG (AND2) | Motivos | Epígrafe (resumen) |")
        lines.append("| --- | --- | --- | ---: | ---: | ---: | ---: | --- | --- |")
        for t in gaps:
            tg_or = "n/d" if t["telegram_messages_or"] is None else str(t["telegram_messages_or"])
            tg_and = "n/d" if t["telegram_messages_and2"] is None else str(t["telegram_messages_and2"])
            epi = re.sub(r"\s+", " ", t["epigrafe"]).replace("|", "/")
            if len(epi) > 90:
                epi = epi[:87].rstrip() + "..."
            lines.append(
                f"| {t['priority']} | {t['exam']} | `{t['topic_id']}` | "
                f"{t['doc_passages_exact']} | {t['doc_docs_exact']} | {tg_or} | {tg_and} | "
                f"{', '.join(t['gap_reasons'])} | {epi} |"
            )

    lines.extend([
        "",
        "## Metodología y limitaciones",
        f"- **Documental (`doc_passages_exact`):** {report['methodology']['doc_exact']}",
        f"- **Telegram (`telegram_messages_or` / `telegram_messages_and2`):** {report['methodology']['telegram_keywords']}",
        "- **Reglas de prioridad:** "
        + "; ".join(f"`{k}`: {v}" for k, v in report["methodology"]["priority_rules"].items())
        + ".",
        "",
    ])
    return "\n".join(lines)


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        prog="rag_estudio.py",
        description="Capa de estudio, perfilado de estilo, prompts citados y validación sobre el RAG local de Testario.",
    )
    parser.add_argument("--db", type=Path, default=DEFAULT_DB, help="Ruta a la base SQLite/FTS5 del RAG local.")
    sub = parser.add_subparsers(dest="action", required=True)

    p_stats = sub.add_parser("stats", help="Resumen de la base RAG (tolerante a base ausente).")
    p_stats.add_argument("--db", type=Path, default=argparse.SUPPRESS, help="Ruta a la base SQLite/FTS5.")
    p_stats.add_argument("--json", action="store_true", help="Salida en JSON.")

    p_ctx = sub.add_parser("context", help="Recupera pasajes citados por examen, tema y/o consulta.")
    p_ctx.add_argument("--db", type=Path, default=argparse.SUPPRESS, help="Ruta a la base SQLite/FTS5.")
    p_ctx.add_argument("--exam", required=True, choices=VALID_EXAMS, help="Oposición objetivo.")
    p_ctx.add_argument("--topic", default="", help="ID de tema del temario oficial (p. ej. b3-t01, 3.1, g2-t05).")
    p_ctx.add_argument("--query", default="", help="Consulta FTS5 libre.")
    p_ctx.add_argument("--limit", type=int, default=8, help="Máximo de pasajes a devolver (1-50).")
    p_ctx.add_argument("--telegram", "--con-telegram", dest="con_telegram", action="store_true", help="Anexa hallazgos de Telegram citados si la base existe.")
    p_ctx.add_argument("--telegram-db", type=Path, default=DEFAULT_TELEGRAM_DB, help="Ruta a la base SQLite de Telegram.")
    p_ctx.add_argument("--telegram-limit", type=int, default=5, help="Máximo de mensajes de Telegram a anexar (1-50).")
    p_ctx.add_argument("--rerank", dest="rerank", action="store_true", default=None, help="Reordena con reranking léxico (frases, proximidad, diversidad). También: OPOFUENTE_RAG_RERANK=1.")
    p_ctx.add_argument("--no-rerank", dest="rerank", action="store_false", help="Desactiva el reranking léxico aunque la variable de entorno lo active.")
    p_ctx.add_argument("--json", action="store_true", help="Salida en JSON.")

    p_prof = sub.add_parser("perfil", help="Calcula el perfil de estilo de preguntas reales del banco.")
    p_prof.add_argument("--exam", required=True, choices=PROFILE_EXAMS, help="Oposición a perfilar.")
    p_prof.add_argument("--bank-dir", type=Path, default=DEFAULT_BANK_DIR, help="Directorio del banco estudio-datos.")
    p_prof.add_argument("--out", type=Path, default=None, help="Ruta JSON de salida (por defecto en E:/OpoFuente-datos/rag).")
    p_prof.add_argument("--json", action="store_true", help="Imprime el perfil completo en JSON por stdout.")

    p_prompt = sub.add_parser("prompt", help="Genera un paquete de prompt citado con perfil de estilo y reglas estrictas.")
    p_prompt.add_argument("--db", type=Path, default=argparse.SUPPRESS, help="Ruta a la base SQLite/FTS5.")
    p_prompt.add_argument("--exam", required=True, choices=VALID_EXAMS, help="Oposición objetivo.")
    p_prompt.add_argument("--topic", required=True, help="ID de tema objetivo.")
    p_prompt.add_argument("--query", default="", help="Consulta FTS5 adicional.")
    p_prompt.add_argument("--limit", type=int, default=8, help="Máximo de pasajes citados (1-50).")
    p_prompt.add_argument("--mode", choices=("test", "apuntes", "supuesto"), default="test", help="Tipo de material.")
    p_prompt.add_argument("--profile", type=Path, default=None, help="Ruta al JSON de perfil de estilo.")
    p_prompt.add_argument("--format", dest="fmt", choices=("md", "json"), default=None, help="Formato de salida.")
    p_prompt.add_argument("--telegram", "--con-telegram", dest="con_telegram", action="store_true", help="Anexa hallazgos de Telegram citados si la base existe.")
    p_prompt.add_argument("--telegram-db", type=Path, default=DEFAULT_TELEGRAM_DB, help="Ruta a la base SQLite de Telegram.")
    p_prompt.add_argument("--telegram-limit", type=int, default=5, help="Máximo de mensajes de Telegram a anexar (1-50).")
    p_prompt.add_argument("--out", type=Path, default=None, help="Ruta de archivo donde guardar el paquete.")

    p_cov = sub.add_parser("cobertura", help="Calcula cobertura documental y Telegram por tema TAI/GSI/CYL.")
    p_cov.add_argument("--db", type=Path, default=argparse.SUPPRESS, help="Ruta a la base SQLite/FTS5 documental.")
    p_cov.add_argument("--telegram-db", type=Path, default=DEFAULT_TELEGRAM_DB, help="Ruta a la base SQLite de Telegram.")
    p_cov.add_argument("--exam", choices=COVERAGE_EXAMS, default="TAI/GSI", help="Oposición a evaluar (por defecto: TAI/GSI).")
    p_cov.add_argument("--out", type=Path, default=None, help="Ruta de salida JSON o Markdown.")
    p_cov.add_argument("--md-out", type=Path, default=None, help="Ruta adicional opcional para guardar el resumen Markdown.")
    p_cov.add_argument("--format", dest="fmt", choices=("json", "md"), default=None, help="Formato de salida para --out o stdout.")

    p_val = sub.add_parser("validate", help="Valida un lote JSON de preguntas o supuestos generados.")
    p_val.add_argument("--db", type=Path, default=argparse.SUPPRESS, help="Ruta a la base SQLite/FTS5.")
    p_val.add_argument("--file", type=Path, required=True, help="Archivo JSON con borradores.")
    p_val.add_argument("--exam", required=True, choices=VALID_EXAMS, help="Oposición objetivo.")
    p_val.add_argument("--bank-dir", type=Path, default=DEFAULT_BANK_DIR, help="Directorio del banco existente.")
    p_val.add_argument("--json", action="store_true", help="Salida en JSON.")

    return parser


def main(argv: list[str] | None = None) -> int:
    _configure_stdio_utf8()
    parser = build_parser()
    args = parser.parse_args(argv)
    db_path = Path(args.db)

    if args.action == "stats":
        data = collect_stats(db_path)
        if args.json:
            print(json.dumps(data, ensure_ascii=False, indent=2))
        else:
            print(format_stats(data))
        return 1 if (data.get("exists") and not data.get("available")) else 0

    if args.action == "context":
        if not args.topic.strip() and not args.query.strip():
            parser.error("Indica al menos --topic o --query en `context`.")
        if not (1 <= args.limit <= 50):
            parser.error("--limit debe estar entre 1 y 50.")
        if not (1 <= args.telegram_limit <= 50):
            parser.error("--telegram-limit debe estar entre 1 y 50.")
        data = retrieve_context(
            db_path,
            exam=args.exam,
            topic=args.topic,
            query=args.query,
            limit=args.limit,
            include_telegram=args.con_telegram,
            telegram_db=args.telegram_db,
            telegram_limit=args.telegram_limit,
            rerank=args.rerank,
        )
        tg = data.get("telegram")
        if tg and not tg.get("available"):
            for note in tg.get("notes") or []:
                print(note, file=sys.stderr)
        if args.json:
            print(json.dumps(data, ensure_ascii=False, indent=2))
        else:
            print(format_context(data))
        return 0 if data.get("available") else 1

    if args.action == "perfil":
        out_path = args.out if args.out is not None else (DEFAULT_RAG_DIR / f"perfil-estilo-{args.exam.lower()}.json")
        try:
            profile = build_style_profile(args.exam, args.bank_dir)
            _write_output(out_path, json.dumps(profile, ensure_ascii=False, indent=2))
        except (OSError, ValueError) as exc:
            print(f"Error al generar el perfil: {exc}", file=sys.stderr)
            return 1
        if args.json:
            print(json.dumps(profile, ensure_ascii=False, indent=2))
        else:
            print(format_profile_summary(profile, out_path=out_path))
        return 0

    if args.action == "prompt":
        if not args.topic.strip():
            parser.error("--topic no puede estar vacío en `prompt`.")
        if not (1 <= args.limit <= 50):
            parser.error("--limit debe estar entre 1 y 50.")
        if not (1 <= args.telegram_limit <= 50):
            parser.error("--telegram-limit debe estar entre 1 y 50.")
        try:
            pkg = build_prompt_package(
                db_path=db_path,
                exam=args.exam,
                topic=args.topic,
                query=args.query,
                limit=args.limit,
                mode=args.mode,
                profile_path=args.profile,
                include_telegram=args.con_telegram,
                telegram_db=args.telegram_db,
                telegram_limit=args.telegram_limit,
            )
        except (OSError, ValueError) as exc:
            print(f"Error al construir el paquete de prompt: {exc}", file=sys.stderr)
            return 1
        tg = pkg["context"].get("telegram")
        if tg and not tg.get("available"):
            for note in tg.get("notes") or []:
                print(note, file=sys.stderr)
        if not pkg["context"].get("available"):
            if args.fmt == "json" and args.out is None:
                print(json.dumps(pkg, ensure_ascii=False, indent=2))
            else:
                print(f"Error: {pkg['context'].get('error') or 'Base RAG no disponible.'}", file=sys.stderr)
            return 1
        fmt = args.fmt
        if fmt is None:
            fmt = "json" if (args.out and args.out.suffix.casefold() == ".json") else "md"
        rendered = json.dumps(pkg, ensure_ascii=False, indent=2) if fmt == "json" else render_prompt_markdown(pkg)
        if args.out is not None:
            try:
                _write_output(args.out, rendered)
            except OSError as exc:
                print(f"Error al escribir el paquete de prompt: {exc}", file=sys.stderr)
                return 1
            tg_suffix = f", {tg['total']} citas Telegram" if (tg and tg.get("available")) else ""
            print(f"Paquete de prompt guardado en: {args.out} ({fmt}, {pkg['context']['total']} citas{tg_suffix})")
        else:
            print(rendered)
        return 0

    if args.action == "cobertura":
        report = compute_coverage(db_path=db_path, telegram_db=args.telegram_db, exam=args.exam)
        for warn in report.get("warnings") or []:
            print(f"Aviso: {warn}", file=sys.stderr)
        if not report.get("doc_available"):
            print(f"Error: {report.get('error') or 'Base RAG documental no disponible.'}", file=sys.stderr)
            return 1
        fmt = args.fmt
        if fmt is None:
            fmt = "md" if (args.out and args.out.suffix.casefold() == ".md") else "json"
        rendered = json.dumps(report, ensure_ascii=False, indent=2) if fmt == "json" else render_coverage_markdown(report)
        try:
            if args.out is not None:
                _write_output(args.out, rendered)
            if args.md_out is not None:
                _write_output(args.md_out, render_coverage_markdown(report))
        except OSError as exc:
            print(f"Error al escribir informe de cobertura: {exc}", file=sys.stderr)
            return 1
        if args.out is not None:
            print(
                f"Cobertura guardada en: {args.out} ({fmt}, "
                f"{report['summary']['topics_total']} temas, {report['summary']['gaps_total']} huecos)"
            )
            if args.md_out is not None:
                print(f"Resumen Markdown guardado en: {args.md_out}")
        else:
            print(rendered)
        return 0

    if args.action == "validate":
        report = validate_drafts(args.file, exam=args.exam, db_path=db_path, bank_dir=args.bank_dir)
        if args.json:
            print(json.dumps(report, ensure_ascii=False, indent=2))
        else:
            print(format_validation_report(report))
        return 0 if report["error_count"] == 0 else 1

    return 1


if __name__ == "__main__":
    raise SystemExit(main())
