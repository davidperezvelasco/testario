# -*- coding: utf-8 -*-
"""Recuento, cola y primera tanda de distractores `w` tautológicos o vacíos.

Criterio reproducible (sobre datos/fondo/aportes/opciones-incorrectas.json):
  - alta confianza (tanda 1): el motivo no nombra el contenido de su opción
    (solape de palabras significativas con `o[i]` = 0) y cumple una de:
      * contexto CCN-CERT / catálogo de administración digital / repertorio;
      * fórmula de cifra relativa («cifra/número/valor/cantidad inferior...»)
        sin ningún dígito en el texto;
      * «otra herramienta/utilidad/solución...» sin nombres propios concretos.
    En esos casos no aporta nada veraz que no esté ya en la opción: se retira
    el motivo (`w[i] = ""`), que la interfaz ya omite.
  - cola media (resto documentado): fórmula genérica («otra herramienta»,
    «no corresponde», «cifra inferior»...) con solape 0, pendiente de revisión
    humana o de completar con explicación real.

Uso:
  python -B herramientas/limpiar_distractores_w.py recuento
  python -B herramientas/limpiar_distractores_w.py planificar
  python -B herramientas/limpiar_distractores_w.py aplicar
  python -B herramientas/limpiar_distractores_w.py verificar
"""

import argparse
import json
from pathlib import Path
import re
import sys

ROOT = Path(__file__).resolve().parents[1]
DATOS = ROOT / "datos"
STORE = DATOS / "fondo" / "aportes" / "opciones-incorrectas.json"
SNAPSHOT = ROOT / "app" / "estudio-datos"
INFORMES = ROOT / "informes" / "publicacion"
COLA = INFORMES / "cola-distractores-w.json"
def manifiesto(tanda):
    return INFORMES / f"tanda-distractores-w-{tanda}.json"
RESPALDO = Path(r"C:\Users\David\AppData\Local\Temp\astra-D-respaldo")

BLOQUES = ("b1", "b2", "b3", "b4", "c1", "cyl", "sin")
PRIORIDAD = {b: i for i, b in enumerate(BLOQUES)}
STOP = set("de la el los las que y o a en un una por con para del al se es su sus lo como más pero no ni si sin sobre entre e u le les this the".split())

CTX = re.compile(r"CCN(?:-CERT)?|Criptol[oó]gico|administraci[oó]n digital|servicios de administraci[oó]n", re.I)
NUM = re.compile(r"^\s*(?:Es\s+)?(?:una\s+|un\s+|esa\s+|esa misma\s+)?(?:cifra|n[uú]mero|valor|cantidad|porcentaje|tasa)\b[^.]{0,50}\b(?:inferior|superior|menor|mayor|por debajo|por encima)\b", re.I)
TOOL = re.compile(r"\botra (?:herramienta|utilidad|soluci[oó]n|aplicaci[oó]n|servicio|plataforma)\b", re.I)
PROPER = re.compile(r"\b[A-ZÁÉÍÓÚ][a-záéíóúñ]{2,}\b")
WHITE = {"CCN", "CERT", "Centro", "Criptológico", "Nacional", "Gobierno", "Administración", "Pública", "Estado",
         "España", "Español", "Europea", "Unión", "Base", "Datos", "Seguridad", "Esquema", "Android", "Linux",
         "Windows", "Java", "JDK", "LVM", "Maven", "GitLab", "Jenkins", "Azure", "Gradle", "MySQL", "Oracle",
         "Python", "Excel", "Internet", "Red", "Una", "Este", "Esta", "Ese", "Esa", "El", "La", "Los", "Las",
         "No", "Si", "Sobre", "Entre", "Además", "También", "Pero", "Como", "Cuando", "Para", "Según", "Todo", "Toda"}
