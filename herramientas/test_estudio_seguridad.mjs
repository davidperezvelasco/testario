// Regresión de seguridad (informe S2/S3): atributos HTML del catálogo/PDF y
// endurecimiento de la importación de copias. Todo con datos sintéticos.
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
const reset = () => stores.forEach(store => store.data.clear());
const snapshot = async () => JSON.stringify([await progress.allCards(), await progress.allExams(),
  await progress.allGuidedStudies(), await progress.allCaseCompletions(), await progress.allStudyDays()]);
const backup = extra => ({ format: "opofuente", version: 1, cards: [], exams: [], ...extra });
const DAY = 86_400_000;

function useGlobal(t, name, value) {
  const previous = Object.getOwnPropertyDescriptor(globalThis, name);
  Object.defineProperty(globalThis, name, { configurable: true, value });
  t.after(() => previous ? Object.defineProperty(globalThis, name, previous) : delete globalThis[name]);
}

const fsrs = (extra = {}) => ({ due: new Date(Date.now() + DAY).toISOString(), stability: 2, difficulty: 5,
  elapsed_days: 0, scheduled_days: 1, reps: 1, lapses: 0, learning_steps: 0, state: 2,
  last_review: new Date(Date.now() - DAY).toISOString(), ...extra });
const card = (extra = {}) => ({ id: "q1", block: "b1", updated: Date.now() - DAY, attempts: 1, hits: 1, last: true,
  doubt: false, errata: false, card: fsrs(), ...extra });
const exam = (extra = {}) => ({ id: "e1", title: "Simulacro", date: Date.now() - DAY, correct: 1, wrong: 0, blank: 0,
  denom: 3, score: 1, ...extra });
const attempt = (extra = {}) => ({ id: "a1", kind: "final", section: null, date: Date.now() - DAY,
  items: [{ id: "p", title: "Test", section: null }], answers: [{ choice: 1, correct: true, date: Date.now() - DAY }], ...extra });
const topic = (extra = {}) => ({ id: "t", updated: Date.now() - DAY, section: null, positions: {}, active: {}, read: [],
  history: [], ...extra });

async function rejected(data, pattern, label) {
  await progress.allCards();
  const before = await snapshot();
  assert.throws(() => progress.importProgress(data), pattern, label);
  assert.equal(await snapshot(), before, `${label}: no cambia nada`);
}

// --- S3 · importación de copias -------------------------------------------

test("S3: el tamaño se rechaza antes de leer, con un mensaje claro", () => {
  assert.equal(progress.MAX_IMPORT_BYTES, 20 * 1024 * 1024);
  progress.checkImportSize(progress.MAX_IMPORT_BYTES);
  progress.checkImportSize(0);
  progress.checkImportSize(undefined);
  assert.throws(() => progress.checkImportSize(progress.MAX_IMPORT_BYTES + 1), /20 MB.*No se ha cambiado nada/);
  assert.throws(() => progress.checkImportSize(5 * 1024 ** 3), /5120\.0 MB/);
});

test("S3: el selector comprueba el tamaño antes de file.text() y no escribe nada", async () => {
  const source = (await readFile(new URL("../app/estudio.mjs", import.meta.url), "utf8")).replaceAll("\r\n", "\n");
  const handler = source.slice(source.indexOf("get(\"import-file\").onchange"));
  const size = handler.indexOf("progress.checkImportSize(file.size)");
  assert.ok(size > 0 && size < handler.indexOf("file.text()"), "se comprueba antes de leer");
  assert.ok(handler.indexOf("file.text()") < handler.indexOf("progress.importProgress(data)"));
});

test("S3: las colecciones desmedidas se rechazan antes de validar o escribir", async () => {
  const many = n => new Array(n).fill(null);
  await rejected(backup({ cards: many(100_001) }), /demasiados registros de preguntas/, "cards");
  await rejected(backup({ exams: many(10_001) }), /demasiados simulacros/, "exams");
  await rejected(backup({ guided: many(5_001) }), /progreso de tema no válido/, "guided");
  await rejected(backup({ cases: Object.fromEntries(many(10_001).map((_, i) => [`s${i}`, 1])) }), /demasiados supuestos/, "cases");
  await rejected(backup({ drafts: Object.fromEntries(many(5_001).map((_, i) => [`s${i}`, "x"])) }), /borrador de supuesto inválido/, "drafts");
  await rejected(backup({ days: many(40_001).map((_, i) => new Date(Date.UTC(2020, 0, 1) + i * DAY).toISOString().slice(0, 10)) }),
    /día de estudio inválido/, "days");
  await rejected(backup({ practices: { finished: Object.fromEntries(many(10_001).map((_, i) => [`t${i}`, 1])) } }),
    /tandas o supuestos a medias/, "finished");
});

