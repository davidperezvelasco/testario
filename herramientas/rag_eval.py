#!/usr/bin/env python3
"""Banco de evaluación reproducible de recuperación RAG (TAI, GSI y CyL).

Mide, en SOLO LECTURA, cuánto acierta la recuperación actual (FTS5 + BM25 de
``rag_estudio.retrieve_context``) sobre un conjunto curado de consultas, antes de
decidir si compensa añadir híbrido/embeddings. Solo biblioteca estándar.

Uso::

    python -B -X utf8 herramientas/rag_eval.py eval                       # informe legible
    python -B -X utf8 herramientas/rag_eval.py eval --json                # JSON por stdout
    python -B -X utf8 herramientas/rag_eval.py eval --out ruta.json       # guarda JSON
    python -B -X utf8 herramientas/rag_eval.py eval --examen GSI --tipo natural
    python -B -X utf8 herramientas/rag_eval.py eval --retriever fts       # línea base FTS5 propia
    python -B -X utf8 herramientas/rag_eval.py eval --con-tema            # pasa el tema al recuperador
    python -B -X utf8 herramientas/rag_eval.py eval --comparar-telegram   # con/sin base de Telegram
    python -B -X utf8 herramientas/rag_eval.py listar                     # muestra el conjunto curado

Definición de acierto
---------------------
Un pasaje devuelto es *relevante* para una consulta si el texto normalizado
(sin tildes, minúsculas) de ``título + fichero + ruta + extracto`` contiene
TODAS las cadenas de ``terminos``. Cada elemento de ``terminos`` admite
alternativas separadas por ``|`` (basta una). Los términos son hechos del
temario/norma/banco (p. ej. «12 miembros» del Tribunal Constitucional), no
frases de la propia consulta. Hit@k = hay algún pasaje relevante en las k
primeras posiciones; MRR = media de 1/posición del primer relevante.
Métricas auxiliares: acierto de tema (``tema`` frente a la etiqueta ``topic``
del pasaje), acierto de autoridad (``autoridad`` = regex sobre ruta/URL oficial),
y diagnóstico de fallo (``existe_en_corpus``: nº de pasajes de todo el índice que
contienen los términos, para separar fallo de ranking de hueco de cobertura).

Cómo añadir una consulta
------------------------
Añade un diccionario a ``CONSULTAS`` con:

* ``id``        único y estable (``tai-017``); no reutilices ids retirados.
* ``examen``    ``TAI`` | ``GSI`` | ``TAI/GSI`` (el CLI de ``rag_estudio`` no tiene CyL;
                 las de CyL usan ``TAI/GSI`` y ``oposicion: "CyL"``).
* ``oposicion`` etiqueta de informe (``TAI``, ``GSI`` o ``CyL``).
* ``tema``      id del programa oficial (``b3-t08``, ``g2-t05``, ``cyl-e14``) o ``None``.
* ``tipo``      ``palabras`` | ``natural`` | ``norma`` | ``siglas`` |
                 ``parafrasis`` (la consulta evita deliberadamente los términos esperados).
* ``consulta``  texto que se enviaría al RAG.
* ``terminos``  lista de cadenas que un pasaje relevante debe contener (ver arriba).
* ``autoridad`` (opcional) regex de ruta/URL de la fuente de autoridad esperada.
* ``nota``      (opcional) de dónde sale la expectativa (epígrafe, norma, banco).

Comprueba siempre que la expectativa es un hecho real del temario o de la norma,
no algo ajustado al resultado actual. Después ejecuta ``listar`` y ``eval --id``.
"""

from __future__ import annotations

import argparse
import json
import re
import sqlite3
import statistics
import sys
import time
import unicodedata
from contextlib import closing
from datetime import datetime, timezone
from pathlib import Path
from typing import Callable

ROOT = Path(__file__).resolve().parent.parent
DEFAULT_DATA_DIR = Path("E:/OpoFuente-datos")
DEFAULT_DB = DEFAULT_DATA_DIR / "rag" / "opofuente-rag.sqlite3"
DEFAULT_TELEGRAM_DB = DEFAULT_DATA_DIR / "rag" / "telegram-rag.sqlite3"
KS = (1, 3, 5)
DEFAULT_DEPTH = 20
VALID_EXAMS = ("TAI", "GSI", "TAI/GSI")
VALID_TIPOS = ("palabras", "natural", "norma", "siglas", "parafrasis")


def _q(id_, op, examen, tema, tipo, consulta, terminos, autoridad=None, nota=""):
    return {
        "id": id_, "oposicion": op, "examen": examen, "tema": tema, "tipo": tipo,
        "consulta": consulta, "terminos": terminos, "autoridad": autoridad, "nota": nota,
    }


