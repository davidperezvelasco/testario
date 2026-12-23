"""Optimiza los PDF públicos con Rust (pdfdiet) y los linealiza con flpdf.

Los originales de biblioteca/ no se tocan. El resultado se guarda en una caché
por hash del original y se aplica a publicacion/web: copia el PDF optimizado,
actualiza su versión en pdfTopics/pdfTopicsFile, genera los índices de texto y
actualiza el catálogo de descargas. Los JSON que cambian se renombran por el
hash de su contenido final, porque el service worker los trata como inmutables.

Para linealizar en un equipo nuevo:
    cargo install flpdf-cli --version 0.10.0 --root herramientas_rust
(o define FLPDF_EXE). pdf_opt se compila solo con cargo si falta su binario."""
import argparse
import hashlib
import json
import os
import re
import shutil
import unicodedata
import subprocess
import sys
import tempfile
import time
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
WEB = ROOT / "publicacion" / "web"
CACHE = ROOT / "publicacion" / "cache-pdf-opt"
DPI = 200
QUALITY = 85
LINEAR_MIN = 2 * 1024 * 1024
PDF_DIRS = ("tai-2026", "cyl-soporte-2026", "gsi-2026", "lecturas", "resumenes")
# Subir al cambiar normalizar(): forma parte del nombre de los índices de texto.
VERSION_TEXTO = 2
CONJUNCIONES = {"y", "o", "e", "u", "ni"}
CORTE = re.compile(r"([^\W\d_]+)([-\u2010\u00ad])[^\S\n]*\n\s*(?=([^\W\d_]+))")
COMPUESTO = re.compile(r"[^\W\d_]+(?:[-\u2010][^\W\d_]+)+")


def compacto(data):
    return json.dumps(data, ensure_ascii=False, separators=(",", ":"))


def plegar(texto):
    plano = "".join(c for c in unicodedata.normalize("NFD", texto) if not unicodedata.combining(c))
    return plano.lower().replace("\u2010", "-")


def unir_cortes(texto, compuestos=frozenset()):
    """Une las palabras cortadas a final de línea sin romper guiones legítimos.

    Conserva el guion en las enumeraciones («pre- y post-»), ante mayúscula o
    número y en los compuestos que el documento escribe con guion dentro de una
    línea."""
    def unir(corte):
        antes, guion, despues = corte.groups()
        if guion == "\u00ad":
            return antes
        if despues.lower() in CONJUNCIONES:
            return antes + "- "
        partida = despues[0].islower() or (antes.isupper() and despues.isupper())
        if not partida or plegar(f"{antes}-{despues}") in compuestos:
            return antes + "-"
        return antes
    return CORTE.sub(unir, texto).replace("\u00ad", "")


def normalizar(texto, compuestos=frozenset()):
    plano = plegar(unir_cortes(unicodedata.normalize("NFC", texto), compuestos))
    # La misma sustitución del alias que publicar_estudio aplica a los datos.
    plano = re.sub(r"\(\s*@perdido\s*\)", " ", plano).replace("@perdido", "ismail haddouche rhali")
    # No conservar rutas internas del material fuente en el índice público.
    plano = re.sub(r"\bentrada/(?!salida\b|internos\b)[\w./-]+", " ", plano)
    return re.sub(r"\s+", " ", plano).strip()


def escribir_por_contenido(datos, prefijo, data):
    """Guarda un JSON con el hash de sus bytes en el nombre y devuelve el nombre."""
    contenido = (compacto(data) + "\n").encode("utf-8")
    nombre = f"{prefijo}-{sha(contenido)[:16]}.json"
    if not (datos / nombre).is_file():
        (datos / nombre).write_bytes(contenido)
    return nombre


def indices_texto(datos, temas, web):
    """Genera un JSON de texto normalizado por página: los PDF de cada tema y las
    lecturas y resúmenes de 60+ páginas. Retira los índices sin referencia."""
    import pymupdf
    destinos, principales = {}, set()
    for tema in temas:
        for principal, sub in ((True, tema), (False, tema.get("reading") or {}),
                               (False, tema.get("summary") or {})):
            sub.pop("textFile", None)
            rel = sub.get("pdf")
            if not rel or not (web / rel).is_file():
                continue
            if principal:
                principales.add(rel)
            elif (sub.get("pages") or 0) < 60:
                continue
            destinos.setdefault(rel, []).append(sub)

    def hacer(rel):
        with pymupdf.open(web / rel) as doc:
            if rel not in principales and doc.page_count < 60:
                return
            paginas = [unicodedata.normalize("NFC", p.get_text()) for p in doc]
        compuestos = {plegar(c) for pagina in paginas for c in COMPUESTO.findall(pagina)}
        nombre = escribir_por_contenido(datos, f"pdf-texto-v{VERSION_TEXTO}",
                                        {"pages": [normalizar(t, compuestos) for t in paginas]})
        for sub in destinos[rel]:
            sub["textFile"] = nombre
    if destinos:
        with ThreadPoolExecutor(max_workers=4) as pool:
            list(pool.map(hacer, destinos))
    usados = {sub.get("textFile") for subs in destinos.values() for sub in subs}
    for antiguo in datos.glob("pdf-texto-*.json"):
        if antiguo.name not in usados:
            antiguo.unlink()


