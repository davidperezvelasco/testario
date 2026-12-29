"""Seleccion determinista y auditoria de simulacros TAI comparables (A y B).

Herramienta de solo lectura sobre ``publicacion/web/estudio-datos`` y
``app/estudio-datos`` (Python 3.12, solo stdlib). No modifica la app,
``politica_publica.json`` ni los datos originales.

Genera un manifiesto JSON privado con dos formularios fijos de 80 preguntas
de teoria TAI (cuotas 21/13/24/22 por bloque b1-b4), sin solape por id,
studyKey ni huella normalizada (enunciado + opciones), e incluye el comando
``resumen`` para auditar cuotas, solapes, disponibilidad y huecos (p. ej.
80+5 de teoria y 20+5 de supuestos II+III / II+IV pendientes).

Uso:
    python herramientas/simulacros_tai.py generar --out E:/OpoFuente-datos/rag/simulacros-tai-2026-12-29.json
    python herramientas/simulacros_tai.py resumen
    python herramientas/simulacros_tai.py resumen --json --out ruta/resumen.json
"""

from __future__ import annotations

import argparse
from collections import Counter, defaultdict
from datetime import datetime, timezone
import hashlib
import json
from pathlib import Path
import re
import sys
import unicodedata
from typing import Any

ROOT = Path(__file__).resolve().parents[1]
DEFAULT_WEB_DIR = ROOT / "publicacion" / "web" / "estudio-datos"
DEFAULT_APP_DIR = ROOT / "app" / "estudio-datos"
DEFAULT_OUT = Path(r"E:\OpoFuente-datos\rag\simulacros-tai-2026-12-29.json")

SCHEMA_VERSION = 1
MATRIX_VERSION = "tai-2026-teoria-80-v1"
BLOQUES_ORDEN: tuple[str, ...] = ("b1", "b2", "b3", "b4")
CUOTAS_TAI: dict[str, int] = {"b1": 21, "b2": 13, "b3": 24, "b4": 22}
RESERVA_OBJETIVO_TEORIA = 5
RESERVA_OBJETIVO_SUPUESTO = 5
TITULARES_OBJETIVO_SUPUESTO = 20

FUENTES_OFICIALES_LIMPIAS: tuple[str, ...] = (
    "tai-age-2025-modelo-a",
    "tai-li-2024-modelo-a",
)
FUENTES_CANDIDATAS_BLOQUEADAS: tuple[str, ...] = ("acid-tai-li-2025-ext",)
FUENTES_DUPLICADAS_MODELO_B: tuple[str, ...] = (
    "tai-age-2025-modelo-b",
    "tai-li-2024-modelo-b",
)

SUPUESTOS_TAI_REFERENCIA: dict[str, tuple[str, ...]] = {
    "oficial_iii_iv": (
        "tai-age-2025-modelo-a-supuesto-1-caso",
        "tai-age-2025-modelo-a-supuesto-2-caso",
        "tai-li-2024-p2-s1",
        "tai-li-2024-p2-s2",
        "tai-li-2025-ext-p2-s1",
        "tai-li-2025-ext-p2-s2",
    ),
    "propio_2026_ii_iii_iv": (
        "tai-2026-practica-ii-iii",
        "tai-2026-practica-ii-iv",
        "practica-2026-ii-iii-inventario",
        "practica-2026-ii-iv-sede",
    ),
}


def _leer_json(path: Path) -> Any:
    return json.loads(path.read_text(encoding="utf-8-sig"))


def normalizar_texto(texto: Any) -> str:
    """Normaliza texto eliminando tildes, puntuacion y espacios extra."""
    s = unicodedata.normalize("NFKD", str(texto or "").casefold())
    s = "".join(ch for ch in s if not unicodedata.combining(ch))
    return " ".join(re.findall(r"\w+", s))


def huella_enunciado_opciones(pregunta: dict[str, Any]) -> str:
    """Huella determinista de enunciado + opciones normalizadas (orden independiente)."""
    enunciado = normalizar_texto(pregunta.get("e"))
    opciones = pregunta.get("o") or []
    opciones_norm = sorted(normalizar_texto(opt) for opt in opciones)
    payload = json.dumps(
        {"e": enunciado, "o": opciones_norm},
        ensure_ascii=False,
        separators=(",", ":"),
    )
    return hashlib.sha256(payload.encode("utf-8")).hexdigest()


