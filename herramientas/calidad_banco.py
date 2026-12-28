"""Auditoria de calidad y derechos del banco de estudio de Testario/Opofuente.

Herramienta de solo lectura (stdlib de Python 3.12). No modifica datos ni la app.
Calcula metricas de cobertura, claves/explicaciones, familias de politica publica,
subconjunto comercial limpio, duplicados exactos e incoherencias.

Uso:
    python herramientas/calidad_banco.py resumen --json
    python herramientas/calidad_banco.py resumen --out ruta/salida.json
"""

from __future__ import annotations

import argparse
from collections import Counter, defaultdict
from datetime import datetime, timezone
import json
from pathlib import Path
import re
import sys
import unicodedata
from typing import Any

ROOT = Path(__file__).resolve().parents[1]
DEFAULT_DATOS_DIR = ROOT / "publicacion" / "web" / "estudio-datos"
DEFAULT_APP_DIR = ROOT / "app" / "estudio-datos"
DEFAULT_POLITICA = ROOT / "herramientas" / "politica_publica.json"

MUESTRA_MAX = 15

# Familias cuya licencia en casos/supuestos es CC BY-NC-SA 4.0 (no comercial).
FAMILIAS_CASOS_NC = {"haddouche"}

# Grupos comerciales canonicos para informes y subconjuntos.
GRUPO_PROPIO = "propio"
GRUPO_OFICIAL = "oficial_publico"
GRUPO_ABIERTA_COMERCIAL = "abierta_con_atribucion_mit"
GRUPO_NC_SA = "cc_by_nc_sa_4_0"
GRUPO_TERCEROS = "terceros_sin_licencia_clara"
GRUPO_DESCONOCIDO = "desconocido"

GRUPOS_COMERCIAL_LIMPIO = (GRUPO_PROPIO, GRUPO_OFICIAL, GRUPO_ABIERTA_COMERCIAL)
GRUPOS_COMERCIAL_ESTRICTO = (GRUPO_PROPIO, GRUPO_OFICIAL)


def _norm_busqueda(texto: Any) -> str:
    text = unicodedata.normalize("NFKD", str(texto or "").casefold())
    text = "".join(ch for ch in text if not unicodedata.combining(ch))
    return " ".join(text.replace("_", " ").replace("-", " ").split())


def _norm_clave_dup(texto: Any) -> str:
    text = unicodedata.normalize("NFKD", str(texto or "").casefold())
    text = "".join(ch for ch in text if not unicodedata.combining(ch))
    return " ".join(re.findall(r"\w+", text))


def _leer_json(path: Path) -> Any:
    return json.loads(path.read_text(encoding="utf-8-sig"))


def cargar_politica(path: Path = DEFAULT_POLITICA) -> dict[str, Any]:
    """Carga y compila herramientas/politica_publica.json sin mutar el fichero."""
    politica = _leer_json(path)
    familias = politica.get("familias") or []
    if not familias:
        raise ValueError("La politica publica no declara familias.")
    vistos: set[str] = set()
    for familia in familias:
        for campo in ("id", "licencia", "estado", "publicar_en_build_publico"):
            if campo not in familia:
                raise ValueError(f"Familia sin campo '{campo}': {familia.get('id')}")
        fid = familia["id"]
        if fid in vistos:
            raise ValueError(f"Familia duplicada en politica publica: {fid}")
        vistos.add(fid)
        explicitas = familia.get("clausulas")
        clausulas = explicitas or [familia]
        compiladas = []
        for clausula in clausulas:
            compiladas.append({
                **clausula,
                "_modo": "and" if explicitas else "or",
                "_patrones_texto": [re.compile(p) for p in (clausula.get("patrones_texto") or [])],
                "_patrones_f": [re.compile(p) for p in (clausula.get("patrones_f") or [])],
            })
        familia["_clausulas"] = compiladas
    return politica


def _campos_item(item: dict[str, Any]) -> dict[str, Any]:
    return {
        "id": str(item.get("id") or ""),
        "exam": str(item.get("exam") or ""),
        "f": _norm_busqueda(item.get("f")),
        "texto": _norm_busqueda(
            " ".join(str(item.get(k) or "") for k in ("f", "title", "category", "caseSource", "provenance"))
        ),
        "proof": item.get("proof"),
        "collectionAuthor": item.get("collectionAuthor"),
    }


