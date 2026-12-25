import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const read = async path => readFile(new URL(`../${path}`, import.meta.url), "utf8");

test("práctica U3a: CSS enlazado en HTML, SW y empaquetado", async () => {
  const [html, sw, pack] = await Promise.all([
    read("app/estudio.html"), read("app/estudio-sw.mjs"), read("herramientas/empaquetar_estudio.py"),
  ]);
  assert.match(html, /estudio-practica\.css/);
  assert.match(sw, /"estudio-practica\.css"/);
  assert.match(pack, /"estudio-practica\.css"/);
});

test("práctica U3a: envoltorios solo en Tests, Repaso, sesión y resultados de test", async () => {
  const mjs = await read("app/estudio.mjs");
  assert.match(mjs, /id="study-form" class="panel pr-setup"/);
  // U5-F3 añadió .pad al panel de Repaso; el padding propio de .pr-review sigue aplicando.
  assert.match(mjs, /<section class="panel pad pr-review">/);
  assert.match(mjs, /panel result-panel \$\{mode === "study" \|\| mode === "review" \? "pr-result"/);
  // UX-27: la sesión de práctica incluye Supuestos y la corrección, todos los modos.
  assert.match(mjs, /\$\{!exam \? "pr-session" : ""\}/);
  assert.match(mjs, /<div class="session-grid pr-session">/);
});

test("práctica U3a: el CSS usa los tokens claro/oscuro y acota la sesión", async () => {
  const css = await read("app/estudio-practica.css");
  for (const selector of [".pr-setup", ".pr-review", ".pr-result", ".pr-session .option.correct",
    ".pr-session .option.wrong", ".corrected-option.incorrect", ".answer-why-not", ".mark-menu"]) {
    assert.ok(css.includes(selector), `falta ${selector}`);
  }
  assert.match(css, /var\(--of-brand\)/);
  assert.match(css, /var\(--of-sheet\)/);
  assert.match(css, /prefers-reduced-motion/);
  assert.match(css, /max-width: 620px/);
  // Sin colores claros fijos de estudio.css para el tema oscuro.
  assert.equal(/#fff\b|background: white/.test(css), false);
});

test("práctica U4-D P0: la corrección no tiñe el fondo completo, solo elección y clave", async () => {
  const css = await read("app/estudio-practica.css");
  // Panel neutro al corregir (sin rosa/verde de fondo completo).
  assert.match(css, /\.question-panel:has\(> \.corrected-option\) \{ background: var\(--of-sheet\)/);
  assert.equal(/question-panel:has\([^)]*\) \{[^}]*--of-(pink|soft)/.test(css), false);
  assert.equal(/\.corrected-option\.(incorrect|accepted) \{[^}]*background/.test(css), false);
  // La señal queda en la opción elegida/clave y en el borde de la corrección.
  assert.match(css, /\.option\.selected\.wrong \{ border-color: var\(--of-red\)/);
  assert.match(css, /\.option\.correct \{ border-color: var\(--of-brand\)/);
  assert.match(css, /\.corrected-option\.incorrect \{ border-inline-start-color: var\(--of-red\)/);
  // U5-F1: el foco programático al mostrar la explicación no pinta rectángulo
  // (el título es tabindex="-1"); el foco visible de teclado vive en tokens.
  assert.match(css, /\.insight h2:focus \{ outline: none; \}/);
  assert.equal(/\.insight h2:focus \{ outline: 3px solid/.test(css), false);
});

test("práctica U4-D P0: pie sin barra global con señal de sesión y aviso sobre el pie", async () => {
  const css = await read("app/estudio-practica.css");
  // Contrato U4: body[data-sesion] (lo pone C; la barra la oculta A).
  assert.match(css, /\.of\[data-sesion\] \.question-workspace:has\(\.pr-session\) \.session-actions \{ bottom: env\(safe-area-inset-bottom\)/);
  assert.match(css, /\.of\[data-sesion\] main:has\(\.pr-session\) \{ padding-bottom: calc\(104px/);
  // «Duda guardada.» (#notification) nunca sobre las acciones de la sesión.
  assert.match(css, /\.of:has\(\.pr-session\) #notification \{/);
  assert.match(css, /\.of\[data-sesion\]:has\(\.pr-session\) #notification \{ bottom: calc\(92px/);
});

test("práctica U4-D P1: Tests en dos filas de campos y resultado con texto AA en oscuro", async () => {
  const css = await read("app/estudio-practica.css");
  // 8 campos sin plegar = 2 filas en tablet; si C pliega en <details>, su
  // resumen se lee con objetivo táctil completo.
  assert.match(css, /\.pr-setup#study-form \.form-grid \{ grid-template-columns: repeat\(4,/);
  assert.match(css, /\.pr-setup details > summary \{[^}]*min-height: 48px/);
  // estudio.css tiñe «.panel > p» con el gris antiguo sin variante oscura.
  assert.match(css, /\.pr-result \.result-rate \{[^}]*color: var\(--of-ink\)/);
  assert.match(css, /\.pr-result > p \{ color: var\(--of-ink\)/);
});

test("práctica U5-F1: Repaso con aire, jerarquía claro/oscuro, casilla ≥44 y Programa sin truncar", async () => {
  const css = await read("app/estudio-practica.css");
  // (1) .pr-review/.pr-result sin padding: el panel de tokens va a 0 sin .pad.
  assert.match(css, /\.pr-review, \.of \.pr-result \{ max-width: 800px; padding: clamp\(18px, 3vw, 28px\)/);
  // (1) Secundaria con nombre propio en Repaso y respaldo sin clases de F3:
  // el botón plano hace de secundario y el primero, de principal si falta uno.
  assert.match(css, /\.pr-review \.button\.secondary,[^}]*\{[^}]*background: var\(--of-sheet\)/);
  assert.match(css, /\.pr-review \.button:not\(\.primary\):not\(\.quiet\) \{[^}]*background: var\(--of-sheet\)/);
  assert.match(css, /\.pr-review \.actions:not\(:has\(> \.button\.primary\)\) > \.button:first-of-type \{[^}]*background: var\(--of-brand\)/);
  // (3) Casilla de Tests a 20 px dentro de su etiqueta de 48 px (UX-21).
  assert.match(css, /\.pr-setup \.actions input\[type="checkbox"\] \{[^}]*width: 20px; height: 20px;[^}]*min-height: 20px/);
  assert.equal(/input\[type="checkbox"\] \{[^}]*width: 44px/.test(css), false);
  // (4) Programa a dos columnas en la primera rejilla: «Todos los programas» entero.
  assert.match(css, /\.pr-setup#study-form > \.form-grid > \.field:first-child \{ grid-column: span 2; \}/);
});

test("práctica U6-G2: sin hover se ocultan las pistas de teclado de la sesión", async () => {
  const css = await read("app/estudio-practica.css");
  assert.match(css, /@media \(hover: none\) \{\s*\.of \.question-workspace:has\(\.pr-session\) \.session-actions \.session-hints \{ display: none; \}/);
});

test("tokens U5-F1: foco programático sin rectángulo y foco de teclado conservado", async () => {
  const css = await read("app/estudio-tokens.css");
  const practica = await read("app/estudio-practica.css");
  // El foco visible de teclado en controles sigue existiendo.
  assert.match(css, /\.of :focus-visible \{ outline: 3px solid var\(--of-focus\)/);
  // Lo programático no visible y main (tabindex="-1") quedan sin rectángulo.
  assert.match(css, /\.of :focus:not\(:focus-visible\) \{ outline: none; \}/);
  assert.match(css, /\.of main:focus \{ outline: none; \}/);
  // El título «Explicación» tras responder tampoco lo pinta.
  assert.match(practica, /\.insight h2:focus \{ outline: none; \}/);
});

test("U8 banco perezoso (deepseek 1): Tests no carga al abrir, solo al usar", async () => {
  const mjs = await read("app/estudio.mjs");
  // Sin carga en el montaje: los recuentos salen del índice (studyIndex).
  assert.equal(/updateFilters\(\);\s*\n\s*questions\(\)\.then\(rows => \{/.test(mjs), false);
  // El banco se pide una sola vez por selección al personalizar o al empezar
  // el test (carga acotada C: clave de selección en poolKey).
  assert.match(mjs, /const cargarBanco = \(\) => \{/);
  assert.match(mjs, /if \(pool && poolKey === key\) \{ showActualCount\(\); return; \}/);
  assert.match(mjs, /pool = rows;\s*\n\s*poolKey = key;\s*\n\s*showActualCount\(\);/);
  assert.match(mjs, /cargarBanco\(\);/);
  assert.match(mjs, /const bank = pool && poolKey === key \? pool : await/);
  assert.match(mjs, /const wantedFor = data => \{/);
  // Qué estudiar: sin banco al abrir; solo con «Mis fallos y repasos».
  assert.match(mjs, /if \(sort\.value === "mine"\) ensurePersonal\(\);/);
  assert.equal(/if \(cards\.size\) Promise\.all\(\[questions\(\)/.test(mjs), false);
  assert.match(mjs, /if \(personal\.cargando \|\| personal\.ready\) return;/);
  // Mi progreso: pinta primero y rellena los pendientes después.
  assert.match(mjs, /<dd id="progress-pending" aria-live="polite">…<\/dd>/);
  assert.match(mjs, /if \(hasDetail\) countProgramProgress\(programScope\(programa\), fallidas\);/);
  assert.match(mjs, /const pendingSlot = get\("progress-pending"\)/);
  // Arranque: el catálogo sale del SW (revalidado en fondo), sin no-cache.
  assert.match(mjs, /directory = await json\("indice\.json"\);/);
});

test("U7-I2 Tests (astra 4): programa de Inicio/Temas preseleccionado; la sesión manda", async () => {
  const mjs = await read("app/estudio.mjs");
  // Mapeo programa activo → ámbito desde directory.programs; "" (Todos) nunca se preselecciona.
  assert.match(mjs, /const studyScopeForProgram = program => programScope\(program\);/);
  assert.match(mjs, /const programScope = id => programEntry\(id\)\?\.scope \?\? "";/);
  assert.match(mjs, /if \(scope === "gsi"\) return/);
  assert.match(mjs, /option\("", "Todos los programas"\)/);
  // Solo al entrar a Tests desde Inicio/Temas; en Temas manda su selector visible.
  assert.match(mjs, /const guidedProgram = activeView === "guided" \? document\.querySelector\("#guided-program"\)\?\.value : "";/);
  assert.match(mjs, /studyScopePreselect = view === "study" && \(activeView === "home" \|\| activeView === "guided"\) \? studyScopeForProgram\(guidedProgram \|\| libraryChoice\.program\) : "";/);
  // Con configuración guardada en la sesión (incl. «Todos» expreso) prevalece
  // la guardada; la preselección se consume una vez y updateFilters recalcula.
  assert.match(mjs, /\} else if \(studyScopePreselect\) scope\.value = studyScopePreselect;/);
  assert.match(mjs, /if \(studyScopePreselect\) studyScopePreselect = "";\s*\n\s*updateFilters\(\);/);
});

test("U9 letra de la opción alineada con la primera línea (práctica)", async () => {
  const css = await read("app/estudio-practica.css");
  // Centro del círculo (36 px) sobre el centro de la primera línea
  // (interlineado 1,45 × 1,1 rem), en vez de 1 px bajo el borde superior.
  assert.match(css, /\.pr-session \.option \.letter \{[^}]*margin-top: calc\(\(1\.45 \* 1\.1rem - 36px\) \/ 2\);/);
  assert.doesNotMatch(css, /\.pr-session \.option \.letter \{[^}]*margin-top: 1px/);
});

async function pageBlock(from, to) {
  const source = (await read("app/estudio.mjs")).replaceAll("\r\n", "\n");
  const start = source.indexOf(from), end = source.indexOf(to, start);
  assert.ok(start >= 0 && end > start, from);
  return source.slice(start, end);
}
const run = (block, scope, tail) => new Function(...Object.keys(scope), `${block}\n${tail}`)(...Object.values(scope));

test("corrección: acierto, fallo y blanco se dicen con texto, también en el título enfocado", async () => {
  const verdicts = await pageBlock("// El resultado se dice con palabras", "function questionPdfAction");
  const body = await pageBlock("function answerBody(", "async function attachTheory");
  const nothing = () => "";
  const scope = {
    gradable: q => Number.isInteger(q.c), letter: i => "ABCD"[i], readingInline: text => text, readingText: text => text,
    questionPrompt: text => text, shortContext: text => text, esc: text => text, directory: {}, answerProof: () => "Plantilla oficial",
    explanationBlocks: () => ({ main: "Motivo" }), questionPdfTopic: () => null, sectionForQuestion: () => null,
    definitions: () => [], searchKey: text => text, avisoVigencia: nothing, whyNot: nothing, questionOptions: nothing,
    questionSource: nothing, collectionQuestionLinks: nothing, external: nothing, glossaryDetails: nothing,
  };
  const { correctedQuestion, answerBody } = run(`${verdicts}\n${body}`, scope, "return { correctedQuestion, answerBody };");
  const q = { e: "¿Cuál?", o: ["uno", "dos"], c: 0, keyUrl: "https://example.org/clave" };
  const proposed = { ...q, keyState: "propuesta" };
  const shown = html => /<p class="answer-verdict">(.*?)<\/p>/.exec(html)?.[1].replace(/<[^>]+>/g, "").trim();
  const focused = html => /<h2 id="feedback-title" tabindex="-1">(.*?)<\/h2>/.exec(html)[1].replace(/<[^>]+>/g, "");
  for (const [question, choice, visible, text] of [
    [q, 0, "✓ Correcta", "Correcta"], [q, 1, "✗ Incorrecta", "Incorrecta"], [q, undefined, "En blanco", "En blanco"],
    [proposed, 0, "✓ Coincide con la respuesta propuesta", "Coincide con la respuesta propuesta"],
    [proposed, 1, "✗ No coincide con la respuesta propuesta", "No coincide con la respuesta propuesta"], [proposed, undefined, "En blanco", "En blanco"],
  ]) {
    const corrected = correctedQuestion(question, choice);
    assert.equal(shown(corrected), visible);
    assert.ok(corrected.indexOf("answer-verdict") < corrected.indexOf("answer-letter"), "sobre la opción");
    assert.equal(corrected.match(/en blanco/gi)?.length ?? 0, choice === undefined ? 1 : 0, "se dice una sola vez");
    assert.equal(focused(answerBody(question, choice)), `${text}. Explicación`);
  }
  const unkeyed = { e: "¿Cuál?", o: ["uno", "dos"] };
  for (const choice of [0, undefined]) assert.equal(shown(correctedQuestion(unkeyed, choice)), undefined);
  assert.doesNotMatch(answerBody(unkeyed, 0), /Correcta|Incorrecta|En blanco/);
  // El simulacro no revela nada antes de entregar.
  assert.match(await read("app/estudio.mjs"), /const reveal = !exam && answered;/);
});

test("simulacro: un examen propone el formato de su programa, no el de la oposición activa", async () => {
  const block = await pageBlock("/* Defecto por programa", "function examSetup");
  const programs = [
    { id: "tai-2026", scope: "tai", exam: { questions: 80, minutes: 120, denom: 3 } },
    { id: "cyl-soporte-2026", scope: "cyl", exam: { questions: 80, minutes: 97, denom: 4 } },
    { id: "gsi-2026", scope: "gsi", exam: { questions: 100, minutes: 100, denom: 3 } },
  ];
  programs[0].exam.timedQuestions = 100;
  const index = await read("publicacion/web/estudio-datos/indice.json").then(JSON.parse, () => null);
  const published = index?.examsFile ? JSON.parse(await read(`publicacion/web/estudio-datos/${index.examsFile}`)) : [];
  const catalog = [{ id: "INAP · GSI libre 2016", title: "GSI libre 2016", count: 159 },
    { id: "madrid-aux-tic-2026", title: "Madrid · Auxiliar TIC 2026", count: 10 },
    { id: "acid-tai-li-2019", title: "TAI oficial", count: 159 }, { id: "cyl", title: "CyL", count: 80 },
    { id: "enorme", title: "TAI", count: 400 }, { id: "oficial", title: "GSI", count: 100, minutes: 45, denom: 0 },
    ...(Array.isArray(published) ? published : published.exams ?? [])];
  const formats = active => catalog.map(run(block, {
    directoryPrograms: () => programs, programEntry: id => programs.find(p => p.id === id),
    getProgram: () => active, fallbackPrograms: programs,
  }, "return formatoExamen;"));
  const own = formats("tai-2026");
  for (const p of programs) assert.deepEqual(formats(p.id), own, p.id);
  assert.deepEqual(own.slice(0, 6).map(({ minutes, denom }) => [minutes, denom]),
    [[159, 3], [12, 3], [191, 3], [97, 4], [240, 3], [45, 0]]);
  own.forEach(({ minutes, denom }, i) => {
    assert.ok(minutes >= 1 && minutes <= 240, catalog[i].id);
    if (catalog[i].minutes) assert.equal(minutes, catalog[i].minutes, catalog[i].id);
    if (catalog[i].denom != null) assert.equal(denom, catalog[i].denom, catalog[i].id);
  });
});

test("PDF fijado: antes de responder solo vuelve en la pregunta consultada", async () => {
  const source = await read("app/estudio.mjs");
  const condition = /bindQuestionPdf\(aidQuestion, (\(s\.pdfPinned[^\n]*?) \|\|\r?\n/.exec(source)[1];
  const opens = new Function("s", "reveal", `return Boolean(${condition});`);
  for (const pinned of [false, true]) for (const reveal of [false, true]) for (const consulted of [false, true])
    for (const newOnly of [false, true]) {
      assert.equal(opens({ pdfPinned: pinned, index: 1, newOnly, consulted: { 0: true, ...(consulted && { 1: true }) } }, reveal),
        pinned && (reveal || consulted), `${pinned} ${reveal} ${consulted} ${newOnly}`);
    }
});

test("simulacro: cambiar de programa aplica su formato de examen", async () => {
  const block = await pageBlock("/* Defecto por programa", "function startQuickCards");
  // Índice publicado si está; si no, los mismos formatos.
  const programs = await read("publicacion/web/estudio-datos/indice.json").then(text => JSON.parse(text).programs, () => [
    { id: "tai-2026", scope: "tai", name: "TAI", exam: { questions: 80, minutes: 120, denom: 3 } },
    { id: "cyl-soporte-2026", scope: "cyl", name: "CyL", exam: { questions: 80, minutes: 97, denom: 4 } },
    { id: "gsi-2026", scope: "gsi", name: "GSI", exam: { questions: 100, minutes: 100, denom: 3 } },
  ]);
  // Con el índice publicado antes del campo, el ritmo sale de la reserva de la app.
  const fallback = [{ id: "tai-2026", exam: { questions: 80, minutes: 120, timedQuestions: 100, denom: 3 } }];
  let active = "tai-2026";
  const count = { value: "", set innerHTML(html) { this.value = /value="(\d+)" selected/.exec(html)[1]; } };
  const elements = { block: { value: "" }, program: { value: "" }, origin: { value: "" }, count,
    minutes: { value: "" }, denom: { value: "" }, orientativas: { checked: false } };
  const nodes = new Map([["exam-form", { elements }]]);
  const paper = { id: "oficial", title: "Oficial", minutes: 45, denom: 2, count: 10 };
  const scope = {
    fallbackPrograms: fallback,
    programEntry: id => programs.find(p => p.id === id), directoryPrograms: () => programs,
    getProgram: () => active, programScope: id => programs.find(p => p.id === id).scope,
    directory: { blocks: [], exams: [paper] }, pausedExam: null, number: new Intl.NumberFormat("es-ES"),
    setMain() {}, heading: () => "", option: () => "", blockOptions: () => "", keyTag: () => "", esc: text => text,
    countOptions: (numbers, selected) => numbers.map(n => `<option value="${n}" ${n === selected ? "selected" : ""}>`).join(""),
    matchesStudyScope: () => false, external: () => "", orientativePaper: () => false, examArchive() {},
    get: id => nodes.get(id) ?? (id === "exam-resume" || id === "exam-discard" || id === "exam-printable" ? null :
      nodes.set(id, {}).get(id)),
  };
  run(block, scope, "examSetup();");
  const shown = () => [Number(count.value), Number(elements.minutes.value), Number(elements.denom.value)];
  const choose = program => { elements.program.value = program; elements.program.onchange(); };
  const format = id => {
    const { questions, denom } = programs.find(p => p.id === id).exam;
    return [questions, { "tai-2026": 96, "cyl-soporte-2026": 97, "gsi-2026": 100 }[id], denom];
  };
  for (const p of programs) {
    choose(p.scope);
    assert.deepEqual(shown(), format(p.id), p.id);
    assert.equal(active, "tai-2026", "la oposición activa no cambia");
  }
  choose("");
  assert.deepEqual(shown(), format("tai-2026"), "«Todos los programas» usa la oposición activa");

  choose("cyl");
  elements.origin.value = paper.id;
  elements.origin.onchange();
  assert.deepEqual([elements.minutes.value, elements.denom.value], [45, "2"]);
  elements.origin.value = "";
  elements.origin.onchange();
  assert.deepEqual(shown(), format("cyl-soporte-2026"), "vuelve al programa del formulario");

  elements.minutes.value = 33;
  elements.block.value = "b1";
  elements.block.onchange?.();
  assert.equal(elements.minutes.value, 33, "cambiar de bloque conserva los ajustes");

  // Cambiar la cantidad recalcula al ritmo del examen y lo explica.
  const note = () => nodes.get("exam-note").textContent;
  for (const [program, minutes] of [["tai", [18, 36, 60, 96, 120]], ["cyl", [18, 36, 61, 97, 121]], ["gsi", [15, 30, 50, 80, 100]]]) {
    choose(program);
    [15, 30, 50, 80, 100].forEach((n, i) => {
      count.value = String(n);
      elements.count.onchange();
      assert.equal(elements.minutes.value, minutes[i], `${program} ${n}`);
    });
  }
  const pick = n => { count.value = String(n); elements.count.onchange(); };
  choose("tai");
  pick(80);
  assert.match(note(), /96 min: parte proporcional de los 120 oficiales\./);
  pick(100);
  assert.doesNotMatch(note(), /oficiales\./);
  pick(15);
  elements.minutes.value = "40";
  elements.minutes.oninput();
  assert.doesNotMatch(note(), /min:/, "con minutos a mano no se habla de proporción");
  elements.origin.value = paper.id;
  elements.origin.onchange();
  elements.origin.value = "";
  elements.origin.onchange();
  assert.equal(elements.minutes.value, 18, "al volver manda la cantidad elegida");
});

test("hojas: cerradas sin casillas, páginas de 100 y saltos por posición original", async () => {
  const block = await pageBlock("const gradable =", "const button =") +
    await pageBlock("function examNavigation", "// Se reutiliza la rejilla") +
    await pageBlock("function resultSheet", "function showResult");
  const { studyNavigation, examNavigation, resultSheet, sheetPage } = run(block, { button: () => "" },
    "return { studyNavigation, examNavigation, resultSheet, sheetPage };");
  const s = { questions: Array.from({ length: 20135 }, (_, i) => ({ id: i, c: 1 })), answers: { 0: 1, 20011: 0 } };
  for (const html of [studyNavigation(s, 2), resultSheet(s), examNavigation(s, 2)]) {
    assert.doesNotMatch(html, /data-(?:result-)?index=/);
    assert.match(html, /20133 en blanco/);
  }
  assert.deepEqual(sheetPage(s, "bad", undefined, 0).indices, [20011]);
  assert.deepEqual(sheetPage(s, "blank", undefined, 101).indices, Array.from({ length: 100 }, (_, i) => i + 101));
  const last = sheetPage(s, "all", undefined, 20134);
  assert.deepEqual([last.page, last.pages, last.indices.length, last.indices.at(-1)], [201, 202, 35, 20134]);
  assert.equal(sheetPage(s, "all", 0, 20134).indices.length, 100);
  s.answers[20011] = 1;
  assert.deepEqual(sheetPage(s, "bad", 1, 20011).indices, []);
  assert.deepEqual(sheetPage(s, "flag", undefined, 0).indices, []);
  s.flags = { 1: true, 205: true };
  assert.deepEqual(sheetPage(s, "flag", undefined, 0).indices, [1, 205]);
  assert.match(examNavigation(s, 2), /20133 en blanco · 2 para revisar/);
  assert.match(examNavigation(s, 2), /data-sheet-filter="flag">Para revisar/);
});

test("Temas y Tests comparten el veredicto, las opciones, los ejemplos y la procedencia", async () => {
  const code = await pageBlock("const gradable =", "const button =") +
    await pageBlock("function questionOptions", "function whyNot") +
    await pageBlock("// El resultado se dice con palabras", "function correctedQuestion") +
    await pageBlock("function answerProof", "function answerBody");
  const view = await read("app/estudio-tema-vista.mjs");
  const correction = view.slice(view.indexOf("  function correction("), view.indexOf("  function distractores("));
  const examples = view.slice(view.indexOf("  function examples("), view.indexOf("  async function catalog("));
  const identity = text => text, empty = () => "";
  const ui = run(code + correction + examples, { letter: identity, inline: identity, esc: identity, reading: identity,
    readingInline: identity, questionPrompt: identity, source: empty, context: empty, icoCheck: "", icoCross: "", chev: "" },
    "return { questionOptions, correction, examples, answerVerdict };");
  const q = { id: "p", c: 0, o: ["uno", "dos"], keyState: "propuesta" };
  for (const choice of [0, 1]) {
    const answer = { correct: choice === 0, choice };
    const options = ui.questionOptions(q, choice, true);
    assert.match(options, /Respuesta propuesta/);
    assert.doesNotMatch(ui.questionOptions(q, choice, false), /propuesta/);
    for (const repeat of [true, false]) {
      const shown = ui.correction(q, answer, repeat);
      assert.match(shown, choice ? /No coincide con la respuesta propuesta/ : /Coincide con la respuesta propuesta/);
      assert.doesNotMatch(options + shown, /correcta/i);
    }
  }
  assert.match(ui.examples([q], new Map([[q.id, q]]), {}), /Respuesta propuesta/);
  assert.equal(ui.answerVerdict({ ...q, keyState: "sin_verificar" }, 0), null);
  for (const [keyState, proof] of [["provisional", "Plantilla provisional"], ["definitiva", "Plantilla oficial"]]) {
    const verified = { ...q, keyState };
    assert.equal(ui.answerVerdict(verified, 0).proof, proof);
    assert.ok(ui.correction(verified, { choice: 1, correct: false }).includes(proof));
  }
});
