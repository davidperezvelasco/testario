"""Extrae el programa oficial del Cuerpo de Gestión de Sistemas e Informática (BOE-A-2026-24839).

Lee el texto del BOE ya extraído en entrada/gsi/ (anexo IX ingreso libre, anexo X promoción interna)
y escribe biblioteca/programas/gsi-2026.json con los temas, y la correspondencia promoción interna -> libre.
"""

from difflib import SequenceMatcher
import json
from pathlib import Path
import re
import unicodedata

ROOT = Path(__file__).resolve().parents[1]
TEXTO = ROOT / "entrada/gsi/BOE-A-2026-24839.txt"
SALIDA = ROOT / "biblioteca/programas/gsi-2026.json"
RUIDO = re.compile(r"^(BOLETÍN OFICIAL DEL ESTADO|Núm\. \d+|\w+ \d+ de \w+ de \d{4}|Sec\. II\.B\..*|cve: BOE.*|Verificable en .*)$")
ROMANOS = {"I": 1, "II": 2, "III": 3, "IV": 4}


def normaliza(texto):
    texto = unicodedata.normalize("NFD", texto.lower())
    return re.sub(r"[^a-z0-9 ]+", " ", "".join(c for c in texto if unicodedata.category(c) != "Mn")).split()


def parse(lineas):
    bloques, tema = [], None
    for crudo in lineas:
        linea = " ".join(crudo.split())
        if not linea or RUIDO.match(linea):
            continue
        cabecera = re.match(r"^(I|II|III|IV)\. (.+)$", linea)
        if cabecera and (not bloques or ROMANOS[cabecera.group(1)] == len(bloques) + 1):
            bloques.append({"bloque": ROMANOS[cabecera.group(1)], "titulo": cabecera.group(2), "temas": []})
            tema = None
            continue
        numero = re.match(r"^(\d{1,2})\. (.+)$", linea)
        if numero and bloques and int(numero.group(1)) == len(bloques[-1]["temas"]) + 1:
            tema = {"n": int(numero.group(1)), "epigrafe": numero.group(2)}
            bloques[-1]["temas"].append(tema)
        elif tema is not None and bloques:
            tema["epigrafe"] += " " + linea
    return bloques


def main():
    lineas = [" ".join(l.split()) for l in TEXTO.read_text(encoding="utf-8").splitlines()]
    def anexo(nombre):
        return [i for i, l in enumerate(lineas) if l.strip() == nombre][-1]
    ix, x, xi = anexo("ANEXO IX"), anexo("ANEXO X"), anexo("ANEXO XI")
    libre = parse(lineas[next(i for i in range(ix, x) if lineas[i].startswith("4. Programa")) + 1:x])
    interna = parse(lineas[next(i for i in range(x, xi) if lineas[i].startswith("6. Programa")) + 1:xi])
    temas = []
    for bloque in libre:
        for t in bloque["temas"]:
            t.update(id=f"g{bloque['bloque']}-t{t['n']:02d}", bloque=bloque["bloque"])
            temas.append(t)
    temas_pi = []
    for bloque in interna:
        for t in bloque["temas"]:
            mejor = max(temas, key=lambda c: SequenceMatcher(None, normaliza(c["epigrafe"]), normaliza(t["epigrafe"])).ratio())
            razon = SequenceMatcher(None, normaliza(mejor["epigrafe"]), normaliza(t["epigrafe"])).ratio()
            temas_pi.append({"id": f"gi{bloque['bloque']}-t{t['n']:02d}", "bloque": bloque["bloque"], "n": t["n"],
                             "epigrafe": t["epigrafe"], "equivale_a": mejor["id"], "similitud": round(razon, 3)})
    datos = {
        "id": "gsi-2026",
        "titulo": "Cuerpo de Gestión de Sistemas e Informática de la Administración del Estado (ingreso libre)",
        "fuente": "BOE-A-2026-24839, Resolución de 24 de noviembre de 2026, anexo IX (ingreso libre) y anexo X (promoción interna)",
        "url": "https://www.boe.es/diario_boe/txt.php?id=BOE-A-2026-24839",
        "examen": "Ingreso libre: primer ejercicio, cuestionario de hasta 100 preguntas (+5 de reserva), cuatro respuestas, un tercio de penalización, 100 minutos; "
                  "segundo ejercicio, supuesto práctico de 5 preguntas a elegir entre dos, 180 minutos, corrección anónima en plataforma web. "
                  "Ambos ejercicios se celebran el mismo día. Cada ejercicio de 0 a 50 puntos con mínimo de 25.",
        "bloques": [{"bloque": b["bloque"], "titulo": b["titulo"], "temas": len(b["temas"])} for b in libre],
        "temas": [{k: t[k] for k in ("id", "bloque", "n", "epigrafe")} for t in temas],
        "promocion_interna": {
            "fuente": "anexo X",
            "bloques": [{"bloque": b["bloque"], "titulo": b["titulo"], "temas": len(b["temas"])} for b in interna],
            "temas": temas_pi,
        },
    }
    SALIDA.write_text(json.dumps(datos, ensure_ascii=False, indent=1), encoding="utf-8")
    print(len(temas), "temas libres;", len(temas_pi), "de promoción interna;", [b["temas"] for b in datos["bloques"]])
    for t in temas_pi:
        if t["similitud"] < 0.85:
            print("revisar", t["id"], t["equivale_a"], t["similitud"])


if __name__ == "__main__":
    main()