# Expectativas tomadas de los epígrafes de biblioteca/programas/{tai,gsi,cyl-soporte}-2026.json
# y de hechos normativos/técnicos estables. «tema» = id del programa oficial.
CONSULTAS: list[dict] = [
    # ---- TAI -------------------------------------------------------------
    _q("tai-001", "TAI", "TAI", "b1-t01", "palabras", "suspensión de derechos fundamentales estado de excepción",
       ["suspens", "55"], nota="Epígrafe b1-t01 (garantía y suspensión); CE art. 55"),
    _q("tai-002", "TAI", "TAI", "b1-t02", "natural", "¿Cuántos miembros tiene el Tribunal Constitucional y quién los nombra?",
       ["12 miembros"], nota="CE art. 159"),
    _q("tai-003", "TAI", "TAI", "b1-t06", "palabras", "firma electrónica cualificada certificado cualificado",
       ["firma electronica", "cualificad"], nota="Epígrafe b1-t06; Reglamento eIDAS"),
    _q("tai-004", "TAI", "TAI", "b1-t07", "palabras", "funciones del delegado de protección de datos",
       ["delegado de proteccion de datos"], nota="RGPD arts. 37-39; LOPDGDD"),
    _q("tai-005", "TAI", "TAI", "b3-t08", "siglas", "WCAG niveles de conformidad A AA AAA",
       ["wcag", "aaa"], nota="Epígrafe b3-t08 (accesibilidad)"),
    _q("tai-006", "TAI", "TAI", "b4-t03", "palabras", "puertos IMAP POP3 SMTP con cifrado",
       ["993", "143"], nota="IMAP 143/993, POP3 110/995 (IANA)"),
    _q("tai-007", "TAI", "TAI", "b4-t08", "palabras", "código de estado HTTP 404 not found",
       ["404", "not found"], nota="RFC 9110"),
    _q("tai-008", "TAI", "TAI", "b4-t02", "palabras", "RAID 5 paridad distribuida tolerancia a fallos",
       ["raid 5", "paridad"], nota="Epígrafe b4-t02 (almacenamiento)"),
    _q("tai-009", "TAI", "TAI", "b3-t01", "natural", "¿Qué es la tercera forma normal en una base de datos?",
       ["tercera forma normal|3fn"], nota="Epígrafe b3-t01 (diseño de BD)"),
    _q("tai-010", "TAI", "TAI", "b3-t04", "palabras", "herencia polimorfismo encapsulamiento programación orientada a objetos",
       ["herencia", "polimorfismo"], nota="Epígrafe b3-t04"),
    _q("tai-011", "TAI", "TAI", "b4-t05", "siglas", "ENS categorías básica media alta",
       ["basica", "media", "alta", "seguridad"], autoridad=r"(?i)ccn|ens|boe",
       nota="Real Decreto 311/2022 (ENS)"),
    _q("tai-012", "TAI", "TAI", None, "natural", "¿Cuál es el plazo para interponer recurso de alzada?",
       ["alzada", "un mes"], nota="Ley 39/2015 art. 122"),
    _q("tai-013", "TAI", "TAI", "b1-t01", "norma", "artículo 14 Constitución igualdad ante la ley",
       ["articulo 14|art. 14|art 14|art.14", "igualdad"], nota="CE art. 14"),
    _q("tai-014", "TAI", "TAI", "b2-t06", "palabras", "riesgos de la inteligencia artificial reglamento europeo",
       ["inteligencia artificial", "riesgo"], nota="Epígrafe b2-t06 (uso responsable y riesgos)"),
    _q("tai-015", "TAI", "TAI", "b3-t03", "siglas", "diferencia entre DELETE y TRUNCATE en SQL",
       ["truncate", "delete"], nota="Epígrafe b3-t03 (ANSI SQL)"),
    _q("tai-016", "TAI", "TAI", "b4-t07", "palabras", "siete capas del modelo OSI transporte sesión presentación",
       ["transporte", "sesion", "presentacion"], nota="Epígrafe b4-t07"),
    _q("tai-017", "TAI", "TAI", "b4-t09", "palabras", "seguridad perimetral cortafuegos DMZ",
       ["dmz", "cortafuegos|firewall"], nota="Epígrafe b4-t09"),
    _q("tai-018", "TAI", "TAI", "b3-t05", "siglas", "Jakarta EE servlets JSP EJB",
       ["servlet", "ejb"], nota="Epígrafe b3-t05"),
    _q("tai-019", "TAI", "TAI", "b1-t04", "palabras", "faltas muy graves régimen disciplinario empleados públicos",
       ["faltas muy graves"], nota="EBEP art. 95"),
    _q("tai-020", "TAI", "TAI", "b2-t03", "siglas", "estructuras de datos pila cola LIFO FIFO",
       ["lifo", "fifo"], nota="Epígrafe b2-t03"),
    _q("tai-021", "TAI", "TAI", "b4-t08", "siglas", "registros DNS tipos A MX CNAME",
       ["cname", "mx"], nota="Epígrafe b4-t08 (servicios de Internet)"),
    _q("tai-022", "TAI", "TAI", "b4-t07", "natural", "¿Qué puerto usa POP3 seguro?",
       ["995"], nota="IANA: pop3s/995"),
    _q("tai-023", "TAI", "TAI", "b1-t08", "norma", "Real Decreto 203/2021 reglamento de actuación y funcionamiento del sector público por medios electrónicos",
       ["203/2021"], nota="Epígrafe b1-t08/t09; BOE-A-2021-5032"),
    # ---- GSI -------------------------------------------------------------
    _q("gsi-001", "GSI", "GSI", "g3-t01", "palabras", "ciclo de vida de desarrollo modelo en cascada espiral",
       ["cascada", "espiral"], nota="Epígrafe g3-t01"),
    _q("gsi-002", "GSI", "GSI", "g3-t02", "palabras", "Métrica versión 3 procesos principales",
       ["metrica", "proceso"], nota="Metodología MÉTRICA v3 (PAe)"),
    _q("gsi-003", "GSI", "GSI", "g2-t10", "siglas", "MAGERIT análisis y gestión de riesgos amenazas salvaguardas",
       ["magerit", "amenaza"], autoridad=r"(?i)magerit", nota="Epígrafe g2-t10; MAGERIT v3 (PAe)"),
    _q("gsi-004", "GSI", "GSI", "g2-t05", "siglas", "arquitectura ANSI/SPARC niveles externo conceptual interno",
       ["externo", "conceptual", "interno"], nota="Epígrafe g2-t05"),
    _q("gsi-005", "GSI", "GSI", "g4-t10", "siglas", "MPLS SD-WAN redes de área extensa",
       ["mpls", "sd-wan"], nota="Epígrafe g4-t10"),
    _q("gsi-006", "GSI", "GSI", "g1-t04", "norma", "Ley 19/2013 transparencia publicidad activa",
       ["publicidad activa"], autoridad=r"(?i)19.?2013|boe|g1-t04", nota="Epígrafe g1-t04"),
    _q("gsi-007", "GSI", "GSI", "g2-t07", "siglas", "contenedores microservicios Docker Kubernetes",
       ["docker", "kubernetes"], nota="Epígrafe g2-t07"),
    _q("gsi-008", "GSI", "GSI", "g2-t08", "siglas", "IPv6 direccionamiento 128 bits cabecera",
       ["ipv6", "128 bits"], nota="Epígrafe g2-t08 (TCP/IP)"),
    _q("gsi-009", "GSI", "GSI", "g2-t11", "siglas", "auditoría informática objetivos alcance metodología COBIT",
       ["auditoria", "cobit"], nota="Epígrafe g2-t11"),
    _q("gsi-010", "GSI", "GSI", "g2-t12", "siglas", "CRM centro de contacto atención multicanal",
       ["crm", "contacto"], nota="Epígrafe g2-t12"),
    _q("gsi-011", "GSI", "GSI", "g4-t04", "siglas", "gestión de la configuración control de cambios CMDB ITIL",
       ["cmdb|configuracion", "cambios"], nota="Epígrafe g4-t04"),
    _q("gsi-012", "GSI", "GSI", "g3-t07", "palabras", "pruebas de caja negra y caja blanca",
       ["caja negra", "caja blanca"], nota="Epígrafe g3-t07"),
    _q("gsi-013", "GSI", "GSI", "g3-t15", "palabras", "minería de datos algoritmos clustering agrupamiento",
       ["mineria de datos", "clustering|agrupamiento"], nota="Epígrafe g3-t15"),
    _q("gsi-014", "GSI", "GSI", "g4-t11", "siglas", "redes inalámbricas 802.11 WPA3 seguridad WiFi",
       ["802.11", "wpa"], nota="Epígrafe g4-t11"),
    _q("gsi-015", "GSI", "GSI", "g4-t14", "siglas", "VoIP protocolo SIP comunicaciones unificadas",
       ["sip", "voip"], nota="Epígrafe g4-t14 (NGN/IMS, VoIP)"),
    _q("gsi-016", "GSI", "GSI", "g3-t13", "norma", "calidad del software modelo ISO 25010",
       ["25010"], nota="Epígrafe g3-t13 (normas y estándares)"),
    _q("gsi-017", "GSI", "GSI", "g2-t14", "palabras", "licencias de software libre GPL copyleft",
       ["gpl", "copyleft"], nota="Epígrafe g2-t14"),
    _q("gsi-018", "GSI", "GSI", "g4-t06", "natural", "¿Qué clasificación Tier tiene un centro de proceso de datos?",
       ["tier"], nota="Epígrafe g4-t06 (CPD)"),
    _q("gsi-019", "GSI", "GSI", "g2-t13", "natural", "¿Qué es un ataque smurf?",
       ["smurf"], nota="Temario de seguridad g2-t13; aparece en simulacros TAI/GSI"),
    _q("gsi-020", "GSI", "GSI", "g2-t06", "palabras", "diferencia entre IaaS PaaS SaaS computación en la nube",
       ["iaas", "paas", "saas"], nota="Epígrafe g2-t06/g4-t13 (nube)"),
    # ---- Paráfrasis (sin los términos esperados en la consulta: prueban la brecha léxica) ----
    _q("par-001", "TAI", "TAI", "b4-t08", "parafrasis", "protocolo para mantener sincronizados los relojes de los equipos de una red",
       ["ntp"], nota="NTP (RFC 5905); temario de servicios de red"),
    _q("par-002", "TAI", "TAI", "b4-t08", "parafrasis", "sistema que traduce nombres de máquinas en direcciones numéricas",
       ["dns"], nota="DNS (RFC 1034/1035)"),
    _q("par-003", "TAI", "TAI", "b4-t05", "parafrasis", "autenticarse una sola vez y acceder a varias aplicaciones",
       ["sso|single sign"], nota="Gestión de identidades; epígrafe b4-t05"),
    _q("par-004", "TAI", "TAI", "b4-t06", "parafrasis", "repartir las peticiones entre varios servidores para no saturar uno",
       ["balanceo|balanceador|load balanc"], nota="Alta disponibilidad (g4-t06/b3-t06)"),
    _q("par-005", "TAI", "TAI", "b4-t02", "parafrasis", "copia que guarda solo lo modificado desde la última copia completa",
       ["diferencial"], nota="Epígrafe b4-t02 (políticas de copia de seguridad)"),
    _q("par-006", "GSI", "GSI", "g2-t09", "parafrasis", "lenguaje para dar estilo y diseño a las páginas web",
       ["css"], nota="Epígrafe g2-t09 (lenguajes de marca y derivaciones)"),
    _q("par-007", "TAI", "TAI", "b4-t09", "parafrasis", "cifrar con una clave que se publica y descifrar con otra que se guarda en secreto",
       ["asimetric|clave publica"], nota="Epígrafe b4-t09 (criptografía)"),
    _q("par-008", "GSI", "GSI", "g2-t13", "parafrasis", "ataque que satura un servicio con tráfico procedente de muchos equipos a la vez",
       ["ddos|denegacion de servicio distribuid"], nota="Epígrafe g2-t13 (amenazas)"),
    # ---- Castilla y León (Soporte Informático) -----------------------------
    _q("cyl-001", "CyL", "TAI/GSI", "cyl-c02", "palabras", "Estatuto de Autonomía de Castilla y León estructura títulos",
       ["estatuto de autonomia", "castilla y leon"], nota="Epígrafe cyl-c02"),
    _q("cyl-002", "CyL", "TAI/GSI", "cyl-c05", "palabras", "convenio colectivo personal laboral Administración Castilla y León",
       ["convenio", "castilla y leon"], nota="Epígrafe cyl-c05"),
    _q("cyl-003", "CyL", "TAI/GSI", "cyl-e14", "palabras", "servidores Windows Active Directory usuarios y grupos",
       ["active directory"], nota="Epígrafe cyl-e14"),
    _q("cyl-004", "CyL", "TAI/GSI", "cyl-e15", "palabras", "cliente de correo Microsoft Outlook configuración de cuentas",
       ["outlook"], nota="Epígrafe cyl-e15"),
    _q("cyl-005", "CyL", "TAI/GSI", "cyl-e13", "palabras", "sistema operativo Linux comandos permisos de ficheros chmod",
       ["linux", "chmod"], nota="Epígrafe cyl-e13"),
]