test("S3: campos de texto fuera de longitud se rechazan", async () => {
  const long = "x".repeat(501);
  await rejected(backup({ cards: [card({ id: long })] }), /registro de progreso inválido/, "card.id");
  await rejected(backup({ cards: [card({ block: long })] }), /registro de progreso inválido/, "card.block");
  await rejected(backup({ exams: [exam({ title: long })] }), /simulacro inválido/, "exam.title");
  await rejected(backup({ exams: [exam({ id: long })] }), /simulacro inválido/, "exam.id");
  await rejected(backup({ exams: [exam({ ids: ["a", long], answers: {} })] }), /simulacro inválido/, "exam.ids");
  await rejected(backup({ guided: [topic({ id: "x".repeat(201) })] }), /progreso de tema no válido/, "guided.id");
  await rejected(backup({ guided: [topic({ history: [{ ...attempt(), total: 1, correct: 1,
    groups: [{ section: null, title: "x".repeat(2001), total: 1, correct: 1 }] }] })] }), /progreso de tema no válido/, "group.title");
  await rejected(backup({ cases: { ["x".repeat(201)]: 1 } }), /supuesto inválido/, "cases id");
  await rejected(backup({ drafts: { ["x".repeat(201)]: "a" } }), /borrador de supuesto inválido/, "drafts id");
});

test("S3: fechas del futuro lejano se rechazan; la tolerancia de reloj y los vencimientos legítimos no", async () => {
  const far = Date.now() + 30 * DAY;
  await rejected(backup({ cards: [card({ updated: far })] }), /cards\.updated/, "updated");
  await rejected(backup({ cards: [card({ doubt: true, doubtAt: far })] }), /cards\.doubtAt/, "doubtAt");
  await rejected(backup({ cards: [card({ card: fsrs({ last_review: new Date(far).toISOString() }) })] }), /last_review/, "last_review");
  await rejected(backup({ cards: [card({ card: fsrs({ due: new Date(Date.now() + 1000 * 365 * DAY).toISOString() }) })] }), /cards\.card\.due/, "due");
  await rejected(backup({ exams: [exam({ date: far })] }), /exams\.date/, "exam.date");
  await rejected(backup({ cases: { x: far } }), /cases/, "cases");
  await rejected(backup({ cases: { x: -far } }), /cases/, "cases negativo");
  await rejected(backup({ guided: [topic({ updated: far })] }), /guided\.updated/, "guided");
  await rejected(backup({ guided: [topic({ active: { final: attempt({ date: far }) } })] }), /guided\.date/, "guided.date");
  await rejected(backup({ days: ["2099-01-01"] }), /día de estudio inválido/, "days");
  await rejected(backup({ practices: { standard: { id: "t1", mode: "study", title: "T", index: 0, answers: {},
    questionIds: ["a"], savedAt: far } } }), /tanda a medias inválida/, "savedAt");
  await rejected(backup({ practices: { finished: { t1: far } } }), /tanda a medias inválida/, "finished");

  reset();
  // Un reloj adelantado unas horas, un vencimiento a años vista y un día en curso valen.
  const skew = Date.now() + 3_600_000;
  const lastDay = new Date(Date.now()).toISOString().slice(0, 10);
  await progress.importProgress(backup({
    cards: [card({ updated: skew, card: fsrs({ due: new Date(Date.now() + 36_500 * DAY).toISOString() }) })],
    exams: [exam({ date: skew })], cases: { x: skew }, days: [lastDay] }));
  assert.equal((await progress.allCards()).length, 1);
  assert.equal((await progress.allExams()).length, 1);
});