def _clausula_casa(clausula: dict[str, Any], campos: dict[str, Any]) -> bool:
    grupos: dict[str, bool] = {}
    if clausula.get("prefijos_id"):
        grupos["prefijos_id"] = campos["id"].lower().startswith(
            tuple(p.lower() for p in clausula["prefijos_id"])
        )
    if clausula.get("ids_exactos"):
        grupos["ids_exactos"] = campos["id"] in clausula["ids_exactos"]
    if clausula.get("prefijos_exam"):
        grupos["prefijos_exam"] = campos["exam"].lower().startswith(
            tuple(p.lower() for p in clausula["prefijos_exam"])
        )
    if clausula.get("exam_presente"):
        grupos["exam_presente"] = bool(campos["exam"])
    if clausula.get("collection_author"):
        grupos["collection_author"] = campos["collectionAuthor"] in clausula["collection_author"]
    if clausula.get("proofs"):
        grupos["proofs"] = campos["proof"] in clausula["proofs"]
    if clausula.get("_patrones_texto"):
        grupos["patrones_texto"] = any(p.search(campos["texto"]) for p in clausula["_patrones_texto"])
    if clausula.get("_patrones_f"):
        grupos["patrones_f"] = any(p.search(campos["f"]) for p in clausula["_patrones_f"])
    if not grupos:
        return False
    return any(grupos.values()) if clausula["_modo"] == "or" else all(grupos.values())


def familia_de(item: dict[str, Any], politica: dict[str, Any]) -> dict[str, Any] | None:
    """Primera familia de politica_publica.json que casa con el item, o None."""
    campos = _campos_item(item)
    for familia in politica["familias"]:
        if any(_clausula_casa(clausula, campos) for clausula in familia["_clausulas"]):
            return familia
    return None


def familia_caso(case: dict[str, Any], politica: dict[str, Any]) -> dict[str, Any] | None:
    """Familia de un supuesto: manda collectionAuthor unico en sus preguntas."""
    autores = {q.get("collectionAuthor") for q in (case.get("questions") or []) if q.get("collectionAuthor")}
    if len(autores) == 1:
        autor = next(iter(autores))
        for familia in politica["familias"]:
            if familia["id"] == autor:
                return familia
    return familia_de(case, politica)


def grupo_comercial(familia: dict[str, Any] | None, *, es_caso: bool = False) -> str:
    """Mapea una familia a un grupo comercial explicito."""
    if familia is None:
        return GRUPO_DESCONOCIDO
    fid = familia["id"]
    lic = familia.get("licencia")
    if es_caso and fid in FAMILIAS_CASOS_NC:
        return GRUPO_NC_SA
    if lic == "propio":
        return GRUPO_PROPIO
    if lic == "oficial_publico":
        return GRUPO_OFICIAL
    if lic == "licencia_abierta_con_atribucion":
        return GRUPO_ABIERTA_COMERCIAL
    if lic == "terceros_sin_licencia_clara":
        return GRUPO_TERCEROS
    return GRUPO_DESCONOCIDO


def clave_valida(c: Any) -> bool:
    return type(c) is int and 0 <= c < 4


def explicacion_valida(x: Any) -> bool:
    return isinstance(x, str) and bool(x.strip())


def opciones_validas(q: dict[str, Any]) -> bool:
    opts = q.get("o")
    if not isinstance(opts, list) or len(opts) != 4:
        return False
    if not all(isinstance(o, str) and o.strip() for o in opts):
        return False
    normed = {_norm_clave_dup(o) or o.strip() for o in opts}
    return len(normed) == 4


def programa_de_tema(topic: str | None) -> str:
    t = str(topic or "").strip().lower()
    if not t:
        return "sin_tema"
    if re.match(r"^b[1-4](?:-|$)", t):
        return "tai"
    if re.match(r"^g[1-4](?:-|$)", t):
        return "gsi"
    if t.startswith("cyl"):
        return "cyl"
    return "otros"


def _firma_muestra(q: dict[str, Any], bloque: str, familia_id: str, grupo: str) -> dict[str, Any]:
    return {
        "id": q.get("id"),
        "bloque": bloque,
        "tema": q.get("t") or q.get("theory"),
        "familia": familia_id,
        "grupo": grupo,
        "proof": q.get("proof"),
        "keyState": q.get("keyState"),
        "f": str(q.get("f") or "")[:80],
        "exam": q.get("exam"),
    }


def _clasificar_examen(ex: dict[str, Any], politica: dict[str, Any]) -> dict[str, Any] | None:
    item = {
        "id": ex.get("id"),
        "exam": ex.get("id"),
        "f": ex.get("organizer") or "",
        "title": ex.get("title") or "",
        "proof": ex.get("keyStatus"),
    }
    return familia_de(item, politica)


