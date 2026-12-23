// Copia de seguridad (borradores de supuestos) y enlaces del visor PDF.
import assert from "node:assert/strict";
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
