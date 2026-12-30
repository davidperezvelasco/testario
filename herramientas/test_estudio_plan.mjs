import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import {
  DAILY_GOALS, DEFAULT_GOAL, PLAN_KEY, answeredToday, dailyProgress, daysUntil, examStatus, loadSettings,
  normalizeSettings, normalizeStored, planSemanal, resilientStorage, resumenPlan, saveSettings, settingsFor,
  summarizeCards, validIsoDate, validateSettings, weakBlocks,
} from "../app/estudio-plan.mjs";

const TODAY = "2026-12-28";
const fakeStorage = (initial = {}) => {
  const data = new Map(Object.entries(initial));
  return { data, getItem: key => (data.has(key) ? data.get(key) : null), setItem: (key, value) => { data.set(key, String(value)); } };
};
const blocked = () => ({ getItem() { throw new Error("SecurityError"); }, setItem() { throw new Error("SecurityError"); } });

test("fechas ISO: solo días reales de calendario", () => {
  for (const ok of ["2026-12-28", "2028-02-29", "2000-01-01", "2100-12-31"]) assert.equal(validIsoDate(ok), true, ok);
  for (const bad of ["2026-02-30", "2027-02-29", "2026-13-01", "2026-00-10", "28/12/2026", "2026-1-5", "1999-12-31", "2101-01-01",
    "", null, undefined, 20261228, {}, [], "2026-12-28T10:00:00Z"]) assert.equal(validIsoDate(bad), false, String(bad));
});

test("días restantes: futuro, día del examen, mañana y fecha pasada", () => {
  assert.equal(daysUntil("2027-01-27", TODAY), 30);
  assert.equal(daysUntil(TODAY, TODAY), 0);
  assert.equal(daysUntil("2026-12-29", TODAY), 1);
  assert.equal(daysUntil("2026-12-27", TODAY), -1);
  assert.equal(daysUntil("2026-03-28", "2026-03-29"), -1, "con el cambio de hora no se pierde un día");
  assert.equal(daysUntil("2026-03-30", "2026-03-28"), 2);
  assert.equal(daysUntil("2029-03-01", "2028-02-29"), 366);
  assert.equal(daysUntil("", TODAY), null);
  assert.equal(daysUntil("2027-01-01", "ayer"), null);
  assert.deepEqual(examStatus("2027-02-11", TODAY), { kind: "future", days: 45, texto: "Faltan 45 días para el examen" });
  assert.equal(examStatus("2026-12-29", TODAY).texto, "Falta 1 día para el examen");
  assert.deepEqual(examStatus(TODAY, TODAY), { kind: "today", days: 0, texto: "Hoy es el examen" });
  assert.deepEqual(examStatus("2026-12-27", TODAY), { kind: "past", days: -1, texto: "El examen fue ayer" });
  assert.equal(examStatus("2026-12-18", TODAY).texto, "El examen fue hace 10 días");
  assert.equal(examStatus("", TODAY).kind, "none");
  assert.equal(examStatus("basura", TODAY).kind, "none");
});

test("objetivo diario: 10, 15, 25 y 40; cualquier otro valor se rechaza", () => {
  assert.deepEqual([...DAILY_GOALS], [10, 15, 25, 40]);
  assert.equal(DEFAULT_GOAL, 15);
  for (const goal of DAILY_GOALS) {
    assert.deepEqual(validateSettings({ examDate: "", dailyGoal: goal }, TODAY), { ok: true, errors: {}, settings: { examDate: "", dailyGoal: goal } });
    assert.equal(validateSettings({ examDate: "", dailyGoal: String(goal) }, TODAY).settings.dailyGoal, goal, "valor de formulario");
  }
  for (const bad of [0, 5, 20, 41, -10, "", "abc", null, undefined, NaN, true, [25], {}]) {
    const check = validateSettings({ examDate: "", dailyGoal: bad }, TODAY);
    assert.equal(check.ok, false, String(bad));
    assert.match(check.errors.dailyGoal, /10, 15, 25 o 40/);
    assert.equal(check.settings, null);
  }
});

