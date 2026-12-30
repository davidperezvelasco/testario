#!/usr/bin/env python3
"""Etiquetado temático léxico (solo lectura) para pasajes sin ``topic``.

No modifica nunca la base principal ``opofuente-rag.sqlite3``: la abre en modo
``?mode=ro`` y genera un fichero JSON sidecar (``rowid -> tema/puntuación``) que
un futuro reranker o filtro puede consultar en tiempo de búsqueda.

Usa los epígrafes oficiales de ``biblioteca/programas/tai-2026.json`` y
``biblioteca/programas/gsi-2026.json``, con pesos IDF por programa y un
conjunto reducido de alias normativos/técnicos (p. ej. TREBEP, LPAC, LRJSP,
ENS, ENI, LOPDGDD, Reglamento IA). Solo asigna etiquetas cuando se supera un
umbral conservador de puntuación y margen frente al segundo tema; el resto
permanece sin etiquetar.

Uso::

    python -B -X utf8 herramientas/rag_topicos.py stats
    python -B -X utf8 herramientas/rag_topicos.py asignar --out E:\\OpoFuente-datos\\rag\\topic-map-2026-12-29.json
    python -B -X utf8 herramientas/rag_topicos.py stats --map E:\\OpoFuente-datos\\rag\\topic-map-2026-12-29.json
"""

from __future__ import annotations

import argparse
import json
import math
import re
import sqlite3
import sys
import unicodedata
from collections import Counter, defaultdict
from contextlib import closing
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

ROOT = Path(__file__).resolve().parent.parent
DEFAULT_DB = Path("E:/OpoFuente-datos/rag/opofuente-rag.sqlite3")
DEFAULT_PROGRAMAS_DIR = ROOT / "biblioteca" / "programas"
PROGRAMA_IDS = ("tai-2026", "gsi-2026", "cyl-soporte-2026")

# Umbrales conservadores por defecto.
DEFAULT_MIN_SCORE = 3.2
DEFAULT_MIN_SCORE_ALTA = 5.5
DEFAULT_MIN_MARGIN = 0.15
DEFAULT_MIN_MARGIN_ALTA = 0.25
DEFAULT_MIN_TERMS = 2
DEFAULT_MIN_TERMS_ALTA = 3

# Palabras vacías en español y términos excesivamente genéricos de temario.
STOPWORDS = frozenset(
    {
        "a", "al", "algo", "algunas", "algunos", "ante", "antes", "asi", "aun",
        "bajo", "bien", "cabe", "cada", "como", "con", "contra", "cual", "cuales",
        "cuando", "de", "del", "demas", "desde", "donde", "dos", "durante", "e",
        "el", "ella", "ellas", "ellos", "en", "entre", "era", "es", "esa", "esas",
        "ese", "eso", "esos", "esta", "establece", "estan", "estas", "este",
        "esto", "estos", "estoy", "etc", "fin", "fue", "general", "generales",
        "ha", "hacia", "han", "hasta", "hay", "la", "las", "le", "les", "lo",
        "los", "mas", "me", "media", "medio", "mi", "mismo", "modo", "muy", "ni",
        "no", "nos", "nuestro", "o", "otra", "otras", "otro", "otros", "para",
        "parte", "pero", "por", "porque", "puede", "pueden", "que", "quien",
        "se", "sea", "segun", "ser", "si", "sin", "sobre", "solo", "son", "su",
        "sus", "tal", "tambien", "tan", "tanto", "te", "tendran", "tener",
        "tiene", "tienen", "tipo", "tipos", "toda", "todas", "todo", "todos",
        "tras", "tu", "un", "una", "unas", "uno", "unos", "uso", "y", "ya",
        # Genéricos de epígrafes/ficheros que inducen ruido si van solos.
        "administracion", "administraciones", "aplicacion", "aplicaciones",
        "caracteristicas", "componentes", "conceptos", "definicion", "diseno",
        "elementos", "enfoques", "estado", "estructura", "funciones",
        "fundamentos", "gestion", "informacion", "introduccion", "ley",
        "leyes", "mecanismos", "metodologias", "modelo", "modelos", "nivel",
        "normativa", "normativas", "objetivos", "operacion", "otros",
        "principales", "principios", "procedimientos", "programas",
        "regimen", "reglas", "servicios", "sistema", "sistemas", "tecnicas",
        "tecnologia", "tecnologias", "tema", "temas", "teoria", "texto",
        "titulo", "vigente", "ambito",
        # Genéricos de rutas/extensiones de fichero.
        "apuntes", "bloque", "docx", "epub", "html", "libro", "md", "opep",
        "oep", "pdf", "pptx", "preguntas", "recursos", "resumen", "simulacro",
        "simulacros", "supuesto", "supuestos", "test", "txt", "xlsx", "xml",
        "zip",
        # Meses (aparecen en fechas de normas: "9 de diciembre", etc.)
        "enero", "febrero", "marzo", "abril", "mayo", "junio", "julio",
        "agosto", "septiembre", "setiembre", "octubre", "noviembre", "diciembre",
    }
)

