"""Deja la web publica lista para servir: app estatica + estudio-datos publico.

Requiere haber generado antes los datos con:
    python -B herramientas/publicar_estudio.py --publica
que escribe en publicacion/web/estudio-datos/ (con creditos.json).
Este script copia los activos estaticos de app/ (sin el estudio-datos
privado) a la raiz de publicacion/web/ y comprueba que no queda ningun
rastro interno en los JSON publicos. No incluye PDF de biblioteca:
el indice publico lleva pdfBase null y pdfCollection ausente.
"""

import argparse
import json
from pathlib import Path
import re
import shutil
import sys

sys.path.insert(0, str(Path(__file__).resolve().parent))

from empaquetar_estudio import ASSETS

ROOT = Path(__file__).resolve().parents[1]
RASTROS_PROHIBIDOS = ("@PERDIDO", "datos/fondo", "informes/",
                      "Plantilla de academia", "previousId", "previousCaseId",
                      "AcidClawX", "drive-preparatai")
# entrada/salida es terminologia legitima; una ruta interna es entrada/<otra cosa>.
RUTA_ENTRADA = re.compile(r"\bentrada/(?!salida\b|internos\b)[\w./-]+")


def verificar_sin_rastros(datos):
    """Falla si algun JSON publico conserva un rastro interno conocido."""
    fallos = []
    for path in sorted(datos.rglob("*.json")):
        texto = path.read_text(encoding="utf-8")
        for rastro in RASTROS_PROHIBIDOS:
            if rastro in texto:
                fallos.append(f"{path.relative_to(datos).as_posix()}: {rastro}")
        if RUTA_ENTRADA.search(texto):
            fallos.append(f"{path.relative_to(datos).as_posix()}: entrada/<ruta>")
    if fallos:
        raise ValueError("Rastros internos en el build publico:\n" + "\n".join(fallos[:40]))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("destino", type=Path, nargs="?",
                        default=ROOT / "publicacion" / "web",
                        help="raiz web publica (por defecto publicacion/web)")
    args = parser.parse_args()
    destino = args.destino.resolve()
    datos = destino / "estudio-datos"
    indice = datos / "indice.json"
    if not indice.is_file():
        raise SystemExit("Falta el indice publico: ejecuta antes "
                         "'python -B herramientas/publicar_estudio.py --publica'.")
    manifiesto = json.loads(indice.read_text(encoding="utf-8"))
    if manifiesto.get("pdfBase") is not None or manifiesto.get("pdfCollection") is not None:
        raise SystemExit("El indice no es el publico (pdfBase/pdfCollection): "
                         "ejecuta antes 'python -B herramientas/publicar_estudio.py --publica'.")
    app = ROOT / "app"
    destino.mkdir(parents=True, exist_ok=True)
    for nombre in ASSETS:
        origen = app / nombre
        if not origen.is_file():
            raise SystemExit(f"Falta el activo estatico: {origen}")
        objetivo = destino / nombre
        objetivo.parent.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(origen, objetivo)
    # Misma redireccion que el ZIP privado de empaquetar_estudio.py.
    (destino / "index.html").write_text(
        """<!doctype html><html lang="es"><meta charset="utf-8">
<link rel="icon" href="./estudio-icon-192.png">
<meta http-equiv="refresh" content="0; url=./estudio.html"><title>Testario</title>
<a href="./estudio.html">Abrir Testario</a></html>""",
        encoding="utf-8")
    verificar_sin_rastros(datos)
    print(destino)


if __name__ == "__main__":
    main()