test("S3: solo se guardan los campos permitidos de fichas, simulacros y temas", async () => {
  await progress.allCards();
  reset();
  const dirty = JSON.parse(JSON.stringify(backup({
    cards: [card({ evil: "x", recovered: { date: 1, card: {} }, lastAssisted: "sí", assisted: 1, attempts: 2,
      card: fsrs({ extra: { big: "y" }, __proto__x: 1 }) }), card({ id: "q2", lastAssisted: true, attempts: 2, hits: 1 })],
    exams: [exam({ ids: ["p", "q"], answers: { 0: 1 }, blocks: ["b1"], privado: "z", html: "<img src=x>" })],
    guided: [topic({ extra: 1, anchors: { a: { block: 1, fraction: .5, extra: 1 } }, positions: { a: 4 }, read: ["a"],
      active: { final: { ...attempt(), junk: 1, items: [{ id: "p", title: "T", section: null, junk: 1 }],
        answers: [{ choice: 1, correct: true, date: 1, junk: 1 }] } },
      history: [{ ...attempt({ id: "h" }), total: 1, correct: 1, junk: 1, groups: [{ section: null, title: "g", total: 1, correct: 1, junk: 1 }] }] })],
  })));
  await progress.importProgress(dirty);
  const [q1, q2] = (await progress.allCards()).sort((a, b) => a.id.localeCompare(b.id));
  assert.deepEqual(Object.keys(q1).sort(),
    ["assisted", "attempts", "block", "card", "doubt", "errata", "hits", "id", "last", "updated"]);
  assert.deepEqual(Object.keys(q1.card).sort(), ["difficulty", "due", "elapsed_days", "lapses", "last_review",
    "learning_steps", "reps", "scheduled_days", "stability", "state"]);
  assert.equal(q2.lastAssisted, true);
  const [saved] = await progress.allExams();
  assert.deepEqual(Object.keys(saved).sort(), ["answers", "blank", "blocks", "correct", "date", "denom", "id", "ids", "score", "title", "wrong"]);
  const row = await progress.guidedStudy("t");
  assert.deepEqual(Object.keys(row).sort(), ["active", "anchors", "history", "id", "positions", "read", "section", "updated"]);
  assert.deepEqual(row.anchors, { a: { block: 1, fraction: .5 } });
  assert.deepEqual(Object.keys(row.active.final).sort(), ["answers", "date", "id", "items", "kind", "section"]);
  assert.deepEqual(Object.keys(row.active.final.items[0]).sort(), ["id", "section", "title"]);
  assert.deepEqual(Object.keys(row.active.final.answers[0]).sort(), ["choice", "correct", "date"]);
  assert.deepEqual(Object.keys(row.history[0]).sort(), ["answers", "correct", "date", "groups", "id", "items", "kind", "section", "total"]);
  assert.deepEqual(Object.keys(row.history[0].groups[0]).sort(), ["correct", "section", "title", "total"]);
});

test("S3: una copia legítima sale y vuelve idéntica tras la validación", async () => {
  await progress.allCards();
  reset();
  await progress.importProgress(backup({ cards: [card(), card({ id: "q2", doubt: true, doubtAt: Date.now() - DAY, assisted: 1,
    lastAssisted: true, attempts: 2 })], exams: [exam({ ids: ["p"], answers: { 0: 2 }, blocks: ["b1"] }), exam({ id: "viejo" })],
  guided: [topic({ positions: { a: 10 }, anchors: { a: { block: 0, fraction: .25 } }, read: ["a"], active: { final: attempt() },
    history: [{ ...attempt({ id: "h" }), total: 1, correct: 1, groups: [{ section: null, title: "g", total: 1, correct: 1 }] }] })],
  cases: { "sup-1": Date.now() - DAY, "sup-2": -(Date.now() - DAY) }, drafts: { "sup-1": "Mi texto" } }));
  const first = JSON.parse(JSON.stringify(await progress.exportProgress()));
  reset();
  await progress.importProgress(first);
  assert.deepEqual(JSON.parse(JSON.stringify(await progress.exportProgress())), first);
});