# Alias normativos y técnicos estables (claves normalizadas → frases/términos extra)
# que aparecen en BOE/RFC/W3C/apuntes cuando el título del epígrafe no usa la sigla.
ALIAS_POR_EPIGRAFE: tuple[tuple[str, tuple[str, ...]], ...] = (
    ("estatuto basico del empleado publico", ("trebep", "rdl 5/2015", "5/2015", "regimen disciplinario", "faltas muy graves")),
    ("transparencia, acceso a la informacion publica", ("19/2013", "buen gobierno", "portal de transparencia")),
    ("procedimiento administrativo comun", ("lpac", "39/2015", "recurso de alzada", "silencio administrativo")),
    ("regimen juridico del sector publico", ("lrjsp", "40/2015", "organos colegiados", "competencia")),
    ("constitucion espanola", ("constitucion", "ce 1978", "derechos fundamentales", "recurso de amparo")),
    ("cortes generales", ("congreso", "senado", "tribunal constitucional", "defensor del pueblo")),
    ("el gobierno: composicion", ("consejo de ministros", "presidente del gobierno", "mocion de censura")),
    ("igualdad y contra la violencia de genero", ("lo 3/2007", "3/2007", "lo 1/2004", "1/2004", "lgtbi", "4/2023")),
    ("firma electronica", ("eidas", "910/2014", "dnie", "certificado cualificado", "prestador de servicios de confianza")),
    ("proteccion de datos personales", ("rgpd", "gdpr", "lopdgdd", "lo 3/2018", "3/2018", "delegado de proteccion de datos", "aepd")),
    ("reglamento europeo de inteligencia artificial", ("ai act", "2024/1689", "sistemas de alto riesgo", "ia generativa")),
    ("esquema nacional de seguridad", ("ens", "rd 311/2022", "311/2022", "rd 3/2010", "ccn-stic", "ccn-cert")),
    ("esquema nacional de interoperabilidad", ("eni", "rd 4/2010", "4/2010", "nti", "normas tecnicas de interoperabilidad")),
    ("contratos del sector publico", ("lcsp", "9/2017", "licitacion", "pliego", "adjudicacion")),
    ("accesibilidad", ("wcag", "wai-aria", "usabilidad", "en 301 549", "aa", "aaa")),
    ("tcp/ip", ("rfc 9293", "rfc 791", "rfc 793", "ipv4", "ipv6", "udp", "icmp", "arp", "bgp", "ospf")),
    ("http", ("rfc 9110", "rfc 9111", "rfc 9112", "rfc 8446", "tls 1.3", "https", "ssl")),
    ("correo electronico", ("smtp", "imap", "pop3", "spf", "dkim", "dmarc", "mime")),
    ("magerit", ("analisis de riesgos", "gestion de riesgos", "pilar", "salvaguardas", "amenazas")),
    ("metrica", ("metrica v3", "evs", "asi", "dsi", "csi", "ias")),
    ("servicios web", ("rest", "soap", "wsdl", "openapi", "json", "graphql", "microservicios")),
    ("cloud computing", ("iaas", "paas", "saas", "kubernetes", "docker", "contenedores")),
    ("inteligencia de negocio", ("oltp", "olap", "etl", "data warehouse", "cuadro de mando")),
    ("sql", ("ansi sql", "select", "join", "trigger", "procedimiento almacenado", "ddl", "dml")),
    ("orientada a objetos", ("uml", "polimorfismo", "encapsulamiento", "herencia", "patrones de diseno", "gof")),
    ("java ee", ("jakarta ee", "spring", "ejb", "jpa", "servlet", "dotnet", "aspnet")),
    ("accesibilidad", ("w3c", "w3c/wcag", "diseno universal")),
    ("auditoria", ("cobit", "isaca", "itil", "iso 27001", "iso 20000")),
    ("estatuto de autonomia de castilla y leon", ("lo 14/2007", "14/2007", "cortes de castilla y leon", "jcyl")),
    ("administracion de la comunidad de castilla y leon", ("ley 3/2001", "3/2001", "administracion institucional", "organos perifericos")),
    ("convenio colectivo para el personal laboral", ("convenio colectivo", "personal laboral", "castilla y leon")),
    ("seguridad y salud en el puesto de trabajo", ("prevencion de riesgos laborales", "31/1995", "prl")),
    ("politica de seguridad de la informacion y proteccion de datos", ("decreto 22/2021", "22/2021", "rd 311/2022", "ens")),
    ("cableado estructurado", ("en 50173", "cenelec", "tia/eia", "cat 6")),
    ("servidores windows", ("active directory", "directorio activo", "visor de eventos", "microsoft 365")),
)

