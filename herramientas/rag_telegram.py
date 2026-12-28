#!/usr/bin/env python3
"""CLI de RAG local para mensajes de Telegram (TAI/GSI).

Solo biblioteca estándar de Python 3.12.
Subcomandos: index, search, stats.
"""

from __future__ import annotations

import argparse
from contextlib import closing
import glob
import hashlib
import html as html_lib
import json
import re
import sqlite3
import sys
import unicodedata
from datetime import datetime
from pathlib import Path
from typing import Any

DEFAULT_DB_PATH = Path(r"E:\OpoFuente-datos\rag\telegram-rag.sqlite3")
DEFAULT_INPUT_GLOB = "datos/fondo/telegram/*.jsonl"
MAX_TEXT_LEN = 16_000
MIN_ALNUM_CHARS = 25

_SCRIPT_STYLE_RE = re.compile(r"<(script|style)\b[^>]*>.*?</\1>", re.IGNORECASE | re.DOTALL)
_BR_BLOCK_RE = re.compile(r"<(?:br|/p|/div|/li|/tr)\b[^>]*>", re.IGNORECASE)
_TAG_RE = re.compile(r"<[^>]+>")
_WS_RE = re.compile(r"\s+")
_ALNUM_RE = re.compile(r"[0-9A-Za-zÁÉÍÓÚÜÑáéíóúüñ]")
_TG_DATE_RE = re.compile(
    r"^(\d{2})\.(\d{2})\.(\d{4})\s+(\d{2}:\d{2}:\d{2})(?:\s+UTC([+-]\d{2}:\d{2}))?$"
)

_TAI_RE = re.compile(
    r"\btai\b|tecnic[oa]s?\s+auxiliar(?:es)?\s+de\s+informatica",
    re.IGNORECASE,
)
_GSI_RE = re.compile(
    r"\bgsi\b|gestion\s+de\s+sistemas\s+e\s+informatica|gestion\s+de\s+sistemas",
    re.IGNORECASE,
)
_OTRO_RE = re.compile(
    r"\b(?:age|c1|c2|a1|a2|boe|oposicion|oposiciones|temario|convocatoria|supuesto|auxiliar\s+administrativo)\b",
    re.IGNORECASE,
)


def _strip_accents(text: str) -> str:
    """Elimina diacríticos manteniendo ñ/Ñ para clasificación robusta."""
    out: list[str] = []
    for ch in text:
        if ch in ("ñ", "Ñ"):
            out.append(ch)
            continue
        decomposed = unicodedata.normalize("NFKD", ch)
        out.append("".join(c for c in decomposed if not unicodedata.combining(c)))
    return "".join(out)


def _safe_truncate(text: str, max_len: int = MAX_TEXT_LEN) -> str:
    """Trunca texto sin partir palabras si hay un espacio cercano."""
    if len(text) <= max_len:
        return text
    cut = text.rfind(" ", max(0, max_len - 200), max_len)
    if cut <= 0:
        cut = max_len
    return text[:cut].rstrip()


def strip_html(raw_html: str) -> str:
    """Extrae texto plano seguro de HTML eliminando script/style y etiquetas."""
    if not raw_html:
        return ""
    cleaned = _SCRIPT_STYLE_RE.sub(" ", raw_html)
    cleaned = _BR_BLOCK_RE.sub("\n", cleaned)
    cleaned = _TAG_RE.sub(" ", cleaned)
    cleaned = html_lib.unescape(cleaned)
    return _WS_RE.sub(" ", cleaned).strip()


def extract_text(record: dict[str, Any]) -> str:
    """Obtiene texto desde `text` o, en su defecto, desde `html`."""
    raw_text = record.get("text")
    if isinstance(raw_text, str) and raw_text.strip():
        text = _WS_RE.sub(" ", html_lib.unescape(raw_text)).strip()
    else:
        raw_html = record.get("html")
        text = strip_html(raw_html) if isinstance(raw_html, str) else ""
    return _safe_truncate(text, MAX_TEXT_LEN)


