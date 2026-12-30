"""Genera las páginas estáticas indexables de oposiciones a partir de los programas oficiales."""
from __future__ import annotations

import html
import json
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
APP = ROOT / "app"
PROGRAMAS = ROOT / "biblioteca" / "programas"

CONFIG = {
    "tai-2026": {
        "slug": "tai",
        "nombre": "TAI 2026",
        "titulo": "Oposiciones TAI 2026 · Temario, tests y simulacros | Testario",
        "descripcion": "Prepara las oposiciones TAI 2026 (Técnico Auxiliar de Informática, C1) con temario de los 34 temas, tests corregidos, simulacros oficiales, supuestos prácticos y repaso espaciado.",
        "h1": "Oposiciones TAI 2026: prepara el C1 de Informática con tests y simulacros",
        "intro": "Testario reúne el temario oficial, preguntas con explicación, simulacros de convocatoria y supuestos prácticos para preparar Técnico Auxiliar de Informática de la Administración General del Estado.",
        "programa": "Programa oficial:",
        "practica": "Practicar TAI gratis",
    },
    "gsi-2026": {
        "slug": "gsi",
        "nombre": "GSI 2026",
        "titulo": "Oposiciones GSI 2026 · Temario, tests y supuestos | Testario",
        "descripcion": "Prepara las oposiciones GSI 2026 (Gestión de Sistemas e Informática del Estado, A2) con temario de 58 temas, tests, simulacros y supuestos prácticos con rúbrica.",
        "h1": "Oposiciones GSI 2026: temario A2, tests y supuestos prácticos",
        "intro": "Prepara Gestión de Sistemas e Informática de la Administración General del Estado con el temario oficial, práctica tipo test, simulacros y supuestos escritos con criterios de evaluación.",
        "programa": "Programa oficial:",
        "practica": "Practicar GSI gratis",
    },
    "cyl-soporte-2026": {
        "slug": "cyl",
        "nombre": "Soporte Informático CyL",
        "titulo": "Soporte Informático Castilla y León 2026 · Temario y tests | Testario",
        "descripcion": "Prepara Técnico de Soporte Informático de Castilla y León con el temario autonómico, tests corregidos, supuestos teórico-prácticos y repaso espaciado, también sin conexión.",
        "h1": "Técnico de Soporte Informático de Castilla y León: temario y tests",
        "intro": "Testario incluye el programa autonómico de Soporte Informático, práctica tipo test, supuestos teórico-prácticos y material de repaso para la convocatoria de la Junta de Castilla y León.",
        "programa": "Programa y convocatoria:",
        "practica": "Practicar Soporte CyL gratis",
    },
}