test("S3: los nombres reservados no valen como identificador ni como clave", async t => {
  await progress.allCards();
  reset();
  const polluted = () => ({}).polluted ?? Object.prototype.polluted;
  const json = text => JSON.parse(text);
  for (const name of ["__proto__", "constructor", "prototype", "toString"]) {
    await rejected(json(`{"format":"opofuente","version":1,"cards":[],"exams":[],"cases":{"${name}":1}}`), /supuesto inválido/, `cases.${name}`);
    await rejected(json(`{"format":"opofuente","version":1,"cards":[],"exams":[],"drafts":{"${name}":"texto"}}`), /borrador de supuesto inválido/, `drafts.${name}`);
    await rejected(backup({ guided: [topic({ id: name })] }), /progreso de tema no válido/, `guided.id ${name}`);
    for (const field of ["positions", "active"]) {
      const body = field === "positions" ? "1" : JSON.stringify(attempt());
      const row = json(`{"id":"t","updated":${Date.now() - DAY},"section":null,"positions":{},"active":{},"read":[],"history":[]}`);
      row[field] = json(`{"${name}":${body}}`);
      await rejected(backup({ guided: [row] }), /progreso de tema no válido/, `guided.${field}.${name}`);
    }
    await rejected(backup({ guided: [topic({ read: [name] })] }), /progreso de tema no válido/, `guided.read ${name}`);
    await rejected(backup({ guided: [topic({ section: name })] }), /progreso de tema no válido/, `guided.section ${name}`);
    const run = { id: "t1", mode: "study", title: "T", index: 0, answers: {}, questionIds: ["a"], savedAt: 1 };
    await rejected(json(`{"format":"opofuente","version":1,"cards":[],"exams":[],"practices":{"packs":{"${name}":${
      JSON.stringify({ ...run, packId: name, packFile: "f" })}}}}`), /tanda a medias inválida/, `packs.${name}`);
    await rejected(json(`{"format":"opofuente","version":1,"cards":[],"exams":[],"practices":{"cases":{"${name}":${
      JSON.stringify({ ...run, mode: "cases", caseId: name })}}}}`), /tanda a medias inválida/, `practice.cases.${name}`);
    await rejected(json(`{"format":"opofuente","version":1,"cards":[],"exams":[],"practices":{"rubrics":{"${name}":[1]}}}`),
      /tanda a medias inválida/, `rubrics.${name}`);
    await rejected(json(`{"format":"opofuente","version":1,"cards":[],"exams":[],"practices":{"finished":{"${name}":1}}}`),
      /tanda a medias inválida/, `finished.${name}`);
  }
  assert.equal(polluted(), undefined, "sin contaminación global");
  assert.equal(Object.hasOwn(Object.prototype, "active"), false);
});

test("S3: fusionar tandas de un tema usa claves propias aunque el mapa traiga nombres con prototipo", async () => {
  await progress.allCards();
  reset();
  const run = (id, key, answered) => attempt({ id, answers: Array.from({ length: answered }, (_, i) =>
    ({ choice: 0, correct: true, date: Date.now() - DAY + i })) });
  await progress.importProgress(backup({ guided: [topic({ updated: Date.now() - 2 * DAY, active: { final: run("a", "final", 0), c1: run("b", "c1", 0) } })] }));
  await progress.importProgress(backup({ guided: [topic({ active: { final: run("c", "final", 1) } })] }));
  const saved = await progress.guidedStudy("t");
  assert.deepEqual(Object.keys(saved.active).sort(), ["c1", "final"]);
  assert.equal(saved.active.final.id, "c", "gana la empezada");
  assert.equal(Object.getPrototypeOf(saved.active), Object.prototype);
});

test("S3: con el almacenamiento local, las claves heredadas de un mapa no cuentan como tandas guardadas", async t => {
  await progress.allCards();
  reset();
  const data = new Map();
  useGlobal(t, "localStorage", { data, get length() { return data.size; }, key: i => [...data.keys()][i] ?? null,
    getItem: key => data.get(key) ?? null, removeItem: key => data.delete(key), setItem: (key, value) => data.set(key, String(value)) });
  // Una tanda de descarga guardada con la clave de una propiedad heredada no puede ser leída como local.
  data.set("opofuente-practicas-descargables-v1", JSON.stringify({ "tema-x": { savedAt: 1 } }));
  const run = { id: "t1", mode: "study", title: "T", index: 0, answers: {}, questionIds: ["a"], savedAt: 5, packId: "tema-x", packFile: "f" };
  await progress.importProgress(backup({ practices: { packs: { "tema-x": run } } }));
  assert.equal(JSON.parse(data.get("opofuente-practicas-descargables-v1"))["tema-x"].packFile, "f");
  assert.equal(Object.prototype.packFile, undefined);
});

