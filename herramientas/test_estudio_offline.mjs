// Transiciones sin conexión: actualizar una descarga, publicar y falta del lector.
// En navegador real: probar_descargas_tablet.py, failed_update().
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const BASE = "https://example.test/app/";
const INDEX = BASE + "estudio-datos/indice.json";
const keyOf = request => typeof request === "string" ? request : request.url ?? request.href;
const A = "a".repeat(16), B = "b".repeat(16);
const dataUrl = name => `${BASE}estudio-datos/${name}`;
const chunkUrl = hash => dataUrl(`descarga-x-${hash}.json`);
const pdfUrl = version => `${BASE}pdf/lecturas/x.pdf?v=${version}`;
const readerUrls = ["pdf.min.mjs", "pdf.worker.min.mjs"].map(name => `${BASE}vendor/pdfjs/${name}`);

const edition = (hash, version) => ({ id: "tema-x", file: `descarga-x-${hash}.json`, title: "Tema X",
  kind: "tema", count: 1, group: "", block: "b1",
  files: { [`estudio-datos/descarga-x-${hash}.json`]: 3 },
  pdfs: [{ path: "pdf/lecturas/x.pdf", version, bytes: 3 }] });

// Service worker con cachés y red simuladas. `net.down` decide qué falla.
let instance = 0;
async function worker() {
  const handlers = {}, stores = new Map(), writes = [];
  const store = name => {
    if (!stores.has(name)) {
      const data = new Map();
      stores.set(name, { data,
        match: async request => data.get(keyOf(request))?.clone(),
        put: async (request, response) => { writes.push(keyOf(request)); data.set(keyOf(request), response); },
        keys: async () => [...data.keys()].map(url => ({ url })),
        delete: async request => data.delete(keyOf(request)),
      });
    }
    return stores.get(name);
  };
  const net = { down: () => false, offline: false, calls: [],
    manifest: { downloads: [edition(A, "aaa")], blocks: [], pdfBase: "./" } };
  globalThis.self = {
    registration: { scope: BASE }, location: { origin: "https://example.test" },
    addEventListener: (type, fn) => { handlers[type] = fn; },
    skipWaiting: async () => {}, clients: { claim: async () => {} },
  };
  globalThis.caches = { open: async name => store(name), keys: async () => [...stores.keys()] };
  globalThis.fetch = async request => {
    const url = keyOf(request);
    if (net.offline) throw TypeError("sin red");
    net.calls.push(url);
    if (net.down(url)) return new Response("", { status: 503 });
    return url === INDEX ? new Response(JSON.stringify(net.manifest)) : new Response("abc");
  };
  await import(`../app/estudio-sw.mjs?offline-${++instance}`);

  const send = async (type, fields = {}) => {
    const messages = [];
    let done;
    handlers.message({ data: { type, ...fields }, ports: [{ postMessage: m => messages.push(m) }],
      waitUntil: promise => { done = promise; } });
    await done;
    return messages.at(-1);
  };
  const request = async (url, cache = "default") => {
    let response, background;
    handlers.fetch({ request: { method: "GET", cache, url },
      respondWith: promise => { response = promise; }, waitUntil: promise => { background = promise; } });
    const result = await response;
    await background;
    return result;
  };
  const index = store("opofuente-descargas-indice-v1");
  const recordKey = dataUrl(".descarga-tema-x");
  return { net, writes, store, send, request,
    save: (withPdfs = true) => send("packs-save", { id: "tema-x", withPdfs }),
    list: async () => (await send("packs-list")).packs,
    content: () => [...store("opofuente-descargas-v1").data.keys()].sort(),
    record: async () => (await index.match(recordKey))?.json(),
    setRecord: record => index.put(recordKey, new Response(JSON.stringify(record))),
    expire: async function () { await this.setRecord({ ...await this.record(), updatedAt: 0 }); },
  };
}

test("actualización fallida: la edición anterior se conserva hasta completar la nueva", async () => {
  const sw = await worker();
  assert.equal((await sw.save()).ok, true);
  const v1 = [chunkUrl(A), pdfUrl("aaa")];
  sw.net.manifest.downloads = [edition(B, "bbb")];
  sw.net.down = url => url === pdfUrl("bbb");
  for (let attempt = 0; attempt < 3; attempt++) {
    assert.equal((await sw.save()).ok, false);
    const [pack, ...rest] = await sw.list();
    assert.equal(rest.length, 0);
    assert.equal(pack.file, `descarga-x-${A}.json`);
    assert.equal(pack.partial, false);
    assert.equal(pack.previous, undefined);
  }
  assert.ok(v1.every(url => sw.content().includes(url)));
  sw.net.offline = true;
  assert.equal(await (await sw.request(pdfUrl("aaa"))).text(), "abc");
  sw.net.offline = false;
  sw.net.down = () => false;
  const done = await sw.save();
  assert.equal(done.ok, true, JSON.stringify(done));
  assert.deepEqual(done.packs.map(pack => pack.file), [`descarga-x-${B}.json`]);
  assert.deepEqual(sw.content(), [chunkUrl(B), pdfUrl("bbb")].sort());
  assert.equal((await sw.record()).previous, undefined);
  assert.equal(sw.net.calls.filter(url => url === chunkUrl(B)).length, 1, "lo ya guardado no se repite");
});