STYLE = """
:root{color-scheme:light dark;--bg:#f5f6f1;--surface:#fff;--ink:#182f2a;--muted:#4e635b;--brand:#125346;--accent:#d8f39c;--line:#cbd8cf;--wrap:880px;--font:system-ui,"Segoe UI",Roboto,Arial,sans-serif;--focus:#176bb2}
@media(prefers-color-scheme:dark){:root:not([data-theme="light"]){--bg:#0f1c18;--surface:#162923;--ink:#f2f7ee;--muted:#bbcfc3;--brand:#a1e4c4;--line:#2b4a40;--focus:#8fcbff}}
:root[data-theme="light"]{color-scheme:light}:root[data-theme="dark"]{color-scheme:dark;--bg:#0f1c18;--surface:#162923;--ink:#f2f7ee;--muted:#bbcfc3;--brand:#a1e4c4;--line:#2b4a40;--focus:#8fcbff}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--ink);font:17px/1.65 var(--font)}a{color:var(--brand)}.wrap{width:min(100% - 32px,var(--wrap));margin:auto}
header{border-bottom:1px solid var(--line);background:var(--surface)}.bar{display:flex;justify-content:space-between;align-items:center;min-height:64px;gap:16px}.brand{display:inline-flex;align-items:center;min-height:44px;font-weight:800;text-decoration:none;color:var(--ink);font-size:1.15rem}.btn{display:inline-flex;align-items:center;justify-content:center;min-height:44px;background:var(--brand);color:#fff;padding:11px 18px;border-radius:11px;text-decoration:none;font-weight:750}.btn.lime{background:var(--accent);color:#12362d}
@media(prefers-color-scheme:dark){:root:not([data-theme="light"]) .btn:not(.lime){color:#102f26}}:root[data-theme="dark"] .btn:not(.lime){color:#102f26}
main{padding:44px 0 60px}.eyebrow{text-transform:uppercase;letter-spacing:.1em;font-size:.78rem;font-weight:800;color:var(--brand);margin:0 0 10px}h1{font-size:clamp(2rem,5vw,3.1rem);line-height:1.08;letter-spacing:-.035em;margin:0 0 18px}h2{font-size:1.55rem;letter-spacing:-.02em;margin:38px 0 12px}h3{font-size:1.08rem;margin:0 0 6px}.lead{font-size:1.12rem;color:var(--muted);max-width:72ch}.card{background:var(--surface);border:1px solid var(--line);border-radius:18px;padding:22px;margin:18px 0}.grid{display:grid;grid-template-columns:repeat(3,1fr);gap:14px}.grid article{background:var(--surface);border:1px solid var(--line);border-radius:16px;padding:18px}.muted{color:var(--muted)}.block{margin:20px 0}.block h3{color:var(--brand)}.block ul{margin:8px 0 0;padding-left:20px}.block li{margin:5px 0}.cta{background:linear-gradient(135deg,#0f473b,#1c6350);color:#f2f7ee;border-radius:20px;padding:28px;margin:34px 0;display:flex;flex-wrap:wrap;gap:16px;justify-content:space-between;align-items:center}.cta p{margin:0;color:#d5e8dc}.cta h2{margin:0 0 4px;color:#fff}details{background:var(--surface);border:1px solid var(--line);border-radius:12px;padding:14px 16px;margin:9px 0}summary{font-weight:700;cursor:pointer}details p{margin:8px 0 0;color:var(--muted)}footer{border-top:1px solid var(--line);padding:24px 0 38px;color:var(--muted);font-size:.9rem}footer nav{display:flex;flex-wrap:wrap;gap:14px}footer a{text-decoration:none}.steps{counter-reset:p;display:grid;gap:12px}.step{border-left:3px solid var(--brand);padding-left:14px}.step strong{display:block}
.skip{position:absolute;left:-9999px;top:0;padding:10px 16px;background:var(--brand);color:var(--bg);font-weight:750;z-index:20;border-radius:0 0 10px 0}.skip:focus{left:0}
:focus-visible{outline:3px solid var(--focus);outline-offset:3px;border-radius:4px}main:focus{outline:none}
summary{padding:8px 0;margin:-8px 0}footer nav a{display:inline-flex;align-items:center;min-height:44px}footer p a{display:inline-block;padding:10px 2px}
@media(max-width:740px){.grid{grid-template-columns:1fr}.bar .btn{padding:9px 12px;font-size:.9rem}}
@media(prefers-reduced-motion:reduce){*,*::before,*::after{animation-duration:.01ms!important;animation-iteration-count:1!important;transition-duration:.01ms!important;scroll-behavior:auto!important}}
"""


def esc(value):
    return html.escape(str(value or ""), quote=True)


def blocks_of(program):
    bloques = program.get("bloques")
    if isinstance(bloques, dict):
        return [{"bloque": int(k), "titulo": v} for k, v in sorted(bloques.items(), key=lambda item: int(item[0]))]
    if isinstance(bloques, list):
        return bloques
    return []


