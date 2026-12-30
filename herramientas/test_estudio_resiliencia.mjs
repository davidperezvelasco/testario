import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const question = { id: "vigente", b: "b1", o: ["A", "B"], c: 1 };
const orphan = { ...question, id: "retirada" };
const index = {
  built: "test-resiliencia", blocks: [{ id: "b1", name: "Bloque I" }],
  topics: [], cases: [], openCases: [], studyIndex: [], guidedSummary: [],
};
const backup = { format: "opofuente", version: 1, cards: [], exams: [] };
const notice = /El navegador no permite guardar el historial de estudio.*al cerrar la pesta/;

async function studyAndCase(progress) {
  await progress.migrateLegacy();
  await progress.seedStudyDays();
  await progress.recoverReviewAnswers(() => assert.fail("Debe conservar las respuestas persistentes pendientes"));
  assert.deepEqual(await progress.allCards(), []);
  assert.equal(await progress.activeExam(), undefined);
  const a = await progress.answer(question, false);
  assert.equal(a.attempts, 1);
  assert.equal(progress.needsRetry(a), true);
  await progress.flag(question, "doubt");
  assert.deepEqual(await progress.allStudyDays(), [progress.studyDay()]);
  await progress.storeGuidedPosition("b1-t01", "intro", 20, true);
  assert.deepEqual((await progress.allGuidedStudies())[0].read, ["intro"]);
  await progress.storeCaseDraft("caso", "Mi planteamiento");
  assert.equal(await progress.caseDraft("caso"), "Mi planteamiento");
  await progress.completeCase("caso");
  assert.ok((await progress.allCaseCompletions()).caso > 0);
  await assert.rejects(progress.exportProgress(), { message: progress.temporaryBackupNotice });
  assert.throws(() => progress.importProgress(backup), { message: progress.temporaryBackupNotice });
}

test("sin IndexedDB: la app arranca, avisa y permite estudiar sin mezclar las fichas retiradas", async t => {
  const handlers = new Map(), nodes = new Map();
  const main = {
    html: "", focus() {}, addEventListener() {}, querySelectorAll: () => [], querySelector: () => null,
    set innerHTML(html) { this.html = html; nodes.clear(); },
    get innerHTML() { return this.html; },
  };
  const toast = {};
  const storage = new Map([
    ["opofuente-repaso-apartadas-v1", JSON.stringify({ built: index.built, ids: [orphan.id] })],
    ["opofuente-repaso-pendiente-v1", JSON.stringify({ guardada: { correct: true, block: "b1", date: Date.now() } })],
  ]);
  const globals = {
    navigator: { onLine: false },
    fetch: url => {
      assert.equal(url.pathname.split("/").at(-1), "indice.json");
      return Promise.resolve(Response.json(index));
    },
    location: new URL("https://example.test/estudio.html"),
    window: { addEventListener() {}, scrollTo() {} },
    localStorage: {
      getItem: key => storage.get(key) ?? null,
      setItem: (key, value) => storage.set(key, value),
      removeItem: key => storage.delete(key),
    },
    document: {
      body: { dataset: {} }, documentElement: { toggleAttribute() {} },
      querySelector: selector => selector === "main" ? main : selector === "#notification" ? toast : null,
      querySelectorAll: () => [],
      addEventListener: (type, fn) => { if (!handlers.has(type)) handlers.set(type, fn); },
      getElementById: id => {
        if (!main.innerHTML.includes(`id="${id}"`)) return null;
        if (!nodes.has(id)) nodes.set(id, { click: assert.fail, addEventListener() {} });
        return nodes.get(id);
      },
    },
  };
  for (const [key, value] of Object.entries(globals)) {
    const previous = Object.getOwnPropertyDescriptor(globalThis, key);
    Object.defineProperty(globalThis, key, { configurable: true, value });
    t.after(() => {
      if (previous) Object.defineProperty(globalThis, key, previous);
      else delete globalThis[key];
    });
  }
  const progress = await import("../app/estudio-progreso.mjs");
  await studyAndCase(progress);
  await progress.answer(orphan, false);
  await progress.flag(orphan, "doubt");
  const held = storage.get("opofuente-repaso-pendiente-v1");
  progress.dropReviewAnswer("guardada");
  assert.equal(storage.get("opofuente-repaso-pendiente-v1"), held);

  const waitFor = async pattern => {
    for (let i = 0; i < 20 && !pattern.test(main.innerHTML); i++) {
      await new Promise(resolve => setImmediate(resolve));
    }
    assert.match(main.innerHTML, pattern);
  };
  const go = view => handlers.get("click")({
    target: { closest: () => ({ dataset: { view } }) },
    preventDefault() {},
  });

  await import("../app/estudio.mjs");
  await waitFor(/Tu estudio de hoy|El estudio no se ha podido cargar/);
  assert.match(main.innerHTML, notice);
  assert.match(main.innerHTML, /Repasar pendientes \(1\)/);

  go("review");
  await waitFor(/Repetir falladas \(1\)/);
  assert.match(main.innerHTML, /Repasar pendientes \(1\)/);

  go("progress");
  await waitFor(/Copia de seguridad/);
  assert.match(main.innerHTML, notice);
  assert.match(main.innerHTML, /<dt>Respuestas registradas<\/dt><dd>1<\/dd>/);
  assert.match(main.innerHTML, /1 de 15 preguntas hoy/);
  await nodes.get("export").onclick();
  assert.equal(toast.textContent, progress.temporaryBackupNotice);
  nodes.get("import").onclick();
  assert.equal(toast.textContent, progress.temporaryBackupNotice);
});

