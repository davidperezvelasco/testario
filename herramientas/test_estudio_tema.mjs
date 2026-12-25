import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import test from "node:test";
import {
  answerGuided, claveTermino, debeReiniciarGlosario, destinoBusqueda, rangosBusqueda, desarrolloEntreParentesisCercano, dominioFuente, esGlosarioDenso, esNegritaLarga, esTituloTemaRepetido, fuenteLegible, grupoApartado,
  etiquetaGrupoApartado, guidedQuestions, plegarBusqueda,
  guidedSummary, makeGuidedAttempt, percentOf, routeNodeState,
  sampleGuided, sectionReadingHtml, siguientePaso, termPattern, validGuidedStudy, weakestGroup,
} from "../app/estudio-tema.mjs";

const readApp = async path => readFile(new URL(`../app/${path}`, import.meta.url), "utf8");

const rows = Array.from({ length: 19 }, (_, i) => ({
  id: "q" + i, studyKey: i < 2 ? "dup" : undefined, w: i === 6 ? [null, "motivo"] : undefined,
}));
const practical = [{ id: "case1", guidedCase: "caso-a" }, { id: "case2", guidedCase: "caso-b" }];
const transferred = { id: "transferred", exam: "oficial" };
const route = {
  testIds: rows.map(row => row.id), practical, relatedQuestions: [transferred],
  sections: [
    { id: "a", title: "Primer apartado", weight: 5, questionIds: rows.slice(0, 7).map(q => q.id) },
    { id: "b", title: "Segundo apartado", weight: 1, questionIds: rows.slice(7, 12).map(q => q.id) },
    { id: "c", title: "Tercer apartado", weight: 3, questionIds: rows.slice(12).map(q => q.id) },
  ],
  questionSections: Object.fromEntries([...rows.map((q, i) => [q.id, i < 7 ? "a" : i < 12 ? "b" : "c"]),
    ["case1", "c"], ["transferred", "b"]]),
};
const bank = guidedQuestions(route, rows);
const random = () => .5;

test("el control usa solo IDs del apartado, prioriza descartes y evita equivalentes", () => {
  const selected = sampleGuided(route, bank, "checkpoint", "a", [], random);
  assert.equal(selected.length, 5);
  assert.ok(selected.every(q => q.section === "a"));
  assert.equal(selected[0].id, "q6");
  assert.ok(!["q0", "q1"].every(id => selected.some(item => item.id === id)));
});

test("el test mezcla apartados, favorece examen e incluye supuestos disponibles", () => {
  const selected = sampleGuided(route, bank, "final", null, [], random);
  assert.equal(selected.length, 15);
  assert.equal(new Set(selected.map(item => item.id)).size, 15);
  for (const id of ["case1", "case2", "transferred"]) assert.ok(selected.some(item => item.id === id));
  for (const section of ["a", "b", "c"]) assert.ok(selected.some(item => item.section === section));
});

test("el control no repite la misma plantilla de enunciado", () => {
  const plantilla = n => `Un SELECT usa UNION ALL con ${n} filas y FETCH FIRST ${n} ROWS ONLY. ¿Cuántas devuelve?`;
  const rows2 = [
    ...Array.from({ length: 4 }, (_, i) => ({ id: "t" + i, e: plantilla(i + 3) })),
    { id: "u1", e: "¿Qué devuelve una intersección?" }, { id: "u2", e: "¿Qué hace EXCEPT?" },
    { id: "u3", e: "¿Cómo ordena ORDER BY?" }, { id: "u4", e: "¿Qué filtra HAVING?" },
  ];
  const route2 = { ...route, testIds: rows2.map(row => row.id), practical: [], relatedQuestions: [],
    sections: [{ id: "a", title: "Apartado", weight: 1, questionIds: rows2.map(row => row.id) }] };
  const selected = sampleGuided(route2, guidedQuestions(route2, rows2), "checkpoint", "a", [], random);
  assert.equal(selected.length, 5);
  assert.ok(selected.filter(item => item.id.startsWith("t")).length <= 2);
  assert.ok(selected.filter(item => item.id.startsWith("u")).length >= 3);
});

test("un banco corto conserva el tamaño disponible sin duplicar registros", () => {
  const small = guidedQuestions(route, rows.slice(0, 2));
  assert.equal(sampleGuided(route, small, "checkpoint", "a", [], random).length, 1);
  assert.equal(sampleGuided(route, small, "final", null, [], random).length, 4);
});