def body_for(pid, program, cfg):
    bloques = blocks_of(program)
    temas = program.get("temas", [])
    por_bloque = {}
    for tema in temas:
        try:
            bloque = int(tema.get("bloque") or 0)
        except (TypeError, ValueError):
            bloque = 0
        por_bloque.setdefault(bloque, []).append(tema)
    if bloques:
        temario = "".join(
            f'<section class="block"><h3>Bloque {b["bloque"]} · {esc(b["titulo"])}</h3><ul>'
            + "".join(f'<li><strong>{esc(t.get("id", ""))}</strong> · {esc(t.get("epigrafe", t.get("titulo", "")))}</li>'
                      for t in por_bloque.get(int(b["bloque"]), []))
            + "</ul></section>" for b in bloques
        )
    else:
        temario = ("<div class=\"card\"><ul>" + "".join(
            f'<li><strong>{esc(t.get("id", ""))}</strong> · {esc(t.get("epigrafe", t.get("titulo", "")))}</li>'
            for t in temas) + "</ul></div>")
    examen = program.get("examen")
    examen_html = f'<p class="lead">{esc(examen)}</p>' if examen else ""
    fuente = program.get("fuente", "")
    url = program.get("url") or program.get("pagina_oficial") or ""
    source_html = f'<p class="muted">Fuente: {esc(fuente)} · <a href="{esc(url)}" rel="noopener">consultar convocatoria oficial</a>.</p>' if url else f'<p class="muted">{esc(fuente)}</p>'
    faq = [
        ("¿Testario es una academia oficial?", "No. Testario es un proyecto independiente y no está afiliado al INAP ni a la administración convocante. Las bases, temario y plazos oficiales prevalecen siempre."),
        ("¿Puedo estudiar sin conexión?", "Sí. La aplicación web instalable permite descargar temas, tests y material para estudiar sin internet; el progreso se guarda en tu dispositivo."),
        ("¿Las preguntas incluyen explicación?", "Cada pregunta corregida incluye una explicación y, cuando está disponible, la referencia al temario o a la fuente. Las claves dudosas se señalan y no se presentan como oficiales."),
        ("¿Cómo empiezo?", "Pulsa en «" + cfg["practica"] + "» y elige esta oposición. Puedes hacer una tanda de 15 preguntas sin registro."),
    ]
    faq_html = "".join(f"<details><summary>{esc(q)}</summary><p>{esc(a)}</p></details>" for q, a in faq)
    faq_ld = {"@context": "https://schema.org", "@type": "FAQPage", "mainEntity": [
        {"@type": "Question", "name": q, "acceptedAnswer": {"@type": "Answer", "text": a}} for q, a in faq]}
    other = "".join(
        f'<a href="../{c["slug"]}/">{esc(c["nombre"])}</a>'
        for k, c in CONFIG.items() if k != pid)
    subpages = ('<p class="lead">Recursos TAI: <a href="./test/">test gratis</a> · '
                '<a href="./supuestos/">supuestos prácticos</a> · '
                '<a href="./convocatoria/">convocatoria 2026</a>.</p>') if pid == "tai-2026" else ""
    primer_paso = (
        ('<strong>1. Diagnóstico</strong><span class="muted">'
         'Responde 20 preguntas (5 por bloque) para saber qué temas reforzar.</span>')
        if pid == "tai-2026" else
        ('<strong>1. Tanda inicial</strong><span class="muted">'
         'Haz una tanda de 15 preguntas para empezar a practicar.</span>')
    )
    return f"""<!doctype html>
<html lang="es">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="theme-color" media="(prefers-color-scheme: light)" content="#103f36">
  <meta name="theme-color" media="(prefers-color-scheme: dark)" content="#101c19">
  <meta name="description" content="{esc(cfg['descripcion'])}">
  <meta property="og:type" content="article">
  <meta property="og:site_name" content="Testario">
  <meta property="og:locale" content="es_ES">
  <meta property="og:title" content="{esc(cfg['titulo'])}">
  <meta property="og:description" content="{esc(cfg['descripcion'])}">
  <meta property="og:url" content="./">
  <meta property="og:image" content="../og-image.png">
  <meta property="og:image:alt" content="Testario, estudio de oposiciones TAI y GSI">
  <meta name="twitter:card" content="summary_large_image">
  <meta name="twitter:title" content="{esc(cfg['titulo'])}">
  <meta name="twitter:description" content="{esc(cfg['descripcion'])}">
  <meta name="twitter:image" content="../og-image.png">
  <link rel="canonical" href="./">
  <title>{esc(cfg['titulo'])}</title>
  <link rel="icon" href="../estudio-icon-192.png">
  <link rel="manifest" href="../estudio.webmanifest">
  <script type="application/ld+json">{json.dumps(faq_ld, ensure_ascii=False)}</script>
  <script>try{{var t=localStorage.getItem("opofuente-tema-v1");if(t==="light"||t==="dark")document.documentElement.dataset.theme=t}}catch(e){{}}</script>
  <style>{STYLE}</style>
</head>
<body>
  <a class="skip" href="#contenido">Ir al contenido</a>
  <header><div class="wrap bar"><a class="brand" href="../">Testario</a><a class="btn" href="../estudio.html?programa={esc(cfg['slug'])}">Empezar gratis</a></div></header>
  <main class="wrap" id="contenido" tabindex="-1">
    <p class="eyebrow">Oposiciones · {esc(cfg['nombre'])}</p>
    <h1>{esc(cfg['h1'])}</h1>
    <p class="lead">{esc(cfg['intro'])}</p>
    {examen_html}
    {source_html}
    <div class="grid" style="margin-top:26px">
      <article><h3>Temario oficial</h3><p class="muted">{len(temas)} temas organizados por bloque, con lectura guiada, resumen y esquema cuando está disponible.</p></article>
      <article><h3>Tests con explicación</h3><p class="muted">Preguntas por tema o bloque, corrección razonada y referencia al apartado del temario si existe.</p></article>
      <article><h3>Simulacros y repaso</h3><p class="muted">Simulacros con tiempo y penalización, repaso espaciado de fallos y estudio sin conexión.</p></article>
    </div>
    <h2>Temario oficial {esc(cfg['nombre'])}</h2>
    {temario}
    <h2>Cómo preparar {esc(cfg['nombre'])} con Testario</h2>
    <div class="steps">
      <div class="step">{primer_paso}</div>
      <div class="step"><strong>2. Estudio por tema</strong><span class="muted">Lee el apartado, revisa el resumen y practica las preguntas del tema.</span></div>
      <div class="step"><strong>3. Simulacro</strong><span class="muted">Entrena con tiempo y penalización reales de la convocatoria.</span></div>
      <div class="step"><strong>4. Repaso</strong><span class="muted">Vuelve a los fallos y dudas con repetición espaciada hasta el examen.</span></div>
    </div>
    {subpages}
    <div class="cta"><div><h2>Empieza a practicar {esc(cfg['nombre'])}</h2><p>Sin registro obligatorio. Tu progreso se queda en tu dispositivo.</p></div><a class="btn lime" href="../estudio.html?programa={esc(cfg['slug'])}">{esc(cfg['practica'])}</a></div>
    <h2>Preguntas frecuentes</h2>
    {faq_html}
  </main>
  <footer><div class="wrap"><nav aria-label="Otras oposiciones">{other}<a href="../">Inicio</a></nav><p>© 2026 Testario · Proyecto independiente de estudio · <a href="../legal.html#aviso-legal">Aviso legal</a> · <a href="../legal.html#privacidad">Privacidad</a></p></div></footer>
</body>
</html>
"""