# --------------------------------------------------------------------------
# Utilidades de texto y relevancia
# --------------------------------------------------------------------------

def normalize(text: str) -> str:
    decomposed = unicodedata.normalize("NFKD", str(text or "").casefold())
    return "".join(ch for ch in decomposed if not unicodedata.combining(ch))


def hit_text(hit: dict) -> str:
    parts = [hit.get("title"), hit.get("file"), hit.get("path"), hit.get("excerpt"), hit.get("extract"), hit.get("text")]
    return normalize(" ".join(str(p) for p in parts if p))


def terms_match(text_norm: str, terminos: list[str]) -> bool:
    """Todas las cadenas deben aparecer; cada una admite alternativas ``a|b``."""
    if not terminos:
        return False
    for term in terminos:
        alts = [normalize(a).strip() for a in str(term).split("|") if a.strip()]
        if not alts or not any(a in text_norm for a in alts):
            return False
    return True


def is_relevant(hit: dict, query: dict) -> bool:
    return terms_match(hit_text(hit), query.get("terminos") or [])


def topic_aliases(tema: str | None) -> set[str]:
    """Etiquetas con las que el índice puede nombrar un tema del programa."""
    if not tema:
        return set()
    aliases = {tema.lower()}
    m = re.fullmatch(r"b(\d+)-t(\d+)", tema.lower())
    if m:
        aliases.add(f"{int(m.group(1))}.{int(m.group(2))}")
    return aliases