test("validación de la fecha: vacía vale, inválida o pasada no, hoy sí", () => {
  const check = examDate => validateSettings({ examDate, dailyGoal: 15 }, TODAY);
  assert.equal(check("").ok, true);
  assert.equal(check("  ").settings.examDate, "");
  assert.equal(check("2027-03-14").settings.examDate, "2027-03-14");
  assert.equal(check(TODAY).ok, true, "el mismo día del examen se acepta");
  assert.match(check("2026-12-27").errors.examDate, /ya ha pasado/);
  assert.match(check("2026-02-30").errors.examDate, /fecha válida/);
  assert.match(check("mañana").errors.examDate, /fecha válida/);
  assert.equal(check("2026-12-27").settings, null);
  assert.equal(validateSettings({ examDate: "2026-12-27", dailyGoal: 15 }).ok, true, "sin «hoy» no se compara con el pasado");
  assert.equal(validateSettings(null, TODAY).ok, false);
  assert.equal(validateSettings("x", TODAY).ok, false);
  const both = validateSettings({ examDate: "xx", dailyGoal: 3 }, TODAY);
  assert.deepEqual(Object.keys(both.errors).sort(), ["dailyGoal", "examDate"]);
});

test("progreso diario: preguntas de hoy frente al objetivo", () => {
  assert.deepEqual(dailyProgress(0, 10), { done: 0, goal: 10, remaining: 10, percent: 0, reached: false });
  assert.deepEqual(dailyProgress(5, 10), { done: 5, goal: 10, remaining: 5, percent: 50, reached: false });
  assert.deepEqual(dailyProgress(25, 25), { done: 25, goal: 25, remaining: 0, percent: 100, reached: true });
  assert.deepEqual(dailyProgress(90, 40), { done: 90, goal: 40, remaining: 0, percent: 100, reached: true });
  assert.equal(dailyProgress(1, 40).percent, 2);
  assert.equal(dailyProgress(-3, 15).done, 0);
  assert.equal(dailyProgress("x", 15).done, 0);
  assert.equal(dailyProgress(4.9, 15).done, 4);
  assert.equal(dailyProgress(3, 7).goal, 15, "objetivo no permitido: el de siempre");
  const dayOf = ms => (ms === 10 ** 16 ? null : new Date(ms).toISOString().slice(0, 10));
  const day = Date.parse("2026-12-28T10:00:00Z");
  const cards = [{ updated: day }, { updated: day + 1000 }, { updated: day - 3 * 86_400_000 }, { updated: 0 }, { updated: 10 ** 16 }, null, {}, { updated: "x" }];
  assert.equal(answeredToday(cards, TODAY, dayOf), 2);
  assert.equal(answeredToday(undefined, TODAY, dayOf), 0);
  assert.equal(answeredToday(cards, TODAY, () => { throw new Error("rota"); }), 0);
});

test("almacenamiento: guardar, leer y repartir la fecha por oposición", () => {
  const store = fakeStorage();
  assert.deepEqual(loadSettings(store, "tai-2026"), { examDate: "", dailyGoal: 15, available: true });
  assert.deepEqual(saveSettings(store, { examDate: "2027-03-01", dailyGoal: 25 }, "tai-2026"),
    { settings: { examDate: "2027-03-01", dailyGoal: 25 }, persisted: true });
  assert.equal(PLAN_KEY, "opofuente-plan-v1");
  assert.ok(store.data.has("opofuente-plan-v1"));
  assert.deepEqual(loadSettings(store, "tai-2026"), { examDate: "2027-03-01", dailyGoal: 25, available: true });
  assert.equal(loadSettings(store, "cyl-soporte-2026").examDate, "", "otra oposición: sin fecha");
  assert.equal(loadSettings(store, "cyl-soporte-2026").dailyGoal, 25, "el objetivo es común");
  saveSettings(store, { examDate: "2027-05-09", dailyGoal: 40 }, "cyl-soporte-2026");
  assert.equal(loadSettings(store, "tai-2026").examDate, "2027-03-01");
  assert.equal(loadSettings(store, "cyl-soporte-2026").examDate, "2027-05-09");
  saveSettings(store, { examDate: "", dailyGoal: 10 }, "tai-2026");
  assert.equal(loadSettings(store, "tai-2026").examDate, "");
  assert.equal(loadSettings(store, "cyl-soporte-2026").examDate, "2027-05-09", "quitar una fecha no toca la otra");
  assert.equal(loadSettings(store, "tai-2026").dailyGoal, 10);
  // Sin programa: clave global.
  saveSettings(store, { examDate: "2027-06-01", dailyGoal: 15 });
  assert.equal(loadSettings(store).examDate, "2027-06-01");
  // Un programa con una clave rara no se cuela en la estructura.
  saveSettings(store, { examDate: "2027-07-01", dailyGoal: 15 }, "__proto__");
  assert.equal(loadSettings(store).examDate, "2027-07-01", "programa no válido: cae en la clave global");
  assert.equal(Object.prototype.polluted, undefined);
});

