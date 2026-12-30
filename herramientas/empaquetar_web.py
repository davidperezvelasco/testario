"""Deja la web publica lista para servir: app estatica + estudio-datos publico.

Requiere haber generado antes los datos con:
    python -B herramientas/publicar_estudio.py --publica
que escribe en publicacion/web/estudio-datos/ (con creditos.json).
Este script copia los activos estaticos de app/ (sin el estudio-datos
privado) a la raiz de publicacion/web/ y comprueba que no queda ningun
rastro interno en los JSON publicos. Incluye los PDF propios del temario que
copia publicar_estudio.py --publica a publicacion/web/pdf/ (pdfBase "./");
las colecciones de terceros de biblioteca siguen fuera.
"""

import argparse
from datetime import datetime, timezone
import json
from pathlib import Path
import re
import shutil
import subprocess
import sys
from urllib.parse import urlsplit

sys.path.insert(0, str(Path(__file__).resolve().parent))

from empaquetar_estudio import ASSETS

ROOT = Path(__file__).resolve().parents[1]
SEO_EXTRA = ["og-image.png", "robots.txt", "sitemap.xml", "_redirects", "404.html", ".nojekyll"]
TAI_SUBPAGINAS = ("test", "supuestos", "convocatoria")
GUIAS = ("como-preparar-tai-2026", "diferencias-tai-gsi", "simulacros-y-repaso-espaciado-tai")
RECURSOS = ("chuletas",)
RASTROS_PROHIBIDOS = ("@PERDIDO", "datos/fondo", "informes/",
                      "Plantilla de academia", "previousId", "previousCaseId",
                      "AcidClawX", "drive-preparatai")
# entrada/salida es terminologia legitima; una ruta interna es entrada/<otra cosa>.
RUTA_ENTRADA = re.compile(r"\bentrada/(?!salida\b|internos\b)[\w./-]+")
# En el texto de los temarios «informes/…» puede ser prosa: solo delatan sus carpetas.
RUTA_INFORMES = re.compile(r"\binformes/(?:publicacion|seguimiento)")


def base_web(valor):
    """Devuelve la URL base absoluta (con barra final) o cadena vacia."""
    limpia = valor.strip() if isinstance(valor, str) else ""
    if not limpia:
        return ""
    parsed = urlsplit(limpia)
    if parsed.scheme != "https" or not parsed.netloc or parsed.query or parsed.fragment:
        return ""
    return limpia.rstrip("/") + "/"