test("guarda los resultados por apartado e ignora respuestas repetidas o de otra tanda", () => {
  const items = [{ id: "q1", section: "a", title: "Uno" }, { id: "case1", section: "a", title: "Uno" },
    { id: "case2", section: null, title: "Sin apartado identificado" }];
  let attempt = makeGuidedAttempt("final", null, items, 123, "test-123");
  assert.equal(answerGuided({ id: "old", index: 0 }, attempt), null);
  attempt = answerGuided({ id: attempt.id, index: 0, choice: 1, correct: true, now: 124 }, attempt);
  assert.equal(answerGuided({ id: attempt.id, index: 0 }, attempt), null);
  attempt = answerGuided({ id: attempt.id, index: 1, choice: 2, correct: false, now: 125 }, attempt);
  attempt = answerGuided({ id: attempt.id, index: 2, choice: 0, correct: true, now: 126 }, attempt);
  const summary = guidedSummary(attempt, 126);
  assert.equal(summary.correct, 2);
  assert.deepEqual(summary.groups.map(group => [group.section, group.total, group.correct]), [["a", 2, 1], [null, 1, 1]]);
  const exported = { id: "b1-t02", updated: 126, section: "a", positions: { a: 10 }, read: ["a"], active: {}, history: [summary] };
  assert.ok(validGuidedStudy(exported));
  assert.ok(!validGuidedStudy({ ...exported, positions: { a: -1 } }));
});

test("la lectura prefiere el html estructurado y cae a text si falta o está vacío", () => {
  assert.equal(sectionReadingHtml({ html: '<section class="box" data-box="clave"><h3>Clave</h3></section>' }),
    '<section class="box" data-box="clave"><h3>Clave</h3></section>');
  assert.equal(sectionReadingHtml({ text: ["párrafo"], html: "  " }), null);
  assert.equal(sectionReadingHtml({ text: ["párrafo"] }), null);
  assert.equal(sectionReadingHtml(null), null);
});

test("el nodo de la ruta resume leído, control en curso y pendiente", () => {
  const base = { read: false, done: null, active: null, hasQuestions: true, sinControl: false, current: false };
  assert.deepEqual(routeNodeState(base), { label: "Por leer", tone: "muted", done: false, current: false });
  assert.equal(routeNodeState({ ...base, read: true }).label, "Falta el control");
  assert.equal(routeNodeState({ ...base, read: true }).tone, "amber");
  assert.equal(routeNodeState({ ...base, read: true, sinControl: true }).label, "Leído");
  const done = routeNodeState({ ...base, read: true, done: { correct: 3, total: 5 } });
  assert.equal(done.label, "Leído · 3/5");
  assert.equal(done.done, true);
  const active = routeNodeState({ ...base, current: true, active: { answers: [{}, {}], items: [{}, {}, {}, {}, {}] } });
  assert.equal(active.label, "Control en curso · 2/5");
  assert.equal(active.current, true);
});

test("percentOf y weakestGroup alimentan el resultado", () => {
  assert.equal(percentOf(12, 15), 80);
  assert.equal(percentOf(1, 3), 33);
  assert.equal(percentOf(0, 0), 0);
  const groups = [
    { section: "a", title: "Amparo", total: 3, correct: 1 },
    { section: "b", title: "Corona", total: 2, correct: 2 },
    { section: "c", title: "Título I", total: 3, correct: 2 },
  ];
  assert.equal(weakestGroup(groups).section, "a");
  assert.equal(weakestGroup(groups.map(g => ({ ...g, correct: g.total }))), null);
  assert.equal(weakestGroup([]), null);
});

const catalogoU4 = [
  { id: "b1-t01", program: "tai-2026", label: "B1 · T1", guided: { sections: 2, checkpoints: 2 } },
  { id: "b1-t02", program: "tai-2026", label: "B1 · T2", guided: { sections: 3, checkpoints: 3 } },
  { id: "cyl-c01", program: "cyl-soporte-2026", label: "Común 1", guided: { sections: 6, checkpoints: 5 } },
];
const filaU4 = extra => ({ id: "b1-t01", updated: 100, section: null, positions: {}, read: [], active: {}, history: [], ...extra });
const intentoU4 = (respondidas, total) => ({ answers: Array.from({ length: respondidas }), items: Array.from({ length: total }) });

test("siguientePaso sin historial ofrece elegir tema en su programa", () => {
  assert.deepEqual(siguientePaso("tai-2026", [], catalogoU4), {
    programa: "tai-2026", temaId: null, temaLabel: null, apartadoId: null,
    tipo: "elegir", etiqueta: "Elegir tema", detalle: "" });
  const deOtro = siguientePaso("tai-2026", [filaU4({ id: "cyl-c01", section: "x1" })], catalogoU4);
  assert.equal(deOtro.tipo, "elegir");
});

test("siguientePaso: la lectura parcial nombra su apartado y su posición", () => {
  const paso = siguientePaso("tai-2026", [filaU4({ section: "s1", positions: { s1: 640 } })], catalogoU4);
  assert.equal(paso.tipo, "leer");
  assert.equal(paso.apartadoId, "s1");
  assert.equal(paso.temaId, "b1-t01");
  assert.equal(paso.posicion, 640);
  assert.equal(paso.detalle, "Lectura a medias");
});