# Compatibilidad aproximada entre `matter` existente en la BD y bloques del temario.
# Solo se aplica como pequeño refuerzo (+0.35), nunca como criterio único.
MATTER_BLOQUES: dict[str, frozenset[int]] = {
    "legislacion": frozenset({1}),
    "gestion y servicios": frozenset({1, 2, 3}),
    "arquitectura y datos": frozenset({2, 3}),
    "bases de datos": frozenset({2, 3, 4}),
    "desarrollo": frozenset({2, 3}),
    "sistemas": frozenset({2, 4}),
    "redes": frozenset({4}),
    "seguridad": frozenset({1, 4}),
}

_TOKEN_RE = re.compile(r"[a-z0-9]+(?:[./_-][a-z0-9]+)?")
_SPLIT_SIMPLE_RE = re.compile(r"[a-z0-9]+")
_GSI_FILE_HINT_RE = re.compile(r"(?<![a-z0-9])(g[1-4]-t\d{2})(?![a-z0-9])")
_CYL_FILE_HINT_RE = re.compile(r"(?<![a-z0-9])(cyl-[ce]\d{2})(?![a-z0-9])")
_ROMAN_BLOQUE_RE = re.compile(r"\bbloque\s+(iv|iii|ii|i)\b", re.IGNORECASE)
_ROMAN_MAP = {"i": 1, "ii": 2, "iii": 3, "iv": 4}


def _parse_bloque(value: Any) -> int:
    if isinstance(value, int):
        return value
    raw = str(value or "").strip()
    if not raw:
        return 0
    if raw.isdigit():
        return int(raw)
    m = _ROMAN_BLOQUE_RE.search(raw)
    if m:
        return _ROMAN_MAP.get(m.group(1).lower(), 0)
    return 0


def normalize_text(text: str) -> str:
    """Minúsculas, sin tildes/diacríticos y espacios colapsados."""
    if not text:
        return ""
    decomposed = unicodedata.normalize("NFKD", text)
    stripped = "".join(ch for ch in decomposed if not unicodedata.combining(ch))
    return " ".join(stripped.lower().split())


def tokenize(text: str, *, keep_short_nums: bool = False) -> list[str]:
    """Tokeniza texto normalizado filtrando palabras vacías."""
    norm = normalize_text(text)
    if not norm:
        return []
    out: list[str] = []
    # Primero capturamos referencias normativas tipo "39/2015", "9/2017", "19/2013".
    for m in re.finditer(r"\b\d{1,4}/\d{4}\b", norm):
        out.append(m.group(0))
    for tok in _SPLIT_SIMPLE_RE.findall(norm):
        if tok in STOPWORDS:
            continue
        if len(tok) < 3:
            if keep_short_nums and tok.isdigit():
                out.append(tok)
            continue
        if tok.isdigit():
            # Evita que años sueltos (p. ej. "2007" en "Exámenes TAI 2007-2017")
            # colisionen con referencias normativas tipo "3/2007".
            if keep_short_nums and len(tok) < 4:
                out.append(tok)
            continue
        out.append(tok)
    return out


def extract_bigrams(tokens: list[str]) -> list[str]:
    """Bigramas consecutivos sobre tokens ya filtrados."""
    if len(tokens) < 2:
        return []
    return [f"{tokens[i]} {tokens[i + 1]}" for i in range(len(tokens) - 1)]


def _alias_terms_for_epigrafe(epigrafe_norm: str) -> list[str]:
    extras: list[str] = []
    for needle, terms in ALIAS_POR_EPIGRAFE:
        if needle in epigrafe_norm:
            extras.extend(terms)
    return extras


