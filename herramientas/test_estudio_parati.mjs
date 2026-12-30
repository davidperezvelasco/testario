import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import {
  DURACIONES, ITEMS_POR_DURACION, MICRO_KEY, ambitoDePrograma, claveMicro, coincideAmbito, construirParaTi, diaMadrid,
  esVencida, faseDePlan, guardarMicro, leerMicro, normalizarDuracion, normalizarMicro,
} from "../app/estudio-parati.mjs";

const AHORA = Date.parse("2026-12-30T10:00:00Z");
const DIA = 86_400_000;
const BLOQUES = ["b1", "b2", "b3", "b4"];

let n = 0;
const pregunta = (extra = {}) => {
  n += 1;
  const b = extra.b ?? BLOQUES[n % 4];
  return { id: `q${n}`, b, t: `${b}-t${n % 7}`, e: `Enunciado ${n}`, o: ["A", "B", "C", "D"].map(l => `${l} ${n}`), c: n % 4,
    x: "Explicación", keyState: "definitiva", studyKey: `k${n}`, ...extra };
};
const banco = (cantidad, extra = {}) => Array.from({ length: cantidad }, () => pregunta(extra));
const ficha = (id, extra = {}) => ({ id, block: "b1", updated: AHORA - 5 * DIA, attempts: 2, hits: 1, last: true, doubt: false, errata: false,
  card: { due: new Date(AHORA + 3 * DIA).toISOString(), last_review: new Date(AHORA - 4 * DIA).toISOString() }, ...extra });
const vencida = (id, dias = 2, extra = {}) => ficha(id, { card: { due: new Date(AHORA - dias * DIA).toISOString() }, ...extra });
const base = (extra = {}) => ({ programa: "tai-2026", ahora: AHORA, cards: [], preguntas: [], plan: { mode: "none", daysLeft: null }, ...extra });
const ids = r => r.items.map(i => i.id);

test("duraciones: 3, 6 y 10 min dan 6, 11 y 16 preguntas", () => {
  assert.deepEqual([...DURACIONES], [3, 6, 10]);
  assert.deepEqual({ ...ITEMS_POR_DURACION }, { 3: 6, 6: 11, 10: 16 });
  const preguntas = banco(80);
  for (const duracion of DURACIONES) {
    const r = construirParaTi(base({ preguntas, duracion }));
    assert.equal(r.items.length, ITEMS_POR_DURACION[duracion], `${duracion} min`);
    assert.equal(r.duracion, duracion);
    assert.equal(r.escaso, false);
  }
  assert.equal(construirParaTi(base({ preguntas })).duracion, 6, "por defecto 6 min");
  for (const raro of [0, 4, "x", null, undefined, NaN, 99]) assert.equal(normalizarDuracion(raro), 6, String(raro));
  assert.equal(normalizarDuracion("10"), 10);
});

test("prioridades: duda y fallo antes que repaso vencido, y estos antes que lo nuevo; cada ítem trae motivo", () => {
  const preguntas = banco(60);
  const [duda, fallo, repaso, ...resto] = preguntas;
  const cards = [ficha(duda.id, { doubt: true }), ficha(fallo.id, { last: false, hits: 0 }), vencida(repaso.id, 5)];
  const r = construirParaTi(base({ preguntas, cards, duracion: 6, plan: { mode: "future", daysLeft: 20 } }));
  const tipos = Object.fromEntries(r.items.map(i => [i.id, i.tipo]));
  assert.equal(tipos[duda.id], "duda");
  assert.equal(tipos[fallo.id], "fallo");
  assert.equal(tipos[repaso.id], "repaso");
  assert.ok(r.items.length === 11 && r.items.every(i => i.motivo.length > 10 && i.etiqueta), "motivo y etiqueta legibles");
  assert.ok(r.items.filter(i => i.tipo === "nuevo").length >= 1, "completa con novedad");
  assert.ok(resto.length > 0);
  assert.match(r.items.find(i => i.id === duda.id).motivo, /duda/i);
  assert.match(r.items.find(i => i.id === fallo.id).motivo, /fallaste/i);
  assert.match(r.items.find(i => i.id === repaso.id).motivo, /FSRS.*5 días de retraso/);
  assert.equal(r.fase, "consolidacion");
  assert.match(r.resumen.texto, /11 preguntas/);
  assert.ok(r.resumen.porQue.some(l => /repaso|examen/i.test(l)));
});