TAI_SUBPAGINAS = ("test", "supuestos", "convocatoria")


def _subpagina_html(*, slug_ruta, title, description, eyebrow, h1, lead_html,
                    content_html, cta_title, cta_text, cta_label, faq,
                    other_tai_links, og_image_alt="Testario, estudio de oposiciones TAI 2026"):
    faq_html = "".join(f"<details><summary>{esc(q)}</summary><p>{esc(a)}</p></details>" for q, a in faq)
    ld_faq = {"@context": "https://schema.org", "@type": "FAQPage", "mainEntity": [
        {"@type": "Question", "name": q, "acceptedAnswer": {"@type": "Answer", "text": a}} for q, a in faq]}
    ld_crumb = {"@context": "https://schema.org", "@type": "BreadcrumbList", "itemListElement": [
        {"@type": "ListItem", "position": 1, "name": "Testario", "item": "../../"},
        {"@type": "ListItem", "position": 2, "name": "TAI 2026", "item": "../"},
        {"@type": "ListItem", "position": 3, "name": eyebrow.split("·")[-1].strip(), "item": "./"},
    ]}
    nav_tai = "".join(f'<a href="{esc(href)}">{esc(label)}</a>' for href, label in other_tai_links)
    return f"""<!doctype html>
<html lang="es">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="theme-color" media="(prefers-color-scheme: light)" content="#103f36">
  <meta name="theme-color" media="(prefers-color-scheme: dark)" content="#101c19">
  <meta name="description" content="{esc(description)}">
  <meta property="og:type" content="article">
  <meta property="og:site_name" content="Testario">
  <meta property="og:locale" content="es_ES">
  <meta property="og:title" content="{esc(title)}">
  <meta property="og:description" content="{esc(description)}">
  <meta property="og:url" content="./">
  <meta property="og:image" content="../../og-image.png">
  <meta property="og:image:alt" content="{esc(og_image_alt)}">
  <meta name="twitter:card" content="summary_large_image">
  <meta name="twitter:title" content="{esc(title)}">
  <meta name="twitter:description" content="{esc(description)}">
  <meta name="twitter:image" content="../../og-image.png">
  <link rel="canonical" href="./">
  <title>{esc(title)}</title>
  <link rel="icon" href="../../estudio-icon-192.png">
  <link rel="manifest" href="../../estudio.webmanifest">
  <script type="application/ld+json">{json.dumps(ld_faq, ensure_ascii=False)}</script>
  <script type="application/ld+json">{json.dumps(ld_crumb, ensure_ascii=False)}</script>
  <script>try{{var t=localStorage.getItem("opofuente-tema-v1");if(t==="light"||t==="dark")document.documentElement.dataset.theme=t}}catch(e){{}}</script>
  <style>{STYLE}</style>
</head>
<body>
  <a class="skip" href="#contenido">Ir al contenido</a>
  <header><div class="wrap bar"><a class="brand" href="../../">Testario</a><a class="btn" href="../../estudio.html?programa=tai">Empezar gratis</a></div></header>
  <main class="wrap" id="contenido" tabindex="-1">
    <nav aria-label="Ruta de navegación" class="muted" style="font-size:.9rem;margin-bottom:14px"><a href="../../">Inicio</a> · <a href="../">TAI 2026</a> · {esc(slug_ruta)}</nav>
    <p class="eyebrow">{esc(eyebrow)}</p>
    <h1>{esc(h1)}</h1>
    {lead_html}
    {content_html}
    <div class="cta"><div><h2>{esc(cta_title)}</h2><p>{esc(cta_text)}</p></div><a class="btn lime" href="../../estudio.html?programa=tai">{esc(cta_label)}</a></div>
    <h2>Preguntas frecuentes</h2>
    {faq_html}
  </main>
  <footer><div class="wrap"><nav aria-label="Secciones TAI y otras oposiciones"><a href="../">TAI 2026</a>{nav_tai}<a href="../../gsi/">GSI 2026</a><a href="../../cyl/">Soporte Informático CyL</a><a href="../../">Inicio</a></nav><p>© 2026 Testario · Proyecto independiente de estudio · <a href="../../legal.html#aviso-legal">Aviso legal</a> · <a href="../../legal.html#privacidad">Privacidad</a></p></div></footer>
</body>
</html>
"""


