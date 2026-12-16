# -*- coding: utf-8 -*-
"""Cola reproducible y tanda 1 de reescritura de referencias a letras de opción.

MOLDE (tanda 1): ninguna explicación debe citar la letra de una opción
(``(A)``, ``opción b)``...). Se nombra la opción por su contenido:
  - «texto» (X), si «texto» coincide con la opción X -> se quita « (X)».
  - opción X -> opción «texto de la opción X».
  - (X) suelta -> se quita si la opción ya está nombrada justo antes; si no,
    se cambia por (opción «texto de la opción X»).
Nunca se tocan ``c``, ``o`` ni ``id``. Cada reemplazo es sustituto exacto de
la cadena JSON de ``x`` en el fichero fuente, por lo que el resto de bytes del
fichero queda intacto; un respaldo previo y --verificar lo comprueban.

Uso:
  python -B herramientas/reescribir_letras_opciones.py recuento
  python -B herramientas/reescribir_letras_opciones.py planificar --n 200
  python -B herramientas/reescribir_letras_opciones.py aplicar
  python -B herramientas/reescribir_letras_opciones.py verificar
"""

import argparse
import hashlib
import json
from pathlib import Path
import re
import shutil
import sys
import unicodedata

ROOT = Path(__file__).resolve().parents[1]
DATOS = ROOT / "datos"
SNAPSHOT = ROOT / "app" / "estudio-datos"
INFORMES = ROOT / "informes" / "publicacion"
COLA = INFORMES / "cola-letras-opciones.json"
def manifiesto(tanda):
    return INFORMES / f"tanda-letras-opciones-{tanda}.json"
RESPALDO = Path(r"C:\Users\David\AppData\Local\Temp\astra-D-respaldo")

BLOQUES = ("b1", "b2", "b3", "b4", "c1", "cyl", "sin")
PRIORIDAD_BLOQUE = {b: i for i, b in enumerate(BLOQUES)}

REF = re.compile(r"\(\s*[A-Da-d](?:\s*(?:y|e|,|/)\s*[A-Da-d])*\s*\)|\bopci[oó]n\s+[A-Da-d]\b")
REF_RESIDUAL = re.compile(
    r"\(\s*[A-Da-d](?:\s*(?:y|e|,|/)\s*[A-Da-d])*\s*\)"
    r"|\bopci[oó]n\s+[A-Da-d]\b"
    r"|\bopci[oó]n\s+[A-Da-d]\)"
    r"|\bopciones?\s+[a-eA-E]\b"
    r"|\bletra\s+[A-Da-d]\b"
    r"|\b[abcd]\)"
    r"|\b(?:la|el)\s+[a-eA-E]\s+(?:es|son|dice|menciona|indica|afirma|sería|serían|se refiere|corresponde)\b"
    r"|(?:^|[.;,]\s+|\by\s+)[a-eA-E]\s+(?:es|son|dice|menciona|indica|afirma|sería|serían|se refiere|corresponde|niega|confunde)\b",
    re.IGNORECASE)
CITA_LETRA = re.compile(r"(?P<c>[«\"][^«»\"]{2,90}[»\"])\s*\((?P<l>[A-Da-d])\)")
PAREN_OPCION = re.compile(r"(?P<sp>\s*)\(\s*opci[oó]n\s+(?P<l>[A-Da-d])\s*\)")
OPCION_LETRA = re.compile(r"\bopci[oó]n\s+(?P<l>[A-Da-d])(?P<cierre>\s*\))?")
OPCION_DUP = re.compile(r"opción «(?P<c>[^»]+)»\s*\((?P<p>[^()]{1,160})\)")
OPCION_DUP_COMA = re.compile(r"«(?P<c>[^»]{1,120})», (?P<p>[^.,;:\n]{1,120}),?")
SINGLE = re.compile(r"\((?P<l>[A-Da-d])\)")
QUITAR_CITAS = re.compile(r"«[^»]*»")
STOP = set("de la el los las que y o a en un una por con para del al se es su sus lo como más pero no ni si sin sobre entre e u le les this the".split())