test("actualización a medias: a las 24 h se restaura la anterior; borrar elimina ambas", async () => {
  const sw = await worker();
  await sw.save();
  sw.net.manifest.downloads = [edition(B, "bbb")];
  sw.net.down = url => url === pdfUrl("bbb");
  await sw.save();
  await sw.expire();
  assert.deepEqual((await sw.list()).map(pack => pack.file), [`descarga-x-${A}.json`]);
  const restored = await sw.record();
  assert.equal(restored.file, `descarga-x-${A}.json`);
  assert.equal(restored.partial, false);
  assert.equal(restored.previous, undefined);
  assert.deepEqual(sw.content(), [chunkUrl(A), pdfUrl("aaa")].sort());
  await sw.save();
  assert.deepEqual((await sw.send("packs-delete", { id: "tema-x" })).packs, []);
  assert.deepEqual(sw.content(), []);
});

test("primera descarga interrumpida: no se lista y a las 24 h se limpia", async () => {
  const sw = await worker();
  sw.net.down = url => url === pdfUrl("aaa");
  assert.equal((await sw.save()).ok, false);
  assert.deepEqual(await sw.list(), []);
  assert.ok(await sw.record(), "se conserva para reanudar");
  await sw.expire();
  assert.deepEqual(await sw.list(), []);
  assert.equal(await sw.record(), undefined);
  assert.deepEqual(sw.content(), []);
});

test("sin lector no hay «listo»: no se borra el material y reanudar solo pide lo que falta", async () => {
  const sw = await worker();
  sw.net.down = url => url === readerUrls[1];
  assert.equal((await sw.save()).ok, false);
  const incomplete = async () => {
    const [pack] = await sw.list();
    assert.equal(pack.partial, true);
    assert.equal(pack.missingReader, true);
  };
  await incomplete();
  await sw.expire();
  await incomplete();
  assert.equal(sw.content().length, 2);
  sw.net.down = () => false;
  sw.net.calls.length = 0;
  const done = await sw.save();
  assert.equal(done.packs[0].partial, false);
  assert.equal(done.packs[0].missingReader, undefined);
  assert.deepEqual(sw.net.calls.filter(url => url !== INDEX), [readerUrls[1]]);
});

test("lector: un pack sin PDF no lo necesita y una descarga antigua sin él no pierde nada", async () => {
  const sw = await worker();
  sw.net.down = url => url.includes("/vendor/pdfjs/");
  const done = await sw.save(false);
  assert.equal(done.ok, true, JSON.stringify(done));
  assert.equal(done.packs[0].partial, false);
  await sw.setRecord({ ...await sw.record(), withPdfs: true });
  const [old] = await sw.list();
  assert.equal(old.partial, true);
  assert.equal(old.missingReader, true);
  assert.deepEqual(sw.content(), [chunkUrl(A)]);
  // Una actualización fallida tampoco se lleva por delante esa edición.
  sw.net.manifest.downloads = [edition(B, "bbb")];
  sw.net.down = url => url === pdfUrl("bbb") || url.includes("/vendor/pdfjs/");
  await sw.save();
  assert.deepEqual((await sw.list()).map(pack => pack.file), [`descarga-x-${A}.json`]);
  assert.ok(sw.content().includes(chunkUrl(A)));
});

test("índice publicado: solo sustituye al guardado cuando sus ficheros perezosos están", async () => {
  const sw = await worker();
  const shell = sw.store("opofuente-estudio-shell-v35");
  const lazy = { pdfTopicsFile: `pdf-catalogo-${B}.json`, glossaryFile: `glosario-${B}.json`,
    downloadsFile: `descargas-${B}.json`, examsFile: `examenes-${B}.json` };
  await shell.put(INDEX, new Response(JSON.stringify({ edition: "old" })));
  sw.net.manifest = { edition: "new", ...lazy };
  sw.net.down = url => url === dataUrl(lazy.examsFile);
  const stored = async () => (await (await shell.match(INDEX)).json()).edition;
  // Revalidación en segundo plano y recarga explícita, con un fichero caído.
  assert.equal((await (await sw.request(INDEX)).json()).edition, "old");
  assert.equal(await stored(), "old");
  assert.equal((await (await sw.request(INDEX, "no-cache")).json()).edition, "new");
  assert.equal(await stored(), "old");
  sw.net.down = () => false;
  sw.writes.length = 0;
  assert.equal((await (await sw.request(INDEX)).json()).edition, "old", "la copia sale al instante");
  assert.equal(await stored(), "new");
  assert.equal(sw.writes.at(-1), INDEX, "el índice se escribe el último");
  const runtime = sw.store("opofuente-estudio-runtime-v1").data;
  assert.ok(Object.values(lazy).every(name => runtime.has(dataUrl(name))));
});