# Revisión registro a registro de la tanda: estas entradas, aunque encajan en
# la heurística, sí explican qué es o qué hace la opción; no se retiran.
INFORMATIVAS = {
    ("adams-cuestionarios-b4-t1-014", 2), ("p-9b19860eba", 0),
    ("p-72d1f139dc", 1), ("p-72d1f139dc", 2), ("adams-cuestionarios-b3-t8-013", 3),
    ("astro-ccn-9-007", 1), ("astro-ccn-9-016", 0), ("astro-ccn-9-019", 2),
    ("astro-ccn-9-015", 3), ("acid-tai-li-2019-p1-084", 0), ("p-0c02e002e2", 3),
    ("sup4-supuesto-14-001", 0), ("tai-pi-2024-p2-s1-r02", 1),
    ("telegram-tai-2026-b4-t05-098", 0), ("telegram-tai-2026-b4-t05-098", 2),
    ("astro-servicios-12-014", 2), ("astro-servicios-12-023", 3),
    ("adams-cuestionarios-b4-parcial-018", 1), ("p-8ce0aa7b7a", 0),
    ("p-d860224157", 1), ("p-cfb4f01322", 1), ("p-cfb4f01322", 2),
    ("p-d0e49c557c", 0), ("p-988db9a79f", 0),
    ("telegram-tai-2026-b1-t06-076", 0), ("telegram-tai-2026-b1-t02-016", 3),
    ("adams-cuestionarios-b3-parcial-043", 0),
}

