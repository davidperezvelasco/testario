// Copia de seguridad (borradores de supuestos) y enlaces del visor PDF.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

// IndexedDB simulado: lo justo para estudio-progreso.mjs.
const stores = new Map();
const request = result => ({ result });
globalThis.IDBKeyRange = { bound: (low, high) => ({ includes: key => key >= low && key <= high }) };

function transaction() {
  const queue = [];
  const tx = {
    objectStore(name) {
      const { data, keyPath } = stores.get(name);
      const ask = read => {
        const pending = request();
        queue.push(() => {
          pending.result = structuredClone(read());
          pending.onsuccess?.();
        });
        return pending;
      };
      const keys = range => [...data.keys()].filter(key => !range || range.includes(key)).sort();
      return {
        get: key => ask(() => data.get(key)),
        getAll: range => ask(() => keys(range).map(key => data.get(key))),
        getAllKeys: range => ask(() => keys(range)),
        put: (value, key) => ask(() => { data.set(keyPath ? value[keyPath] : key, structuredClone(value)); }),
        delete: key => ask(() => { data.delete(key); }),
      };
    },
    abort: () => tx.onabort?.(),
  };
  setTimeout(() => {
    while (queue.length) queue.shift()();
    tx.oncomplete?.();
  });
  return tx;
}

globalThis.indexedDB = {
  open() {
    const opening = request({
      createObjectStore: (name, options) => stores.set(name, { data: new Map(), keyPath: options?.keyPath }),
      transaction,
    });
    queueMicrotask(() => {
      opening.onupgradeneeded();
      opening.onsuccess();
    });
    return opening;
  },
};

const progress = await import("../app/estudio-progreso.mjs");
const settings = () => stores.get("settings").data;
const reset = () => stores.forEach(store => store.data.clear());
const backup = drafts => ({ format: "opofuente", version: 1, cards: [], exams: [], drafts });

test("copia: exporta los borradores de supuestos, solo los no vacíos y válidos", async () => {
  await progress.allCards();
  reset();
  await progress.storeCaseDraft("sup4-supuesto-06", "Mi planteamiento");
  await progress.storeCaseDraft("caso.b_2", "x".repeat(12000));
  settings().set("case:largo", "x".repeat(12001));
  settings().set("case:en-blanco", "   ");
  settings().set("case:con espacio", "id inválido");
  settings().set("case:numero", 3);
  settings().set("completedCases", { otro: 1 });
  const data = await progress.exportProgress();
  assert.deepEqual(data.drafts, { "caso.b_2": "x".repeat(12000), "sup4-supuesto-06": "Mi planteamiento" });

  reset();
  await progress.importProgress(JSON.parse(JSON.stringify(data)));
  assert.equal(await progress.caseDraft("sup4-supuesto-06"), "Mi planteamiento");
  assert.equal((await progress.caseDraft("caso.b_2")).length, 12000);
});

test("copia: importar añade los que faltan sin pisar un borrador local distinto", async () => {
  await progress.allCards();
  reset();
  await progress.storeCaseDraft("distinto", "local");
  await progress.storeCaseDraft("igual", "mismo texto");
  await progress.importProgress(backup({ distinto: "de la copia", igual: "mismo texto", nuevo: "añadido", vacio: " " }));
  assert.equal(await progress.caseDraft("distinto"), "local");
  assert.equal(await progress.caseDraft("igual"), "mismo texto");
  assert.equal(await progress.caseDraft("nuevo"), "añadido");
  assert.equal(await progress.caseDraft("vacio"), undefined);
});

test("copia: las antiguas sin borradores siguen valiendo y uno inválido no cambia nada", async () => {
  await progress.allCards();
  reset();
  await progress.storeCaseDraft("local", "se queda");
  const { drafts, ...old } = backup();
  await progress.importProgress({ ...old, cases: { "sup-1": 5 } });
  assert.equal(await progress.caseDraft("local"), "se queda");
  assert.deepEqual(await progress.allCaseCompletions(), { "sup-1": 5 });
  for (const invalid of [{ "id malo": "a" }, { ok: "a".repeat(12001) }, { ok: 7 }, { ok: null }, ["a"], "texto"]) {
    assert.throws(() => progress.importProgress(backup(invalid)), /borrador de supuesto inválido/);
  }
  assert.equal(await progress.caseDraft("ok"), undefined);
});

const miss = { id: "q1", b: "b1", o: ["a", "b"], c: 0 };

test("copia: una sola fecha imposible rechaza todo antes de abrir la transacción", async () => {
  await progress.allCards();
  reset();
  await progress.answer(miss, true);
  await progress.storeCaseDraft("local", "Sin cambios");
  const before = await progress.exportProgress();
  const card = { ...before.cards[0], id: "otra" };
  const extreme = 10 ** 16;
  const attempt = { id: "a", kind: "final", section: null, date: 1,
    items: [{ id: "p", title: "Test", section: null }], answers: [{ choice: 1, correct: true, date: 2 }] };
  const topic = { id: "t", updated: 1, section: null, positions: {}, active: {}, read: [], history: [] };
  const mixed = { ...backup({ nuevo: "Tampoco entra" }), cards: [card], days: ["2024-02-29"] };
  for (const [field, invalid] of [
    ...["updated", "doubtAt", "errataAt"].map(key => [key, { cards: [card, { ...card, id: "mala", [key]: extreme }] }]),
    ...["due", "last_review"].map(key => [key, { cards: [{ ...card, card: { ...card.card, [key]: "2025-02-29T12:00:00Z" } }] }]),
    ["exams.date", { exams: [{ id: "e", date: extreme, title: "Test", correct: 1, wrong: 0, blank: 0, score: 1, denom: 3 }] }],
    ["cases", { cases: { x: -extreme } }],
    ["guided.updated", { guided: [{ ...topic, updated: extreme }] }],
    ["guided.date", { guided: [{ ...topic, active: { final: { ...attempt, date: extreme } } }] }],
    ["answers.date", { guided: [{ ...topic, history: [{ ...attempt, total: 1, correct: 1, groups: [],
      answers: [{ ...attempt.answers[0], date: extreme }] }] }] }],
    ["days", { days: ["2024-02-29", "2026-02-29"] }],
  ]) {
    assert.throws(() => progress.importProgress({ ...mixed, ...invalid }), error => error.message.includes(field), field);
  }
  assert.deepEqual(await progress.exportProgress(), before);
  await progress.importProgress({ ...mixed, cases: { x: -123 } });
  assert.deepEqual(await progress.allCaseCompletions(), { x: -123 });
});

test("Mi progreso: una fecha antigua irrepresentable no rompe el calendario ni impide exportar", async () => {
  await progress.allCards();
  reset();
  await progress.answer(miss, true);
  const cards = stores.get("cards").data;
  cards.set("rota", { ...cards.get(miss.id), id: "rota", updated: 10 ** 16 });
  const source = await readFile(new URL("../app/estudio.mjs", import.meta.url), "utf8");
  const block = source.slice(source.indexOf("function weekPanel"), source.indexOf("function packPractices"));
  const { studyStreak } = await import("../app/estudio-recorrido.mjs");
  const render = new Function("progress", "cards", "studyStreak", "madridDay", "excludedReviews", block + "\nreturn weekPanel;")(
    progress, cards, studyStreak, { format: progress.studyDay }, new Set());
  assert.match(render(await progress.allStudyDays()), /1 de 15 preguntas hoy/);
  assert.equal(JSON.parse(JSON.stringify(await progress.exportProgress())).cards.length, 2);
});

test("racha: cuenta hacia atrás sin límite semanal, con año y cambio de hora", async () => {
  const { studyStreak } = await import("../app/estudio-recorrido.mjs");
  const run = (from, length) => Array.from({ length }, (_, i) =>
    new Date(Date.parse(`${from}T12:00:00Z`) + i * 86_400_000).toISOString().slice(0, 10));
  const days = run("2026-12-07", 14); // termina el domingo 20
  assert.equal(studyStreak(days, "2026-12-20"), 14);
  assert.equal(studyStreak(days, "2026-12-21"), 14, "el lunes sin estudiar aún conserva la racha");
  assert.equal(studyStreak([...days, "2026-12-21"], "2026-12-21"), 15);
  assert.equal(studyStreak(days, "2026-12-22"), 0, "un día completo sin estudiar la reinicia");
  assert.equal(studyStreak(run("2026-12-30", 4), "2027-01-02"), 4);
  assert.equal(studyStreak(run("2026-03-27", 4), "2026-03-30"), 4);
  assert.equal(studyStreak(run("2026-10-23", 4), "2026-10-26"), 4);
  assert.equal(progress.studyDay(Date.parse("2026-12-24T22:59:00Z")), "2026-12-24");
  assert.equal(progress.studyDay(Date.parse("2026-12-24T23:00:00Z")), "2026-12-25", "medianoche en Madrid");
});

