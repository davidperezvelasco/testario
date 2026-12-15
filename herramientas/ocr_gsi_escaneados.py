#!/usr/bin/env python3
"""OCR (RapidOCR) de los PDF escaneados de exámenes GSI sin capa de texto.

Uso::

    python -X utf8 herramientas/ocr_gsi_escaneados.py GSI-2015-LI-Ejercicio-1 [...]

Lee ``entrada/gsi/recursos/inap-historico/gsi/<nombre>.pdf`` (solo lectura) y escribe en
``datos/fondo/extracciones-rapidocr/gsi/``:

- ``<nombre>.json``: por página, líneas con caja, texto y confianza.
- ``<nombre>.txt``: texto por página, líneas ordenadas por posición vertical.

Se guarda cada página al terminarla y se reanuda si el JSON ya existe.
"""
from __future__ import annotations

import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
ORIGEN = ROOT / "entrada" / "gsi" / "recursos" / "inap-historico" / "gsi"
DESTINO = ROOT / "datos" / "fondo" / "extracciones-rapidocr" / "gsi"
DPI = 200


def _lineas(resultado) -> list[dict]:
    lineas = []
    for caja, texto, conf in resultado or []:
        xs = [p[0] for p in caja]
        ys = [p[1] for p in caja]
        lineas.append({
            "x": int(min(xs)), "y": int(min(ys)),
            "x2": int(max(xs)), "y2": int(max(ys)),
            "texto": texto, "conf": round(float(conf), 3),
        })
    return lineas


def _ordenar(lineas: list[dict]) -> list[list[dict]]:
    """Agrupa en filas por proximidad vertical y ordena cada fila por x."""
    lineas = sorted(lineas, key=lambda l: (l["y"], l["x"]))
    filas: list[list[dict]] = []
    for lin in lineas:
        centro = (lin["y"] + lin["y2"]) / 2
        if filas:
            ult = filas[-1]
            c0 = sum((l["y"] + l["y2"]) / 2 for l in ult) / len(ult)
            alto = max(l["y2"] - l["y"] for l in ult)
            if abs(centro - c0) <= alto * 0.5:
                ult.append(lin)
                continue
        filas.append([lin])
    return [sorted(fila, key=lambda l: l["x"]) for fila in filas]


def procesar(nombre: str) -> None:
    import fitz  # PyMuPDF
    import numpy as np
    from rapidocr_onnxruntime import RapidOCR

    pdf = ORIGEN / f"{nombre}.pdf"
    if not pdf.exists():
        raise SystemExit(f"no existe {pdf}")
    DESTINO.mkdir(parents=True, exist_ok=True)
    salida_json = DESTINO / f"{nombre}.json"
    paginas: list[dict] = []
    if salida_json.exists():
        paginas = json.loads(salida_json.read_text(encoding="utf-8")).get("paginas", [])
    doc = fitz.open(pdf)
    ocr = RapidOCR()
    for numero in range(len(paginas), doc.page_count):
        pix = doc[numero].get_pixmap(dpi=DPI)
        img = np.frombuffer(pix.samples, dtype=np.uint8).reshape(pix.height, pix.width, pix.n)
        resultado, _ = ocr(img[:, :, :3])
        paginas.append({"pagina": numero + 1, "ancho": pix.width, "alto": pix.height,
                        "lineas": _lineas(resultado)})
        salida_json.write_text(json.dumps({"origen": pdf.name, "dpi": DPI, "paginas": paginas},
                                          ensure_ascii=False, indent=1), encoding="utf-8")
        print(f"{nombre} p{numero + 1}/{doc.page_count} {len(paginas[-1]['lineas'])} líneas", flush=True)
    partes = []
    for pag in paginas:
        filas = _ordenar(pag["lineas"])
        texto = "\n".join(" ".join(l["texto"] for l in fila) for fila in filas)
        partes.append(f"=== página {pag['pagina']} ===\n{texto}")
    (DESTINO / f"{nombre}.txt").write_text("\n\n".join(partes) + "\n", encoding="utf-8")


def main() -> None:
    for nombre in sys.argv[1:]:
        procesar(nombre)


if __name__ == "__main__":
    main()