def topic_hit(hit: dict, query: dict) -> bool:
    aliases = topic_aliases(query.get("tema"))
    return bool(aliases) and str(hit.get("topic") or "").lower() in aliases


def authority_hit(hit: dict, query: dict) -> bool:
    pattern = query.get("autoridad")
    if not pattern:
        return False
    blob = " ".join(str(hit.get(k) or "") for k in ("path", "file", "official_url", "title"))
    return re.search(pattern, blob) is not None


def first_rank(hits: list[dict], predicate: Callable[[dict], bool]) -> int | None:
    for pos, hit in enumerate(hits, start=1):
        if predicate(hit):
            return pos
    return None


# --------------------------------------------------------------------------
# Recuperadores
# --------------------------------------------------------------------------

def retriever_estudio(db_path: Path, telegram_db: Path | None = None) -> Callable[..., dict]:
    """Envuelve ``rag_estudio.retrieve_context`` (importación perezosa)."""
    sys.path.insert(0, str(Path(__file__).resolve().parent))
    import rag_estudio  # noqa: PLC0415

    def run(query: dict, limit: int, con_tema: bool = False, con_telegram: bool = False) -> dict:
        data = rag_estudio.retrieve_context(
            db_path, query["examen"], topic=(query.get("tema") or "") if con_tema else "",
            query=query["consulta"], limit=limit, include_telegram=con_telegram,
            telegram_db=telegram_db, telegram_limit=limit,
        )
        out = {"results": data.get("results") or [], "error": data.get("error"), "notas": data.get("notes") or []}
        if con_telegram:
            tg = data.get("telegram") or {}
            out["telegram"] = tg.get("results") or []
            out["telegram_disponible"] = bool(tg.get("available"))
        return out

    return run