# Fuentes activas del publicador (datos/), en el orden en que pueden aportar x.
ROOT_X = [
    "explicaciones_banco.json", "estudio-claude.json", "estudio-codex.json",
    "estudio-glm.json", "explicaciones_codex.json", "explicaciones_codex2.json",
    "explicaciones_codex3.json", "explicaciones_codex4.json", "explicaciones_glm.json",
]
APORTES_X = [
    "fondo/aportes/explicaciones-revisadas.json",
    "fondo/aportes/preguntas/explicaciones-fuentes-primarias.json",
    "fondo/aportes/preguntas/revision-banco.json",
    "fondo/aportes/preguntas/suplementos.json",
    "fondo/aportes/preguntas/suplementos-editoriales.json",
    "fondo/aportes/preguntas/correcciones-editoriales.json",
    "fondo/aportes/haddouche-explicaciones.json",
]


def _normalizar(texto):
    texto = (texto or "").casefold()
    texto = re.sub(r"^[«\"'](.*)[»\"']$", r"\1", texto.strip())
    return " ".join(re.findall(r"\w+", texto))


def contenido_opcion(texto):
    return re.sub(r"\s+", " ", str(texto or "").strip()).rstrip(".")


def opcion_ya_nombrada(previo, opcion):
    pn = _normalizar(previo[-140:])
    on = _normalizar(opcion)
    if not on:
        return False
    if on in pn:
        return True
    palabras = [w for w in on.split() if len(w) > 2 and w not in STOP]
    if not palabras:
        return False
    pwords = set(pn.split())
    hits = sum(1 for w in palabras if w in pwords)
    if len(palabras) <= 2:
        return hits == len(palabras)
    return hits / len(palabras) >= 0.75