test("siguientePaso: un control interrumpido manda sobre una lectura más reciente", () => {
  const interrumpido = filaU4({ updated: 100, active: { s1: intentoU4(2, 5) } });
  const lecturaReciente = filaU4({ id: "b1-t02", updated: 200, section: "s9" });
  const paso = siguientePaso("tai-2026", [lecturaReciente, interrumpido], catalogoU4);
  assert.equal(paso.tipo, "control");
  assert.equal(paso.apartadoId, "s1");
  assert.equal(paso.respondidas, 2);
  assert.equal(paso.total, 5);
});

test("siguientePaso: apartado leído sin control y test final interrumpido", () => {
  const sinControl = siguientePaso("tai-2026",
    [filaU4({ section: "s2", read: ["s2"] })], catalogoU4);
  assert.deepEqual([sinControl.tipo, sinControl.apartadoId], ["control", "s2"]);
  const finAmedias = siguientePaso("tai-2026",
    [filaU4({ active: { final: intentoU4(7, 15) } })], catalogoU4);
  assert.deepEqual([finAmedias.tipo, finAmedias.apartadoId, finAmedias.respondidas], ["final", null, 7]);
});

test("siguientePaso U6-G2: el control aplazado manda sobre el test final", () => {
  // Todos leídos, sin final y con el control de s1 aplazado: no es «final».
  const aplazado = siguientePaso("tai-2026", [filaU4({ section: "s2", read: ["s1", "s2"] })], catalogoU4);
  assert.deepEqual([aplazado.tipo, aplazado.apartadoId, aplazado.etiqueta], ["control", "s1", "Ir al control"]);
  // Con el final ya hecho una vez, el control aplazado sigue mandando sobre
  // pasar al tema siguiente (misma prioridad que resolverPaso).
  const conFinal = siguientePaso("tai-2026", [filaU4({ section: "s2", read: ["s1", "s2"],
    history: [{ kind: "final", section: null, answers: [], items: [] }] })], catalogoU4);
  assert.deepEqual([conFinal.tipo, conFinal.apartadoId], ["control", "s1"]);
  // Y con todos los controles hechos sí sale el test final.
  const alDia = siguientePaso("tai-2026", [filaU4({ section: "s2", read: ["s1", "s2"],
    history: [
      { kind: "checkpoint", section: "s1", answers: [], items: [] },
      { kind: "checkpoint", section: "s2", answers: [], items: [] },
    ] })], catalogoU4);
  assert.equal(alDia.tipo, "final");
  // Un apartado sin control vinculado no bloquea el final: manda el conteo
  // de controles del tema (checkpoints), no la lista de leídos.
  const sinControlCatalogo = [{ id: "b1-t01", program: "tai-2026", label: "B1 · T1", guided: { sections: 2, checkpoints: 1 } }];
  const sinBloqueo = siguientePaso("tai-2026", [filaU4({ section: "s2", read: ["s1", "s2"],
    history: [{ kind: "checkpoint", section: "s1", answers: [], items: [] }] })], sinControlCatalogo);
  assert.equal(sinBloqueo.tipo, "final");
});

test("claveTermino y desarrolloEntreParentesisCercano alimentan el glosario U6-G2", () => {
  assert.equal(claveTermino("DMZ"), "dmz");
  assert.equal(claveTermino("Amparo"), claveTermino("amparo"));
  assert.equal(desarrolloEntreParentesisCercano("nivel ", " (interconexión de sistemas abiertos):"), true);
  assert.equal(desarrolloEntreParentesisCercano("una ", " (Zona Desmilitarizada) queda"), true);
  // La sigla dentro del paréntesis tras el nombre completo tampoco se enlaza.
  assert.equal(desarrolloEntreParentesisCercano("Next-Gen Firewall ( ", " ): combina"), true);
  // Sin paréntesis pegado (o con uno lejano) se enlaza.
  assert.equal(desarrolloEntreParentesisCercano("", " queda entre el firewall externo y el interno"), false);
  assert.equal(desarrolloEntreParentesisCercano("", " y luego, mucho después (ver figura 2), se repite"), false);
});

test("siguientePaso: tema completo pasa al siguiente tema o cierra el programa", () => {
  // Tema completo de verdad: controles de s1 y s2 en el historial además del
  // final (sin ellos mandaría el control aplazado, ver la prueba U6-G2).
  const completo = filaU4({ section: "s2", read: ["s1", "s2"],
    history: [
      { kind: "checkpoint", section: "s1", answers: [], items: [] },
      { kind: "checkpoint", section: "s2", answers: [], items: [] },
      { kind: "final", section: null, answers: [], items: [] },
    ] });
  const paso = siguientePaso("tai-2026", [completo], catalogoU4);
  assert.deepEqual([paso.tipo, paso.temaId], ["leer", "b1-t02"]);
  const ultimo = siguientePaso("tai-2026", [{ ...completo, id: "b1-t02", section: "c", read: ["a", "b", "c"],
    history: [
      { kind: "checkpoint", section: "a", answers: [], items: [] },
      { kind: "checkpoint", section: "b", answers: [], items: [] },
      { kind: "checkpoint", section: "c", answers: [], items: [] },
      { kind: "final", section: null, answers: [], items: [] },
    ] }], catalogoU4);
  assert.deepEqual([ultimo.tipo, ultimo.detalle], ["elegir", "Programa completado"]);
});

