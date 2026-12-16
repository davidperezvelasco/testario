"""Valida el paquete web público antes de desplegarlo.

Comprueba sobre publicacion/web/: ficheros imprescindibles, JSON válidos,
referencias del indice (theoryFile, caseFile, materialFiles...), lista SHELL
del service worker, enlaces locales del HTML, manifiesto, sitemap y que el
índice sea el público (pdfBase null). Escribe el inventario con hashes en
publicacion/web-inventario.json para revisarlo antes de subirlo.

Uso: python -B herramientas/verificar_web.py [--web DIR] [--inventario FILE]
Sale con código 1 si hay problemas.
"""

import argparse
import hashlib
import json
import re
import sys
from pathlib import Path
from xml.etree import ElementTree

ROOT = Path(__file__).resolve().parent.parent
WEB = ROOT / "publicacion" / "web"

IMPRESCINDIBLES = [
    "estudio.html", "legal.html", "404.html", ".nojekyll", "robots.txt",
    "sitemap.xml", "estudio.webmanifest", "config-publica.json",
    "estudio-sw.mjs", "estudio.mjs", "estudio-datos/indice.json",
]
HREF = re.compile(r'''(?:href|src)\s*=\s*["']([^"'#]+)''')
SHELL = re.compile(r'"((?:estudio-datos/)?[^"]+\.(?:mjs|css|html|json|png|xml|txt))"')


def sha256(path):
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for bloque in iter(lambda: f.read(65536), b""):
            h.update(bloque)
    return h.hexdigest()


def es_local(ref):
    ref = ref.strip()
    return bool(ref) and "://" not in ref and not ref.startswith(("data:", "mailto:", "tel:", "#"))


def main(argv=None):
    parser = argparse.ArgumentParser()
    parser.add_argument("--web", default=str(WEB))
    parser.add_argument("--inventario", default=str(ROOT / "publicacion" / "web-inventario.json"))
    args = parser.parse_args(argv)
    web = Path(args.web)
    inv_path = Path(args.inventario)
    problemas, avisos = [], []
    ficheros = sorted(p for p in web.rglob("*") if p.is_file())
    inventario = []
    for p in ficheros:
        rel = p.relative_to(web).as_posix()
        inventario.append({"ruta": rel, "bytes": p.stat().st_size, "sha256": sha256(p)})
    hay = {f["ruta"] for f in inventario}

    for nombre in IMPRESCINDIBLES:
        if nombre not in hay:
            problemas.append(f"falta {nombre}")

    indice = None
    if "estudio-datos/indice.json" in hay:
        try:
            indice = json.loads((web / "estudio-datos/indice.json").read_text(encoding="utf-8"))
        except (OSError, ValueError) as e:
            problemas.append(f"estudio-datos/indice.json no parsea: {e}")
    if isinstance(indice, dict):
        if indice.get("pdfBase") is not None:
            problemas.append("el indice no es el publico (pdfBase debe ser null)")
        refs = []
        for clave in ("theoryFile", "caseFile", "openFile", "examenesFile"):
            if indice.get(clave):
                refs.append(indice[clave])
        refs.extend((indice.get("materialFiles") or {}).values())
        figuras = indice.get("figureFiles") or []
        if isinstance(figuras, dict):
            figuras = list(figuras.values())
        for item in figuras:
            for nombre in (item if isinstance(item, list) else [item]):
                if nombre and f"estudio-datos/figuras/{nombre}" not in hay:
                    problemas.append(f"indice referencia ausente: estudio-datos/figuras/{nombre}")
        for ref in refs:
            if ref and f"estudio-datos/{ref}" not in hay:
                problemas.append(f"indice referencia ausente: estudio-datos/{ref}")
        if not indice.get("topics"):
            problemas.append("indice sin topics")

    mal_json = 0
    for f in inventario:
        if f["ruta"].endswith(".json"):
            try:
                json.loads((web / f["ruta"]).read_text(encoding="utf-8"))
            except (OSError, ValueError):
                mal_json += 1
                problemas.append(f"JSON inválido: {f['ruta']}")
                if mal_json > 10:
                    problemas.append("... (más JSON inválidos)");
                    break

    sw = web / "estudio-sw.mjs"
    if sw.is_file():
        for ref in set(SHELL.findall(sw.read_text(encoding="utf-8"))):
            if es_local(ref) and not ref.startswith("estudio-datos/.descarga-") and ref not in hay:
                problemas.append(f"SHELL del SW ausente: {ref}")

    for page in ("estudio.html", "legal.html", "404.html"):
        p = web / page
        if not p.is_file():
            continue
        for ref in set(HREF.findall(p.read_text(encoding="utf-8"))):
            if not es_local(ref):
                continue
            if ref.startswith("/"):
                problemas.append(f"{page}: enlace absoluto {ref} (rompe bajo subruta)")
            elif ref not in hay and not (web / ref).is_file():
                problemas.append(f"{page}: enlace roto {ref}")

    man = web / "estudio.webmanifest"
    if man.is_file():
        try:
            for icon in json.loads(man.read_text(encoding="utf-8")).get("icons", []):
                if icon.get("src") not in hay:
                    problemas.append(f"manifiesto: icono ausente {icon.get('src')}")
        except (OSError, ValueError):
            problemas.append("estudio.webmanifest no parsea")

    sm = web / "sitemap.xml"
    if sm.is_file():
        try:
            ElementTree.fromstring(sm.read_text(encoding="utf-8"))
        except (OSError, ValueError) as e:
            problemas.append(f"sitemap.xml inválido: {e}")

    total = sum(f["bytes"] for f in inventario)
    salida = {"ficheros": len(inventario), "bytes": total,
              "problemas": problemas, "avisos": avisos}
    inv_path.write_text(json.dumps(
        {"bytes": total, "ficheros": inventario}, ensure_ascii=False), encoding="utf-8")
    print(json.dumps(salida, ensure_ascii=False))
    return 1 if problemas else 0


if __name__ == "__main__":
    sys.exit(main())