def reescribir_texto(x, opciones, clave=None):
    """Devuelve la explicación sin citas de letras (mold de la tanda 1)."""
    if not isinstance(x, str) or not x:
        return x
    opts = list(opciones or [])
    if len(opts) < 3:
        return x

    def idx(letra):
        i = ord(letra.upper()) - ord("A")
        return i if 0 <= i < len(opts) else None

    # 1) «texto de la opción» (X) -> «texto de la opción»
    def cita(m):
        i = idx(m.group("l"))
        if i is not None and _normalizar(m.group("c")) == _normalizar(opts[i]):
            return m.group("c")
        return m.group(0)
    x = CITA_LETRA.sub(cita, x)

    # 2a) «(opción c)» entre paréntesis: si la opción ya está nombrada justo
    # antes se retira el paréntesis; si no, se nombra por contenido.
    def paren_opcion(m):
        i = idx(m.group("l"))
        if i is None:
            return m.group(0)
        content = contenido_opcion(opts[i])
        if not content:
            return m.group(0)
        previo = x[max(0, m.start() - 140):m.start()]
        if opcion_ya_nombrada(previo, opts[i]):
            return ""
        return f"{m.group('sp') or ' '}(opción «{content}»)"
    x = PAREN_OPCION.sub(paren_opcion, x)

    # 2b) opción X (con o sin paréntesis de notación) -> opción «contenido».
    def opcion(m):
        i = idx(m.group("l"))
        if i is None:
            return m.group(0)
        content = contenido_opcion(opts[i])
        if not content:
            return m.group(0)
        return f"opción «{content}»"
    x = OPCION_LETRA.sub(opcion, x)

    # 2c) no repetir la misma aclaración entre guiones y paréntesis.
    def dup(m):
        c, p = _normalizar(m.group("c")), _normalizar(m.group("p"))
        if c and p and (p == c or p in c or c in p):
            return f"opción «{m.group('c')}»"
        return m.group(0)
    x = OPCION_DUP.sub(dup, x)

    # 2d) «contenido», contenido (coma inmediata): la letra iba antes que el
    # contenido («opción D, 15 años») y 2b lo duplica; colapsar solo si el
    # repetido es idéntico (la coma tras él también sobra).
    def dup_coma(m):
        c, p = _normalizar(m.group("c")), _normalizar(m.group("p"))
        if c and p and p == c:
            return f"«{m.group('c')}»"
        return m.group(0)
    x = OPCION_DUP_COMA.sub(dup_coma, x)

    # 2e) «TÉRMINO, opción «TÉRMINO», resto»: 2b duplica un contenido que ya
    # estaba nombrado justo antes; colapsar si todas sus palabras
    # significativas aparecen en el previo inmediato.
    def ya_nombrado(previo, contenido):
        on = _normalizar(contenido)
        palabras = [w for w in on.split()
                    if (len(w) > 2 or w.isdigit()) and w not in STOP]
        if not palabras:
            return False
        pwords = set(_normalizar(previo[-140:]).split())
        return all(w in pwords for w in palabras)

    def dup_previo(m):
        previo = x[max(0, m.start() - 140):m.start()]
        if ya_nombrado(previo, m.group("c")):
            cola = m.group("cola")
            return " " if cola == ", " else cola
        return m.group(0)
    x = re.sub(r", opción «(?P<c>[^»]{1,120})»(?P<cola>, |[.,;:])", dup_previo, x)

    # 3) (X) sueltas: quitar si la opción ya está nombrada; si no, nombrarla.
    salida = []
    fin = 0
    for m in SINGLE.finditer(x):
        i = idx(m.group("l"))
        if i is None:
            continue
        content = contenido_opcion(opts[i])
        if not content:
            continue
        previo = x[max(fin, m.start() - 140):m.start()]
        if opcion_ya_nombrada(previo, opts[i]):
            seg = re.sub(r"\s+$", "", x[fin:m.start()])
            salida.append(seg)
            # separar solo si el texto siguiente no trae ya espacio o puntuación
            siguiente = x[m.end():m.end() + 1]
            if salida and salida[-1] and salida[-1][-1] not in " .,;:¿¡(" \
                    and siguiente and not siguiente.isspace() and siguiente not in ".,;:!?)]":
                salida.append(" ")
        else:
            salida.append(x[fin:m.start()])
            salida.append(f"(opción «{content}»)")
        fin = m.end()
    salida.append(x[fin:])
    return re.sub(r"[ \t]+([,.;:])", r"\1", "".join(salida))


def residual(texto):
    """Referencias a letras visibles fuera de las citas de opciones."""
    limpio = QUITAR_CITAS.sub("«»", texto)
    m = REF_RESIDUAL.search(limpio)
    return m.group(0) if m else None


def balanceado(texto):
    if texto.count("«") != texto.count("»"):
        return False
    nivel = 0
    for ch in texto:
        if ch == "(":
            nivel += 1
        elif ch == ")":
            nivel -= 1
            if nivel < 0:
                return False
    return nivel == 0


def _load_json_file(path):
    raw = path.read_text(encoding="utf-8")
    if path.name == "preguntas.js":
        raw = raw.split("=", 1)[1].strip().removesuffix(";")
    return json.loads(raw)


def _add_occ(out, rel, qid, x):
    if isinstance(qid, str) and isinstance(x, str) and x.strip():
        out.append({"file": rel, "id": qid, "x": x})


def _walk_json(obj, rel, out, parent_key=None):
    if isinstance(obj, dict):
        qid = obj.get("id")
        x = obj.get("x")
        if isinstance(qid, str) and isinstance(x, str):
            _add_occ(out, rel, qid, x)
        elif isinstance(x, str) and isinstance(parent_key, str):
            _add_occ(out, rel, parent_key, x)
        for k, v in obj.items():
            if isinstance(v, dict) and isinstance(v.get("x"), str) and "id" not in v:
                _add_occ(out, rel, k, v["x"])
            _walk_json(v, rel, out, k if isinstance(v, dict) else None)
    elif isinstance(obj, list):
        for v in obj:
            _walk_json(v, rel, out, parent_key)