def aplicar_url_web(destino, base):
    """Convierte canonical, og:image, sitemap y robots a URLs absolutas si hay urlWeb."""
    if not base:
        print("Aviso: urlWeb vacío en config-publica.json; canonical, og:image y sitemap quedan relativos.")
        return
    paginas = [("index.html", ""), ("estudio.html", "estudio.html"), ("legal.html", "legal.html")]
    paginas += [(f"{slug}/index.html", f"{slug}/") for slug in ("tai", "gsi", "cyl")]
    paginas += [(f"tai/{sub}/index.html", f"tai/{sub}/") for sub in TAI_SUBPAGINAS]
    paginas += [(f"guias/{slug}/index.html", f"guias/{slug}/") for slug in GUIAS]
    paginas += [(f"recursos/{slug}/index.html", f"recursos/{slug}/") for slug in RECURSOS]
    for nombre, pagina in paginas:
        ruta = destino / nombre
        if not ruta.is_file():
            continue
        texto = ruta.read_text(encoding="utf-8")
        texto = re.sub(r'(<link rel="canonical" href=")[^"]+(")',
                       lambda m: m.group(1) + base + pagina + m.group(2), texto, count=1)
        texto = re.sub(r'(<meta property="og:image" content=")[^"]+(")',
                       lambda m: m.group(1) + base + "og-image.png" + m.group(2), texto, count=1)
        texto = re.sub(r'(<meta property="og:url" content=")[^"]+(")',
                       lambda m: m.group(1) + base + pagina + m.group(2), texto, count=1)
        ruta.write_text(texto, encoding="utf-8")
    sitemap = destino / "sitemap.xml"
    if sitemap.is_file():
        hoy = datetime.now(timezone.utc).strftime("%Y-%m-%d")
        contenido = ('<?xml version="1.0" encoding="UTF-8"?>\n'
                     '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n'
                     f'  <url><loc>{base}</loc><lastmod>{hoy}</lastmod><changefreq>weekly</changefreq><priority>1.0</priority></url>\n'
                     f'  <url><loc>{base}tai/</loc><lastmod>{hoy}</lastmod><changefreq>weekly</changefreq><priority>0.9</priority></url>\n'
                     f'  <url><loc>{base}tai/test/</loc><lastmod>{hoy}</lastmod><changefreq>weekly</changefreq><priority>0.85</priority></url>\n'
                     f'  <url><loc>{base}tai/supuestos/</loc><lastmod>{hoy}</lastmod><changefreq>weekly</changefreq><priority>0.85</priority></url>\n'
                     f'  <url><loc>{base}tai/convocatoria/</loc><lastmod>{hoy}</lastmod><changefreq>weekly</changefreq><priority>0.85</priority></url>\n'
                     f'  <url><loc>{base}gsi/</loc><lastmod>{hoy}</lastmod><changefreq>weekly</changefreq><priority>0.9</priority></url>\n'
                     f'  <url><loc>{base}cyl/</loc><lastmod>{hoy}</lastmod><changefreq>monthly</changefreq><priority>0.8</priority></url>\n'
                     f'  <url><loc>{base}guias/como-preparar-tai-2026/</loc><lastmod>{hoy}</lastmod><changefreq>monthly</changefreq><priority>0.8</priority></url>\n'
                     f'  <url><loc>{base}guias/diferencias-tai-gsi/</loc><lastmod>{hoy}</lastmod><changefreq>monthly</changefreq><priority>0.8</priority></url>\n'
                     f'  <url><loc>{base}guias/simulacros-y-repaso-espaciado-tai/</loc><lastmod>{hoy}</lastmod><changefreq>monthly</changefreq><priority>0.8</priority></url>\n'
                     f'  <url><loc>{base}recursos/chuletas/</loc><lastmod>{hoy}</lastmod><changefreq>monthly</changefreq><priority>0.8</priority></url>\n'
                     f'  <url><loc>{base}estudio.html</loc><lastmod>{hoy}</lastmod><changefreq>weekly</changefreq><priority>0.8</priority></url>\n'
                     f'  <url><loc>{base}legal.html</loc><lastmod>{hoy}</lastmod><changefreq>yearly</changefreq><priority>0.2</priority></url>\n'
                     '</urlset>\n')
        sitemap.write_text(contenido, encoding="utf-8")
    robots = destino / "robots.txt"
    if robots.is_file():
        texto = robots.read_text(encoding="utf-8")
        texto = re.sub(r"(?m)^Sitemap:.*\n?", "", texto).rstrip() + f"\n\nSitemap: {base}sitemap.xml\n"
        robots.write_text(texto, encoding="utf-8")
    # 404.html se sirve con la URL anidada que falló: sus href/src relativos
    # («./…») se romperían. Solo con urlWeb configurada se reescriben a la
    # base absoluta del despliegue; sin ella, el build local queda intacto.
    pagina404 = destino / "404.html"
    if pagina404.is_file():
        texto = pagina404.read_text(encoding="utf-8")
        texto = re.sub(r'(href=")\./', lambda m: m.group(1) + base, texto)
        texto = re.sub(r'(src=")\./', lambda m: m.group(1) + base, texto)
        pagina404.write_text(texto, encoding="utf-8")


# Comentarios de rondas de agentes que no deben llegar al build público.
# Palabra completa para no tocar identificadores como «rememberIds».
MARCADORES_AGENTE = re.compile(
    r"\b(?:deepseek|astra|ember|spark|consenso)\b|\bcontrato-u\d|\bU[2-9][a-z]?\b",
    re.IGNORECASE)
_REGEX_PREVIO = set("(,=:[!&|?{;+-*%^~<>")
_REGEX_TRAS_PALABRA = {"return", "typeof", "case", "delete", "void", "in", "of",
                      "new", "yield", "await", "throw", "do", "else"}