test("un repaso más atrasado y con más fallos sale antes dentro de su grupo", () => {
  const preguntas = banco(30);
  const [a, b] = preguntas;
  const cards = [vencida(a.id, 1), vencida(b.id, 20, { hits: 0, attempts: 3 })];
  // Cuota de repaso de 1 hueco: fase «hoy» limita a 3 y solo cabe repaso.
  const r = construirParaTi(base({ preguntas, cards, duracion: 3, plan: { mode: "today", daysLeft: 0 } }));
  assert.equal(r.fase, "hoy");
  assert.deepEqual(new Set(ids(r)), new Set([a.id, b.id]));
  assert.ok(r.items.every(i => i.tipo === "repaso"), "solo repaso el día del examen");
});

test("diagnóstico: fallos del diagnóstico y temas/bloques con lagunas pesan antes que lo nuevo genérico", () => {
  const preguntas = banco(80);
  const fallada = preguntas[0];
  const flojo = preguntas.filter(q => q.b === "b2").slice(0, 8);
  const diagnostico = { fallos: [fallada.id], prioridades: { modo: "refuerzo", bloques: [{ bloque: "b2", lagunas: 4, temas: [] }] } };
  const cards = [ficha(fallada.id, { doubt: true })];
  const r = construirParaTi(base({ preguntas, cards, diagnostico, duracion: 6, plan: { mode: "none", daysLeft: null } }));
  assert.equal(r.items.find(i => i.id === fallada.id).tipo, "diagnostico");
  assert.match(r.items.find(i => i.id === fallada.id).motivo, /diagnóstico/);
  const refuerzos = r.items.filter(i => i.tipo === "refuerzo");
  assert.ok(refuerzos.length >= 2 && refuerzos.every(i => i.fila.b === "b2"), "refuerzo en el bloque con lagunas");
  assert.ok(refuerzos.every(i => /diagnóstico/.test(i.motivo)));
  assert.ok(flojo.length >= refuerzos.length);
  assert.equal(r.sugerirDiagnostico, false, "ya hay diagnóstico");
});

test("bloques débiles: sale refuerzo de lo nuevo del bloque con peor acierto", () => {
  const preguntas = banco(80);
  const cards = Array.from({ length: 6 }, (_, i) => ficha(`hist${i}`, { block: "b3", attempts: 4, hits: 1 }));
  const r = construirParaTi(base({ preguntas, cards, duracion: 6 }));
  const debiles = r.items.filter(i => i.tipo === "debil");
  assert.ok(debiles.length >= 2 && debiles.every(i => i.fila.b === "b3"));
  assert.match(debiles[0].motivo, /Bloque 3.*25 %/);
  // El plan puede imponer sus propios bloques débiles.
  const r2 = construirParaTi(base({ preguntas, cards: [ficha("previa")], duracion: 6, plan: { mode: "none", daysLeft: null, bloquesDebiles: [{ id: "b4", accuracy: .4 }] } }));
  assert.ok(r2.items.some(i => i.tipo === "debil" && i.fila.b === "b4"));
});

test("tema en curso: va antes que la novedad repartida", () => {
  const preguntas = banco(80);
  const propias = preguntas.filter(q => q.t === "b1-t3" || q.t === "b2-t3").slice(0, 5);
  const plan = { mode: "none", daysLeft: null, temaEnCurso: { titulo: "Tema 12", coincide: q => propias.some(p => p.id === q.id) } };
  const r = construirParaTi(base({ preguntas, plan, duracion: 6, cards: [ficha("otra", { attempts: 1, hits: 1 })] }));
  const curso = r.items.filter(i => i.tipo === "en_curso");
  assert.ok(curso.length >= 3 && curso.every(i => propias.some(p => p.id === i.id)));
  assert.match(curso[0].motivo, /Tema 12/);
});

