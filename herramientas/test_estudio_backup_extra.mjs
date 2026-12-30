import assert from "node:assert/strict";
import test from "node:test";
import { claveMicro, guardarMicro, leerMicro, MAX_SESIONES_MICRO, MICRO_KEY } from "../app/estudio-parati.mjs";
import { DIAGNOSTICO_STORAGE_KEY, guardarDiagnostico, leerDiagnostico, normalizarRegistro } from "../app/estudio-diagnostico.mjs";

const tables = new Map();
let writes = 0;
globalThis.IDBKeyRange = { bound: (lo, hi) => ({ includes: key => key >= lo && key <= hi }) };
globalThis.indexedDB = {
  open() {
    const opening = { result: {
      createObjectStore: name => tables.set(name, new Map()),
      transaction(_names, mode) {
        if (mode === "readwrite") writes++;
        const queue = [];
        const tx = {
          objectStore(name) {
            const table = tables.get(name);
            const request = read => {
              const req = {};
              queue.push(() => {
                req.result = structuredClone(read());
                req.onsuccess?.();
              });
              return req;
            };
            const keys = range => [...table.keys()].filter(key => !range || range.includes(key));
            return {
              get: key => request(() => table.get(key)),
              getAll: range => request(() => keys(range).map(key => table.get(key))),
              getAllKeys: range => request(() => keys(range)),
              put: (value, key = value.id) => request(() => { table.set(key, structuredClone(value)); }),
            };
          },
        };
        queueMicrotask(() => {
          while (queue.length) queue.shift()();
          tx.oncomplete();
        });
        return tx;
      },
    } };
    queueMicrotask(() => {
      opening.onupgradeneeded();
      opening.onsuccess();
    });
    return opening;
  },
};

const { exportProgress, importProgress, caseDraft, studyDay } = await import("../app/estudio-progreso.mjs");
const storage = () => {
  const rows = new Map();
  return { rows, getItem: key => rows.get(key) ?? null, setItem: (key, value) => { rows.set(key, value); } };
};
function useStorage(store = storage()) {
  Object.defineProperty(globalThis, "localStorage", { configurable: true, writable: true, value: store });
  return store;
}
const oldBackup = () => ({ format: "opofuente", version: 1, cards: [], exams: [] });
const programa = "tai-2026";
const gsi = "gsi-2026";
const ts = Date.now() - 60_000;
const dia = studyDay(ts);
const clave = claveMicro(programa, dia);
const micro = { programa, dia, duracion: 6, ids: ["q1", "q2"], practicaId: "prueba", estado: "en_curso", ts };
const diagnostico = normalizarRegistro({
  fecha: dia, ts, intento: 1, semilla: "prueba", bloques: [{ bloque: "b1", aciertos: 1, errores: 1, blancos: 0 }],
  fallos: ["q2"], repaso: { n: 1, ok: true },
});
function seed(store = useStorage()) {
  assert.ok(guardarMicro(store, micro));
  assert.ok(guardarDiagnostico(store, programa, diagnostico));
  return store;
}

test("copia v1: exporta y restaura sesiones y diagnósticos por programa", async () => {
  const source = seed();
  assert.ok(guardarDiagnostico(source, gsi, { ...diagnostico, intento: 2 }));
  const copy = JSON.parse(JSON.stringify(await exportProgress()));
  assert.equal(copy.version, 1);
  assert.deepEqual(copy.micro, { v: 1, sesiones: { [clave]: micro } });
  assert.deepEqual(copy.diagnostico.programas[programa], diagnostico);
  const target = useStorage();
  assert.deepEqual(await importProgress(copy), {});
  assert.deepEqual(leerMicro(target, programa, dia), micro);
  assert.deepEqual(leerDiagnostico(target, programa), diagnostico);
  assert.equal(leerDiagnostico(target, gsi).intento, 2);
});

test("copia v1 antigua: conserva los dos datos locales", async () => {
  const target = seed();
  const before = [...target.rows];
  assert.equal(await importProgress(oldBackup()), undefined);
  assert.deepEqual([...target.rows], before);
});

test("copia: fusiona por día y programa y conserva el registro más reciente", async () => {
  seed();
  const copy = await exportProgress();
  const target = useStorage();
  guardarMicro(target, { ...micro, ts: ts + 1, estado: "hecha" });
  guardarMicro(target, { ...micro, programa: gsi });
  guardarDiagnostico(target, programa, { ...diagnostico, ts: ts - 1, intento: 3 });
  guardarDiagnostico(target, gsi, { ...diagnostico, ts: ts + 1, intento: 4 });
  await importProgress(copy);
  assert.equal(leerMicro(target, programa, dia).estado, "hecha");
  assert.equal(leerMicro(target, gsi, dia).estado, "en_curso");
  assert.equal(leerDiagnostico(target, programa).intento, 1);
  assert.equal(leerDiagnostico(target, gsi).intento, 4);
});