def actualizar_catalogos(web, indice, temas, versiones, tamanos):
    """Lleva las versiones de los PDF al índice y sus ficheros perezosos."""
    datos = web / "estudio-datos"
    for tema in temas:
        rel = tema.get("pdf")
        if rel in versiones:
            tema["version"] = versiones[rel]
        for campo in ("reading", "summary"):
            sub = tema.get(campo)
            if isinstance(sub, dict) and sub.get("pdf") in versiones:
                sub["version"] = versiones[sub["pdf"]]
    indices_texto(datos, temas, web)
    texto_por_pdf = {}
    for tema in temas:
        for sub in (tema, tema.get("reading") or {}, tema.get("summary") or {}):
            if sub.get("pdf") and sub.get("textFile"):
                texto_por_pdf[sub["pdf"]] = sub["textFile"]
    retirados = []
    if indice.get("pdfTopics") is None:
        retirados.append(indice["pdfTopicsFile"])
        indice["pdfTopicsFile"] = escribir_por_contenido(datos, "pdf-catalogo", temas)
    else:
        indice["pdfTopics"] = temas
    descargas = indice.get("downloadsFile")
    if descargas and (datos / descargas).is_file():
        packs = json.loads((datos / descargas).read_text(encoding="utf-8"))
        for pack in packs:
            files = pack.get("files") or {}
            for key in list(files):
                if key.startswith("estudio-datos/pdf-texto-"):
                    del files[key]
            for pdf in pack.get("pdfs") or []:
                rel = pdf.get("path")
                if rel in versiones:
                    pdf["version"] = versiones[rel]
                    pdf["bytes"] = tamanos[rel]
                tf = texto_por_pdf.get(rel)
                if tf and (datos / tf).is_file():
                    files[f"estudio-datos/{tf}"] = (datos / tf).stat().st_size
            pack["files"] = files
        retirados.append(descargas)
        indice["downloadsFile"] = escribir_por_contenido(datos, "descargas", packs)
    (datos / "indice.json").write_text(compacto(indice) + "\n", encoding="utf-8")
    # Los nombres antiguos se borran cuando el índice ya apunta a los nuevos.
    for nombre in retirados:
        if nombre not in (indice.get("pdfTopicsFile"), indice.get("downloadsFile")):
            (datos / nombre).unlink(missing_ok=True)


def sha(data):
    return hashlib.sha256(data).hexdigest()


def version_pdf(rel, data):
    return hashlib.sha1(f"{rel}|{len(data)}|{sha(data)}".encode()).hexdigest()[:16]


def binario_rust():
    env = os.environ.get("PDF_OPT_EXE")
    if env and Path(env).is_file():
        return Path(env)
    exe = ROOT / "herramientas_rust" / "pdf_opt" / "target" / "release" / ("pdf_opt.exe" if os.name == "nt" else "pdf_opt")
    if exe.is_file():
        return exe
    subprocess.run(["cargo", "build", "--release", "--manifest-path",
                    str(ROOT / "herramientas_rust" / "pdf_opt" / "Cargo.toml")], check=True)
    return exe


def binario_flpdf():
    env = os.environ.get("FLPDF_EXE")
    if env and Path(env).is_file():
        return Path(env)
    found = shutil.which("flpdf")
    if found:
        return Path(found)
    local = ROOT / "herramientas_rust" / "bin" / ("flpdf.exe" if os.name == "nt" else "flpdf")
    return local if local.is_file() else None


def validar(origen, candidato):
    import pymupdf
    try:
        with pymupdf.open(origen) as a, pymupdf.open(candidato) as b:
            if a.page_count != b.page_count:
                return False, "páginas"
            if a.get_toc() != b.get_toc():
                return False, "marcadores"
            if " ".join(p.get_text() for p in a) != " ".join(p.get_text() for p in b):
                return False, "texto"
        return True, ""
    except Exception as error:
        return False, str(error)[:120]


def linealizar(flpdf, src, dst):
    r = subprocess.run([str(flpdf), "rewrite", "--linearize", str(src), str(dst)],
                       capture_output=True, timeout=120)
    return r.returncode == 0 and dst.is_file()


