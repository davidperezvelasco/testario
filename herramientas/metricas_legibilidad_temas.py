"""Métricas de legibilidad de cada tema.tex (solo lectura, no modifica nada).

Sirve para priorizar los lotes de mejora de apuntes: párrafos muy largos,
pocas cajas/tablas/listas, mucha negrita. Salida: informes/ui-academia/u8/metricas-temas.json
"""
import glob
import json
import os
import re
import sys

CAJAS = re.compile(r"\\begin\{(?:clave|definicion|trampa|recuerda|repaso|mnemotecnia|ejemplo|nota|dato)\}|\\opo(?:idea|ficha|compara|pregunta)\b")


def metricas(ruta):
    texto = open(ruta, encoding="utf-8").read()
    cuerpo = texto.split("\\begin{document}")[-1]
    parrafos = [p for p in re.split(r"\n\s*\n", cuerpo) if p.strip()]
    planos = [re.sub(r"\\[a-zA-Z]+\*?(\[[^\]]*\])?(\{[^}]*\})?", "", p) for p in parrafos]
    largos = [len(p) for p in planos if len(p) > 900]
    partes = ruta.replace("\\", "/").split("/")
    return {
        "tema": partes[-2], "programa": partes[-3], "chars": len(texto), "parrafos": len(parrafos),
        "parrafos_largos": len(largos), "max_parrafo": max([len(p) for p in planos] or [0]),
        "tablas": len(re.findall(r"\\begin\{tabularx?\}", texto)), "cajas": len(CAJAS.findall(texto)),
        "listas": len(re.findall(r"\\begin\{(?:itemize|enumerate)\}", texto)),
        "negritas": len(re.findall(r"\\textbf\{", texto)),
    }


def main(raiz="biblioteca/tex", salida="informes/ui-academia/u8/metricas-temas.json"):
    filas = [metricas(f) for f in sorted(glob.glob(os.path.join(raiz, "*", "*", "tema.tex")))]
    os.makedirs(os.path.dirname(salida), exist_ok=True)
    with open(salida, "w", encoding="utf-8") as fh:
        json.dump(filas, fh, ensure_ascii=False, indent=1)
    filas.sort(key=lambda r: -r["parrafos_largos"])
    for r in filas[:12]:
        print(r)
    print(len(filas), "temas · párrafos >900:", sum(r["parrafos_largos"] for r in filas),
          "· tablas", sum(r["tablas"] for r in filas), "· listas", sum(r["listas"] for r in filas))
    print("temas con <5 cajas:", len([r for r in filas if r["cajas"] < 5]),
          "· sin listas:", len([r for r in filas if r["listas"] == 0]))


if __name__ == "__main__":
    main(*sys.argv[1:])