def _exam_values(examen: str) -> tuple[str, ...]:
    if examen == "TAI":
        return ("TAI", "TAI/GSI")
    if examen == "GSI":
        return ("GSI", "TAI/GSI")
    return ("TAI", "GSI", "TAI/GSI")


def _fts_tokens(text: str, max_tokens: int = 20) -> list[str]:
    return re.findall(r"[^\W_]+", text or "", flags=re.UNICODE)[:max_tokens]


def read_only(db_path: Path) -> sqlite3.Connection:
    conn = sqlite3.connect(f"{Path(db_path).resolve().as_uri()}?mode=ro", uri=True, timeout=10.0)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA query_only = ON")
    return conn


def retriever_fts(db_path: Path, telegram_db: Path | None = None) -> Callable[..., dict]:
    """Línea base independiente: FTS5/BM25 con AND y fallback OR, sin lógica de tema.

    Necesita las tablas ``passages`` (FTS5) y, opcionalmente, ``routes``.
    No importa ningún módulo del proyecto, por lo que sirve para aislar
    regresiones del recuperador de producción.
    """

    def search(conn: sqlite3.Connection, expr: str, examen: str, limit: int) -> list[dict]:
        has_routes = bool(conn.execute(
            "SELECT 1 FROM sqlite_master WHERE name='routes' AND type='table'").fetchone())
        if has_routes:
            ph = ",".join("?" for _ in _exam_values(examen))
            sql = f"""
                WITH ranked AS MATERIALIZED (
                    SELECT rowid, rank FROM passages WHERE passages MATCH ?
                    ORDER BY rank LIMIT ?)
                SELECT p.title, p.topic, p.sha, substr(p.body,1,1200) AS excerpt,
                       r.path, r.name AS file, r.exam, r.official_url
                FROM ranked JOIN passages p ON p.rowid = ranked.rowid
                JOIN routes r ON r.rowid = (SELECT x.rowid FROM routes x WHERE x.sha = p.sha
                     AND x.active = 1 AND x.exam IN ({ph}) ORDER BY x.path LIMIT 1)
                ORDER BY ranked.rank LIMIT ?"""
            rows = conn.execute(sql, [expr, max(limit * 15, 200), *_exam_values(examen), limit]).fetchall()
        else:
            rows = conn.execute(
                "SELECT title, topic, sha, substr(body,1,1200) AS excerpt, '' AS path, '' AS file, "
                "'' AS exam, '' AS official_url FROM passages WHERE passages MATCH ? "
                "ORDER BY rank LIMIT ?", (expr, limit)).fetchall()
        return [dict(r) for r in rows]

    def run(query: dict, limit: int, con_tema: bool = False, con_telegram: bool = False) -> dict:
        toks = _fts_tokens(query["consulta"])
        if not toks:
            return {"results": [], "error": "consulta vacía", "notas": []}
        quoted = ['"' + t.replace('"', "") + '"' for t in toks]
        try:
            with closing(read_only(db_path)) as conn:
                hits = search(conn, " AND ".join(quoted), query["examen"], limit)
                notas = []
                if not hits and len(quoted) > 1:
                    hits = search(conn, " OR ".join(quoted), query["examen"], limit)
                    notas.append("fallback OR")
        except sqlite3.Error as exc:
            return {"results": [], "error": str(exc), "notas": []}
        return {"results": hits, "error": None, "notas": notas}

    return run


RETRIEVERS = {"estudio": retriever_estudio, "fts": retriever_fts}