# Tanda w-fix-1 (coordinador, 2026-12-16): 191 motivos revisados registro a
# registro y reescritos con el dato correcto; informativos aunque casen.
INFORMATIVAS |= {
    ("acid-tai-li-2023-p1-021", 1),
    ("adams-cuestionarios-b1-parcial-011", 2),
    ("adams-cuestionarios-b1-t2-003", 1),
    ("adams-cuestionarios-b1-t2-015", 1),
    ("adams-cuestionarios-b1-t2-016", 2),
    ("adams-cuestionarios-b1-t7-010", 0),
    ("adams-cuestionarios-b2-parcial-003", 2),
    ("adams-cuestionarios-b2-parcial-039", 1),
    ("adams-cuestionarios-b2-t1-011", 3),
    ("adams-cuestionarios-b2-t1-023", 0),
    ("adams-cuestionarios-b2-t2-003", 0),
    ("adams-cuestionarios-b2-t2-003", 3),
    ("adams-cuestionarios-b4-t6-024", 0),
    ("aragon-ejecutivos-informatica-2018-013", 0),
    ("aragon-ejecutivos-informatica-2018-050", 3),
    ("c1-00160", 1),
    ("c1-00347", 3),
    ("c1-00419", 0),
    ("c1-00462", 2),
    ("c1-00727", 1),
    ("c1-03323", 3),
    ("cartagena-c1-2026-ej2-16", 3),
    ("csic-ciencia-datos-2026-tecnologia-066", 1),
    ("cyl-0035", 0),
    ("cyl-soporte-2022-02-05-066", 1),
    ("diputacion-guadalajara-tai-2024-035", 3),
    ("diputacion-huesca-tai-2026-042", 2),
    ("diputacion-leon-tai-2026-025", 3),
    ("drive-b2-t04-004", 0),
    ("drive-b2-t06-002", 1),
    ("drive-b2-t06-004", 1),
    ("drive-b2-t06-005", 2),
    ("haddouche-b1-t02-051", 2),
    ("haddouche-b1-t06-066", 0),
    ("haddouche-b2-t01-045", 2),
    ("haddouche-b2-t04-004", 2),
    ("haddouche-b2-t04-043", 3),
    ("haddouche-b2-t04-074", 1),
    ("haddouche-b3-t07-018", 0),
    ("haddouche-b3-t07-026", 1),
    ("haddouche-b3-t08-015", 0),
    ("haddouche-b3-t08-026", 0),
    ("haddouche-b4-t03-014", 1),
    ("haddouche-b4-t03-019", 1),
    ("haddouche-b4-t10-054", 2),
    ("ivap-desarrollo-aplicaciones-2012-a-155", 1),
    ("murcia-te-informatica-2026-046", 1),
    ("p-099010be32", 2),
    ("p-0a91fd0379", 3),
    ("p-0c3ec81e74", 1),
    ("p-1272bbff43", 2),
    ("p-1ea4407b2d", 1),
    ("p-2050994408", 2),
    ("p-23470a5f05", 3),
    ("p-245d2f208c", 0),
    ("p-28223253", 1),
    ("p-28223253", 3),
    ("p-283e048c41", 2),
    ("p-3038e3839c", 3),
    ("p-33c14b28e4", 2),
    ("p-3792b0d3a8", 0),
    ("p-390363fe31", 2),
    ("p-42406813", 0),
    ("p-43efb59c52", 1),
    ("p-44338137", 0),
    ("p-44338137", 3),
    ("p-447a40b97e", 3),
    ("p-4828e6b3c3", 0),
    ("p-4828e6b3c3", 3),
    ("p-48a425304d", 1),
    ("p-49c5051e65", 3),
    ("p-4eec41a668", 0),
    ("p-50430eebdc", 0),
    ("p-5768f1ae00", 1),
    ("p-5924a72990", 1),
    ("p-5aa7eb0306", 3),
    ("p-5b5e4b8ef9", 0),
    ("p-5ba4bc64b1", 0),
    ("p-60fad60dc6", 2),
    ("p-64201f6024", 3),
    ("p-6f7817b3b9", 3),
    ("p-73b06cb006", 3),
    ("p-73f5af7b13", 1),
    ("p-749713314c", 3),
    ("p-76b8697668", 0),
    ("p-78914914", 2),
    ("p-7bde61076a", 3),
    ("p-80397585", 1),
    ("p-80397585", 3),
    ("p-83e8beb517", 0),
    ("p-849c862dfa", 3),
    ("p-84c2da1f52", 0),
    ("p-8b81963935", 0),
    ("p-90071070", 1),
    ("p-9194ed345b", 0),
    ("p-925321d50b", 2),
    ("p-9abcac9285", 3),
    ("p-9cc9182800", 2),
    ("p-a19a99924c", 2),
    ("p-a30613a156", 3),
    ("p-a7e9af9013", 2),
    ("p-ad2f221439", 3),
    ("p-af40bda5ea", 0),
    ("p-b2aa8e5d84", 3),
    ("p-bf80172364", 1),
    ("p-c1832dea74", 0),
    ("p-c9771219ea", 3),
    ("p-cb41c72001", 0),
    ("p-d48e9ce3cb", 1),
    ("p-d57e5ff1ee", 1),
    ("p-d69f75da10", 1),
    ("p-d813bbdd84", 3),
    ("p-e97ac56508", 3),
    ("p-eb1feb13a6", 1),
    ("p-ed10cabaeb", 0),
    ("p-ed5757e9ac", 0),
    ("p-ede9951cc5", 3),
    ("p-eeb73f4b05", 3),
    ("p-f03e361ec2", 0),
    ("p-f907154503", 2),
    ("p-fb86cf2fc3", 1),
    ("p-fedc4f78dc", 1),
    ("p-ff8980f64a", 2),
    ("parlamento-andalucia-ati-2026-107", 3),
    ("sacyl-informatica-2025-033", 2),
    ("sescam-tecnologias-informacion-2026-33", 0),
    ("sup3-supuesto-11-009", 2),
    ("sup4-supuesto-05-017", 0),
    ("sup4-supuesto-20-021", 0),
    ("sup4-supuesto-20-025", 3),
    ("tai-age-2025-b-010", 0),
    ("tai-age-2025-b-060", 3),
    ("tai-age-2025-b-069", 2),
    ("tai-age-2025-b-072", 2),
    ("tai-li-2018-ej2-p2-s2-007", 1),
    ("tai-li-2018-ej2-p2-s2-008", 1),
    ("tai-li-2018-ej2-p2-s2-024", 2),
    ("tai-li-2023-p2-s1-014", 1),
    ("tai-li-2023-p2-s2-007", 0),
    ("tai-li-2023-p2-s2-014", 2),
    ("tai-li-2024-b-p1-022", 0),
    ("tai-li-2024-b-p1-069", 1),
    ("tai-li-2025-ext-p2-s1-018", 3),
    ("tai-pi-2018-p2-s2-010", 1),
    ("tai-pi-2021-p2-s1-009", 2),
    ("tai-pi-2021-p2-s2-001", 1),
    ("tai-pi-2023-p2-s1-009", 1),
    ("tai-pi-2023-p2-s2-003", 1),
    ("telegram-tai-2026-b1-t01-002", 2),
    ("telegram-tai-2026-b1-t01-019", 0),
    ("telegram-tai-2026-b1-t01-019", 1),
    ("telegram-tai-2026-b1-t02-051", 3),
    ("telegram-tai-2026-b1-t02-055", 3),
    ("telegram-tai-2026-b1-t02-073", 2),
    ("telegram-tai-2026-b1-t03-073", 0),
    ("telegram-tai-2026-b1-t04-016", 2),
    ("telegram-tai-2026-b1-t05-089", 0),
    ("telegram-tai-2026-b1-t06-010", 0),
    ("telegram-tai-2026-b1-t06-042", 0),
    ("telegram-tai-2026-b1-t06-057", 2),
    ("telegram-tai-2026-b1-t06-074", 2),
    ("telegram-tai-2026-b1-t06-083", 3),
    ("telegram-tai-2026-b1-t07-046", 0),
    ("telegram-tai-2026-b1-t08-075", 3),
    ("telegram-tai-2026-b2-t01-002", 1),
    ("telegram-tai-2026-b2-t01-002", 2),
    ("telegram-tai-2026-b2-t01-003", 1),
    ("telegram-tai-2026-b2-t01-027", 0),
    ("telegram-tai-2026-b2-t01-028", 0),
    ("telegram-tai-2026-b2-t01-071", 1),
    ("telegram-tai-2026-b2-t01-084", 1),
    ("telegram-tai-2026-b2-t02-030", 1),
    ("telegram-tai-2026-b2-t02-034", 2),
    ("telegram-tai-2026-b2-t02-036", 2),
    ("telegram-tai-2026-b2-t02-051", 2),
    ("telegram-tai-2026-b2-t02-053", 3),
    ("telegram-tai-2026-b2-t02-080", 0),
    ("telegram-tai-2026-b2-t02-085", 0),
    ("telegram-tai-2026-b2-t03-056", 1),
    ("telegram-tai-2026-b2-t03-072", 0),
    ("telegram-tai-2026-b2-t04-011", 3),
    ("telegram-tai-2026-b2-t04-044", 3),
    ("telegram-tai-2026-b2-t04-098", 2),
    ("telegram-tai-2026-caso-10-001", 2),
    ("telegram-tai-2026-caso-12-018", 2),
    ("ua-c11-25-2026-ej1-55", 1),
    ("uah-tai-2026-059", 2),
    ("uc3m-c1-2023-sistemas-04", 1),
    ("uva-equipos-2023-029", 0),
    ("uva-equipos-2023-039", 0),
    ("uva-equipos-2023-050", 0),
}