test("almacenamiento bloqueado: no lanza y avisa de que no se guardó", () => {
  assert.deepEqual(loadSettings(blocked(), "tai-2026"), { examDate: "", dailyGoal: 15, available: false });
  assert.deepEqual(loadSettings(null, "tai-2026"), { examDate: "", dailyGoal: 15, available: false });
  assert.deepEqual(saveSettings(blocked(), { examDate: "2027-03-01", dailyGoal: 25 }, "tai-2026"),
    { settings: { examDate: "2027-03-01", dailyGoal: 25 }, persisted: false });
  assert.equal(saveSettings(null, { examDate: "", dailyGoal: 10 }).persisted, false);
  // Sin argumento se usa globalThis.localStorage: aquí no existe o lanza.
  const before = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
  try {
    Object.defineProperty(globalThis, "localStorage", { configurable: true, get() { throw new Error("SecurityError"); } });
    assert.equal(loadSettings(undefined, "tai-2026").available, false);
    assert.equal(saveSettings(undefined, { examDate: "", dailyGoal: 15 }).persisted, false);
  } finally {
    if (before) Object.defineProperty(globalThis, "localStorage", before); else delete globalThis.localStorage;
  }
  // Se puede leer pero no escribir (cuota o modo privado).
  const readOnly = { getItem: () => null, setItem() { throw new Error("QuotaExceededError"); } };
  assert.equal(saveSettings(readOnly, { examDate: "", dailyGoal: 15 }).persisted, false);
});

test("almacén resiliente: la sesión conserva lo guardado aunque localStorage falle", () => {
  const memory = resilientStorage(() => blocked());
  assert.equal(memory.getItem(PLAN_KEY), null);
  assert.deepEqual(saveSettings(memory, { examDate: "2027-03-01", dailyGoal: 40 }, "tai-2026").persisted, false);
  assert.deepEqual(loadSettings(memory, "tai-2026"), { examDate: "2027-03-01", dailyGoal: 40, available: true });
  const none = resilientStorage(() => null);
  assert.equal(saveSettings(none, { examDate: "", dailyGoal: 25 }).persisted, false);
  assert.equal(loadSettings(none).dailyGoal, 25);
  const real = fakeStorage();
  const fine = resilientStorage(() => real);
  assert.equal(saveSettings(fine, { examDate: "2027-03-01", dailyGoal: 10 }, "tai-2026").persisted, true);
  assert.ok(real.data.has(PLAN_KEY), "con almacenamiento sano se escribe de verdad");
  // Falla una vez y se recupera: vuelve a mandar el almacenamiento real.
  let failing = true;
  const flaky = { getItem: key => real.getItem(key), setItem(key, value) { if (failing) throw new Error("cuota"); real.setItem(key, value); } };
  const tolerant = resilientStorage(() => flaky);
  assert.equal(saveSettings(tolerant, { examDate: "", dailyGoal: 40 }, "tai-2026").persisted, false);
  assert.equal(loadSettings(tolerant, "tai-2026").dailyGoal, 40);
  failing = false;
  assert.equal(saveSettings(tolerant, { examDate: "", dailyGoal: 25 }, "tai-2026").persisted, true);
  assert.equal(loadSettings(tolerant, "tai-2026").dailyGoal, 25);
});

