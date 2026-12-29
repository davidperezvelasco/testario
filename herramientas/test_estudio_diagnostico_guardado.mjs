// Último diagnóstico por programa: persistencia tolerante, resumen en Inicio/Tests,
// reabrir el resultado, falladas a Repaso sin inflar intentos y «Estudiar tema» con ruta.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import * as D from "../app/estudio-diagnostico.mjs";
import { resilientStorage } from "../app/estudio-plan.mjs";
import { hashDeTema, parsearRuta, urlDeRuta } from "../app/estudio-rutas.mjs";

const {
  DIAGNOSTICO_BLOQUES, DIAGNOSTICO_STORAGE_KEY, crearDiagnostico, destinoEstudioTema, diagnosticoResultadoHtml, diagnosticoUltimoHtml,
  estadoDeRegistro, finalizarDiagnostico, guardarDiagnostico, leerDiagnostico, normalizarRegistro, prepararDiagnostico,
  registroDeDiagnostico, responderDiagnostico, semillaDiagnostico,
} = D;

const leer = async ruta => (await readFile(new URL(`../app/${ruta}`, import.meta.url), "utf8")).replaceAll("\r\n", "\n");
const esc = v => String(v ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const ayudas = { esc, inline: esc, bloque: b => `Bloque ${String(b).slice(1)}`, tema: t => `Tema ${t}`, fecha: f => `fecha ${f}` };
const memoria = () => {
  const datos = new Map();
  return { datos, getItem: k => (datos.has(k) ? datos.get(k) : null), setItem: (k, v) => { datos.set(k, String(v)); } };
};
const bloqueado = () => ({ getItem() { throw new Error("SecurityError"); }, setItem() { throw new Error("QuotaExceededError"); } });

function banco() {
  const filas = [];
  for (const b of DIAGNOSTICO_BLOQUES) {
    for (let i = 1; i <= 8; i += 1) {
      filas.push({ id: `${b}-q${i}`, b, t: `${b}-t0${((i - 1) % 3) + 1}`, e: `Enunciado ${b}-${i}`, o: ["A", "B", "C", "D"],
        c: (i - 1) % 4, x: `Explicación ${b}-${i}`, keyState: "definitiva", proof: "oficial" });
    }
  }
  return filas;
}
const nuevo = intento => crearDiagnostico(prepararDiagnostico(banco(), { semilla: semillaDiagnostico("2026-12-29", intento) }));
// b1 todo acierto; b2 3 errores + 2 blancos; b3 4 errores; b4 2 aciertos + 3 blancos → 7/7/6.
function terminado(intento = 1) {
  const d = nuevo(intento);
  const de = b => d.preguntas.filter(q => q.b === b);
  de("b1").forEach(q => responderDiagnostico(d, d.preguntas.indexOf(q), q.c));
  de("b2").slice(0, 3).forEach(q => responderDiagnostico(d, d.preguntas.indexOf(q), (q.c + 1) % 4));
  de("b3").slice(0, 4).forEach(q => responderDiagnostico(d, d.preguntas.indexOf(q), (q.c + 1) % 4));
  de("b4").slice(0, 2).forEach(q => responderDiagnostico(d, d.preguntas.indexOf(q), q.c));
  finalizarDiagnostico(d);
  return d;
}
const registro = (intento = 1, meta = {}) => registroDeDiagnostico(terminado(intento), { fecha: "2026-12-29", ts: 1_800_000_000_000, intento, ...meta });

test("registro: fecha, aciertos/errores/blancos, bloques, prioridades y ids de falladas, sin enunciados", () => {
  const r = registro(2, { repaso: { n: 13, ok: true } });
  assert.deepEqual([r.fecha, r.aciertos, r.errores, r.blancos, r.total, r.porcentaje, r.intento], ["2026-12-29", 7, 7, 6, 20, 35, 2]);
  assert.deepEqual(r.bloques.map(b => b.bloque), ["b1", "b2", "b3", "b4"]);
  assert.deepEqual(r.bloques.find(b => b.bloque === "b3"), { bloque: "b3", aciertos: 0, errores: 4, blancos: 1, total: 5 });
  assert.equal(r.prioridades.modo, "refuerzo");
  assert.ok(r.prioridades.bloques.length <= 3 && r.prioridades.bloques.every(b => b.lagunas > 0 && Array.isArray(b.temas)));
  assert.equal(r.fallos.length, 13, "7 errores + 6 blancos");
  assert.deepEqual(r.repaso, { n: 13, ok: true });
  assert.doesNotMatch(JSON.stringify(r), /Enunciado|Explicación/);
  assert.equal(normalizarRegistro(JSON.parse(JSON.stringify(r))).porcentaje, 35, "ida y vuelta por JSON");
});

test("persistencia: se guarda y se lee por programa sin pisar los demás", () => {
  const almacen = memoria();
  assert.equal(leerDiagnostico(almacen, "tai-2026"), null, "sin nada guardado");
  assert.equal(guardarDiagnostico(almacen, "tai-2026", registro(1)), true);
  assert.equal(guardarDiagnostico(almacen, "gsi-2026", { ...registro(1), fecha: "2026-12-30" }), true);
  assert.equal(leerDiagnostico(almacen, "tai-2026").fecha, "2026-12-29");
  assert.equal(leerDiagnostico(almacen, "gsi-2026").fecha, "2026-12-30");
  // Repetir sustituye solo el de su programa.
  assert.equal(guardarDiagnostico(almacen, "tai-2026", registro(2)), true);
  assert.equal(leerDiagnostico(almacen, "tai-2026").intento, 2);
  assert.equal(leerDiagnostico(almacen, "gsi-2026").fecha, "2026-12-30");
  const bruto = JSON.parse(almacen.datos.get(DIAGNOSTICO_STORAGE_KEY));
  assert.equal(bruto.v, 1);
  assert.deepEqual(Object.keys(bruto.programas).sort(), ["gsi-2026", "tai-2026"]);
  assert.equal(DIAGNOSTICO_STORAGE_KEY, "opofuente-diagnostico-v1");
});

test("persistencia: datos corruptos o manipulados se ignoran sin lanzar", () => {
  const casos = ["", "{", "null", "[]", "42", '"texto"', '{"v":1}', '{"v":1,"programas":[]}', '{"v":1,"programas":null}',
    '{"v":1,"programas":{"tai-2026":null}}', '{"v":1,"programas":{"tai-2026":"x"}}', '{"v":1,"programas":{"tai-2026":{}}}'];
  for (const bruto of casos) {
    const almacen = memoria();
    almacen.datos.set(DIAGNOSTICO_STORAGE_KEY, bruto);
    assert.equal(leerDiagnostico(almacen, "tai-2026"), null, bruto);
    // Y se puede volver a guardar encima.
    assert.equal(guardarDiagnostico(almacen, "tai-2026", registro()), true, bruto);
    assert.equal(leerDiagnostico(almacen, "tai-2026").aciertos, 7, bruto);
  }
  const malo = mutar => { const r = JSON.parse(JSON.stringify(registro())); mutar(r); return r; };
  for (const [nombre, r] of Object.entries({
    fecha: malo(x => { x.fecha = "ayer"; }),
    sinBloques: malo(x => { x.bloques = []; }),
    negativo: malo(x => { x.bloques[0].errores = -1; }),
    fraccion: malo(x => { x.bloques[0].aciertos = 1.5; }),
    texto: malo(x => { x.bloques[1].blancos = "3"; }),
    totalesDistintos: malo(x => { x.aciertos = 19; }),
    bloqueRepetido: malo(x => { x.bloques[1].bloque = "b1"; }),
    gigante: malo(x => { x.bloques[0].aciertos = 1e9; }),
  })) {
    const almacen = memoria();
    almacen.datos.set(DIAGNOSTICO_STORAGE_KEY, JSON.stringify({ v: 1, programas: { "tai-2026": r } }));
    assert.equal(leerDiagnostico(almacen, "tai-2026"), null, nombre);
    assert.equal(guardarDiagnostico(memoria(), "tai-2026", r), false, `no se guarda: ${nombre}`);
  }
  // Un registro bueno con prioridades rotas se conserva y las recalcula desde el desglose.
  const sinPrior = malo(x => { x.prioridades = { modo: "raro", bloques: "x" }; });
  const leido = normalizarRegistro(sinPrior);
  assert.equal(leido.prioridades.modo, "refuerzo");
  assert.equal(leido.prioridades.bloques[0].bloque, "b2");
  // Programas con nombres peligrosos no se leen ni se escriben.
  const almacen = memoria();
  for (const id of ["__proto__", "", "TAI", "a b", 7, null, undefined, "x".repeat(60)]) {
    assert.equal(leerDiagnostico(almacen, id), null, String(id));
    assert.equal(guardarDiagnostico(almacen, id, registro()), false, String(id));
  }
  assert.equal(almacen.datos.size, 0);
});

test("persistencia: un registro corrupto de otro programa no impide guardar y se descarta", () => {
  const almacen = memoria();
  almacen.datos.set(DIAGNOSTICO_STORAGE_KEY, JSON.stringify({ v: 1, programas: { "gsi-2026": { fecha: "mal" }, "cyl-soporte-2026": registro() } }));
  assert.equal(guardarDiagnostico(almacen, "tai-2026", registro()), true);
  const programas = JSON.parse(almacen.datos.get(DIAGNOSTICO_STORAGE_KEY)).programas;
  assert.deepEqual(Object.keys(programas).sort(), ["cyl-soporte-2026", "tai-2026"]);
});

test("storage bloqueado: leer devuelve null, guardar devuelve false y la copia en memoria sostiene la sesión", () => {
  assert.equal(leerDiagnostico(bloqueado(), "tai-2026"), null);
  assert.equal(guardarDiagnostico(bloqueado(), "tai-2026", registro()), false);
  assert.equal(leerDiagnostico(null, "tai-2026"), null);
  assert.equal(guardarDiagnostico(null, "tai-2026", registro()), false);
  assert.equal(leerDiagnostico(undefined, "tai-2026"), null);
  // Con el almacén resiliente del plan: no queda en disco, pero sí en esta sesión.
  const almacen = resilientStorage(() => bloqueado());
  assert.equal(guardarDiagnostico(almacen, "tai-2026", registro()), false, "avisa de que no se pudo guardar");
  assert.equal(leerDiagnostico(almacen, "tai-2026").aciertos, 7, "pero se puede reabrir el resultado");
  // Cuando el almacenamiento vuelve, se escribe y manda lo guardado.
  let real = null;
  const intermitente = resilientStorage(() => real);
  assert.equal(guardarDiagnostico(intermitente, "tai-2026", registro(1)), false);
  real = memoria();
  assert.equal(guardarDiagnostico(intermitente, "tai-2026", registro(2)), true);
  assert.equal(leerDiagnostico(intermitente, "tai-2026").intento, 2);
  assert.equal(leerDiagnostico(real, "tai-2026").intento, 2);
});

test("resumen «Último diagnóstico: X/20 · fecha» con ver prioridades y repetir", () => {
  const html = diagnosticoUltimoHtml(registro(), ayudas);
  assert.match(html, /<strong>Último diagnóstico: 7\/20<\/strong> · fecha 2026-12-29/);
  assert.match(html, /Empieza por Bloque 2 \(/);
  assert.match(html, /id="diag-ultimo-ver" data-diag-ultimo="ver">Ver prioridades</);
  assert.match(html, /id="diag-ultimo-repetir" data-diag-ultimo="repetir">Repetir diagnóstico</);
  assert.match(html, /role="group" aria-label="Último diagnóstico"/);
  assert.doesNotMatch(html, /data-go=/, "no usa data-go: la navegación la decide estudio.mjs");
  // Sin datos o corrupto: nada que pintar.
  for (const malo of [null, undefined, {}, "x", { fecha: "ayer" }]) assert.equal(diagnosticoUltimoHtml(malo, ayudas), "");
  // Sin lagunas: mensaje de ampliación, sin «Empieza por».
  const d = nuevo(1);
  d.preguntas.forEach((q, i) => responderDiagnostico(d, i, q.c));
  finalizarDiagnostico(d);
  const perfecto = diagnosticoUltimoHtml(registroDeDiagnostico(d, { fecha: "2026-12-29", ts: 1, intento: 1 }), ayudas);
  assert.match(perfecto, /Último diagnóstico: 20\/20/);
  assert.match(perfecto, /Sin lagunas detectadas/);
  assert.doesNotMatch(perfecto, /Empieza por/);
});

test("reabrir el resultado guardado: mismas cifras y prioridades, sin preguntas ni correcciones", () => {
  const estado = estadoDeRegistro(registro(1, { repaso: { n: 13, ok: true } }));
  assert.equal(estado.fase, "resultado");
  const html = diagnosticoResultadoHtml(estado, ayudas);
  assert.match(html, /<strong>7 aciertos<\/strong> de 20 · 7 errores · 6 en blanco \(35 % de aciertos\)/);
  assert.match(html, /Resultado guardado el fecha 2026-12-29/);
  assert.match(html, /<th scope="row">Bloque 3<\/th><td>0<\/td><td>4<\/td><td>1<\/td><td>5<\/td>/);
  assert.equal((html.match(/data-diag-bloque="/g) ?? []).length, 3);
  assert.match(html, /data-diag-tema="b\d-t0\d"/);
  assert.match(html, /13 preguntas falladas o en blanco añadidas a Repaso como dudas \(sin contar intentos\)/);
  assert.doesNotMatch(html, /diag-detalle|Ver respuestas/, "no se guardan enunciados: no hay revisión pregunta a pregunta");
  assert.match(html, /id="diag-repeat"/);
  assert.equal(estadoDeRegistro({ fecha: "mal" }), null);
  // Un fallo al añadir a Repaso se dice claramente.
  assert.match(diagnosticoResultadoHtml(estadoDeRegistro(registro(1, { repaso: { n: 13, ok: false } })), ayudas), /No se pudieron añadir las falladas y en blanco a Repaso/);
  // El resultado recién terminado sigue mostrando la revisión completa y no dice «guardado el».
  const fresco = terminado();
  const frescoHtml = diagnosticoResultadoHtml(fresco, ayudas);
  assert.match(frescoHtml, /<details class="diag-detalle">/);
  assert.doesNotMatch(frescoHtml, /Resultado guardado el/);
});

test("«Estudiar tema»: lectura guiada con #tema/<id>, o Temas con aviso, y ?programa= intacto", () => {
  const temas = [
    { id: "tai-2026-t01", studyTopic: "b1-t01", program: "tai-2026", guided: { sections: 5 } },
    { id: "tai-2026-t02", studyTopic: "b1-t02", program: "tai-2026" },
    { id: "cyl-soporte-2026-t05", studyTopic: "c-t05", program: "cyl-soporte-2026", guided: { sections: 3 } },
  ];
  assert.deepEqual(destinoEstudioTema("b1-t01", temas), { tipo: "lectura", id: "tai-2026-t01", hash: "tema/tai-2026-t01", programa: "tai-2026" });
  assert.equal(destinoEstudioTema("tai-2026-t01", temas).id, "tai-2026-t01", "también por id del catálogo");
  assert.equal(destinoEstudioTema("c-t05", temas).programa, "cyl-soporte-2026");
  for (const [tema, aviso] of [["b1-t02", /aún no tiene lectura guiada/], ["b9-t99", /No encontramos ese tema/], ["", /No encontramos/], [undefined, /No encontramos/]]) {
    const d = destinoEstudioTema(tema, temas);
    assert.equal(d.tipo, "temas", String(tema));
    assert.equal(d.hash, "temas");
    assert.match(d.aviso, aviso);
  }
  assert.equal(destinoEstudioTema("b1-t01", undefined).tipo, "temas");
  assert.equal(destinoEstudioTema("b1-t01", [null, 3, "x"]).tipo, "temas");
  // Un id con caracteres raros no produce un hash roto: cae en Temas.
  assert.equal(destinoEstudioTema("a b", [{ id: "a b", guided: {} }]).tipo, "temas");
  // La ruta resultante la entiende el enrutador y conserva ?programa=.
  const ruta = destinoEstudioTema("b1-t01", temas);
  assert.equal(ruta.hash, hashDeTema("tai-2026-t01"));
  assert.deepEqual(parsearRuta(`#${ruta.hash}`), { view: "guided", tema: "tai-2026-t01", clave: "tema/tai-2026-t01" });
  assert.equal(urlDeRuta({ pathname: "/estudio.html", search: "?programa=tai" }, ruta.hash), "/estudio.html?programa=tai#tema/tai-2026-t01");
  assert.equal(urlDeRuta({ pathname: "/estudio.html", search: "?programa=tai" }, destinoEstudioTema("b9", temas).hash), "/estudio.html?programa=tai#temas");
});

/* ---- Flujo real de estudio.mjs con dependencias simuladas ---- */

async function montar({ almacenReal = memoria(), programa = "tai-2026", pdfTopics } = {}) {
  const fuente = await leer("estudio.mjs");
  const desde = fuente.indexOf("/* Diagnóstico inicial de TAI"), hasta = fuente.indexOf("const pages = { home");
  assert.ok(desde > 0 && hasta > desde);
  const llamadas = { setMain: [], notify: [], go: [], abrir: [], dudas: [], otras: [], refresh: 0, banco: 0 };
  const botones = [];
  const main = {
    querySelectorAll(selector) {
      const atributo = /^\[(data-[\w-]+)\]$/.exec(selector)?.[1];
      return atributo ? botones.filter(b => b.attrs.has(atributo)) : [];
    },
  };
  const botonesDe = html => {
    botones.length = 0;
    for (const m of html.matchAll(/<button\b([^>]*)>/g)) {
      const attrs = new Map([...m[1].matchAll(/([\w-]+)="([^"]*)"/g)].map(([, k, v]) => [k, v]));
      const dataset = Object.fromEntries([...attrs].filter(([k]) => k.startsWith("data-"))
        .map(([k, v]) => [k.slice(5).replace(/-(\w)/g, (_, c) => c.toUpperCase()), v]));
      botones.push({ attrs, dataset, id: attrs.get("id"), onclick: null });
    }
  };
  const get = id => botones.find(b => b.id === id) ?? null;
  const progress = {
    markDoubts: async filas => { llamadas.dudas.push(filas.map(q => q.id)); },
    // Cualquier otra escritura (answer, flag, storeExam…) sería inflar intentos: la prueba falla.
    answer: () => { llamadas.otras.push("answer"); throw new Error("no debe contar intentos"); },
    flag: () => { llamadas.otras.push("flag"); throw new Error("no debe marcar"); },
  };
  const libraryChoice = { program: programa };
  // Tres temas por bloque con lectura guiada; solo b1-t02 queda sin ella.
  const catalogo = DIAGNOSTICO_BLOQUES.flatMap((b, i) => [1, 2, 3].map(n => ({ id: `tai-2026-t${i * 3 + n}`.replace(/t(\d)$/, "t0$1"),
    studyTopic: `${b}-t0${n}`, program: "tai-2026", label: `Tema ${i * 3 + n}`, title: `Título ${b}-${n}`,
    ...(b === "b1" && n === 2 ? {} : { guided: { sections: 2 } }) })));
  const directory = { blocks: DIAGNOSTICO_BLOQUES.map(id => ({ id })), pdfTopics: pdfTopics ?? catalogo };
  const contexto = {
    ...D, esc, readingInline: esc, questionPrompt: esc, questionOptions: () => "", blockNames: undefined,
    dayLabel: f => `fecha ${f}`, resilientStorage: () => resilientStorage(() => almacenReal),
    getProgram: () => libraryChoice.program, setProgram: id => { libraryChoice.program = id; return id; },
    programName: id => id, libraryChoice, setSesion() {}, askConfirm: async () => true,
    setMain: (vista, html) => { llamadas.setMain.push([vista, html]); botonesDe(html); }, get, main,
    notify: m => llamadas.notify.push(m), initialDownloads: null, prepareSession: async () => {}, directory,
    questions: async () => { llamadas.banco += 1; return banco(); },
    inStudyBank: () => true, matchesStudyScope: () => true, questionKey: q => q.id, madridDay: { format: () => "2026-12-29" },
    loadSession: async () => {}, pendingQuestions: r => r, cards: new Map(), studySample: r => r,
    abrirGuiado: (...a) => { llamadas.abrir.push(a); }, progress, refreshCards: async () => { llamadas.refresh += 1; },
    usableForStudy: q => Number.isInteger(q.c) && q.keyState !== "sin_verificar",
    pdfTopicFor: id => directory.pdfTopics.find(t => t.id === id || t.studyTopic === id),
  };
  const cuerpo = `let diag = null, diagPlan = null, diagIntento = 0, diagVer = false, launchVersion = 0;
    const go = vista => { calls.go.push(vista); return vista === "diagnostico" ? diagnostico() : undefined; };
    ${fuente.slice(desde, hasta)}
    return { diagnostico, diagTerminar, diagGuardarResultado, enlazarDiagnosticoUltimo, estudiarTemaDiagnostico, diagnosticoUltimo, diagResultado,
      estado: () => ({ diag, diagPlan, diagIntento, diagVer }) };`;
  const api = new Function("calls", ...Object.keys(contexto), cuerpo)(llamadas, ...Object.values(contexto));
  return { api, llamadas, botones, get, almacenReal, libraryChoice, directory, ultimaHtml: () => llamadas.setMain.at(-1)?.[1] ?? "" };
}

test("flujo: al terminar guarda el resultado y pasa solo falladas y en blanco a Repaso, una vez y sin intentos", async () => {
  const app = await montar();
  const estado = terminado();
  await app.api.diagGuardarResultado(estado);
  assert.equal(app.llamadas.dudas.length, 1);
  assert.equal(app.llamadas.dudas[0].length, 13, "7 errores + 6 blancos, ningún acierto");
  const aciertos = new Set(estado.fin.resultado.detalle.filter(d => d.estado === "acierto").map(d => d.id));
  assert.ok(app.llamadas.dudas[0].every(id => !aciertos.has(id)));
  assert.deepEqual(app.llamadas.otras, [], "no se llamó a answer/flag: ningún intento nuevo");
  assert.equal(app.llamadas.refresh, 1);
  const guardado = leerDiagnostico(app.almacenReal, "tai-2026");
  assert.equal(guardado.aciertos, 7);
  assert.deepEqual(guardado.repaso, { n: 13, ok: true });
  assert.equal(guardado.fecha, "2026-12-29");
  assert.deepEqual(app.llamadas.notify, []);
  // Todo acertado: nada que añadir a Repaso, pero el resultado queda guardado igualmente.
  const perfecto = nuevo(3);
  perfecto.preguntas.forEach((q, i) => responderDiagnostico(perfecto, i, q.c));
  finalizarDiagnostico(perfecto);
  await app.api.diagGuardarResultado(perfecto);
  assert.equal(app.llamadas.dudas.length, 1, "sin falladas no se toca Repaso");
  assert.equal(leerDiagnostico(app.almacenReal, "tai-2026").aciertos, 20);
});

test("flujo: terminar dos veces el mismo diagnóstico no duplica nada", async () => {
  const app = await montar();
  await app.api.diagnostico();
  app.get("diag-start").onclick();
  const { diag } = app.api.estado();
  assert.equal(diag.preguntas.length, 20);
  await app.api.diagTerminar(diag);   // todo en blanco: askConfirm acepta
  await app.api.diagTerminar(diag);   // segunda vez: la fase ya no es «curso»
  assert.equal(app.llamadas.dudas.length, 1);
  assert.equal(app.llamadas.dudas[0].length, 20);
  assert.match(app.ultimaHtml(), /Resultado del diagnóstico/);
  assert.match(app.ultimaHtml(), /20 preguntas falladas o en blanco añadidas a Repaso/);
  assert.equal(leerDiagnostico(app.almacenReal, "tai-2026").blancos, 20);
});

test("flujo: si Repaso falla, el resultado se guarda igualmente y se avisa", async () => {
  const app = await montar();
  // markDoubts anota en llamadas.dudas: si ese registro falla, la escritura en Repaso falla.
  app.llamadas.dudas.push = () => { throw new Error("IndexedDB bloqueado"); };
  await app.api.diagGuardarResultado(terminado());
  assert.match(app.llamadas.notify.join(" "), /No se pudieron añadir las falladas a Repaso: IndexedDB bloqueado/);
  assert.deepEqual(leerDiagnostico(app.almacenReal, "tai-2026").repaso, { n: 13, ok: false });
  assert.equal(app.llamadas.refresh, 0);
});

test("flujo: storage bloqueado avisa pero el resultado sigue disponible en esta sesión", async () => {
  const app = await montar({ almacenReal: bloqueado() });
  await app.api.diagGuardarResultado(terminado());
  assert.match(app.llamadas.notify.join(" "), /No se pudo guardar el resultado en este dispositivo/);
  assert.match(app.api.diagnosticoUltimo(), /Último diagnóstico: 7\/20/, "la copia en memoria sostiene el resumen");
});

// Pinta el resumen del último diagnóstico como lo haría Inicio o Tests y lo enlaza.
function pintarResumen(app) {
  const html = app.api.diagnosticoUltimo();
  app.botones.length = 0;
  for (const m of html.matchAll(/<button\b([^>]*)>/g)) {
    const attrs = new Map([...m[1].matchAll(/([\w-]+)="([^"]*)"/g)].map(([, k, v]) => [k, v]));
    app.botones.push({ attrs, dataset: { diagUltimo: attrs.get("data-diag-ultimo") }, id: attrs.get("id"), onclick: null });
  }
  app.api.enlazarDiagnosticoUltimo();
  return html;
}

test("flujo: «Ver prioridades» reabre el resultado sin cargar el banco", async () => {
  const app = await montar();
  await app.api.diagGuardarResultado(terminado(1));
  assert.match(pintarResumen(app), /Último diagnóstico: 7\/20/);
  await app.get("diag-ultimo-ver").onclick();
  assert.deepEqual(app.llamadas.go, ["diagnostico"]);
  assert.equal(app.llamadas.banco, 0, "no hace falta el banco para ver lo guardado");
  const html = app.ultimaHtml();
  assert.match(html, /Resultado del diagnóstico/);
  assert.match(html, /Resultado guardado el fecha 2026-12-29/);
  assert.equal((html.match(/data-diag-bloque="/g) ?? []).length, 3);
  assert.equal(app.api.estado().diagVer, false, "la petición de ver se consume");
  // Tras recargar la página (otro módulo, mismo almacenamiento) sigue ahí.
  const recargada = await montar({ almacenReal: app.almacenReal });
  assert.match(pintarResumen(recargada), /Último diagnóstico: 7\/20/);
  await recargada.get("diag-ultimo-ver").onclick();
  assert.match(recargada.ultimaHtml(), /<strong>7 aciertos<\/strong> de 20/);
  assert.equal(recargada.llamadas.banco, 0);
  // «Estudiar tema» desde el resultado guardado abre la lectura directa.
  const tema = recargada.botones.find(b => b.attrs.has("data-diag-tema"));
  assert.ok(tema, "hay botón de estudiar tema");
  tema.onclick();
  assert.equal(recargada.llamadas.abrir.length, 1);
  assert.equal(recargada.llamadas.abrir[0][1], true);
  assert.match(recargada.llamadas.abrir[0][0], /^tai-2026-t0\d$/);
});

test("flujo: «Repetir diagnóstico» no repite la selección del último intento", async () => {
  const app = await montar();
  await app.api.diagGuardarResultado(terminado(1));
  pintarResumen(app);
  await app.api.diagnostico();      // desde Tests, sin pulsar «Repetir»
  const primera = app.api.estado().diagPlan;
  assert.equal(primera.semilla, "diagnostico-2026-12-29-2", "tras un intento guardado, el siguiente no repite la selección");
  pintarResumen(app);
  await app.get("diag-ultimo-repetir").onclick();
  const segunda = app.api.estado().diagPlan;
  assert.equal(segunda.semilla, "diagnostico-2026-12-29-3", "repetir sube el intento");
  assert.notDeepEqual(primera.ids, segunda.ids);
  assert.match(app.ultimaHtml(), /Empezar diagnóstico/);
  // Sin nada guardado: el primer intento del día usa la semilla de siempre.
  const virgen = await montar();
  await virgen.api.diagnostico();
  assert.equal(virgen.api.estado().diagPlan.semilla, "diagnostico-2026-12-29-1");
});

test("flujo: programa distinto de TAI no reabre el resultado de TAI ni inventa preguntas", async () => {
  const app = await montar({ programa: "cyl-soporte-2026" });
  await app.api.diagGuardarResultado(terminado());
  assert.equal(app.api.diagnosticoUltimo(), "", "el resumen es del programa activo: no hay uno de CyL");
  await app.api.diagnostico();
  assert.match(app.ultimaHtml(), /solo está disponible para TAI 2026/);
});

test("flujo: «Estudiar tema» abre la lectura directa o el catálogo con aviso", async () => {
  const app = await montar();
  await app.api.estudiarTemaDiagnostico("b1-t01");
  assert.deepEqual(app.llamadas.abrir, [["tai-2026-t01", true]], "lectura guiada, reanudando donde toca");
  assert.deepEqual(app.llamadas.go, []);
  await app.api.estudiarTemaDiagnostico("b1-t02");   // existe pero sin lectura guiada
  await app.api.estudiarTemaDiagnostico("b9-t99");   // no existe
  assert.equal(app.llamadas.abrir.length, 1);
  assert.deepEqual(app.llamadas.go, ["guided", "guided"], "Temas (#temas), sin quedarse en un callejón");
  assert.match(app.llamadas.notify[0], /aún no tiene lectura guiada/);
  assert.match(app.llamadas.notify[1], /No encontramos ese tema/);
});

test("estudio.mjs: resumen en Inicio y Tests, sin tocar rutas ni intentos", async () => {
  const app = await leer("estudio.mjs");
  assert.match(app, /try \{ diagUltimo = diagnosticoUltimo\(\); \} catch/);
  assert.match(app, /const diagCta = diagUltimo \|\| \(libraryChoice\.program === "tai-2026" && sinHistorial && !planHasHistory \?/);
  assert.match(app, /\$\{feature\}\$\{diagCta\}\$\{accesosTiles\}/);
  assert.match(app, /<\/button><\/div>\n    \$\{diagUltimo\}\n    <div class="study-presets"/);
  assert.equal((app.match(/try \{ enlazarDiagnosticoUltimo\(\); \} catch/g) ?? []).length, 2, "se enlaza en Inicio y en Tests, sin romperlos si falla");
  assert.match(app, /return abrirGuiado\(destino\.id, true\);/);
  const bloque = app.slice(app.indexOf("/* Diagnóstico inicial de TAI"), app.indexOf("const pages = { home"));
  assert.match(bloque, /progress\.markDoubts\(filas\)/);
  assert.doesNotMatch(bloque, /progress\.(?!markDoubts)|savePractice|storeExam|clearSavedPractice|rate\(|localStorage/);
  // Ni hash propio ni cambios en el enrutador: el diagnóstico no es una ruta.
  assert.doesNotMatch(await leer("estudio-rutas.mjs"), /diagnostico/);
  // No entra en la copia de seguridad (documentado): ninguna referencia en exportar/importar.
  const progreso = await leer("estudio-progreso.mjs");
  assert.doesNotMatch(progreso, /opofuente-diagnostico/);
});