BROAD = re.compile(
    r"\botra (?:herramienta|utilidad|soluci[oó]n|aplicaci[oó]n|plataforma|funci[oó]n|finalidad|cometido|servicio|prop[oó]sito|tarea|versi[oó]n|cifra|valor|opci[oó]n|alternativa)\b"
    r"|\botr[ao] (?:cometido|funci[oó]n|finalidad)\b"
    r"|\b(?:funci[oó]n|finalidad|cometido)\s+distint[ao]\b"
    r"|\b(?:cifra|n[uú]mero|valor|cantidad|resultado|tasa|porcentaje|umbral)\b[^.]{0,70}\b(?:inferior|superior|menor|mayor|por debajo|por encima|rebasa|supera)\b"
    r"|\bno corresponde\b|\bno es la (?:respuesta|opci[oó]n)\b|\bno cumple (?:esa|esta|la|dicha)\b|\bno aporta\b", re.I)


def normalizar_tokens(texto):
    return {w for w in re.findall(r"\w+", (texto or "").lower()) if len(w) > 3 and w not in STOP}


def solape(texto, opcion):
    return len(normalizar_tokens(texto) & normalizar_tokens(opcion))


def cargar_meta():
    meta = {}
    if SNAPSHOT.is_dir() and (SNAPSHOT / "indice.json").is_file():
        idx = json.loads((SNAPSHOT / "indice.json").read_text(encoding="utf-8"))
        for blk in idx.get("blocks", []):
            p = SNAPSHOT / blk["file"]
            if not p.is_file():
                continue
            for q in json.loads(p.read_text(encoding="utf-8")):
                meta[q["id"]] = (q.get("o"), q.get("c"), q.get("b") or blk["id"])
        cf = idx.get("caseFile")
        if cf and (SNAPSHOT / cf).is_file():
            for case in json.loads((SNAPSHOT / cf).read_text(encoding="utf-8")):
                for q in case.get("questions", []):
                    meta.setdefault(q["id"], (q.get("o"), q.get("c"), "caso"))
    return meta