def quitar_comentarios_agente_js(texto):
    """Elimina solo los comentarios JS con marcadores de agente.

    Recorre el código con una pila (cadenas, plantillas con ${} y regex)
    para no confundir un «//» dentro de un literal con un comentario.
    """
    salida = []
    pila = []  # ("tpl",) | ("expr", prof) | ("str", comilla)
    parens = []  # True si el paréntesis es condición de control
    braces = []  # True si la llave abre un bloque (y no un objeto)
    prev = "ini"  # último token significativo: ini | op | kw | valor
    palabra = ""
    ultima_palabra = ""
    last_op = ""
    ultimo = ""  # último delimitador significativo (para clasificar «{»)
    CONTROL = {"if", "while", "for", "with", "switch", "catch"}
    INICIO_BLOQUE = {"else", "do", "try", "finally"}

    def regex_permitido():
        return prev in ("ini", "kw", "op")

    def cierra_palabra():
        nonlocal prev, palabra, ultima_palabra
        if palabra:
            ultima_palabra = palabra.lower()
            prev = "kw" if ultima_palabra in _REGEX_TRAS_PALABRA else "valor"
            palabra = ""

    i = 0
    while i < len(texto):
        ch = texto[i]
        marco = pila[-1] if pila else None
        if marco and marco[0] == "tpl":
            if ch == "\\":
                salida.append(texto[i:i + 2]); i += 2; continue
            if ch == "`":
                pila.pop(); salida.append(ch); i += 1
                prev = "valor"; ultimo = "valor"; last_op = ""
                continue
            if ch == "$" and texto[i + 1:i + 2] == "{":
                pila.append(["expr", 0]); salida.append("${"); i += 2
                prev = "ini"; ultimo = ""; last_op = ""
                continue
            salida.append(ch); i += 1; continue
        if marco and marco[0] == "str":
            if ch == "\\":
                salida.append(texto[i:i + 2]); i += 2; continue
            salida.append(ch); i += 1
            if ch == marco[1]:
                pila.pop(); prev = "valor"; ultimo = "valor"; last_op = ""
            continue
        # Código (nivel superior o dentro de ${}).
        es_palabra = ch.isalnum() or ch in "_$"
        if not es_palabra:
            cierra_palabra()
        if ch == "/" and texto[i + 1:i + 2] == "/":
            fin = texto.find("\n", i)
            fin = len(texto) if fin < 0 else fin
            if not MARCADORES_AGENTE.search(texto[i:fin]):
                salida.append(texto[i:fin])
            i = fin
            continue
        if ch == "/" and texto[i + 1:i + 2] == "*":
            fin = texto.find("*/", i + 2)
            fin = len(texto) if fin < 0 else fin + 2
            salida.append(" " if MARCADORES_AGENTE.search(texto[i:fin]) else texto[i:fin])
            i = fin
            continue
        if ch == "/" and regex_permitido():
            j = i + 1
            en_clase = False
            while j < len(texto):
                c = texto[j]
                if c == "\\":
                    j += 2; continue
                if c == "[": en_clase = True
                elif c == "]": en_clase = False
                elif c == "/" and not en_clase: break
                elif c == "\n": break
                j += 1
            if j < len(texto) and texto[j] == "/":
                j += 1
                while j < len(texto) and texto[j].isalpha():
                    j += 1
                salida.append(texto[i:j]); i = j
                prev = "valor"; ultimo = "valor"; last_op = ""
                continue
            # Sin cierre: no es regex; se trata como división.
        if ch in "'\"":
            pila.append(("str", ch)); salida.append(ch); i += 1
            ultimo = ""; last_op = ""
            continue
        if ch == "`":
            pila.append(("tpl",)); salida.append(ch); i += 1
            ultimo = ""; last_op = ""
            continue
        # Operadores ++/-- postfijos: tras un valor siguen siendo un valor
        # (x++ / 2 es división, no el comienzo de una regex).
        if ch in "+-" and texto[i + 1:i + 2] == ch and prev == "valor":
            salida.append(texto[i:i + 2]); i += 2
            ultimo = "valor"; last_op = ""
            continue
        if marco and marco[0] == "expr":
            if ch == "{":
                marco[1] += 1
            elif ch == "}":
                if marco[1] == 0:
                    pila.pop(); salida.append(ch); i += 1
                    prev = "valor"; ultimo = "valor"; last_op = ""
                    continue
                marco[1] -= 1
        if ch == "(":
            parens.append(ultima_palabra in CONTROL)
            salida.append(ch); i += 1
            prev = "op"; last_op = "("; ultimo = "("; ultima_palabra = ""
            continue
        if ch == ")":
            control = parens.pop() if parens else False
            salida.append(ch); i += 1
            prev = "op" if control else "valor"
            last_op = ""; ultimo = ")"
            ultima_palabra = ""
            continue
        if ch == "{":
            bloque = (ultimo == ")" or prev == "ini"
                      or (prev == "kw" and ultima_palabra in INICIO_BLOQUE)
                      or texto[max(0, i - 2):i] == "=>"
                      or (prev == "op" and last_op in (";", "}")))
            braces.append(bloque)
            salida.append(ch); i += 1
            prev = "op"; last_op = "{"; ultimo = "{"; ultima_palabra = ""
            continue
        if ch == "}":
            bloque = braces.pop() if braces else True
            salida.append(ch); i += 1
            prev = "op" if bloque else "valor"
            last_op = "}" if bloque else ""; ultimo = "}"; ultima_palabra = ""
            continue
        salida.append(ch)
        if es_palabra:
            palabra += ch
            ultimo = ""; last_op = ""
        elif ch not in " \t\r\n":
            ultima_palabra = ""
            if ch in ")]":
                prev = "valor"; last_op = ""; ultimo = ch
            elif ch in _REGEX_PREVIO:
                prev = "op"; last_op = ch; ultimo = ch
            else:
                prev = "valor"; last_op = ""; ultimo = ch
        i += 1
    return "".join(salida)