test("esGlosarioDenso solo pasa a subrayado discreto con muchas siglas", () => {
  assert.equal(esGlosarioDenso(46), true);
  assert.equal(esGlosarioDenso(13), true);
  assert.equal(esGlosarioDenso(12), false);
  assert.equal(esGlosarioDenso(0), false);
  assert.equal(esGlosarioDenso(undefined), false);
});

test("fuenteLegible muestra las fuentes claras y oculta las crípticas", () => {
  assert.equal(fuenteLegible("C ejer promo JCM 2017"), "");
  assert.equal(fuenteLegible("TAI ejer libre AGE 2008"), "");
  assert.equal(fuenteLegible("@PERDIDO · B4 · TEMA 09 · Seguridad perimetral"), "");
  assert.equal(fuenteLegible("etests"), "");
  assert.equal(fuenteLegible(""), "");
  assert.equal(fuenteLegible(null), "");
  assert.equal(fuenteLegible(42), "");
  assert.equal(fuenteLegible("Ismail Haddouche Rhali"), "Ismail Haddouche Rhali");
  const parlamento = "Parlamento de Andalucía · Ayudantes Técnicos Informáticos · 2026";
  assert.equal(fuenteLegible(parlamento), parlamento);
  assert.equal(fuenteLegible("  Ampliación   original del supuesto (no oficial) "),
    "Ampliación original del supuesto (no oficial)");
  // U9: una URL a pelo se lee como su dominio legible, no entera en mono.
  assert.equal(fuenteLegible("https://www.boe.es/buscar/act.php?id=BOE-A-1978-31229#a53"), "BOE");
  assert.equal(fuenteLegible("https://eur-lex.europa.eu/legal-content/ES/TXT/?uri=x"), "EUR-Lex");
});

test("U9 dominioFuente: BOE, EUR-Lex e INCIBE con nombre propio; resto, primer componente", () => {
  assert.equal(dominioFuente("https://www.boe.es/buscar/act.php?id=BOE-A-1978-31229#a53"), "BOE");
  assert.equal(dominioFuente("https://boe.es/diario_boe/txt.php?id=BOE-A-2026-10881"), "BOE");
  assert.equal(dominioFuente("http://eur-lex.europa.eu/legal-content/ES/TXT/"), "EUR-Lex");
  assert.equal(dominioFuente("https://www.incibe.es/incibe-cert"), "INCIBE");
  assert.equal(dominioFuente("https://www.madrid.es/portal/site/tramites"), "Madrid");
  assert.equal(dominioFuente("no es una url"), "");
  assert.equal(dominioFuente(""), "");
  assert.equal(dominioFuente(null), "");
});

test("U9 esTituloTemaRepetido: quita el «B1 · T1 · <título>» del repaso, nada más", () => {
  const titulo = "La Constitución Española de 1978. Derechos y deberes fundamentales";
  assert.equal(esTituloTemaRepetido(`B1 · T1 · ${titulo}`, "B1 · T1", titulo), true);
  assert.equal(esTituloTemaRepetido(titulo, "B1 · T1", titulo), true);
  assert.equal(esTituloTemaRepetido(`  b1 · t1 ·   ${titulo} `, "B1 · T1", titulo), true);
  assert.equal(esTituloTemaRepetido("Idea clave. El amparo protege…", "B1 · T1", titulo), false);
  assert.equal(esTituloTemaRepetido("", "B1 · T1", titulo), false);
  assert.equal(esTituloTemaRepetido(titulo, "", titulo), true);
  assert.equal(esTituloTemaRepetido(titulo, null, ""), false);
});

test("U9 vista: puntuación fuera del chip, sin línea duplicada, título en Enfoque y fuente como dominio", async () => {
  const [css, vista] = await Promise.all([readApp("estudio-tema.css"), readApp("estudio-tema-vista.mjs")]);
  // El botón del glosario lleva solo el término; la puntuación va tras él.
  assert.match(vista, /btn\.textContent = term;/);
  assert.doesNotMatch(vista, /btn\.textContent = term \+ punct/);
  assert.match(vista, /if \(punct\) fragment\.append\(document\.createTextNode\(punct\)\)/);
  // Padding horizontal discreto: sin hueco extra antes ni después.
  assert.match(css, /\.gt \.term \{[^}]*padding: 12px 2px; margin: 0;/);
  assert.match(css, /\.gt \.term::before \{[^}]*inset: 11px 1px/);
  // Corrección inmediata sin repetir la línea; el resultado la conserva.
  assert.match(vista, /correction\(q, answer, false\)/);
  assert.match(vista, /function correction\(q, answer, repetirEnLinea = true\)/);
  // En Enfoque el h2 ya no se oculta (ni por etiqueta ni por .tight).
  assert.doesNotMatch(css, /gt-enfoque \.guided-checkpoint :is\([^)]*h2/);
  assert.match(css, /\.gt\.gt-enfoque \.guided-checkpoint :is\(\.eyebrow, \.sub, \.link\)/);
  // Letra alineada con la primera línea de la opción (44 px en guiado).
  assert.match(css, /\.gt \.option \.letter \{ margin-top: calc\(\(1\.45 \* 1\.1rem - 44px\) \/ 2\) \}/);
  // Título de tema repetido retirado en la vista y fuente a pie acortada.
  assert.match(vista, /esTituloTemaRepetido\(primeroCopia\.textContent, topic\.label, topic\.title\)/);
  assert.match(vista, /dominioFuente\(url\)/);
});