test("fases del examen: más repaso y menos novedad cuanto más cerca", () => {
  const preguntas = banco(200);
  const venc = preguntas.slice(0, 40);
  const cards = venc.map(q => vencida(q.id, 3));
  const cuenta = plan => construirParaTi(base({ preguntas, cards, duracion: 10, plan }));
  const lejos = cuenta({ mode: "future", daysLeft: 90 }), sprint = cuenta({ mode: "future", daysLeft: 10 }), ultima = cuenta({ mode: "future", daysLeft: 3 });
  assert.equal(lejos.fase, "base"); assert.equal(sprint.fase, "sprint"); assert.equal(ultima.fase, "ultima_semana");
  assert.ok(lejos.conteo.repaso < sprint.conteo.repaso, "repaso sube");
  assert.ok(lejos.conteo.nuevo > sprint.conteo.nuevo, "novedad baja");
  assert.equal(ultima.conteo.nuevo, 0, "última semana no abre temas nuevos");
  assert.ok(ultima.conteo.repaso >= 10);
  assert.equal(faseDePlan({ mode: "none", daysLeft: null }, false), "sin_historial");
  assert.equal(faseDePlan({ mode: "future", daysLeft: 45 }, true), "consolidacion");
  assert.equal(faseDePlan({ mode: "future", daysLeft: 46 }, true), "base");
  assert.equal(faseDePlan({ mode: "future", daysLeft: 14 }, true), "sprint");
  assert.equal(faseDePlan({ mode: "past", daysLeft: -4 }, true), "base");
  assert.equal(faseDePlan({ mode: "today", daysLeft: 0 }, true), "hoy");
});

test("filtros duros: clave, estado, programa, reservas, reservas A/B, duplicados y respondidas hoy", () => {
  const buenas = banco(30);
  const malas = [
    pregunta({ c: null }), pregunta({ c: undefined }), pregunta({ keyState: "sin_verificar" }), pregunta({ keyState: "anulada" }),
    pregunta({ keyState: "propuesta" }), pregunta({ outsideProgram: true }), pregunta({ o: ["solo una"], c: 0 }), pregunta({ c: 9 }),
  ];
  const otroPrograma = [pregunta({ b: "b1", t: "gsi-2026-t1" }), pregunta({ b: "c1", t: "cyl-soporte-2026-x" })];
  const reservadas = [pregunta({ exam: "tai-li-2024-modelo-b" }), pregunta({ reserva: true }), pregunta({ reservada: true }), pregunta({})];
  const duplicada = { ...buenas[0], id: "copia-de-q" };
  const respondidaHoy = pregunta({});
  const cards = [ficha(respondidaHoy.id, { updated: AHORA - 3_600_000 })];
  const preguntas = [...malas, ...otroPrograma, ...reservadas, duplicada, respondidaHoy, ...buenas];
  const r = construirParaTi(base({ preguntas, cards, duracion: 10, reservas: [reservadas[3].id], examenesReservados: ["tai-li-2024-modelo-b"] }));
  const salida = new Set(ids(r));
  for (const q of [...malas, ...otroPrograma, ...reservadas, respondidaHoy]) assert.ok(!salida.has(q.id), `${q.id} no debería salir`);
  assert.ok(!(salida.has("copia-de-q") && salida.has(buenas[0].id)), "equivalentes (studyKey) no se repiten");
  assert.equal(r.items.length, 16);
  assert.ok(r.descartes.clave >= 8 && r.descartes.programa === 2 && r.descartes.reserva === 4 && r.descartes.hoy === 1 && r.descartes.duplicada === 1, JSON.stringify(r.descartes));
  // GSI y CyL: solo su programa.
  const gsi = banco(20, { t: "gsi-2026-t1", b: "b2" }), cyl = banco(20, { b: "c1", t: "cyl-soporte-2026-t1" });
  const todo = [...buenas, ...gsi, ...cyl];
  assert.ok(construirParaTi(base({ preguntas: todo, programa: "gsi-2026" })).items.every(i => i.fila.t.startsWith("gsi-2026-")));
  assert.ok(construirParaTi(base({ preguntas: todo, programa: { id: "cyl-soporte-2026" } })).items.every(i => i.fila.t.startsWith("cyl-soporte-2026-")));
  assert.ok(construirParaTi(base({ preguntas: todo, programa: "tai-2026" })).items.every(i => /^b[1-4]$/.test(i.fila.b) && !i.fila.t.startsWith("gsi-")));
});