test("días: responder la misma pregunta dos días seguidos conserva ambos", async context => {
  await progress.allCards();
  reset();
  context.mock.timers.enable({ apis: ["Date"], now: Date.parse("2026-12-23T10:00:00Z") });
  await progress.answer(miss, false);
  context.mock.timers.setTime(Date.parse("2026-12-24T10:00:00Z"));
  await progress.answer(miss, true);
  await progress.flag(miss, "doubt");
  assert.deepEqual(await progress.allStudyDays(), ["2026-12-23", "2026-12-24"]);
  context.mock.timers.setTime(Date.parse("2026-12-25T10:00:00Z"));
  await progress.flag(miss, "doubt");
  await progress.storeGuidedPosition("b1-t01", "s1", 0);
  assert.equal((await progress.allStudyDays()).at(-1), "2026-12-25", "leer también cuenta");
});

test("días: en un simulacro cuenta responder, no navegar ni pausar", async context => {
  await progress.allCards();
  reset();
  context.mock.timers.enable({ apis: ["Date"], now: Date.parse("2026-12-23T10:00:00Z") });
  let exam = await progress.storeExam({ id: "e", answers: {} }, true);
  exam = await progress.storeExam({ ...exam, index: 1 });
  assert.deepEqual(await progress.allStudyDays(), []);
  await progress.storeExam({ ...exam, answers: { 1: 0 } });
  assert.deepEqual(await progress.allStudyDays(), ["2026-12-23"]);
});

test("días: se inician una vez con las fechas existentes y viajan en la copia", async () => {
  await progress.allCards();
  reset();
  const at = day => Date.parse(`${day}T10:00:00Z`);
  stores.get("cards").data.set("q1", { id: "q1", block: "b1", updated: at("2026-12-20"), attempts: 1, hits: 1, last: true, doubt: false, errata: false });
  stores.get("cards").data.set("q0", { id: "q0", updated: 0 });
  stores.get("exams").data.set("e", { id: "e", date: at("2026-12-19") });
  await progress.seedStudyDays();
  assert.deepEqual(await progress.allStudyDays(), ["2026-12-19", "2026-12-20"]);
  stores.get("exams").data.set("f", { id: "f", date: at("2026-12-01") });
  await progress.seedStudyDays();
  assert.equal((await progress.allStudyDays()).length, 2, "la siembra no se repite");

  stores.get("exams").data.clear();
  const data = JSON.parse(JSON.stringify(await progress.exportProgress()));
  assert.deepEqual(data.days, ["2026-12-19", "2026-12-20"]);
  await progress.importProgress({ ...backup(), days: ["2026-12-18", "2026-12-20"] });
  assert.deepEqual(await progress.allStudyDays(), ["2026-12-18", "2026-12-19", "2026-12-20"]);
  // Copia antigua, sin el campo: los días salen de sus fechas.
  await progress.importProgress({ ...backup(), cards: [{ ...data.cards.find(card => card.id === "q1"), updated: at("2026-12-10") }] });
  assert.equal((await progress.allStudyDays())[0], "2026-12-10");
  for (const days of ["2026-12-18", [1], ["ayer"]]) {
    assert.throws(() => progress.importProgress({ ...backup(), days }), /día de estudio inválido/);
  }
});

test("visor PDF: solo enlaza web y correo; el enlace interno se nombra con su texto", async () => {
  let Viewer;
  globalThis.HTMLElement = class {};
  globalThis.customElements = { define: (_, element) => { Viewer = element; } };
  const element = tag => ({ tag, style: {}, attributes: {}, children: [],
    setAttribute(name, value) { this.attributes[name] = value; },
    append(node) { this.children.push(node); } });
  globalThis.document = { createElement: element };
  await import("../app/estudio-pdf.mjs");
  const link = extra => ({ subtype: "Link", rect: [0, 0, 50, 10], ...extra });
  const page = { getAnnotations: async () => [
    link({ url: "https://example.test/a" }),
    link({ url: "http://example.test/b" }),
    link({ unsafeUrl: "mailto:alguien@example.test" }),
    link({ unsafeUrl: "javascript:alert(1)" }),
    link({ unsafeUrl: " JavaScript:alert(1)" }),
    link({ unsafeUrl: "data:text/html,x" }),
    link({ unsafeUrl: "file:///C:/x" }),
    link({ unsafeUrl: "otro.pdf" }),
    link({ unsafeUrl: "javascript:alert(2)", dest: "apartado" }),
    link({ dest: "apartado", overlaidText: " 2.1  Objetivos " }),
    link({ dest: "apartado" }),
  ] };
  const holder = element("div");
  await Viewer.prototype.addLinkLayer.call({}, page, { transform: [1, 0, 0, 1, 0, 0], width: 100, height: 100 }, holder, 3);
  const nodes = holder.children[0].children;
  assert.deepEqual(nodes.filter(node => node.tag === "a").map(node => node.href),
    ["https://example.test/a", "http://example.test/b", "mailto:alguien@example.test"]);
  assert.deepEqual(nodes.filter(node => node.tag === "button").map(node => [node.title, node.attributes["aria-label"]]), [
    ["Ir a: 2.1 Objetivos", "Ir a: 2.1 Objetivos (enlace de la página 3)"],
    ["Ir al apartado enlazado en el PDF", "Ir al apartado enlazado de la página 3"],
  ]);
});

test("simulacro entregado: conserva IDs, respuestas y blancos, y viaja igual en la copia", async () => {
  const { examSheet, examRecord } = await import("../app/estudio-recorrido.mjs");
  await progress.allCards();
  reset();
  const questions = [{ id: "p", b: "b1", c: 0, e: "texto" }, { id: "q", b: "b2", c: 1 }, { id: "r", b: "b1", c: 2 }];
  const exam = await progress.storeExam({ id: "s", questions, answers: { 0: 0, 1: 3 } }, true);
  const summary = { id: "s", title: "Simulacro", date: Date.now(), correct: 1, wrong: 1, blank: 1, denom: 3, score: 2 / 3 };
  await progress.finishExam(exam, { ...summary, ...examSheet(exam) });
  const [saved] = await progress.allExams();
  assert.deepEqual(saved, { ...summary, ids: ["p", "q", "r"], answers: { 0: 0, 1: 3 }, blocks: ["b1", "b2"] });
  assert.deepEqual(examRecord(saved, questions), { questions, answers: { 0: 0, 1: 3 }, missing: 0 });

  const data = JSON.parse(JSON.stringify(await progress.exportProgress()));
  reset();
  await progress.importProgress(data);
  assert.deepEqual(await progress.allExams(), [saved]);
  // Las copias antiguas solo traen la nota.
  await progress.importProgress({ ...backup(), exams: [{ ...summary, id: "antiguo" }] });
  assert.equal((await progress.allExams()).length, 2);

  reset();
  const sheet = { ids: ["p", "q"], answers: { 0: 1 }, blocks: ["b1"] };
  for (const broken of [{ answers: { 2: 0 } }, { answers: { x: 0 } }, { answers: { 0: "1" } }, { answers: { 0: -1 } },
    { answers: [1] }, { answers: undefined }, { ids: undefined }, { ids: [] }, { ids: [1, 2] }, { blocks: "b1" }]) {
    assert.throws(() => progress.importProgress({ ...backup(), cards: data.cards,
      exams: [{ ...summary, ...sheet, ...broken }] }), /simulacro inválido/, JSON.stringify(broken));
  }
  assert.deepEqual([await progress.allCards(), await progress.allExams()], [[], []], "nada cambia");
});

test("simulacro vencido: no pisa lo repasado después de su hora límite", async () => {
  await progress.allCards();
  reset();
  const deadline = Date.now() - 3 * 86_400_000;
  const cards = stores.get("cards").data;
  const questions = [{ id: "antes", b: "b1", c: 0 }, { id: "despues", b: "b1", c: 0 }];
  const exam = await progress.storeExam({ id: "v", questions, answers: { 0: 1, 1: 1 }, deadline }, true);
  await progress.answer(questions[1], true);
  const later = structuredClone(cards.get("despues"));
  await progress.finishExam(exam, { id: "v", title: "Simulacro", date: deadline, correct: 0, wrong: 2, blank: 0, denom: 3, score: -2 / 3 });
  assert.equal(cards.get("antes").updated, deadline);
  assert.equal(Number(cards.get("antes").card.last_review), deadline);
  assert.deepEqual(cards.get("despues"), later);
});