def ficheros_activos():
    paths = [DATOS / "preguntas.js", DATOS / "estudio-correcciones.json"]
    paths += [DATOS / name for name in ROOT_X if (DATOS / name).is_file()]
    paths += [DATOS / rel for rel in APORTES_X if (DATOS / rel).is_file()]
    for rel_dir in ("examenes", "cyl", "cuestionarios"):
        folder = DATOS / "fondo" / "aportes" / rel_dir
        if not folder.is_dir():
            continue
        for p in sorted(folder.glob("*.json")):
            if rel_dir == "cuestionarios" and p.name.startswith("_"):
                continue
            try:
                status = json.loads(p.read_text(encoding="utf-8")).get("status")
            except Exception:
                continue
            if rel_dir in ("examenes", "cyl", "cuestionarios") and status not in ("cotejado", "candidato"):
                continue
            paths.append(p)
    gsi = DATOS / "fondo" / "aportes" / "preguntas"
    paths += sorted(gsi.glob("gsi-2026-*.json"))
    return paths


def cargar_ocurrencias():
    occ = []
    for path in ficheros_activos():
        rel = path.relative_to(ROOT).as_posix()
        try:
            data = _load_json_file(path)
        except Exception:
            continue
        _walk_json(data, rel, occ)
    # dedupe exacto (fichero, id, x)
    vistos = set()
    unico = []
    for o in occ:
        key = (o["file"], o["id"], o["x"])
        if key not in vistos:
            vistos.add(key)
            unico.append(o)
    return unico


def cargar_meta():
    """Opciones, clave, bloque y familia por id (instantánea + fuentes GSI)."""
    meta = {}
    if SNAPSHOT.is_dir() and (SNAPSHOT / "indice.json").is_file():
        idx = json.loads((SNAPSHOT / "indice.json").read_text(encoding="utf-8"))
        for blk in idx.get("blocks", []):
            p = SNAPSHOT / blk["file"]
            if not p.is_file():
                continue
            for q in json.loads(p.read_text(encoding="utf-8")):
                meta[q["id"]] = {
                    "b": q.get("b") or blk["id"], "t": q.get("t"), "o": q.get("o"), "c": q.get("c"),
                    "x_snap": q.get("x"), "fam": "gsi" if str(q["id"]).startswith("gsi-") else
                    ("tai" if str(q["id"]).startswith(("p-", "telegram-", "haddouche-", "tai-")) else "otra"),
                }
        cf = idx.get("caseFile")
        if cf and (SNAPSHOT / cf).is_file():
            for case in json.loads((SNAPSHOT / cf).read_text(encoding="utf-8")):
                for q in case.get("questions", []):
                    meta.setdefault(q["id"], {"b": "caso", "t": q.get("t"), "o": q.get("o"),
                                              "c": q.get("c"), "x_snap": q.get("x"), "fam": "caso"})
    for p in sorted((DATOS / "fondo" / "aportes" / "preguntas").glob("gsi-2026-*.json")):
        for q in _load_json_file(p):
            qid = q.get("id")
            if not qid:
                continue
            base = meta.get(qid, {})
            if q.get("o") and q.get("c") is not None:
                base.update(o=q.get("o"), c=q.get("c"))
            base.update(b=q.get("b") or base.get("b"), t=q.get("t") or base.get("t"), fam="gsi")
            meta[qid] = base
    return meta


def _x_por_id(occ):
    by = {}
    for o in occ:
        by.setdefault(o["id"], []).append(o)
    return by