for (const name of ["SecurityError", "InvalidStateError", "blocked", "request error"]) {
  test(`IndexedDB: ${name} deja un almacén temporal utilizable`, async t => {
    let closed = false;
    const previous = Object.getOwnPropertyDescriptor(globalThis, "indexedDB");
    Object.defineProperty(globalThis, "indexedDB", { configurable: true, value: {
      open() {
        if (name.endsWith("Error")) throw new DOMException("Bloqueado", name);
        const request = { error: new DOMException("Bloqueado", "InvalidStateError") };
        queueMicrotask(() => {
          if (name === "blocked") {
            request.onblocked();
            request.result = { close() { closed = true; } };
            request.onsuccess();
          } else request.onerror();
        });
        return request;
      },
    } });
    t.after(() => {
      if (previous) Object.defineProperty(globalThis, "indexedDB", previous);
      else delete globalThis.indexedDB;
    });
    const progress = await import(`../app/estudio-progreso.mjs?${encodeURIComponent(name)}`);
    await studyAndCase(progress);
    assert.equal(progress.temporary, true);
    assert.match(progress.temporaryNotice, notice);
    if (name === "blocked") assert.equal(closed, true);
  });
}

test("los títulos repetidos distinguen supuestos y modelos sin cambiar el valor", async () => {
  const source = await readFile(new URL("../app/estudio.mjs", import.meta.url), "utf8");
  const start = source.indexOf("function examOptionTitles(");
  const end = source.indexOf("// `ajustes`", start);
  const titles = new Function(source.slice(start, end) + "\nreturn examOptionTitles;")();
  const result = titles([
    { id: "tai-2024-p2-s2", title: "TAI 2024" },
    { id: "tai-2024-p2-s1", title: "TAI 2024" },
    { id: "gsi-b", title: "GSI" },
    { id: "gsi-a", title: "GSI" },
    { id: "cyl", title: "Soporte CyL" },
  ]);
  assert.deepEqual(Object.fromEntries(result), {
    "tai-2024-p2-s1": "TAI 2024 · supuesto 1",
    "tai-2024-p2-s2": "TAI 2024 · supuesto 2",
    "gsi-a": "GSI · modelo 1",
    "gsi-b": "GSI · modelo 2",
    cyl: "Soporte CyL",
  });
  assert.match(source, /option\(e\.id, \x60[$]\{titles\.get\(e\.id\)\}/);
});