test("avisos de tiempo: se guardan sin subir la revisión ni tocar otro simulacro", async () => {
  await progress.allCards();
  reset();
  const exam = await progress.storeExam({ id: "w", questions: [], answers: {} }, true);
  await progress.markExamWarnings("otro", [5]);
  assert.equal((await progress.activeExam()).warned, undefined);
  await progress.markExamWarnings("w", [10]);
  assert.deepEqual(await progress.activeExam(), { ...exam, warned: [10] });
  await progress.storeExam({ ...exam, warned: [10], index: 1 });
  await progress.discardExam(await progress.activeExam());
  await progress.markExamWarnings("w", [5]);
  assert.equal(await progress.activeExam(), undefined, "no resucita un simulacro cerrado");
});

// Importar: historial y marcas se fusionan por separado.
const at = day => Date.parse(`${day}T10:00:00Z`);
const dump = async () => JSON.parse(JSON.stringify(await progress.exportProgress()));
const stored = () => stores.get("cards").data.get("q1");
const facts = () => {
  const card = stored();
  return [card.attempts, card.last, card.missRecovery, Number(card.card?.due ?? 0), card.doubt, card.errata, progress.needsRetry(card)];
};
// Importa `copy` sobre un dispositivo que tiene `local`, dos veces: la segunda no cambia nada.
async function merged(local, copy) {
  reset();
  await progress.importProgress(structuredClone(local));
  await progress.importProgress(structuredClone(copy));
  const once = structuredClone(stored());
  await progress.importProgress(structuredClone(copy));
  assert.deepEqual(stored(), once, "importar de nuevo no cambia nada");
  return facts();
}

test("importar: una duda posterior no borra el historial, en ningún sentido, y se puede retirar", async context => {
  await progress.allCards();
  reset();
  context.mock.timers.enable({ apis: ["Date"], now: at("2026-12-20") });
  for (const correct of [true, true, true, true, true, false]) await progress.answer(miss, correct);
  const phone = await dump();
  reset();
  context.mock.timers.setTime(at("2026-12-22"));
  await progress.flag(miss, "doubt");
  assert.equal(stored().updated, 0, "marcar no es estudiar: no suma en «preguntas hoy»");
  const tablet = await dump();

  const both = await merged(phone, tablet);
  assert.deepEqual(await merged(tablet, phone), both);
  assert.deepEqual([both[0], both[1], both[4], both[6]], [6, false, true, true]);

  // Retirar la duda más tarde también se respeta.
  await merged(phone, tablet);
  context.mock.timers.setTime(at("2026-12-23"));
  await progress.flag(miss, "doubt");
  const cleared = await dump();
  for (const [local, copy] of [[tablet, cleared], [cleared, tablet]]) {
    assert.deepEqual((await merged(local, copy)).filter((_, i) => [0, 4].includes(i)), [6, false]);
  }
});

test("importar: acertar en Repaso retira la duda y cada marca conserva su fecha", async context => {
  await progress.allCards();
  reset();
  context.mock.timers.enable({ apis: ["Date"], now: at("2026-12-20") });
  await progress.flag(miss, "doubt");
  const doubted = await dump();
  context.mock.timers.setTime(at("2026-12-21"));
  await progress.answer(miss, true, progress.Rating.Good, true);
  const solved = await dump();
  reset();
  context.mock.timers.setTime(at("2026-12-22"));
  await progress.flag(miss, "errata");
  const reported = await dump();
  assert.deepEqual((await merged(doubted, solved))[4], false);
  assert.deepEqual((await merged(solved, doubted))[4], false);
  for (const [local, copy] of [[doubted, reported], [reported, doubted]]) {
    assert.deepEqual((await merged(local, copy)).slice(4, 6), [true, true], "la errata no borra la duda");
  }
});

test("importar: copias anteriores sin fechas de marca", async () => {
  await progress.allCards();
  const old = card => ({ ...backup(), cards: [{ id: "q1", block: "b1", attempts: 0, hits: 0, last: null,
    doubt: false, errata: false, ...card }] });
  const fsrsCard = day => ({ due: "2027-01-01T00:00:00Z", last_review: `${day}T10:00:00Z`, stability: 1, difficulty: 1,
    elapsed_days: 0, scheduled_days: 1, reps: 1, lapses: 0, learning_steps: 0, state: 2 });
  const history = old({ updated: at("2026-12-20"), attempts: 6, hits: 5, last: false, missRecovery: 0, card: fsrsCard("2026-12-20") });
  // La versión anterior subía «updated» al marcar.
  const flagged = old({ updated: at("2026-12-22"), doubt: true });
  for (const [local, copy] of [[history, flagged], [flagged, history]]) {
    const result = await merged(local, copy);
    assert.deepEqual([result[0], result[4]], [6, true]);
  }
  // Una respuesta posterior sin marcas no retira una duda antigua.
  const later = old({ updated: at("2026-12-23"), attempts: 1, hits: 1, last: true, card: fsrsCard("2026-12-23") });
  for (const [local, copy] of [[flagged, later], [later, flagged]]) {
    const result = await merged(local, copy);
    assert.deepEqual([result[0], result[1], result[4]], [1, true, true]);
  }
  // Manda la fecha de la respuesta, no la de la ficha marcada después.
  const reflagged = old({ updated: at("2026-12-28"), attempts: 2, hits: 2, last: true, doubt: true, card: fsrsCard("2026-12-10") });
  for (const [local, copy] of [[later, reflagged], [reflagged, later]]) assert.equal((await merged(local, copy))[0], 1);
  assert.throws(() => progress.importProgress(old({ updated: 0, doubtAt: "ayer" })), /registro de progreso inválido/);
});

// Fusión del progreso de un tema al importar.
const tanda = (id, answered, date, extra = {}) => ({ id, kind: "final", section: null, date,
  items: Array.from({ length: 15 }, (_, i) => ({ id: `q${i}`, section: "s1", title: "Apartado" })),
  answers: Array.from({ length: answered }, (_, i) => ({ choice: 0, correct: true, date: date + i + 1 })), ...extra });
const ficha = (updated, extra = {}) => ({ id: "tema", section: "s1", updated, positions: {}, read: [], active: {}, history: [], ...extra });
const finished = run => ({ ...run, total: 15, correct: run.answers.length, groups: [] });
const guidedBackup = row => ({ format: "opofuente", version: 1, cards: [], exams: [], guided: [row] });

// Importa «copy» sobre «local» en los dos sentidos, dos veces, y exige el mismo resultado.
async function bothWays(local, copy) {
  await progress.allCards();
  const results = [];
  for (const [mine, theirs] of [[local, copy], [copy, local]]) {
    reset();
    await progress.importProgress(guidedBackup(structuredClone(mine)));
    await progress.importProgress(guidedBackup(structuredClone(theirs)));
    const once = await progress.guidedStudy("tema");
    await progress.importProgress(guidedBackup(structuredClone(theirs)));
    assert.deepEqual(await progress.guidedStudy("tema"), once, "repetir la importación no cambia nada");
    results.push(once);
  }
  assert.deepEqual(results[0], results[1]);
  return results[0];
}

test("copia: abrir otro apartado después no borra el test final ni su posición", async () => {
  const merged = await bothWays(
    ficha(100, { positions: { s1: 400 }, active: { final: tanda("f1", 10, 50) }, read: ["s1"] }),
    ficha(200, { section: "s2", positions: { s2: 30 } }));
  assert.equal(merged.active.final.answers.length, 10);
  assert.deepEqual(merged.positions, { s1: 400, s2: 30 });
  assert.equal(merged.section, "s2");
  assert.deepEqual(merged.read, ["s1"]);
});

test("copia: de la misma tanda se conserva la que lleva más respuestas", async () => {
  const merged = await bothWays(ficha(100, { active: { final: tanda("f1", 10, 50) } }),
    ficha(200, { active: { final: tanda("f1", 5, 50) } }));
  assert.equal(merged.active.final.answers.length, 10);
});

test("copia: entre tandas distintas, la empezada gana a la intacta y después la más reciente", async () => {
  const untouched = await bothWays(ficha(100, { active: { final: tanda("f1", 10, 50) } }),
    ficha(200, { active: { final: tanda("f2", 0, 150) } }));
  assert.equal(untouched.active.final.id, "f1");
  const later = await bothWays(ficha(100, { active: { final: tanda("f1", 10, 50) } }),
    ficha(200, { active: { final: tanda("f2", 3, 150) } }));
  assert.equal(later.active.final.id, "f2");
});