def _resumir_app_dir(app_dir: Path, pub_indice: dict[str, Any]) -> dict[str, Any]:
    if not app_dir.is_dir():
        return {"presente": False, "ruta": str(app_dir)}
    app_idx_path = app_dir / "indice.json"
    if not app_idx_path.is_file():
        return {"presente": True, "indice_presente": False, "ruta": str(app_dir)}
    app_idx = _leer_json(app_idx_path)
    app_blocks = {b["id"]: b for b in (app_idx.get("blocks") or [])}
    pub_blocks = {b["id"]: b for b in (pub_indice.get("blocks") or [])}

    campos_extra_preguntas: set[str] = set()
    preguntas_app = 0
    for b in app_idx.get("blocks") or []:
        bfile = app_dir / b["file"]
        if not bfile.is_file():
            continue
        rows = _leer_json(bfile)
        if isinstance(rows, list):
            preguntas_app += len(rows)
            for row in rows[:200]:
                if isinstance(row, dict):
                    campos_extra_preguntas.update(row.keys())

    campos_pub: set[str] = set()
    pub_root = Path(pub_indice.get("_dir", ""))
    for b in pub_indice.get("blocks") or []:
        bfile = pub_root / b["file"]
        if not bfile.is_file():
            continue
        rows = _leer_json(bfile)
        if isinstance(rows, list):
            for row in rows[:200]:
                if isinstance(row, dict):
                    campos_pub.update(row.keys())

    diferencias_bloques = []
    for bid in sorted(set(app_blocks) | set(pub_blocks)):
        ab = app_blocks.get(bid) or {}
        pb = pub_blocks.get(bid) or {}
        if ab.get("playable") != pb.get("playable") or ab.get("explained") != pb.get("explained"):
            diferencias_bloques.append({
                "bloque": bid,
                "app_playable": ab.get("playable"),
                "pub_playable": pb.get("playable"),
                "app_explained": ab.get("explained"),
                "pub_explained": pb.get("explained"),
            })

    return {
        "presente": True,
        "indice_presente": True,
        "ruta": str(app_dir),
        "built_app": app_idx.get("built"),
        "built_publicacion": pub_indice.get("built"),
        "preguntas_en_bloques_app": preguntas_app,
        "casos_app": len(app_idx.get("cases") or []),
        "casos_abiertos_app": len(app_idx.get("openCases") or []),
        "counts_app": app_idx.get("counts"),
        "campos_muestra_solo_en_app": sorted(campos_extra_preguntas - campos_pub),
        "diferencias_indice_bloques": diferencias_bloques,
    }


def _dict_ordenado(counter: Counter[str]) -> dict[str, int]:
    return dict(sorted(counter.items(), key=lambda kv: (-kv[1], kv[0])))