def hash_item(pregunta: dict[str, Any], bloque: str) -> str:
    """Hash SHA-256 canonico del registro normalizado del item."""
    opciones = pregunta.get("o") or []
    c = pregunta.get("c")
    respuesta_norm = (
        normalizar_texto(opciones[c])
        if isinstance(c, int) and 0 <= c < len(opciones)
        else ""
    )
    payload = json.dumps(
        {
            "id": str(pregunta.get("id") or ""),
            "bloque": bloque,
            "tema": str(pregunta.get("t") or ""),
            "exam": str(pregunta.get("exam") or ""),
            "studyKey": str(pregunta.get("studyKey") or ""),
            "huella": huella_enunciado_opciones(pregunta),
            "respuesta_norm": respuesta_norm,
        },
        ensure_ascii=False,
        sort_keys=True,
        separators=(",", ":"),
    )
    return hashlib.sha256(payload.encode("utf-8")).hexdigest()


def hash_json_canonico(obj: Any) -> str:
    """SHA-256 determinista sobre JSON canonico (sin timestamps volatiles)."""
    payload = json.dumps(obj, ensure_ascii=False, sort_keys=True, separators=(",", ":"))
    return hashlib.sha256(payload.encode("utf-8")).hexdigest()


def es_pregunta_elegible(pregunta: dict[str, Any]) -> tuple[bool, str | None]:
    """Comprueba higiene minima de clave, estructura y vigencia."""
    if not str(pregunta.get("id") or "").strip():
        return False, "sin_id"
    if pregunta.get("proof") != "oficial":
        return False, "no_oficial"
    if pregunta.get("keyState") != "definitiva":
        return False, f"keyState:{pregunta.get('keyState')}"
    if pregunta.get("vigencia") == "historica":
        return False, "vigencia_historica"
    if not str(pregunta.get("e") or "").strip():
        return False, "sin_enunciado"
    opciones = pregunta.get("o")
    if not isinstance(opciones, list) or len(opciones) != 4:
        return False, "opciones_invalidas"
    if any(not str(opt or "").strip() for opt in opciones):
        return False, "opcion_vacia"
    c = pregunta.get("c")
    if not isinstance(c, int) or isinstance(c, bool) or not (0 <= c < len(opciones)):
        return False, "clave_invalida"
    if not str(pregunta.get("x") or "").strip():
        return False, "sin_explicacion"
    return True, None


def cargar_snapshot(datos_dir: Path) -> dict[str, Any]:
    """Lee indice, bloques b1..b4 y casos de un directorio estudio-datos."""
    indice_path = datos_dir / "indice.json"
    if not indice_path.is_file():
        raise FileNotFoundError(f"No existe indice.json en {datos_dir}")
    indice = _leer_json(indice_path)
    preguntas_por_bloque: dict[str, list[dict[str, Any]]] = {}
    archivos_bloques: dict[str, str] = {}
    for entry in indice.get("blocks") or []:
        bid = entry.get("id")
        if bid in BLOQUES_ORDEN:
            fname = entry["file"]
            archivos_bloques[bid] = fname
            preguntas_por_bloque[bid] = _leer_json(datos_dir / fname)
    casos: list[dict[str, Any]] = []
    case_file = indice.get("caseFile")
    if case_file and (datos_dir / case_file).is_file():
        casos = _leer_json(datos_dir / case_file)
    return {
        "dir": str(datos_dir),
        "built": indice.get("built"),
        "schema": indice.get("schema"),
        "archivos_bloques": archivos_bloques,
        "caseFile": case_file,
        "preguntas_por_bloque": preguntas_por_bloque,
        "casos": casos,
    }


def _clave_orden_fuente(bloque: str, pregunta: dict[str, Any]) -> tuple[Any, ...]:
    order = pregunta.get("examOrder")
    order_num = order if isinstance(order, int) else 999999
    return (
        bloque,
        str(pregunta.get("t") or ""),
        str(pregunta.get("exam") or ""),
        order_num,
        str(pregunta.get("id") or ""),
    )


