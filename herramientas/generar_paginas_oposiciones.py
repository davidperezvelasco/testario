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
:root{color-scheme:light dark;--bg:#f5f6f1;--surface:#fff;--ink:#182f2a;--muted:#4e635b;--brand:#125346;--accent:#d8f39c;--line:#cbd8cf;--wrap:880px;--font:system-ui,"Segoe UI",Roboto,Arial,sans-serif}
@media(prefers-color-scheme:dark){:root{--bg:#0f1c18;--surface:#162923;--ink:#f2f7ee;--muted:#bbcfc3;--brand:#a1e4c4;--line:#2b4a40}}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--ink);font:17px/1.65 var(--font)}a{color:var(--brand)}.wrap{width:min(100% - 32px,var(--wrap));margin:auto}
header{border-bottom:1px solid var(--line);background:var(--surface)}.bar{display:flex;justify-content:space-between;align-items:center;min-height:64px;gap:16px}.brand{font-weight:800;text-decoration:none;color:var(--ink);font-size:1.15rem}.btn{display:inline-block;background:var(--brand);color:#fff;padding:11px 18px;border-radius:11px;text-decoration:none;font-weight:750}.btn.lime{background:var(--accent);color:#12362d}
@media(prefers-color-scheme:dark){.btn{color:#102f26}}
main{padding:44px 0 60px}.eyebrow{text-transform:uppercase;letter-spacing:.1em;font-size:.78rem;font-weight:800;color:var(--brand);margin:0 0 10px}h1{font-size:clamp(2rem,5vw,3.1rem);line-height:1.08;letter-spacing:-.035em;margin:0 0 18px}h2{font-size:1.55rem;letter-spacing:-.02em;margin:38px 0 12px}h3{font-size:1.08rem;margin:0 0 6px}.lead{font-size:1.12rem;color:var(--muted);max-width:72ch}.card{background:var(--surface);border:1px solid var(--line);border-radius:18px;padding:22px;margin:18px 0}.grid{display:grid;grid-template-columns:repeat(3,1fr);gap:14px}.grid article{background:var(--surface);border:1px solid var(--line);border-radius:16px;padding:18px}.muted{color:var(--muted)}.block{margin:20px 0}.block h3{color:var(--brand)}.block ul{margin:8px 0 0;padding-left:20px}.block li{margin:5px 0}.cta{background:linear-gradient(135deg,#0f473b,#1c6350);color:#f2f7ee;border-radius:20px;padding:28px;margin:34px 0;display:flex;flex-wrap:wrap;gap:16px;justify-content:space-between;align-items:center}.cta p{margin:0;color:#d5e8dc}.cta h2{margin:0 0 4px;color:#fff}details{background:var(--surface);border:1px solid var(--line);border-radius:12px;padding:14px 16px;margin:9px 0}summary{font-weight:700;cursor:pointer}details p{margin:8px 0 0;color:var(--muted)}footer{border-top:1px solid var(--line);padding:24px 0 38px;color:var(--muted);font-size:.9rem}footer nav{display:flex;flex-wrap:wrap;gap:14px}footer a{text-decoration:none}.steps{counter-reset:p;display:grid;gap:12px}.step{border-left:3px solid var(--brand);padding-left:14px}.step strong{display:block}
@media(max-width:740px){.grid{grid-template-columns:1fr}.bar .btn{padding:9px 12px;font-size:.9rem}}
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
  <style>{STYLE}</style>
</head>
<body>
  <header><div class="wrap bar"><a class="brand" href="../">Testario</a><a class="btn" href="../estudio.html?programa={esc(cfg['slug'])}">Empezar gratis</a></div></header>
  <main class="wrap">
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
      <div class="step"><strong>1. Diagnóstico</strong><span class="muted">Haz una tanda de 15 preguntas para detectar tus bloques débiles.</span></div>
      <div class="step"><strong>2. Estudio por tema</strong><span class="muted">Lee el apartado, revisa el resumen y practica las preguntas del tema.</span></div>
      <div class="step"><strong>3. Simulacro</strong><span class="muted">Entrena con tiempo y penalización reales de la convocatoria.</span></div>
      <div class="step"><strong>4. Repaso</strong><span class="muted">Vuelve a los fallos y dudas con repetición espaciada hasta el examen.</span></div>
    </div>
    <div class="cta"><div><h2>Empieza a practicar {esc(cfg['nombre'])}</h2><p>Sin registro obligatorio. Tu progreso se queda en tu dispositivo.</p></div><a class="btn lime" href="../estudio.html?programa={esc(cfg['slug'])}">{esc(cfg['practica'])}</a></div>
    <h2>Preguntas frecuentes</h2>
    {faq_html}
  </main>
  <footer><div class="wrap"><nav aria-label="Otras oposiciones">{other}<a href="../">Inicio</a></nav><p>© 2026 Testario · Proyecto independiente de estudio · <a href="../legal.html#aviso-legal">Aviso legal</a> · <a href="../legal.html#privacidad">Privacidad</a></p></div></footer>
</body>
</html>
"""


def main():
    for pid, cfg in CONFIG.items():
        program = json.loads((PROGRAMAS / f"{pid}.json").read_text(encoding="utf-8"))
        target = APP / cfg["slug"] / "index.html"
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_text(body_for(pid, program, cfg), encoding="utf-8", newline="\n")
        print(target.relative_to(ROOT))


if __name__ == "__main__":
    main()