// --- S2 · atributos HTML del catálogo y del PDF ----------------------------

const appSource = async () => (await readFile(new URL("../app/estudio.mjs", import.meta.url), "utf8")).replaceAll("\r\n", "\n");
async function pageBlock(from, to) {
  const source = await appSource();
  const start = source.indexOf(from), end = source.indexOf(to, start);
  assert.ok(start >= 0 && end > start, from);
  return source.slice(start, end);
}
const run = (block, scope, tail = "") => new Function(...Object.keys(scope), `${block}\n${tail}`)(...Object.values(scope));

async function collectionApi(directory) {
  const code = await pageBlock("const esc =", "const letter =") + await pageBlock("const get = id", "let pdfViewerPromise") +
    await pageBlock("const external =", "function agenda()") + await pageBlock("function collectionPdf", "// resume: apertura");
  return run(code, { directory, document: {} }, "return { collectionQuestionLinks, attrNumber, pdfPageNumber, secureUrl };");
}

// «DOM» mínimo: lista los atributos de cada etiqueta del HTML generado.
function tags(html) {
  return [...html.matchAll(/<(\w[\w-]*)((?:\s+[\w-]+(?:="[^"]*")?)*)\s*>/g)].map(([, name, rest]) =>
    ({ name, attributes: Object.fromEntries([...rest.matchAll(/([\w-]+)(?:="([^"]*)")?/g)].map(([, key, value]) => [key, value ?? ""])) }));
}

const collection = { author: "Autor <b>", license: "CC", licenseUrl: "https://example.org/licencia",
  documents: { examen: { pages: 40, title: "Examen" } } };

test("S2: la ficha de una pregunta del fondo con páginas hostiles no inyecta atributos ni etiquetas", async () => {
  const { collectionQuestionLinks } = await collectionApi({ pdfBase: "./", pdfCollection: collection });
  const hostile = ['1" onclick="alert(1)', '7"><img src=x onerror=alert(1)>', "<script>", "-1", "0", "1.5", "", " ",
    Infinity, NaN, -4, 0, 1.5, 1e9, null, undefined, {}, [], [3], true];
  for (const page of hostile) {
    const html = collectionQuestionLinks({ e: 'T" x="', collectionRef: { kind: "examen", page, key: page } });
    assert.doesNotMatch(html, /onclick|onerror|<img|<script/i, String(page));
    assert.doesNotMatch(html, /collection-page="[^"]*[^\d"][^"]*"/, String(page));
    assert.equal(tags(html).filter(tag => tag.name === "button").length, 0, String(page));
  }
  // Datos válidos: números o cadenas numéricas, normalizados.
  const html = collectionQuestionLinks({ e: 'Título "con" <comillas>', collectionRef: { kind: "examen", page: 12, key: "34" } });
  const buttons = tags(html).filter(tag => tag.name === "button");
  assert.deepEqual(buttons.map(tag => tag.attributes["data-collection-page"]), ["12", "34"]);
  assert.deepEqual(buttons.map(tag => tag.attributes["data-collection-title"]), Array(2).fill("Título &quot;con&quot; &lt;comillas&gt;"));
  assert.match(html, /Original · p\. 12/);
  assert.match(html, /Solucionario · p\. 34/);
  // Una sola página válida muestra un solo botón; ninguna, nada de nada.
  const one = collectionQuestionLinks({ collectionRef: { kind: "examen", page: 5, key: "x" } });
  assert.equal(tags(one).filter(tag => tag.name === "button").length, 1);
  assert.equal(collectionQuestionLinks({ collectionRef: { kind: "examen", page: "x", key: null } }), "");
});

test("S2: el tipo de documento solo cuenta si es una clave propia del catálogo", async () => {
  const { collectionQuestionLinks } = await collectionApi({ pdfBase: "./", pdfCollection: collection });
  for (const kind of ["__proto__", "constructor", "toString", "hasOwnProperty", 7, null, {}, ['examen']]) {
    assert.equal(collectionQuestionLinks({ collectionRef: { kind, page: 1, key: 2 } }), "", String(kind));
  }
  assert.notEqual(collectionQuestionLinks({ collectionRef: { kind: "examen", page: 1, key: 2 } }), "");
  assert.equal(collectionQuestionLinks({ collectionRef: { kind: "examen", page: 1, key: 2 }, e: "" }).includes("example.org"), true);
  const unsafe = { ...collection, licenseUrl: 'javascript:alert(1)" onclick="x' };
  const { collectionQuestionLinks: unsafeLinks } = await collectionApi({ pdfBase: "./", pdfCollection: unsafe });
  assert.doesNotMatch(unsafeLinks({ collectionRef: { kind: "examen", page: 1, key: 2 } }), /javascript|onclick|<a /i);
});

test("S2: attrNumber, pdfPageNumber y secureUrl solo dejan pasar lo esperado", async () => {
  const { attrNumber, pdfPageNumber, secureUrl } = await collectionApi({ pdfBase: "./", pdfCollection: collection });
  for (const value of ['1" autofocus onfocus="x', "abc", NaN, Infinity, -Infinity, -1, null, undefined, {}, [], "", " ", true, 1e12]) {
    assert.equal(attrNumber(value, { min: 0, max: 1e9, fallback: 7 }), 7, String(value));
  }
  assert.equal(attrNumber("12.5"), 12.5);
  assert.equal(attrNumber(3, { min: 1, max: 5, integer: true }), 3);
  assert.equal(attrNumber(3.5, { integer: true, fallback: 1 }), 1);
  assert.equal(pdfPageNumber("8"), 8);
  assert.equal(pdfPageNumber(0), 0);
  assert.equal(pdfPageNumber(100_001), 0);
  assert.equal(secureUrl("https://boe.es/x"), "https://boe.es/x");
  for (const url of ["javascript:alert(1)", "http://boe.es", "data:text/html,x", "//boe.es", "", null, undefined, 4, {}]) {
    assert.equal(secureUrl(url), "", String(url));
  }
});

test("S2: el visor PDF solo recibe posiciones numéricas y los enlaces externos del catálogo solo https", async () => {
  const source = await appSource();
  // Ningún atributo data-start/offset/zoom del visor lleva un valor del catálogo sin normalizar.
  const viewers = source.match(/<study-pdf [^`]*`/g) ?? [];
  assert.equal(viewers.length, 2);
  assert.match(source, /const start = attrNumber\(place\?\.page \?\? page,/);
  assert.match(source, /const from = attrNumber\(place\?\.offset \?\? offset,/);
  for (const template of viewers) {
    for (const name of ["start", "offset"]) {
      assert.match(template, new RegExp(`data-${name}="\\$\\{(attrNumber\\(|start\\}|from\\})`), `${name}: ${template}`);
    }
    if (template.includes("data-zoom")) assert.match(template, /data-zoom="\$\{attrNumber\(/);
  }
  // Cada href dinámico de un catálogo pasa por un control de protocolo.
  for (const field of ["item.url", "program.url"]) {
    for (const [, before] of source.matchAll(new RegExp(`(.{0,80})href="\\$\\{esc\\(${field.replace(".", "\\.")}\\)\\}"`, "g"))) {
      assert.match(before, /secureUrl\(/, `${field}: ${before}`);
    }
  }
  assert.doesNotMatch(source, /data-collection-page="\$\{page\}"/);
});

test("S2: los títulos y textos del catálogo se escapan en atributos y contenido", async () => {
  const { collectionQuestionLinks } = await collectionApi({ pdfBase: "./", pdfCollection: { ...collection, author: "<img src=x onerror=alert(1)>" } });
  const html = collectionQuestionLinks({ e: "\"><script>alert(1)</script>", collectionRef: { kind: "examen", page: 2, key: 3 } });
  assert.doesNotMatch(html, /<script|<img/i);
  assert.ok(tags(html).every(tag => ["div", "button", "p", "a"].includes(tag.name)), JSON.stringify(tags(html).map(tag => tag.name)));
});