def extraer_pool_teoria(
    snapshot: dict[str, Any],
    fuentes: tuple[str, ...] = FUENTES_OFICIALES_LIMPIAS,
) -> dict[str, Any]:
    """Filtra y deduplica candidatas de teoria TAI por bloque."""
    fuentes_set = set(fuentes)
    por_bloque: dict[str, list[dict[str, Any]]] = {b: [] for b in BLOQUES_ORDEN}
    descartadas: Counter[str] = Counter()
    vistos_id: set[str] = set()
    vistos_study_key: set[str] = set()
    vistos_huella: set[str] = set()
    duplicados: list[dict[str, str]] = []

    for bloque in BLOQUES_ORDEN:
        filas = snapshot["preguntas_por_bloque"].get(bloque) or []
        candidatas = [q for q in filas if str(q.get("exam") or "") in fuentes_set]
        candidatas.sort(key=lambda q: _clave_orden_fuente(bloque, q))
        for q in candidatas:
            ok, motivo = es_pregunta_elegible(q)
            if not ok:
                descartadas[motivo or "desconocido"] += 1
                continue
            qid = str(q["id"])
            sk = str(q.get("studyKey") or "").strip()
            huella = huella_enunciado_opciones(q)

            if qid in vistos_id:
                descartadas["duplicado_id"] += 1
                duplicados.append({"id": qid, "motivo": "id"})
                continue
            if sk and sk in vistos_study_key:
                descartadas["duplicado_studyKey"] += 1
                duplicados.append({"id": qid, "motivo": "studyKey"})
                continue
            if huella in vistos_huella:
                descartadas["duplicado_huella"] += 1
                duplicados.append({"id": qid, "motivo": "huella"})
                continue

            vistos_id.add(qid)
            if sk:
                vistos_study_key.add(sk)
            vistos_huella.add(huella)
            por_bloque[bloque].append(
                {
                    "id": qid,
                    "bloque": bloque,
                    "tema": str(q.get("t") or ""),
                    "exam": str(q.get("exam") or ""),
                    "examOrder": q.get("examOrder"),
                    "fuente": str(q.get("f") or ""),
                    "year": q.get("year"),
                    "keyState": str(q.get("keyState") or ""),
                    "proof": str(q.get("proof") or ""),
                    "studyKey": sk or None,
                    "reference": q.get("reference"),
                    "pdfSection": q.get("pdfSection"),
                    "huella": huella,
                    "hash": hash_item(q, bloque),
                }
            )

    return {
        "fuentes": list(fuentes),
        "por_bloque": por_bloque,
        "descartadas": dict(sorted(descartadas.items())),
        "duplicados": duplicados,
    }


def seleccionar_formularios_ab(
    pool_por_bloque: dict[str, list[dict[str, Any]]],
    cuotas: dict[str, int] = CUOTAS_TAI,
) -> dict[str, list[dict[str, Any]]]:
    """Reparte de forma determinista el pool en Form A y Form B respetando cuotas.

    Dentro de cada bloque equilibra la procedencia por convocatoria (``exam``)
    y tema (``tema``) alternando la asignacion con paridad acumulada global,
    garantizando cero solape y cuotas exactas.
    """
    form_a: list[dict[str, Any]] = []
    form_b: list[dict[str, Any]] = []

    # Paridad global por convocatoria para equilibrar el total 40/40 entre A y B
    # incluso cuando algun bloque tiene numero impar de preguntas de un examen.
    total_exam_a: Counter[str] = Counter()
    total_exam_b: Counter[str] = Counter()

    for bloque in BLOQUES_ORDEN:
        cuota = cuotas[bloque]
        items = list(pool_por_bloque.get(bloque) or [])
        necesarias = cuota * 2
        if len(items) < necesarias:
            raise ValueError(
                f"Pool insuficiente en bloque {bloque}: disponibles={len(items)}, "
                f"necesarias={necesarias} ({cuota}x2)."
            )

        # Agrupamos por (exam, tema) en orden canonico y repartimos alternando.
        items.sort(
            key=lambda it: (
                it["exam"],
                it["tema"],
                it["examOrder"] if isinstance(it["examOrder"], int) else 999999,
                it["id"],
            )
        )

        bloque_a: list[dict[str, Any]] = []
        bloque_b: list[dict[str, Any]] = []
        exam_a: Counter[str] = Counter()
        exam_b: Counter[str] = Counter()
        tema_a: Counter[str] = Counter()
        tema_b: Counter[str] = Counter()

        for it in items:
            if len(bloque_a) >= cuota and len(bloque_b) >= cuota:
                break
            ex = it["exam"]
            tm = it["tema"]
            if len(bloque_a) >= cuota:
                destino = "B"
            elif len(bloque_b) >= cuota:
                destino = "A"
            else:
                # Prioriza equilibrio por (bloque, exam, tema), luego (bloque, exam),
                # luego equilibrio global por exam y finalmente tamano actual del bloque.
                score_a = (
                    tema_a[tm],
                    exam_a[ex],
                    total_exam_a[ex],
                    len(bloque_a),
                )
                score_b = (
                    tema_b[tm],
                    exam_b[ex],
                    total_exam_b[ex],
                    len(bloque_b),
                )
                destino = "A" if score_a <= score_b else "B"

            if destino == "A":
                bloque_a.append(it)
                exam_a[ex] += 1
                tema_a[tm] += 1
                total_exam_a[ex] += 1
            else:
                bloque_b.append(it)
                exam_b[ex] += 1
                tema_b[tm] += 1
                total_exam_b[ex] += 1

        # Orden canonico dentro de cada bloque del formulario
        clave_final = lambda it: (
            BLOQUES_ORDEN.index(it["bloque"]),
            it["tema"],
            it["exam"],
            it["examOrder"] if isinstance(it["examOrder"], int) else 999999,
            it["id"],
        )
        bloque_a.sort(key=clave_final)
        bloque_b.sort(key=clave_final)
        form_a.extend(bloque_a)
        form_b.extend(bloque_b)

    return {"A": form_a, "B": form_b}