test("U6-G2: corrección guiada neutra, scroll medido y descarte visible", async () => {
  const [css, vista] = await Promise.all([readApp("estudio-tema.css"), readApp("estudio-tema-vista.mjs")]);
  // Caja y opciones sobre --of-sheet; sin tinte rosa/verde de fondo completo.
  assert.match(css, /\.guided-correction \{ background: var\(--of-sheet\)/);
  assert.match(css, /\.guided-correction\[data-correct="false"\] \{ border-top-color: var\(--of-red\)/);
  assert.equal(/\.guided-correction\[data-correct="false"\] \{[^}]*background/.test(css), false);
  assert.match(css, /\.option\.correct \{ border-color: var\(--of-brand\); background: var\(--of-sheet\)/);
  assert.match(css, /\.option\.wrong \{ border-color: var\(--of-red\); background: var\(--of-sheet\)/);
  assert.match(css, /\.option\.wrong \.option-status \{ color: var\(--of-red\)/);
  // Scroll-margin sin altura fija: lo fija la vista midiendo la barra local.
  assert.equal(/scroll-margin-top: 92px/.test(css), false);
  assert.match(css, /scroll-margin-top: var\(--gt-bar-offset/);
  assert.match(vista, /querySelector\("\.stickybar"\)/);
  assert.match(vista, /getBoundingClientRect\(\)\.height/);
  assert.match(vista, /fijarScrollMargin\(host, feedback\)/);
  assert.match(vista, /barra\.getBoundingClientRect\(\)\.bottom - prompt\.getBoundingClientRect\(\)\.top/);
  // El descarte de la elegida sale del desplegable y queda visible.
  assert.match(vista, /function mostrarDescarteElegido\(scope\)/);
  assert.match(vista, /titulo\.textContent = "Tu respuesta: por qué no"/);
  assert.match(vista, /mostrarDescarteElegido\(host\)/);
});

test("debeReiniciarGlosario U7-i1: subtítulo y tabla reinician, viñeta/fila/párrafo no", () => {
  const subA = {}, subB = {}, tabla1 = {}, tabla2 = {};
  const seg = (subtitulo, tabla = null) => ({ subtitulo, tabla });
  // Sin previo (primer nodo del ámbito) y sin actual.
  assert.equal(debeReiniciarGlosario(null, seg(subA)), true);
  assert.equal(debeReiniciarGlosario(seg(subA), null), false);
  // Mismo subtítulo y sin tabla: otra viñeta, fila o párrafo no reinicia.
  assert.equal(debeReiniciarGlosario(seg(subA), seg(subA)), false);
  assert.equal(debeReiniciarGlosario(seg(null), seg(null)), false);
  // Cambiar de subtítulo reinicia (también hacia sin subtítulo).
  assert.equal(debeReiniciarGlosario(seg(subA), seg(subB)), true);
  assert.equal(debeReiniciarGlosario(seg(subA), seg(null)), true);
  // Entrar en una tabla independiente reinicia; otra fila de la misma no.
  assert.equal(debeReiniciarGlosario(seg(subA), seg(subA, tabla1)), true);
  assert.equal(debeReiniciarGlosario(seg(subA, tabla1), seg(subA, tabla1)), false);
  assert.equal(debeReiniciarGlosario(seg(subA, tabla1), seg(subA, tabla2)), true);
  // Salir de la tabla, por sí solo, no reinicia.
  assert.equal(debeReiniciarGlosario(seg(subA, tabla1), seg(subA)), false);
});

test("U6-G2: glosario primera aparición, hoja inferior y sin «%» permanente", async () => {
  const [css, vista] = await Promise.all([readApp("estudio-tema.css"), readApp("estudio-tema-vista.mjs")]);
  assert.match(vista, /let vistos = new Set\(\)/);
  assert.match(vista, /claveTermino\(term\)/);
  assert.match(vista, /desarrolloEntreParentesisCercano\(antes, despues\)/);
  // U7-i1: el reinicio se decide por subtítulo previo y tabla contenedora.
  assert.match(vista, /querySelectorAll\("h2, h3, h4, h5, h6"\)/);
  assert.match(vista, /compareDocumentPosition\(node\) & Node\.DOCUMENT_POSITION_FOLLOWING/);
  assert.match(vista, /closest\("table"\)/);
  assert.match(vista, /debeReiniciarGlosario\(segmentoPrevio, segmento\)/);
  assert.match(vista, /segmentoPrevio = segmento/);
  // U9: la puntuación de cierre queda fuera del botón, pegada tras él
  // («DMZ.» sin espacio antes del punto y sin punto dentro de la pastilla).
  assert.match(vista, /btn\.textContent = term;/);
  assert.match(vista, /if \(punct\) fragment\.append\(document\.createTextNode\(punct\)\)/);
  assert.match(css, /\.guided-essentials li strong \{ margin-inline-end: 0 \}/);
  // Panel fijo fuera del flujo (nada de block.after) y scrollY exacto al cerrar.
  assert.match(css, /\.gt \.gloss \{ position: fixed;/);
  assert.equal(/block\.after\(panel\)/.test(vista), false);
  assert.match(vista, /host\.appendChild\(panel\)/);
  assert.match(vista, /window\.scrollTo\(0, scrollY\)/);
  // Sin etiqueta «%» en la barra local; el guardado de posición no se toca.
  assert.equal(/data-gt-readpct/.test(vista), false);
  assert.match(vista, /storeGuidedPosition\(topic\.id, sid, offset\)/);
});

test("U6-G2: el pie de la última sección aplica la misma regla que resolverPaso", async () => {
  const vista = await readApp("estudio-tema-vista.mjs");
  assert.match(vista, /nextLabel = `Ir al control · \$\{pendiente\.title\}`/);
  assert.match(vista, /if \(paso\.tipo === "control" && paso\.sid\) return start\("checkpoint", paso\.sid\)/);
});

test("U7-i1: cierre con control de un solo camino y sin tarjeta vacía sin control", async () => {
  const [css, vista] = await Promise.all([readApp("estudio-tema.css"), readApp("estudio-tema-vista.mjs")]);
  // Con control pendiente: botón principal «Empezar control (n)».
  assert.match(vista, /button\(`Empezar control \(\$\{totalControl\}\) ›`, "start", sid, false, "primary gt-avance"\)/);
  // Único secundario para aplazar, tanto pendiente como a medias: enlace
  // «Aplazar control y seguir» con la misma acción "next" que seguir.
  assert.equal([...vista.matchAll(/"Aplazar control y seguir"/g)].length, 2);
  assert.match(vista, /button\("Aplazar control y seguir", "next", sid, false, "link"\)/);
  // La tarjeta solo existe con control; sin control no hay «Comprueba…».
  assert.match(vista, /const tarjetaControl = hayControl \? `<section id="guided-checkpoint"/);
  // El pie no duplica el avance cuando hay tarjeta y conserva el anterior.
  assert.match(vista, /const pieLectura = hayControl && !index \? "" :/);
  assert.match(vista, /button\("‹ Apartado anterior", "read", route\.sections\[index - 1\]\.id, false, "link"\)/);
  assert.match(vista, /\$\{hayControl \? "" : button\(`\$\{nextLabel\} →`, "next", sid, false, "lime gt-avance"\)\}/);
  // Destino del último apartado sin banco: «Terminar» (con banco, el test
  // final ya cubierto por la prueba U6-G2 de arriba).
  assert.match(vista, /bank\.size \? "Ir al test final" : "Terminar"/);
  assert.equal(/"Terminar lectura"/.test(vista), false);
  // Enfoque sin tarjeta: el pie-avance se muestra solo, sin el anterior.
  assert.match(css, /\.gt\.gt-enfoque \.guided-reader-foot\.gt-foot-avance \{ display: flex \}/);
  assert.match(css, /\.gt\.gt-enfoque \.guided-reader-foot\.gt-foot-avance \.link \{ display: none \}/);
  // De vuelta desde una pregunta a un apartado sin tarjeta no se enfoca
  // un destino inexistente.
  assert.match(vista, /const checkpoint = where === "checkpoint" \? host\.querySelector\("#guided-checkpoint"\) : null;/);
});

test("U8: grupoApartado agrupa el índice por función sin tocar el orden", () => {
  assert.equal(grupoApartado({ title: "Repaso de un vistazo" }), "repaso");
  assert.equal(grupoApartado({ title: "Esquema del tema" }), "esquema");
  assert.equal(grupoApartado({ title: "Resumen esencial" }), "esquema");
  assert.equal(grupoApartado({ title: "Mapas mentales" }), "esquema");
  assert.equal(grupoApartado({ title: "Lo más preguntado (apuntes oep26)" }), "esquema");
  assert.equal(grupoApartado({ title: "Ejemplos y errores frecuentes" }), "practica");
  assert.equal(grupoApartado({ title: "Ejercicios de aplicación" }), "practica");
  assert.equal(grupoApartado({ title: "Ampliaciones de material complementario" }), "practica");
  assert.equal(grupoApartado({ title: "Título preliminar. Principios de partida" }), "desarrollo");
  assert.equal(grupoApartado({ title: "Diseño relacional con claves" }), "desarrollo");
  assert.equal(grupoApartado(null), "desarrollo");
  assert.deepEqual(etiquetaGrupoApartado,
    { repaso: "Repaso", esquema: "Esquema y claves", desarrollo: "Desarrollo", practica: "Práctica" });
});

test("U8: esNegritaLarga atenúa la negrita larga y conserva el término corto", () => {
  assert.equal(esNegritaLarga("Constitución Española"), false);
  assert.equal(esNegritaLarga("el plazo de setenta y dos horas desde la notificación"), false);
  assert.equal(esNegritaLarga("El reglamento europeo de inteligencia artificial exige supervisión humana en los sistemas de alto riesgo siempre"), true);
  assert.equal(esNegritaLarga(""), false);
  assert.equal(esNegritaLarga(null), false);
  // Doce palabras aún quedan fuertes; trece bajan a peso medio.
  assert.equal(esNegritaLarga("una dos tres cuatro cinco seis siete ocho nueve diez once doce"), false);
  assert.equal(esNegritaLarga("una dos tres cuatro cinco seis siete ocho nueve diez once doce trece"), true);
});

test("U8: plegarBusqueda pliega sin mover el original y rangosBusqueda recorta", () => {
  const { plegado, mapa } = plegarBusqueda("El artículo 14 y la Ley 39/2015");
  assert.equal(plegado, "el articulo 14 y la ley 39/2015");
  // Cada posición plegada guarda [índice, longitud] en el original: el
  // marcado recorta el texto tal cual (aquí la «í» con tilde).
  const i = plegado.indexOf("articulo");
  const recorte = "El artículo 14 y la Ley 39/2015".slice(mapa[i][0], mapa[i + 7][0] + mapa[i + 7][1]);
  assert.equal(recorte, "artículo");
  assert.equal(mapa.length, plegado.length);
  const texto = "El artículo 14 y el ARTÍCULO 15";
  assert.deepEqual(rangosBusqueda(texto, "articulo").map(([a, b]) => texto.slice(a, b)), ["artículo", "ARTÍCULO"]);
  assert.deepEqual(rangosBusqueda("aaaa", "aa"), [[0, 2], [2, 4]]);
  assert.deepEqual(rangosBusqueda(texto, "ausente"), []);
  assert.deepEqual(rangosBusqueda(texto, ""), []);
  // Una consulta repartida entre dos nodos no se puede marcar: no se cuenta.
  assert.equal(["título ", "preliminar"].flatMap(nodo => rangosBusqueda(nodo, "titulo preliminar")).length, 0);
  assert.equal(plegarBusqueda("").plegado, "");
  assert.equal(plegarBusqueda(null).plegado, "");
});

test("U8: la vista agrupa la ruta, atenúa negritas y reordena el resultado", async () => {
  const [css, vista] = await Promise.all([readApp("estudio-tema.css"), readApp("estudio-tema-vista.mjs")]);
  // Índice agrupado por función con subtítulos discretos en la misma ruta.
  assert.match(vista, /grupoApartado\(s\)/);
  assert.match(vista, /etiquetaGrupoApartado\[grupo\]/);
  assert.match(vista, /class="gt-route-group"/);
  assert.match(css, /\.gt \.gt-route-group \{/);
  // Jerarquía de negritas: el strong largo lleva .gt-media (peso medio).
  assert.match(vista, /esNegritaLarga\(el\.textContent\)/);
  assert.match(vista, /el\.classList\.add\("gt-media"\)/);
  assert.match(css, /\.gt strong\.gt-media \{ font-weight: 500 \}/);
  // Resultado del control: fallos primero (primera abierta) y avance después.
  assert.match(vista, /const fallosPrimero = Boolean\(run\.section\) && misses > 0;/);
  assert.match(vista, /\$\{fallosPrimero \? fallos : ""\}/);
  assert.match(vista, /<details class="guided-example"\$\{abierta \? " open" : ""\}>/);
  // Menú ⋯ de la lectura: A−/A+ persistidos y buscador que cierra con Atrás.
  assert.match(vista, /class="gt-reader-more"/);
  assert.match(vista, /data-letra="-1"/);
  assert.match(vista, /data-buscar>Buscar en el tema<\/button>/);
  assert.match(vista, /opofuente-lectura-letra-v1/);
  assert.match(vista, /class="gt-buscar" hidden/);
  assert.match(vista, /if \(busqueda\) \{ if \(!document\.querySelector\("dialog\[open\]"\)\) cerrarBuscador\(\); return; \}/);
  // El historial lo lleva solo estudio-atras.mjs.
  assert.doesNotMatch(vista, /history\.(pushState|back)|popstate/);
  assert.match(css, /\.gt \.prose\.gt-letra-2 \{ font-size: 1\.38rem \}/);
  assert.match(css, /mark\.gt-hallazgo\.actual/);
});

test("buscador: el destino avanza por apartados con coincidencias sin rebotar", () => {
  const ids = ["a", "b", "c", "d"];
  const conteos = new Map([["b", 2], ["d", 1]]);
  assert.equal(destinoBusqueda(ids, conteos, "a", 1), "b");
  assert.equal(destinoBusqueda(ids, conteos, "a", -1), "d");
  assert.equal(destinoBusqueda(ids, conteos, "b", 1), "d");
  assert.equal(destinoBusqueda(ids, conteos, "c", -1), "b");
  assert.equal(destinoBusqueda(ids, conteos, "d", 1), "b");
  assert.equal(destinoBusqueda(ids, conteos, "x", -1), "d");
  // Único apartado con resultados: él mismo, para dar la vuelta sin repintar.
  assert.equal(destinoBusqueda(ids, new Map([["c", 1]]), "c", 1), "c");
  assert.equal(destinoBusqueda(ids, new Map(), "a", 1), null);
});

test("buscador: escribir no salta ni registra lectura; solo cuenta lo que se pinta", async () => {
  const vista = await readApp("estudio-tema-vista.mjs");
  const escribir = vista.slice(vista.indexOf("function ejecutarBusqueda("), vista.indexOf("function abrirBuscador("));
  assert.ok(escribir);
  assert.doesNotMatch(escribir, /readChapter|scrollIntoView|scrollTo|storeGuidedPosition/);
  assert.doesNotMatch(vista, /section\.essential/);
  // Los saltos del buscador no se guardan ni el scroll mientras está abierto.
  assert.match(vista, /if \(!buscando\) current = await progress\.storeGuidedPosition\(topic\.id, sid, offset\);/);
  assert.match(vista, /if \(!tracked \|\| tracked\.pausado\) return Promise\.resolve\(\);/);
  assert.match(vista, /if \(!tracked \|\| tracked\.pausado\) return;/);
});

test("app/ no contiene caracteres rotos (U+FFFD)", async () => {
  const propios = (await readdir(new URL("../app/", import.meta.url), { withFileTypes: true }))
    .filter(entry => entry.isFile() && /\.(mjs|js|css|html|json|webmanifest|txt|xml)$/.test(entry.name));
  assert.ok(propios.length > 10);
  const rotos = [];
  for (const { name } of propios) if ((await readApp(name)).includes("\uFFFD")) rotos.push(name);
  assert.deepEqual(rotos, []);
});

test("termPattern encuentra siglas con plural y variante en mayúscula, sin pegar palabras", () => {
  const pattern = termPattern([["CE", "Constitución Española", "Texto de 1978"], ["amparo", "Recurso", "Vía"]]);
  assert.ok(pattern instanceof RegExp);
  const found = [..."La CE y los amparos protegen; CELO no es sigla.".matchAll(pattern)].map(m => m[1]);
  assert.deepEqual(found, ["CE", "amparo"]);
  assert.equal(termPattern([]), null);
  assert.equal(termPattern(null), null);
});


test("lectura: el ancla devuelve el mismo bloque con otro ancho o letra", async () => {
  const { readingAnchor, anchorDelta } = await import("../app/estudio-tema.mjs");
  // 24 bloques con 16 px de margen, desplazados scroll px.
  const page = (height, scroll) => Array.from({ length: 24 }, (_, i) => ({ top: i * (height + 16) - scroll, height }));
  const line = 60, anchor = readingAnchor(page(200, 9 * 216 + 50 - line), line);
  assert.deepEqual(anchor, { block: 9, fraction: 0.25 });
  for (const height of [200, 90, 310]) {
    const start = page(height, 0);
    assert.equal(readingAnchor(page(height, anchorDelta(start, anchor, line)), line).block, 9, String(height));
  }
  assert.equal(anchorDelta(page(200, 9 * 216 + 50 - line), anchor, line), 0, "mismo ancho: no se mueve");
  assert.equal(anchorDelta(page(100, 0).slice(0, 5), anchor, line), 4 * 116 + 25 - line, "el bloque más cercano");
  assert.equal(anchorDelta(page(100, 0), undefined, line), undefined);
  assert.equal(anchorDelta([], anchor, line), undefined);
  assert.equal(readingAnchor([], line), undefined);
});

test("copia: el ancla de lectura es opcional y se valida", () => {
  const row = { id: "t", updated: 1, section: "a", positions: { a: 10 }, read: [], active: {}, history: [] };
  assert.ok(validGuidedStudy(row));
  assert.ok(validGuidedStudy({ ...row, anchors: { a: { block: 999, fraction: -0.2 } } }));
  for (const anchor of [{ block: -1, fraction: 0 }, { block: 1.5, fraction: 0 }, { block: 0, fraction: 2 },
    { block: 0 }, null]) assert.ok(!validGuidedStudy({ ...row, anchors: { a: anchor } }), JSON.stringify(anchor));
});