def corpus_presence(db_path: Path, terminos: list[str], cap: int = 1000) -> int | None:
    """Nº (tope ``cap``) de pasajes del índice cuyo texto contiene todos los términos.

    Cada término se busca como frase FTS5 (con alternativas OR). ``None`` si no es medible.
    """
    groups = []
    for term in terminos or []:
        alts = []
        for alt in str(term).split("|"):
            toks = _fts_tokens(alt.strip())
            if toks:
                alts.append('"' + " ".join(t.replace('"', "") for t in toks) + '"')
        if not alts:
            return None
        groups.append("(" + " OR ".join(alts) + ")")
    if not groups:
        return None
    try:
        with closing(read_only(db_path)) as conn:
            row = conn.execute(
                "SELECT count(*) FROM (SELECT rowid FROM passages WHERE passages MATCH ? LIMIT ?)",
                (" AND ".join(groups), cap)).fetchone()
        return int(row[0])
    except sqlite3.Error:
        return None


# --------------------------------------------------------------------------
# Evaluación y métricas
# --------------------------------------------------------------------------

def select_queries(queries: list[dict], examen: str | None = None, oposicion: str | None = None,
                   tema: str | None = None, tipo: str | None = None, ids: list[str] | None = None) -> list[dict]:
    out = []
    for q in queries:
        if examen and q["examen"] != examen:
            continue
        if oposicion and q["oposicion"].lower() != oposicion.lower():
            continue
        if tema and (q.get("tema") or "").lower() != tema.lower():
            continue
        if tipo and q["tipo"] != tipo:
            continue
        if ids and q["id"] not in ids:
            continue
        out.append(q)
    return out


def evaluate_query(query: dict, retriever: Callable[..., dict], depth: int = DEFAULT_DEPTH,
                   con_tema: bool = False, con_telegram: bool = False,
                   db_for_presence: Path | None = None) -> dict:
    t0 = time.perf_counter()
    try:
        data = retriever(query, depth, con_tema=con_tema, con_telegram=con_telegram)
    except Exception as exc:  # un fallo del recuperador cuenta como fallo de la consulta
        data = {"results": [], "error": f"{type(exc).__name__}: {exc}", "notas": []}
    elapsed_ms = round((time.perf_counter() - t0) * 1000, 1)
    hits = data.get("results") or []
    rank = first_rank(hits, lambda h: is_relevant(h, query))
    rank_topic = first_rank(hits, lambda h: topic_hit(h, query)) if query.get("tema") else None
    rank_auth = first_rank(hits, lambda h: authority_hit(h, query)) if query.get("autoridad") else None
    rec = {
        "id": query["id"], "oposicion": query["oposicion"], "examen": query["examen"],
        "tema": query.get("tema"), "tipo": query["tipo"], "consulta": query["consulta"],
        "terminos": query["terminos"], "n_resultados": len(hits), "rank": rank,
        "hit": {str(k): bool(rank and rank <= k) for k in KS},
        "rr": round(1.0 / rank, 4) if rank else 0.0,
        "rank_tema": rank_topic, "rank_autoridad": rank_auth,
        "espera_autoridad": bool(query.get("autoridad")),
        "tiempo_ms": elapsed_ms, "error": data.get("error"), "notas": data.get("notas") or [],
        "top": [{"pos": i, "titulo": str(h.get("title") or "")[:90], "tema": h.get("topic"),
                 "fichero": str(h.get("file") or "")[:70], "relevante": is_relevant(h, query)}
                for i, h in enumerate(hits[:5], start=1)],
    }
    if con_telegram:
        tg = data.get("telegram") or []
        tg_rank = first_rank(tg, lambda h: is_relevant(h, query))
        rec["telegram"] = {"disponible": bool(data.get("telegram_disponible")), "n_resultados": len(tg),
                           "rank": tg_rank, "hit5": bool(tg_rank and tg_rank <= 5)}
    if rank is None and db_for_presence is not None:
        rec["existe_en_corpus"] = corpus_presence(db_for_presence, query["terminos"])
    return rec


def _rate(records: list[dict], key: Callable[[dict], bool]) -> float:
    return round(sum(1 for r in records if key(r)) / len(records), 4) if records else 0.0


def summarize(records: list[dict]) -> dict:
    n = len(records)
    out: dict = {"n": n}
    for k in KS:
        out[f"hit@{k}"] = _rate(records, lambda r, k=k: r["hit"][str(k)])
    out["recall@depth"] = _rate(records, lambda r: r["rank"] is not None)
    out["mrr"] = round(sum(r["rr"] for r in records) / n, 4) if n else 0.0
    with_topic = [r for r in records if r.get("tema")]
    out["tema_hit@5"] = _rate(with_topic, lambda r: bool(r["rank_tema"] and r["rank_tema"] <= 5))
    out["n_con_tema"] = len(with_topic)
    with_auth = [r for r in records if r.get("espera_autoridad")]
    out["n_con_autoridad"] = len(with_auth)
    out["autoridad_hit@5"] = _rate(with_auth, lambda r: bool(r["rank_autoridad"] and r["rank_autoridad"] <= 5))
    times = sorted(r["tiempo_ms"] for r in records)
    if times:
        out["tiempo_ms"] = {
            "media": round(statistics.fmean(times), 1), "mediana": round(statistics.median(times), 1),
            "p95": round(times[min(len(times) - 1, int(round(0.95 * (len(times) - 1))))], 1),
            "max": times[-1],
        }
    out["errores"] = sum(1 for r in records if r.get("error"))
    return out