test("sin duplicados ni repetidos y como mucho 2 del mismo tema seguidas", () => {
  const preguntas = banco(120, { b: "b1" }).map((q, i) => ({ ...q, t: i % 3 === 0 ? "b1-tema-a" : i % 3 === 1 ? "b1-tema-b" : "b1-tema-c" }));
  const r = construirParaTi(base({ preguntas, duracion: 10 }));
  assert.equal(new Set(ids(r)).size, r.items.length);
  assert.equal(new Set(r.items.map(i => i.fila.studyKey)).size, r.items.length);
  for (let i = 2; i < r.items.length; i++) {
    assert.ok(!(r.items[i].fila.t === r.items[i - 1].fila.t && r.items[i].fila.t === r.items[i - 2].fila.t), `tema repetido en ${i}`);
  }
  assert.deepEqual(r.items.map(i => i.posicion), r.items.map((_, i) => i + 1));
});

test("la sesión abre con una pregunta que se domina y cierra afianzando", () => {
  const preguntas = banco(60);
  const solidas = preguntas.slice(0, 3);
  const cards = [vencida(solidas[0].id, 1, { attempts: 10, hits: 9 }), vencida(solidas[1].id, 1, { attempts: 10, hits: 8 }),
    vencida(preguntas[3].id, 9, { attempts: 4, hits: 0 }), vencida(preguntas[4].id, 9, { attempts: 4, hits: 0 })];
  const r = construirParaTi(base({ preguntas, cards, duracion: 6, plan: { mode: "future", daysLeft: 10 } }));
  assert.equal(r.items[0].id, solidas[0].id);
  assert.equal(r.items.at(-1).id, solidas[1].id);
});

test("determinismo: mismas entradas, misma sesión; otra semilla, otro orden pero mismas reglas", () => {
  const preguntas = banco(150);
  const cards = preguntas.slice(0, 30).map((q, i) => i % 2 ? vencida(q.id, i) : ficha(q.id, { doubt: true }));
  const entrada = base({ preguntas, cards, duracion: 6, plan: { mode: "future", daysLeft: 30 } });
  const a = construirParaTi(entrada), b = construirParaTi({ ...entrada, preguntas: [...preguntas], cards: [...cards].reverse() });
  assert.deepEqual(ids(a), ids(b));
  assert.deepEqual(a.items.map(i => i.motivo), b.items.map(i => i.motivo));
  assert.deepEqual(a.resumen, b.resumen);
  const c = construirParaTi({ ...entrada, semilla: "otra" });
  assert.notDeepEqual(ids(a), ids(c));
  assert.equal(c.items.length, a.items.length);
  assert.equal(JSON.stringify(construirParaTi(entrada)), JSON.stringify(a), "reloj inyectado, sin azar oculto");
  assert.equal(a.semilla, `${diaMadrid(AHORA)}|tai-2026|6`);
});

test("estado vacío útil: sin banco, sin candidatas, todo al día y día del examen", () => {
  const vacio = construirParaTi(base());
  assert.equal(vacio.vacio, true); assert.equal(vacio.items.length, 0); assert.equal(vacio.motivoVacio, "sin_banco");
  assert.match(vacio.resumen.texto, /No hay preguntas/);
  const soloMalas = construirParaTi(base({ preguntas: banco(5, { keyState: "sin_verificar" }) }));
  assert.equal(soloMalas.vacio, true); assert.equal(soloMalas.motivoVacio, "sin_candidatas");
  // Todo visto y sin vencer: al día (nada nuevo si no hay más banco).
  const preguntas = banco(6);
  const cards = preguntas.map(q => ficha(q.id));
  const alDia = construirParaTi(base({ preguntas, cards, plan: { mode: "future", daysLeft: 20 } }));
  assert.equal(alDia.vacio, true); assert.equal(alDia.motivoVacio, "al_dia");
  const examen = construirParaTi(base({ preguntas: banco(10), plan: { mode: "today", daysLeft: 0 } }));
  assert.equal(examen.vacio, true); assert.equal(examen.motivoVacio, "dia_examen");
  // Poco material: sale lo que hay y se avisa.
  const poco = construirParaTi(base({ preguntas: banco(4), duracion: 10 }));
  assert.equal(poco.items.length, 4); assert.equal(poco.escaso, true);
  assert.match(poco.resumen.texto, /no hay más material/);
  // Datos basura no rompen el motor.
  const roto = construirParaTi({ cards: "x", preguntas: [null, 7, {}, { id: 3 }], ahora: "nunca", plan: 5, diagnostico: [] });
  assert.equal(roto.vacio, true);
  assert.doesNotThrow(() => construirParaTi());
});