test("copia: una tanda terminada en un dispositivo no reaparece como pendiente", async () => {
  const merged = await bothWays(ficha(300, { active: { final: tanda("f1", 10, 50) } }),
    ficha(200, { history: [finished(tanda("f1", 15, 50))] }));
  assert.deepEqual(merged.active, {});
  assert.equal(merged.history.length, 1);
});

// Almacenamiento persistente: se pide una vez, tras guardar la primera respuesta.
test("progreso persistente: una petición tras responder, en cualquier modo y sin bloquear", async () => {
  const original = Object.getOwnPropertyDescriptor(globalThis, "navigator");
  const use = storage => Object.defineProperty(globalThis, "navigator", { value: { storage }, configurable: true });
  const settle = () => new Promise(resolve => setTimeout(resolve, 10));
  const q = { id: "q1", b: "b1", c: 0, o: ["a", "b"] };
  let instance = 0;
  // Cada instancia del módulo es una sesión nueva de la app.
  const session = async storage => {
    use(storage);
    const module = await import(`../app/estudio-progreso.mjs?persistente-${++instance}`);
    await module.allCards();
    reset();
    return module;
  };
  const spy = (persisted, persist = async () => true) => {
    const calls = [];
    return { calls, persisted: async () => persisted, persist: () => { calls.push("persist"); return persist(); } };
  };
  const exam = async module => module.storeExam({ id: "s1", answers: {}, questions: [q] }, true);
  const modes = {
    "tests y supuestos": module => module.answer(q, true),
    "repaso": module => module.answer(q, true, module.Rating.Easy, true),
    "simulacro": async module => module.storeExam({ ...await exam(module), answers: { 0: 1 } }),
    "lectura guiada": async module => {
      const attempt = { id: "t1", kind: "final", section: null, date: 1,
        items: [{ id: q.id, section: "s1", title: "Apartado" }], answers: [] };
      await module.startGuidedAttempt("tema", "final", attempt);
      return module.storeGuidedAnswer("tema", "final", attempt, 0, q, 1);
    },
  };
  try {
    for (const [name, respond] of Object.entries(modes)) {
      const storage = spy(false), module = await session(storage);
      await module.allCards();
      await module.flag(q, "doubt");
      await settle();
      assert.equal(storage.calls.length, 0, `${name}: nada al abrir ni al marcar`);
      await respond(module);
      await module.answer(q, false);
      await settle();
      assert.equal(storage.calls.length, 1, name);
    }

    const navigating = spy(false), module = await session(navigating);
    await module.storeExam({ ...await exam(module), index: 0, paused: true });
    await settle();
    assert.equal(navigating.calls.length, 0, "empezar, navegar o pausar un simulacro no es responder");

    for (const [name, storage] of Object.entries({
      concedido: spy(true),
      denegado: spy(false, async () => false),
      "con error": spy(false, async () => { throw Error("no"); }),
      "error síncrono": spy(false, () => { throw Error("no"); }),
      "sin respuesta": spy(false, () => new Promise(() => {})),
      "sin persisted": { persist: async () => true },
      "sin persist": {},
      ausente: undefined,
    })) {
      const current = await session(storage);
      assert.equal((await current.answer(q, true)).hits, 1, name);
      await settle();
      if (name === "concedido") assert.equal(storage.calls.length, 0, "ya era persistente");
    }
  } finally {
    Object.defineProperty(globalThis, "navigator", original);
  }
});

test("copia: el ancla viaja con sus píxeles y no sobrevive a otros", async () => {
  await progress.allCards();
  reset();
  const anchor = { block: 9, fraction: 0.25 };
  const saved = () => progress.guidedStudy("tema").then(row => row.anchors?.s1);
  await progress.storeGuidedPosition("tema", "s1", 400, false, false, anchor);
  await progress.storeGuidedPosition("tema", "s1", 400, true);
  assert.deepEqual(await saved(), anchor, "sin ancla nueva y con los mismos píxeles se conserva");
  const data = JSON.parse(JSON.stringify(await progress.exportProgress()));
  reset();
  await progress.importProgress(data);
  assert.deepEqual(await saved(), anchor);
  // Una copia más reciente sin ancla trae sus píxeles: el ancla local ya no vale.
  await progress.importProgress({ ...backup(), guided: [ficha(Date.now() + 1000, { positions: { s1: 30 } })] });
  assert.equal(await saved(), undefined);
  await progress.storeGuidedPosition("tema", "s1", 400, false, false, anchor);
  await progress.storeGuidedPosition("tema", "s1", 0);
  assert.equal(await saved(), undefined);
});

// Navegador sin navigator.locks, o con uno que se puede «cerrar» por pestaña.
function useGlobal(t, name, value) {
  const previous = Object.getOwnPropertyDescriptor(globalThis, name);
  Object.defineProperty(globalThis, name, { configurable: true, value });
  t.after(() => previous ? Object.defineProperty(globalThis, name, previous) : delete globalThis[name]);
}

test("repaso sin valorar: se aplica una vez, con su fecha, y aguanta datos rotos", async t => {
  const data = new Map();
  const previous = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
  const use = storage => Object.defineProperty(globalThis, "localStorage", { configurable: true, value: storage });
  t.after(() => previous ? Object.defineProperty(globalThis, "localStorage", previous) : delete globalThis.localStorage);
  use({ getItem: key => data.get(key) ?? null, setItem: (key, value) => data.set(key, String(value)),
    removeItem: key => data.delete(key) });
  useGlobal(t, "navigator", {});
  await progress.allCards();
  reset();
  const answered = Date.parse("2026-03-10T10:00:00Z");
  t.mock.timers.enable({ apis: ["Date"], now: answered });
  const hold = (id, correct) => progress.holdReviewAnswer({ id, b: "b1" }, correct);
  hold("acierto", true);
  hold("fallo", false);
  t.mock.timers.reset();
  const card = async id => (await progress.allCards()).find(row => row.id === id);

  await progress.recoverReviewAnswers();
  for (const [id, correct] of [["acierto", true], ["fallo", false]]) {
    const row = await card(id);
    assert.deepEqual([row.attempts, row.hits, row.last, row.updated], [1, Number(correct), correct, answered], id);
    assert.equal(+new Date(row.card.last_review), answered, id);
  }
  assert.ok((await card("acierto")).card.due > (await card("fallo")).card.due, "«Bien» frente a «Repetir»");
  assert.deepEqual(await progress.allStudyDays(), ["2026-03-10"]);
  assert.equal(data.size, 0);

  hold("retirada", true);
  hold("sin-red", false);
  await progress.recoverReviewAnswers(async () => id => id === "retirada" ? false : undefined);
  assert.equal(await card("retirada"), undefined);
  assert.equal(await card("sin-red"), undefined);
  assert.deepEqual(Object.keys(JSON.parse([...data.values()][0])), ["sin-red"]);
  await progress.recoverReviewAnswers(async () => () => true);
  assert.equal((await card("sin-red")).attempts, 1);
  assert.equal(await card("retirada"), undefined);

  // Ya valorada (o estudiada después): el pendiente se descarta.
  hold("valorada", true);
  const held = [...data];
  await progress.answer({ id: "valorada", b: "b1" }, true, progress.Rating.Easy, true);
  const rated = await card("valorada");
  for (const [key, value] of held) data.set(key, value);
  await progress.recoverReviewAnswers();
  assert.deepEqual(await card("valorada"), rated);
  assert.equal(data.size, 0);

  // Valorar borra solo su pendiente.
  hold("una", true);
  hold("otra", true);
  progress.dropReviewAnswer("una");
  assert.deepEqual(Object.keys(JSON.parse([...data.values()][0])), ["otra"]);

  // Una duda marcada después de responder se conserva.
  data.clear();
  t.mock.timers.enable({ apis: ["Date"], now: answered });
  hold("duda", true);
  t.mock.timers.tick(5000);
  await progress.flag({ id: "duda", b: "b1" }, "doubt");
  t.mock.timers.reset();
  await progress.recoverReviewAnswers();
  assert.deepEqual([(await card("duda")).attempts, (await card("duda")).doubt], [1, true]);

  const key = "opofuente-repaso-pendiente-v1", total = (await progress.allCards()).length;
  for (const broken of ["{", "null", "[1]", '"x"', '{"a":null}', '{"a":{"block":"b1","correct":true,"date":1e20}}']) {
    data.set(key, broken);
    await progress.recoverReviewAnswers();
    assert.equal((await progress.allCards()).length, total, broken);
  }
  const blocked = () => { throw Error("bloqueado"); };
  use({ getItem: blocked, setItem: blocked, removeItem: blocked });
  hold("sin-almacen", true);
  progress.dropReviewAnswer("sin-almacen");
  await progress.recoverReviewAnswers();
});