def clasificar():
    store = json.loads(STORE.read_text(encoding="utf-8"))
    meta = cargar_meta()
    altos = []
    medios = []
    for qid, v in store.items():
        m = meta.get(qid)
        if not m or not isinstance(m[0], list):
            continue
        opts, clave, block = m
        for i, t in enumerate(v.get("w") or []):
            if not isinstance(t, str) or not t.strip() or i == clave:
                continue
            opt = opts[i] if i < len(opts) else ""
            ov = solape(t, opt)
            alta = False
            if CTX.search(t) and ov == 0:
                alta = True
            elif NUM.search(t) and not re.search(r"\d", t) and ov == 0:
                alta = True
            elif TOOL.search(t) and ov == 0:
                extra = [w for w in PROPER.findall(t) if w not in WHITE]
                if not extra:
                    alta = True
            if (qid, i) in INFORMATIVAS:
                continue
            if alta:
                altos.append({"id": qid, "i": i, "bloque": block or "sin", "texto": t, "nivel": "alta"})
            elif BROAD.search(t) and ov == 0:
                medios.append({"id": qid, "i": i, "bloque": block or "sin", "texto": t, "nivel": "media"})
    return altos, medios


def recuento(args):
    altos, medios = clasificar()
    from collections import Counter
    INFORMES.mkdir(parents=True, exist_ok=True)
    por_bloque = {}
    for x in medios:
        por_bloque.setdefault(x["bloque"], []).append(f"{x['id']}#w{x['i']}")
    COLA.write_text(json.dumps({
        "metodo": "cola media: formula generica de distractor con solape 0 con su opcion; "
                  "la tanda 1 retira los de alta confianza (CCN/catalogo, cifra relativa sin digitos, otra herramienta sin nombre propio).",
        "alta_pendiente": len(altos),
        "media_pendiente": len(medios),
        "por_bloque": {b: {"total": len(v), "ids": sorted(v)} for b, v in sorted(por_bloque.items())},
    }, ensure_ascii=False, indent=1), encoding="utf-8")
    print(json.dumps({"alta_pendiente": len(altos), "media_pendiente": len(medios),
                      "alta_por_bloque": dict(Counter(x["bloque"] for x in altos)),
                      "media_por_bloque": dict(Counter(x["bloque"] for x in medios))}, ensure_ascii=False))


