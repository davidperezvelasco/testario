"""Valida lotes de preguntas test y supuestos de desarrollo de un programa.

Uso:
  python -B herramientas/validar_programa.py preguntas <fichero.json> <programa>
  python -B herramientas/validar_programa.py desarrollo <fichero.json>

El fichero de preguntas es una lista de registros completos o un objeto
``{id: registro}``. El de desarrollo es un caso de ``practica-abierta.json``
o una lista de casos. El esquema válido está en
``informes/gsi/ESQUEMA-DATOS.md``. Devuelve 0 si todo es válido.
"""

import json
import sys
import unicodedata
from pathlib import Path

HERRAMIENTAS = Path(__file__).resolve().parent
sys.path.insert(0, str(HERRAMIENTAS))
from programas import bloque_de_practica, ids_registrados, ids_tema  # noqa: E402

BLOQUES_TEST = {"b1", "b2", "b3", "b4"}
PUNTOS_POR_PREGUNTA_DESARROLLO = 10


def clave_opcion(texto):
    """Forma para comparar opciones: sin tildes ni mayúsculas, espacios colapsados.

    Conserva la puntuación y los signos (`<?php` ≠ `<php`, `0 0,12 * * *` ≠ `0 0-12 * * *`):
    una opción solo se considera repetida si es igual texto a texto.
    """
    plano = "".join(c for c in unicodedata.normalize("NFKD", texto.casefold())
                    if not unicodedata.combining(c))
    return " ".join(plano.split())


def validar_pregunta(q, pid, temas):
    errores = []
    qid = q.get("id")
    if not isinstance(qid, str) or not qid.strip():
        errores.append("sin id")
        return errores
    if not qid.startswith(pid + "-"):
        errores.append(f"{qid}: el id debe empezar por {pid}-")
    if not isinstance(q.get("e"), str) or not q["e"].strip():
        errores.append(f"{qid}: enunciado vacío")
    opciones = q.get("o") or []
    if (len(opciones) != 4 or not all(isinstance(o, str) and o.strip() for o in opciones)
            or len({clave_opcion(o) for o in opciones}) != 4):
        errores.append(f"{qid}: necesita 4 opciones distintas no vacías")
    if type(q.get("c")) is not int or not 0 <= q["c"] <= 3:
        errores.append(f"{qid}: clave fuera de 0-3")
    if not isinstance(q.get("x"), str) or not q["x"].strip():
        errores.append(f"{qid}: explicación vacía (GSI entra sin huecos)")
    if q.get("b") not in BLOQUES_TEST:
        errores.append(f"{qid}: bloque {q.get('b')!r} inválido (b1-b4)")
    tema = q.get("t")
    if tema not in temas:
        errores.append(f"{qid}: tema {tema!r} fuera del programa {pid}")
    elif q.get("b") != bloque_de_practica(pid, tema):
        errores.append(f"{qid}: bloque {q.get('b')!r} incoherente con el tema {tema}")
    if "program" in q and q["program"] != pid:
        errores.append(f"{qid}: program {q['program']!r} distinto de {pid}")
    return errores


def validar_preguntas(registros, pid):
    if pid not in ids_registrados():
        return [f"programa desconocido: {pid}"]
    temas = ids_tema(pid)
    if isinstance(registros, dict):
        registros = [r | {"id": qid} if "id" not in r else r for qid, r in registros.items()]
    errores, vistos = [], set()
    for q in registros:
        qid = q.get("id")
        if qid in vistos:
            errores.append(f"{qid}: id duplicado")
        vistos.add(qid)
        errores.extend(validar_pregunta(q, pid, temas))
    return errores


def validar_criterios(numero, criterios):
    errores = []
    if not isinstance(criterios, list) or not criterios:
        return [f"pregunta {numero}: criterios de corrección vacíos"]
    total = 0
    for item in criterios:
        if not isinstance(item, dict) or not str(item.get("criterio", "")).strip():
            errores.append(f"pregunta {numero}: criterio sin texto")
        puntos = item.get("puntos")
        if type(puntos) not in (int, float) or puntos <= 0:
            errores.append(f"pregunta {numero}: puntos inválidos en {item!r}")
        else:
            total += puntos
    if not errores and total != PUNTOS_POR_PREGUNTA_DESARROLLO:
        errores.append(f"pregunta {numero}: los criterios suman {total}, deben sumar "
                       f"{PUNTOS_POR_PREGUNTA_DESARROLLO}")
    return errores


def validar_supuesto_desarrollo(caso, pid="gsi-2026"):
    errores = []
    cid = caso.get("id", "?")
    if not str(caso.get("context", "")).strip():
        errores.append(f"{cid}: enunciado (context) vacío")
    if caso.get("tipo", "desarrollo") != "desarrollo":
        errores.append(f"{cid}: tipo {caso.get('tipo')!r} distinto de 'desarrollo'")
    if "minutos" in caso and caso["minutos"] != 180:
        errores.append(f"{cid}: el supuesto GSI dura 180 minutos")
    temas = ids_tema(pid) if pid in ids_registrados() else set()
    preguntas = caso.get("questions") or []
    if len(preguntas) != 5:
        errores.append(f"{cid}: debe traer 5 preguntas, trae {len(preguntas)}")
    numeros = set()
    for p in preguntas:
        numero = p.get("number")
        numeros.add(numero)
        if type(numero) is not int or not 1 <= numero <= 5:
            errores.append(f"{cid}: número de pregunta inválido: {numero!r}")
        if not str(p.get("e", "")).strip():
            errores.append(f"{cid} p{numero}: enunciado vacío")
        if p.get("o"):
            errores.append(f"{cid} p{numero}: desarrollo sin opciones (o debe ir vacío)")
        if not str(p.get("solution", "")).strip():
            errores.append(f"{cid} p{numero}: falta la solución modelo")
        if temas and p.get("topic") not in temas:
            errores.append(f"{cid} p{numero}: tema {p.get('topic')!r} fuera del programa {pid}")
        errores.extend(f"{cid} {e}" for e in validar_criterios(numero, p.get("criterios")))
    if len(numeros) != len(preguntas):
        errores.append(f"{cid}: números de pregunta duplicados")
    if not isinstance(caso.get("guide"), list):
        errores.append(f"{cid}: guide debe ser una lista de pasos")
    for fuente in caso.get("sources") or []:
        if not str(fuente.get("url", "")).startswith("https://"):
            errores.append(f"{cid}: fuente sin URL https: {fuente!r}")
    return errores


def main(argv):
    if len(argv) < 3 or argv[1] not in ("preguntas", "desarrollo"):
        print(__doc__)
        return 2
    registros = json.loads(Path(argv[2]).read_text(encoding="utf-8"))
    if argv[1] == "preguntas":
        if len(argv) < 4:
            print("falta el programa: validar_programa.py preguntas <fichero> <programa>")
            return 2
        if isinstance(registros, dict) and "questions" in registros:
            registros = registros["questions"]
        errores = validar_preguntas(registros, argv[3])
    else:
        casos = registros.get("cases", registros) if isinstance(registros, dict) else registros
        casos = casos if isinstance(casos, list) else [casos]
        errores = [e for caso in casos for e in validar_supuesto_desarrollo(caso)]
    for error in errores:
        print("ERROR", error)
    print(f"{len(errores)} errores")
    return 1 if errores else 0


if __name__ == "__main__":
    raise SystemExit(main(sys.argv))