def group_summary(records: list[dict], field: str) -> dict:
    groups: dict[str, list[dict]] = {}
    for r in records:
        groups.setdefault(str(r.get(field) if r.get(field) is not None else "(sin tema)"), []).append(r)
    return {name: summarize(items) for name, items in sorted(groups.items())}


def telegram_summary(records: list[dict]) -> dict | None:
    tg = [r for r in records if "telegram" in r]
    if not tg:
        return None
    base_fail = [r for r in tg if not r["hit"]["5"]]
    rescued = [r["id"] for r in base_fail if r["telegram"]["hit5"]]
    return {
        "disponible": any(r["telegram"]["disponible"] for r in tg),
        "n": len(tg),
        "telegram_hit@5": _rate(tg, lambda r: r["telegram"]["hit5"]),
        "documentos_hit@5": _rate(tg, lambda r: r["hit"]["5"]),
        "union_hit@5": _rate(tg, lambda r: r["hit"]["5"] or r["telegram"]["hit5"]),
        "rescatadas_por_telegram": rescued,
        "aporte_neto_hit@5": round(len(rescued) / len(tg), 4) if tg else 0.0,
        "nota": "Telegram se anexa aparte: no altera el ranking documental; el aporte es la unión de ambos.",
    }


def run_eval(queries: list[dict], retriever: Callable[..., dict], depth: int = DEFAULT_DEPTH,
             con_tema: bool = False, comparar_telegram: bool = False,
             db_for_presence: Path | None = None, meta: dict | None = None) -> dict:
    records = [evaluate_query(q, retriever, depth, con_tema, comparar_telegram, db_for_presence)
               for q in queries]
    failures = [{"id": r["id"], "oposicion": r["oposicion"], "consulta": r["consulta"], "tema": r["tema"],
                 "terminos": r["terminos"], "rank": r["rank"], "error": r["error"],
                 "existe_en_corpus": r.get("existe_en_corpus"),
                 "diagnostico": diagnose(r, depth), "top": r["top"]}
                for r in records if not r["hit"]["5"]]
    return {
        "meta": {"generado": datetime.now(timezone.utc).isoformat(timespec="seconds"),
                 "profundidad": depth, "con_tema": con_tema, "ks": list(KS), **(meta or {})},
        "resumen": summarize(records),
        "por_oposicion": group_summary(records, "oposicion"),
        "por_tema": group_summary(records, "tema"),
        "por_tipo": group_summary(records, "tipo"),
        "telegram": telegram_summary(records),
        "consultas": records,
        "fallos": failures,
    }


def diagnose(rec: dict, depth: int) -> str:
    if rec.get("error"):
        return "error del recuperador"
    if rec["rank"] is not None:
        return f"relevante en posición {rec['rank']} (>5): fallo de ranking"
    presence = rec.get("existe_en_corpus")
    if presence is None:
        return f"sin relevante en top-{depth}; presencia en corpus no medida"
    if presence == 0:
        return "los términos esperados no existen juntos en ningún pasaje: hueco de cobertura o expectativa demasiado estricta"
    return f"existen {presence}{'+' if presence >= 1000 else ''} pasajes con los términos pero ninguno en top-{depth}: fallo de recuperación léxica"


# --------------------------------------------------------------------------
# Formato y CLI
# --------------------------------------------------------------------------

def format_report(result: dict) -> str:
    s = result["resumen"]
    lines = [f"RAG eval — {s['n']} consultas (profundidad {result['meta']['profundidad']})",
             f"hit@1={s['hit@1']:.2%}  hit@3={s['hit@3']:.2%}  hit@5={s['hit@5']:.2%}  "
             f"recall@{result['meta']['profundidad']}={s['recall@depth']:.2%}  MRR={s['mrr']:.3f}"]
    if "tiempo_ms" in s:
        t = s["tiempo_ms"]
        lines.append(f"tiempo ms: media={t['media']} mediana={t['mediana']} p95={t['p95']} max={t['max']}")
    for title, key in (("Por oposición", "por_oposicion"), ("Por tipo", "por_tipo"), ("Por tema", "por_tema")):
        lines.append(f"\n{title}:")
        for name, g in result[key].items():
            lines.append(f"  {name:<12} n={g['n']:<3} hit@1={g['hit@1']:.0%} hit@3={g['hit@3']:.0%} "
                         f"hit@5={g['hit@5']:.0%} MRR={g['mrr']:.2f}")
    tg = result.get("telegram")
    if tg:
        lines.append(f"\nTelegram: hit@5 propio={tg['telegram_hit@5']:.0%}, docs={tg['documentos_hit@5']:.0%}, "
                     f"unión={tg['union_hit@5']:.0%}, rescatadas={tg['rescatadas_por_telegram']}")
    lines.append(f"\nFallos (sin acierto en top-5): {len(result['fallos'])}")
    for f in result["fallos"]:
        lines.append(f"  - {f['id']} «{f['consulta']}» → {f['diagnostico']}")
    return "\n".join(lines)