def quitar_comentarios_agente_css(texto):
    """Elimina los comentarios CSS con marcadores, respetando las cadenas."""
    salida = []
    i = 0
    cadena = None
    while i < len(texto):
        ch = texto[i]
        if cadena:
            salida.append(ch)
            if ch == "\\" and i + 1 < len(texto):
                salida.append(texto[i + 1])
                i += 2
                continue
            if ch == cadena:
                cadena = None
            i += 1
            continue
        if ch in "'\"":
            cadena = ch
            salida.append(ch)
            i += 1
            continue
        if ch == "/" and i + 1 < len(texto) and texto[i + 1] == "*":
            fin = texto.find("*/", i + 2)
            fin = len(texto) if fin < 0 else fin + 2
            if not MARCADORES_AGENTE.search(texto[i:fin]):
                salida.append(texto[i:fin])
            i = fin
            continue
        salida.append(ch)
        i += 1
    return "".join(salida)


def quitar_comentarios_agente_html(texto):
    """Limpia comentarios con marcador dentro de <script>/<style> y HTML."""
    texto = re.sub(r"(<script\b[^>]*>)(.*?)(</script>)",
                   lambda m: m.group(1) + quitar_comentarios_agente_js(m.group(2)) + m.group(3),
                   texto, flags=re.I | re.S)
    texto = re.sub(r"(<style\b[^>]*>)(.*?)(</style>)",
                   lambda m: m.group(1) + quitar_comentarios_agente_css(m.group(2)) + m.group(3),
                   texto, flags=re.I | re.S)
    texto = re.sub(r"<!--.*?-->",
                   lambda m: "" if MARCADORES_AGENTE.search(m.group(0)) else m.group(0),
                   texto, flags=re.S)
    return re.sub(r"/\*.*?\*/",
                  lambda m: "" if MARCADORES_AGENTE.search(m.group(0)) else m.group(0),
                  texto, flags=re.S)


def quitar_comentarios_agente(nombre, texto):
    """Aplica el strip adecuado según la extensión (solo ficheros propios)."""
    if nombre.endswith((".mjs", ".js")):
        return quitar_comentarios_agente_js(texto)
    if nombre.endswith(".css"):
        return quitar_comentarios_agente_css(texto)
    if nombre.endswith(".html"):
        return quitar_comentarios_agente_html(texto)
    return texto


def minificar_con_esbuild(objetivo: Path, nombre: str):
    """Minifica en el build sin cambiar nombres ni resolver imports (sin bundle)."""
    if nombre.startswith("vendor/") or nombre == "estudio-sw.mjs":
        return
    if not nombre.endswith((".mjs", ".js", ".css")):
        return
    npx = shutil.which("npx.cmd") or shutil.which("npx")
    if not npx:
        raise SystemExit("Falta npx/esbuild para minificar el build público.")
    temporal = objetivo.with_name(objetivo.name + ".min")
    cmd = [npx, "--yes", "esbuild@0.28.2", str(objetivo), "--minify",
           "--charset=utf8", f"--outfile={temporal}"]
    if nombre.endswith((".mjs", ".js")):
        cmd.append("--format=esm")
    else:
        cmd.append("--loader:.css=css")
    r = subprocess.run(cmd, capture_output=True, text=True, encoding="utf-8", errors="replace")
    if r.returncode != 0 or not temporal.is_file() or temporal.stat().st_size == 0:
        temporal.unlink(missing_ok=True)
        raise SystemExit(f"No se pudo minificar {nombre}: {(r.stderr or r.stdout)[:400]}")
    temporal.replace(objetivo)