test("repaso en dos pestañas: una respuesta, un intento y la nota de su pestaña", async t => {
  const data = new Map();
  useGlobal(t, "localStorage", { getItem: key => data.get(key) ?? null,
    setItem: (key, value) => data.set(key, String(value)), removeItem: key => data.delete(key) });
  const held = new Set();
  const locks = { async request(name, options, callback) {
    if (typeof options === "function") [callback, options] = [options, {}];
    if (held.has(name)) return callback(null);
    held.add(name);
    try { return await callback({ name }); } finally { held.delete(name); }
  } };
  const day = 86_400_000, start = Date.parse("2026-05-04T10:00:00Z");
  const card = async id => (await progress.allCards()).find(row => row.id === id);
  const state = async id => {
    const row = await card(id);
    return [row.attempts, row.hits, row.card.reps, +row.card.due - start];
  };

  for (const withLocks of [true, false]) {
    useGlobal(t, "navigator", withLocks ? { locks } : {});
    // Cada importación es una pestaña distinta.
    const a = await import(`../app/estudio-progreso.mjs?a=${withLocks}`);
    const b = await import(`../app/estudio-progreso.mjs?b=${withLocks}`);
    await a.allCards();
    await b.allCards();
    await progress.allCards();
    reset();
    data.clear();
    held.clear();
    t.mock.timers.enable({ apis: ["Date"], now: start });
    for (const [id, correct] of [["acierto", true], ["fallo", false], ["cerrada", true]]) {
      a.holdReviewAnswer({ id, b: "b1" }, correct);
    }
    await b.recoverReviewAnswers();
    assert.equal((await progress.allCards()).length, withLocks ? 0 : 3);
    for (const [id, correct, grade] of [["acierto", true, "Easy"], ["fallo", false, "Again"]]) {
      await a.answer({ id, b: "b1" }, correct, a.Rating[grade], true);
      a.dropReviewAnswer(id);
      assert.deepEqual(await state(id), [1, Number(correct), 1, (correct ? 8 : 1) * day], `${withLocks} ${id}`);
      assert.equal((await card(id)).recovered, undefined);
    }
    // A se cierra sin valorar la tercera: cuenta una sola vez al volver.
    held.clear();
    await b.recoverReviewAnswers();
    await b.recoverReviewAnswers();
    assert.deepEqual(await state("cerrada"), [1, 1, 1, 3 * day], String(withLocks));
    assert.equal(data.size, 0);
    // Una respuesta nueva sobre la misma ficha sí cuenta.
    t.mock.timers.tick(1000);
    await a.answer({ id: "cerrada", b: "b1" }, true);
    assert.equal((await card("cerrada")).attempts, 2);
    t.mock.timers.reset();
  }

  // Un pendiente anterior, sin pestaña anotada, se recupera igual.
  useGlobal(t, "navigator", { locks });
  data.set("opofuente-repaso-pendiente-v1", JSON.stringify({ antigua: { block: "b1", correct: true, date: start } }));
  await progress.recoverReviewAnswers();
  assert.equal((await card("antigua")).attempts, 1);
});

test("Repaso: un acierto no vuelve el mismo día; fichas antiguas en aprendizaje, a los 3 días", async t => {
  await progress.allCards();
  reset();
  const start = Date.parse("2026-05-04T10:00:00Z"), day = 86_400_000;
  t.mock.timers.enable({ apis: ["Date"], now: start });
  // Medianoche de Madrid (CEST) del día que cae `days` después del 4 de mayo.
  const dawn = days => Date.parse("2026-05-03T22:00:00Z") + days * day;
  for (const [id, grade, days] of [["repetir", "Again", 1], ["dificil", "Hard", 2], ["bien", "Good", 3], ["facil", "Easy", 8]]) {
    await progress.answer({ id, b: "b1" }, grade !== "Again", progress.Rating[grade]);
    const row = (await progress.allCards()).find(card => card.id === id);
    assert.equal(+new Date(row.card.due) - start, days * day, grade);
    assert.equal(progress.isDue(row, dawn(days) - 1), false, grade);
    assert.equal(progress.isDue(row, dawn(days)), true, grade);
  }

  const legacy = (extra, state = 1) => ({ last: true, doubt: false, updated: start,
    card: { state, due: new Date(start + 600_000), last_review: new Date(start) }, ...extra });
  for (const state of [1, 3]) {
    assert.equal(progress.isDue(legacy({}, state), dawn(3) - 1), false);
    assert.equal(progress.isDue(legacy({}, state), dawn(3)), true);
  }
  assert.equal(progress.isDue(legacy({ last: false }), start + 600_000), true, "un fallo conserva su fecha");
  assert.equal(progress.isDue(legacy({ lastAssisted: true }), start + 600_000), true, "con consulta, la suya");
  assert.equal(progress.isDue(legacy({ doubt: true }), start), true, "una duda, al momento");

  // Una copia anterior se importa sin reescribir sus fechas ni sus recuentos.
  reset();
  const old = { id: "q1", block: "b1", attempts: 2, hits: 1, last: true, doubt: false, errata: false, updated: start,
    card: { state: 1, due: new Date(start + 600_000).toISOString(), last_review: new Date(start).toISOString(),
      stability: 1, difficulty: 1, elapsed_days: 0, scheduled_days: 0, reps: 2, lapses: 0, learning_steps: 1 } };
  await progress.importProgress({ ...backup(), cards: [old] });
  const [row] = await progress.allCards();
  assert.deepEqual([row.attempts, row.hits, +row.card.due], [2, 1, start + 600_000]);
  assert.equal(progress.isDue(row, start + day), false);
});

test("Repaso: vence al empezar su día en Madrid, con cambios de hora y en cualquier huso", t => {
  const zone = process.env.TZ;
  t.after(() => { if (zone === undefined) delete process.env.TZ; else process.env.TZ = zone; });
  const at = text => Date.parse(text);
  const card = (due, reviewed = "2026-01-02T19:00:00Z", extra = {}) => ({ last: true, doubt: false, updated: at(reviewed),
    card: { state: 2, due: new Date(due), last_review: new Date(reviewed) }, ...extra });
  for (const tz of ["UTC", "Pacific/Auckland", "America/Los_Angeles"]) {
    process.env.TZ = tz;
    // [vence, primer instante en que sale]: invierno, verano y los dos cambios.
    for (const [due, dawn] of [["2026-01-08T19:00:00Z", "2026-01-07T23:00:00Z"],
      ["2026-07-09T18:00:00Z", "2026-07-08T22:00:00Z"], ["2026-03-29T18:00:00Z", "2026-03-28T23:00:00Z"],
      ["2026-03-30T18:00:00Z", "2026-03-29T22:00:00Z"], ["2026-10-25T19:00:00Z", "2026-10-24T22:00:00Z"],
      ["2026-10-26T19:00:00Z", "2026-10-25T23:00:00Z"]]) {
      assert.equal(progress.isDue(card(due), at(dawn) - 1), false, `${tz} ${due}`);
      assert.equal(progress.isDue(card(due), at(dawn)), true, `${tz} ${due}`);
    }
  }
  // 24 horas desde las 00:30 del día de 25 horas siguen siendo el mismo día.
  const reviewed = "2026-10-24T22:30:00Z", late = card("2026-10-25T22:30:00Z", reviewed, { last: false });
  assert.equal(progress.isDue(late, at(reviewed) + 60_000), false);
  assert.equal(progress.isDue(late, at("2026-10-25T23:00:00Z")), true);
});

test("repaso con apuntes: un día, consulta anotada, duda intacta y pendientes antiguos válidos", async t => {
  const data = new Map();
  const previous = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
  Object.defineProperty(globalThis, "localStorage", { configurable: true, value: {
    getItem: key => data.get(key) ?? null, setItem: (key, value) => data.set(key, String(value)),
    removeItem: key => data.delete(key) } });
  t.after(() => previous ? Object.defineProperty(globalThis, "localStorage", previous) : delete globalThis.localStorage);
  useGlobal(t, "navigator", {});
  await progress.allCards();
  reset();
  const start = Date.parse("2026-05-04T10:00:00Z"), day = 86_400_000;
  t.mock.timers.enable({ apis: ["Date"], now: start });
  const card = async id => (await progress.allCards()).find(row => row.id === id);
  const due = async id => +new Date((await card(id)).card.due) - start;

  await progress.flag({ id: "valorada", b: "b1" }, "doubt");
  await progress.answer({ id: "valorada", b: "b1" }, true, progress.Rating.Easy, true, true);
  assert.deepEqual([(await card("valorada")).assisted, (await card("valorada")).doubt, await due("valorada")], [1, true, day]);

  progress.holdReviewAnswer({ id: "con", b: "b1" }, true, true);
  progress.holdReviewAnswer({ id: "sin", b: "b1" }, true, false);
  // Formato anterior, sin el campo.
  const key = "opofuente-repaso-pendiente-v1";
  data.set(key, JSON.stringify({ ...JSON.parse(data.get(key)), antigua: { block: "b1", correct: true, date: start } }));
  await progress.recoverReviewAnswers();
  await progress.recoverReviewAnswers();
  assert.deepEqual([(await card("con")).attempts, (await card("con")).assisted, await due("con")], [1, 1, day]);
  for (const id of ["sin", "antigua"]) {
    assert.deepEqual([(await card(id)).attempts, (await card(id)).assisted, await due(id)], [1, undefined, 3 * day], id);
  }
});