def load_programa_index(programas_dir: Path, pid: str) -> dict[str, Any]:
    """Construye el índice léxico IDF para un programa (``tai-2026`` o ``gsi-2026``)."""
    path = programas_dir / f"{pid}.json"
    with path.open(encoding="utf-8") as f:
        data = json.load(f)

    temas_raw = data.get("temas", [])
    n_docs = max(len(temas_raw), 1)
    df: Counter[str] = Counter()
    temas: list[dict[str, Any]] = []

    for item in temas_raw:
        tid = str(item["id"])
        bloque = _parse_bloque(item.get("bloque"))
        epigrafe = str(item.get("epigrafe") or "")
        epigrafe_norm = normalize_text(epigrafe)
        alias_list = _alias_terms_for_epigrafe(epigrafe_norm)

        unigrams = tokenize(epigrafe_norm)
        bigrams = extract_bigrams(unigrams)

        term_set: set[str] = set(unigrams)
        term_set.update(bigrams)
        for alias in alias_list:
            an = normalize_text(alias)
            if not an:
                continue
            if " " in an or "/" in an:
                term_set.add(an)
            elif len(an) >= 2 and not an.isdigit():
                term_set.add(an)

        for t in term_set:
            df[t] += 1

        temas.append(
            {
                "id": tid,
                "bloque": bloque,
                "epigrafe": epigrafe,
                "terms": term_set,
                "unigrams": set(unigrams),
                "bigrams": set(bigrams),
                "aliases": {normalize_text(a) for a in alias_list if normalize_text(a)},
            }
        )

    # IDF suave; bigramas y alias tienen un ligero bonus de especificidad.
    idf: dict[str, float] = {}
    for term, count in df.items():
        base = math.log((n_docs + 1.0) / (count + 0.5)) + 0.35
        if " " in term or "/" in term:
            base *= 1.35
        idf[term] = round(base, 4)

    # Invertimos término -> lista de índices de tema para puntuar rápido.
    inverted: dict[str, list[int]] = defaultdict(list)
    for idx, tema in enumerate(temas):
        for term in tema["terms"]:
            inverted[term].append(idx)

    return {
        "id": pid,
        "temas": temas,
        "idf": idf,
        "inverted": dict(inverted),
    }


def _collect_passage_term_weights(title: str, route_path: str, body: str) -> tuple[dict[str, float], set[str]]:
    """Extrae pesos de término (título/ruta pesan más que cuerpo) y frases normalizadas."""
    weights: dict[str, float] = {}
    # Solo usamos el nombre de fichero y el último segmento de carpeta para no
    # arrastrar rutas genéricas tipo "entrada/rag-internet-2026-12-28".
    route_tail = ""
    if route_path:
        parts = re.split(r"[\\/]+", route_path)
        route_tail = " ".join(parts[-2:])

    meta_norm = normalize_text(f"{title} {route_tail}")
    body_sample = body[:4000] if body else ""
    body_norm = normalize_text(body_sample)

    meta_uni = tokenize(meta_norm)
    meta_bi = extract_bigrams(meta_uni)
    body_uni = tokenize(body_norm)
    body_bi = extract_bigrams(body_uni)

    meta_counts = Counter(meta_uni)
    body_counts = Counter(body_uni)
    meta_bi_counts = Counter(meta_bi)
    body_bi_counts = Counter(body_bi)

    for term, cnt in meta_counts.items():
        weights[term] = weights.get(term, 0.0) + 1.6 * (1.0 + math.log(cnt))
    for term, cnt in body_counts.items():
        weights[term] = weights.get(term, 0.0) + 0.85 * (1.0 + math.log(cnt))
    for term, cnt in meta_bi_counts.items():
        weights[term] = weights.get(term, 0.0) + 1.8 * (1.0 + math.log(min(cnt, 3)))
    for term, cnt in body_bi_counts.items():
        weights[term] = weights.get(term, 0.0) + 0.9 * (1.0 + math.log(min(cnt, 3)))

    phrases = set(meta_bi) | set(body_bi)
    return weights, phrases