def generar_subpaginas_tai():
    program = json.loads((PROGRAMAS / "tai-2026.json").read_text(encoding="utf-8"))
    bloques = blocks_of(program)
    temas = program.get("temas", [])
    por_bloque = {}
    for tema in temas:
        por_bloque.setdefault(int(tema.get("bloque") or 0), []).append(tema)
    url_boe = program.get("url") or "https://www.boe.es/diario_boe/txt.php?id=BOE-A-2026-24839"
    fuente = program.get("fuente") or "BOE-A-2026-24839, Resolución de 24 de noviembre de 2026, anexo V"

    # 1. /tai/test/
    bloques_cards = "".join(
        f'<article><h3>Bloque {b["bloque"]} · {len(por_bloque.get(int(b["bloque"]), []))} temas</h3>'
        f'<p class="muted">{esc(b["titulo"])}</p></article>'
        for b in bloques
    )
    test_content = f"""
    <div class="grid" style="margin-top:26px">
      <article><h3>Tanda de 15 preguntas</h3><p class="muted">Sin registro obligatorio y sin tarjeta. Comprueba tu punto de partida por bloques en pocos minutos.</p></article>
      <article><h3>Corrección razonada</h3><p class="muted">Cada pregunta corregida incluye explicación y, cuando está disponible, referencia al apartado del temario o fuente oficial.</p></article>
      <article><h3>Estudio sin conexión</h3><p class="muted">Aplicación web instalable: descarga temas y tests para practicar en cualquier lugar y guarda tu progreso en tu dispositivo.</p></article>
    </div>
    <h2>Bloques incluidos en el test TAI 2026</h2>
    <div class="grid" style="grid-template-columns:repeat(auto-fit,minmax(220px,1fr))">{bloques_cards}</div>
    <h2>Cómo entrenar con los tests de TAI</h2>
    <div class="steps">
      <div class="step"><strong>1. Tanda inicial de 15 preguntas</strong><span class="muted">Detecta en qué bloques de los {len(temas)} temas necesitas reforzar más.</span></div>
      <div class="step"><strong>2. Práctica por bloque o tema</strong><span class="muted">Refuerza normativa (Bloque 1) o materias técnicas (Bloques 2, 3 y 4) a tu ritmo.</span></div>
      <div class="step"><strong>3. Simulacros con penalización 1/3</strong><span class="muted">Entrena en condiciones de examen: 120 minutos, cuestionario de 80+5 y supuesto de 20+5.</span></div>
      <div class="step"><strong>4. Repaso de fallos</strong><span class="muted">Vuelve a las preguntas falladas o dudosas con repetición espaciada antes de la prueba.</span></div>
    </div>
    <p class="muted">¿Buscas la parte práctica o las bases oficiales? Consulta <a href="../supuestos/">supuestos prácticos TAI resueltos</a>, la <a href="../convocatoria/">guía de la convocatoria TAI 2026</a> o vuelve a la <a href="../">página principal de TAI 2026</a>.</p>
    """
    test_html = _subpagina_html(
        slug_ruta="Test gratis",
        title="Test TAI gratis 2026 · Preguntas y simulacro | Testario",
        description="Haz 15 preguntas tipo test de TAI (C1) gratis, sin registro y con explicación. Entrena por bloques y estudia sin conexión.",
        eyebrow="TAI 2026 · Test gratis",
        h1="Test TAI gratis 2026: practica preguntas y simulacros",
        lead_html=(
            '<p class="lead">Empieza con una tanda gratuita de 15 preguntas de Técnico Auxiliar de Informática (C1), sin registro y con corrección razonada.</p>'
            '<p class="lead">Entrena los 4 bloques oficiales del temario (34 temas) y simula el ejercicio único con tiempo y penalización de 1/3 por error.</p>'
            '<p><a class="btn lime" href="../../estudio.html?programa=tai">Haz 15 preguntas gratis</a></p>'
        ),
        content_html=test_content,
        cta_title="Pon a prueba tu nivel en TAI 2026",
        cta_text="15 preguntas gratis para empezar, sin registro. Tu progreso se guarda en tu dispositivo.",
        cta_label="Haz 15 preguntas gratis",
        faq=[
            ("¿Tengo que registrarme para hacer el test TAI gratis?", "No. Puedes empezar una tanda de 15 preguntas sin crear cuenta ni introducir tarjeta; el progreso se conserva en tu dispositivo."),
            ("¿Las preguntas tienen explicación y referencia?", "Cada pregunta corregida muestra una explicación y, cuando está disponible, la referencia al apartado del temario o a la fuente. Las claves dudosas se señalan."),
            ("¿Puedo practicar simulacros con la penalización real?", "Sí. El ejercicio oficial resta 1/3 por respuesta errónea y exige al menos 25 de 50 puntos en cada parte; en Testario puedes entrenar con tiempo y penalización."),
            ("¿Puedo estudiar sin conexión a internet?", "Sí. La aplicación web instalable permite descargar temas, tests y material para estudiar sin conexión."),
        ],
        other_tai_links=[("../supuestos/", "Supuestos TAI"), ("../convocatoria/", "Convocatoria TAI 2026")],
    )

    # 2. /tai/supuestos/
    sup_content = """
    <div class="grid" style="margin-top:26px;grid-template-columns:repeat(auto-fit,minmax(260px,1fr))">
      <article>
        <h3>Itinerario II + III · Desarrollo de sistemas</h3>
        <p class="muted">Combina <strong>Tecnología básica</strong> (Bloque 2, 6 temas) con <strong>Desarrollo de sistemas</strong> (Bloque 3, 9 temas): modelado de datos, SQL, programación, POO, arquitecturas web y control de versiones.</p>
      </article>
      <article>
        <h3>Itinerario II + IV · Sistemas y comunicaciones</h3>
        <p class="muted">Combina <strong>Tecnología básica</strong> (Bloque 2, 6 temas) con <strong>Sistemas y comunicaciones</strong> (Bloque 4, 10 temas): administración de sistemas, almacenamiento y backup, redes, TCP/IP y seguridad.</p>
      </article>
    </div>
    <h2>Estructura oficial del supuesto práctico TAI</h2>
    <div class="card">
      <ul>
        <li><strong>Elección de itinerario:</strong> en el ejercicio único se elige un supuesto práctico entre dos opciones (bloques <strong>II+III</strong> o bloques <strong>II+IV</strong>).</li>
        <li><strong>Número de preguntas:</strong> <strong>20 preguntas evaluables + 5 de reserva</strong> (formato 20+5).</li>
        <li><strong>Tiempo conjunto:</strong> el cuestionario (80+5) y el supuesto (20+5) comparten una única sesión de <strong>120 minutos</strong>.</li>
        <li><strong>Penalización:</strong> cada respuesta errónea resta <strong>1/3</strong> del valor de un acierto.</li>
        <li><strong>Calificación mínima:</strong> cada parte se califica de 0 a 50 puntos y exige un mínimo de <strong>25 puntos</strong> para superar el ejercicio.</li>
      </ul>
    </div>
    <p class="muted">Fuente: {fuente} · <a href="{url_boe}" rel="noopener">consultar convocatoria oficial en el BOE</a>.</p>
    <h2>Cómo entrenar los supuestos paso a paso</h2>
    <div class="steps">
      <div class="step"><strong>1. Elige tu itinerario (II+III o II+IV)</strong><span class="muted">Centra la práctica en el perfil técnico que mejor se ajuste a tu base, sin descuidar el Bloque 2 común.</span></div>
      <div class="step"><strong>2. Resuelve bajo formato 20+5</strong><span class="muted">Lee el enunciado completo antes de responder y controla el tiempo compartido con el cuestionario.</span></div>
      <div class="step"><strong>3. Revisa la explicación de cada pregunta</strong><span class="muted">Comprueba por qué la opción correcta se ajusta al escenario y qué apartado del temario la respalda.</span></div>
      <div class="step"><strong>4. Mide el riesgo con penalización 1/3</strong><span class="muted">Identifica cuándo compensa arriesgar y cuándo dejar en blanco para asegurar el corte de 25 sobre 50.</span></div>
    </div>
    <p class="muted">Continúa preparando TAI 2026 en <a href="../test/">test TAI gratis</a>, revisa los datos oficiales en <a href="../convocatoria/">convocatoria TAI 2026</a> o vuelve a <a href="../">TAI 2026</a>.</p>
    """.format(fuente=esc(fuente), url_boe=esc(url_boe))
    sup_html = _subpagina_html(
        slug_ruta="Supuestos prácticos",
        title="Supuestos prácticos TAI (II+III y II+IV) | Testario",
        description="Practica supuestos prácticos TAI resueltos paso a paso: itinerarios II+III y II+IV, formato oficial 20+5 y penalización 1/3.",
        eyebrow="TAI 2026 · Supuestos prácticos",
        h1="Supuestos prácticos TAI resueltos: itinerarios II+III y II+IV",
        lead_html=(
            '<p class="lead">Prepara la segunda parte del ejercicio único de Técnico Auxiliar de Informática (C1) con supuestos tipo test organizados por los itinerarios oficiales II+III y II+IV.</p>'
            '<p class="lead">Formato oficial: 20 preguntas + 5 de reserva, con penalización de 1/3 por error y mínimo de 25 puntos sobre 50.</p>'
            '<p><a class="btn lime" href="../../estudio.html?programa=tai">Practicar supuestos TAI</a></p>'
        ),
        content_html=sup_content,
        cta_title="Entrena supuestos prácticos de TAI 2026",
        cta_text="Elige itinerario II+III o II+IV y revisa cada fallo con explicación en Testario.",
        cta_label="Probar supuesto en Testario",
        faq=[
            ("¿Qué diferencia hay entre los itinerarios II+III y II+IV?", "Ambos incluyen Tecnología básica (Bloque 2). El itinerario II+III añade Desarrollo de sistemas (Bloque 3) y el II+IV añade Sistemas y comunicaciones (Bloque 4)."),
            ("¿Cuántas preguntas tiene el supuesto práctico de TAI?", "Consta de 20 preguntas puntuables más 5 de reserva (20+5), dentro de un ejercicio único de 120 minutos junto al cuestionario."),
            ("¿Cuánto restan los fallos en el supuesto?", "Cada error resta 1/3 del valor de una respuesta correcta. La parte del supuesto se califica de 0 a 50 puntos y exige al menos 25."),
            ("¿Puedo acceder a los supuestos desde el móvil o sin internet?", "Sí. Testario es una aplicación web instalable que guarda tu progreso en el dispositivo y permite estudiar sin conexión."),
        ],
        other_tai_links=[("../test/", "Test TAI gratis"), ("../convocatoria/", "Convocatoria TAI 2026")],
    )

    # 3. /tai/convocatoria/
    temario_html = "".join(
        f'<section class="block"><h3>Bloque {b["bloque"]} · {esc(b["titulo"])}</h3><ul>'
        + "".join(
            f'<li><strong>{esc(t.get("id", ""))}</strong> · {esc(t.get("epigrafe", t.get("titulo", "")))}'
            + (f' <span class="muted">(Novedad 2026: {esc(t["novedad_2026"])})</span>' if t.get("novedad_2026") else "")
            + "</li>"
            for t in por_bloque.get(int(b["bloque"]), [])
        )
        + "</ul></section>"
        for b in bloques
    )
    conv_content = f"""
    <div class="grid" style="margin-top:26px">
      <article><h3>Plazas convocadas</h3><p class="muted"><strong>1.103 plazas</strong> de ingreso libre y <strong>310 plazas</strong> de promoción interna (PI), según la convocatoria BOE-A-2026-24839.</p></article>
      <article><h3>Ejercicio único · 120 min</h3><p class="muted">Cuestionario de <strong>80+5</strong> preguntas y supuesto práctico (II+III o II+IV) de <strong>20+5</strong> preguntas en la misma sesión.</p></article>
      <article><h3>Calificación y corte</h3><p class="muted">Cada error resta <strong>1/3</strong>. Cada parte se puntúa de 0 a 50 y exige un mínimo de <strong>25/50</strong> para aprobar.</p></article>
    </div>
    <h2>Resumen de datos verificados</h2>
    <div class="card">
      <ul>
        <li><strong>Referencia oficial:</strong> {esc(fuente)}.</li>
        <li><strong>Cuerpo:</strong> {esc(program.get("titulo", "Técnicos Auxiliares de Informática de la AGE (ingreso libre)"))}.</li>
        <li><strong>Plazas:</strong> 1.103 plazas libres y 310 de promoción interna.</li>
        <li><strong>Temario:</strong> {len(temas)} temas repartidos en {len(bloques)} bloques.</li>
        <li><strong>Estructura del examen:</strong> {esc(program.get("examen", ""))}</li>
        <li><strong>Enlace oficial:</strong> <a href="{esc(url_boe)}" rel="noopener">BOE-A-2026-24839 en el Boletín Oficial del Estado</a>.</li>
      </ul>
    </div>
    <h2>Temario oficial TAI 2026 ({len(temas)} temas)</h2>
    {temario_html}
    <p class="muted">Las bases, plazos y plantillas oficiales publicadas en el BOE y por el órgano convocante prevalecen siempre sobre cualquier material de práctica. Sigue con <a href="../test/">test TAI gratis</a>, <a href="../supuestos/">supuestos prácticos TAI</a> o vuelve a <a href="../">TAI 2026</a>.</p>
    """
    conv_html = _subpagina_html(
        slug_ruta="Convocatoria 2026",
        title="Convocatoria TAI 2026: BOE, temario y plazas | Testario",
        description="Guía de la convocatoria TAI 2026 (BOE-A-2026-24839): 1.103 plazas libres y 310 PI, 34 temas, 120 min, test 80+5 y supuesto 20+5.",
        eyebrow="TAI 2026 · Convocatoria oficial",
        h1="Convocatoria TAI 2026: plazas, examen y temario oficial",
        lead_html=(
            '<p class="lead">Datos clave verificados de la convocatoria de Técnico Auxiliar de Informática de la AGE (BOE-A-2026-24839): plazas, estructura del ejercicio único y los 34 temas oficiales.</p>'
            f'<p class="muted">Fuente: {esc(fuente)} · <a href="{esc(url_boe)}" rel="noopener">consultar convocatoria oficial en el BOE</a>.</p>'
            '<p><a class="btn lime" href="../../estudio.html?programa=tai">Empezar diagnóstico TAI</a></p>'
        ),
        content_html=conv_content,
        cta_title="Empieza tu diagnóstico TAI 2026",
        cta_text="Haz 15 preguntas gratis sin registro y detecta tus bloques prioritarios.",
        cta_label="Empezar diagnóstico TAI",
        faq=[
            ("¿Cuántas plazas se convocan en TAI 2026?", "La convocatoria BOE-A-2026-24839 recoge 1.103 plazas de ingreso libre y 310 de promoción interna (PI)."),
            ("¿Cuántos temas tiene el temario oficial?", "El temario oficial de TAI 2026 consta de 34 temas distribuidos en 4 bloques."),
            ("¿Cómo es el examen de TAI 2026?", "Es un ejercicio único de 120 minutos compuesto por un cuestionario de 80 preguntas (+5 de reserva) y un supuesto práctico a elegir entre II+III o II+IV de 20 preguntas (+5 de reserva). Cada error resta 1/3 y cada parte exige 25 puntos sobre 50."),
            ("¿Testario es un sitio oficial?", "No. Testario es un proyecto independiente de estudio. Consulta siempre el BOE y la web oficial del órgano convocante para plazos y resoluciones."),
        ],
        other_tai_links=[("../test/", "Test TAI gratis"), ("../supuestos/", "Supuestos TAI")],
    )

    salidas = {
        "test": test_html,
        "supuestos": sup_html,
        "convocatoria": conv_html,
    }
    for sub, contenido in salidas.items():
        target = APP / "tai" / sub / "index.html"
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_text(contenido, encoding="utf-8", newline="\n")
        print(target.relative_to(ROOT))


def main():
    import sys
    if "--solo-subpaginas-tai" in sys.argv[1:]:
        generar_subpaginas_tai()
        return
    for pid, cfg in CONFIG.items():
        program = json.loads((PROGRAMAS / f"{pid}.json").read_text(encoding="utf-8"))
        target = APP / cfg["slug"] / "index.html"
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_text(body_for(pid, program, cfg), encoding="utf-8", newline="\n")
        print(target.relative_to(ROOT))
    generar_subpaginas_tai()


if __name__ == "__main__":
    main()