// json() vive en la página: se ejecuta su bloque con red e índice simulados.
async function pageJson(directory, server) {
  const source = await readFile(new URL("../app/estudio.mjs", import.meta.url), "utf8");
  const block = source.slice(source.indexOf("const hashedName"), source.indexOf("// fin de json()"));
  const calls = [];
  const fetch = async address => {
    const name = address.href.split("/").at(-1);
    calls.push(name);
    return server(name);
  };
  const cached = new Map();
  const json = new Function("fetch", "url", "cached", "cacheHit", "cachePut", "directory", `${block}\nreturn json;`)(
    fetch, new URL("estudio-datos/", BASE), cached, file => cached.get(file),
    (file, value) => cached.set(file, value), directory);
  return { json, calls };
}
const reply = body => new Response(JSON.stringify(body));
const missing = () => new Response("", { status: 404 });
const blocks = hash => ({ blocks: [{ file: `b1-${hash}.json` }, { file: `b2-${hash}.json` }],
  theoryFile: `temario-${hash}.json`, materialFiles: { b1: `material-b1-${hash}.json` } });

test("404 tras publicar: se refresca el índice una vez y se reintenta con el nombre nuevo", async () => {
  const directory = blocks(A);
  const { json, calls } = await pageJson(directory, name =>
    name === "indice.json" ? reply(blocks(B)) : name.includes(B) ? reply([name]) : missing());
  assert.deepEqual(await Promise.all([json(`b1-${A}.json`), json(`b2-${A}.json`)]),
    [[`b1-${B}.json`], [`b2-${B}.json`]]);
  assert.deepEqual(await json(`material-b1-${A}.json`), [`material-b1-${B}.json`]);
  assert.equal(calls.filter(name => name === "indice.json").length, 1);
});

test("404 repetido o sin red: un solo reintento y el mensaje de siempre", async () => {
  const twice = await pageJson(blocks(A), name => name === "indice.json" ? reply(blocks(B)) : missing());
  await assert.rejects(twice.json(`temario-${A}.json`), /necesita una conexión/);
  assert.deepEqual(twice.calls, [`temario-${A}.json`, "indice.json", `temario-${B}.json`]);
  const offline = await pageJson(blocks(A), () => { throw TypeError("sin red"); });
  await assert.rejects(offline.json(`temario-${A}.json`), /sin red/);
  assert.equal(offline.calls.length, 1);
});

// Catálogo de descargas: la edición A se retira al publicar la B.
const catalog = hash => [{ id: "tema-x", file: `descarga-tema-x-${hash}.json` }];
const published = hash => ({ downloadsFile: `descargas-${hash}.json` });
const oldPack = `descarga-tema-x-${A}.json`, newPack = `descarga-tema-x-${B}.json`;
const newEdition = name => name === "indice.json" ? reply(published(B))
  : name === `descargas-${B}.json` ? reply(catalog(B)) : name === newPack ? reply({ rows: [] }) : missing();

test("pack retirado: índice y catálogo nuevos una sola vez y reintento", async () => {
  const directory = { ...published(A), downloads: catalog(A) };
  const { json, calls } = await pageJson(directory, newEdition);
  assert.deepEqual(await Promise.all([json(oldPack), json(oldPack, false)]), [{ rows: [] }, { rows: [] }]);
  assert.equal(calls.filter(name => name === "indice.json").length, 1);
  assert.equal(calls.filter(name => name === `descargas-${B}.json`).length, 1);
  assert.equal(directory.downloads[0].file, newPack);
});

test("pack retirado sin solución: doble 404, tema desaparecido y sin catálogo, sin bucles", async () => {
  const twice = await pageJson({ ...published(A), downloads: catalog(A) },
    name => name === newPack ? missing() : newEdition(name));
  await assert.rejects(twice.json(oldPack), /necesita una conexión/);
  assert.deepEqual(twice.calls, [oldPack, "indice.json", `descargas-${B}.json`, newPack]);
  const gone = await pageJson({ ...published(A), downloads: catalog(A) },
    name => name === `descargas-${B}.json` ? reply([]) : newEdition(name));
  await assert.rejects(gone.json(oldPack), /necesita una conexión/);
  assert.equal(gone.calls.length, 3);
  // Sin catálogo nuevo se conserva el par anterior, para repetirlo después.
  const directory = { ...published(A), downloads: catalog(A) };
  const failed = await pageJson(directory, name => name === "indice.json" ? reply(published(B)) : missing());
  await assert.rejects(failed.json(oldPack), /necesita una conexión/);
  assert.equal(directory.downloadsFile, `descargas-${A}.json`);
});