test("datos corruptos: se reparan sin romper nada", () => {
  const corrupt = [
    "{no es json", "null", "42", "[]", "\"texto\"", "{}", JSON.stringify({ dailyGoal: "mucho", exams: "x" }),
    JSON.stringify({ dailyGoal: 99, exams: { "tai-2026": "2026-02-30", "MAL KEY": "2027-01-01", "cyl": 5, "gsi-2026": "2027-04-04" } }),
    JSON.stringify({ exams: [1, 2], dailyGoal: [25] }), JSON.stringify({ v: 99, extra: { a: 1 } }),
  ];
  for (const raw of corrupt) {
    const store = fakeStorage({ [PLAN_KEY]: raw });
    const loaded = loadSettings(store, "tai-2026");
    assert.ok(DAILY_GOALS.includes(loaded.dailyGoal), raw);
    assert.equal(loaded.examDate, "", raw);
    const plan = resumenPlan({ settings: loaded, today: TODAY, todayCount: 0 });
    assert.ok(plan.items.length >= 1 && plan.items.length <= 3, raw);
    assert.equal(saveSettings(store, { examDate: "2027-03-01", dailyGoal: 10 }, "tai-2026").persisted, true);
    assert.equal(loadSettings(store, "tai-2026").examDate, "2027-03-01", "se puede volver a guardar encima");
  }
  assert.deepEqual(normalizeStored(JSON.stringify({ dailyGoal: 99, exams: { "tai-2026": "2026-02-30", "gsi-2026": "2027-04-04", "MAL KEY": "2027-01-01" } })),
    { dailyGoal: 15, exams: { "gsi-2026": "2027-04-04" } });
  assert.deepEqual(normalizeStored({ examDate: "2027-01-02", dailyGoal: "25" }), { dailyGoal: 25, exams: { "*": "2027-01-02" } }, "forma plana");
  assert.equal(settingsFor(undefined, "tai-2026").dailyGoal, 15);
  assert.deepEqual(normalizeSettings(null), { examDate: "", dailyGoal: 15 });
  assert.deepEqual(normalizeSettings({ examDate: "x", dailyGoal: 7 }), { examDate: "", dailyGoal: 15 });
  assert.deepEqual(normalizeSettings({ examDate: "2027-01-01", dailyGoal: "40" }), { examDate: "2027-01-01", dailyGoal: 40 });
  // Entradas rotas en el plan: nada lanza.
  for (const input of [undefined, null, {}, { stats: "x", activeDays: "x", topic: 3, weak: "x", settings: [] },
    { today: "mal", todayCount: "x", stats: { due: -1, answers: NaN }, activeDays: [1, null, "mal"], weak: [null, 5, {}] }]) {
    const plan = planSemanal(input ?? undefined);
    assert.ok(plan.items.length >= 1 && plan.items.length <= 3);
    assert.equal(typeof plan.explicacion, "string");
  }
});

test("cifras de las fichas: respuestas, repasos, fallos y dudas (con fichas rotas)", () => {
  const cards = [
    { id: "a", attempts: 3, last: false }, { id: "b", attempts: 2, last: true, doubt: true }, { id: "c", attempts: 0, doubt: true },
    { id: "d", attempts: 1, last: false }, null, "x", { id: "e", attempts: "n" },
  ];
  const sum = summarizeCards(cards, { isDue: card => card.id !== "e", needsRetry: card => card.last === false, excluded: new Set(["d"]) });
  assert.deepEqual(sum, { answers: 6, practiced: 3, due: 3, mistakes: 2, doubts: 2 });
  assert.deepEqual(summarizeCards(undefined), { answers: 0, practiced: 0, due: 0, mistakes: 0, doubts: 0 });
  assert.equal(summarizeCards([{ id: "z", attempts: 1 }], { isDue: () => { throw new Error("rota"); } }).answers, 1);
});

test("bloques débiles: solo con respuestas suficientes y peor acierto", () => {
  const rows = (block, attempts, hits) => Array.from({ length: attempts }, (_, i) => ({ block, attempts: 1, hits: i < hits ? 1 : 0 }));
  const cards = [...rows("b1", 10, 4), ...rows("b2", 10, 9), ...rows("b3", 3, 0), ...rows("b4", 8, 5), ...rows("b9", 10, 1), { block: "", attempts: 9, hits: 0 }];
  const names = { b1: "Bloque 1", b2: "Bloque 2", b3: "Bloque 3", b4: "Bloque 4" };
  const weak = weakBlocks(cards, names);
  assert.deepEqual(weak.map(row => row.id), ["b1", "b4"], "b2 acierta, b3 tiene pocas respuestas, b9 no tiene nombre");
  assert.equal(weak[0].accuracy, .4);
  assert.deepEqual(weakBlocks(cards, names, { limit: 1 }).map(row => row.id), ["b1"]);
  assert.deepEqual(weakBlocks(undefined), []);
  assert.deepEqual(weakBlocks([{ block: "b1", attempts: 20, hits: 99 }], names), [], "aciertos imposibles se acotan");
});

const veteran = { answers: 120, due: 6, mistakes: 4, doubts: 2 };
const topic = { id: "t7", title: "Redes", etiqueta: "Continuar lectura", detalle: "Apartado 3 de 8" };
const weak = [{ name: "Seguridad", accuracy: .5, attempts: 20 }];