def _resumen_formulario(
    form_id: str,
    etiqueta: str,
    items: list[dict[str, Any]],
) -> dict[str, Any]:
    preguntas = []
    for idx, it in enumerate(items, start=1):
        preguntas.append(
            {
                "orden": idx,
                "id": it["id"],
                "bloque": it["bloque"],
                "tema": it["tema"],
                "exam": it["exam"],
                "examOrder": it["examOrder"],
                "fuente": it["fuente"],
                "year": it["year"],
                "keyState": it["keyState"],
                "studyKey": it["studyKey"],
                "huella": it["huella"],
                "hash": it["hash"],
            }
        )
    cuotas_reales = {
        b: sum(1 for p in preguntas if p["bloque"] == b) for b in BLOQUES_ORDEN
    }
    por_exam = dict(sorted(Counter(p["exam"] for p in preguntas).items()))
    temas_distintos = len({p["tema"] for p in preguntas if p["tema"]})
    con_reference = sum(1 for it in items if it.get("reference"))
    con_pdf_section = sum(1 for it in items if it.get("pdfSection"))
    ids = [p["id"] for p in preguntas]
    cuerpo_hash = {
        "id": form_id,
        "matrixVersion": MATRIX_VERSION,
        "ids": ids,
        "hashes": [p["hash"] for p in preguntas],
    }
    return {
        "id": form_id,
        "etiqueta": etiqueta,
        "estado": "parcial_solo_teoria_80",
        "total_teoria": len(preguntas),
        "reservas_teoria": 0,
        "cuotas_por_bloque": cuotas_reales,
        "distribucion_por_exam": por_exam,
        "temas_distintos": temas_distintos,
        "trazabilidad": {
            "con_reference": con_reference,
            "con_pdfSection": con_pdf_section,
        },
        "hash": hash_json_canonico(cuerpo_hash),
        "ids": ids,
        "preguntas": preguntas,
    }