// packNeedsUpdate() vive en la página: se ejecuta su bloque.
test("descarga antigua: ofrece actualizar si le falta un archivo del pack", async () => {
  const source = await readFile(new URL("../app/estudio.mjs", import.meta.url), "utf8");
  const block = source.slice(source.indexOf("function packNeedsUpdate"), source.indexOf("// fin de packNeedsUpdate()"));
  const needs = new Function("directory", "assetBytes", "base",
    `${block.replaceAll("import.meta.url", "base")}\nreturn packNeedsUpdate;`)(
    { pdfBase: "./" }, (pack, url) => pack.assets.find(asset => asset.url === url)?.bytes ?? 0, BASE + "estudio.mjs");
  const current = edition(A, "aaa");
  const exams = name => `estudio-datos/descarga-examenes-temario-${name}.json`;
  current.files[exams(A)] = 3;
  const saved = { file: current.file, assets: [chunkUrl(A), BASE + exams(A), pdfUrl("aaa")].map(url => ({ url, bytes: 3 })) };
  assert.equal(needs(saved, current), false);
  assert.equal(needs(saved, { ...current, files: { ...current.files, [`estudio-datos/pdf-texto-v2-${A}.json`]: 3 } }), true);
  const renamedExams = { ...current, files: { [`estudio-datos/${current.file}`]: 3, [exams(B)]: 3 } };
  assert.equal(needs(saved, renamedExams), true);
});

test("índices de texto: se guardan al usarse y salen sin red", async () => {
  const sw = await worker();
  for (const name of [`pdf-texto-v2-${A}.json`, `pdf-texto-${B}.json`]) {
    assert.equal(await (await sw.request(dataUrl(name))).text(), "abc");
    sw.net.offline = true;
    assert.equal(await (await sw.request(dataUrl(name))).text(), "abc", name);
    sw.net.offline = false;
  }
});

test("visor: posiciones por ruta, máximo 100, datos corruptos y sin almacenamiento", async () => {
  globalThis.HTMLElement ??= class {};
  globalThis.customElements ??= { define() {}, get() {} };
  const { savedPlace, savePlace } = await import("../app/estudio-pdf.mjs");
  const data = new Map();
  globalThis.localStorage = { getItem: key => data.get(key) ?? null, setItem: (key, value) => data.set(key, value) };
  const pdf = name => `${BASE}pdf/lecturas/${name}.pdf`;
  savePlace(pdf("x") + "?v=aaa#page=1", 37, .4);
  assert.deepEqual(savedPlace(pdf("x") + "?v=bbb"), { page: 37, offset: .4 });
  assert.equal(savedPlace(`${BASE}pdf/resumenes/x.pdf`), undefined);
  for (let n = 0; n < 99; n++) savePlace(pdf(`t${n}`), 2);
  savePlace(pdf("x"), 38);
  savePlace(pdf("otro"), 2);
  assert.equal(JSON.parse([...data.values()][0]).length, 100);
  assert.equal(savedPlace(pdf("t0")), undefined, "sale la más antigua");
  assert.equal(savedPlace(pdf("x")).page, 38);
  savePlace(pdf("x"), 1);
  assert.equal(savedPlace(pdf("x")), undefined, "ir al inicio la borra");
  for (const broken of ["{", "{}", '[null,["/a",0,0],["/a","2",0]]']) {
    data.set("opofuente-pdf-posiciones-v1", broken);
    assert.equal(savedPlace(`${new URL(BASE).origin}/a`), undefined);
  }
  globalThis.localStorage = { getItem() { throw Error("bloqueado"); }, setItem() { throw Error("bloqueado"); } };
  assert.doesNotThrow(() => savePlace(pdf("x"), 5));
  assert.equal(savedPlace(pdf("x")), undefined);
  delete globalThis.localStorage;
});

test("visor: solo las aperturas sin destino propio continúan donde se cerró", async () => {
  const [page, view] = await Promise.all(["estudio.mjs", "estudio-tema-vista.mjs"]
    .map(name => readFile(new URL(`../app/${name}`, import.meta.url), "utf8")));
  assert.match(page, /const place = resume \? places\.savedPlace\(file\) : undefined;/);
  assert.match(page, /\{ resume: !btn\.dataset\.quick \}/);
  assert.match(view, /openPdf\(resumen, 1, \{ resume: true \}\)/);
  assert.match(view, /openPdf\(topic, section\.page, \{ offset: section\.offset \}\)/);
  assert.match(view, /return openPdf\(topic, paginaPdf\);/);
});
