"""Valida el paquete web público antes de desplegarlo.

Comprueba sobre publicacion/web/: ficheros imprescindibles, JSON válidos,
referencias del indice (theoryFile, caseFile, materialFiles...), lista SHELL
del service worker, enlaces locales del HTML, manifiesto, sitemap y que el
índice sea el público (pdfBase null o "./" y sin pdfCollection). Si sirve
PDF propios (pdfBase "./"), comprueba que existen los PDF de pdfTopics y de
los packs, con su tamaño, y que no hay ninguna colección de terceros.
Escribe el inventario con hashes en publicacion/web-inventario.json para
revisarlo antes de subirlo.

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
PDF_DIRS_PERMITIDOS = {"tai-2026", "cyl-soporte-2026", "gsi-2026", "lecturas", "resumenes"}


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
        pdf_base = indice.get("pdfBase")
        if pdf_base not in (None, "./"):
            problemas.append("el indice no es el publico (pdfBase debe ser null o ./)")
        if indice.get("pdfCollection"):
            problemas.append("el indice publico no debe llevar pdfCollection")
        pdf_topics = indice.get("pdfTopics")
        if pdf_topics is None and indice.get("pdfTopicsFile"):
            ruta_temas = web / "estudio-datos" / indice["pdfTopicsFile"]
            if ruta_temas.is_file():
                try:
                    pdf_topics = json.loads(ruta_temas.read_text(encoding="utf-8"))
                except (OSError, ValueError) as e:
                    problemas.append(f"pdfTopicsFile no parsea: {e}")
                    pdf_topics = []
            else:
                problemas.append(f"falta pdfTopicsFile: {indice['pdfTopicsFile']}")
                pdf_topics = []
        pdf_refs = []
        for topic in pdf_topics or []:
            for pdf in (topic.get("pdf"), (topic.get("reading") or {}).get("pdf"),
                        (topic.get("summary") or {}).get("pdf")):
                if pdf:
                    pdf_refs.append(pdf)
            for sub in (topic, topic.get("reading") or {}, topic.get("summary") or {}):
                tf = sub.get("textFile")
                if tf and f"estudio-datos/{tf}" not in hay:
                    problemas.append(f"textFile ausente: {tf}")
        pdf_refs = sorted(set(pdf_refs))
        if pdf_refs and pdf_base != "./":
            problemas.append("el indice tiene PDF en pdfTopics pero pdfBase no es ./")
        for rel in pdf_refs:
            partes = rel.split("/")
            if len(partes) != 3 or partes[0] != "pdf" or partes[1] not in PDF_DIRS_PERMITIDOS:
                problemas.append(f"pdfTopic con ruta no permitida: {rel}")
                continue
            ruta = web / rel
            if not ruta.is_file():
                problemas.append(f"PDF de pdfTopics ausente: {rel}")
            elif ruta.stat().st_size == 0 or ruta.read_bytes()[:5] != b"%PDF-":
                problemas.append(f"PDF de pdfTopics invalido: {rel}")
        descargas_path = indice.get("downloadsFile")
        if descargas_path and f"estudio-datos/{descargas_path}" in hay:
            try:
                packs = json.loads((web / "estudio-datos" / descargas_path).read_text(encoding="utf-8"))
            except (OSError, ValueError):
                packs = []
            for pack in packs if isinstance(packs, list) else []:
                for pdf in pack.get("pdfs") or []:
                    rel = pdf.get("path") or ""
                    partes = rel.split("/")
                    if len(partes) != 3 or partes[0] != "pdf" or partes[1] not in PDF_DIRS_PERMITIDOS:
                        problemas.append(f"pack {pack.get('id')}: PDF con ruta no permitida: {rel}")
                        continue
                    if pdf_base != "./":
                        problemas.append(f"pack {pack.get('id')}: PDF sin pdfBase ./")
                    ruta = web / rel
                    if not ruta.is_file():
                        problemas.append(f"pack {pack.get('id')}: PDF ausente: {rel}")
                    elif pdf.get("bytes") is not None and ruta.stat().st_size != pdf["bytes"]:
                        problemas.append(f"pack {pack.get('id')}: tamaño de PDF no coincide: {rel}")
        carpeta_pdf = web / "pdf"
        if carpeta_pdf.is_dir():
            for pdf_file in sorted(carpeta_pdf.rglob("*")):
                if not pdf_file.is_file():
                    continue
                rel = pdf_file.relative_to(web).as_posix()
                partes = rel.split("/")
                if len(partes) != 3 or partes[1] not in PDF_DIRS_PERMITIDOS:
                    problemas.append(f"PDF no permitido en la web publica: {rel}")
                elif pdf_file.stat().st_size == 0 or pdf_file.read_bytes()[:5] != b"%PDF-":
                    problemas.append(f"PDF invalido en la web publica: {rel}")
        elif pdf_refs:
            problemas.append("falta la carpeta pdf/ con los PDF publicos")
        refs = []
        for clave in ("theoryFile", "caseFile", "openFile", "examenesFile", "pdfTopicsFile"):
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
            if ref == "creditos.json":
                continue
            if es_local(ref) and not ref.startswith("estudio-datos/.descarga-") and ref not in hay:
                problemas.append(f"SHELL del SW ausente: {ref}")

    if "tai/index.html" in hay:
        for sub in ("tai/test/index.html", "tai/supuestos/index.html", "tai/convocatoria/index.html"):
            if sub not in hay:
                problemas.append(f"falta {sub}")

    for page in ("index.html", "estudio.html", "legal.html", "404.html",
                 "tai/index.html", "tai/test/index.html", "tai/supuestos/index.html",
                 "tai/convocatoria/index.html", "gsi/index.html", "cyl/index.html",
                 "guias/como-preparar-tai-2026/index.html", "guias/diferencias-tai-gsi/index.html",
                 "guias/simulacros-y-repaso-espaciado-tai/index.html",
                 "recursos/chuletas/index.html"):
        p = web / page
        if not p.is_file():
            continue
        base_dir = p.parent
        for ref in set(HREF.findall(p.read_text(encoding="utf-8"))):
            ref = ref.split("#", 1)[0].split("?", 1)[0]
            if not es_local(ref):
                continue
            if ref.startswith("/"):
                problemas.append(f"{page}: enlace absoluto {ref} (rompe bajo subruta)")
            elif ref in (".", "./", ".//"):
                if not (base_dir / "index.html").is_file():
                    problemas.append(f"{page}: falta index.html para {ref}")
            elif ref.endswith("/"):
                target = (base_dir / ref / "index.html").resolve()
                if not target.is_relative_to(web.resolve()) or not target.is_file():
                    problemas.append(f"{page}: enlace roto {ref}")
            else:
                target = (base_dir / ref).resolve()
                if not target.is_relative_to(web.resolve()) or not target.is_file():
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