test("plan semanal sin historial: tres primeros pasos genéricos y sin inventar datos", () => {
  const plan = planSemanal({ settings: { examDate: "", dailyGoal: 25 }, today: TODAY, todayCount: 0 });
  assert.equal(plan.hasHistory, false);
  assert.equal(plan.mode, "none");
  assert.equal(plan.daysLeft, null);
  assert.deepEqual(plan.items.map(item => item.id), ["tema", "test", "fecha"]);
  assert.equal(plan.items[1].title, "Haz tu primer test de 25 preguntas");
  assert.deepEqual(plan.items.map(item => item.action.view), ["guided", "study", "plan-date"]);
  assert.equal(plan.weeklyTarget, 175);
  assert.match(plan.explicacion, /Aún no hay historial/);
  assert.match(plan.explicacion, /25 preguntas al día × 7 días = 175/);
  const text = JSON.stringify(plan);
  assert.doesNotMatch(text, /fallos|dudas|% de acierto/, "sin datos no se citan cifras");
  const dated = planSemanal({ settings: { examDate: "2027-03-01", dailyGoal: 10 }, today: TODAY });
  assert.deepEqual(dated.items.map(item => item.id), ["tema", "test", "simulacro"]);
  assert.equal(dated.daysLeft, 63);
  assert.equal(dated.weeklyTarget, 70);
  for (const item of dated.items) assert.ok(item.title && item.detail && item.why, item.id);
});

test("plan semanal con historial: repaso, refuerzo, tema en curso y objetivo, por prioridad", () => {
  const plan = planSemanal({ settings: { examDate: "2027-06-01", dailyGoal: 25 }, today: TODAY, todayCount: 8,
    stats: veteran, activeDays: ["2026-12-28", "2026-12-27", "2026-12-24", "2026-12-20", "2026-12-21", "2026-12-28", "mal"], topic, weak });
  assert.equal(plan.hasHistory, true);
  assert.equal(plan.activeLast7, 3, "del 22 al 28: sin duplicados ni días anteriores");
  assert.deepEqual(plan.items.map(item => item.id), ["repaso", "refuerzo", "tema"]);
  assert.match(plan.items[0].detail, /4 fallos · 2 dudas · 6 para repasar hoy/);
  assert.equal(plan.items[0].action.view, "review");
  assert.match(plan.items[1].title, /Seguridad/);
  assert.match(plan.items[1].detail, /50 % de acierto en 20 respuestas/);
  assert.deepEqual(plan.items[2].action, { view: "guided", topicId: "t7", label: "Continuar lectura" });
  assert.equal(plan.weeklyTarget, 175);
  assert.match(plan.explicacion, /Hay margen/);
  const sinNada = planSemanal({ settings: { examDate: "", dailyGoal: 15 }, today: TODAY, stats: { answers: 30 }, topic: null, weak: [] });
  assert.deepEqual(sinNada.items.map(item => item.id), ["tema", "objetivo", "fecha"], "sin pendientes ni tema: elegir tema y objetivo");
  assert.equal(sinNada.items[0].title, "Elige un tema nuevo");
  const hecho = planSemanal({ settings: { dailyGoal: 15 }, today: TODAY, todayCount: 15, stats: { answers: 30 }, topic });
  assert.equal(hecho.items.find(item => item.id === "objetivo").title, "Objetivo de hoy cumplido");
});

test("plan semanal cerca del examen: simulacro y repaso por delante de temas nuevos", () => {
  const base = { today: TODAY, todayCount: 3, stats: veteran, activeDays: [TODAY], topic, weak };
  const diez = planSemanal({ ...base, settings: { examDate: "2027-01-07", dailyGoal: 15 } });
  assert.equal(diez.daysLeft, 10);
  assert.deepEqual(diez.items.map(item => item.id), ["repaso", "simulacro", "refuerzo"]);
  assert.match(diez.explicacion, /dos semanas o menos/);
  assert.equal(diez.weeklyTarget, 105);
  const tres = planSemanal({ ...base, settings: { examDate: "2026-12-31", dailyGoal: 15 } });
  assert.equal(tres.plannedDays, 3);
  assert.equal(tres.weeklyTarget, 45, "la meta no pasa de los días que quedan");
  assert.ok(!tres.items.some(item => item.id === "tema"), "última semana: el tema en curso no entra entre las tres primeras");
  assert.match(tres.explicacion, /Última semana/);
  const manana = planSemanal({ ...base, settings: { examDate: "2026-12-29", dailyGoal: 40 } });
  assert.equal(manana.weeklyTarget, 40);
  const mes = planSemanal({ ...base, stats: { answers: 50 }, weak: [], settings: { examDate: "2027-02-11", dailyGoal: 15 } });
  assert.ok(mes.items.some(item => item.id === "simulacro"), "a mes y medio ya se propone un simulacro");
});

