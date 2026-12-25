import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const read = async path => readFile(new URL(`../${path}`, import.meta.url), "utf8");
const app = async path => read(`app/${path}`);

test("extras U3b: CSS enlazado y precacheado como el resto del armazón", async () => {
  const [html, sw, py] = await Promise.all([
    app("estudio.html"), app("estudio-sw.mjs"), read("herramientas/empaquetar_estudio.py"),
  ]);
  assert.match(html, /<link rel="stylesheet" href="\.\/estudio-extras\.css">/);
  assert.match(sw, /"estudio-extras\.css"/);
  assert.match(py, /"estudio-extras\.css"/);
});

test("extras U3b: las vistas propias van envueltas en .of-extras", async () => {
  const mjs = await app("estudio.mjs");
  for (const view of ["agenda", "exam", "cases", "priorities", "library", "progress", "downloads"]) {
    assert.match(mjs, new RegExp(`setMain\\("${view}"[\\s\\S]{0,200}of-extras`), `${view} sin envoltura U3b`);
  }
  assert.match(mjs, /setQuestionMain\("open-practice"[\s\S]{0,200}of-extras/);
  assert.match(mjs, /agenda-status \$\{statusClass\}/);
  assert.match(mjs, /is-solved/);
  assert.match(mjs, /download-row\$\{saved \? " is-saved"/);
  assert.match(mjs, /panel progress-exams/);
});

test("extras U3b: CSS con tokens claro/oscuro para las siete vistas y el visor", async () => {
  const css = await app("estudio-extras.css");
  for (const sel of [".agenda-list", "#exam-form", ".exam-archive", "#clock", ".number-grid",
    ".case-filter", ".case-workspace", ".case-guide", ".practice", ".case-solution",
    ".exam-roadmap", ".priority-card", ".exam-signal", ".metrics", ".download-panel",
    ".download-row", ".pdf-shelf", ".pdf-topic", "study-pdf .pdf-toolbar", ".case-reader"]) {
    assert.ok(css.includes(sel), `falta ${sel} en estudio-extras.css`);
  }
  assert.match(css, /var\(--of-sheet\)/);
  assert.match(css, /var\(--of-brand\)/);
  assert.match(css, /@media \(max-width: 720px\)/);
  assert.match(css, /@media \(min-width: 1060px\)/);
  assert.doesNotMatch(css, /background:\s*(white|#fff\b)/i, "fondos fijos sin token en el CSS U3b");
});

test("extras U4 E: simulacro en curso con tokens, hoja y selección sin solo color", async () => {
  const css = await app("estudio-extras.css");
  // P0: la sesión de examen se acota por la señal del contrato y por el reloj;
  // «Siguiente» deja de caer al CSS antiguo (1,71:1) y usa el par de tokens.
  assert.match(css, /body\[data-sesion="examen"\] \.session-actions/);
  assert.match(css, /body\[data-sesion="examen"\] \.session-actions \.button\.primary/);
  assert.match(css, /\.button\.primary \{[^}]*background: var\(--of-brand\); color: var\(--of-onbrand\)/);
  assert.match(css, /#clock\.elapsed\.urgent/);
  // La elegida se reconoce sin color: anillo doble, letra llena y marca.
  assert.match(css, /\.option\.selected \{[^}]*box-shadow: inset 0 0 0 2px var\(--of-brand\)/);
  assert.match(css, /\.option\.selected::after \{[^}]*mask:/);
  // Hoja: respondida (anillo + barra), actual (contorno) y blanco se
  // distinguen por forma; con scroll propio, sin tapar la entrega.
  assert.match(css, /\.number-grid \{[^}]*max-height:/);
  assert.match(css, /button\[data-answered="true"\]::after \{[^}]*content: ""/);
  assert.match(css, /button\[aria-current="true"\] \{[^}]*outline: 3px solid var\(--of-brand\)/);
  assert.match(css, /\.number-grid button[^}]*min-width: 52px/);
  // P1: hoja plegada en una fila (genérica por <details> y por clase prevista).
  assert.match(css, /\.exam-sheet > summary/);
  assert.match(css, /details:has\(\.number-grid\) > summary/);
});

test("U7-I2 hoja (astra 3): filas completas, scroll solo de la rejilla y acciones fuera", async () => {
  const [css, mjs] = await Promise.all([app("estudio-extras.css"), app("estudio.mjs")]);
  // Sin el tope fijo de 22 rem que cortaba la fila 73–80 a 800×1280.
  // U9: 48dvh para que quepan las 80 casillas (con 36dvh solo se veían 66).
  assert.match(css, /\.number-grid \{[^}]*max-height: 48dvh/);
  assert.match(mjs, /const cap = Math\.floor\(innerHeight \* 0\.48\);/);
  // U9: si aun así sobra contenido, degradado discreto de «hay más».
  assert.match(css, /\.number-grid-wrap\.has-more-below::after \{[^}]*linear-gradient\(to bottom, transparent, var\(--of-sheet\)\)/);
  assert.match(css, /\.number-grid-wrap\.has-more-above::before \{[^}]*linear-gradient\(to top, transparent, var\(--of-sheet\)\)/);
  assert.match(mjs, /wrap\.classList\.toggle\("has-more-below", grid\.scrollTop \+ grid\.clientHeight < grid\.scrollHeight - 4\);/);
  assert.match(mjs, /<div class="number-grid-wrap">/);
  assert.doesNotMatch(css, /\.number-grid \{[^}]*22rem/);
  // fitExamSheet: altura inline a filas completas (padding + filas × alto + gaps).
  assert.match(mjs, /function fitExamSheet\(\) \{/);
  assert.match(mjs, /const rows = new Set\(cells\.map\(cell => cell\.offsetTop\)\)\.size;/);
  assert.match(mjs, /grid\.style\.height = `\$\{padTop \+ padBottom \+ shown \* cellHeight \+ \(shown - 1\) \* gap\}px`;/);
  // Desplazamiento mínimo solo de la rejilla (sin scrollIntoView global).
  assert.match(mjs, /grid\.scrollTop \+= activeRect\.top - \(gridRect\.top \+ padTop \+ outline\);/);
  assert.match(mjs, /grid\.scrollTop \+= activeRect\.bottom - \(gridRect\.bottom - padBottom - outline\);/);
  assert.doesNotMatch(mjs, /active\.scrollIntoView|querySelector\('\[aria-current="true"\]'\)\?\.scrollIntoView/);
  // Se ajusta al abrir (ontoggle) y tras cada render (saltos de pregunta).
  assert.match(mjs, /sheet\.ontoggle = refresh;/);
  assert.match(mjs, /previous\.refresh\(\);/);
  assert.match(mjs, /function refresh\(\) \{\s*if \(!sheet\.open\) \{\s*grid\.replaceChildren\(\);[\s\S]*?requestAnimationFrame\(fitExamSheet\);/);
  assert.match(mjs, /window\.addEventListener\("resize", fitExamSheet\);/);
  // Las acciones van fuera de la rejilla: tras su </div> en examNavigation.
  const nav = mjs.slice(mjs.indexOf("function examNavigation"), mjs.indexOf("function examNavigation") + 1400);
  const gridAt = nav.indexOf('class="number-grid"');
  const actionsAt = nav.indexOf('class="exam-sheet-actions"');
  assert.ok(gridAt >= 0 && actionsAt > gridAt, "faltan rejilla o acciones en examNavigation");
  assert.ok(nav.slice(gridAt, actionsAt).includes("</div>"), "las acciones no quedan fuera de la rejilla");
  assert.match(nav, /button\("Entregar simulacro", "submit-exam-sheet", "primary"\)/);
});

test("extras U5-F1: hoja visible en el primer pantallazo, kbd legible y casilla ≥44", async () => {
  const css = await app("estudio-extras.css");
  // (2) En una columna la fila compacta de la hoja va antes de la pregunta
  // (un toque para abrirla); en dos columnas no se reordena.
  assert.match(css, /@media \(max-width: 899px\) \{[^}]*\.session-grid \{ grid-template-columns: minmax\(0, 1fr\)/);
  assert.match(css, /\.session-grid > aside\.insight[^}]*order: -1/);
  // (2) Kbd del examen con tokens (no el --soft/--deep heredado, ilegible en oscuro).
  assert.match(css, /\.session-hints kbd \{[^}]*background: var\(--of-bg\)[^}]*color: var\(--of-ink\)/);
  // (3) Casilla del archivo de Simulacros a 20 px dentro de su etiqueta ≥48 px (UX-21).
  assert.match(css, /\.archive-filters input\[type="checkbox"\] \{ width: 20px; height: 20px;[^}]*min-height: 20px/);
  assert.equal(/\.archive-filters input\[type="checkbox"\] \{ width: 44px/.test(css), false);
});

test("extras U6-G2: sin hover se ocultan las pistas de teclado del examen", async () => {
  const css = await app("estudio-extras.css");
  assert.match(css, /@media \(hover: none\) \{[^}]*body\[data-sesion="examen"\] \.session-hints,[^}]*display: none; \}/);
});

test("U8 supuesto (astra 8): Tu planteamiento antes de Empezar, guía al final", async () => {
  const mjs = await app("estudio.mjs");
  const css = await app("estudio-extras.css");
  const detalle = mjs.slice(mjs.indexOf("async function prepareCase"), mjs.indexOf("async function openPractice"));
  // Planteamiento como tarjeta propia entre enunciado y acciones; la guía
  // plegada y los PDF quedan en el lateral, tras el inicio.
  const planteamiento = detalle.indexOf('class="panel case-draft"');
  const empezar = detalle.indexOf('"start-case"');
  const aside = detalle.indexOf("${asideHtml}");
  assert.ok(planteamiento >= 0 && empezar > planteamiento, "el planteamiento precede al inicio");
  // La guía plegada va dentro de asideHtml, que se inserta en el lateral tras
  // el planteamiento (y solo si hay guía o PDFs).
  assert.ok(detalle.includes("case-guide-fold"), "falta la guía plegable");
  assert.ok(aside > planteamiento, "el lateral va tras el planteamiento");
  assert.match(detalle, /Tu planteamiento <small>\(opcional\)<\/small>/);
  assert.match(detalle, /<textarea id="case-notes" rows="2"/);
  assert.match(detalle, /const autoFilas = \(\) => \{/);
  // En PC el enunciado ocupa dos filas junto al planteamiento y la guía.
  assert.match(css, /\.case-workspace > section\.panel:first-child \{ grid-row: span 2; \}/);
  assert.match(css, /\.case-draft #case-notes \{ width: 100%; min-height: 0; max-height: 38vh;/);
});

test("U8 copia (spark 7): recordatorio de una línea, descartable, sin notificar", async () => {
  const mjs = await app("estudio.mjs");
  const css = await app("estudio-extras.css");
  // Una línea en Copia de seguridad solo si la última copia tiene +7 días y
  // el aviso no se descartó hace poco; con Exportar y Descartar propios.
  assert.match(mjs, /function avisoCopia\(\) \{/);
  // D3: sin actividad todavía no se pide copia de nada.
  assert.match(mjs, /\$\{hasDetail \? avisoCopia\(\) : ""\}/);
  assert.match(mjs, /opofuente-ultima-copia-v1/);
  assert.match(mjs, /opofuente-aviso-copia-v1/);
  assert.match(mjs, /id="backup-nudge"/);
  assert.match(mjs, /id="backup-now">Exportar ahora<\/button>/);
  assert.match(mjs, /id="backup-later" aria-label="Descartar el recordatorio">Descartar<\/button>/);
  assert.match(mjs, /get\("backup-nudge"\)\?\.remove\(\);/);
  assert.match(css, /\.backup-nudge \{[^}]*flex-wrap: wrap;/);
  assert.match(css, /\.backup-nudge \.quiet \{ min-height: 44px; \}/);
});

test("U9 archivo de Simulacros: buscador visible al entrar y tarjeta oculta sin exámenes", async () => {
  const [css, mjs] = await Promise.all([app("estudio-extras.css"), app("estudio.mjs")]);
  // Abierta por defecto: el buscador se ve sin tocar la tarjeta.
  assert.match(mjs, /<details class="panel exam-archive" open>/);
  // Sin entradas, la tarjeta se retira entera en vez de quedar vacía.
  assert.match(mjs, /if \(!entries\.length\) \{ filter\?\.closest\("details"\)\?\.remove\(\); return; \}/);
  // Señal de despliegue pese al marcador oculto en .of-extras.
  assert.match(css, /\.exam-archive > summary::after \{[^}]*content: "›"/);
  assert.match(css, /\.exam-archive\[open\] > summary::after \{ transform: rotate\(90deg\) \}/);
  // Letra del examen alineada con la primera línea de la opción (36 px).
  assert.match(css, /body\[data-sesion="examen"\] \.option \.letter \{[^}]*margin-top: calc\(\(1\.45 \* 1\.1rem - 36px\) \/ 2\);/);
});

test("extras U4 E: supuestos a una columna en tablet y secundarias P2", async () => {
  const css = await app("estudio-extras.css");
  // P1: dos columnas solo en PC; en tablet el inicio va tras el enunciado.
  assert.match(css, /@media \(min-width: 1060px\) \{[^}]*\.case-workspace \{[^}]*grid-template-columns:/);
  assert.match(css, /\.case-workspace \{ display: contents; \}/);
  assert.match(css, /\.case-workspace \+ \.actions \{ order: 2; \}/);
  assert.match(css, /\.case-workspace > aside\.panel \{ order: 3;/);
  // P2/D3: las etiquetas de métricas no se parten a mitad de palabra; 2 columnas en estrecho.
  assert.doesNotMatch(css, /\.metrics dt \{[^}]*overflow-wrap: anywhere/);
  assert.match(css, /@media \(max-width: 479px\) \{\s*\.of main \.metrics \{ grid-template-columns: repeat\(2,/);
  assert.match(css, /\.actions:has\(> #export\)/);
  // P2: el catálogo nombra guardado y disponible; una acción principal.
  assert.match(css, /Disponible para descargar/);
  assert.match(css, /\.download-row \.actions \.button\.primary \{ flex: 1 1 11rem; \}/);
});