def planificar(args):
    altos, medios = clasificar()
    altos.sort(key=lambda x: (PRIORIDAD.get(x["bloque"], 99), x["id"], x["i"]))
    manifiesto(args.tanda).write_text(json.dumps({
        "criterio": "retirar w[i] vacio de alta confianza (no aporta contenido real de la opcion)",
        "n": len(altos), "entradas": altos,
        "cola_media_restante": len(medios),
    }, ensure_ascii=False, indent=1), encoding="utf-8")
    from collections import Counter
    print(json.dumps({"n": len(altos), "por_bloque": dict(Counter(x["bloque"] for x in altos)),
                      "cola_media_restante": len(medios)}, ensure_ascii=False))


def aplicar(args):
    man_path = manifiesto(args.tanda)
    if not man_path.is_file():
        raise SystemExit("Falta el manifiesto; ejecuta antes planificar.")
    man = json.loads(man_path.read_text(encoding="utf-8"))
    raw = STORE.read_text(encoding="utf-8")
    store = json.loads(raw)
    cambios = 0
    for e in man["entradas"]:
        v = store.get(e["id"])
        if not v:
            print("AVISO sin entrada", e["id"])
            continue
        w = v.get("w")
        if not isinstance(w, list) or e["i"] >= len(w):
            print("AVISO indice invalido", e["id"], e["i"])
            continue
        if w[e["i"]] == "":
            continue
        if w[e["i"]] != e["texto"]:
            print("AVISO texto cambiado", e["id"], e["i"])
            continue
        w[e["i"]] = ""
        cambios += 1
    if not cambios:
        print("sin cambios (idempotente)")
        return
    nuevo = json.dumps(store, ensure_ascii=False, separators=(",", ":"))
    respaldo = RESPALDO / STORE.relative_to(ROOT)
    if not respaldo.exists():
        respaldo.parent.mkdir(parents=True, exist_ok=True)
        respaldo.write_text(raw, encoding="utf-8", newline="")
    temp = STORE.with_name("." + STORE.name + ".tmp")
    temp.write_text(nuevo, encoding="utf-8", newline="")
    temp.replace(STORE)
    print("w retirados", cambios)


def verificar(args):
    respaldo = RESPALDO / STORE.relative_to(ROOT)
    if not respaldo.is_file():
        raise SystemExit("Sin respaldo que comparar.")
    actual = json.loads(STORE.read_text(encoding="utf-8"))
    viejo = json.loads(respaldo.read_text(encoding="utf-8"))
    errores = []
    if set(actual) != set(viejo):
        errores.append("cambia el conjunto de ids")
    for qid in viejo:
        a, b = actual.get(qid, {}), viejo[qid]
        for campo in set(a) | set(b):
            if campo == "w":
                continue
            if a.get(campo) != b.get(campo):
                errores.append(f"{qid}: cambia {campo}")
        wa, wb = a.get("w") or [], b.get("w") or []
        if len(wa) != len(wb):
            errores.append(f"{qid}: cambia longitud de w")
            continue
        for i, (x, y) in enumerate(zip(wa, wb)):
            if x != y and x != "":
                errores.append(f"{qid}#w{i}: cambio no previsto")
    print(json.dumps({"ids": len(actual), "errores": errores[:20]}, ensure_ascii=False))
    if errores:
        raise SystemExit(1)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    sub = parser.add_subparsers(dest="cmd", required=True)
    for name in ("recuento", "planificar", "aplicar", "verificar"):
        p = sub.add_parser(name)
        if name in ("planificar", "aplicar"):
            p.add_argument("--tanda", type=int, default=1)
    args = parser.parse_args()
    {"recuento": recuento, "planificar": planificar, "aplicar": aplicar, "verificar": verificar}[args.cmd](args)


if __name__ == "__main__":
    main()