test("en blanco a Repaso: marca como duda una sola vez, sin intentos, viaja en la copia y se retira al acertar", async context => {
  await progress.allCards();
  reset();
  context.mock.timers.enable({ apis: ["Date"], now: Date.parse("2026-12-20T10:00:00Z") });
  await progress.flag({ id: "vieja", b: "b1" }, "doubt");
  context.mock.timers.setTime(Date.parse("2026-12-25T10:00:00Z"));
  const rows = [{ id: "vieja", b: "b1" }, { id: "nueva", b: "b2", c: 0 }, { id: "sin", b: "b1", keyState: "sin_verificar" }];
  await progress.markDoubts(rows);
  await progress.markDoubts(rows);
  const cards = new Map((await progress.allCards()).map(card => [card.id, card]));
  assert.deepEqual([...cards.keys()].sort(), ["nueva", "vieja"]);
  assert.equal(cards.get("vieja").doubtAt, Date.parse("2026-12-20T10:00:00Z"));
  const fresh = cards.get("nueva");
  assert.deepEqual([fresh.doubt, fresh.block, fresh.attempts, fresh.last, progress.isDue(fresh), progress.needsRetry(fresh)],
    [true, "b2", 0, null, true, false]);
  assert.deepEqual(await progress.allStudyDays(), [], "marcar no cuenta como estudiar");

  const data = JSON.parse(JSON.stringify(await progress.exportProgress()));
  reset();
  await progress.importProgress(data);
  assert.equal(stores.get("cards").data.get("nueva").doubt, true);
  await progress.answer(rows[1], true, progress.Rating.Good, true);
  assert.equal(stores.get("cards").data.get("nueva").doubt, false);
});

// Almacenamiento del navegador simulado, con la enumeración que usa la copia.
function fakeStorage(context, data = new Map()) {
  const storage = { data, full: false, get length() { return data.size; }, key: i => [...data.keys()][i] ?? null,
    getItem: key => data.get(key) ?? null, removeItem: key => data.delete(key),
    setItem: (key, value) => {
      if (storage.full) throw new DOMException("lleno", "QuotaExceededError");
      data.set(key, String(value));
    } };
  useGlobal(context, "localStorage", storage);
  return storage;
}

const run = (extra = {}) => ({ id: "t1", mode: "study", title: "Tanda", index: 1, answers: { 0: 2 },
  questionIds: ["a", "b", "c"], savedAt: 100, ...extra });
const caseRun = (extra = {}) => run({ id: "s1", mode: "cases", title: "Supuesto", caseId: "sup-1",
  timed: true, remaining: 90_000, caseReturn: "cases", ...extra });
const packRun = (extra = {}) => run({ id: "p1", packId: "tema-x", packFile: "x.json", ...extra });
const keys = { standard: "opofuente-practica-v1", packs: "opofuente-practicas-descargables-v1",
  case: "opofuente-caso-sup-1-v1", rubric: "opofuente-rubrica-escrito-1" };
const read = (storage, key) => JSON.parse(storage.getItem(key));
const seed = (storage, { standard = run(), pack = packRun(), supuesto = caseRun() } = {}) => {
  storage.setItem(keys.standard, JSON.stringify({ state: standard }));
  storage.setItem(keys.packs, JSON.stringify({ "tema-x": pack }));
  storage.setItem(keys.case, JSON.stringify(supuesto));
};