def generar_resumen(
    datos_dir: Path = DEFAULT_DATOS_DIR,
    politica_path: Path = DEFAULT_POLITICA,
    app_dir: Path | None = DEFAULT_APP_DIR,
) -> dict[str, Any]:
    """Ejecuta la auditoria completa en modo solo lectura."""
    politica = cargar_politica(politica_path)
    indice_path = datos_dir / "indice.json"
    if not indice_path.is_file():
        raise FileNotFoundError(f"No se encuentra {indice_path}")
    indice = _leer_json(indice_path)

    creditos = None
    creditos_path = datos_dir / (indice.get("creditosFile") or "creditos.json")
    if creditos_path.is_file():
        creditos = _leer_json(creditos_path)

    # Contadores globales de preguntas de bloque
    total_preguntas = 0
    con_clave = 0
    con_explicacion = 0
    con_ambas = 0
    solo_clave = 0
    solo_explicacion = 0
    sin_ninguna = 0
    con_opciones_validas = 0

    por_key_state: Counter[str] = Counter()
    por_proof: Counter[str] = Counter()
    por_bloque: Counter[str] = Counter()
    por_programa: Counter[str] = Counter()
    por_tema: Counter[str] = Counter()

    por_familia: Counter[str] = Counter()
    por_grupo: Counter[str] = Counter()
    por_grupo_programa: dict[str, Counter[str]] = defaultdict(Counter)
    por_grupo_calidad: dict[str, Counter[str]] = defaultdict(Counter)
    familia_meta: dict[str, dict[str, Any]] = {}
    for fam in politica["familias"]:
        familia_meta[fam["id"]] = {
            "licencia": fam["licencia"],
            "estado": fam["estado"],
            "publicar_en_build_publico": bool(fam["publicar_en_build_publico"]),
            "grupo_comercial": grupo_comercial(fam, es_caso=False),
            "grupo_comercial_casos": grupo_comercial(fam, es_caso=True),
        }

    # Duplicados exactos (enunciado + opciones normalizados)
    dup_orden: dict[tuple[str, tuple[str, ...]], list[dict[str, Any]]] = defaultdict(list)
    dup_sin_orden: dict[tuple[str, tuple[str, ...]], list[dict[str, Any]]] = defaultdict(list)
    ids_vistos: dict[str, list[str]] = defaultdict(list)

    # Incoherencias
    incoherencias_conteo: Counter[str] = Counter()
    incoherencias_muestras: dict[str, list[dict[str, Any]]] = defaultdict(list)
    proof_oficial_por_familia_terceros: Counter[str] = Counter()
    keystate_oficial_por_familia_terceros: Counter[str] = Counter()
    discrepancias_indice: list[dict[str, Any]] = []

    def _registrar_incoherencia(tipo: str, muestra: dict[str, Any]) -> None:
        incoherencias_conteo[tipo] += 1
        if len(incoherencias_muestras[tipo]) < MUESTRA_MAX:
            incoherencias_muestras[tipo].append(muestra)

    for block_info in indice.get("blocks") or []:
        bid = block_info["id"]
        bpath = datos_dir / block_info["file"]
        if not bpath.is_file():
            discrepancias_indice.append({"bloque": bid, "error": f"archivo ausente: {block_info['file']}"})
            continue
        rows = _leer_json(bpath)
        if not isinstance(rows, list):
            discrepancias_indice.append({"bloque": bid, "error": "contenido no es lista"})
            continue

        b_playable = 0
        b_explained = 0

        for q in rows:
            total_preguntas += 1
            por_bloque[bid] += 1

            qid = str(q.get("id") or "")
            if qid:
                ids_vistos[qid].append(bid)

            has_key = clave_valida(q.get("c"))
            has_exp = explicacion_valida(q.get("x"))
            has_opts = opciones_validas(q)

            if has_key:
                con_clave += 1
            if has_exp:
                con_explicacion += 1
            if has_key and has_exp:
                con_ambas += 1
            elif has_key:
                solo_clave += 1
            elif has_exp:
                solo_explicacion += 1
            else:
                sin_ninguna += 1
            if has_opts:
                con_opciones_validas += 1
            if has_key and has_opts:
                b_playable += 1
            if has_exp:
                b_explained += 1

            ks = str(q.get("keyState") or "(sin_etiqueta)")
            pr = str(q.get("proof") or "(sin_etiqueta)")
            por_key_state[ks] += 1
            por_proof[pr] += 1

            tema = str(q.get("t") or q.get("theory") or "").strip()
            prog = programa_de_tema(tema)
            por_programa[prog] += 1
            por_tema[tema or "(sin_tema)"] += 1

            fam = familia_de(q, politica)
            fid = fam["id"] if fam else "(desconocida)"
            grp = grupo_comercial(fam, es_caso=False)

            por_familia[fid] += 1
            por_grupo[grp] += 1
            por_grupo_programa[grp][prog] += 1
            por_grupo_calidad[grp]["total"] += 1
            if has_key:
                por_grupo_calidad[grp]["con_clave"] += 1
            if has_exp:
                por_grupo_calidad[grp]["con_explicacion"] += 1
            if has_key and has_exp:
                por_grupo_calidad[grp]["con_ambas"] += 1
            if has_key and has_exp and has_opts:
                por_grupo_calidad[grp]["listas_para_jugar_con_explicacion"] += 1

            muestra = _firma_muestra(q, bid, fid, grp)

            if fam is None:
                _registrar_incoherencia("familias_desconocidas", muestra)
            if not has_key:
                _registrar_incoherencia("sin_clave", muestra)
            if not has_exp:
                _registrar_incoherencia("sin_explicacion", muestra)
            if not has_key and not has_exp:
                _registrar_incoherencia("sin_clave_ni_explicacion", muestra)
            if not has_opts:
                _registrar_incoherencia("opciones_invalidas", muestra)
            if not tema:
                _registrar_incoherencia("sin_tema", muestra)
            if q.get("keyState") == "sin_verificar" and has_key:
                _registrar_incoherencia("keystate_sin_verificar_con_clave", muestra)
            if grp == GRUPO_TERCEROS and q.get("proof") == "oficial":
                proof_oficial_por_familia_terceros[fid] += 1
                _registrar_incoherencia("proof_oficial_en_terceros", muestra)
            if grp == GRUPO_TERCEROS and q.get("keyState") in ("oficial_sin_etiqueta", "definitiva"):
                keystate_oficial_por_familia_terceros[fid] += 1
                _registrar_incoherencia("keystate_oficial_en_terceros", muestra)

            # Duplicados exactos
            enunc_norm = _norm_clave_dup(q.get("e"))
            opts = q.get("o") if isinstance(q.get("o"), list) else []
            opts_norm = tuple(_norm_clave_dup(o) for o in opts)
            if enunc_norm and len(opts_norm) == 4:
                info_dup = {"id": qid, "bloque": bid, "familia": fid, "grupo": grp, "con_clave": has_key}
                dup_orden[(enunc_norm, opts_norm)].append(info_dup)
                dup_sin_orden[(enunc_norm, tuple(sorted(opts_norm)))].append(info_dup)

        # Comparar con indice.json (informativo, ya que playable puede excluir sin_verificar)
        idx_playable = block_info.get("playable")
        idx_explained = block_info.get("explained")
        if idx_playable != b_playable or idx_explained != b_explained:
            discrepancias_indice.append({
                "bloque": bid,
                "filas_json": len(rows),
                "indice_playable": idx_playable,
                "calc_clave_y_opciones_validas": b_playable,
                "indice_explained": idx_explained,
                "calc_con_explicacion": b_explained,
            })

    # IDs duplicados
    ids_dup = {qid: blks for qid, blks in ids_vistos.items() if len(blks) > 1}
    incoherencias_conteo["ids_duplicados"] = len(ids_dup)
    for qid, blks in sorted(ids_dup.items())[:MUESTRA_MAX]:
        incoherencias_muestras["ids_duplicados"].append({"id": qid, "bloques": blks})

    # Estadisticas de duplicados exactos
    grupos_dup_orden = [items for items in dup_orden.values() if len(items) > 1]
    grupos_dup_sin_orden = [items for items in dup_sin_orden.values() if len(items) > 1]
    dup_en_comercial = sum(
        1 for items in grupos_dup_orden
        if any(i["grupo"] in GRUPOS_COMERCIAL_LIMPIO for i in items)
    )
    dup_entre_familias = sum(
        1 for items in grupos_dup_orden
        if len({i["familia"] for i in items}) > 1
    )
    dup_entre_grupos = sum(
        1 for items in grupos_dup_orden
        if len({i["grupo"] for i in items}) > 1
    )
    muestras_dup = []
    for items in sorted(grupos_dup_orden, key=len, reverse=True)[:10]:
        muestras_dup.append({
            "repeticiones": len(items),
            "familias": sorted({i["familia"] for i in items}),
            "grupos": sorted({i["grupo"] for i in items}),
            "ids": [i["id"] for i in items[:6]],
        })

    # Casos cerrados (supuestos tipo test)
    casos_cerrados_por_familia: Counter[str] = Counter()
    casos_cerrados_por_grupo: Counter[str] = Counter()
    preguntas_casos_por_familia: Counter[str] = Counter()
    preguntas_casos_por_grupo: Counter[str] = Counter()
    total_casos_cerrados = 0
    total_preguntas_casos = 0
    casos_sin_clave = 0
    casos_sin_explicacion = 0

    case_file_name = indice.get("caseFile")
    if case_file_name and (datos_dir / case_file_name).is_file():
        casos = _leer_json(datos_dir / case_file_name)
        for case in casos:
            total_casos_cerrados += 1
            fam_c = familia_caso(case, politica)
            fid_c = fam_c["id"] if fam_c else "(desconocida)"
            grp_c = grupo_comercial(fam_c, es_caso=True)
            casos_cerrados_por_familia[fid_c] += 1
            casos_cerrados_por_grupo[grp_c] += 1
            for q in case.get("questions") or []:
                total_preguntas_casos += 1
                if not clave_valida(q.get("c")):
                    casos_sin_clave += 1
                if not explicacion_valida(q.get("x")):
                    casos_sin_explicacion += 1
                fam_q = familia_de(q, politica) or fam_c
                fid_q = fam_q["id"] if fam_q else "(desconocida)"
                grp_q = grupo_comercial(fam_q, es_caso=True)
                preguntas_casos_por_familia[fid_q] += 1
                preguntas_casos_por_grupo[grp_q] += 1

    # Supuestos abiertos
    casos_abiertos_por_familia: Counter[str] = Counter()
    casos_abiertos_por_grupo: Counter[str] = Counter()
    total_casos_abiertos = 0
    open_file_name = indice.get("openFile")
    if open_file_name and (datos_dir / open_file_name).is_file():
        abiertos = _leer_json(datos_dir / open_file_name)
        for case in abiertos:
            total_casos_abiertos += 1
            fam_o = familia_caso(case, politica)
            fid_o = fam_o["id"] if fam_o else "(desconocida)"
            grp_o = grupo_comercial(fam_o, es_caso=True)
            casos_abiertos_por_familia[fid_o] += 1
            casos_abiertos_por_grupo[grp_o] += 1

    # Examenes
    examenes_por_familia: Counter[str] = Counter()
    examenes_por_grupo: Counter[str] = Counter()
    examenes_preguntas_por_grupo: Counter[str] = Counter()
    total_examenes = 0
    exams_file_name = indice.get("examsFile")
    if exams_file_name and (datos_dir / exams_file_name).is_file():
        examenes = _leer_json(datos_dir / exams_file_name)
        for ex in examenes:
            total_examenes += 1
            fam_e = _clasificar_examen(ex, politica)
            fid_e = fam_e["id"] if fam_e else "(desconocida)"
            grp_e = grupo_comercial(fam_e, es_caso=False)
            examenes_por_familia[fid_e] += 1
            examenes_por_grupo[grp_e] += 1
            examenes_preguntas_por_grupo[grp_e] += int(ex.get("count") or 0)

    def _sumar_grupos(grupos: tuple[str, ...]) -> dict[str, Any]:
        tot = sum(por_grupo[g] for g in grupos)
        ck = sum(por_grupo_calidad[g]["con_clave"] for g in grupos)
        cx = sum(por_grupo_calidad[g]["con_explicacion"] for g in grupos)
        ca = sum(por_grupo_calidad[g]["con_ambas"] for g in grupos)
        listas = sum(por_grupo_calidad[g]["listas_para_jugar_con_explicacion"] for g in grupos)
        prog_tot: Counter[str] = Counter()
        for g in grupos:
            prog_tot.update(por_grupo_programa[g])
        return {
            "grupos_incluidos": list(grupos),
            "preguntas_bloque": tot,
            "porcentaje_del_total": round((tot / total_preguntas * 100) if total_preguntas else 0.0, 2),
            "con_clave": ck,
            "con_explicacion": cx,
            "con_ambas": ca,
            "listas_para_jugar_con_explicacion": listas,
            "por_programa": _dict_ordenado(prog_tot),
            "casos_cerrados": sum(casos_cerrados_por_grupo[g] for g in grupos),
            "preguntas_casos_cerrados": sum(preguntas_casos_por_grupo[g] for g in grupos),
            "casos_abiertos": sum(casos_abiertos_por_grupo[g] for g in grupos),
            "examenes": sum(examenes_por_grupo[g] for g in grupos),
        }

    # Comparacion opcional con app/estudio-datos
    pub_indice_con_dir = {**indice, "_dir": str(datos_dir)}
    comparacion_app = _resumir_app_dir(app_dir, pub_indice_con_dir) if app_dir is not None else {"presente": False}

    # Politica: nota de publicacion total si existe
    familias_tabla = []
    todas_fids = sorted(
        set(por_familia)
        | set(casos_cerrados_por_familia)
        | set(casos_abiertos_por_familia)
        | set(examenes_por_familia),
        key=lambda f: (-por_familia[f], f),
    )
    for fid in todas_fids:
        meta = familia_meta.get(fid, {
            "licencia": "desconocida",
            "estado": "desconocido",
            "publicar_en_build_publico": False,
            "grupo_comercial": GRUPO_DESCONOCIDO,
            "grupo_comercial_casos": GRUPO_DESCONOCIDO,
        })
        familias_tabla.append({
            "id": fid,
            **meta,
            "preguntas": por_familia[fid],
            "casos_cerrados": casos_cerrados_por_familia[fid],
            "preguntas_casos_cerrados": preguntas_casos_por_familia[fid],
            "casos_abiertos": casos_abiertos_por_familia[fid],
            "examenes": examenes_por_familia[fid],
            "proof_oficial_en_terceros": proof_oficial_por_familia_terceros[fid],
        })

    return {
        "schema": 1,
        "generado_utc": datetime.now(timezone.utc).isoformat(timespec="seconds"),
        "fuentes": {
            "datos_dir": str(datos_dir),
            "indice_built": indice.get("built"),
            "politica_path": str(politica_path),
            "politica_version": politica.get("version"),
            "politica_nota_publicacion_total": politica.get("nota_publicacion_total"),
            "atribuciones_creditos": [
                {
                    "familia": a.get("familia"),
                    "autor": a.get("autor"),
                    "licencia_repo": a.get("licencia_repo"),
                    "licencia_casos": a.get("licencia_casos"),
                }
                for a in ((creditos or {}).get("atribuciones") or [])
            ],
        },
        "totales": {
            "preguntas_bloque": total_preguntas,
            "con_clave": con_clave,
            "con_explicacion": con_explicacion,
            "con_ambas": con_ambas,
            "solo_clave": solo_clave,
            "solo_explicacion": solo_explicacion,
            "sin_clave_ni_explicacion": sin_ninguna,
            "con_opciones_validas": con_opciones_validas,
            "casos_cerrados": total_casos_cerrados,
            "preguntas_casos_cerrados": total_preguntas_casos,
            "casos_cerrados_preguntas_sin_clave": casos_sin_clave,
            "casos_cerrados_preguntas_sin_explicacion": casos_sin_explicacion,
            "casos_abiertos": total_casos_abiertos,
            "examenes": total_examenes,
            "counts_indice": indice.get("counts"),
        },
        "estados": {
            "keyState": _dict_ordenado(por_key_state),
            "proof": _dict_ordenado(por_proof),
        },
        "distribucion": {
            "por_programa": _dict_ordenado(por_programa),
            "por_bloque": _dict_ordenado(por_bloque),
            "total_temas_distintos": len(por_tema),
            "por_tema": _dict_ordenado(por_tema),
        },
        "politica_publica": {
            "por_grupo_preguntas": _dict_ordenado(por_grupo),
            "por_grupo_casos_cerrados": _dict_ordenado(casos_cerrados_por_grupo),
            "por_grupo_preguntas_casos_cerrados": _dict_ordenado(preguntas_casos_por_grupo),
            "por_grupo_casos_abiertos": _dict_ordenado(casos_abiertos_por_grupo),
            "por_grupo_examenes": _dict_ordenado(examenes_por_grupo),
            "por_grupo_examenes_preguntas_aprox": _dict_ordenado(examenes_preguntas_por_grupo),
            "por_grupo_calidad": {g: dict(c) for g, c in sorted(por_grupo_calidad.items())},
            "por_grupo_programa": {g: _dict_ordenado(c) for g, c in sorted(por_grupo_programa.items())},
            "familias": familias_tabla,
        },
        "subconjuntos_comerciales": {
            "comercial_limpio_con_mit": _sumar_grupos(GRUPOS_COMERCIAL_LIMPIO),
            "comercial_limpio_estricto_sin_mit": _sumar_grupos(GRUPOS_COMERCIAL_ESTRICTO),
            "solo_propio": _sumar_grupos((GRUPO_PROPIO,)),
            "solo_oficial_publico": _sumar_grupos((GRUPO_OFICIAL,)),
            "excluidos_terceros_sin_licencia": _sumar_grupos((GRUPO_TERCEROS,)),
            "excluidos_cc_by_nc_sa": {
                "casos_cerrados": casos_cerrados_por_grupo[GRUPO_NC_SA],
                "preguntas_casos_cerrados": preguntas_casos_por_grupo[GRUPO_NC_SA],
                "casos_abiertos": casos_abiertos_por_grupo[GRUPO_NC_SA],
            },
            "nota": (
                "Subconjunto aproximado segun politica_publica.json y creditos.json. "
                "Excluye terceros_sin_licencia_clara y CC BY-NC-SA 4.0 (supuestos haddouche). "
                "No sustituye revision juridica por artefacto (ni MIT ni reutilizacion comercial "
                "de examenes/plantillas oficiales bajo art. 13 TRLPI / Ley 37/2007)."
            ),
        },
        "duplicados_exactos": {
            "criterio": "enunciado normalizado + 4 opciones normalizadas (sin tildes, minusculas, \\w+)",
            "grupos_mismo_orden": len(grupos_dup_orden),
            "preguntas_redundantes_mismo_orden": sum(len(g) - 1 for g in grupos_dup_orden),
            "grupos_opciones_reordenadas": len(grupos_dup_sin_orden),
            "preguntas_redundantes_reordenadas": sum(len(g) - 1 for g in grupos_dup_sin_orden),
            "grupos_con_alguna_comercial_limpia": dup_en_comercial,
            "grupos_que_cruzan_familias": dup_entre_familias,
            "grupos_que_cruzan_grupos_comerciales": dup_entre_grupos,
            "muestras": muestras_dup,
        },
        "incoherencias": {
            "conteo": _dict_ordenado(incoherencias_conteo),
            "proof_oficial_en_terceros_por_familia": _dict_ordenado(proof_oficial_por_familia_terceros),
            "keystate_oficial_en_terceros_por_familia": _dict_ordenado(keystate_oficial_por_familia_terceros),
            "discrepancias_indice_vs_bloques": discrepancias_indice,
            "muestras": {k: v for k, v in sorted(incoherencias_muestras.items())},
        },
        "comparacion_app_estudio_datos": comparacion_app,
    }


