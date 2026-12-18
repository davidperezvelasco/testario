import re, io, os
from pathlib import Path
from PIL import Image, ImageOps

ROOT = Path(r"E:\Proyectos\Opofuente")
TEX = ROOT / "biblioteca" / "tex"
SRC = ROOT / "biblioteca" / "cache" / "mapas"
DST = ROOT / "biblioteca" / "cache" / "mapas-legibles"
DST.mkdir(parents=True, exist_ok=True)
SLICES = 3
OVERLAP = 0.03
CIERRE = re.compile(r"\s*¿(?:Deseas|Te gustaría|Te gustaria|Quieres) que (?:profundicemos|avancemos|avanzáramos|avance)[^?]*\?")

def preparar(imagen: Path):
    base = imagen.stem
    salidas = []
    im = ImageOps.invert(Image.open(imagen).convert("RGB"))
    w, h = im.size
    step = h // SLICES
    ov = int(h * OVERLAP)
    for i in range(SLICES):
        top = max(0, i * step - ov)
        bot = min(h, (i + 1) * step + ov) if i < SLICES - 1 else h
        out = DST / f"{base}-s{i+1}.jpg"
        if not out.exists():
            im.crop((0, top, w, bot)).save(out, "JPEG", quality=86, optimize=True)
        salidas.append(out)
    return salidas

def reemplazar_tema(path: Path):
    texto = io.open(path, encoding="utf-8").read()
    limpio = CIERRE.sub("", texto)
    if "mapas-legibles" in limpio:
        if limpio != texto:
            io.open(path, "w", encoding="utf-8", newline="").write(limpio)
            return "cierres"
        return ""
    pat = re.compile(r"\\opoparte\{Mapas mentales\}\{\}(.*?)(?=\\opoparte(?:inline)?\{|\\section\{|\\end\{document\})", re.S)
    m = pat.search(limpio)
    if not m:
        if limpio != texto:
            io.open(path, "w", encoding="utf-8", newline="").write(limpio)
            return "cierres"
        return ""
    includes = re.findall(r"\\includegraphics(?:\[[^\]]*\])?\{([^}]+)\}", m.group(1))
    if not includes:
        return ""
    piezas = []
    primero = True
    for inc in includes:
        imagen = SRC / Path(inc).name
        slices = preparar(imagen)
        for idx, s in enumerate(slices):
            ruta = s.as_posix()
            alto = "0.76" if (primero and idx == 0) else "0.86"
            cabecera = "\\opoparteinline{Mapas mentales}{}\n" if (primero and idx == 0) else ""
            piezas.append(
                "\\begin{landscape}\n" + cabecera +
                "\\begin{center}\\includegraphics[width=\\linewidth,height=" + alto +
                "\\textheight,keepaspectratio]{" + ruta + "}\\end{center}\n\\end{landscape}\n")
        primero = False
    nuevo = "".join(piezas)
    texto3 = limpio[:m.start()] + nuevo + limpio[m.end():]
    io.open(path, "w", encoding="utf-8", newline="").write(texto3)
    return "mapa+" + str(len(includes))

if __name__ == "__main__":
    import sys
    targets = []
    if "--todo" in sys.argv:
        targets = sorted(TEX.glob("tai-2026/*/tema.tex"))
    else:
        for a in sys.argv[1:]:
            hits = list(TEX.glob(f"*/{a}/tema.tex"))
            targets.extend(hits)
    # limpiar cierres en TODOS los temas (incluidos los ya convertidos)
    if "--limpiar" in sys.argv or "--todo" in sys.argv:
        for f in sorted(TEX.glob("*/*/tema.tex")):
            t = io.open(f, encoding="utf-8").read()
            n = CIERRE.sub("", t)
            if n != t:
                io.open(f, "w", encoding="utf-8", newline="").write(n)
                print("cierres", f.parent.parent.name + "/" + f.parent.name)
    for f in targets:
        try:
            res = reemplazar_tema(f)
            print(f.parent.name, res or "ya estaba")
        except Exception as e:
            print("ERROR", f, e)