test("copia: tanda, supuesto, descarga y rúbrica a medias viajan sin textos de preguntas", async context => {
  await progress.allCards();
  reset();
  const storage = fakeStorage(context);
  seed(storage, { standard: run({ context: "Enunciado privado", guide: { task: "x" }, prints: { a: ["1", "2"] } }),
    supuesto: caseRun({ context: "Enunciado privado" }) });
  storage.setItem(keys.rubric, "[0,2]");
  storage.setItem("opofuente-caso-roto-v1", "{no es json");
  const data = JSON.parse(JSON.stringify(await progress.exportProgress()));
  assert.doesNotMatch(JSON.stringify(data), /Enunciado privado|"guide":\{"task"/);
  assert.deepEqual(Object.keys(data.practices.cases), ["sup-1"]);

  const other = fakeStorage(context);
  assert.deepEqual(await progress.importProgress(data), {});
  const standard = read(other, keys.standard).state, supuesto = read(other, keys.case);
  assert.deepEqual([standard.index, standard.answers, standard.prints], [1, { 0: 2 }, { a: ["1", "2"] }]);
  assert.deepEqual([supuesto.index, supuesto.answers, supuesto.remaining, supuesto.caseId], [1, { 0: 2 }, 90_000, "sup-1"]);
  assert.equal(read(other, keys.packs)["tema-x"].packFile, "x.json");
  assert.deepEqual(read(other, keys.rubric), [0, 2]);
});

test("copia: el avance local más reciente o empezado no se sustituye", async context => {
  await progress.allCards();
  reset();
  const storage = fakeStorage(context);
  const copy = async states => {
    fakeStorage(context);
    seed(globalThis.localStorage, states);
    return JSON.parse(JSON.stringify(await progress.exportProgress()));
  };
  const older = await copy({});
  const newer = await copy({ standard: run({ index: 2, savedAt: 300 }), pack: packRun({ index: 2, savedAt: 300 }),
    supuesto: caseRun({ index: 2, savedAt: 300 }) });
  const untouched = await copy({ standard: run({ id: "intacta", answers: {}, savedAt: 900 }) });
  const indexes = () => [read(storage, keys.standard).state.index, read(storage, keys.packs)["tema-x"].index,
    read(storage, keys.case).index];
  Object.defineProperty(globalThis, "localStorage", { configurable: true, value: storage });
  await progress.importProgress(newer);
  await progress.importProgress(older);
  assert.deepEqual(indexes(), [2, 2, 2], "lo antiguo no pisa lo reciente");
  await progress.importProgress(untouched);
  assert.equal(read(storage, keys.standard).state.id, "t1", "una tanda sin respuestas no pisa la empezada");
  seed(storage);
  await progress.importProgress(newer);
  assert.deepEqual(indexes(), [2, 2, 2], "lo reciente sí entra");
});

test("copia: un supuesto resuelto después no vuelve a quedar a medias", async context => {
  await progress.allCards();
  reset();
  const storage = fakeStorage(context);
  seed(storage);
  const data = JSON.parse(JSON.stringify(await progress.exportProgress()));
  storage.data.clear();
  await progress.completeCase("sup-1");
  await progress.importProgress(data);
  assert.equal(storage.getItem(keys.case), null);
});

test("copia: una tanda inválida no cambia nada y las copias antiguas siguen valiendo", async context => {
  await progress.allCards();
  reset();
  const storage = fakeStorage(context);
  const bad = [
    { standard: run({ index: 3 }) }, { standard: run({ answers: { 3: 0 } }) }, { standard: run({ answers: { 0: -1 } }) },
    { standard: run({ mode: "cases" }) }, { standard: run({ caseReturn: "otra" }) }, { standard: { ...run(), questionIds: [] } },
    { cases: { "sup-1": run() } }, { cases: { "con espacio": caseRun() } }, { packs: { "tema-y": packRun() } },
    { rubrics: { x: ["0"] } }, "texto", null,
  ];
  for (const practices of bad) {
    assert.throws(() => progress.importProgress({ ...backup({ nuevo: "no entra" }), practices }),
      /tanda a medias inválida/, JSON.stringify(practices));
  }
  assert.equal(storage.data.size, 0);
  assert.equal(await progress.caseDraft("nuevo"), undefined);
  await progress.importProgress(backup({ nuevo: "entra" }));
  assert.equal(await progress.caseDraft("nuevo"), "entra");
  assert.equal("practices" in await progress.exportProgress(), false);
});

test("copia: con el almacenamiento lleno se importa el resto y se avisa", async context => {
  await progress.allCards();
  reset();
  const storage = fakeStorage(context);
  seed(storage);
  const data = JSON.parse(JSON.stringify(await progress.exportProgress()));
  storage.data.clear();
  storage.full = true;
  assert.deepEqual(await progress.importProgress({ ...data, drafts: { nuevo: "sí" } }), { practicesFailed: true });
  assert.equal(await progress.caseDraft("nuevo"), "sí");
  assert.equal(storage.data.size, 0);
});

test("respuestas guardadas: siguen a su texto entre ediciones; si cambia, quedan en blanco", async () => {
  const { answerPrints, reconcileAnswers } = await import("../app/estudio-recorrido.mjs");
  const before = [{ id: "a", e: "Enunciado A", o: ["uno", "dos", "tres"], c: 0 },
    { id: "b", e: "Enunciado B", o: ["sí", "no"], c: 1 }];
  const prints = answerPrints(before, { 0: 1, 1: 0 });
  const resume = (questions, marks = prints) => reconcileAnswers({ questions, answers: { 0: 1, 1: 0 }, prints: marks });
  assert.deepEqual(resume(before), { answers: { 0: 1, 1: 0 }, changed: 0 });
  const rotated = [{ ...before[0], o: ["tres", "uno", "dos"], c: 1 }, before[1]];
  assert.deepEqual(resume(rotated), { answers: { 0: 2, 1: 0 }, changed: 0 });
  assert.deepEqual(resume([{ ...before[0], e: "Otro enunciado" }, before[1]]), { answers: { 1: 0 }, changed: 1 });
  assert.deepEqual(resume([{ ...before[0], o: ["uno", "otro", "tres"] }, before[1]]), { answers: { 1: 0 }, changed: 1 });
  assert.deepEqual(resume([{ ...before[0], c: 2 }, before[1]]), { answers: { 0: 1, 1: 0 }, changed: 0 }, "solo cambia la clave");
  assert.deepEqual(resume(rotated, undefined), { answers: { 0: 2, 1: 0 }, changed: 0 });
  assert.deepEqual(reconcileAnswers({ questions: rotated, answers: { 0: 1 } }), { answers: { 0: 1 }, changed: 0 }, "sin huella");
});

// resumeSaved() y waitingRuns() viven en la página.
const pageSource = await readFile(new URL("../app/estudio.mjs", import.meta.url), "utf8");
const pageBetween = (from, to) => {
  const start = pageSource.indexOf(from), end = pageSource.indexOf(to, start);
  assert.ok(start >= 0 && end > start, from);
  return pageSource.slice(start, end);
};

// Como renderSession(): lee la valoración de la pregunta actual.
async function resumePage(broken = false) {
  const { realign, reconcileAnswers } = await import("../app/estudio-recorrido.mjs");
  const out = { painted: [], notices: [], sesion: [], homes: 0 };
  const deps = { realign, reconcileAnswers, startClock() {}, console: { error() {} },
    setSesion: value => out.sesion.push(value), home: () => { out.homes++; }, notify: message => out.notices.push(message) };
  const api = new Function(...Object.keys(deps), "broken", `let session;
    const renderSession = () => {
      if (broken) throw Error("pintado");
      painted.push({ index: session.index, rated: session.ratings[session.index], answers: session.answers });
    };
    const painted = [];
    ${pageBetween("// Continúa una tanda guardada", "// fin de resumeSaved()")}
    return { resumeSaved, painted, session: () => session };`)(...Object.values(deps), broken);
  return { ...out, ...api, out };
}

test("copia: la tanda de Tests y la de descarga importadas continúan a la primera", async context => {
  await progress.allCards();
  reset();
  seed(fakeStorage(context));
  const data = JSON.parse(JSON.stringify(await progress.exportProgress()));
  const storage = fakeStorage(context);
  await progress.importProgress(data);
  const rows = ["a", "b", "c"].map(id => ({ id, e: id, o: ["x", "y", "z"], c: 0 }));
  for (const saved of [read(storage, keys.standard).state, read(storage, keys.packs)["tema-x"]]) {
    assert.equal("ratings" in saved, false, "la copia no la lleva: se repone al continuar");
    const page = await resumePage();
    page.resumeSaved(saved, rows, 0);
    assert.deepEqual(page.painted, [{ index: 1, rated: undefined, answers: { 0: 2 } }]);
    assert.deepEqual(page.session().ratings, {});
  }
});

test("continuar: si falla el primer pintado no queda sesión y el avance se conserva", async context => {
  const storage = fakeStorage(context);
  seed(storage);
  const before = [...storage.data];
  const page = await resumePage(true);
  page.resumeSaved(run(), [{ id: "a" }, { id: "b" }, { id: "c" }], 0);
  assert.equal(page.session(), null);
  assert.deepEqual([page.out.sesion, page.out.homes], [[null], 1]);
  assert.match(page.out.notices[0], /avance sigue guardado/);
  assert.deepEqual([...storage.data], before);
});

test("copia: plan de estudio viaja ida y vuelta, respeta copias antiguas y fecha vacía", async context => {
  await progress.allCards();
  reset();
  const storage = fakeStorage(context);
  assert.equal("plan" in await progress.exportProgress(), false);

  const plan = { dailyGoal: 25, exams: { aux: "2026-06-15", "*": "2026-09-01" } };
  storage.setItem("opofuente-plan-v1", JSON.stringify(plan));
  const exported = JSON.parse(JSON.stringify(await progress.exportProgress()));
  assert.deepEqual(exported.plan, plan);

  storage.data.clear();
  assert.deepEqual(await progress.importProgress(exported), {});
  assert.deepEqual(read(storage, "opofuente-plan-v1"), plan);

  // Copia antigua sin plan: no borra los ajustes locales.
  await progress.importProgress(backup({ antiguo: "ok" }));
  assert.deepEqual(read(storage, "opofuente-plan-v1"), plan);
  assert.equal(await progress.caseDraft("antiguo"), "ok");

  // Plan con fecha vacía (exams: {}) y objetivo válido.
  const emptyDatePlan = { dailyGoal: 40, exams: {} };
  assert.deepEqual(await progress.importProgress({ ...backup({}), plan: emptyDatePlan }), {});
  assert.deepEqual(read(storage, "opofuente-plan-v1"), emptyDatePlan);
});

test("copia: un plan inválido se rechaza sin pisar progreso y localStorage bloqueado avisa", async context => {
  await progress.allCards();
  reset();
  const storage = fakeStorage(context);
  const localPlan = { dailyGoal: 15, exams: { tai: "2026-10-10" } };
  storage.setItem("opofuente-plan-v1", JSON.stringify(localPlan));

  const badPlans = [
    null,
    "texto",
    [],
    { dailyGoal: 20, exams: {} },
    { dailyGoal: 15, exams: { tai: "2026-02-30" } },
    { dailyGoal: 15, exams: { tai: "no-fecha" } },
    { dailyGoal: 15, exams: { "con espacio": "2026-06-15" } },
    { dailyGoal: 15, exams: "no-objeto" },
    { dailyGoal: 15, exams: {}, extra: true },
    { exams: {} },
  ];
  for (const plan of badPlans) {
    assert.throws(() => progress.importProgress({ ...backup({ nuevo: "no entra" }), plan }),
      /plan de estudio inválido/, JSON.stringify(plan));
  }
  assert.deepEqual(read(storage, "opofuente-plan-v1"), localPlan);
  assert.equal(await progress.caseDraft("nuevo"), undefined);

  // localStorage bloqueado/lleno: importa el resto y devuelve planFailed.
  storage.full = true;
  assert.deepEqual(await progress.importProgress({ ...backup({ entra: "sí" }), plan: { dailyGoal: 10, exams: {} } }),
    { planFailed: true });
  assert.equal(await progress.caseDraft("entra"), "sí");
  assert.deepEqual(read(storage, "opofuente-plan-v1"), localPlan);
});

const many = length => Array.from({ length }, (_, i) => `pregunta-${i}`);

test("copia: el banco entero viaja; por encima del límite se avisa y se rechaza", async context => {
  await progress.allCards();
  reset();
  for (const length of [20_001, 26_540, 50_000]) {
    fakeStorage(context).setItem(keys.standard, JSON.stringify({ state: run({ questionIds: many(length) }) }));
    const omitted = [];
    const data = JSON.parse(JSON.stringify(await progress.exportProgress(omitted)));
    assert.deepEqual(omitted, [], String(length));
    const storage = fakeStorage(context);
    await progress.importProgress(data);
    assert.equal(read(storage, keys.standard).state.questionIds.length, length);
  }
  const storage = fakeStorage(context);
  assert.throws(() => progress.importProgress({ ...backup({ nuevo: "no entra" }),
    practices: { standard: run({ questionIds: many(50_001) }) } }), /tanda a medias inválida/);
  assert.equal(storage.data.size, 0);
  assert.equal(await progress.caseDraft("nuevo"), undefined);
});

test("copia: lo dañado o fuera de límite se nombra al exportar", async context => {
  await progress.allCards();
  reset();
  const storage = fakeStorage(context);
  seed(storage, { standard: run({ title: "Todo", questionIds: many(50_001) }), pack: packRun({ index: 9 }) });
  storage.setItem(keys.case, "{no es json");
  const omitted = [];
  const data = await progress.exportProgress(omitted);
  assert.deepEqual(omitted, ["«Todo»", "«Tanda»", "el supuesto «sup-1»"]);
  assert.equal("practices" in data, false);
  assert.equal("omitted" in data, false, "el aviso no viaja en el archivo");

  storage.setItem(keys.standard, "{no es json");
  storage.setItem(keys.packs, "[1]");
  storage.removeItem(keys.case);
  const broken = [];
  await progress.exportProgress(broken);
  assert.deepEqual(broken, ["la tanda de Tests", "las tandas de las descargas"]);

  const clean = [];
  fakeStorage(context).setItem(keys.packs, "{}");
  await progress.exportProgress(clean);
  assert.deepEqual(clean, []);
});

test("importar: avisa del material sin descargar o retirado y no borra nada", () => {
  const stored = {
    "tema-x": packRun({ title: "Tema X" }),
    "tema-x:15": packRun({ title: "Tema X", packShort: true, index: 2 }),
    "tema-ya": packRun({ packId: "tema-ya" }),
    "tema-ido": packRun({ packId: "tema-ido", title: "Tema ido" }),
    "tema-local": packRun({ packId: "tema-local" }),
  };
  const before = structuredClone(stored);
  const { waitingRuns, waitingText } = new Function("packPractices",
    pageBetween("// Tandas importadas cuyo material", "// fin de waitingText()") + "\nreturn { waitingRuns, waitingText };")(() => stored);
  const copies = { "tema-x": 1, "tema-x:15": 1, "tema-ya": 1, "tema-ido": 1, "tema-sin-guardar": 1 };
  const saved = new Set(["tema-ya"]);
  const waiting = waitingRuns(copies, saved, [{ id: "tema-x", title: "Tema X al día" }, { id: "tema-ya" }]);
  assert.deepEqual(waiting.map(item => [item.id, item.index, item.short, item.retired]),
    [["tema-x", 1, false, false], ["tema-x", 2, true, false], ["tema-ido", 1, false, true]]);
  const text = waitingText(waiting);
  assert.match(text, /^2 tandas a medias necesitan descargar su material para continuar: «Tema X al día»\./);
  assert.match(text, /Ya no está en el catálogo de descargas: «Tema ido»\. El avance se conserva\./);
  assert.ok(waitingRuns(copies, saved, undefined).every(item => !item.retired), "sin catálogo no se da por retirada");
  assert.match(waitingText(waiting.slice(0, 1)), /^1 tanda a medias necesita /);
  assert.deepEqual(stored, before);
});

const finishedKey = "opofuente-tandas-terminadas-v1";

test("copia: una tanda terminada no reaparece al importar una copia anterior", async context => {
  await progress.allCards();
  reset();
  const storage = fakeStorage(context);
  seed(storage);
  const old = JSON.parse(JSON.stringify(await progress.exportProgress()));
  assert.equal("finished" in old.practices, false);
  storage.data.clear();
  storage.setItem(finishedKey, JSON.stringify({ t1: 200, p1: 200 }));
  await progress.importProgress(old);
  assert.equal(storage.getItem(keys.standard), null);
  assert.equal(storage.getItem(keys.packs), null);
  assert.equal(read(storage, keys.case).id, "s1", "la que no se terminó se recupera");

  // La lista viaja: otro dispositivo tampoco la recupera de la copia antigua.
  const data = JSON.parse(JSON.stringify(await progress.exportProgress()));
  assert.deepEqual(data.practices.finished, { t1: 200, p1: 200 });
  const other = fakeStorage(context);
  await progress.importProgress(data);
  await progress.importProgress(old);
  assert.equal(other.getItem(keys.standard), null);
  assert.equal(other.getItem(keys.packs), null);
  assert.deepEqual(read(other, finishedKey), { t1: 200, p1: 200 });

  // Guardada después de terminarse (siguió en otro dispositivo): entra.
  seed(other, { standard: run({ savedAt: 300 }) });
  const later = JSON.parse(JSON.stringify(await progress.exportProgress()));
  other.data.delete(keys.standard);
  await progress.importProgress(later);
  assert.equal(read(other, keys.standard).state.id, "t1");
});

test("copia: la lista de terminadas se limita a 50 y una dañada no cambia nada", async context => {
  await progress.allCards();
  reset();
  const storage = fakeStorage(context);
  storage.setItem(finishedKey, JSON.stringify(Object.fromEntries(many(40).map((id, i) => [id, i]))));
  const finished = Object.fromEntries(many(40).map((_, i) => [`copia-${i}`, 1000 + i]));
  await progress.importProgress({ ...backup({}), practices: { finished } });
  const merged = read(storage, finishedKey);
  assert.equal(Object.keys(merged).length, 50);
  assert.equal(Object.keys(merged).filter(id => id.startsWith("copia-")).length, 40);
  const before = [...storage.data];
  for (const bad of [["t1"], "t1", null, { t1: "ayer" }, { t1: -1 }, { "": 1 }]) {
    assert.throws(() => progress.importProgress({ ...backup({}), practices: { standard: run(), finished: bad } }),
      /tanda a medias inválida/, JSON.stringify(bad));
  }
  assert.deepEqual([...storage.data], before);
});

test("copia: plan de estudio viaja ida y vuelta, respeta copias antiguas y fecha vacía", async context => {
  await progress.allCards();
  reset();
  const storage = fakeStorage(context);
  assert.equal("plan" in await progress.exportProgress(), false);

  const plan = { dailyGoal: 25, exams: { aux: "2026-06-15", "*": "2026-09-01" } };
  storage.setItem("opofuente-plan-v1", JSON.stringify(plan));
  const exported = JSON.parse(JSON.stringify(await progress.exportProgress()));
  assert.deepEqual(exported.plan, plan);

  storage.data.clear();
  assert.deepEqual(await progress.importProgress(exported), {});
  assert.deepEqual(read(storage, "opofuente-plan-v1"), plan);

  // Copia antigua sin plan: no borra los ajustes locales.
  await progress.importProgress(backup({ antiguo: "ok" }));
  assert.deepEqual(read(storage, "opofuente-plan-v1"), plan);
  assert.equal(await progress.caseDraft("antiguo"), "ok");

  // Plan con fecha vacía (exams: {}) y objetivo válido.
  const emptyDatePlan = { dailyGoal: 40, exams: {} };
  assert.deepEqual(await progress.importProgress({ ...backup({}), plan: emptyDatePlan }), {});
  assert.deepEqual(read(storage, "opofuente-plan-v1"), emptyDatePlan);
});

test("copia: un plan inválido se rechaza sin pisar progreso y localStorage bloqueado avisa", async context => {
  await progress.allCards();
  reset();
  const storage = fakeStorage(context);
  const localPlan = { dailyGoal: 15, exams: { tai: "2026-10-10" } };
  storage.setItem("opofuente-plan-v1", JSON.stringify(localPlan));

  const badPlans = [
    null,
    "texto",
    [],
    { dailyGoal: 20, exams: {} },
    { dailyGoal: 15, exams: { tai: "2026-02-30" } },
    { dailyGoal: 15, exams: { tai: "no-fecha" } },
    { dailyGoal: 15, exams: { "con espacio": "2026-06-15" } },
    { dailyGoal: 15, exams: "no-objeto" },
    { dailyGoal: 15, exams: {}, extra: true },
    { exams: {} },
  ];
  for (const plan of badPlans) {
    assert.throws(() => progress.importProgress({ ...backup({ nuevo: "no entra" }), plan }),
      /plan de estudio inválido/, JSON.stringify(plan));
  }
  assert.deepEqual(read(storage, "opofuente-plan-v1"), localPlan);
  assert.equal(await progress.caseDraft("nuevo"), undefined);

  // localStorage bloqueado/lleno: importa el resto y devuelve planFailed.
  storage.full = true;
  assert.deepEqual(await progress.importProgress({ ...backup({ entra: "sí" }), plan: { dailyGoal: 10, exams: {} } }),
    { planFailed: true });
  assert.equal(await progress.caseDraft("entra"), "sí");
  assert.deepEqual(read(storage, "opofuente-plan-v1"), localPlan);
});