test("plan semanal el día del examen y con la fecha pasada", () => {
  const hoy = planSemanal({ settings: { examDate: TODAY, dailyGoal: 25 }, today: TODAY, stats: veteran, topic, weak });
  assert.equal(hoy.mode, "today");
  assert.deepEqual(hoy.items.map(item => item.id), ["examen-hoy", "repaso"]);
  assert.equal(hoy.weeklyTarget, 25);
  assert.match(hoy.items[0].detail, /No abras temas nuevos/);
  const hoySinHistorial = planSemanal({ settings: { examDate: TODAY, dailyGoal: 25 }, today: TODAY });
  assert.deepEqual(hoySinHistorial.items.map(item => item.id), ["examen-hoy"]);
  const pasado = planSemanal({ settings: { examDate: "2026-12-10", dailyGoal: 15 }, today: TODAY, stats: veteran, topic });
  assert.equal(pasado.mode, "past");
  assert.equal(pasado.items[0].id, "fecha-pasada");
  assert.equal(pasado.items[0].action.view, "plan-date");
  assert.equal(pasado.items.length, 3);
  assert.equal(pasado.weeklyTarget, 105, "con la fecha pasada el plan vuelve a ser semanal normal");
  const pasadoNuevo = planSemanal({ settings: { examDate: "2026-12-10", dailyGoal: 15 }, today: TODAY });
  assert.equal(pasadoNuevo.items[0].id, "fecha-pasada");
  assert.ok(pasadoNuevo.items.length <= 3);
});

test("resumen del plan: textos de examen, hoy y semana", () => {
  const res = resumenPlan({ settings: { examDate: "2027-02-11", dailyGoal: 25 }, today: TODAY, todayCount: 10, stats: veteran,
    activeDays: ["2026-12-28", "2026-12-26"], topic });
  assert.deepEqual(res.examen, { kind: "future", days: 45, texto: "Faltan 45 días para el examen", fecha: "2027-02-11" });
  assert.equal(res.hoy.texto, "10 de 25 preguntas hoy");
  assert.equal(res.hoy.percent, 40);
  assert.equal(res.semana.texto, "2 de los últimos 7 días con estudio · meta semanal: 175 preguntas");
  assert.ok(res.items.length > 0 && res.explicacion);
  const hecho = resumenPlan({ settings: { dailyGoal: 10 }, today: TODAY, todayCount: 12 });
  assert.equal(hecho.hoy.texto, "12 de 10 preguntas hoy · objetivo cumplido");
  assert.equal(hecho.examen.kind, "none");
  assert.equal(resumenPlan().hoy.goal, 15);
  for (const goal of DAILY_GOALS) assert.equal(resumenPlan({ settings: { dailyGoal: goal }, today: TODAY }).weeklyTarget, goal * 7);
});

/* ---------- Integración con la página (bloques reales de estudio.mjs, sin navegador) ---------- */

const read = async path => (await readFile(new URL(`../${path}`, import.meta.url), "utf8")).replaceAll("\r\n", "\n");
const slice = (source, from, to) => {
  const start = source.indexOf(from), end = source.indexOf(to, start);
  assert.ok(start >= 0 && end > start, from);
  return source.slice(start, end);
};
const run = (block, scope, tail) => new Function(...Object.keys(scope), `${block}\n${tail}`)(...Object.values(scope));

test("Mi progreso: el objetivo diario guardado sustituye al 15 fijo", async () => {
  const source = await read("app/estudio.mjs");
  assert.doesNotMatch(source, /de 15 preguntas hoy/);
  const block = slice(source, "function weekPanel", "function packPractices");
  const todayStr = "2026-12-28";
  const day = Date.parse(`${todayStr}T10:00:00Z`);
  const cards = new Map([["a", { updated: day }], ["b", { updated: day }]]);
  const make = planParaSemana => run(block, { progress: { studyDay: ms => new Date(ms).toISOString().slice(0, 10) }, cards,
    studyStreak: () => 0, madridDay: { format: () => todayStr }, excludedReviews: new Set(), planParaSemana }, "return weekPanel;");
  const plan = make(() => ({ goal: 25, html: '<p id="plan-week">Plan: Faltan 45 días</p>' }));
  const html = plan([]);
  assert.match(html, /2 de 25 preguntas hoy/);
  assert.match(html, /<progress[^>]*value="2" max="25"/);
  assert.match(html, /id="plan-week"/);
  assert.match(make(() => ({ goal: 10, html: "" }))([]), /2 de 10 preguntas hoy/);
  assert.match(make(() => { throw new Error("plan roto"); })([]), /2 de 15 preguntas hoy/, "si el plan falla, la vista sigue");
  assert.match(make(undefined)([]), /2 de 15 preguntas hoy/, "sin el módulo, quedan los 15 de siempre");
});