def _score_against_programa(
    term_weights: dict[str, float],
    meta_norm: str,
    body_norm: str,
    matter_norm: str,
    prog_index: dict[str, Any],
) -> list[dict[str, Any]]:
    """Devuelve candidatos ordenados por puntuación descendente para un programa."""
    temas = prog_index["temas"]
    idf = prog_index["idf"]
    inverted = prog_index["inverted"]

    scores = [0.0] * len(temas)
    matched_terms: list[list[tuple[float, str]]] = [[] for _ in temas]

    # Coincidencia de unigramas, bigramas y referencias tipo 39/2015.
    for term, tw in term_weights.items():
        postings = inverted.get(term)
        if not postings:
            continue
        term_idf = idf[term]
        contrib = term_idf * min(tw, 3.2)
        for idx in postings:
            scores[idx] += contrib
            matched_terms[idx].append((contrib, term))

    # Alias de frase exacta no tokenizada (ej. "reglamento 2024/1689", "dnie").
    haystack = f"{meta_norm} {body_norm}"
    for idx, tema in enumerate(temas):
        for alias in tema["aliases"]:
            if " " not in alias and "/" not in alias:
                continue
            if alias in meta_norm:
                bonus = 2.6
                scores[idx] += bonus
                matched_terms[idx].append((bonus, alias))
            elif alias in body_norm:
                bonus = 1.6
                scores[idx] += bonus
                matched_terms[idx].append((bonus, alias))

    # Pista explícita de fichero para GSI (ej. g2-t11.pdf) o CyL (ej. cyl-e14.pdf).
    if prog_index["id"] == "gsi-2026" and meta_norm:
        hint = _GSI_FILE_HINT_RE.search(meta_norm)
        if hint:
            hint_id = hint.group(1)
            for idx, tema in enumerate(temas):
                if tema["id"] == hint_id:
                    scores[idx] += 4.5
                    matched_terms[idx].append((4.5, f"archivo:{hint_id}"))
                    break
    elif prog_index["id"] == "cyl-soporte-2026" and meta_norm:
        hint = _CYL_FILE_HINT_RE.search(meta_norm)
        if hint:
            hint_id = hint.group(1)
            for idx, tema in enumerate(temas):
                if tema["id"] == hint_id:
                    scores[idx] += 4.5
                    matched_terms[idx].append((4.5, f"archivo:{hint_id}"))
                    break

    # Refuerzo suave por compatibilidad con `matter` existente.
    allowed_blocks = MATTER_BLOQUES.get(matter_norm)
    if allowed_blocks:
        for idx, tema in enumerate(temas):
            if scores[idx] > 0 and tema["bloque"] in allowed_blocks:
                scores[idx] += 0.35

    ranked: list[dict[str, Any]] = []
    for idx, sc in enumerate(scores):
        if sc <= 0:
            continue
        terms_sorted = sorted(matched_terms[idx], reverse=True)
        uniq_terms: list[str] = []
        seen_t: set[str] = set()
        for _, t in terms_sorted:
            if t not in seen_t:
                seen_t.add(t)
                uniq_terms.append(t)
        ranked.append(
            {
                "programa": prog_index["id"],
                "tema": temas[idx]["id"],
                "bloque": temas[idx]["bloque"],
                "score": round(sc, 3),
                "n_terminos": len(uniq_terms),
                "terminos": uniq_terms[:5],
            }
        )

    ranked.sort(key=lambda r: (r["score"], r["n_terminos"]), reverse=True)
    return ranked


def _pick_assignment(
    ranked: list[dict[str, Any]],
    *,
    min_score: float,
    min_score_alta: float,
    min_margin: float,
    min_margin_alta: float,
    min_terms: int,
    min_terms_alta: int,
) -> dict[str, Any] | None:
    """Aplica umbral conservador y margen sobre el segundo candidato."""
    if not ranked:
        return None
    best = ranked[0]
    second_score = ranked[1]["score"] if len(ranked) > 1 else 0.0
    margin = (best["score"] - second_score) / max(best["score"], 1e-9)

    if best["score"] < min_score:
        return None
    # Aceptamos 1 solo término únicamente si es una coincidencia muy fuerte
    # (p. ej. referencia normativa exacta o pista de archivo gX-tYY).
    if best["n_terminos"] < min_terms and best["score"] < min_score_alta:
        return None
    if margin < min_margin:
        return None

    is_alta = (
        best["score"] >= min_score_alta
        and margin >= min_margin_alta
        and best["n_terminos"] >= min_terms_alta
    )
    return {
        "programa": best["programa"],
        "tema": best["tema"],
        "score": best["score"],
        "margen": round(margin, 3),
        "confianza": "alta" if is_alta else "media",
        "n_terminos": best["n_terminos"],
        "terminos": best["terminos"],
    }


def _candidate_programs(exam_str: str) -> tuple[str, ...]:
    """Determina qué programa(s) evaluar sin mezclar ni colisionar TAI, GSI y CyL."""
    ex = (exam_str or "").strip().upper()
    if ex == "OTRO":
        return ()
    if ex == "TAI":
        return ("tai-2026",)
    if ex == "GSI":
        return ("gsi-2026",)
    if ex == "CYL":
        return ("cyl-soporte-2026",)
    return ("tai-2026", "gsi-2026")


def open_readonly(db_path: Path) -> sqlite3.Connection:
    uri = f"file:{db_path.resolve().as_posix()}?mode=ro"
    conn = sqlite3.connect(uri, uri=True)
    conn.row_factory = sqlite3.Row
    return conn