test("sin historial en TAI sugiere el diagnóstico; fuera de TAI no", () => {
  const preguntas = banco(40);
  assert.equal(construirParaTi(base({ preguntas })).sugerirDiagnostico, true);
  assert.equal(construirParaTi(base({ preguntas })).fase, "sin_historial");
  assert.equal(construirParaTi(base({ preguntas, programa: "gsi-2026" })).sugerirDiagnostico, false);
  assert.equal(construirParaTi(base({ preguntas, cards: [ficha("x")] })).sugerirDiagnostico, false);
});

test("novedad repartida por bloques (no todo de uno) y vigencia histórica solo al final", () => {
  const preguntas = [...banco(40, { b: "b1" }), ...banco(40, { b: "b2" }), ...banco(40, { b: "b3" }), ...banco(40, { b: "b4" })];
  const r = construirParaTi(base({ preguntas, duracion: 10 }));
  assert.equal(new Set(r.items.map(i => i.fila.b)).size, 4);
  const mezcla = [...banco(30, { vigencia: "historica" }), ...banco(8)];
  const m = construirParaTi(base({ preguntas: mezcla, duracion: 10 }));
  const hist = m.items.filter(i => i.fila.vigencia === "historica").length;
  assert.equal(m.items.slice(0, 8).filter(i => i.fila.vigencia === "historica").length <= hist, true);
  assert.equal(m.items.filter(i => i.fila.vigencia !== "historica").length, 8, "primero lo vigente, lo histórico solo rellena");
  assert.equal(m.items.length, 16);
});

test("reloj y vencimiento: esVencida y día de Madrid", () => {
  assert.equal(esVencida(ficha("a"), AHORA), false);
  assert.equal(esVencida(vencida("a"), AHORA), true);
  assert.equal(esVencida(ficha("a", { doubt: true }), AHORA), true);
  assert.equal(esVencida(ficha("a", { last: false }), AHORA), true);
  assert.equal(esVencida(null, AHORA), false);
  assert.equal(diaMadrid(Date.parse("2026-12-30T23:30:00Z")), "2026-12-31", "Madrid es UTC+1 en invierno");
  assert.equal(diaMadrid(Date.parse("2026-07-01T22:30:00Z")), "2026-07-02", "y UTC+2 en verano");
  // Con otro criterio inyectado (progress.isDue) manda ese.
  const preguntas = banco(20);
  const r = construirParaTi(base({ preguntas, cards: [ficha(preguntas[0].id)], vencida: () => true, duracion: 3 }));
  assert.equal(r.items.find(i => i.id === preguntas[0].id)?.tipo, "repaso");
  assert.equal(ambitoDePrograma("gsi-2026"), "gsi"); assert.equal(ambitoDePrograma({ id: "x", scope: "tai" }), "tai"); assert.equal(ambitoDePrograma(""), "");
  assert.equal(coincideAmbito("b1", "b1-t1", "tai"), true); assert.equal(coincideAmbito("b1", "gsi-2026-t1", "tai"), false);
  assert.equal(coincideAmbito("c1", "x", ""), true);
});

/* ---------- Estado local ---------- */

const almacen = (inicial = {}, falla = false) => {
  const datos = new Map(Object.entries(inicial));
  return { datos, getItem: k => { if (falla) throw new Error("bloqueado"); return datos.has(k) ? datos.get(k) : null; },
    setItem: (k, v) => { if (falla) throw new Error("bloqueado"); datos.set(k, String(v)); } };
};
const estado = (extra = {}) => ({ programa: "tai-2026", dia: "2026-12-30", duracion: 6, ids: ["q1", "q2"], practicaId: "p1", estado: "en_curso", ts: 5, ...extra });

test("estado micro: clave micro:<fecha>, ida y vuelta, sin duplicar y por programa", () => {
  const a = almacen();
  assert.equal(claveMicro("tai-2026", "2026-12-30"), "micro:2026-12-30:tai-2026");
  assert.equal(leerMicro(a, "tai-2026", "2026-12-30"), null);
  assert.equal(guardarMicro(a, estado()), true);
  assert.deepEqual(leerMicro(a, "tai-2026", "2026-12-30"), estado());
  assert.equal(guardarMicro(a, estado({ estado: "terminada" })), true);
  const guardado = JSON.parse(a.datos.get(MICRO_KEY));
  assert.equal(Object.keys(guardado.sesiones).length, 1, "misma clave: se sustituye");
  assert.equal(leerMicro(a, "tai-2026", "2026-12-30").estado, "terminada");
  guardarMicro(a, estado({ programa: "gsi-2026" }));
  assert.equal(leerMicro(a, "gsi-2026", "2026-12-30").programa, "gsi-2026");
  assert.equal(leerMicro(a, "tai-2026", "2026-12-30").estado, "terminada");
  assert.equal(leerMicro(a, "tai-2026", "2026-12-29"), null);
});