def resolver_x(qid, occ_by, meta):
    """Aproxima la capa ganadora de x en datos/ y devuelve (x, fuentes)."""
    os = occ_by.get(qid, [])
    if not os:
        x = meta.get(qid, {}).get("x_snap")
        return x, []
    por_fichero = {}
    for o in os:
        por_fichero.setdefault(o["file"], set()).add(o["x"])

    def pick(files):
        for rel in files:
            for o in os:
                if o["file"] == rel:
                    return o["x"], [o["file"]]
        return None

    # 1) revisiones editoriales que sustituyen x al final
    r = pick(["datos/fondo/aportes/explicaciones-revisadas.json",
              "datos/fondo/aportes/preguntas/explicaciones-fuentes-primarias.json"])
    if r:
        return r
    # 2) revision-banco (x de revisión editorial)
    r = pick(["datos/fondo/aportes/preguntas/revision-banco.json"])
    if r:
        return r
    # 3) correcciones oficiales de estudio
    r = pick(["datos/estudio-correcciones.json"])
    if r:
        return r
    # 4) GSI: la fuente gsi manda (merge_program_batches la usa como xa)
    gsi_files = sorted({o["file"] for o in os if "/preguntas/gsi-2026-" in o["file"]})
    r = pick(gsi_files)
    if r:
        return r
    # 5) coincidencia exacta con la instantánea publicada (capa ganadora real)
    snap_x = meta.get(qid, {}).get("x_snap")
    if isinstance(snap_x, str):
        exact = [o for o in os if o["x"] == snap_x]
        if exact:
            # preferir fuente de explicaciones si existe, luego cualquiera
            order = ["datos/" + name for name in ROOT_X]
            for rel in order:
                hit = next((o for o in exact if o["file"] == rel), None)
                if hit:
                    return hit["x"], [hit["file"]]
            return exact[0]["x"], [exact[0]["file"]]
    # 6) suplementos y correcciones editoriales (xa)
    r = pick(["datos/fondo/aportes/preguntas/suplementos-editoriales.json",
              "datos/fondo/aportes/preguntas/suplementos.json",
              "datos/fondo/aportes/preguntas/correcciones-editoriales.json"])
    if r:
        return r
    # 7) registros de aportes (xa)
    aportes = sorted({o["file"] for o in os if re.search(r"fondo/aportes/(?:examenes|cyl|cuestionarios)/", o["file"])})
    r = pick(aportes)
    if r:
        return r
    # 8) fuentes de explicaciones (orden del publicador)
    order = ["datos/" + name for name in ROOT_X]
    r = pick(order)
    if r:
        return r
    # 9) preguntas.js (x fuente) y cualquier otra fuente activa
    r = pick(["datos/preguntas.js"])
    if r:
        return r
    r = pick(sorted(por_fichero))
    if r:
        return r
    return snap_x, []


def prioridad(qid, block, fam):
    if block in ("b1", "b2", "b3", "b4") and fam != "gsi":
        return (0, PRIORIDAD_BLOQUE[block], qid)
    if block in ("b1", "b2", "b3", "b4"):
        return (1, PRIORIDAD_BLOQUE[block], qid)
    return (2, block or "zz", qid)


def analizar():
    occ = cargar_ocurrencias()
    occ_by = _x_por_id(occ)
    meta = cargar_meta()
    filas = []
    for qid in sorted(meta):
        m = meta[qid]
        if not isinstance(m.get("o"), list):
            continue
        x, fuentes = resolver_x(qid, occ_by, meta)
        if not isinstance(x, str) or not REF.search(x):
            continue
        bloque = m.get("b") or "sin"
        filas.append({
            "id": qid, "bloque": bloque, "tema": m.get("t"), "familia": m.get("fam") or "otra",
            "o": m["o"], "c": m.get("c"), "x": x, "fuentes": fuentes,
            "viejo": x, "nuevo": reescribir_texto(x, m["o"], m.get("c")),
        })
    return filas