def auditar_disponibilidad(snapshot: dict[str, Any]) -> dict[str, Any]:
    """Audita bancos de teoria TAI y supuestos cerrados disponibles en el snapshot."""
    exams_interes = (
        set(FUENTES_OFICIALES_LIMPIAS)
        | set(FUENTES_CANDIDATAS_BLOQUEADAS)
        | set(FUENTES_DUPLICADAS_MODELO_B)
    )
    teoria_por_exam: dict[str, dict[str, Any]] = {}
    for ex in sorted(exams_interes):
        teoria_por_exam[ex] = {
            "total": 0,
            "definitiva": 0,
            "por_bloque": {b: 0 for b in BLOQUES_ORDEN},
        }
    practica_propia_bloques = {b: 0 for b in BLOQUES_ORDEN}

    for bloque in BLOQUES_ORDEN:
        for q in snapshot["preguntas_por_bloque"].get(bloque) or []:
            ex = str(q.get("exam") or "")
            if ex in teoria_por_exam:
                teoria_por_exam[ex]["total"] += 1
                teoria_por_exam[ex]["por_bloque"][bloque] += 1
                if q.get("keyState") == "definitiva":
                    teoria_por_exam[ex]["definitiva"] += 1
            if q.get("proof") == "practica" or str(q.get("id") or "").startswith("practica-"):
                practica_propia_bloques[bloque] += 1

    casos_index = {str(c.get("id") or ""): c for c in snapshot.get("casos") or []}
    supuestos: dict[str, list[dict[str, Any]]] = {}
    for grupo, ids_ref in SUPUESTOS_TAI_REFERENCIA.items():
        lista = []
        for cid in ids_ref:
            c = casos_index.get(cid)
            if not c:
                lista.append({"id": cid, "presente": False})
                continue
            qs = c.get("questions") or []
            ks = dict(sorted(Counter(str(q.get("keyState") or "") for q in qs).items()))
            lista.append(
                {
                    "id": cid,
                    "presente": True,
                    "track": c.get("track"),
                    "preguntas": len(qs),
                    "keyStates": ks,
                    "cumple_20_mas_5": len(qs) >= (TITULARES_OBJETIVO_SUPUESTO + RESERVA_OBJETIVO_SUPUESTO),
                }
            )
        supuestos[grupo] = lista

    return {
        "teoria_examenes": teoria_por_exam,
        "practica_propia_teoria": {
            "total": sum(practica_propia_bloques.values()),
            "por_bloque": practica_propia_bloques,
        },
        "supuestos": supuestos,
    }


def auditar_paridad_web_app(
    web_snapshot: dict[str, Any],
    app_snapshot: dict[str, Any] | None,
    ids_seleccionados: list[str],
) -> dict[str, Any]:
    """Compara los IDs seleccionados entre publicacion/web y app/estudio-datos."""
    if app_snapshot is None:
        return {"comprobado": False, "motivo": "app_dir_no_disponible"}

    def _indexar(snap: dict[str, Any]) -> dict[str, tuple[str, dict[str, Any]]]:
        idx: dict[str, tuple[str, dict[str, Any]]] = {}
        for b in BLOQUES_ORDEN:
            for q in snap["preguntas_por_bloque"].get(b) or []:
                qid = str(q.get("id") or "")
                if qid:
                    idx[qid] = (b, q)
        return idx

    web_idx = _indexar(web_snapshot)
    app_idx = _indexar(app_snapshot)
    faltan_en_app = [qid for qid in ids_seleccionados if qid not in app_idx]
    dif_estructurales = []
    dif_texto_bruto = []
    for qid in ids_seleccionados:
        if qid not in web_idx or qid not in app_idx:
            continue
        wb, wq = web_idx[qid]
        ab, aq = app_idx[qid]
        if (
            wb != ab
            or wq.get("t") != aq.get("t")
            or wq.get("c") != aq.get("c")
            or wq.get("exam") != aq.get("exam")
            or huella_enunciado_opciones(wq) != huella_enunciado_opciones(aq)
        ):
            dif_estructurales.append(qid)
        elif wq.get("e") != aq.get("e") or wq.get("o") != aq.get("o"):
            dif_texto_bruto.append(qid)

    return {
        "comprobado": True,
        "web_built": web_snapshot.get("built"),
        "app_built": app_snapshot.get("built"),
        "ids_verificados": len(ids_seleccionados),
        "faltan_en_app": faltan_en_app,
        "diferencias_estructurales_o_huella": dif_estructurales,
        "diferencias_solo_espaciado_puntuacion": dif_texto_bruto,
        "paridad_canonica_ok": (not faltan_en_app and not dif_estructurales),
    }