def validate_queries(queries: list[dict]) -> list[str]:
    problems, seen = [], set()
    for q in queries:
        if q["id"] in seen:
            problems.append(f"id duplicado: {q['id']}")
        seen.add(q["id"])
        if q["examen"] not in VALID_EXAMS:
            problems.append(f"{q['id']}: examen inválido {q['examen']}")
        if q["tipo"] not in VALID_TIPOS:
            problems.append(f"{q['id']}: tipo inválido {q['tipo']}")
        if not q.get("consulta") or not q.get("terminos"):
            problems.append(f"{q['id']}: falta consulta o terminos")
    return problems


def _configure_stdio() -> None:
    for stream in (sys.stdout, sys.stderr):
        reconf = getattr(stream, "reconfigure", None)
        if callable(reconf):
            try:
                reconf(encoding="utf-8", errors="replace")
            except (OSError, ValueError):
                pass


def build_parser() -> argparse.ArgumentParser:
    p = argparse.ArgumentParser(description="Evaluación reproducible de recuperación RAG (solo lectura).")
    sub = p.add_subparsers(dest="command", required=True)
    e = sub.add_parser("eval", help="Ejecuta el banco de consultas y calcula métricas.")
    e.add_argument("--db", type=Path, default=DEFAULT_DB)
    e.add_argument("--telegram-db", type=Path, default=DEFAULT_TELEGRAM_DB)
    e.add_argument("--retriever", choices=sorted(RETRIEVERS), default="estudio")
    e.add_argument("--examen", choices=VALID_EXAMS)
    e.add_argument("--oposicion", choices=("TAI", "GSI", "CyL"))
    e.add_argument("--tema")
    e.add_argument("--tipo", choices=VALID_TIPOS)
    e.add_argument("--id", action="append", dest="ids", help="Repetible: solo estas consultas.")
    e.add_argument("--profundidad", type=int, default=DEFAULT_DEPTH, help="Resultados pedidos por consulta (5-50).")
    e.add_argument("--con-tema", action="store_true", help="Pasa el tema esperado al recuperador (filtro por tema).")
    e.add_argument("--comparar-telegram", action="store_true", help="Mide también Telegram y la unión con documentos.")
    e.add_argument("--json", action="store_true", help="Imprime JSON por stdout.")
    e.add_argument("--out", type=Path, help="Guarda el JSON en esta ruta.")
    l = sub.add_parser("listar", help="Muestra el conjunto curado de consultas.")
    l.add_argument("--json", action="store_true")
    return p


def main(argv: list[str] | None = None) -> int:
    _configure_stdio()
    args = build_parser().parse_args(argv)
    problems = validate_queries(CONSULTAS)
    if problems:
        print("Conjunto de consultas inválido:\n  " + "\n  ".join(problems), file=sys.stderr)
        return 2
    if args.command == "listar":
        if args.json:
            print(json.dumps(CONSULTAS, ensure_ascii=False, indent=2))
        else:
            for q in CONSULTAS:
                print(f"{q['id']:<8} {q['oposicion']:<4} {q['tema'] or '-':<8} {q['tipo']:<8} {q['consulta']}  ⇒ {q['terminos']}")
        return 0
    if not 5 <= args.profundidad <= 50:
        print("--profundidad debe estar entre 5 y 50.", file=sys.stderr)
        return 2
    selected = select_queries(CONSULTAS, args.examen, args.oposicion, args.tema, args.tipo, args.ids)
    if not selected:
        print("Ningún filtro coincide con consultas del conjunto.", file=sys.stderr)
        return 2
    if not args.db.is_file():
        print(f"Base RAG no encontrada: {args.db}", file=sys.stderr)
        return 2
    retriever = RETRIEVERS[args.retriever](args.db, args.telegram_db)
    result = run_eval(
        selected, retriever, args.profundidad, args.con_tema, args.comparar_telegram, args.db,
        meta={"retriever": args.retriever, "db": str(args.db), "db_bytes": args.db.stat().st_size,
              "telegram_db": str(args.telegram_db), "n_consultas_total": len(CONSULTAS),
              "filtros": {"examen": args.examen, "oposicion": args.oposicion, "tema": args.tema,
                          "tipo": args.tipo, "ids": args.ids}})
    payload = json.dumps(result, ensure_ascii=False, indent=2)
    if args.out:
        args.out.parent.mkdir(parents=True, exist_ok=True)
        args.out.write_text(payload + "\n", encoding="utf-8")
    print(payload if args.json else format_report(result))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