function planScope(overrides = {}) {
  const nodes = new Map();
  const node = id => nodes.get(id) ?? nodes.set(id, { id, value: "", textContent: "", innerHTML: "", open: false, attrs: {},
    classList: { toggle(name, on) { node(id).error = on; } },
    setAttribute(name, value) { this.attrs[name] = value; }, removeAttribute(name) { delete this.attrs[name]; },
    focus() { this.focused = true; } }).get(id);
  const scope = {
    get: id => (nodes.has(id) || id === "plan-form" ? node(id) : null),
    esc: value => String(value ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]),
    madridDay: { format: () => TODAY }, dayLabel: day => `día ${day}`, programShort: id => (id === "tai-2026" ? "TAI" : id),
    getProgram: () => "tai-2026", progress: { studyDay: ms => new Date(ms).toISOString().slice(0, 10), isDue: () => false, needsRetry: card => card.last === false },
    cards: new Map(), excludedReviews: new Set(), blockNames: {}, abrirGuiado: (...args) => { scope.opened.push(args); }, opened: [],
    DAILY_GOALS, answeredToday, loadPlanSettings: loadSettings, resilientStorage, resumenPlan, savePlanSettings: saveSettings,
    summarizeCards, validateSettings, weakBlocks, ...overrides,
  };
  return { scope, nodes, node };
}

test("Inicio: panel «Tu plan de estudio» accesible y editable sin recargar", async () => {
  const source = await read("app/estudio.mjs");
  const block = slice(source, "const planStore", "/* Semana de estudio");
  const store = fakeStorage();
  globalThis.localStorage = store;
  try {
    const { scope, node } = planScope();
    const api = run(block, scope, "return { planInput, planTopic, planPanelHtml, planSummaryHtml, wirePlan, planParaSemana };");
    const input = api.planInput([], null);
    assert.equal(input.today, TODAY);
    assert.equal(input.settings.dailyGoal, 15);
    const res = resumenPlan(input);
    const html = api.planPanelHtml(res, input.settings, "tai-2026", TODAY);
    assert.match(html, /<h2 id="plan-title">Tu plan de estudio<\/h2>/);
    assert.match(html, /<section[^>]*aria-labelledby="plan-title"/);
    assert.match(html, /<label for="plan-date">Fecha de examen \(opcional\)<\/label>\s*<input type="date" id="plan-date"/);
    assert.match(html, /<label for="plan-goal">Objetivo diario<\/label>\s*<select id="plan-goal"/);
    for (const goal of DAILY_GOALS) assert.match(html, new RegExp(`<option value="${goal}"${goal === 15 ? " selected" : ""}>${goal} preguntas al día`));
    assert.match(html, /<p id="plan-status" class="sub" role="status"><\/p>/);
    assert.match(html, /type="submit"[^>]*>Guardar plan/);
    assert.match(html, /<details class="plan-settings" id="plan-settings" open>/, "nuevo usuario: los ajustes se ven abiertos");
    assert.match(html, /Primeros pasos/);
    assert.match(html, /data-go="study"/);
    assert.match(html, /data-plan-date/);
    // Con historial el formulario va plegado y el resumen habla de prioridades.
    const usado = resumenPlan({ ...input, stats: veteran, topic });
    const htmlUsado = api.planPanelHtml(usado, input.settings, "tai-2026", TODAY);
    assert.match(htmlUsado, /<details class="plan-settings" id="plan-settings">/);
    assert.match(htmlUsado, /Tus prioridades de esta semana/);
    assert.match(htmlUsado, /data-plan-topic="t7"/);
    // Se pinta el formulario y se conecta.
    const ctx = { input, program: "tai-2026" };
    const form = node("plan-form"), date = node("plan-date"), goal = node("plan-goal"), status = node("plan-status"), summary = node("plan-summary");
    node("plan-clear"); node("plan-settings");
    api.wirePlan(ctx);
    // Fecha inválida: error, aria-invalid, foco en el campo y nada guardado.
    date.value = "2026-12-01"; goal.value = "25";
    let prevented = 0;
    form.onsubmit({ preventDefault: () => { prevented++; } });
    assert.equal(prevented, 1, "no se envía el formulario: la página no se recarga");
    assert.match(status.textContent, /ya ha pasado/);
    assert.equal(status.error, true);
    assert.equal(date.attrs["aria-invalid"], "true");
    assert.equal(date.focused, true);
    assert.equal(store.data.has(PLAN_KEY), false);
    // Fecha buena: se guarda, se repinta el resumen y se avisa.
    date.value = "2027-02-11"; date.focused = false;
    form.onsubmit({ preventDefault() {} });
    assert.equal(status.textContent, "Plan guardado.");
    assert.equal(status.error, false);
    assert.equal(date.attrs["aria-invalid"], undefined);
    assert.match(summary.innerHTML, /Faltan 45 días para el examen · día 2027-02-11/);
    assert.match(summary.innerHTML, /0 de 25 preguntas hoy/);
    assert.deepEqual(loadSettings(store, "tai-2026"), { examDate: "2027-02-11", dailyGoal: 25, available: true });
    assert.equal(api.planInput([], null).settings.dailyGoal, 25, "el siguiente cálculo ya usa el nuevo objetivo");
    // Quitar fecha.
    node("plan-clear").onclick();
    assert.equal(date.value, "");
    assert.equal(loadSettings(store, "tai-2026").examDate, "");
    assert.match(summary.innerHTML, /Sin fecha de examen/);
    // Objetivo no permitido (valor manipulado).
    goal.value = "7";
    form.onsubmit({ preventDefault() {} });
    assert.match(status.textContent, /10, 15, 25 o 40/);
    assert.equal(goal.attrs["aria-invalid"], "true");
    assert.equal(loadSettings(store, "tai-2026").dailyGoal, 25, "lo inválido no pisa lo guardado");
    // Botones del resumen: tema y fecha.
    const target = attrs => ({ closest: selector => (Object.keys(attrs).some(key => selector.includes(key)) ? { dataset: attrs } : null) });
    summary.onclick({ target: target({ "data-plan-topic": "", planTopic: "t7" }) });
    assert.deepEqual(scope.opened, [["t7", true]]);
  } finally { delete globalThis.localStorage; }
});