def auditar_manifiesto(
    manifiesto: dict[str, Any],
    disponibilidad: dict[str, Any] | None = None,
    paridad: dict[str, Any] | None = None,
) -> dict[str, Any]:
    """Audita cuotas, solapes, disponibilidad y huecos de un manifiesto A/B."""
    forms = manifiesto["formularios"]
    fa = forms["A"]
    fb = forms["B"]

    ids_a = [p["id"] for p in fa["preguntas"]]
    ids_b = [p["id"] for p in fb["preguntas"]]
    sk_a = {p["studyKey"] for p in fa["preguntas"] if p.get("studyKey")}
    sk_b = {p["studyKey"] for p in fb["preguntas"] if p.get("studyKey")}
    huellas_a = [p["huella"] for p in fa["preguntas"]]
    huellas_b = [p["huella"] for p in fb["preguntas"]]

    solape_ids = sorted(set(ids_a) & set(ids_b))
    solape_study_keys = sorted(sk_a & sk_b)
    solape_huellas = sorted(set(huellas_a) & set(huellas_b))
    duplicados_internos = {
        "A_ids": len(ids_a) - len(set(ids_a)),
        "B_ids": len(ids_b) - len(set(ids_b)),
        "A_huellas": len(huellas_a) - len(set(huellas_a)),
        "B_huellas": len(huellas_b) - len(set(huellas_b)),
    }

    cuotas_ok = (
        fa["cuotas_por_bloque"] == CUOTAS_TAI
        and fb["cuotas_por_bloque"] == CUOTAS_TAI
        and fa["total_teoria"] == sum(CUOTAS_TAI.values())
        and fb["total_teoria"] == sum(CUOTAS_TAI.values())
    )
    cero_solape_ok = (
        not solape_ids
        and not solape_study_keys
        and not solape_huellas
        and all(v == 0 for v in duplicados_internos.values())
    )

    huecos = [
        {
            "codigo": "teoria_80_mas_5_pendiente",
            "estado": "pendiente",
            "detalle": (
                f"Faltan {RESERVA_OBJETIVO_TEORIA * 2} preguntas oficiales definitivas limpias "
                f"({RESERVA_OBJETIVO_TEORIA} de reserva por formulario) para pasar de 80 a 80+5; "
                "acid-tai-li-2025-ext aporta 80 definitivas pero sigue en terceros_sin_licencia_clara "
                "en politica_publica.json."
            ),
        },
        {
            "codigo": "supuestos_20_mas_5_pendiente",
            "estado": "pendiente",
            "detalle": (
                "Ningun supuesto oficial ni propio tiene 25 preguntas (20+5 reserva); "
                "faltan 20 preguntas de reserva (5 por cada uno de los 4 supuestos A/B x 2 itinerarios)."
            ),
        },
        {
            "codigo": "supuestos_formato_2026_ii_iii_iv",
            "estado": "pendiente",
            "detalle": (
                "Ningun supuesto oficial definitivo 2024-2026 cubre el formato mixto II+III / II+IV; "
                "los propios practica-2026-ii-* requieren segunda revision (14 ampliacion en Form B) "
                "y tai-li-2024-p2-s2 tiene 1 item cotejada_fuente."
            ),
        },
        {
            "codigo": "trazabilidad_y_segunda_revision",
            "estado": "pendiente",
            "detalle": (
                "Cobertura parcial de reference y pdfSection en teoria (esp. tai-li-2024-modelo-a) "
                "y ausencia de acta de segunda revision y pilotaje psicometrico (equivalencia solo estructural)."
            ),
        },
    ]

    resultado: dict[str, Any] = {
        "valido_teoria_80": cuotas_ok and cero_solape_ok,
        "cuotas_objetivo": CUOTAS_TAI,
        "cuotas_ok": cuotas_ok,
        "cuotas_A": fa["cuotas_por_bloque"],
        "cuotas_B": fb["cuotas_por_bloque"],
        "distribucion_exam_A": fa["distribucion_por_exam"],
        "distribucion_exam_B": fb["distribucion_por_exam"],
        "temas_distintos": {
            "A": fa["temas_distintos"],
            "B": fb["temas_distintos"],
        },
        "cero_solape_ok": cero_solape_ok,
        "solapes": {
            "ids": len(solape_ids),
            "studyKeys": len(solape_study_keys),
            "huellas": len(solape_huellas),
            "duplicados_internos": duplicados_internos,
        },
        "formato_actual": "80_teoria_sin_reservas_sin_supuesto",
        "formato_objetivo": "80+5_teoria_y_20+5_supuesto_ii_iii_iv",
        "huecos": huecos,
    }
    if disponibilidad is not None:
        resultado["disponibilidad"] = disponibilidad
    if paridad is not None:
        resultado["paridad_web_app"] = paridad
    return resultado