test("estado micro: datos corruptos o hostiles se ignoran y el almacén bloqueado no rompe", () => {
  for (const raw of ["{no json", "[]", "null", JSON.stringify({ sesiones: [] }), JSON.stringify({ sesiones: { "micro:2026-12-30:tai-2026": { programa: "../x" } } })]) {
    assert.equal(leerMicro(almacen({ [MICRO_KEY]: raw }), "tai-2026", "2026-12-30"), null, raw);
  }
  for (const malo of [null, [], "x", { ...estado(), programa: "A b" }, { ...estado(), dia: "30/12/2026" }, { ...estado(), estado: "otro" }]) {
    assert.equal(normalizarMicro(malo), null);
    assert.equal(guardarMicro(almacen(), malo), false);
  }
  const limpio = normalizarMicro({ ...estado(), duracion: 99, ids: ["a", "a", 3, "b", ""], practicaId: 7, ts: -1 });
  assert.deepEqual(limpio.ids, ["a", "b"]); assert.equal(limpio.duracion, 6); assert.equal(limpio.practicaId, ""); assert.equal(limpio.ts, 0);
  const bloqueado = almacen({}, true);
  assert.equal(leerMicro(bloqueado, "tai-2026", "2026-12-30"), null);
  assert.equal(guardarMicro(bloqueado, estado()), false);
  assert.equal(guardarMicro(null, estado()), false);
  // Solo se conservan los últimos días.
  const a = almacen();
  for (let d = 1; d <= 25; d++) guardarMicro(a, estado({ dia: `2026-11-${String(d).padStart(2, "0")}` }));
  const dias = Object.values(JSON.parse(a.datos.get(MICRO_KEY)).sesiones).map(s => s.dia);
  assert.equal(dias.length, 21); assert.ok(!dias.includes("2026-11-01") && dias.includes("2026-11-25"));
});

/* ---------- Integración (estática) ---------- */

const app = nombre => readFile(new URL(`../app/${nombre}`, import.meta.url), "utf8");
const herramienta = nombre => readFile(new URL(`./${nombre}`, import.meta.url), "utf8");

test("integración: ruta #parati, vista, CTA en Inicio, flujo de práctica, SW y empaquetado", async () => {
  const [rutas, estudio, sw, html, css, py] = await Promise.all([app("estudio-rutas.mjs"), app("estudio.mjs"), app("estudio-sw.mjs"),
    app("estudio.html"), app("estudio-parati.css"), herramienta("empaquetar_estudio.py")]);
  assert.match(rutas, /parati: "parati"/);
  assert.match(estudio, /from "\.\/estudio-parati\.mjs"/);
  assert.match(estudio, /home, parati: paraTi, guided/);
  assert.match(estudio, /id="home-parati"/);
  assert.match(estudio, /Estudiar para mí/);
  assert.match(estudio, /Listo por hoy/);
  assert.match(estudio, /Cambiar duración/);
  assert.match(estudio, /¿Por qué estas preguntas\?/);
  assert.match(estudio, /loadSession\("study"/);
  assert.match(html, /<link rel="stylesheet" href="\.\/estudio-parati\.css">/);
  for (const nombre of ["estudio-parati.mjs", "estudio-parati.css"]) {
    assert.ok(sw.includes(`"${nombre}"`), `${nombre} en el SHELL del SW`);
    assert.ok(py.includes(`"${nombre}"`), `${nombre} en ASSETS`);
  }
  assert.match(sw, /opofuente-estudio-shell-v80/);
  assert.match(css, /@media \(max-width: 360px\)|@media \(max-width:360px\)/);
  assert.match(css, /prefers-reduced-motion/);
  assert.ok(!/(?:https?:)?\/\/(?!www\.w3\.org)/.test(css.replace(/\/\*[\s\S]*?\*\//g, "")), "sin URLs externas");
});