def _imprimir_texto(resumen: dict[str, Any]) -> str:
    t = resumen["totales"]
    cl = resumen["subconjuntos_comerciales"]["comercial_limpio_con_mit"]
    est = resumen["subconjuntos_comerciales"]["comercial_limpio_estricto_sin_mit"]
    dup = resumen["duplicados_exactos"]
    inc = resumen["incoherencias"]["conteo"]
    lines = [
        f"Auditoria de calidad y derechos ({resumen['fuentes']['indice_built']})",
        f"- Preguntas en bloques: {t['preguntas_bloque']} (clave: {t['con_clave']}, expl: {t['con_explicacion']}, ambas: {t['con_ambas']}, ninguna: {t['sin_clave_ni_explicacion']})",
        f"- Casos cerrados: {t['casos_cerrados']} ({t['preguntas_casos_cerrados']} preg.) | Casos abiertos: {t['casos_abiertos']} | Examenes: {t['examenes']}",
        f"- Comercial limpio (propio+oficial+MIT, sin NC ni terceros): {cl['preguntas_bloque']} preg. ({cl['porcentaje_del_total']}%), {cl['casos_cerrados']} casos cerrados, {cl['casos_abiertos']} abiertos, {cl['examenes']} examenes",
        f"- Comercial estricto (solo propio+oficial, sin MIT): {est['preguntas_bloque']} preg. ({est['porcentaje_del_total']}%)",
        f"- Duplicados exactos (mismo orden): {dup['grupos_mismo_orden']} grupos ({dup['preguntas_redundantes_mismo_orden']} redundantes); reordenados: {dup['grupos_opciones_reordenadas']} grupos",
        f"- Incoherencias: proof_oficial_en_terceros={inc.get('proof_oficial_en_terceros', 0)}, sin_clave={inc.get('sin_clave', 0)}, sin_explicacion={inc.get('sin_explicacion', 0)}, opciones_invalidas={inc.get('opciones_invalidas', 0)}, ids_duplicados={inc.get('ids_duplicados', 0)}",
    ]
    return "\n".join(lines)


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        description="Auditoria de calidad y derechos del banco de estudio (solo lectura)."
    )
    sub = parser.add_subparsers(dest="comando", required=True)
    p_res = sub.add_parser("resumen", help="Calcula metricas de calidad, derechos e incoherencias.")
    p_res.add_argument("--json", action="store_true", help="Imprime el informe completo en JSON por stdout.")
    p_res.add_argument("--out", type=Path, default=None, help="Guarda el informe JSON en la ruta indicada.")
    p_res.add_argument("--datos-dir", type=Path, default=DEFAULT_DATOS_DIR, help="Directorio del snapshot publico.")
    p_res.add_argument("--app-dir", type=Path, default=DEFAULT_APP_DIR, help="Directorio de app/estudio-datos.")
    p_res.add_argument("--sin-app", action="store_true", help="No comparar con app/estudio-datos.")
    p_res.add_argument("--politica", type=Path, default=DEFAULT_POLITICA, help="Ruta a politica_publica.json.")
    return parser


def main(argv: list[str] | None = None) -> int:
    parser = build_parser()
    args = parser.parse_args(argv)
    if args.comando == "resumen":
        resumen = generar_resumen(
            datos_dir=args.datos_dir,
            politica_path=args.politica,
            app_dir=None if args.sin_app else args.app_dir,
        )
        serializado = json.dumps(resumen, ensure_ascii=False, indent=2) + "\n"
        if args.out is not None:
            args.out.parent.mkdir(parents=True, exist_ok=True)
            args.out.write_text(serializado, encoding="utf-8")
        if args.json:
            sys.stdout.write(serializado)
        else:
            print(_imprimir_texto(resumen))
            if args.out is not None:
                print(f"Guardado en: {args.out}")
        return 0
    return 1


if __name__ == "__main__":
    raise SystemExit(main())