def construir_manifiesto(
    web_dir: Path = DEFAULT_WEB_DIR,
    app_dir: Path | None = DEFAULT_APP_DIR,
    fuentes: tuple[str, ...] = FUENTES_OFICIALES_LIMPIAS,
) -> dict[str, Any]:
    """Construye el manifiesto determinista completo y su auditoria."""
    web_snap = cargar_snapshot(web_dir)
    app_snap = cargar_snapshot(app_dir) if (app_dir and (app_dir / "indice.json").is_file()) else None

    pool = extraer_pool_teoria(web_snap, fuentes=fuentes)
    seleccion = seleccionar_formularios_ab(pool["por_bloque"], cuotas=CUOTAS_TAI)

    form_a = _resumen_formulario("tai-2026-a", "Simulacro TAI A (Teoria 80)", seleccion["A"])
    form_b = _resumen_formulario("tai-2026-b", "Simulacro TAI B (Teoria 80)", seleccion["B"])

    disponibilidad = auditar_disponibilidad(web_snap)
    paridad = auditar_paridad_web_app(web_snap, app_snap, form_a["ids"] + form_b["ids"])

    base_determinista = {
        "schemaVersion": SCHEMA_VERSION,
        "matrixVersion": MATRIX_VERSION,
        "fuentes_usadas": list(fuentes),
        "cuotas_objetivo": CUOTAS_TAI,
        "formularios": {"A": form_a, "B": form_b},
    }
    manifiesto_hash = hash_json_canonico(
        {
            "matrixVersion": MATRIX_VERSION,
            "form_a_hash": form_a["hash"],
            "form_b_hash": form_b["hash"],
        }
    )

    manifiesto: dict[str, Any] = {
        **base_determinista,
        "generado_utc": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "manifiesto_hash": manifiesto_hash,
        "datos_origen": {
            "web_dir": str(web_dir),
            "web_built": web_snap.get("built"),
            "web_bloques": web_snap.get("archivos_bloques"),
            "app_dir": str(app_dir) if app_snap else None,
            "app_built": app_snap.get("built") if app_snap else None,
        },
        "pool_auditoria": {
            "disponibles_por_bloque": {b: len(pool["por_bloque"][b]) for b in BLOQUES_ORDEN},
            "descartadas": pool["descartadas"],
            "duplicados_filtrados": len(pool["duplicados"]),
        },
    }
    manifiesto["auditoria"] = auditar_manifiesto(
        manifiesto,
        disponibilidad=disponibilidad,
        paridad=paridad,
    )
    return manifiesto


def formatear_resumen_texto(manifiesto: dict[str, Any]) -> str:
    """Devuelve un resumen legible en texto plano para terminal."""
    aud = manifiesto["auditoria"]
    fa = manifiesto["formularios"]["A"]
    fb = manifiesto["formularios"]["B"]
    lineas = [
        f"Simulacros TAI comparables A/B ({manifiesto['matrixVersion']})",
        f"Hash manifiesto: {manifiesto['manifiesto_hash']}",
        f"Fuentes usadas: {', '.join(manifiesto['fuentes_usadas'])}",
        f"Valido teoria 80: {'SI' if aud['valido_teoria_80'] else 'NO'} "
        f"(cuotas_ok={aud['cuotas_ok']}, cero_solape_ok={aud['cero_solape_ok']})",
        f"  Form A ({fa['id']}): total={fa['total_teoria']} cuotas={fa['cuotas_por_bloque']} "
        f"exams={fa['distribucion_por_exam']} temas={fa['temas_distintos']} hash={fa['hash'][:12]}",
        f"  Form B ({fb['id']}): total={fb['total_teoria']} cuotas={fb['cuotas_por_bloque']} "
        f"exams={fb['distribucion_por_exam']} temas={fb['temas_distintos']} hash={fb['hash'][:12]}",
        f"Solapes A/B: ids={aud['solapes']['ids']}, studyKeys={aud['solapes']['studyKeys']}, "
        f"huellas={aud['solapes']['huellas']}",
    ]
    paridad = aud.get("paridad_web_app") or {}
    if paridad.get("comprobado"):
        lineas.append(
            f"Paridad web/app: ok={paridad['paridad_canonica_ok']} "
            f"(faltan={len(paridad['faltan_en_app'])}, "
            f"dif_estructural={len(paridad['diferencias_estructurales_o_huella'])}, "
            f"dif_puntuacion={len(paridad['diferencias_solo_espaciado_puntuacion'])})"
        )
    lineas.append("Huecos pendientes:")
    for h in aud["huecos"]:
        lineas.append(f"  - [{h['codigo']}] {h['detalle']}")
    return "\n".join(lineas)