test("Inicio: con el almacenamiento bloqueado el plan funciona y avisa", async () => {
  const source = await read("app/estudio.mjs");
  const block = slice(source, "const planStore", "/* Semana de estudio");
  Object.defineProperty(globalThis, "localStorage", { configurable: true, get() { throw new Error("SecurityError"); } });
  try {
    const { scope, node } = planScope();
    const api = run(block, scope, "return { planInput, wirePlan };");
    const date = node("plan-date"), goal = node("plan-goal"), status = node("plan-status"), summary = node("plan-summary");
    node("plan-clear"); node("plan-settings");
    api.wirePlan({ input: api.planInput([], null), program: "tai-2026" });
    date.value = "2027-02-11"; goal.value = "40";
    node("plan-form").onsubmit({ preventDefault() {} });
    assert.match(status.textContent, /solo en esta sesión/);
    assert.match(summary.innerHTML, /Faltan 45 días/);
    assert.equal(api.planInput([], null).settings.dailyGoal, 40, "la sesión recuerda el objetivo");
    assert.equal(api.planInput([], null).settings.examDate, "2027-02-11");
  } finally { delete globalThis.localStorage; }
});

test("Inicio: el plan no puede romper home() ni Mi progreso", async () => {
  const source = await read("app/estudio.mjs");
  assert.match(source, /import \{[^}]*resumenPlan[^}]*\} from "\.\/estudio-plan\.mjs";/);
  const home = slice(source, "async function home()", "async function continuePractice");
  assert.match(home, /try \{\s*const input = planInput\(await diasPlan, planTopic\(paso, pasoTema\)\);[\s\S]*?\} catch \{ \/\* El plan es un extra/);
  assert.match(home, /try \{ if \(planCtx\) wirePlan\(planCtx\); \} catch/);
  assert.match(home, /\$\{planHtml\}/);
  assert.match(home, /id="home-program"/, "el selector de oposición sigue en Inicio");
  assert.match(source, /const elegido = programaDeBusqueda\(location\.search\);\s*if \(elegido\) setProgram\(elegido\);/, "?programa= se sigue respetando");
  assert.match(source, /data-go="home">Ajustar plan/);
});

test("armazón: el módulo del plan se empaqueta y se precachea, con caché nueva", async () => {
  const [sw, packer, offline] = await Promise.all([read("app/estudio-sw.mjs"), read("herramientas/empaquetar_estudio.py"), read("herramientas/test_estudio_offline.mjs")]);
  assert.match(sw, /"estudio-plan\.mjs"/);
  assert.match(packer, /"estudio-plan\.mjs"/);
  assert.match(sw, /opofuente-estudio-shell-v80/);
  assert.doesNotMatch(offline, /shell-v74/);
  const css = await read("app/estudio-shell.css");
  for (const selector of [".home-plan", ".plan-list", "#plan-form", "#plan-status.is-error"]) assert.ok(css.includes(selector), selector);
  assert.match(css, /prefers-color-scheme: dark[\s\S]*#plan-status\.is-error/);
});
