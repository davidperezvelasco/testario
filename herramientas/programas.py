"""Registro único de programas de estudio (TAI, Soporte CyL, GSI...).

Añadir un programa nuevo es: dejar su JSON oficial en
``biblioteca/programas/<id>.json`` y añadir una fila en ``PROGRAMAS``.
El resto del pipeline (publicación, comprobaciones, descargas, UI)
lee de aquí.
"""

import json
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
PROGRAMAS_DIR = ROOT / "biblioteca" / "programas"

# id, etiqueta corta para la UI, alcance del filtro de Tests y formato
# del simulacro oficial (preguntas por defecto, minutos, penalización y
# preguntas que cubren esos minutos: el ritmo del examen). En TAI los 120
# minutos son para 80 preguntas más el supuesto de 20.
PROGRAMAS = (
    {"id": "tai-2026", "corto": "TAI", "nombre": "TAI 2026", "alcance": "tai",
     "examen": {"preguntas": 80, "minutos": 120, "preguntas_en_tiempo": 100, "denominador": 3}},
    {"id": "cyl-soporte-2026", "corto": "Soporte CyL",
     "nombre": "Soporte informático · Castilla y León", "alcance": "cyl",
     "examen": {"preguntas": 80, "minutos": 97, "preguntas_en_tiempo": 80, "denominador": 4}},
    {"id": "gsi-2026", "corto": "GSI", "nombre": "GSI 2026", "alcance": "gsi",
     "examen": {"preguntas": 100, "minutos": 100, "preguntas_en_tiempo": 100, "denominador": 3}},
)

POR_ID = {p["id"]: p for p in PROGRAMAS}
POR_ALCANCE = {p["alcance"]: p["id"] for p in PROGRAMAS}

# Alcances que no son un programa (bancos transversales).
ALCANCES_EXTRA = {"c1": "otros-c1"}

# Alternativa para las regex de rutas `pdf/<programa>/<tema>.pdf`.
# (app/estudio-sw.mjs y android/MainActivity.java llevan su copia
# literal; ver informes/gsi/INTEGRACION.md.)
PATRON_PROGRAMAS_PDF = "(?:" + "|".join(p["id"] for p in PROGRAMAS) + ")"


def ids_registrados():
    return [p["id"] for p in PROGRAMAS]


def cargar_programa(pid):
    with open(PROGRAMAS_DIR / f"{pid}.json", encoding="utf-8") as f:
        return json.load(f)


def temas_de(pid):
    return cargar_programa(pid)["temas"]


def ids_tema(pid):
    return {t["id"] for t in temas_de(pid)}


def bloque_de_practica(programa, tid):
    """Bloque del banco (`b1…b4`, `cyl`) para un tema de un programa."""
    if programa == "cyl-soporte-2026":
        return "cyl"
    m = re.fullmatch(r"g([1-4])-t\d+", tid)
    if m:
        return f"b{m.group(1)}"
    return tid.split("-")[0]


def etiqueta_tema(pid, tema):
    """Etiqueta corta del tema para listados (sin tocar el JSON oficial)."""
    if pid == "cyl-soporte-2026":
        return ("Común " if tema.get("grupo") == "comun" else "Específico ") + str(tema["n"])
    prefijo = "G" if pid == "gsi-2026" else "B"
    return f"{prefijo}{tema['bloque']} · T{tema['n']}"