def _escribir_json(path: Path, data: Any) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(data, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(
        description="Genera y audita el manifiesto determinista de simulacros TAI A/B."
    )
    sub = parser.add_subparsers(dest="cmd", required=True)

    def _add_common(p: argparse.ArgumentParser) -> None:
        p.add_argument("--web-dir", type=Path, default=DEFAULT_WEB_DIR)
        p.add_argument("--app-dir", type=Path, default=DEFAULT_APP_DIR)
        p.add_argument(
            "--fuentes",
            nargs="+",
            default=list(FUENTES_OFICIALES_LIMPIAS),
            help="IDs de examenes oficiales fuente (por defecto 2025-A y 2024-A).",
        )
        p.add_argument("--json", action="store_true", help="Imprimir salida en JSON.")
        p.add_argument("--out", type=Path, default=None, help="Ruta JSON de salida.")

    p_gen = sub.add_parser("generar", help="Genera el manifiesto JSON de simulacros A/B.")
    _add_common(p_gen)

    p_res = sub.add_parser("resumen", help="Audita cuotas, solapes, disponibilidad y huecos.")
    _add_common(p_res)
    p_res.add_argument(
        "--manifiesto",
        type=Path,
        default=None,
        help="Audita un manifiesto JSON ya generado en lugar de reconstruirlo.",
    )

    args = parser.parse_args(argv)
    fuentes = tuple(args.fuentes)

    if args.cmd == "generar":
        manifiesto = construir_manifiesto(
            web_dir=args.web_dir,
            app_dir=args.app_dir,
            fuentes=fuentes,
        )
        destino = args.out or DEFAULT_OUT
        _escribir_json(destino, manifiesto)
        if args.json:
            print(json.dumps(manifiesto, ensure_ascii=False, indent=2))
        else:
            print(f"Manifiesto escrito en: {destino}")
            print(formatear_resumen_texto(manifiesto))
        return 0

    # cmd == "resumen"
    if args.manifiesto is not None:
        manifiesto = _leer_json(args.manifiesto)
        web_snap = cargar_snapshot(args.web_dir) if (args.web_dir / "indice.json").is_file() else None
        app_snap = cargar_snapshot(args.app_dir) if (args.app_dir / "indice.json").is_file() else None
        disp = auditar_disponibilidad(web_snap) if web_snap else manifiesto.get("auditoria", {}).get("disponibilidad")
        ids_sel = (
            manifiesto["formularios"]["A"]["ids"] + manifiesto["formularios"]["B"]["ids"]
        )
        par = (
            auditar_paridad_web_app(web_snap, app_snap, ids_sel)
            if web_snap
            else manifiesto.get("auditoria", {}).get("paridad_web_app")
        )
        manifiesto["auditoria"] = auditar_manifiesto(
            manifiesto,
            disponibilidad=disp,
            paridad=par,
        )
    else:
        manifiesto = construir_manifiesto(
            web_dir=args.web_dir,
            app_dir=args.app_dir,
            fuentes=fuentes,
        )

    resumen_payload = {
        "matrixVersion": manifiesto["matrixVersion"],
        "manifiesto_hash": manifiesto["manifiesto_hash"],
        "fuentes_usadas": manifiesto["fuentes_usadas"],
        "datos_origen": manifiesto.get("datos_origen"),
        "auditoria": manifiesto["auditoria"],
    }
    if args.out is not None:
        _escribir_json(args.out, resumen_payload)
    if args.json:
        print(json.dumps(resumen_payload, ensure_ascii=False, indent=2))
    else:
        print(formatear_resumen_texto(manifiesto))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