def normalize_date(raw_date: str) -> str:
    """Normaliza fechas DD.MM.YYYY HH:MM:SS UTC+HH:MM a formato ISO ordenable."""
    val = raw_date.strip()
    if not val:
        return ""
    m = _TG_DATE_RE.match(val)
    if m:
        day, month, year, hms, tz = m.groups()
        iso_base = f"{year}-{month}-{day} {hms}"
        return f"{iso_base}{tz}" if tz else iso_base
    # Si ya viene en ISO o similar, validar/normalizar espacio
    for fmt in ("%Y-%m-%d %H:%M:%S", "%Y-%m-%dT%H:%M:%S"):
        try:
            dt = datetime.strptime(val[:19], fmt)
            suffix = val[19:].strip()
            return f"{dt.strftime('%Y-%m-%d %H:%M:%S')}{suffix}"
        except ValueError:
            continue
    return val


def alnum_count(text: str) -> int:
    """Cuenta caracteres alfanuméricos en el texto."""
    return len(_ALNUM_RE.findall(text))


def classify_exam(text: str, html_val: str, links: list[Any], academic_hint: bool) -> str:
    """Clasifica el mensaje en TAI, GSI, TAI/GSI, OTRO o SIN_CLASIFICAR."""
    links_str = " ".join(str(x) for x in links) if links else ""
    html_plain = strip_html(html_val) if html_val else ""
    haystack = _strip_accents(f"{text}\n{html_plain}\n{links_str}")
    is_tai = bool(_TAI_RE.search(haystack))
    is_gsi = bool(_GSI_RE.search(haystack))
    if is_tai and is_gsi:
        return "TAI/GSI"
    if is_tai:
        return "TAI"
    if is_gsi:
        return "GSI"
    if academic_hint or _OTRO_RE.search(haystack):
        return "OTRO"
    return "SIN_CLASIFICAR"


def init_db(conn: sqlite3.Connection) -> None:
    """Crea tablas e índices si no existen."""
    conn.execute(
        """
        CREATE TABLE IF NOT EXISTS messages (
            id TEXT NOT NULL,
            source_file TEXT NOT NULL,
            html TEXT,
            date TEXT,
            date_raw TEXT,
            academic_hint INTEGER NOT NULL DEFAULT 0,
            exam TEXT NOT NULL,
            text TEXT NOT NULL,
            links TEXT NOT NULL,
            attachments TEXT NOT NULL,
            char_count INTEGER NOT NULL,
            PRIMARY KEY (source_file, id)
        )
        """
    )
    conn.execute("CREATE INDEX IF NOT EXISTS idx_messages_exam ON messages(exam)")
    conn.execute("CREATE INDEX IF NOT EXISTS idx_messages_date ON messages(date)")
    cols = {row[1] for row in conn.execute("PRAGMA table_info(messages)").fetchall()}
    if "date_raw" not in cols:
        conn.execute("ALTER TABLE messages ADD COLUMN date_raw TEXT")
    conn.execute(
        """
        CREATE VIRTUAL TABLE IF NOT EXISTS telegram_fts USING fts5(
            id UNINDEXED,
            source_file UNINDEXED,
            date UNINDEXED,
            exam UNINDEXED,
            text,
            tokenize='unicode61 remove_diacritics 2'
        )
        """
    )


def resolve_inputs(inputs: list[str]) -> list[Path]:
    """Resuelve rutas o patrones glob de entrada."""
    if not inputs:
        paths = sorted(Path(p) for p in glob.glob(DEFAULT_INPUT_GLOB))
        return paths
    resolved: list[Path] = []
    for item in inputs:
        matched = sorted(Path(p) for p in glob.glob(item))
        if matched:
            resolved.extend(matched)
        else:
            resolved.append(Path(item))
    return resolved


