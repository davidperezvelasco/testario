"""Optimiza los PDF públicos con Rust (pdfdiet) y los linealiza con flpdf.

Los originales de biblioteca/ no se tocan. El resultado se guarda en una caché
por hash del original y se aplica a publicacion/web: copia el PDF optimizado,
actualiza su versión en pdfTopics/pdfTopicsFile, genera los índices de texto y
actualiza el catálogo de descargas.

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


def compacto(data):
    return json.dumps(data, ensure_ascii=False, separators=(",", ":"))


def normalizar(texto):
    plano = "".join(c for c in unicodedata.normalize("NFD", texto) if not unicodedata.combining(c))
    plano = plano.lower()
    # No conservar rutas internas del material fuente en el índice público.
    plano = re.sub(r"\bentrada/(?!salida\b|internos\b)[\w./-]+", " ", plano)
    return re.sub(r"\s+", " ", plano).strip()


def indices_texto(datos, temas, web, versiones):
    """Genera un JSON de texto normalizado por página para PDFs de 60+ páginas."""
    import pymupdf
    trabajos = []
    for tema in temas:
        for principal, sub in ((True, tema), (False, tema.get("reading") or {}),
                               (False, tema.get("summary") or {})):
            rel = sub.get("pdf")
            if not rel or not (web / rel).is_file():
                continue
            if not principal and (sub.get("pages") or 0) < 60:
                continue
            version = versiones.get(rel) or sub.get("version") or ""
            nombre = "pdf-texto-" + hashlib.sha1(f"{rel}|{version}".encode()).hexdigest()[:16] + ".json"
            destino = datos / nombre
            if destino.is_file():
                sub["textFile"] = nombre
            else:
                trabajos.append((web / rel, destino, sub, nombre, principal))
    def hacer(item):
        origen, destino, sub, nombre, principal = item
        with pymupdf.open(origen) as doc:
            if not principal and doc.page_count < 60:
                return None
            pages = [normalizar(p.get_text()) for p in doc]
        destino.write_text(compacto({"pages": pages}) + "\n", encoding="utf-8")
        sub["textFile"] = nombre
        return None
    if trabajos:
        with ThreadPoolExecutor(max_workers=4) as pool:
            list(pool.map(hacer, trabajos))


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
    indice_path = datos / "indice.json"
    indice = json.loads(indice_path.read_text(encoding="utf-8"))
    if "pdfTopics" in indice and indice["pdfTopics"] is not None:
        temas = indice["pdfTopics"]
        topics_path = None
    else:
        topics_path = datos / indice["pdfTopicsFile"]
        temas = json.loads(topics_path.read_text(encoding="utf-8"))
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

    def actualizar_temas(lista):
        for tema in lista:
            rel = tema.get("pdf")
            if rel in versiones:
                tema["version"] = versiones[rel]
            for campo in ("reading", "summary"):
                sub = tema.get(campo)
                if isinstance(sub, dict) and sub.get("pdf") in versiones:
                    sub["version"] = versiones[sub["pdf"]]

    actualizar_temas(temas)
    indices_texto(datos, temas, web, versiones)
    if topics_path:
        topics_path.write_text(compacto(temas) + "\n", encoding="utf-8")
    else:
        indice["pdfTopics"] = temas
    descargas_path = datos / indice["downloadsFile"]
    if descargas_path.is_file():
        packs = json.loads(descargas_path.read_text(encoding="utf-8"))
        for pack in packs:
            for pdf in pack.get("pdfs") or []:
                rel = pdf.get("path")
                if rel in versiones:
                    pdf["version"] = versiones[rel]
                    pdf["bytes"] = tamanos[rel]
        descargas_path.write_text(compacto(packs) + "\n", encoding="utf-8")
    indice_path.write_text(compacto(indice) + "\n", encoding="utf-8")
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