def classify_passage(
    title: str,
    route_path: str,
    body: str,
    matter: str,
    exam: str,
    indices: dict[str, dict[str, Any]],
    *,
    min_score: float = DEFAULT_MIN_SCORE,
    min_score_alta: float = DEFAULT_MIN_SCORE_ALTA,
    min_margin: float = DEFAULT_MIN_MARGIN,
    min_margin_alta: float = DEFAULT_MIN_MARGIN_ALTA,
    min_terms: int = DEFAULT_MIN_TERMS,
    min_terms_alta: float = DEFAULT_MIN_TERMS_ALTA,
) -> dict[str, Any] | None:
    """Clasifica un único pasaje; devuelve la mejor asignación fiable o ``None``."""
    route_tail = ""
    if route_path:
        parts = re.split(r"[\\/]+", route_path)
        route_tail = " ".join(parts[-2:])
    meta_norm = normalize_text(f"{title} {route_tail}")
    body_norm = normalize_text(body[:4000] if body else "")
    matter_norm = normalize_text(matter or "")

    term_weights, _ = _collect_passage_term_weights(title or "", route_path or "", body or "")
    if not term_weights and not _GSI_FILE_HINT_RE.search(meta_norm) and not _CYL_FILE_HINT_RE.search(meta_norm):
        return None

    progs = _candidate_programs(exam)
    picks: list[dict[str, Any]] = []
    for pid in progs:
        ranked = _score_against_programa(term_weights, meta_norm, body_norm, matter_norm, indices[pid])
        pick = _pick_assignment(
            ranked,
            min_score=min_score,
            min_score_alta=min_score_alta,
            min_margin=min_margin,
            min_margin_alta=min_margin_alta,
            min_terms=min_terms,
            min_terms_alta=int(min_terms_alta),
        )
        if pick is not None:
            picks.append(pick)

    if not picks:
        return None
    if len(picks) == 1:
        return picks[0]

    # Si ambos programas fueron evaluados (TAI/GSI o SIN_CLASIFICAR), nos
    # quedamos con la mejor etiqueta y guardamos la alternativa del otro programa
    # bajo `alt` para evitar colisión silenciosa.
    picks.sort(key=lambda p: (p["confianza"] == "alta", p["score"], p["margen"]), reverse=True)
    primary = dict(picks[0])
    primary["alt"] = {"programa": picks[1]["programa"], "tema": picks[1]["tema"], "score": picks[1]["score"]}
    return primary