def optimizar_publico(web_dir=WEB, verbose=True):
    web = Path(web_dir).resolve()
    datos = web / "estudio-datos"
    indice = json.loads((datos / "indice.json").read_text(encoding="utf-8"))
    temas = indice.get("pdfTopics")
    if temas is None:
        temas = json.loads((datos / indice["pdfTopicsFile"]).read_text(encoding="utf-8"))
    refs = []
    for tema in temas:
        for rel in (tema.get("pdf"), (tema.get("reading") or {}).get("pdf"),
                    (tema.get("summary") or {}).get("pdf")):
            if rel and rel not in refs:
                refs.append(rel)
    for rel in refs:
        if rel.split("/")[1] not in PDF_DIRS:
            continue
    # Todos los PDF públicos que tengan original en biblioteca/.
    for f in sorted((web / "pdf").rglob("*.pdf")):
        rel = f.relative_to(web).as_posix()
        if rel not in refs and (ROOT / "biblioteca" / rel).is_file():
            refs.append(rel)
    CACHE.mkdir(parents=True, exist_ok=True)
    flpdf = binario_flpdf()
    rust = binario_rust()
    t0 = time.time()
    info = {}
    faltan = []
    for rel in refs:
        src = ROOT / "biblioteca" / rel
        if not src.is_file():
            continue
        original = src.read_bytes()
        clave = sha(original) + f"-d{DPI}q{QUALITY}-v3"
        cache = CACHE / (clave + ".pdf")
        if cache.is_file():
            info[rel] = (src, cache, original)
        else:
            faltan.append((rel, src, original, cache))
    linealizados = 0
    optimizados = 0
    if faltan:
        with tempfile.TemporaryDirectory(prefix="pdfopt-") as tmp:
            tmp = Path(tmp)
            entrada, salida = tmp / "in", tmp / "out"
            for rel, src, _, _ in faltan:
                dst = entrada / rel
                dst.parent.mkdir(parents=True, exist_ok=True)
                shutil.copy2(src, dst)
            r = subprocess.run([str(rust), str(entrada), str(salida), "--dpi", str(DPI), "--quality", str(QUALITY)],
                               capture_output=True, text=True, encoding="utf-8", errors="replace", timeout=300)
            if r.returncode != 0:
                raise RuntimeError("pdf_opt falló:\n" + (r.stdout or r.stderr)[-1500:])

            def procesar(item):
                rel, src, original, cache = item
                cand = salida / rel
                if not cand.is_file():
                    return rel, None, "sin salida"
                ok, motivo = validar(src, cand)
                if not ok:
                    return rel, None, f"validación {motivo}"
                final = cand
                lin = False
                if flpdf and final.stat().st_size >= LINEAR_MIN and final.stat().st_size < len(original):
                    out_lin = tmp / "lin" / rel
                    out_lin.parent.mkdir(parents=True, exist_ok=True)
                    if linealizar(flpdf, final, out_lin):
                        ok, _ = validar(src, out_lin)
                        if ok and out_lin.stat().st_size < len(original):
                            final = out_lin
                            lin = True
                if final.stat().st_size >= len(original):
                    return rel, None, "no reduce"
                shutil.copyfile(final, cache)
                return rel, (src, cache, original), ("lin" if lin else "opt")

            with ThreadPoolExecutor(max_workers=4) as pool:
                for rel, res, estado in pool.map(procesar, faltan):
                    if res is None:
                        if verbose:
                            print(f"  conservar original: {rel} ({estado})")
                        continue
                    info[rel] = res
                    if estado == "lin":
                        linealizados += 1
                    optimizados += 1

    versiones, tamanos = {}, {}
    antes = despues = 0
    for rel in refs:
        src = ROOT / "biblioteca" / rel
        if not src.is_file():
            continue
        original = src.read_bytes()
        antes += len(original)
        destino = web / rel
        if rel in info and info[rel][1].is_file():
            data = info[rel][1].read_bytes()
            if len(data) < len(original):
                destino.parent.mkdir(parents=True, exist_ok=True)
                destino.write_bytes(data)
                versiones[rel] = version_pdf(rel, data)
                tamanos[rel] = len(data)
                despues += len(data)
                continue
        if not destino.is_file() or destino.read_bytes() != original:
            destino.parent.mkdir(parents=True, exist_ok=True)
            destino.write_bytes(original)
        despues += len(original)

    actualizar_catalogos(web, indice, temas, versiones, tamanos)
    stats = {"pdfs": len(refs), "optimizados": optimizados, "linealizados": linealizados,
             "mb_antes": round(antes / 1048576, 2), "mb_despues": round(despues / 1048576, 2),
             "ahorro_pct": round((despues - antes) / antes * 100, 1) if antes else 0,
             "segundos": round(time.time() - t0, 1)}
    if verbose:
        print(compacto(stats))
    return stats


def main():
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--web", type=Path, default=WEB)
    args = ap.parse_args()
    optimizar_publico(args.web)


if __name__ == "__main__":
    main()