def recuento(args):
    filas = analizar()
    por_bloque = {b: [] for b in BLOQUES}
    for f in filas:
        por_bloque.setdefault(f["bloque"], []).append(f["id"])
    total = len(filas)
    INFORMES.mkdir(parents=True, exist_ok=True)
    COLA.write_text(json.dumps({
        "metodo": "capa ganadora aproximada del publicador en datos/ (reseña de prioridad en el script); "
                  "referencias a letras de opción: (A)/(B)/(C)/(D), (a)..(d) y «opción x». "
                  "Recuento tras tanda 1 si ya se aplicó.",
        "total": total,
        "por_bloque": {b: {"total": len(v), "ids": sorted(v)} for b, v in por_bloque.items() if v},
    }, ensure_ascii=False, indent=1), encoding="utf-8")
    resumen = {b: len(v) for b, v in por_bloque.items() if v}
    print(json.dumps({"total": total, "por_bloque": resumen}, ensure_ascii=False))


def _valida_reescritura(f):
    nuevo = f["nuevo"]
    if not isinstance(nuevo, str) or nuevo == f["viejo"]:
        return False
    if residual(nuevo):
        return False
    if not balanceado(nuevo):
        return False
    if len(nuevo) > max(len(f["viejo"]) + 240, int(len(f["viejo"]) * 1.9)):
        return False
    for o in f["o"]:
        if isinstance(o, str) and REF.search(o):
            return False
    # Coherencia mínima: cada opción citada por contenido debe compartir alguna
    # palabra significativa con la explicación (detecta letras desalineadas).
    citas = [c for c in re.findall(r"«([^»]+)»", nuevo) if c not in f["viejo"]]
    palabras_viejas = {w for w in re.findall(r"\w+", f["viejo"].lower()) if len(w) > 3}
    for cita in citas:
        palabras = [w for w in re.findall(r"\w+", cita.lower())
                    if len(w) > 3 and w not in STOP]
        if palabras and not any(w in palabras_viejas for w in palabras):
            return False
    return True


def planificar(args):
    filas = analizar()
    validas = [f for f in filas if f["fuentes"] and _valida_reescritura(f)]
    validas.sort(key=lambda f: prioridad(f["id"], f["bloque"], f["familia"]))
    elegidas = validas[: args.n]
    occ_by = _x_por_id(cargar_ocurrencias())
    entradas = []
    for f in elegidas:
        entradas.append({
            "id": f["id"], "bloque": f["bloque"], "tema": f["tema"], "familia": f["familia"],
            "c": f["c"], "viejo": f["viejo"], "nuevo": f["nuevo"],
            "fuentes": sorted({o["file"] for o in occ_by.get(f["id"], []) if o["x"] == f["viejo"]}),
        })
    manifiesto(args.tanda).write_text(json.dumps({
        "molde": "nombrar la opción por su contenido (opción «texto»); retirar la letra cuando la opción ya está citada",
        "n": len(entradas), "candidatas_validas": len(validas),
        "entradas": entradas,
    }, ensure_ascii=False, indent=1), encoding="utf-8")
    from collections import Counter
    print(json.dumps({"n": len(entradas), "candidatas_validas": len(validas),
                      "por_bloque": dict(Counter(e["bloque"] for e in entradas)),
                      "por_familia": dict(Counter(e["familia"] for e in entradas))}, ensure_ascii=False))


def _literal(texto):
    return json.dumps(texto, ensure_ascii=False)