def run_assign(
    db_path: Path,
    programas_dir: Path,
    *,
    min_score: float = DEFAULT_MIN_SCORE,
    min_score_alta: float = DEFAULT_MIN_SCORE_ALTA,
    min_margin: float = DEFAULT_MIN_MARGIN,
    min_margin_alta: float = DEFAULT_MIN_MARGIN_ALTA,
    min_terms: int = DEFAULT_MIN_TERMS,
    min_terms_alta: int = DEFAULT_MIN_TERMS_ALTA,
    solo_alta: bool = False,
    limit: int | None = None,
) -> dict[str, Any]:
    """Recorre los pasajes sin ``topic`` en solo lectura y genera el mapa."""
    indices = {pid: load_programa_index(programas_dir, pid) for pid in PROGRAMA_IDS}

    with closing(open_readonly(db_path)) as conn:
        cur = conn.cursor()
        total_passages = cur.execute("SELECT COUNT(*) FROM passages").fetchone()[0]
        with_topic_before = cur.execute(
            "SELECT COUNT(*) FROM passages WHERE topic IS NOT NULL AND trim(topic) <> ''"
        ).fetchone()[0]
        without_topic_before = total_passages - with_topic_before
        without_matter_before = cur.execute(
            "SELECT COUNT(*) FROM passages WHERE matter IS NULL OR trim(matter) = ''"
        ).fetchone()[0]

        sql = """
            WITH doc_meta AS (
                SELECT sha,
                       CASE
                           WHEN COUNT(DISTINCT CASE WHEN state IN ('indexed','partial') AND exam != 'SIN_CLASIFICAR' THEN exam END) = 1
                               THEN MIN(CASE WHEN state IN ('indexed','partial') AND exam != 'SIN_CLASIFICAR' THEN exam END)
                           WHEN COUNT(DISTINCT CASE WHEN state IN ('indexed','partial') AND exam != 'SIN_CLASIFICAR' THEN exam END) > 1
                               THEN 'TAI/GSI'
                           WHEN COUNT(CASE WHEN state IN ('indexed','partial') THEN 1 END) > 0
                               THEN 'SIN_CLASIFICAR'
                           ELSE 'OTRO'
                       END AS exam,
                       MIN(path) AS path
                FROM routes
                WHERE active = 1 AND sha IS NOT NULL
                GROUP BY sha
            )
            SELECT p.rowid AS rowid,
                   p.matter AS matter,
                   p.title AS title,
                   p.body AS body,
                   COALESCE(d.exam, 'OTRO') AS exam,
                   COALESCE(d.path, '') AS path
            FROM passages p
            LEFT JOIN doc_meta d ON d.sha = p.sha
            WHERE p.topic IS NULL OR trim(p.topic) = ''
            ORDER BY p.rowid
        """
        if limit is not None and limit > 0:
            sql += f" LIMIT {int(limit)}"

        asignaciones: dict[str, dict[str, Any]] = {}
        por_programa: Counter[str] = Counter()
        por_tema: Counter[str] = Counter()
        por_examen_asignados: Counter[str] = Counter()
        por_examen_total: Counter[str] = Counter()
        n_alta = 0
        n_media = 0
        n_scanned = 0

        for row in cur.execute(sql):
            n_scanned += 1
            exam = row["exam"]
            por_examen_total[exam] += 1
            pick = classify_passage(
                row["title"] or "",
                row["path"] or "",
                row["body"] or "",
                row["matter"] or "",
                exam,
                indices,
                min_score=min_score,
                min_score_alta=min_score_alta,
                min_margin=min_margin,
                min_margin_alta=min_margin_alta,
                min_terms=min_terms,
                min_terms_alta=min_terms_alta,
            )
            if pick is None:
                continue
            if solo_alta and pick["confianza"] != "alta":
                continue

            asignaciones[str(row["rowid"])] = pick
            por_programa[pick["programa"]] += 1
            por_tema[f"{pick['programa']}:{pick['tema']}"] += 1
            por_examen_asignados[exam] += 1
            if pick["confianza"] == "alta":
                n_alta += 1
            else:
                n_media += 1

    assigned_total = len(asignaciones)
    return {
        "meta": {
            "generado_en": datetime.now(timezone.utc).isoformat(timespec="seconds"),
            "db_path": str(db_path),
            "programas_dir": str(programas_dir),
            "modo_db": "ro",
            "formato": {
                "clave": "rowid de passages como string",
                "programa": "tai-2026 | gsi-2026 | cyl-soporte-2026",
                "tema": "id oficial (bX-tYY, gX-tYY o cyl-cXX/cyl-eXX, sin colisión)",
                "score": "puntuación léxica ponderada por IDF",
                "margen": "(score_1 - score_2) / score_1",
                "confianza": "alta | media",
                "terminos": "hasta 5 términos/frases que motivaron la asignación",
                "alt": "opcional: mejor candidato del otro programa si exam era ambiguo",
            },
            "umbrales": {
                "min_score": min_score,
                "min_score_alta": min_score_alta,
                "min_margin": min_margin,
                "min_margin_alta": min_margin_alta,
                "min_terms": min_terms,
                "min_terms_alta": min_terms_alta,
                "solo_alta": solo_alta,
            },
            "resumen": {
                "total_passages": total_passages,
                "con_topic_antes": with_topic_before,
                "sin_topic_antes": without_topic_before,
                "sin_matter_antes": without_matter_before,
                "escaneados": n_scanned,
                "asignados_total": assigned_total,
                "asignados_alta": n_alta,
                "asignados_media": n_media,
                "sin_asignar": n_scanned - assigned_total,
                "con_topic_despues": with_topic_before + assigned_total,
                "cobertura_antes_pct": round(100.0 * with_topic_before / max(total_passages, 1), 2),
                "cobertura_despues_pct": round(100.0 * (with_topic_before + assigned_total) / max(total_passages, 1), 2),
                "recuperado_sin_topic_pct": round(100.0 * assigned_total / max(n_scanned, 1), 2),
            },
            "por_programa": dict(sorted(por_programa.items())),
            "por_examen": {
                ex: {
                    "sin_topic": por_examen_total[ex],
                    "asignados": por_examen_asignados[ex],
                    "pct": round(100.0 * por_examen_asignados[ex] / max(por_examen_total[ex], 1), 2),
                }
                for ex in sorted(por_examen_total)
            },
            "por_tema": dict(sorted(por_tema.items())),
        },
        "asignaciones": asignaciones,
    }