def verificar_sin_caracteres_rotos(rutas):
    """Falla si algun activo propio de texto lleva U+FFFD (codificacion rota).

    Se mira el original: la minificacion puede escaparlo y ya no se veria.
    """
    rotos = [ruta.name for ruta in rutas
             if ruta.suffix.lower() in {".mjs", ".js", ".css", ".html", ".webmanifest"}
             and ruta.is_file() and "\ufffd" in ruta.read_text(encoding="utf-8", errors="replace")]
    if rotos:
        raise ValueError("Caracteres rotos (U+FFFD) en: " + ", ".join(rotos))


def verificar_sin_rastros(datos):
    """Falla si algun JSON publico conserva un rastro interno conocido."""
    fallos = []
    for path in sorted(datos.rglob("*.json")):
        texto = path.read_text(encoding="utf-8")
        # Los índices de texto de PDF van en minúsculas: se comparan así.
        indice_pdf = path.name.startswith("pdf-texto-")
        if indice_pdf:
            texto = texto.lower()
        for rastro in RASTROS_PROHIBIDOS:
            aguja = rastro.lower() if indice_pdf else rastro
            if indice_pdf and aguja == "informes/":
                hallado = RUTA_INFORMES.search(texto)
            else:
                hallado = aguja in texto
            if hallado:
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
    if (manifiesto.get("pdfBase") not in (None, "./")
            or manifiesto.get("pdfCollection") is not None):
        raise SystemExit("El indice no es el publico (pdfBase/pdfCollection): "
                         "ejecuta antes 'python -B herramientas/publicar_estudio.py --publica'.")
    app = ROOT / "app"
    verificar_sin_caracteres_rotos(
        app / nombre for nombre in [*ASSETS, "estudio.html", "legal.html", "index.html", "404.html"]
        if not nombre.startswith("vendor/"))
    destino.mkdir(parents=True, exist_ok=True)
    for nombre in [*ASSETS, *SEO_EXTRA]:
        origen = app / nombre
        if not origen.is_file():
            if nombre in SEO_EXTRA and nombre != "og-image.png":
                continue
            raise SystemExit(f"Falta el activo estatico: {origen}")
        objetivo = destino / nombre
        objetivo.parent.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(origen, objetivo)
    # Build público: sin comentarios de agentes en JS/CSS/HTML propios
    # (la fuente en app/ queda intacta; vendor/ no se toca).
    for nombre in [*ASSETS, "estudio.html", "legal.html"]:
        if nombre.startswith("vendor/"):
            continue
        objetivo = destino / nombre
        if objetivo.is_file() and objetivo.suffix.lower() in {".mjs", ".js", ".css", ".html"}:
            limpio = quitar_comentarios_agente(nombre, objetivo.read_text(encoding="utf-8"))
            objetivo.write_text(limpio, encoding="utf-8")
            minificar_con_esbuild(objetivo, nombre)
    # La raíz pública es app/index.html (landing estática indexable) y las
    # páginas por oposición viven en app/{tai,gsi,cyl}/index.html; se copian
    # antes de aplicar urlWeb para que canonical/OG reciban la URL absoluta.
    shutil.copyfile(app / "index.html", destino / "index.html")
    for slug in ("tai", "gsi", "cyl"):
        origen = app / slug / "index.html"
        if origen.is_file():
            (destino / slug).mkdir(parents=True, exist_ok=True)
            shutil.copyfile(origen, destino / slug / "index.html")
    for sub in TAI_SUBPAGINAS:
        origen = app / "tai" / sub / "index.html"
        if origen.is_file():
            (destino / "tai" / sub).mkdir(parents=True, exist_ok=True)
            shutil.copyfile(origen, destino / "tai" / sub / "index.html")
    for slug in GUIAS:
        origen = app / "guias" / slug / "index.html"
        if origen.is_file():
            (destino / "guias" / slug).mkdir(parents=True, exist_ok=True)
            shutil.copyfile(origen, destino / "guias" / slug / "index.html")
    for slug in RECURSOS:
        origen = app / "recursos" / slug / "index.html"
        if origen.is_file():
            (destino / "recursos" / slug).mkdir(parents=True, exist_ok=True)
            shutil.copyfile(origen, destino / "recursos" / slug / "index.html")
    config = json.loads((app / "config-publica.json").read_text(encoding="utf-8"))
    aplicar_url_web(destino, base_web(config.get("urlWeb", "")))
    # La cobertura interna ya no se escribe aquí (publicar_estudio la deja en
    # informes/publicacion/): una copia de un build anterior no debe servirse.
    (destino / "cobertura-publica.json").unlink(missing_ok=True)
    verificar_sin_rastros(datos)
    print(destino)


if __name__ == "__main__":
    main()