def cmd_index(args: argparse.Namespace) -> int:
    """Indexa archivos JSONL de Telegram en SQLite + FTS5."""
    files = resolve_inputs(args.inputs)
    if not files:
        print("No se encontraron archivos JSONL de entrada.", file=sys.stderr)
        return 1

    db_path = Path(args.db)
    db_path.parent.mkdir(parents=True, exist_ok=True)

    conn = sqlite3.connect(db_path)
    try:
        init_db(conn)
        seen_keys: set[tuple[str, str]] = set()
        seen_text_hashes: set[str] = set()

        total_read = 0
        indexed = 0
        skipped_noise = 0
        skipped_dup_key = 0
        skipped_dup_text = 0

        rows: list[tuple[Any, ...]] = []

        for file_path in files:
            if not file_path.is_file():
                print(f"Aviso: archivo no encontrado: {file_path}", file=sys.stderr)
                continue
            source_name = file_path.name
            with file_path.open("r", encoding="utf-8") as fh:
                for line in fh:
                    line = line.strip()
                    if not line:
                        continue
                    total_read += 1
                    try:
                        rec = json.loads(line)
                    except json.JSONDecodeError:
                        continue

                    msg_id = str(rec.get("id", "")).strip()
                    if not msg_id:
                        continue

                    key = (source_name, msg_id)
                    if key in seen_keys:
                        skipped_dup_key += 1
                        continue
                    seen_keys.add(key)

                    text = extract_text(rec)
                    academic_hint = bool(rec.get("academic_hint", False))
                    if not args.all:
                        substantial = alnum_count(text) >= MIN_ALNUM_CHARS
                        if not (substantial or (academic_hint and bool(text))):
                            skipped_noise += 1
                            continue

                    if text:
                        t_hash = hashlib.sha256(text.encode("utf-8")).hexdigest()
                        if t_hash in seen_text_hashes:
                            skipped_dup_text += 1
                            continue
                        seen_text_hashes.add(t_hash)

                    raw_html = rec.get("html")
                    html_val = raw_html if isinstance(raw_html, str) else ""
                    date_raw = str(rec.get("date") or "")
                    date_val = normalize_date(date_raw)
                    links = rec.get("links") if isinstance(rec.get("links"), list) else []
                    attachments = (
                        rec.get("attachments")
                        if isinstance(rec.get("attachments"), list)
                        else []
                    )
                    exam = classify_exam(text, html_val, links, academic_hint)

                    rows.append(
                        (
                            msg_id,
                            source_name,
                            html_val,
                            date_val,
                            date_raw,
                            1 if academic_hint else 0,
                            exam,
                            text,
                            json.dumps(links, ensure_ascii=False),
                            json.dumps(attachments, ensure_ascii=False),
                            len(text),
                        )
                    )
                    indexed += 1

        with conn:
            conn.executemany(
                """
                INSERT OR REPLACE INTO messages (
                    id, source_file, html, date, date_raw, academic_hint, exam,
                    text, links, attachments, char_count
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                rows,
            )
            conn.execute("DELETE FROM telegram_fts")
            conn.execute(
                """
                INSERT INTO telegram_fts (id, source_file, date, exam, text)
                SELECT id, source_file, date, exam, text FROM messages
                """
            )

        print(
            json.dumps(
                {
                    "db": str(db_path),
                    "files": len(files),
                    "total_read": total_read,
                    "indexed": indexed,
                    "skipped_noise": skipped_noise,
                    "skipped_dup_key": skipped_dup_key,
                    "skipped_dup_text": skipped_dup_text,
                },
                ensure_ascii=False,
            )
        )
        return 0
    finally:
        conn.close()


def escape_fts_query(query: str, operator: str = "AND") -> str:
    """Escapa términos de búsqueda para FTS5 evitando errores de sintaxis."""
    tokens = [tok for tok in query.strip().split() if tok]
    escaped = ['"' + tok.replace('"', '""') + '"' for tok in tokens]
    if operator == "OR" and len(escaped) > 1:
        return " OR ".join(escaped)
    return " ".join(escaped)


def read_only(db_path: str | Path, timeout: float = 10.0) -> sqlite3.Connection:
    """Abre la base SQLite de Telegram en modo solo lectura."""
    resolved = Path(db_path).resolve()
    conn = sqlite3.connect(f"{resolved.as_uri()}?mode=ro", uri=True, timeout=timeout)
    conn.execute("PRAGMA query_only = ON")
    return conn


def _safe_json_list(raw: Any) -> list[str]:
    if not raw:
        return []
    try:
        data = json.loads(raw)
    except (TypeError, ValueError):
        return []
    if not isinstance(data, list):
        return []
    return [str(item).strip() for item in data if item is not None and str(item).strip()]


def _run_fts_search(
    conn: sqlite3.Connection, fts_query: str, exam: str | None, limit: int
) -> list[dict[str, Any]]:
    where_exam = ""
    params: list[Any] = [fts_query]
    exam_val = (exam or "").strip()
    if exam_val in ("TAI", "GSI"):
        where_exam = "AND f.exam IN (?, 'TAI/GSI')"
        params.append(exam_val)
    elif exam_val:
        where_exam = "AND f.exam = ?"
        params.append(exam_val)
    params.append(limit)

    sql = f"""
        SELECT
            f.id,
            f.date,
            f.source_file,
            f.exam,
            snippet(telegram_fts, 4, '[', ']', '...', 24) AS extract,
            m.links,
            m.attachments,
            bm25(telegram_fts) AS score
        FROM telegram_fts f
        JOIN messages m
          ON m.source_file = f.source_file AND m.id = f.id
        WHERE telegram_fts MATCH ?
        {where_exam}
        ORDER BY score ASC, f.date DESC
        LIMIT ?
    """
    cur = conn.execute(sql, params)
    results = []
    for row in cur.fetchall():
        results.append(
            {
                "id": str(row[0] or ""),
                "date": str(row[1] or ""),
                "source_file": str(row[2] or ""),
                "exam": str(row[3] or ""),
                "extract": str(row[4] or ""),
                "links": _safe_json_list(row[5]),
                "attachments": _safe_json_list(row[6]),
                "score": round(float(row[7] or 0.0), 4),
            }
        )
    return results


def search_with_fallback(
    db_path: str | Path,
    query: str,
    exam: str | None = "",
    limit: int = 12,
) -> tuple[list[dict[str, Any]], bool]:
    """Busca en telegram_fts en solo lectura con fallback AND->OR y filtro TAI/GSI."""
    if isinstance(limit, bool):
        raise ValueError("limit debe ser un entero entre 1 y 50.")
    tokens = (query or "")[:400].strip().split()[:24]
    if not tokens:
        return [], False
    capped = " ".join(tokens)
    limit = min(50, max(1, int(limit)))
    exam_val = (exam or "").strip()
    with closing(read_only(db_path)) as conn:
        fts_and = escape_fts_query(capped, operator="AND")
        results = _run_fts_search(conn, fts_and, exam_val, limit)
        used_or = False
        if not results and len(tokens) > 1:
            fts_or = escape_fts_query(capped, operator="OR")
            results = _run_fts_search(conn, fts_or, exam_val, limit)
            used_or = bool(results)
    return results, used_or


def search(
    db_path: str | Path,
    query: str,
    exam: str | None = "",
    limit: int = 12,
) -> list[dict[str, Any]]:
    """Busca mensajes de Telegram en solo lectura devolviendo una lista homogénea."""
    results, _ = search_with_fallback(db_path, query, exam=exam, limit=limit)
    return results


def cmd_search(args: argparse.Namespace) -> int:
    """Busca en telegram_fts con ranking BM25 y fallback OR si AND no da resultados."""
    query_raw = args.query.strip()
    if not query_raw:
        print("Error: la consulta no puede estar vacía.", file=sys.stderr)
        return 2

    db_path = Path(args.db)
    if not db_path.is_file():
        print(f"Error: no existe la base de datos {db_path}", file=sys.stderr)
        return 1

    results, used_or_fallback = search_with_fallback(
        db_path, query_raw, exam=args.exam or "", limit=args.limit
    )

    if args.json:
        print(json.dumps(results, ensure_ascii=False, indent=2))
    else:
        if used_or_fallback:
            print("[aviso: sin coincidencias exactas AND; mostrando resultados con OR]")
        if not results:
            print("Sin resultados.")
        for idx, item in enumerate(results, 1):
            print(
                f"[{idx}] ({item['exam']}) {item['source_file']}#{item['id']} "
                f"| {item['date']} | score={item['score']}"
            )
            print(f"    {item['extract']}")
            if item["links"]:
                print(f"    links: {item['links']}")
            if item["attachments"]:
                print(f"    attachments: {item['attachments']}")
    return 0


def cmd_stats(args: argparse.Namespace) -> int:
    """Muestra estadísticas de la base de datos."""
    db_path = Path(args.db)
    if not db_path.is_file():
        print(f"Error: no existe la base de datos {db_path}", file=sys.stderr)
        return 1

    with closing(read_only(db_path)) as conn:
        total = conn.execute("SELECT COUNT(*) FROM messages").fetchone()[0]
        by_exam = dict(
            conn.execute(
                "SELECT exam, COUNT(*) FROM messages GROUP BY exam ORDER BY COUNT(*) DESC"
            ).fetchall()
        )
        with_hint = conn.execute(
            "SELECT COUNT(*) FROM messages WHERE academic_hint = 1"
        ).fetchone()[0]
        without_hint = total - with_hint
        date_min, date_max = conn.execute(
            "SELECT MIN(NULLIF(date, '')), MAX(NULLIF(date, '')) FROM messages"
        ).fetchone()
        with_links = conn.execute(
            "SELECT COUNT(*) FROM messages WHERE links != '[]'"
        ).fetchone()[0]
        with_attachments = conn.execute(
            "SELECT COUNT(*) FROM messages WHERE attachments != '[]'"
        ).fetchone()[0]

        stats = {
            "db": str(db_path),
            "total": total,
            "by_exam": by_exam,
            "academic_hint": {"with": with_hint, "without": without_hint},
            "date_range": {"min": date_min, "max": date_max},
            "with_links": with_links,
            "with_attachments": with_attachments,
        }
        print(json.dumps(stats, ensure_ascii=False, indent=2))
        return 0


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        description="RAG local para mensajes de Telegram (TAI/GSI)."
    )
    parser.add_argument(
        "--db",
        default=str(DEFAULT_DB_PATH),
        help=f"Ruta de la base SQLite (por defecto: {DEFAULT_DB_PATH})",
    )
    sub = parser.add_subparsers(dest="command", required=True)

    p_idx = sub.add_parser("index", help="Indexar archivos JSONL de Telegram")
    p_idx.add_argument(
        "inputs",
        nargs="*",
        help=f"Archivos o globs JSONL (por defecto: {DEFAULT_INPUT_GLOB})",
    )
    p_idx.add_argument(
        "--all",
        action="store_true",
        help="Incluir todos los mensajes sin filtrar ruido",
    )
    p_idx.set_defaults(func=cmd_index)

    p_search = sub.add_parser("search", help="Buscar mensajes indexados")
    p_search.add_argument("query", help="Texto a buscar")
    p_search.add_argument(
        "--exam",
        choices=["TAI", "GSI", "TAI/GSI", "OTRO", "SIN_CLASIFICAR"],
        help="Filtrar por clasificación de examen",
    )
    p_search.add_argument("--limit", type=int, default=12, help="Límite de resultados")
    p_search.add_argument("--json", action="store_true", help="Salida en JSON")
    p_search.set_defaults(func=cmd_search)

    p_stats = sub.add_parser("stats", help="Estadísticas de la base")
    p_stats.set_defaults(func=cmd_stats)

    return parser


def main(argv: list[str] | None = None) -> int:
    parser = build_parser()
    args = parser.parse_args(argv)
    return args.func(args)


if __name__ == "__main__":
    raise SystemExit(main())