test("copia: corrupción o tamaños excesivos se rechazan antes de escribir en cualquier almacén", async () => {
  const target = seed();
  const copy = await exportProgress();
  const before = [...target.rows];
  const beforeWrites = writes;
  const cases = [
    copy => { copy.micro = null; },
    copy => { copy.micro.v = 2; },
    copy => { copy.micro.sesiones.incorrecta = micro; },
    copy => { copy.micro.sesiones[clave].dia = "2024-02-30"; },
    copy => { copy.micro.sesiones[clave].ts = Date.now() + 3 * 86_400_000; },
    copy => { copy.micro.sesiones[clave].duracion = "6"; },
    copy => { copy.micro.sesiones[clave].ids = ["q1", "q1"]; },
    copy => { copy.micro.sesiones[clave].ids = ["q".repeat(201)]; },
    copy => { copy.micro.sesiones[clave].ids = Array.from({ length: 41 }, (_, i) => `q${i}`); },
    copy => {
      for (let i = 0; i < MAX_SESIONES_MICRO; i++) {
        copy.micro.sesiones[claveMicro(`p${i}`, dia)] = { ...micro, programa: `p${i}` };
      }
    },
    copy => { copy.diagnostico.programas = []; },
    copy => { copy.diagnostico.programas[programa].fecha = "2024-02-30"; },
    copy => { copy.diagnostico.programas[programa].prioridades.totalLagunas = 0; },
    copy => { copy.diagnostico.programas[programa].fallos = [1]; },
    copy => { copy.diagnostico.programas[programa].fallos = Array(61).fill("q2"); },
    copy => { copy.diagnostico.programas[programa].bloques[0].total = 3; },
    copy => { copy.diagnostico.programas[programa].repaso.ok = "true"; },
    copy => { copy.diagnostico.programas[programa].enunciado = "No se guarda"; },
    copy => {
      Object.defineProperty(copy.diagnostico.programas, "__proto__", { value: diagnostico, enumerable: true });
    },
    copy => {
      for (let i = 0; i < 32; i++) copy.diagnostico.programas[`p${i}`] = diagnostico;
    },
  ];
  for (const [i, change] of cases.entries()) {
    const bad = structuredClone(copy);
    bad.drafts = { invalida: "No se escribe" };
    change(bad);
    assert.throws(() => importProgress(bad), /bloque de (micro-sesiones|diagnósticos) inválido/, `caso ${i + 1}`);
  }
  assert.equal(writes, beforeWrites);
  assert.deepEqual([...target.rows], before);
});

test("copia: omite datos locales corruptos o enormes y puede restaurar encima", async () => {
  const target = seed();
  const copy = await exportProgress();
  target.setItem(MICRO_KEY, "{");
  target.setItem(DIAGNOSTICO_STORAGE_KEY, " ".repeat(4 * 1024 * 1024 + 1));
  const without = await exportProgress();
  assert.equal(without.micro, undefined);
  assert.equal(without.diagnostico, undefined);
  await importProgress(copy);
  assert.deepEqual(leerMicro(target, programa, dia), micro);
  assert.deepEqual(leerDiagnostico(target, programa), diagnostico);
  const corrupt = structuredClone(copy.diagnostico);
  corrupt.programas[gsi] = { ...diagnostico, prioridades: { bloques: { some: 1 } } };
  target.setItem(DIAGNOSTICO_STORAGE_KEY, JSON.stringify(corrupt));
  assert.deepEqual((await exportProgress()).diagnostico, copy.diagnostico);
});

test("copia: el almacenamiento bloqueado avisa por separado y permite importar el progreso", async () => {
  const target = seed();
  const copy = await exportProgress();
  Object.defineProperty(globalThis, "localStorage", {
    configurable: true, get() { throw Error("SecurityError"); },
  });
  const without = await exportProgress();
  assert.equal(without.micro, undefined);
  assert.equal(without.diagnostico, undefined);
  assert.deepEqual(await importProgress({ ...copy, drafts: { caso: "Restaurado" } }),
    { microFailed: true, diagnosticoFailed: true });
  assert.equal(await caseDraft("caso"), "Restaurado");
  useStorage({
    getItem: target.getItem,
    setItem(key, value) {
      if (key === MICRO_KEY) return false;
      target.setItem(key, value);
    },
  });
  target.rows.clear();
  assert.deepEqual(await importProgress(copy), { microFailed: true });
  assert.deepEqual(leerDiagnostico(target, programa), diagnostico);
});