def _cmd_stats(args: argparse.Namespace) -> int:
    db_path = Path(args.db)
    with closing(open_readonly(db_path)) as conn:
        cur = conn.cursor()
        total = cur.execute("SELECT COUNT(*) FROM passages").fetchone()[0]
        with_topic = cur.execute(
            "SELECT COUNT(*) FROM passages WHERE topic IS NOT NULL AND trim(topic) <> ''"
        ).fetchone()[0]
        without_topic = total - with_topic
        without_matter = cur.execute(
            "SELECT COUNT(*) FROM passages WHERE matter IS NULL OR trim(matter) = ''"
        ).fetchone()[0]

    print(f"Base (ro): {db_path}")
    print(f"Pasajes totales: {total:,}")
    print(f"Con topic:       {with_topic:,} ({100.0 * with_topic / max(total, 1):.2f} %)")
    print(f"Sin topic:       {without_topic:,} ({100.0 * without_topic / max(total, 1):.2f} %)")
    print(f"Sin matter:      {without_matter:,} ({100.0 * without_matter / max(total, 1):.2f} %)")

    if args.map:
        map_path = Path(args.map)
        with map_path.open(encoding="utf-8") as f:
            payload = json.load(f)
        res = payload.get("meta", {}).get("resumen", {})
        print(f"\nSidecar: {map_path}")
        print(f"Asignados:       {res.get('asignados_total', 0):,} (alta: {res.get('asignados_alta', 0):,}, media: {res.get('asignados_media', 0):,})")
        print(f"Sin asignar:     {res.get('sin_asignar', 0):,}")
        print(f"Cobertura final: {res.get('con_topic_despues', 0):,} ({res.get('cobertura_despues_pct', 0):.2f} %)")
    return 0


def _cmd_asignar(args: argparse.Namespace) -> int:
    db_path = Path(args.db)
    out_path = Path(args.out)
    programas_dir = Path(args.programas_dir)

    result = run_assign(
        db_path,
        programas_dir,
        min_score=args.min_score,
        min_score_alta=args.min_score_alta,
        min_margin=args.min_margin,
        min_margin_alta=args.min_margin_alta,
        min_terms=args.min_terms,
        min_terms_alta=args.min_terms_alta,
        solo_alta=args.solo_alta,
        limit=args.limit,
    )

    out_path.parent.mkdir(parents=True, exist_ok=True)
    with out_path.open("w", encoding="utf-8") as f:
        json.dump(result, f, ensure_ascii=False, separators=(",", ":"))

    res = result["meta"]["resumen"]
    print(f"Escaneados sin topic: {res['escaneados']:,}")
    print(
        f"Asignados:            {res['asignados_total']:,} "
        f"(alta: {res['asignados_alta']:,}, media: {res['asignados_media']:,}) "
        f"-> {res['recuperado_sin_topic_pct']:.2f} %"
    )
    print(f"Cobertura antes/desp: {res['cobertura_antes_pct']:.2f} % -> {res['cobertura_despues_pct']:.2f} %")
    print(f"Salida: {out_path}")
    return 0


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(description="Etiquetado temático léxico (solo lectura) para pasajes sin topic.")
    sub = parser.add_subparsers(dest="cmd", required=True)

    p_stats = sub.add_parser("stats", help="Muestra estadísticas de cobertura de topic en solo lectura.")
    p_stats.add_argument("--db", default=str(DEFAULT_DB), help="Ruta a opofuente-rag.sqlite3")
    p_stats.add_argument("--map", default=None, help="Opcional: JSON sidecar generado por 'asignar'")
    p_stats.set_defaults(func=_cmd_stats)

    p_asig = sub.add_parser("asignar", help="Asigna temas fiables a pasajes sin topic y guarda el JSON sidecar.")
    p_asig.add_argument("--db", default=str(DEFAULT_DB), help="Ruta a opofuente-rag.sqlite3")
    p_asig.add_argument("--programas-dir", default=str(DEFAULT_PROGRAMAS_DIR), help="Directorio de programas JSON")
    p_asig.add_argument("--out", required=True, help="Ruta de salida del JSON sidecar")
    p_asig.add_argument("--min-score", type=float, default=DEFAULT_MIN_SCORE)
    p_asig.add_argument("--min-score-alta", type=float, default=DEFAULT_MIN_SCORE_ALTA)
    p_asig.add_argument("--min-margin", type=float, default=DEFAULT_MIN_MARGIN)
    p_asig.add_argument("--min-margin-alta", type=float, default=DEFAULT_MIN_MARGIN_ALTA)
    p_asig.add_argument("--min-terms", type=int, default=DEFAULT_MIN_TERMS)
    p_asig.add_argument("--min-terms-alta", type=int, default=DEFAULT_MIN_TERMS_ALTA)
    p_asig.add_argument("--solo-alta", action="store_true", help="Guarda solo etiquetas con confianza alta")
    p_asig.add_argument("--limit", type=int, default=None, help="Limita pasajes escaneados (útil para pruebas)")
    p_asig.set_defaults(func=_cmd_asignar)
    return parser


def main(argv: list[str] | None = None) -> int:
    parser = build_parser()
    args = parser.parse_args(argv)
    return args.func(args)


if __name__ == "__main__":
    raise SystemExit(main())