def aplicar(args):
    man_path = manifiesto(args.tanda)
    if not man_path.is_file():
        raise SystemExit("Falta el manifiesto; ejecuta antes planificar.")
    man = json.loads(man_path.read_text(encoding="utf-8"))
    occ = cargar_ocurrencias()
    # cambios por fichero: (viejo, nuevo) -> cuántas entradas del manifiesto lo usan
    cambios = {}
    for e in man["entradas"]:
        fuentes = sorted({o["file"] for o in occ if o["id"] == e["id"] and o["x"] == e["viejo"]})
        if not fuentes:
            # ya aplicado o movido: si el nuevo está en las fuentes, es idempotente
            fuentes_nuevas = sorted({o["file"] for o in occ if o["id"] == e["id"] and o["x"] == e["nuevo"]})
            if fuentes_nuevas:
                continue
            print("AVISO sin fuente para", e["id"])
            continue
        for rel in fuentes:
            cambios.setdefault(rel, {})[(e["viejo"], e["nuevo"])] = cambios.setdefault(rel, {}).get((e["viejo"], e["nuevo"]), 0) + 1
    total_escritos = 0
    for rel, pares in sorted(cambios.items()):
        path = ROOT / rel
        original = path.read_bytes()
        texto = original.decode("utf-8")
        nuevo_texto = texto
        for (viejo, nuevo), veces in pares.items():
            lit_v = _literal(viejo)
            lit_n = _literal(nuevo)
            cuenta = nuevo_texto.count(lit_v)
            if cuenta == 0 and lit_n in nuevo_texto:
                continue
            if cuenta != veces:
                # si el texto viejo se repite en el mismo fichero bajo otro id,
                # no se toca ese fichero para no alterar otra pregunta.
                print(f"OMITIDO {rel}: literal x aparece {cuenta} veces y se esperaban {veces}")
                nuevo_texto = None
                break
            nuevo_texto = nuevo_texto.replace(lit_v, lit_n)
        if nuevo_texto is None or nuevo_texto == texto:
            continue
        respaldo = RESPALDO / rel
        if not respaldo.exists():
            respaldo.parent.mkdir(parents=True, exist_ok=True)
            respaldo.write_bytes(original)
        temp = path.with_name("." + path.name + ".tmp")
        temp.write_bytes(nuevo_texto.encode("utf-8"))
        temp.replace(path)
        total_escritos += 1
        print("ESCRITO", rel)
    print("ficheros escritos", total_escritos)


def _pares_c_o(doc):
    out = {}
    def walk(o):
        if isinstance(o, dict):
            if isinstance(o.get("id"), str) and "o" in o and "c" in o:
                out[o["id"]] = (_literal(o.get("c")), _literal(o.get("o")))
            for v in o.values():
                walk(v)
        elif isinstance(o, list):
            for v in o:
                walk(v)
    walk(doc)
    return out


def verificar(args):
    man_path = manifiesto(args.tanda)
    if not man_path.is_file():
        raise SystemExit("Falta el manifiesto.")
    man = json.loads(man_path.read_text(encoding="utf-8"))
    ficheros = sorted({rel for e in man["entradas"] for rel in e.get("fuentes", [])})
    errores = []
    ids_ok = 0
    for rel in ficheros:
        actual = ROOT / rel
        respaldo = RESPALDO / rel
        if not respaldo.is_file():
            # sin cambios en este fichero
            if actual.is_file():
                continue
            errores.append((rel, "sin respaldo"))
            continue
        try:
            a = _load_json_file(actual)
            b = _load_json_file(respaldo)
        except Exception as exc:
            errores.append((rel, f"json {exc}"))
            continue
        ca, cb = _pares_c_o(a), _pares_c_o(b)
        if set(ca) != set(cb):
            errores.append((rel, "cambia el conjunto de ids con c/o"))
            continue
        for qid in ca:
            if ca[qid] != cb[qid]:
                errores.append((rel, f"cambia c/o en {qid}"))
            else:
                ids_ok += 1
    print(json.dumps({"ficheros": len(ficheros), "ids_c_o_intactos": ids_ok,
                      "errores": errores[:20]}, ensure_ascii=False))
    if errores:
        raise SystemExit(1)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    sub = parser.add_subparsers(dest="cmd", required=True)
    sub.add_parser("recuento")
    p = sub.add_parser("planificar")
    p.add_argument("--n", type=int, default=200)
    p.add_argument("--tanda", type=int, default=1)
    a = sub.add_parser("aplicar")
    a.add_argument("--tanda", type=int, default=1)
    v = sub.add_parser("verificar")
    v.add_argument("--tanda", type=int, default=1)
    args = parser.parse_args()
    {"recuento": recuento, "planificar": planificar, "aplicar": aplicar, "verificar": verificar}[args.cmd](args)


if __name__ == "__main__":
    main()
