// Transiciones sin conexión: actualizar una descarga, publicar y falta del lector.
// En navegador real: probar_descargas_tablet.py, failed_update().
import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import test from "node:test";
import { glossaryLookup, mixTopics } from "../app/estudio-orientacion.mjs";
import { answeredAt, answerPrints, reconcileAnswers, closingSoon, cylGroup, CYL_QUOTA, GSI_QUOTA, pendingQuestions, questionKey, quotaSample, realignCase, TAI_QUOTA, withGsiEvent } from "../app/estudio-recorrido.mjs";

const BASE = "https://example.test/app/";
const INDEX = BASE + "estudio-datos/indice.json";
const keyOf = request => typeof request === "string" ? request : request.url ?? request.href;
const A = "a".repeat(16), B = "b".repeat(16);
const dataUrl = name => `${BASE}estudio-datos/${name}`;
const chunkUrl = hash => dataUrl(`descarga-x-${hash}.json`);
const pdfUrl = version => `${BASE}pdf/lecturas/x.pdf?v=${version}`;
const readerUrls = ["pdf.min.mjs", "pdf.worker.min.mjs"].map(name => `${BASE}vendor/pdfjs/${name}`);
const readerFiles = await Promise.all(readerUrls.map(url => readFile(new URL("../app/" + url.slice(BASE.length), import.meta.url))));
const script = (body, mime = "application/javascript") => new Response(body, { headers: { "Content-Type": mime } });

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
    if (readerUrls.includes(url)) return net.reader?.(url) ?? script(readerFiles[readerUrls.indexOf(url)]);
    if (url === INDEX) return Response.json(net.manifest);
    if (/\/(pdf-catalogo|glosario|descargas|examenes)-/.test(url)) return Response.json([]);
    return new Response("abc");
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
  const request = async (url, cache = "default", mode = "cors") => {
    let response, background;
    handlers.fetch({ request: { method: "GET", mode, cache, url },
      respondWith: promise => { response = promise; }, waitUntil: promise => { background = promise; } });
    const result = await response;
    await background;
    return result;
  };
  const index = store("opofuente-descargas-indice-v1");
  const recordKey = dataUrl(".descarga-tema-x");
  return { net, writes, store, send, request, handlers,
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

test("lector: HTML 200, MIME incorrecto y módulos dañados no acreditan una descarga", async () => {
  for (const bad of [() => script("<html>Portal</html>", "text/html"), () => script("<html>Portal</html>"),
    url => script(readerFiles[readerUrls.indexOf(url)], "text/plain"), () => script("export const pdf = 1;")]) {
    const sw = await worker();
    sw.net.reader = bad;
    assert.equal((await sw.save()).ok, false);
    assert.equal((await sw.list())[0].missingReader, true);
    await assert.rejects(sw.request(readerUrls[0]), /lector de PDF/);
    const files = sw.content();
    sw.net.calls.length = 0;
    sw.net.reader = null;
    const result = await sw.send("reader-repair");
    assert.equal(result.packs[0].partial, false);
    assert.deepEqual(sw.net.calls.sort(), readerUrls);
    assert.deepEqual(sw.content(), files);
    sw.net.offline = true;
    for (const [i, url] of readerUrls.entries()) {
      assert.deepEqual(Buffer.from(await (await sw.request(url)).arrayBuffer()), readerFiles[i]);
    }
  }
});

test("lector: recupera la caché antigua válida y repara solo el módulo roto", async () => {
  const sw = await worker();
  await sw.save(false);
  await sw.setRecord({ ...await sw.record(), withPdfs: true });
  const runtime = sw.store("opofuente-estudio-runtime-v1");
  await runtime.put(readerUrls[0], script(readerFiles[0]));
  await runtime.put(readerUrls[1], script("<html>Wi-Fi</html>"));
  sw.net.offline = true;
  assert.equal((await sw.list())[0].missingReader, true);
  assert.equal(await runtime.match(readerUrls[1]), undefined);
  assert.equal((await sw.request(readerUrls[0])).ok, true);
  sw.net.offline = false;
  sw.net.calls.length = 0;
  assert.equal((await sw.request(readerUrls[1])).ok, true);
  assert.deepEqual(sw.net.calls, [readerUrls[1]]);
  assert.equal((await sw.list())[0].partial, false);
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
  const shell = sw.store("opofuente-estudio-shell-v80");
  const lazy = { pdfTopicsFile: `pdf-catalogo-${B}.json`, glossaryFile: `glosario-${B}.json`,
    downloadsFile: `descargas-${B}.json`, examsFile: `examenes-${B}.json` };
  await shell.put(INDEX, new Response(JSON.stringify({ edition: "old" })));
  sw.net.manifest = { edition: "new", blocks: [], ...lazy };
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

test("catálogos: un 200 inválido no sustituye la edición completa y se recupera al volver la red", async () => {
  const sw = await worker();
  assert.ok((await sw.save(false)).ok);
  const path = hash => `examenes-${hash}.json`;
  const next = dataUrl(path(B));
  const runtime = sw.store("opofuente-estudio-runtime-v1");
  const online = globalThis.fetch;
  const exams = [{ id: "x", title: "Examen", blocks: ["b1"] }];
  let body;
  globalThis.fetch = async request => keyOf(request) === next && !sw.net.offline ? new Response(body) : online(request);
  sw.net.manifest = { blocks: [], examsFile: path(A) };
  await sw.request(INDEX, "reload");
  sw.net.manifest = { blocks: [], examsFile: path(B) };
  for (body of ["<html>Acceso</html>", '[{"id":', "{}", "[null]", '[{"id":"x"}]']) {
    assert.equal((await (await sw.request(INDEX, "reload")).json()).examsFile, path(A));
    await sw.request(next); // La petición directa tampoco contamina la caché.
    assert.equal(await runtime.match(next), undefined);
    sw.net.offline = true;
    assert.equal((await (await sw.request(INDEX)).json()).examsFile, path(A));
    assert.deepEqual(await (await sw.request(dataUrl(path(A)))).json(), []);
    assert.equal(await (await sw.request(chunkUrl(A))).text(), "abc");
    sw.net.offline = false;
  }
  await runtime.put(next, new Response("<html>Portal antiguo</html>"));
  body = JSON.stringify(exams);
  assert.equal((await (await sw.request(INDEX, "reload")).json()).examsFile, path(B));
  sw.net.offline = true;
  assert.deepEqual(await (await sw.request(next)).json(), exams);
  assert.equal((await sw.list())[0].partial, false);
  sw.net.offline = false;
  await runtime.put(next, Response.json({}));
  assert.deepEqual(await (await sw.request(next)).json(), exams, "repara también al consultar sin revalidar el índice");
  sw.net.offline = true;
  assert.deepEqual(await (await sw.request(next)).json(), exams);
});

test("un índice ilegible o incompatible tampoco sustituye al guardado", async () => {
  const sw = await worker();
  const initial = await (await sw.request(INDEX)).json();
  for (const body of ["<html>", "[", "{}", '{"blocks":[],"downloadsFile":"otra.json"}']) {
    globalThis.fetch = async () => new Response(body);
    assert.deepEqual(await (await sw.request(INDEX, "no-cache")).json(), initial);
    assert.deepEqual(await (await sw.request(INDEX)).json(), initial);
  }
});

// json() vive en la página: se ejecuta su bloque con red e índice simulados.
async function pageJson(directory, server) {
  const source = await readFile(new URL("../app/estudio.mjs", import.meta.url), "utf8");
  const block = source.slice(source.indexOf("const hashedName"), source.indexOf("// Vistas que necesitan")) +
    await pageBlock("function pdfTopicFor(", "function pdfVariant(") +
    await pageBlock("const acceptsProposals", "const civilDate") +
    await pageBlock("function answerProof", "function answerBody");
  const calls = [];
  const fetch = async address => {
    const name = address.href.split("/").at(-1);
    calls.push(name);
    return server(name);
  };
  const cached = new Map();
  return run(block, { fetch, calls, directory, glossaryLookup, excludedReviews: new Set(),
    url: new URL("estudio-datos/", BASE), cached, cacheHit: file => cached.get(file),
    cachePut: (file, value) => cached.set(file, value),
  }, `let definitions = glossaryLookup(directory.glossary ?? []);
    return { json, calls, prepareSession, loadGlossary, answerProof, pdfTopicFor, lookup: term => definitions(term) };`);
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
  await assert.rejects(offline.json(`temario-${A}.json`), /^Error: No se pudo cargar el material/);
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

const manifestWithCatalogs = hash => ({ ...blocks(hash), ...published(hash),
  pdfTopicsFile: `pdf-catalogo-${hash}.json`, glossaryFile: `glosario-${hash}.json`, examsFile: `examenes-${hash}.json` });
function catalogServer(name) {
  if (name === "indice.json") return reply(manifestWithCatalogs(B));
  const hash = name.includes(B) ? B : A;
  if (name.startsWith("descargas-")) return reply(catalog(hash));
  if (name.startsWith("glosario-")) return reply([["TCP", "TCP", hash]]);
  if (name.startsWith("pdf-catalogo-")) return reply([{ id: "tema", pdf: hash + ".pdf" }]);
  if (name.startsWith("examenes-")) return reply([{ id: "x", keyOrigin: hash === A ? "editorial" : "tribunal" }]);
  return hash === B ? reply([hash]) : missing();
}

test("404: si falla un catálogo no se mezcla la edición y el siguiente intento actualiza los cuatro", async () => {
  const directory = manifestWithCatalogs(A);
  let broken = true;
  const page = await pageJson(directory, name =>
    broken && name === manifestWithCatalogs(B).pdfTopicsFile ? reply({}) : catalogServer(name));
  await page.prepareSession();
  const check = hash => {
    assert.equal(directory.blocks[0].file, blocks(hash).blocks[0].file);
    assert.deepEqual(directory.downloads, catalog(hash));
    assert.equal(page.pdfTopicFor("tema").pdf, hash + ".pdf");
    assert.equal(page.lookup("TCP")[0][2], hash);
    assert.equal(page.answerProof({ exam: "x", keyState: "definitiva" }),
      hash === A ? "Respuesta orientativa" : "Plantilla oficial");
  };
  const file = directory.blocks[0].file;
  await assert.rejects(page.json(file), /necesita una conexión/);
  check(A);
  broken = false;
  assert.deepEqual(await page.json(file), [B]);
  check(B);
});

test("404: el glosario pendiente de la edición anterior no sustituye al nuevo al llegar tarde", async () => {
  const directory = manifestWithCatalogs(A);
  const old = directory.glossaryFile;
  let release;
  const late = new Promise(resolve => { release = resolve; });
  const page = await pageJson(directory, name => name === old ? late : catalogServer(name));
  const pending = page.loadGlossary();
  await page.json(directory.blocks[0].file);
  assert.equal(page.lookup("TCP")[0][2], B);
  release(catalogServer(old));
  assert.deepEqual(await pending, [["TCP", "TCP", B]]);
  assert.equal(page.lookup("TCP")[0][2], B);
  assert.equal(directory.glossaryFile, manifestWithCatalogs(B).glossaryFile);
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

// Trozo de estudio.mjs entre dos marcas, con fines de línea normalizados.
async function pageBlock(from, to) {
  const source = (await readFile(new URL("../app/estudio.mjs", import.meta.url), "utf8")).replaceAll("\r\n", "\n");
  const start = source.indexOf(from), end = source.indexOf(to, start);
  assert.ok(start >= 0 && end > start, from);
  return source.slice(start, end);
}
const run = (block, scope, tail = "") => new Function(...Object.keys(scope), `${block}\n${tail}`)(...Object.values(scope));
const bankDirectory = () => ({ blocks: ["b1", "b2", "b3", "b4"].map(id => ({ id, file: `${id}.json` })), caseFile: "casos.json" });

test("Tests y Temas: cambia el hash, se retira una pregunta y la copia anterior solo se usa como respaldo", async () => {
  const saved = edition(A, "aaa"), current = edition(B, "bbb"), topic = { id: "x" };
  const directory = { ...bankDirectory(), downloads: [saved] };
  const messages = [], calls = [];
  let online = true, broken = false;
  const block = await pageBlock("// Con conexión, con la biblioteca completa", "function shuffle") +
    await pageBlock("function topicEdition(", "let guided =") +
    await pageBlock("  const wantedKeyFor =", "  const bloquesPreset =");
  const { wantedKeyFor, topicPackRows, loadTopicPack } = run(block, {
    directory, savedDownloads: new Map([[saved.id, saved]]), nativeLibrary: {}, studyOnline: () => online,
    ensureLazy() {}, wantedFor: () => ["b1"], pdfTopicFor: () => topic, notify: msg => messages.push(msg),
    packRows: data => data.rows, json: async file => {
      calls.push(file);
      if (file === saved.file) return { rows: ["retirada"] };
      if (broken) throw TypeError("sin red");
      return { rows: ["vigente"] };
    },
  }, "return { wantedKeyFor, topicPackRows, loadTopicPack };");
  const data = new Map([["topic", topic.id]]);
  const before = wantedKeyFor(data);
  assert.deepEqual(await topicPackRows(data), ["retirada"]);
  directory.downloads = [current];
  const after = wantedKeyFor(data);
  assert.notEqual(before, after);
  assert.deepEqual(await topicPackRows(data), ["vigente"]);
  assert.deepEqual((await loadTopicPack(topic)).material.rows, ["vigente"]);
  assert.deepEqual(messages, []);
  for (online of [true, false]) {
    broken = true;
    calls.length = 0;
    const rows = await topicPackRows(data);
    assert.equal(rows.previousEdition, true);
    assert.equal(rows[0], "retirada");
    assert.deepEqual(calls, online ? [current.file, saved.file] : [saved.file]);
    assert.equal((await loadTopicPack(topic)).previous, true);
    assert.match(messages.at(-1), /edición anterior/);
  }
  assert.notEqual(wantedKeyFor(data), after);
  online = true;
  broken = false;
  assert.deepEqual(await topicPackRows(data), ["vigente"]);
});

test("Repasar fallos y dudas: todas las tarjetas pendientes, sin bloque al azar ni filtro fijado", async () => {
  const presets = await pageBlock('  let activePreset =', '  ensureLazy(["downloads"]).then(() => { if (form.isConnected)');
  const press = (preset, cards, chosen = "") => {
    const calls = { review: [], notices: [], submitted: [] };
    const block = { value: chosen }, button = { dataset: { preset }, querySelector: () => null, setAttribute() {} };
    run(presets, {
      document: { querySelectorAll: () => [button] }, cards, excludedReviews: new Set(), progress: { isDue: card => card.due },
      notify: message => calls.notices.push(message), startReview: (items, title) => calls.review.push([items, title]),
      queue: {}, size: {}, order: {}, presentation: {}, updateFilters() {}, topic: { value: "" }, block,
      setTimeout() {}, form: { requestSubmit: () => calls.submitted.push(block.value) },
    }, "document.querySelectorAll()[0].onclick();");
    return { ...calls, block: block.value };
  };
  const cards = new Map([["q1", { id: "q1", block: "b1", due: true }], ["q4", { id: "q4", block: "b4", due: true }],
    ["q2", { id: "q2", block: "b2", due: false }]]);
  const due = press("due", cards);
  assert.deepEqual(due.review[0][0].map(card => card.id), ["q1", "q4"]);
  assert.equal(due.submitted.length, 0, "no pasa por el formulario");
  assert.equal(due.block, "");
  const none = press("due", new Map());
  assert.equal(none.review.length, 0);
  assert.match(none.notices[0], /No tienes repaso pendiente/);
  for (const preset of ["quick", "official"]) {
    const result = press(preset, cards);
    assert.deepEqual(result.submitted, [""], "el sorteo no modifica el formulario");
    assert.equal(result.block, "");
  }
  assert.deepEqual(press("quick", cards, "b2").submitted, ["b2"], "el bloque elegido se respeta");

  const review = await pageBlock("// Preguntas de los supuestos guardados", "const recomendarDiagnostico");
  const asked = [];
  const session = await run(review, {
    loadSession: (mode, load) => load(), directory: bankDirectory(), usableForStudy: () => true, json: async () => [],
    questions: async blocks => { asked.push(blocks); return blocks.map(b => ({ id: "q" + b.slice(1) })); },
  }, `return startReview([{ id: "q1", block: "b1" }, { id: "q4", block: "b4" }], "Repaso");`);
  assert.deepEqual(asked, [["b1", "b4"]]);
  assert.deepEqual(session.rows.map(row => row.id), ["q1", "q4"]);
});

test("Tanda rápida y Oficiales: agotan bloques y temas compatibles sin salir del programa", async () => {
  const code = await pageBlock("const gradable =", "const button =") +
    await pageBlock("const packRows =", "const packSourceRows") +
    await pageBlock("// Con conexión, con la biblioteca completa", "function shuffle") +
    await pageBlock("function matchesStudyScope", "function scopeBlocks") +
    await pageBlock("const acceptsProposals", "const civilDate") +
    await pageBlock("function answerProof", "function answerBody") +
    await pageBlock("  const baseRows =", "  function showActualCount") +
    await pageBlock("  const bloquesPreset =", "  const cargarBanco =");
  const { pendingQuestions } = await import("../app/estudio-recorrido.mjs");
  const directory = { ...bankDirectory(), exams: [] };
  const ids = directory.blocks.map(b => b.id);
  const p = (id, b, extra) => ({ id, b, t: b + "-t01", c: 0, proof: "oficial", tags: ["red"], ...extra });
  const b1 = [p("apta", "b1"), p("gsi", "b1", { t: "g1-t01" }), p("otra", "b1", { tags: [] }),
    p("sin clave", "b1", { keyState: "sin_verificar" })];
  const b2 = [p("vista", "b2", { proof: "practica" })];
  const cards = new Map([["vista", { attempts: 1 }]]);
  const select = async (official, first, online, packs) => {
    const calls = [];
    const data = new Map([["scope", "tai"], ["queue", official ? "all" : "new"], ["tag", "red"]]);
    const savedDownloads = new Map();
    const initialDownloads = Promise.resolve().then(() => {
      for (const pack of packs) savedDownloads.set(pack.id, pack);
    });
    const load = run(code, {
      directory, cards, pendingQuestions, nativeLibrary: {}, studyOnline: () => online, notify() {},
      block: { options: ids.map(value => ({ value })) }, shuffle: list => [first, ...list.filter(id => id !== first)],
      savedDownloads, initialDownloads,
      json: async file => {
        calls.push(file);
        const pack = packs.find(item => item.file === file);
        if (!pack) throw Error("sin red");
        return pack.data;
      },
    }, "return (data, official) => presetSelection(data, bloquesPreset(15), [], official);");
    const selection = await load(data, official);
    return { ids: selection.rows.map(q => q.id), calls };
  };
  const block = { id: "bloque-b1", kind: "bloque", file: "b1.json", data: b1 };
  const topic = { id: "tema-b1-t01", kind: "tema", file: "tema.json", data: { rows: b1 } };
  const exhausted = { id: "bloque-b2", kind: "bloque", file: "b2.json", data: b2 };
  for (const official of [true, false]) {
    for (const pack of [block, topic]) for (const first of ids) {
      assert.deepEqual(await select(official, first, false, [pack]), { ids: ["apta"], calls: [pack.file] });
      assert.deepEqual((await select(official, first, true, [pack])).ids, ["apta"]);
    }
    for (const online of [true, false]) {
      assert.deepEqual((await select(official, "b2", online, [block, exhausted])).ids, ["apta"]);
      assert.deepEqual((await select(official, "b2", online, [exhausted])).ids, []);
    }
    assert.deepEqual((await select(official, "b1", true, [block, exhausted])).calls, ["b1.json"]);
  }
});

test("wifi sin salida: questions() usa las descargas, marca el resultado y avisa en español", async () => {
  const block = await pageBlock("// Con conexión, con la biblioteca completa", "function shuffle");
  const load = ({ packs = [], broken = [] } = {}) => {
    const calls = [], notices = [];
    const files = { "b1.json": [{ id: "a", b: "b1" }], "b2.json": [{ id: "c", b: "b2" }],
      "tema.json": { rows: [{ id: "a", b: "b1" }] } };
    const questions = run(block, {
      studyOnline: () => true, nativeLibrary: {}, savedDownloads: new Map(packs.map(pack => [pack.id, pack])),
      directory: bankDirectory(), blocksForTopics: () => ["b1"], pdfTopicFor: () => undefined,
      packRows: data => data.rows, notify: message => notices.push(message),
      json: async file => { calls.push(file); if (broken.includes(file)) throw Error("No se pudo cargar el material."); return files[file]; },
    }, "return questions;");
    return { questions, calls, notices };
  };
  const pack = { id: "tema-b1-t01", kind: "tema", file: "tema.json" };
  const rescued = load({ packs: [pack], broken: ["b1.json"] });
  const rows = await rescued.questions(undefined, ["b1-t01"]);
  assert.deepEqual(rows.map(row => row.id), ["a"]);
  assert.equal(rows.partial, true);
  assert.match(rescued.notices[0], /descargas/);
  const partial = await load({ packs: [pack], broken: ["b2.json"] }).questions(["b1", "b2"]);
  assert.deepEqual([partial.map(row => row.id), partial.partial], [["a"], true]);
  await assert.rejects(load({ broken: ["b1.json"] }).questions(["b1"]), /No se pudo cargar/);
  await assert.rejects(load({ packs: [pack], broken: ["b2.json"] }).questions(["b2"]), /No se pudo cargar/);
  const normal = load({ packs: [pack] });
  assert.equal((await normal.questions(["b1"])).partial, undefined);
  assert.deepEqual(normal.calls, ["b1.json"], "sin peticiones añadidas");
});

test("descargas: la edición vigente manda en ambos órdenes, incluso si retira una clave o una pregunta", async () => {
  const code = await pageBlock("// Con conexión, con la biblioteca completa", "function shuffle");
  const block = { id: "bloque-b1", kind: "bloque", file: "b1.json" };
  const topic = { id: "tema-b1-t01", kind: "tema", file: "tema.json" };
  const a = { id: "x", b: "b1", o: ["uno", "dos"], c: 0 };
  const b = { ...a, o: ["dos", "uno"], c: 1 };
  const retired = { ...a, keyState: "sin_verificar" };
  for (const packs of [[block, topic], [topic, block]]) {
    const calls = [], notices = [];
    const directory = bankDirectory();
    const data = { "b1.json": [retired], "tema.json": { rows: [a, { ...a, id: "eliminada" }, { ...a, id: "otra", b: "b2" }] } };
    const { load, checkedPackRows } = run(code, {
      directory, savedDownloads: new Map(packs.map(p => [p.id, p])), studyOnline: () => false, nativeLibrary: {},
      packRows: value => value.rows ?? value, notify: msg => notices.push(msg), pdfTopicFor: () => undefined,
      json: async file => { calls.push(file); return data[file]; },
    }, "return { load: questions, checkedPackRows };");
    assert.deepEqual(await load(["b1"]), [retired]);
    assert.deepEqual(calls, ["b1.json"]);
    assert.deepEqual(await checkedPackRows(topic, [a]), [retired]);
    await assert.rejects(checkedPackRows(topic, [a], { questionIds: ["x"] }), /avance se conserva/);
    assert.deepEqual((await load(["b1", "b2"])).map(q => q.id), ["x", "otra"]);
    data["b1.json"] = [b];
    data["tema.json"].rows = [retired];
    assert.deepEqual(await load(["b1"]), [b]);
    directory.blocks[0].file = "nuevo.json";
    directory.downloads = [topic];
    assert.deepEqual((await load(["b1"])).slice(), [retired]);
    data["tema.json"].rows = [a];
    assert.deepEqual((await load(["b1"])).slice(), [a]);
    assert.deepEqual(await checkedPackRows(block, [b]), [a]);
    await assert.rejects(checkedPackRows(block, [b], { questionIds: ["x"] }), /avance se conserva/);
    data["b1.json"] = [{ ...b, t: "b1-t01" }];
    data["tema.json"].rows = [];
    assert.equal((await load(["b1"])).length, 0, "una clave retirada ya no aparece en el tema vigente");
    data["tema.json"].rows = [a];
    directory.downloads = [];
    const disputed = await load(["b1"]);
    assert.equal(disputed.length, 0);
    assert.equal(disputed.partial, true);
    assert.match(notices.at(-1), /contradictorias/);
  }
});

test("abrir una descarga anterior solo lee los temas que aportan sus preguntas", async () => {
  const code = await pageBlock("// Con conexión, con la biblioteca completa", "function shuffle");
  const tema = id => ({ id: `tema-${id}`, kind: "tema", file: `${id}.json` });
  const topics = ["b1-t01", "b1-t02", "b2-t01", "b3-t01"];
  const block = { id: "bloque-b1", kind: "bloque", file: "b1.json" };
  const rows = [{ id: "a", b: "b1", t: "cyl-t13", theory: "b1-t01", o: ["uno"], c: 0 },
    { id: "b", b: "b1", t: "b1-t01", o: ["uno"], c: 0 }];
  const open = async ({ pack = tema("b1-t01"), saved = [], file = "b1.json", broken = [] } = {}) => {
    const calls = [];
    const directory = bankDirectory();
    directory.blocks[0].file = file;
    directory.downloads = [];
    const { checkedPackRows } = run(code, {
      directory, studyOnline: () => false, nativeLibrary: {}, notify() {}, packRows: value => value.rows ?? value,
      savedDownloads: new Map([...topics.map(tema), ...saved].map(item => [item.id, item])),
      pdfTopicFor: id => topics.includes(id) ? { id, studyTopic: id } : undefined,
      json: async name => {
        calls.push(name);
        if (broken.includes(name)) throw Error("ilegible");
        return name.startsWith("b1.") ? rows : { rows: name === "b1-t01.json" ? rows : [] };
      },
    }, "return { checkedPackRows };");
    assert.deepEqual((await checkedPackRows(pack, rows)).map(q => q.id), ["a", "b"]);
    return calls;
  };
  const broken = ["b1-t02.json", "b2-t01.json", "b3-t01.json"];
  assert.deepEqual(await open({ broken }), ["b1-t01.json"], "124 temas anticuados: se lee uno");
  assert.deepEqual(await open({ saved: [block], broken }), ["b1.json"], "con bloque vigente basta el bloque");
  assert.deepEqual((await open({ saved: [block], file: "nuevo.json", broken })).sort(), ["b1-t01.json", "b1.json"]);
  assert.deepEqual((await open({ pack: block, saved: [block], file: "nuevo.json", broken })).sort(),
    ["b1-t01.json", "b1.json"], "el bloque anterior solo lee los temas que le aportan");
});

// Bloque de actualización de descargas, con la URL de la página simulada.
const updatesCode = async () => (await pageBlock("function updateDownloads", "// Continúa una tanda"))
  .replaceAll("import.meta.url", "pageUrl");
const exams = `estudio-datos/descarga-examenes-temario-${A}.json`;
const catalogPack = (id, hash, extra = {}) => ({ ...edition(hash, "aaa"), id, title: id, pdfs: [], ...extra });
const savedPack = pack => ({ id: pack.id, file: pack.file, title: pack.title, kind: pack.kind, count: pack.count,
  assets: [...Object.entries(pack.files).map(([path, bytes]) => ({ url: BASE + path, bytes })),
    ...pack.pdfs.map(pdf => ({ url: `${BASE}${pdf.path}?v=${pdf.version}`, bytes: pdf.bytes }))] });

test("actualizar todas: cuenta las anticuadas y solo los bytes que faltan", async () => {
  const { downloadAssets } = await import("../app/estudio-descargas.mjs");
  const current = catalogPack("tema-a", A), changed = catalogPack("tema-b", B, { files: { [`estudio-datos/b-${B}.json`]: 500, [exams]: 7 } });
  const added = catalogPack("tema-c", A, { pdfs: [{ path: "pdf/lecturas/c.pdf", version: "bbb", bytes: 2000 }] });
  const saved = [savedPack(current), savedPack(catalogPack("tema-b", A, { files: { [`estudio-datos/b-${A}.json`]: 400, [exams]: 7 } })),
    savedPack({ ...added, pdfs: [] })];
  const { pendingUpdates } = run(await updatesCode(), {
    savedDownloads: new Map(saved.map(pack => [pack.id, pack])), directory: { pdfBase: "./" }, pageUrl: BASE + "estudio.mjs", downloadAssets,
  }, "return { pendingUpdates };");
  const { stale, bytes } = pendingUpdates([current, changed, added, catalogPack("tema-sin-guardar", B)]);
  assert.deepEqual(stale.map(pack => pack.id), ["tema-b", "tema-c"]);
  assert.equal(bytes, 2500);
});

test("actualizar todas: en serie, se detiene sin red o al cancelar y conserva lo demás", async () => {
  const code = await updatesCode();
  const ids = ["tema-a", "tema-b", "tema-c", "tema-d"];
  const load = (command, online = true) => {
    const notices = [], calls = [];
    const api = run(code, {
      savedDownloads: new Map(ids.map(id => [id, { id, title: id, file: "viejo" }])), loadedPacks: false,
      navigator: { onLine: online }, notify: message => notices.push(message),
      downloadCommand: async (type, { id }) => { calls.push(id); return command(id, api); },
    }, "return { updateAllDownloads, saved: () => savedDownloads, run: () => bulkUpdate, cancel: () => { bulkUpdate.cancelled = true; } };");
    return { api, calls, notices };
  };
  const done = new Set();
  const packs = () => ({ packs: ids.map(id => ({ id, title: id, file: done.has(id) ? "nuevo" : "viejo" })) });
  const files = api => [...api.saved().values()].map(pack => pack.file);

  const cut = load(id => { if (id !== "tema-a") throw Error("Sin red."); done.add(id); return packs(); }, false);
  await cut.api.updateAllDownloads(ids);
  assert.deepEqual(cut.calls, ["tema-a", "tema-b"]);
  assert.deepEqual(files(cut.api), ["nuevo", "viejo", "viejo", "viejo"]);
  assert.match(cut.notices[0], /^1 de 4 actualizadas\. Sin red\. .*conservan/);

  done.clear();
  const wifi = load(() => { throw Error("Sin red."); });
  await wifi.api.updateAllDownloads(ids);
  assert.equal(wifi.calls.length, 2, "dos fallos seguidos bastan");

  const stop = load((id, api) => { api.cancel(); done.add(id); return packs(); });
  await stop.api.updateAllDownloads(ids);
  assert.deepEqual(stop.calls, ["tema-a"]);
  assert.match(stop.notices[0], /cancelada: 1 de 4/);
  assert.equal(stop.api.run().running, false);
});

test("Descargas: con muchas guardadas la modalidad sigue a la vista y los filtros se indican y limpian", async () => {
  const code = await updatesCode() + await pageBlock("const downloadPreferences", "function renderLibraryStatus");
  const { downloadAssets, downloadSize, megabytes } = await import("../app/estudio-descargas.mjs");
  for (const count of [5, 6, 200]) {
    const catalog = Array.from({ length: count }, (_, i) =>
      catalogPack(`escrito-${i}`, A, { kind: "escrito", group: "III" }));
    // La primera tiene una edición nueva.
    catalog[0] = { ...catalog[0], files: { [`estudio-datos/nuevo-${B}.json`]: 9 } };
    const saved = catalog.map((pack, i) => savedPack(i ? pack : catalogPack("escrito-0", A, { kind: "escrito", group: "III" })));
    const nodes = new Map(), document = { activeElement: null, querySelectorAll: () => [], querySelector: () => null };
    const get = id => {
      if (!nodes.has(id)) {
        nodes.set(id, { hidden: false, disabled: false, open: false, value: "", textContent: "", innerHTML: "", isConnected: true,
          setAttribute() {}, querySelectorAll: () => [], replaceChildren() { this.innerHTML = ""; },
          insertAdjacentHTML(_, html) { this.innerHTML += html; }, focus() { document.activeElement = this; } });
      }
      return nodes.get(id);
    };
    const view = run(code, {
      android: false, directory: { downloads: catalog, pdfBase: "./" }, pageUrl: BASE + "estudio.mjs",
      savedDownloads: new Map(saved.map(pack => [pack.id, pack])), loadedPacks: true, packSelection: "", cached: new Map(),
      setMain() {}, heading: () => "", option: () => "", button: () => "", get, document, navigator: { onLine: true },
      studyOnline: () => true, esc: String, searchKey: text => text.toLowerCase(), cards: new Map(), progress: { needsRetry: () => false },
      packPractice: () => undefined, pdfTopicFor: () => undefined, topicDocument: () => null, notify() {},
      enableDownloads: () => true, downloadCommand: async () => ({ packs: saved }), downloadAssets, downloadSize, megabytes,
    }, "return downloadsView;");
    view();
    await new Promise(setImmediate);
    get("download-tabs").onclick({ target: { closest: () => ({ dataset: { downloadTab: "caso" } }) } });
    get("show-saved").onclick();
    get("download-kind").value = "escrito";
    get("download-kind").onchange();
    assert.equal(get("download-filters").hidden, false);
    assert.equal(get("download-kind-label").hidden, false);
    assert.equal(get("download-refine").open, count < 6, `${count} descargas`);
    assert.match(get("download-saved").innerHTML, /data-pack-card="escrito-0"/);
    assert.match(get("download-saved").innerHTML, /Hay una edición nueva[\s\S]*?data-pack-action="download">Actualizar<[\s\S]*?<details/);
    assert.equal(get("download-update-all").textContent, "Actualizar todas (1 · 1 kB)");
    assert.equal(get("download-clear").hidden, true);
    get("download-group").value = "III";
    get("download-group").onchange();
    assert.match(get("download-refine-summary").textContent, /^Filtros activos: Bloque III/);
    assert.equal(get("download-clear").hidden, false);
    get("download-query").value = "nada";
    get("download-query").oninput();
    assert.match(get("download-saved").innerHTML, /No hay materiales con estos filtros/);
    get("download-clear").onclick();
    assert.equal(get("download-query").value, "");
    assert.equal(get("download-clear").hidden, true);
    assert.match(get("download-saved").innerHTML, /data-pack-card="escrito-0"/);
  }
});

test("Continuar: una pregunta que solo falta en las descargas no borra la tanda", async () => {
  const block = await pageBlock("const gradable =", "const button =") + await pageBlock("async function continuePractice", "const option = ");
  const resume = async (partial, ids = ["a", "x"]) => {
    const cleared = [], notices = [], resumed = [];
    const continuePractice = run(block, {
      prepareSession: async () => {}, startDownloadTest() {}, savedDownloads: new Map(), newerPractice: () => null,
      resumeSaved: (saved, rows, retired) => resumed.push([rows.map(q => q.id), retired]),
      fullBank: () => true, questions: async () => Object.assign([{ id: "a", c: 1 }, { id: "u", c: 0, keyState: "sin_verificar" }], partial && { partial }),
      clearSavedPractice: state => cleared.push(state), home() {}, notify: message => notices.push(message),
    }, "let launchVersion = 0, session;\nreturn continuePractice;");
    await continuePractice({ questionIds: ids, blocks: ["b1"], index: 0, answers: {} });
    return { cleared, resumed, notice: notices.at(-1) };
  };
  const kept = await resume(true);
  assert.deepEqual([kept.cleared, kept.resumed], [[], []]);
  assert.match(kept.notice, /Queda guardada/);
  assert.deepEqual((await resume(true, ["u", "a"])).resumed, [[["a"], 1]]);
  const some = await resume(false);
  assert.deepEqual([some.cleared, some.resumed], [[], [[["a"], 1]]], "se quita solo la retirada");
  const none = await resume(false, ["x", "y"]);
  assert.equal(none.cleared.length, 1, "si no queda ninguna, se descarta");
  assert.match(none.notice, /El banco se ha actualizado/);
});

test("actualización: el armazón no sale de la caché HTTP y creditos.json es opcional", async () => {
  const install = async (failing, manifest = {}) => {
    const sw = await worker();
    sw.net.manifest = { blocks: [], ...manifest };
    const online = globalThis.fetch;
    // Caché HTTP con max-age: en modo normal devuelve la copia anterior.
    globalThis.fetch = async (request, init) => {
      const url = keyOf(request);
      if (url === failing) return new Response("", { status: 404 });
      if (url === INDEX) return online(request);
      return new Response((init?.cache ?? request.cache) === "reload" ? "nuevo" : "viejo");
    };
    const shell = sw.store("opofuente-estudio-shell-v80");
    shell.add = async request => {
      const response = await fetch(request);
      if (!response.ok) throw TypeError("respuesta no válida");
      await shell.put(request, response);
    };
    shell.addAll = async requests => {
      const responses = await Promise.all(requests.map(request => fetch(request)));
      if (responses.some(response => !response.ok)) throw TypeError("respuesta no válida");
      await Promise.all(requests.map((request, i) => shell.put(request, responses[i])));
    };
    let done;
    sw.handlers.install({ waitUntil: promise => { done = promise; } });
    return { sw, shell, done };
  };
  const ok = await install(BASE + "estudio-datos/creditos.json");
  await ok.done;
  const module = BASE + "estudio.mjs";
  assert.equal(await (await ok.shell.match(module)).text(), "nuevo");
  const saved = [...ok.shell.data.keys()].filter(url => url !== INDEX);
  assert.ok(saved.length > 15);
  for (const url of saved) assert.equal(await (await ok.shell.match(url)).text(), "nuevo", url);
  // Hueco rellenado después de instalar.
  await ok.shell.delete(module);
  assert.equal(await (await ok.sw.request(module)).text(), "nuevo");
  const broken = await install(module);
  await assert.rejects(broken.done, /respuesta no válida/);
  const pdfTopicsFile = `pdf-catalogo-${B}.json`;
  const update = await install(dataUrl(pdfTopicsFile), { pdfTopicsFile });
  await assert.rejects(update.done, /catálogo/);
  let retry;
  update.sw.net.offline = false;
  globalThis.fetch = async request => Response.json(keyOf(request) === INDEX ? { blocks: [], pdfTopicsFile } : []);
  update.sw.handlers.install({ waitUntil: promise => { retry = promise; } });
  await retry;
  update.sw.net.offline = true;
  assert.deepEqual(await (await update.sw.request(dataUrl(pdfTopicsFile))).json(), []);
});

const byQuestion = (ids, values) => Object.fromEntries(Object.entries(values).map(([i, value]) => [ids[i], value]));
const six = () => [1, 2, 3, 4, 5, 6].map(n => ({ id: `q${n}`, c: 0, t: "t", e: `Enunciado ${n}` }));

// Botón «Pregunta similar» con la pregunta 1 en pantalla.
async function similar(candidate, answers) {
  const block = await pageBlock('  if (get("variant-next"))', '  if (get("end-practice"))');
  const { realign } = await import("../app/estudio-recorrido.mjs");
  const button = {}, notices = [], moves = [], used = [];
  const s = { questions: six(), index: 0, answers, consulted: { 4: true }, ratings: { 5: 3 } };
  run(block, {
    get: () => button, s, session: s, q: s.questions[0], busy: false, realign, questionKey,
    questions: async () => six(), notify: message => notices.push(message), move: async index => moves.push(index),
    variants: (pool, misses, taken) => {
      used.push(...taken.map(q => q.id));
      return taken.some(q => q.id === candidate.id) ? [] : [candidate];
    },
  });
  await button.onclick();
  return { s, notices, moves, used };
}

test("Pregunta similar: al insertar o mover, cada respuesta sigue en su pregunta", async () => {
  const ids = six().map(q => q.id), answers = () => ({ 0: 0, 1: 1, 4: 2, 5: 3 });
  for (const candidate of [{ id: "nueva", t: "t" }, six()[3]]) {
    const { s, moves, used } = await similar(candidate, answers());
    const now = s.questions.map(q => q.id);
    assert.deepEqual(used, ["q1", "q2", "q5", "q6"], "ninguna contestada vuelve a proponerse");
    assert.deepEqual(now.slice(0, 2), ["q1", candidate.id]);
    assert.equal(new Set(now).size, now.length);
    assert.equal(now.length, candidate.id === "nueva" ? 7 : 6);
    assert.deepEqual(byQuestion(now, s.answers), byQuestion(ids, answers()));
    assert.deepEqual([byQuestion(now, s.consulted), byQuestion(now, s.ratings)], [{ q5: true }, { q6: 3 }]);
    assert.deepEqual([s.index, moves], [0, [1]]);
  }
  const none = await similar(six()[4], answers());
  assert.match(none.notices[0], /No queda otra pregunta/);
  assert.deepEqual([none.s.questions.length, none.s.answers, none.moves], [6, answers(), []]);
});

// resumeSaved() y startDownloadTest() viven en la página.
async function resumePage(material) {
  const block = await pageBlock("const gradable =", "const button =") + await pageBlock("// Continúa una tanda guardada", "async function openDownload");
  const { realign } = await import("../app/estudio-recorrido.mjs");
  const out = { notices: [], cleared: [] };
  const api = run(block, {
    prepareSession: async () => {}, realign, renderSession: () => {}, startClock() {}, notify: message => out.notices.push(message),
    clearSavedPractice: state => out.cleared.push(state), json: async () => material,
    packSourceRows: data => data.rows, checkedPackRows: (_, rows) => rows, loadSession() {}, packPractice() {}, studySample() {}, packRows() {},
  }, "let session, launchVersion = 0;\nreturn { resumeSaved, startDownloadTest, session: () => session };");
  return { ...api, ...out };
}

test("Continuar: se quitan las retiradas y respuestas y posición siguen a su pregunta", async () => {
  const ids = six().map(q => q.id);
  const saved = index => ({ id: "s", questionIds: ids, index, answers: { 0: 1, 3: 2 }, consulted: { 3: true } });
  const cases = [["q2", 3, "q4"], ["q4", 3, "q5"], ["q6", 5, "q5"]];
  for (const [gone, index, current] of cases) {
    const rows = six().filter(q => q.id !== gone);
    for (const download of [false, true]) {
      const page = await resumePage({ rows });
      if (download) await page.startDownloadTest({ file: "x" }, false, saved(index));
      else page.resumeSaved(saved(index), rows, 1);
      const session = page.session(), now = session.questions.map(q => q.id);
      assert.equal(now.length, 5);
      assert.equal(now[session.index], current, `${gone}, descarga ${download}`);
      assert.deepEqual(byQuestion(now, session.answers), gone === "q4" ? { q1: 1 } : { q1: 1, q4: 2 });
      assert.deepEqual(page.notices, ["Se ha retirado 1 pregunta por cambios en el banco o en la verificación de la clave. Continúas con 5."]);
      assert.equal(page.cleared.length, 0);
    }
  }
  const empty = await resumePage({ rows: [] });
  await empty.startDownloadTest({ file: "x" }, false, saved(0));
  assert.equal(empty.cleared.length, 1);
  assert.match(empty.notices[0], /El conjunto de preguntas ha cambiado/);
});

// Deja correr las promesas pendientes entre avances del reloj simulado.
const settle = async () => { for (let i = 0; i < 20; i++) await new Promise(resolve => setImmediate(resolve)); };
const outcome = promise => {
  const state = {};
  promise.then(value => { state.value = value; }, error => { state.error = error; });
  return state;
};
const streamed = () => {
  let pipe;
  const response = new Response(new ReadableStream({ start: controller => { pipe = controller; } }));
  const send = text => pipe.enqueue(new TextEncoder().encode(text));
  return { response, send, close: () => pipe.close() };
};

test("red colgada: sin datos en 10 s falla en español y el siguiente intento vuelve a pedir", async t => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  let answer = () => new Promise(() => {});
  const { json, calls } = await pageJson(blocks(A), () => answer());
  const stalled = async name => {
    const state = outcome(json(name));
    await settle();
    t.mock.timers.tick(9999);
    await settle();
    assert.equal(state.error, undefined);
    t.mock.timers.tick(1);
    await settle();
    assert.match(state.error?.message ?? "", /^No se pudo cargar el material/);
  };
  await stalled(`b1-${A}.json`);
  const half = streamed();
  half.send("[1,");
  answer = () => half.response;
  await stalled(`b1-${A}.json`);
  assert.equal(calls.length, 2);
  answer = () => reply([1]);
  assert.deepEqual(await json(`b1-${A}.json`), [1]);
});

test("red lenta: mientras llegue algo no se corta, tampoco a las peticiones en fila", async t => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const slow = streamed(), queued = streamed();
  const { json } = await pageJson(blocks(A), name => name.startsWith("b1-") ? slow.response : queued.response);
  const first = outcome(json(`b1-${A}.json`)), second = outcome(json(`b2-${A}.json`));
  for (const piece of ["[1,", "2,", "3,", "4"]) {
    slow.send(piece);
    await settle();
    t.mock.timers.tick(8000);
    await settle();
  }
  slow.send("]");
  slow.close();
  queued.send("[5]");
  queued.close();
  await settle();
  assert.deepEqual([first.value, second.value], [[1, 2, 3, 4], [5]]);
});

test("PDF: con la red caída o muda se abre la copia descargada de otra edición", async () => {
  const { currentOrSaved } = await import("../app/estudio-pdf.mjs");
  const current = pdfUrl("bbb"), saved = pdfUrl("aaa");
  const open = async url => url;
  const result = (request, fallback = saved) => currentOrSaved(open, current, fallback, 5, request);
  const hung = (url, { signal }) => new Promise((_, reject) => signal.addEventListener("abort", () => reject(Error("aborto"))));
  for (const request of [hung, async () => { throw TypeError("sin red"); }, async () => new Response("", { status: 503 })]) {
    assert.deepEqual(await result(request), { entry: saved, url: saved, older: true });
  }
  assert.deepEqual(await result(async () => new Response("a", { status: 206 })), { entry: current, url: current });
  assert.deepEqual(await result(hung, ""), { entry: current, url: current }, "sin copia no se consulta la red");
  const broken = async url => { if (url === current) throw Error("dañado"); return url; };
  assert.equal((await currentOrSaved(broken, current, saved, 5, async () => new Response("a"))).url, saved);
});

test("ficha y descargas: el resumen requiere su propio PDF sin conexión y no sustituye la lectura", async () => {
  const topic = { id: "g1-t01", pdf: "pdf/gsi-2026/g1-t01.pdf", version: A,
    summary: { pdf: "pdf/resumenes/g1-t01.pdf", version: B } };
  const assets = [{ url: new URL(topic.pdf + "?v=" + A, BASE).href }];
  const code = (await pageBlock("function savedPdfAsset", "function collectionPdf")).replaceAll("import.meta.url", JSON.stringify(BASE))
    + await pageBlock("function pdfTopicFor(", "const questionPdfTopic");
  const { topicDocument, summaryOf } = run(code, {
    directory: { pdfBase: "./", pdfTopics: [topic] }, savedDownloads: new Map([["tema-g1-t01", { assets }]]),
    nativeLibrary: {}, studyOnline: () => false,
  }, "return { topicDocument, summaryOf };");
  assert.equal(topicDocument(topic, "pdf"), topic);
  assert.equal(summaryOf(topic), null);
  assets.push({ url: new URL(topic.summary.pdf + "?v=" + B, BASE).href });
  assert.equal(summaryOf(topic).pdf, topic.summary.pdf);
  assert.equal(topicDocument(topic, "read"), null);
});

test("PDF lateral y ampliado: en avión y sin salida a Internet se busca en A, nunca en el índice B", async () => {
  const topic = { pdf: "pdf/lecturas/x.pdf", version: "bbb", textFile: "indice-b.json" };
  const savedDownloads = new Map([["x", { assets: [{ url: pdfUrl("aaa") }] }]]);
  let online = false;
  const pdfEdition = run((await pageBlock("function savedPdfAsset", "function collectionPdf"))
    .replaceAll("import.meta.url", JSON.stringify(BASE)), {
    directory: { pdfBase: "./" }, savedDownloads, studyOnline: () => online, nativeLibrary: {}, esc: String,
  }, "return pdfEdition;");
  for (online of [false, true]) {
    for (const page of [1, 2]) {
      const { attributes, file } = pdfEdition(topic, page);
      assert.equal(file, pdfUrl(online ? "bbb" : "aaa") + "#page=" + page);
      assert.equal(attributes.includes("data-older"), !online);
      assert.equal(attributes.includes("indice-b.json"), online);
      assert.equal(attributes.includes(`data-fallback="${pdfUrl("aaa")}"`), online);
    }
  }
  online = false;
  savedDownloads.set("same", { assets: [{ url: pdfUrl("bbb") }] });
  assert.match(pdfEdition(topic).attributes, /data-text-index="\.\/estudio-datos\/indice-b.json"/);
  assert.doesNotMatch(pdfEdition(topic).attributes, /data-older/);
});

test("catálogos y textos del PDF llegan a la página mientras se guardan", async () => {
  const sw = await worker();
  const body = streamed();
  globalThis.fetch = async () => body.response;
  let response, background;
  sw.handlers.fetch({ request: { method: "GET", cache: "default", url: dataUrl(`glosario-${A}.json`) },
    respondWith: promise => { response = promise; }, waitUntil: promise => { background = promise; } });
  const shown = outcome(response);
  body.send("[]");
  await settle();
  assert.ok(shown.value, "no espera a que termine la descarga");
  body.close();
  assert.equal(await shown.value.text(), "[]");
  await background;
});

async function reviewRun(items, { banks = { b1: [], b4: [] }, cases = [], saved = [], online = true } = {}) {
  const review = await pageBlock("const gradable =", "const button =") +
    await pageBlock("// Preguntas de los supuestos guardados", "const recomendarDiagnostico");
  const asked = [];
  let loaded;
  run(review, {
    directory: { blocks: Object.keys(banks).map(id => ({ id })), caseFile: "casos.json" },
    savedDownloads: new Map(saved.map(pack => [pack.id, pack])),
    number: new Intl.NumberFormat("es-ES"), fullBank: () => online,
    loadSession: (mode, load) => { loaded = load(); },
    questions: async blocks => {
      const wanted = blocks ?? Object.keys(banks);
      asked.push(blocks ? blocks.join() : "banco");
      return wanted.flatMap(id => banks[id]);
    },
    json: async file => {
      asked.push(file);
      const pack = saved.find(item => item.file === file);
      if (pack) return pack.data;
      if (cases instanceof Error) throw cases;
      return cases;
    },
    items,
  }, `startReview(items, "Repaso");`);
  const data = await loaded;
  const bankContext = new Map(Object.values(banks).flat().filter(p => p.context).map(p => [p.id, p.context]));
  return { ids: data.rows.map(q => q.id), rows: data.rows, notice: data.notice, pending: data.pending, partial: data.partial, asked, bankContext };
}

const q = id => ({ id, c: 0 });
const tarjeta = (id, block, due = 0) => ({ id, block, doubt: false, card: { due } });

test("Repaso: una clave sin verificar no entra ni vuelve como pendiente desde otro origen", async () => {
  const unknown = { ...q("u"), keyState: "sin_verificar" };
  const rows = Array.from({ length: 50 }, (_, i) => q(`v${i}`));
  const items = [unknown, ...rows].map(p => tarjeta(p.id, "b1"));
  const cases = [{ questions: [q("u")] }];
  const saved = [{ kind: "caso", file: "x", data: { case: { questions: [unknown] } } }];
  for (const options of [{ banks: { b1: [unknown, ...rows] }, cases },
    { banks: { b1: rows }, online: false, cases: TypeError("sin red"), saved }]) {
    const data = await reviewRun(items, options);
    assert.deepEqual(data.ids, rows.map(q => q.id));
    assert.equal(data.pending, undefined);
    assert.match(data.notice, /1 pregunta apartada.*historial/);
  }
});

test("Repaso: las preguntas que solo están en supuestos se cargan de caseFile", async () => {
  const banks = { b1: [q("t1")], b4: [] }, cases = [{ questions: [q("s-c1"), q("s-casos")] }];
  const alone = await reviewRun([tarjeta("s-c1", "c1")], { banks, cases });
  assert.deepEqual([alone.ids, alone.asked, alone.notice], [["s-c1"], ["casos.json"], ""]);
  const mixed = await reviewRun([tarjeta("s-casos", "casos", 2), tarjeta("t1", "b1", 1), tarjeta("s-c1", "b1", 3)], { banks, cases });
  assert.deepEqual(mixed.ids, ["t1", "s-casos", "s-c1"], "mismo orden por vencimiento");
  assert.deepEqual(mixed.asked, ["b1", "casos.json"]);
});

test("Repaso: el banco completo es el último recurso y lo que falta se avisa", async () => {
  const lost = await reviewRun([tarjeta("t1", "b1"), tarjeta("retirada", "b1")], { banks: { b1: [q("t1")], b4: [] } });
  assert.deepEqual([lost.ids, lost.asked], [["t1"], ["b1", "casos.json", "banco"]]);
  assert.equal(lost.notice, "No se ha podido cargar 1 pregunta porque ya no está en esta edición.");
  const many = Array.from({ length: 60 }, (_, i) => q(`t${i}`));
  const limit = await reviewRun(many.map((p, i) => tarjeta(p.id, "b1", i)), { banks: { b1: many } });
  assert.deepEqual([limit.ids.length, limit.asked], [50, ["b1", "casos.json"]]);
});

test("Arranque: Repaso espera el inventario y valida el supuesto local sin pedir el fichero global", async () => {
  const code = await pageBlock("const gradable =", "const button =") +
    await pageBlock("// Preguntas de los supuestos guardados", "const recomendarDiagnostico") +
    await pageBlock("function updateDownloads", "function packNeedsUpdate") +
    "async function boot() {\n" + await pageBlock("  const controlled = navigator.serviceWorker", "  await progress.migrateLegacy()") +
    await pageBlock("  await progress.recoverReviewAnswers", "  await refreshCards();") + "}";
  const items = ["local", "apartada", "ausente"].map(id => tarjeta(id, "casos"));
  const calls = [];
  let release, answers;
  const inventory = new Promise(resolve => { release = resolve; });
  const boot = run(code, {
    directory: bankDirectory(), savedDownloads: new Map(), loadedPacks: false, activeView: undefined, initialDownloads: null,
    enableDownloads: () => true, navigator: { serviceWorker: { controller: {} } },
    downloadCommand: type => { calls.push(type); return inventory; },
    fullBank: () => false, questions: async () => [],
    json: async file => {
      calls.push(file);
      return { case: { questions: [q("local"), { ...q("apartada"), keyState: "sin_verificar" }] } };
    },
    progress: { recoverReviewAnswers: async check => {
      const eligible = await check(items);
      answers = items.map(item => eligible(item.id));
    } },
  }, "return boot();");
  await settleAll();
  assert.deepEqual(calls, ["packs-list"]);
  assert.equal(answers, undefined);
  release({ packs: [{ id: "caso-x", kind: "caso", file: "local.json" }] });
  await boot;
  assert.deepEqual(calls, ["packs-list", "local.json"]);
  assert.deepEqual(answers, [true, false, undefined]);
});

test("Inicio: ni el inventario ni el progreso guiado tardíos cambian la vista o el foco", async () => {
  const code = await pageBlock("function packPractices()", "// Antes un supuesto descargado") +
    await pageBlock("async function home()", "async function continuePractice") +
    await pageBlock("async function go(view)", "function exitSession") +
    await pageBlock("function updateDownloads", "function packNeedsUpdate") +
    await pageBlock("  const controlled = navigator.serviceWorker", "  await progress.migrateLegacy()");
  for (const delay of ["packs-list", "guided", "install"]) for (const view of ["review", "study", "guided"]) {
    let release, focus, html;
    const gate = new Promise(resolve => { release = resolve; });
    const pack = { id: "tema-x", kind: "tema", savedAt: 1 };
    const saved = { packId: pack.id, title: "Tema X", index: 1, savedAt: 2, questionIds: ["a", "b"] };
    const setMain = (name, content) => { focus = name; html = content; };
    const api = run(code, {
      navigator: { serviceWorker: { controller: delay !== "install" } }, enableDownloads: () => true,
      downloadCommand: async type => {
        assert.equal(type, "packs-list");
        if (delay !== "guided") await gate;
        return { packs: [pack] };
      },
      progress: { allGuidedStudies: async () => { if (delay === "guided") await gate; return []; } },
      savedDownloads: new Map(), initialDownloads: null, loadedPacks: false, launchVersion: 0, homeVersion: undefined,
      cards: new Map(), directory: {}, libraryChoice: {}, getProgram() {}, directoryPrograms: () => [],
      closingSoon, withGsiEvent, madridDay: { format: () => "" },
      packPracticeKey: "test", localStorage: { getItem: () => JSON.stringify({ [pack.id]: saved }) },
      savedPractice: () => null, pausedExam: null, siguientePaso: () => ({}), civilDate: { format: () => "" },
      esc: String, get: () => null, setMain, setSesion() {}, offerUpdate() {}, activeView: "home",
      session: null, result: null, guided: {}, lazyForView: { [view]: ["pdfTopics"] },
      ensureLazy: async () => { if (delay === "install") await gate; }, studyScopeForProgram() {}, studyScopePreselect: "",
      pages: { [view]: () => setMain(view, view) },
    }, "return { home, go, inventory };");
    const start = api.home();
    await settleAll();
    const opening = api.go(view);
    if (delay !== "install") await opening;
    release();
    await Promise.all([start, opening, api.inventory]);
    await settleAll();
    assert.equal(focus, view, delay);
    assert.equal(html, view);
    await api.home();
    assert.match(html, /Continuar \(pregunta 2\)/);
  }
});

test("Repaso sin caseFile: supuestos descargados y aviso de conexión", async () => {
  const saved = [{ id: "caso-x", kind: "caso", file: "pack.json", data: { case: { questions: [q("s1")] } } }];
  const result = await reviewRun([tarjeta("s1", "b4", 1), tarjeta("s2", "b4", 2), tarjeta("t1", "b1", 3)],
    { banks: { b1: [q("t1")], b4: [] }, cases: TypeError("sin red"), saved, online: false });
  assert.deepEqual(result.ids, ["s1", "t1"]);
  assert.equal(result.partial, true);
  assert.equal(result.notice, "No se ha podido cargar 1 pregunta: comprueba la conexión.");
});


test("Repaso: cada pregunta de supuesto llega con su enunciado, sin cruzarlos ni duplicarlo", async () => {
  const cases = [
    { id: "uno", context: "Código 1", questions: [q("s1"), q("banco-sin"), q("banco-con")] },
    { id: "dos", context: "Tabla 2", questions: [q("s2"), { ...q("propio"), context: "Figura" },
      { ...q("repetido"), context: "Tabla 2" }] },
  ];
  const banks = { b1: [q("banco-sin"), { ...q("banco-con"), context: "El del banco" }, q("suelta")] };
  const items = ["s1", "banco-sin", "banco-con", "s2", "propio", "repetido", "suelta"].map((id, i) => tarjeta(id, "b1", i));
  const expected = ["Código 1", "Código 1", "El del banco", "Tabla 2", "Tabla 2\n\nFigura", "Tabla 2", undefined];
  const online = await reviewRun(items, { banks, cases });
  assert.deepEqual(online.rows.map(row => row.context), expected);
  assert.equal(online.partial, false);
  const saved = cases.map(item => ({ id: `caso-${item.id}`, kind: "caso", file: item.id, data: { case: item } }));
  const offline = await reviewRun(items, { banks, cases: TypeError("sin red"), saved, online: false });
  assert.deepEqual(offline.rows.map(row => row.context), expected);
  assert.equal(banks.b1[0].context, undefined, "el banco en memoria no se toca");
});

test("Repaso: todos los supuestos publicados llegan con su enunciado, con red y con descargas", async t => {
  const edition = await publicEdition();
  if (!edition) return t.skip("Sin edición pública local");
  const { directory, blocks, load } = edition;
  const cases = await load(directory.caseFile);
  const bank = Object.fromEntries(blocks);
  const saved = cases.map(item => ({ id: `caso-${item.id}`, kind: "caso", file: item.id, data: { case: item } }));
  let checked = 0;
  for (const item of cases) {
    const rows = item.questions.filter(p => Number.isInteger(p.c));
    const items = rows.map((p, i) => tarjeta(p.id, p.b, i));
    for (const options of [{ banks: bank, cases }, { banks: bank, cases: TypeError("sin red"), saved, online: false }]) {
      const result = await reviewRun(items, options);
      assert.equal(result.rows.length, Math.min(50, rows.length), item.id);
      for (const row of result.rows) {
        // El banco puede guardar su propia versión del enunciado: se respeta.
        const own = result.bankContext.get(row.id);
        assert.equal(row.context, own ?? row.context, row.id);
        if (!own && item.context) assert.ok(row.context?.includes(item.context), row.id);
        checked++;
      }
    }
  }
  t.diagnostic(`${cases.length} supuestos, ${checked} comprobaciones`);
});

// Guardado de supuestos: un solo avance, con o sin descarga.
async function practicePage(initial = {}, answer = false) {
  const block = await pageBlock("function packPractices()", "async function home()");
  const data = new Map(Object.entries(initial)), asked = [];
  const localStorage = { getItem: key => data.get(key) ?? null,
    setItem: (key, value) => data.set(key, String(value)), removeItem: key => data.delete(key) };
  const api = run(block, {
    localStorage, answerPrints, practiceKey: "practica", packPracticeKey: "packs", casePracticeKey: id => `caso:${id}`,
    askConfirm: async options => { asked.push(options); return answer; },
  }, "return { packPractice, savedCase, savedPractice, savePractice, newerPractice, practiceReplaced, clearSavedPractice, migrateCasePractices, resumeClock, timeLeft };");
  return { ...api, data, asked, localStorage };
}
const casePack = { id: "caso-x", kind: "caso", file: "pack.json" };
const caseSession = (extra = {}) => ({ id: "s", mode: "cases", title: "Supuesto", caseId: "x", index: 6,
  answers: { 0: 1 }, questions: Array.from({ length: 12 }, (_, i) => ({ id: `q${i}` })), ...extra });
const download = { packId: "caso-x", packFile: "pack.json" };

test("Salir y menú: fallo de almacenamiento, reintento, recarga y salida consciente", async t => {
  t.mock.timers.enable({ apis: ["Date"], now: 1_000_000 });
  const code = await pageBlock("async function go(view)", "async function leaveExam");
  for (const failure of ["QuotaExceededError", "SecurityError", "descartar", "repaso"]) {
    const page = await practicePage(), notices = [], opened = [], asked = [];
    const retry = failure === "repaso";
    const s = caseSession({ ...download, packRetry: retry, timed: true, deadline: Date.now() + 60_000 });
    const api = run(code, {
      session: s, busy: false, launchVersion: 0, savePractice: page.savePractice, notify: msg => notices.push(msg),
      askConfirm: async options => { asked.push(options); return failure === "descartar"; },
      setSesion() {}, result: null, lazyForView: {}, activeView: "cases", getProgram() {}, studyScopePreselect: "",
      countdown: null, pages: { downloads: () => opened.push("downloads"), home: () => opened.push("home") },
    }, "return { exitSession, go, current: () => session };");
    const write = page.localStorage.setItem;
    page.localStorage.setItem = () => { throw new DOMException("bloqueado", failure); };
    if (failure === "SecurityError") await api.go("home");
    else await api.exitSession();
    assert.equal(page.data.size, 0);
    assert.ok(!notices.some(msg => msg.includes("guardado")));
    if (retry || failure === "descartar") {
      assert.deepEqual(opened, ["downloads"]);
      if (retry) assert.match(notices[0], /no se puede reanudar/);
      else assert.equal(asked[0].confirmLabel, "Salir sin guardar");
      continue;
    }
    assert.equal(api.current(), s);
    assert.equal(asked.length, 1);
    assert.deepEqual(opened, []);
    page.localStorage.setItem = write;
    t.mock.timers.tick(5000);
    await api.exitSession();
    assert.deepEqual(opened, ["downloads"]);
    assert.match(notices.at(-1), /Supuesto guardado/);
    t.mock.timers.tick(90_000);
    const reload = await practicePage(Object.fromEntries(page.data));
    const saved = reload.savedCase("x");
    assert.deepEqual([saved.index, saved.answers, reload.timeLeft(saved)], [s.index, s.answers, 55_000]);
  }
});

test("supuesto: empezar en línea, descargar, avanzar y borrar la descarga conserva el avance", async () => {
  const page = await practicePage();
  const session = caseSession({ index: 2 });
  page.savePractice(session);
  assert.equal(page.packPractice(casePack).index, 2, "al descargar sigue donde estaba");
  assert.equal(page.packPractice(casePack).packId, "caso-x");
  page.savePractice(Object.assign(session, { index: 6 }, download));
  assert.deepEqual([...page.data.keys()], ["caso:x"], "una sola copia");
  // Sin la descarga, Supuestos lee la misma clave.
  assert.equal(page.savedCase("x").index, 6);
  assert.equal(page.savedCase("x").packId, undefined);
  page.clearSavedPractice(session);
  assert.equal(page.savedCase("x"), null);
  assert.equal(page.packPractice(casePack), null, "al terminar no queda «Continuar»");
});

test("supuesto: la migración se queda con la copia más reciente y aguanta datos rotos", async () => {
  const copy = (index, savedAt) => ({ id: "s", index, savedAt, answers: {}, questionIds: ["a", "b", "c"] });
  const packs = entry => JSON.stringify({ "caso-x": { ...entry, ...download }, "tema-t": copy(1, 5) });
  const migrate = async initial => {
    const page = await practicePage(initial);
    page.migrateCasePractices();
    return page;
  };
  for (const [name, initial, index] of [
    ["solo descarga", { packs: packs(copy(1, 10)) }, 1],
    ["descarga más reciente", { packs: packs(copy(2, 20)), "caso:x": JSON.stringify(copy(0, 10)) }, 2],
    ["en línea más reciente", { packs: packs(copy(2, 10)), "caso:x": JSON.stringify(copy(1, 20)) }, 1],
    ["clave rota", { packs: packs(copy(2, 10)), "caso:x": "{" }, 2],
  ]) {
    const page = await migrate(initial);
    assert.equal(page.savedCase("x").index, index, name);
    assert.deepEqual(Object.keys(JSON.parse(page.data.get("packs"))), ["tema-t"], name);
  }
  const alone = await migrate({ "caso:x": JSON.stringify(copy(1, 1)) });
  assert.equal(alone.savedCase("x").index, 1);
  for (const broken of ["{", "null", '{"caso-x":null}']) {
    const page = await migrate({ packs: broken });
    assert.equal(page.savedCase("x"), null, broken);
  }
});

test("supuesto: la posición, las respuestas y las consultas siguen a su ID al cambiar de edición", async () => {
  const { realignCase } = await import("../app/estudio-recorrido.mjs");
  const saved = { questionIds: ["a", "b", "c"], index: 2, answers: { 0: 0, 1: 2 }, consulted: { 1: true } };
  const rows = (...ids) => ids.map(id => ({ id }));
  const shorter = realignCase(saved, rows("a", "c"));
  assert.equal(shorter.index, 1);
  assert.deepEqual(shorter.answers, { 0: 0 });
  assert.deepEqual(shorter.consulted, {});
  const moved = realignCase(saved, rows("b", "c", "a"));
  assert.equal(moved.index, 1);
  assert.deepEqual(moved.answers, { 0: 2, 2: 0 });
  assert.deepEqual(moved.consulted, { 0: true });
  const changed = [{ id: "x", previousId: "b", previousChoices: [1, 2, 0] }, ...rows("n", "a", "c")];
  const migrated = realignCase(saved, changed);
  assert.equal(migrated.index, 3);
  assert.deepEqual(migrated.answers, { 0: 0, 2: 0 });
  assert.deepEqual(migrated.consulted, { 0: true });
  assert.deepEqual(realignCase(migrated, changed).answers, migrated.answers);
  assert.equal(realignCase({ ...saved, index: 1 }, rows("n", "c", "a")).index, 1);
  assert.equal(realignCase(saved, rows("n")), null);
});

test("reloj: ocultar cinco minutos pausa solo el supuesto, incluso con pagehide y pageshow", async t => {
  t.mock.timers.enable({ apis: ["Date"], now: 1_000_000 });
  const block = await pageBlock("function pauseCaseClock()", "function questionOptions");
  const events = await pageBlock('  window.addEventListener("pagehide", pauseCaseClock)', "  const precalentarPdf");
  for (const mode of ["cases", "exam"]) {
    const page = await practicePage();
    const session = caseSession({ mode, timed: mode === "cases", deadline: Date.now() + 60_000, duration: 1 });
    let finished = 0, tick;
    const document = Object.assign(new EventTarget(), { hidden: false }), window = new EventTarget();
    run(block + events, {
      document, window, session, get: () => null, busy: false, savePractice: page.savePractice,
      finishSession: () => finished++, setInterval: fn => { tick = fn; }, clearInterval: () => { tick = null; },
    }, "let countdown; startClock();");
    const pending = tick;
    document.hidden = true;
    document.dispatchEvent(new Event("visibilitychange"));
    t.mock.timers.tick(300_000);
    window.dispatchEvent(new Event("pagehide"));
    pending();
    if (mode === "exam") {
      assert.equal(finished, 1);
      continue;
    }
    assert.equal(finished, 0);
    assert.equal(tick, null);
    page.savePractice(session);
    assert.equal(page.savedCase("x").remaining, 60_000);
    document.hidden = false;
    window.dispatchEvent(new Event("pageshow"));
    t.mock.timers.tick(1000);
    document.dispatchEvent(new Event("visibilitychange"));
    assert.equal(session.deadline - Date.now(), 59_000);
    tick();
    assert.equal(finished, 0);
    t.mock.timers.tick(59_000);
    tick();
    assert.equal(finished, 1);
  }
});

test("cronómetro: se guarda lo que queda y se reanuda igual desde Inicio y Supuestos", async t => {
  t.mock.timers.enable({ apis: ["Date"], now: 1_000_000 });
  const page = await practicePage();
  page.savePractice(caseSession({ timed: true, deadline: Date.now() + 23 * 60_000 }));
  t.mock.timers.tick(3_600_000);
  const saved = page.savedCase("x");
  assert.equal(saved.deadline, undefined);
  assert.equal(page.timeLeft(saved), 23 * 60_000);
  // Supuestos usa la clave; Inicio, la misma copia vista como descarga.
  for (const copy of [saved, page.packPractice(casePack)]) {
    assert.deepEqual(await page.resumeClock(copy, 24), { timed: true, deadline: Date.now() + 23 * 60_000 });
  }
  const legacy = { timed: true, savedAt: 5_000, deadline: 65_000 };
  assert.equal(page.timeLeft(legacy), 60_000);
  assert.deepEqual(await page.resumeClock({ timed: false }, 24), { timed: false, deadline: undefined });
  assert.equal(page.asked.length, 0);
});

test("cronómetro agotado: pregunta antes de seguir sin tiempo o reiniciarlo", async t => {
  t.mock.timers.enable({ apis: ["Date"], now: 1_000_000 });
  for (const restart of [false, true]) {
    const page = await practicePage({}, restart);
    for (const copy of [{ timed: true, remaining: 0 }, { timed: true, savedAt: 9, deadline: 3 }]) {
      assert.deepEqual(await page.resumeClock(copy, 24),
        restart ? { timed: true, deadline: Date.now() + 24 * 60_000 } : { timed: false, deadline: undefined });
    }
    assert.equal(page.asked.length, 2);
  }
});

test("Continuar un supuesto desde Inicio: el reloj no llega vencido a la sesión", async () => {
  const block = await pageBlock("const gradable =", "const button =") +
    await pageBlock("// Continúa una tanda guardada", "async function openDownload");
  let session;
  const rows = [{ id: "a", c: 0 }];
  await run(block, {
    prepareSession: async () => {}, realign: () => ({}), renderSession() {}, startClock() {}, notify() {}, clearSavedPractice() {},
    json: async () => ({ rows }), packSourceRows: data => data.rows, checkedPackRows: (_, rows) => rows, packPractice() {}, caseMinutes: () => 10,
    resumeClock: async () => ({ timed: true, deadline: 42 }), read: value => { session = value; },
  }, `let session, launchVersion = 0;
    return startDownloadTest({ file: "x" }, false, { questionIds: ["a"], index: 0, answers: {}, timed: true })
      .then(() => read(session));`);
  assert.equal(session.deadline, 42);
});

// Red del service worker: `hang(url)` devuelve la respuesta colgada o nada.
async function stalledWorker(hang) {
  const sw = await worker();
  const online = globalThis.fetch;
  globalThis.fetch = async (request, init) => hang(keyOf(request), init) ?? online(request, init);
  return { ...sw, online: () => { hang = () => undefined; } };
}
const silent = () => new Promise(() => {});
const lazyManifest = { downloadsFile: `descargas-${A}.json`, blocks: [], pdfBase: "./" };

test("descarga colgada: a los 20 s sin datos falla en español, libera la cola y solo pide lo que falta", async t => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const half = () => { const body = streamed(); body.send("a"); return body.response; };
  for (const [name, target, stall] of [["archivo sin respuesta", pdfUrl("aaa"), silent],
    ["cuerpo detenido", pdfUrl("aaa"), half], ["lector PDF.js", readerUrls[1], silent]]) {
    let signal;
    const sw = await stalledWorker((url, init) => url === target ? (signal = init.signal, stall()) : undefined);
    const state = outcome(sw.save());
    await settle();
    t.mock.timers.tick(19999);
    await settle();
    assert.equal(state.value, undefined, name);
    t.mock.timers.tick(1);
    await settle();
    assert.equal(state.value?.ok, false, name);
    assert.match(state.value.error, /no llegan datos/, name);
    assert.equal(signal.aborted, true, name);
    assert.equal((await sw.record()).partial, true, name);
    sw.online();
    sw.net.calls.length = 0;
    assert.equal((await sw.save()).ok, true, name);
    assert.ok(!sw.net.calls.includes(chunkUrl(A)), name);
  }
});

test("descarga colgada: índice y catálogo tampoco retienen la cola", async t => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  for (const target of [INDEX, dataUrl(lazyManifest.downloadsFile)]) {
    const sw = await stalledWorker(url => url === target ? silent() : undefined);
    sw.net.manifest = lazyManifest;
    const state = outcome(sw.save()), after = outcome(sw.send("packs-list"));
    for (let i = 0; i < 4; i++) {
      await settle();
      t.mock.timers.tick(20000);
    }
    await settle();
    assert.equal(state.value?.ok, false, target);
    assert.equal(after.value?.ok, true, target);
  }
});

test("descarga lenta pero constante: no se corta", async t => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const slow = streamed();
  const sw = await stalledWorker(url => url === pdfUrl("aaa") ? slow.response : undefined);
  const saving = sw.save();
  for (const piece of "abc") {
    await settle();
    t.mock.timers.tick(15000);
    slow.send(piece);
  }
  await settle();
  slow.close();
  const result = await saving;
  assert.equal(result.ok, true, JSON.stringify(result));
});

test("durante una descarga colgada se puede listar y borrar otra sin tocar sus archivos", async t => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const sw = await stalledWorker(url => url === pdfUrl("aaa") ? silent() : undefined);
  const index = sw.store("opofuente-descargas-indice-v1");
  const other = dataUrl(`descarga-y-${B}.json`);
  await sw.store("opofuente-descargas-v1").put(other, new Response("abc"));
  await index.put(dataUrl(".descarga-tema-y"), new Response(JSON.stringify(
    { id: "tema-y", file: "y", assets: [{ url: other, bytes: 3 }] })));
  const state = outcome(sw.save());
  await settle();
  const listed = outcome(sw.send("packs-list"));
  await settle();
  assert.deepEqual(listed.value?.packs.map(pack => pack.id), ["tema-y"]);
  const deleted = outcome(sw.send("packs-delete", { id: "tema-y" }));
  await settle();
  assert.deepEqual(deleted.value?.packs, []);
  assert.deepEqual(sw.content(), [chunkUrl(A), other].sort(), "nada se limpia mientras dura");
  assert.equal(state.value, undefined);
  t.mock.timers.tick(20000);
  await settle();
  assert.equal(state.value?.ok, false);
  await sw.list();
  assert.deepEqual(sw.content(), [chunkUrl(A)], "la siguiente lista libera lo borrado");
});

test("sin red, la raíz e index.html abren la portada y estudio.html con parámetros abre la aplicación instalada", async () => {
  const sw = await worker();
  const online = globalThis.fetch;
  globalThis.fetch = async (request, init) => {
    const url = keyOf(request);
    if (sw.net.offline) throw TypeError("sin red");
    return url === INDEX ? online(request, init) : new Response(url);
  };
  const shell = sw.store("opofuente-estudio-shell-v80");
  shell.add = async request => shell.put(request, await fetch(request));
  shell.addAll = async requests => { for (const request of requests) await shell.add(request); };
  let done;
  sw.handlers.install({ waitUntil: promise => { done = promise; } });
  await done;
  sw.net.offline = true;
  const entries = shell.data.size;
  const open = async (url, mode = "navigate") => {
    let response;
    sw.handlers.fetch({ request: { method: "GET", mode, cache: "default", url }, respondWith: promise => { response = promise; },
      waitUntil() {} });
    return response && (await response).text();
  };
  for (const path of ["", "index.html", "?utm_medium=z"]) {
    assert.equal(await open(BASE + path), BASE + "index.html", path || "raíz");
  }
  for (const path of ["estudio.html", "estudio.html?utm_source=x", "estudio.html?utm_source=y"]) {
    assert.equal(await open(BASE + path), BASE + "estudio.html", path);
  }
  assert.equal(shell.data.size, entries, "ninguna entrada por dirección o parámetro");
  // Un recurso ajeno al armazón sigue sin interceptarse.
  assert.equal(await open(BASE + "otra.html", "cors"), undefined);
});

// Tests descargados por bloque.
const blockRows = () => [
  { id: "vieja", c: 0, vigencia: "historica", year: 2030 }, { id: "sin-clave" }, { id: "dudosa", c: 1, keyState: "sin_verificar" },
  { id: "fuera", c: 1, outsideProgram: true }, { id: "a", c: 0 }, { id: "b", c: 1 },
];
async function packPage(rows, cards = new Map()) {
  const block = await pageBlock("// Continúa una tanda guardada", "async function openDownload");
  const open = await pageBlock("async function openDownload", "const downloadPreferences");
  const filters = await pageBlock("const gradable =", "const button =");
  const { realign } = await import("../app/estudio-recorrido.mjs");
  const out = { loaded: [], notices: [] };
  const api = run(filters + block + open, {
    prepareSession: async () => {}, realign, renderSession() {}, startClock() {}, notify: message => out.notices.push(message), clearSavedPractice() {},
    json: async () => ({ rows }), packRows: data => data.rows, packSourceRows: data => data.rows, checkedPackRows: (_, rows) => rows, packPractice() {},
    studySample: (list, count) => list.slice(0, count), loadSession: async (mode, load) => out.loaded.push(await load()),
    cards, progress: { needsRetry: card => Boolean(card) },
  }, "let session, launchVersion = 0;\nreturn { startDownloadTest, openDownload, session: () => session };");
  return { ...api, ...out };
}

test("bloque descargado: completo, corto y falladas solo con preguntas aptas; las históricas al final", async () => {
  const failed = new Map(blockRows().map(q => [q.id, {}]));
  const page = await packPage(blockRows(), failed);
  const block = { id: "bloque-c1", kind: "bloque", file: "x" };
  await page.startDownloadTest(block, false, null);
  await page.startDownloadTest(block, true, null);
  await page.openDownload(block, "missed");
  const ids = data => data.rows.map(q => q.id);
  assert.deepEqual(ids(page.loaded[0]), ["a", "b", "vieja"]);
  assert.deepEqual(ids(page.loaded[1]), ["a", "b", "vieja"]);
  assert.deepEqual(ids(page.loaded[2]), ["vieja", "a", "b"]);
  // Los temas también excluyen las claves no aptas, pero admiten las de fuera de programa.
  await page.startDownloadTest({ id: "tema-x", kind: "tema", file: "x" }, false, null);
  assert.deepEqual(ids(page.loaded[3]), ["vieja", "fuera", "a", "b"]);
});

test("bloque descargado: al continuar se retiran las no aptas y las respuestas siguen a su pregunta", async () => {
  const page = await packPage(blockRows());
  const questionIds = blockRows().map(q => q.id);
  await page.startDownloadTest({ kind: "bloque", file: "x" }, false,
    { questionIds, index: 3, answers: { 0: 1, 1: 0, 4: 2 } });
  const session = page.session();
  assert.deepEqual(session.questions.map(q => q.id), ["vieja", "a", "b"]);
  assert.deepEqual(byQuestion(session.questions.map(q => q.id), session.answers), { vieja: 1, a: 2 });
  assert.equal(session.questions[session.index].id, "a");
  assert.deepEqual(page.notices, ["Se han retirado 3 preguntas por cambios en el banco o en la verificación de la clave. Continúas con 3."]);
});

// «Ver corrección» de un simulacro guardado.
async function recordPage(row, { banks, online = true } = {}) {
  const block = await pageBlock("// Corrección de un simulacro ya entregado", "async function refreshCards");
  const filters = await pageBlock("const gradable =", "const button =");
  const { examRecord } = await import("../app/estudio-recorrido.mjs");
  const out = { notices: [], asked: [], shown: null };
  const api = run(filters + block, {
    examRecord, prepareSession: async () => {}, fullBank: () => online, notify: message => out.notices.push(message),
    questions: async blocks => {
      out.asked.push(blocks?.join() ?? "banco");
      return Object.assign((blocks ?? Object.keys(banks)).flatMap(id => banks[id] ?? []), !online && { partial: true });
    },
    shown: value => { out.shown = value; }, window: { scrollTo() {} }, number: new Intl.NumberFormat("es-ES"),
  }, "let launchVersion = 0, result;\nconst showResult = () => shown(result);\nreturn { openExamRecord, archivedNotes };");
  await api.openExamRecord(row);
  return { ...out, notes: out.shown ? api.archivedNotes(out.shown) : "" };
}

test("corrección guardada: entera, con una retirada, con cobertura parcial y sin preguntas", async () => {
  const q = id => ({ id, b: "b1", c: 0 });
  const row = { id: "e", title: "Simulacro", date: Date.parse("2026-12-20T10:00:00Z"), correct: 1, wrong: 1, blank: 1,
    ids: ["p", "q", "r"], answers: { 0: 0, 1: 2 }, blocks: ["b1"] };
  const copy = structuredClone(row);
  const full = await recordPage(row, { banks: { b1: [q("r"), q("q"), q("p")] } });
  assert.deepEqual(full.shown.questions.map(item => item.id), ["p", "q", "r"]);
  assert.deepEqual([full.shown.answers, full.shown.summary, full.shown.mode, full.asked], [{ 0: 0, 1: 2 }, copy, "exam", ["b1"]]);
  assert.doesNotMatch(full.notes, /Faltan|ha cambiado/);
  // La clave cambió después: se avisa y la nota guardada no se toca.
  const rekeyed = await recordPage(row, { banks: { b1: [{ ...q("p"), c: 3 }, q("q"), q("r")] } });
  assert.match(rekeyed.notes, /El banco ha cambiado/);
  assert.equal(rekeyed.shown.summary.correct, 1);
  const retired = await recordPage(row, { banks: { b1: [q("q"), q("r")] } });
  assert.deepEqual([retired.shown.answers, retired.shown.missing, retired.asked], [{ 0: 2 }, 1, ["b1", "banco"]]);
  assert.match(retired.notes, /Falta 1 pregunta que ya no está en esta edición/);
  const moved = await recordPage(row, { banks: { b1: [q("p"), q("q")], b2: [q("r")] } });
  assert.equal(moved.shown.missing, 0);
  const partial = await recordPage(row, { banks: { b1: [q("p")] }, online: false });
  assert.deepEqual([partial.shown.questions.length, partial.asked], [1, ["b1"]]);
  assert.match(partial.notes, /No se han podido cargar 2 preguntas: comprueba la conexión/);
  const none = await recordPage(row, { banks: {}, online: false });
  assert.equal(none.shown, null);
  assert.match(none.notices.at(-1), /Sigue guardado/);
  assert.deepEqual(row, copy);
});

test("versión nueva: instalar no desplaza a la activa; entra cuando la página lo pide", async () => {
  const sw = await worker();
  let skipped = 0;
  globalThis.self.skipWaiting = async () => { skipped++; };
  sw.store("opofuente-estudio-shell-v42").data.set("viejo", new Response("x"));
  const shell = sw.store("opofuente-estudio-shell-v80");
  shell.add = async request => shell.put(request, await fetch(request));
  shell.addAll = async requests => { for (const request of requests) await shell.add(request); };
  let done;
  sw.handlers.install({ waitUntil: promise => { done = promise; } });
  await done;
  assert.equal(skipped, 0);
  assert.ok((await caches.keys()).includes("opofuente-estudio-shell-v42"), "la caché anterior sigue");
  sw.handlers.message({ data: { type: "skip-waiting" }, ports: [], waitUntil: promise => { done = promise; } });
  await done;
  assert.equal(skipped, 1);
});

test("Actualizar: avisa de la versión en espera y solo recarga al tomar el control", async t => {
  const { watchUpdate, applyUpdate } = await import("../app/estudio-descargas.mjs?actualizar");
  const events = {}, messages = [];
  const service = { waiting: null, installing: null, addEventListener: (type, fn) => { events[type] = fn; } };
  const original = Object.getOwnPropertyDescriptor(globalThis, "navigator");
  t.after(() => Object.defineProperty(globalThis, "navigator", original));
  Object.defineProperty(globalThis, "navigator", { configurable: true, value: { serviceWorker: {
    register: async () => service, ready: Promise.resolve(service),
    addEventListener: (type, fn) => { events[type] = fn; },
  } } });
  let offers = 0, reloads = 0;
  await watchUpdate(() => offers++);
  assert.equal(offers, 0);
  let state;
  service.installing = { addEventListener: (type, fn) => { state = fn; } };
  events.updatefound();
  service.waiting = { postMessage: message => messages.push(message) };
  state();
  assert.equal(offers, 1);
  await applyUpdate(() => reloads++);
  assert.deepEqual([messages, reloads], [[{ type: "skip-waiting" }], 0]);
  events.controllerchange();
  assert.equal(reloads, 1);
  service.waiting = null;
  await applyUpdate(() => reloads++);
  assert.equal(reloads, 2, "activada desde otra pestaña: solo recarga");
});

// beforeEnd() y move() viven en la página.
async function movePage({ answers, index, mode = "study", total = 4, choice = false, caseId }) {
  const block = await pageBlock("// Fin de una tanda con preguntas en blanco", "async function finishSession");
  const out = { asked: [], finished: 0, rated: 0 };
  const session = { mode, caseId, index, answers, ratings: {}, questions: Array.from({ length: total }, (_, i) => ({ c: 0, id: `q${i}` })) };
  const move = run(block, {
    session, renderSession() {}, clearQuestionPdf() {}, notify() {}, window: { scrollTo() {} },
    rate: async () => { out.rated++; return true; }, progress: { Rating: {} },
    finishSession: () => { out.finished++; },
    askConfirm: async options => { out.asked.push(options); return choice; },
  }, "let busy = false;\nreturn move;");
  const skip = () => move(session.index + 1, { skipAnswered: true, skipping: true });
  const next = () => move(session.index + 1, { skipAnswered: true });
  return { ...out, out, session, skip, next };
}

test("Saltar en la última va a la primera en blanco; solo con la actual, pregunta", async () => {
  for (const caseId of [undefined, "c"]) {
    const page = await movePage({ answers: { 0: 1 }, index: 3, caseId });
    await page.skip();
    assert.deepEqual([page.session.index, page.out.finished, page.out.asked.length], [1, 0, 0]);
  }
  for (const choice of [false, null]) {
    const alone = await movePage({ answers: { 0: 1, 1: 1, 2: 1 }, index: 3, choice });
    await alone.skip();
    assert.deepEqual([alone.session.index, alone.out.finished], [3, 0]);
    assert.match(alone.out.asked[0].title, /Queda 1 sin responder/);
  }
});

test("Terminar con preguntas en blanco pide confirmación y con todo respondido no", async () => {
  const run = async (choice, mode) => {
    const page = await movePage({ answers: { 3: 1 }, index: 3, choice, mode });
    await page.next();
    return [page.session.index, page.out.finished, page.out.rated, page.out.asked[0].title];
  };
  const title = "Quedan 3 sin responder";
  assert.deepEqual(await run(false), [0, 0, 0, title], "volver a la primera");
  assert.deepEqual(await run(null), [3, 0, 0, title], "Escape: se queda donde estaba");
  assert.deepEqual(await run(true), [3, 1, 0, title]);
  assert.deepEqual(await run(null, "review"), [3, 0, 0, title], "Repaso: cancelar no valora");
  assert.deepEqual(await run(true, "review"), [3, 1, 1, title]);
  const full = await movePage({ answers: { 0: 0, 1: 0, 2: 0, 3: 0 }, index: 3 });
  await full.next();
  assert.deepEqual([full.out.finished, full.out.asked.length], [1, 0]);
});

test("Practicar: abre el supuesto cuando Supuestos ha cargado, salvo que se pida otra sección", async () => {
  const block = await pageBlock('    const practice = event.target.closest("[data-archive-practice]");',
    '    const selected = event.target.closest("[data-exam-choice]");');
  for (const elsewhere of [false, true]) {
    const opened = [];
    let release;
    const loading = new Promise(resolve => { release = resolve; });
    const click = new Function("event", "openPractice", "loading", "other",
      `let launchVersion = 0;\nconst go = () => { launchVersion++; return loading; };\n(() => {${block}})();\nif (other) launchVersion++;`);
    click({ target: { closest: () => ({ dataset: { archivePractice: "e" } }) } }, id => opened.push(id), loading, elsewhere);
    assert.deepEqual(opened, [], "no corre a la vez que go()");
    release();
    await settle();
    assert.deepEqual(opened, elsewhere ? [] : ["e"]);
  }
});

test("aviso de versión: solo en Inicio, nunca sobre una sesión", async () => {
  const block = await pageBlock("// La versión nueva se ofrece solo en Inicio", "// Ficheros del índice con hash");
  for (const onHome of [true, false]) {
    const inserted = [], button = {};
    const main = { querySelector: selector => onHome && selector === "div.of-home" ?
      { insertAdjacentHTML: (where, html) => inserted.push(html) } : null };
    run(block, { main, notify() {}, applyUpdate: async () => {}, get: () => inserted.length ? button : null },
      "updateReady = true; offerUpdate(); offerUpdate();");
    assert.equal(inserted.length, onHome ? 1 : 0);
    if (onHome) assert.match(inserted[0], /Hay una versión nueva · Actualizar/);
  }
});

// El formulario de Simulacros vive en la página.
test("simulacro aleatorio: oposición activa preseleccionada, sin fuera de programa y aviso si no llega", async () => {
  const scopes = await pageBlock("function matchesStudyScope", "function studyTopicOptions");
  const setup = await pageBlock('  const form = get("exam-form");\n  const { block, program }', "  form.elements.origin.onchange");
  const select = await pageBlock("const acceptsProposals", "const civilDate") +
    await pageBlock("function answerProof", "function answerBody") +
    await pageBlock("  const loadExamRows = async data => {", '  if (get("exam-resume"))');
  const q = (id, b, t, extra) => ({ id, b, t, proof: "oficial", exam: "e", examOrder: 1, ...extra });
  const bank = [q("tai", "b1", "b1-t01"), q("cyl", "cyl", "cyl-soporte-2026-t01"), q("gsi", "b1", "gsi-2026-t01"),
    q("fuera", "cyl", "cyl-soporte-2026-t01", { outsideProgram: true })];
  const directory = { blocks: [{ id: "b1", name: "B1" }, { id: "cyl", name: "CyL" }], studyIndex: bank.map(p => [p.b, p.t]),
    exams: [{ id: "e", count: bank.length, blocks: ["b1", "cyl"] }] };
  for (const [scope, own, blocks] of [["tai", "tai", ["b1"]], ["cyl", "cyl", ["cyl"]], ["gsi", "gsi", ["b1"]]]) {
    const form = { elements: { block: { value: "", innerHTML: "" }, program: { value: "" }, count: {}, minutes: {} } };
    const loadExamRows = run(scopes + setup + select, {
      get: () => form, getProgram: () => scope, programScope: id => id, directory, questions: async () => bank,
      option: value => `[${value}]`, number: new Intl.NumberFormat("es-ES"), usableForStudy: () => true,
      studySample: (rows, count) => rows.slice(0, count), quotaSample, TAI_QUOTA, GSI_QUOTA, CYL_QUOTA, cylGroup, answeredAt, cards: new Map(),
    }, "return loadExamRows;");
    assert.equal(form.elements.program.value, scope);
    assert.equal(form.elements.block.innerHTML, ["", ...blocks].map(id => `[${id}]`).join(""));
    const data = fields => new Map(Object.entries({ count: "80", program: form.elements.program.value, ...fields }));
    const random = await loadExamRows(data());
    assert.deepEqual(random.rows.map(p => p.id), [own]);
    assert.match(random.notice, /Solo hay 1 preguntas/);
    // TAI reparte por bloques: la única pregunta cubre la cuota de otro y se avisa.
    assert.equal((await loadExamRows(data({ count: "1" }))).notice,
      { tai: "Sin preguntas suficientes de b3: se completa con los demás bloques.",
        gsi: "Sin preguntas suficientes de b2: se completa con los demás bloques." }[scope] ?? "");
    assert.deepEqual((await loadExamRows(data({ program: "" }))).rows.map(p => p.id), ["tai", "cyl", "gsi"]);
    assert.deepEqual((await loadExamRows(data({ origin: "e" }))).rows.map(p => p.id), bank.map(p => p.id), "el oficial, entero");
  }
});

test("Inicio: una descarga antigua no recorta la sesión del supuesto al perder y recuperar la red", async () => {
  const code = await pageBlock("async function continuePractice", "const option = ") +
    await pageBlock("function topicEdition(", "let guided =") +
    await pageBlock("// Continúa una tanda guardada", "async function openDownload");
  const pack = { ...casePack, file: "A" };
  const current = { ...pack, file: "B" };
  const rows = file => (file === "A" ? ["uno", "dos"] : ["dos", "nueva", "uno"]).map(id => ({ id, c: 0 }));
  for (const caseReturn of ["cases", "downloads"]) {
    let page = await practicePage();
    page.savePractice(caseSession({ caseReturn, questions: rows("B"), index: 1, answers: { 0: 1, 1: 2 },
      timed: true, pausedRemaining: 90000 }));
    for (const mode of ["red", "fallo", "avión", "red"]) {
      const before = page.data.get("caso:x");
      page = await practicePage(Object.fromEntries(page.data));
      const calls = [], notices = [], directory = {};
      const api = run(code, {
        directory, savedDownloads: new Map([[pack.id, pack]]), nativeLibrary: {}, studyOnline: () => mode !== "avión",
        newerPractice: page.newerPractice,
        prepareSession: async () => { directory.downloads = [current]; },
        realignCase, reconcileAnswers, resumeClock: page.resumeClock, caseMinutes: () => 10, displayCase: () => "Caso",
        usableForStudy: () => true, startClock() {}, notify: msg => notices.push(msg),
        renderSession: () => page.savePractice(api.session()),
        json: async file => {
          calls.push(file);
          if (file === "B" && mode === "fallo") throw TypeError("sin red");
          return { case: { id: "x", context: file, questions: rows(file) } };
        },
      }, "let session, launchVersion = 0; return { continuePractice, session: () => session };");
      await api.continuePractice(page.packPractice(pack));
      assert.deepEqual(calls, mode === "fallo" ? ["B", "A"] : [mode === "avión" ? "A" : "B"]);
      if (mode === "red") {
        assert.deepEqual(notices, []);
        assert.equal(api.session().context, "B");
        assert.equal(api.session().packFile, undefined);
      } else {
        assert.match(notices[0], /avance se conserva/);
        assert.equal(api.session(), undefined);
        assert.equal(page.data.get("caso:x"), before);
      }
      const saved = page.savedCase("x");
      assert.deepEqual([saved.questionIds[saved.index], saved.answers, saved.caseReturn], ["nueva", { 0: 1, 1: 2 }, caseReturn]);
      assert.ok(saved.timed && saved.remaining > 89000 && saved.remaining <= 90000);
    }
  }
});

test("Supuestos sin red: solo la descarga vigente permite retirar preguntas del avance", async () => {
  const code = await pageBlock("function topicEdition(", "let guided =");
  const pack = { ...casePack, file: "actual" };
  const directory = {};
  const api = run(code, {
    directory, savedDownloads: new Map([[pack.id, pack]]), nativeLibrary: {}, studyOnline: () => false,
    json: async () => ({}), realignCase,
  }, "return { packEdition, loadEdition, caseProgress };");
  const saved = { questionIds: ["a", "b"], index: 1, answers: { 1: 2 } };
  const resume = async () => api.caseProgress(saved, [{ id: "b" }], await api.loadEdition(api.packEdition(pack.id)));
  await assert.rejects(resume(), /avance se conserva/);
  directory.downloads = [{ ...pack }];
  const aligned = await resume();
  assert.deepEqual([aligned.index, aligned.answers], [0, { 0: 2 }]);
});

test("Supuestos: edición vigente, respaldo, avance y vuelta al origen en ambos formatos", async () => {
  const block = await pageBlock("function topicEdition(", "let guided =") +
    await pageBlock("async function prepareCase", "function figureMarkup") +
    await pageBlock("// Continúa una tanda guardada", "// fin de resumeSaved()");
  for (const written of [false, true]) for (const mode of ["red", "fallo", "avión", "descargas"]) {
    const id = written ? "escrito-x" : "caso-x";
    const saved = { id, file: "A" }, current = { id, file: "B" };
    const calls = [], notices = [], back = [];
    const fields = Object.fromEntries(["back-case", "back-case-top", "case-notes", "draft-status",
      "start-case", "case-timer", "open-practice-back", "written-complete"].map(id =>
      [id, { style: {}, isConnected: true, checked: true, value: "borrador", setAttribute() {} }]));
    let html;
    const paint = (_, content) => { html = content; };
    const api = run(block, {
      activeView: "cases", directory: { downloads: [current] }, savedDownloads: new Map([[id, saved]]),
      nativeLibrary: {}, studyOnline: () => mode !== "avión", android: false, loadGlossary() {}, ensureLazy() {},
      json: async file => {
        calls.push(file);
        if (file === "B" && mode === "fallo") throw TypeError("sin red");
        const questions = (file === "A" ? ["uno", "dos"] : ["dos", "uno"]).map(id => ({ id, e: id }));
        return { [written ? "written" : "case"]: { id: "x", context: "texto " + file, questions } };
      },
      progress: { caseDraft: async () => "borrador", storeCaseDraft() {}, allCaseCompletions: async () => ({}) },
      savedCase: () => ({ questionIds: ["uno", "dos"], index: 1, answers: { 0: 2 }, timed: true, remaining: 90000 }),
      realignCase, resumeClock: state => ({ timed: true, deadline: state.remaining + 100 }), timeLeft: s => s.remaining,
      window: { addEventListener() {} }, main: { querySelectorAll: () => [] }, get: id => fields[id],
      displayCase: () => "Caso", heading: String, esc: String, readingText: String, definitions() {}, glossaryDetails() {},
      setMain: paint, setQuestionMain: paint, pdfTopicFor() {}, pdfAvailable: () => false, usableForStudy: () => true,
      caseMinutes: () => 10, button: String, go: view => back.push(view), notify: msg => notices.push(msg),
      renderSession() {}, startClock() {},
    }, "let launchVersion = 0, session; return { prepareCase, openPractice, state: () => session };");
    const fromDownloads = mode === "descargas";
    await (written ? api.openPractice : api.prepareCase)("x", fromDownloads ? saved : undefined);
    const old = mode === "fallo" || mode === "avión";
    assert.deepEqual(calls, mode === "fallo" ? ["B", "A"] : [old ? "A" : "B"]);
    assert.equal(notices.length, Number(old), notices.join());
    if (old) assert.match(notices[0], /edición anterior/);
    assert.match(html, old ? /texto A/ : /texto B/);
    const origin = fromDownloads ? "downloads" : "cases";
    fields[written ? "open-practice-back" : "back-case"].onclick();
    assert.deepEqual(back, [origin]);
    if (!written) {
      assert.match(html, /borrador/);
      await fields["start-case"].onclick();
      const state = api.state();
      assert.deepEqual([state.index, state.answers, state.deadline, state.caseReturn],
        [old ? 1 : 0, old ? { 0: 2 } : { 1: 2 }, 90100, origin]);
    }
  }
});

test("supuesto: cambiar de sección mientras carga gana siempre, sea cual sea la espera", async () => {
  const block = await pageBlock("function topicEdition(", "let guided =") +
    await pageBlock("async function prepareCase", "async function openPractice");
  for (const slow of ["glosario", "catálogo", "ninguna"]) {
    let release;
    const gate = new Promise(resolve => { release = resolve; });
    const out = { fetched: [], notices: [] };
    const api = run(block, {
      loadGlossary: () => slow === "glosario" ? gate : Promise.resolve(),
      ensureLazy: () => slow === "catálogo" ? gate : Promise.resolve(),
      savedDownloads: new Map(), directory: { caseFile: "casos.json" }, activeView: "cases", studyOnline: () => true,
      json: async file => { out.fetched.push(file); return []; }, progress: { caseDraft: async () => "" },
      notify: message => out.notices.push(message),
    }, "let launchVersion = 0;\nreturn { prepareCase, navigate: () => ++launchVersion, version: () => launchVersion };");
    const opening = api.prepareCase("s1");
    const other = slow === "ninguna" ? null : api.navigate();
    release();
    await opening;
    if (other === null) {
      assert.deepEqual(out.fetched, ["casos.json"], "sin interrupción sigue adelante");
      continue;
    }
    assert.equal(api.version(), other, "no cancela la navegación posterior");
    assert.deepEqual([out.fetched, out.notices], [[], []]);
  }
});

// Simulacros sin conexión con el questions() de la página.
async function examPage({ saved = [], choice = true, online = false, broken = false }) {
  const loader = await pageBlock("// Con conexión, con la biblioteca completa", "function shuffle");
  const scopes = await pageBlock("function matchesStudyScope", "function studyTopicOptions");
  const select = await pageBlock("const acceptsProposals", "const civilDate") +
    await pageBlock("function answerProof", "function answerBody") +
    await pageBlock("  const loadExamRows = async data => {", '  if (get("exam-resume"))');
  const q = (id, b, t) => ({ id, b, t, c: 0, proof: "oficial", exam: "pa", examOrder: 1 });
  const bank = { b1: [q("uno", "b1", "b1-t01")], b2: [q("dos", "b2", "b2-t01")], cyl: [q("tres", "cyl", "cyl-soporte-2026-t01")] };
  const packs = saved.map(id => id === "tema" ? { id: "tema-b1-t01", kind: "tema", file: "tema" } :
    { id: `bloque-${id}`, kind: "bloque", file: id });
  const failed = new Set();
  const asked = [];
  const loadExamRows = run(loader + scopes + select, {
    studyOnline: () => online, nativeLibrary: {}, savedDownloads: new Map(packs.map(pack => [pack.id, pack])),
    directory: { blocks: [{ id: "b1", name: "Bloque 1 · Uno", file: "b1" }, { id: "b2", name: "Bloque 2 · Dos", file: "b2" },
      { id: "cyl", name: "Castilla y León", file: "cyl" }], studyIndex: Object.values(bank).flat().map(p => [p.b, p.t]),
      exams: [{ id: "pa", count: 3, blocks: ["b1", "b2", "cyl"] }] },
    json: async file => {
      // El pack vigente usa la misma ruta que el bloque. Falla la primera carga.
      if (broken && bank[file] && !failed.has(file)) { failed.add(file); throw Error("caída"); }
      return file === "tema" ? { rows: bank.b1 } : bank[file];
    },
    blocksForTopics: () => undefined, pdfTopicFor: () => undefined, packRows: data => data.rows ?? data, notify() {},
    askConfirm: async options => { asked.push(options); return choice; }, studySample: (rows, count) => rows.slice(0, count),
    quotaSample, TAI_QUOTA, answeredAt, cards: new Map(), usableForStudy: () => true, number: new Intl.NumberFormat("es-ES"),
  }, "return loadExamRows;");
  return { asked, load: (fields = {}) => loadExamRows(new Map(Object.entries({ count: "80", program: "tai", ...fields }))) };
}

test("simulacro sin conexión: el oficial incompleto no empieza y dice qué bloques faltan", async () => {
  await assert.rejects((await examPage({ saved: ["tema"] })).load({ origin: "pa" }),
    /Conéctate o descarga: Bloque 1, Bloque 2, Castilla y León\./);
  await assert.rejects((await examPage({ saved: ["b1", "b2"] })).load({ origin: "pa" }), /descarga: Castilla y León\./);
  for (const page of [await examPage({ saved: ["b1", "b2", "cyl"] }), await examPage({ online: true, saved: ["tema"] })]) {
    const paper = await page.load({ origin: "pa" });
    assert.deepEqual(paper.rows.map(p => p.id), ["uno", "dos", "tres"]);
    assert.equal(page.asked.length, 0);
  }
  await assert.rejects((await examPage({ online: true, broken: true, saved: ["b1", "b2", "cyl"] })).load({ origin: "pa" }),
    /Comprueba la conexión/);
});

test("simulacro aleatorio sin conexión: solo con confirmación cuando faltan bloques", async () => {
  const no = await examPage({ saved: ["tema"], choice: false });
  assert.deepEqual([(await no.load()).cancelled, no.asked[0].title], [true, "Solo con tus descargas"]);
  const yes = await examPage({ saved: ["tema"] });
  const sample = await yes.load();
  assert.deepEqual([sample.rows.map(p => p.id), sample.partial], [["uno"], true]);
  const covered = await examPage({ saved: ["b1", "b2"] });
  // El sorteo mezcla: importa cuáles salen, no el orden.
  assert.deepEqual((await covered.load()).rows.map(p => p.id).sort(), ["dos", "uno"]);
  assert.equal(covered.asked.length, 0, "TAI no necesita Castilla y León");
});

const tanda = (id, count, answers) => ({ id, mode: "study", title: id, index: 0, answers,
  questions: Array.from({ length: count }, (_, i) => ({ id: `${id}-${i}`, b: "b1" })) });

test("tanda a medias: otra nueva no la sustituye hasta su primera respuesta", async () => {
  const page = await practicePage();
  const answers = Object.fromEntries(Array.from({ length: 40 }, (_, i) => [i, 0]));
  page.savePractice(tanda("larga", 80, answers));
  const before = page.data.get("practica");
  const next = tanda("corta", 15, {});
  page.savePractice(next);
  assert.equal(page.data.get("practica"), before);
  page.clearSavedPractice(next);
  assert.equal(page.data.get("practica"), before, "cerrar la nueva sin responder conserva la anterior");
  page.savePractice({ ...next, answers: { 0: 1 } });
  assert.equal(JSON.parse(page.data.get("practica")).state.id, "corta");
  const empty = await practicePage();
  empty.savePractice(tanda("a", 2, {}));
  empty.savePractice(tanda("b", 2, {}));
  assert.equal(JSON.parse(empty.data.get("practica")).state.id, "b", "sin respuestas no hay nada que proteger");
});

test("tanda a medias: empezar otra pregunta antes; cancelar no toca nada", async () => {
  const block = await pageBlock("// ownStore: la sesión nueva", "// La pantalla bloqueada");
  const practice = await pageBlock("// Con alguna respuesta, perder", "function savePractice");
  const attempt = async (choice, { answers = { 0: 1 }, mode = "study", options } = {}) => {
    const out = { asked: 0, loaded: 0, resumed: 0 };
    const loadSession = run(practice + block, {
      pausedExam: undefined, activeView: "study", pages: { study() {} }, showResult() {},
      savedPractice: () => ({ id: "x", title: "Larga", index: 3, answers }),
      askConfirm: async () => { out.asked++; return choice; }, continuePractice: () => { out.resumed++; },
      setMain() {}, prepareSession: async () => {}, notify() {},
    }, "let launchVersion = 0;\nreturn loadSession;");
    await loadSession(mode, async () => { out.loaded++; return { rows: [] }; }, options);
    return [out.asked, out.loaded, out.resumed];
  };
  assert.deepEqual(await attempt(null), [1, 0, 0], "cancelar");
  assert.deepEqual(await attempt(true), [1, 0, 1], "continuar la anterior");
  assert.deepEqual(await attempt(false), [1, 1, 0], "empezar otra");
  assert.deepEqual(await attempt(null, { answers: {} }), [0, 1, 0]);
  assert.deepEqual(await attempt(null, { options: { ownStore: true } }), [0, 1, 0]);
  assert.deepEqual(await attempt(null, { mode: "review" }), [0, 1, 0]);
});

test("Mi progreso: pendientes y fallos según la oposición; los supuestos aparte", async () => {
  const scopes = await pageBlock("function matchesStudyScope", "function studyTopicOptions");
  const count = await pageBlock("async function countProgramProgress", "// Corrección de un simulacro ya entregado.");
  const { pendingQuestions, questionKey } = await import("../app/estudio-recorrido.mjs");
  const q = (id, b, t) => ({ id, b, t, c: 0 });
  const bank = [q("tai", "b1", "b1-t01"), q("gsi", "b1", "g1-t01"), q("cyl", "c1", "cyl-soporte-2026-t01")];
  const failed = [...bank.map(p => ({ id: p.id, block: p.b })), { id: "caso", block: "casos" }];
  for (const [scope, blocks] of [["tai", ["b1"]], ["gsi", ["b1"]], ["cyl", ["c1"]]]) {
    const slots = {}, asked = [];
    await run(scopes + count, {
      get: id => slots[id] ??= { textContent: "…", hidden: true }, activeView: "progress",
      directory: { blocks: [{ id: "b1" }, { id: "c1" }], studyIndex: bank.map(p => [p.b, p.t]), caseFile: "casos" },
      questions: async wanted => { asked.push(wanted); return bank.filter(p => wanted.includes(p.b)); },
      json: async () => [{ questions: [{ id: "caso" }] }], downloadedCaseQuestions: async () => [],
      inStudyBank: () => true, pendingQuestions, questionKey, cards: new Map(), studyOnline: () => true,
      nativeLibrary: {}, number: new Intl.NumberFormat("es-ES"),
    }, `return countProgramProgress("${scope}", ${JSON.stringify(failed)});`);
    assert.deepEqual(asked, [blocks], scope);
    assert.equal(slots["progress-mistakes"].textContent, "1", scope);
    assert.equal(slots["progress-pending"].textContent, "1 de 1", scope);
    assert.match(slots["progress-case-mistakes"].textContent, /fuera del banco: 1$/);
  }
});

test("dos pestañas: el índice A conserva sus catálogos sin red tras revalidar a B", async () => {
  const sw = await worker();
  const index = hash => ({ pdfTopicsFile: `pdf-catalogo-${hash}.json`, glossaryFile: `glosario-${hash}.json`,
    downloadsFile: `descargas-${hash}.json`, examsFile: `examenes-${hash}.json` });
  const third = index("c".repeat(16));
  const shell = sw.store("opofuente-estudio-shell-v80");
  await shell.put(BASE + "index.html", new Response("portada"));
  await shell.put(BASE + "estudio.html", new Response("app"));
  const tabs = [{ url: BASE }, { url: BASE + "estudio.html" }];
  self.clients.matchAll = async () => tabs;
  const open = () => sw.request(BASE, "default", "navigate");
  sw.net.manifest = { blocks: [], ...index(A) };
  await sw.request(INDEX);
  sw.net.manifest = { blocks: [], ...index(B) };
  assert.deepEqual(await (await sw.request(INDEX)).json(), { blocks: [], ...index(A) });
  sw.net.offline = true;
  assert.deepEqual(await (await sw.request(INDEX)).json(), { blocks: [], ...index(B) });
  for (const name of [...Object.values(index(A)), ...Object.values(index(B))]) {
    assert.deepEqual(await (await sw.request(dataUrl(name))).json(), []);
  }
  sw.net.offline = false;
  sw.net.manifest = { blocks: [], ...third };
  await sw.request(INDEX);
  await sw.request(INDEX); // Otra revalidación idéntica no desplaza B.
  sw.net.offline = true;
  await open();
  assert.ok((await sw.request(dataUrl(index(A).pdfTopicsFile))).ok);
  tabs.length = 0;
  await open();
  await assert.rejects(sw.request(dataUrl(index(A).pdfTopicsFile)), /sin red/);
  for (const name of [...Object.values(index(B)), ...Object.values(third)]) assert.ok((await sw.request(dataUrl(name))).ok);
});

test("sin trabajador: una estructura incorrecta no deja un catálogo vacío en memoria", async () => {
  const block = await pageBlock("const lazyPromises", "// Vistas que necesitan");
  const directory = { examsFile: "e" }, cached = new Map([["e", {}]]);
  const load = run(block, { directory, cached, json: async file => cached.get(file) }, "return loadExams;");
  await assert.rejects(load(), /catálogo/);
  assert.equal(directory.exams, undefined);
  assert.equal(cached.has("e"), false);
  cached.set("e", [{ id: "x", title: "Examen", blocks: [] }]);
  assert.deepEqual(await load(), cached.get("e"));
});

test("Continuar espera al PDF, al glosario y a la procedencia aunque falle otro catálogo", async () => {
  const block = await pageBlock("const lazyPromises", "// Vistas que necesitan") +
    await pageBlock("async function continuePractice", "const option = ") +
    await pageBlock("const acceptsProposals", "const civilDate") +
    await pageBlock("function answerProof", "function answerBody");
  const directory = { examsFile: "e", pdfTopicsFile: "p", glossaryFile: "g", downloadsFile: "d" };
  const q = { id: "a", c: 0, exam: "x", keyState: "cotejada_fuente" };
  let release, shown;
  const gate = new Promise(resolve => { release = resolve; });
  const api = run(block, {
    directory, q, newerPractice: () => null, glossaryLookup: terms => terms, fullBank: () => true, questions: async () => [q], usableForStudy: () => true,
    json: async file => {
      if (file === "d") throw Error("sin red");
      await gate;
      return file === "e" ? [{ id: "x", keyOrigin: "editorial" }] : file === "p" ? [{ id: "p" }] : [["g", "Glosario", "Texto"]];
    },
    notify: assert.fail, resumeSaved: () => { shown = api.state(); },
  }, "let launchVersion = 0, definitions; return { continuePractice, state: () => [answerProof(q), directory.pdfTopics, definitions] };");
  assert.equal(api.state()[0], "Procedencia no disponible");
  const pending = api.continuePractice({ questions: [q] });
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(shown, undefined);
  release();
  await pending;
  assert.deepEqual(shown, ["Respuesta orientativa", [{ id: "p" }], [["g", "Glosario", "Texto"]]]);
});

test("Mi progreso usa el resumen inicial y cuenta cada control una vez", async () => {
  const block = await pageBlock("    const temas = (directory.pdfTopics ?? directory.guidedSummary", "    const fallidas =");
  const temas = [{ id: "x", program: "tai", guided: { sections: 2 } }];
  const estudios = [{ id: "x", read: ["a", "b"], history: Array(2).fill({ kind: "checkpoint", section: "a" }) }];
  for (const directory of [{ guidedSummary: temas }, { pdfTopics: temas }]) {
    assert.deepEqual(run(block, { directory, estudios, programa: "tai" }, "return [leidos, controles];"), [2, 1]);
  }
});

test("convocatoria orientativa: solo claves utilizables y aviso ante una copia incompleta", async () => {
  const block = await pageBlock("const gradable =", "const button =") +
    await pageBlock("const acceptsProposals", "const civilDate") +
    await pageBlock("  const loadExamRows = async data => {", '  if (get("exam-resume"))');
  const exam = { id: "p", count: 2, keyOrigin: "propuesta", blocks: ["b"] };
  const proposal = { exam: "p", c: 1, proof: "propuesta", keyState: "propuesta" };
  const bank = [{ ...proposal, examOrder: 3 }, { ...proposal, keyState: "sin_verificar" },
    { ...proposal, c: null }, { ...proposal, examOrder: 1 }, { ...proposal, exam: "otro" }];
  const select = run(block, { directory: { exams: [exam] }, questions: async () => bank }, "return loadExamRows;");
  const data = new Map([["origin", "p"]]);
  assert.deepEqual((await select(data)).rows.map(q => q.examOrder), [1, 3]);
  bank.shift();
  await assert.rejects(select(data), /incompleto/);
});

// Edición pública local, si existe.
async function publicEdition() {
  const base = new URL("../publicacion/web/estudio-datos/", import.meta.url);
  const load = async name => JSON.parse(await readFile(new URL(name, base), "utf8"));
  const directory = await load("indice.json").catch(error => {
    if (error.code !== "ENOENT") throw error;
  });
  if (!directory) return undefined;
  directory.exams ??= await load(directory.examsFile);
  const blocks = new Map(await Promise.all(directory.blocks.map(async b => [b.id, await load(b.file)])));
  return { directory, blocks, load };
}

test("Una studyKey antigua respeta operadores, contexto y respuesta aunque se reordenen opciones", async () => {
  const sample = run(await pageBlock("function studySample", "const masViews"),
    { questionKey, shuffle: rows => rows }, "return studySample;");
  const a = { id: "a", e: "x & y", o: ["9 10", "9 9"], c: 0, studyKey: "grupo" };
  const twin = { ...a, id: "b", o: ["9 9", "9 10"], c: 1 };
  const other = [{ ...a, id: "c", e: "x && y" }, { ...a, id: "d", c: 1 },
    { ...a, id: "e", context: "y = 0" }, { ...a, id: "f", code: "x++" }];
  const rows = [a, twin, ...other];
  assert.deepEqual(pendingQuestions(rows, rows, new Map([["a", { attempts: 1 }]])), other);
  assert.deepEqual(sample(rows, rows.length), [a, ...other]);
});

test("TAI 2024: el punto inicial perdido en .NET MAUI no separa los modelos con la misma respuesta", () => {
  const a = { exam: "tai-li-2024-modelo-a", e: "¿Qué es .NET MAUI?", studyKey: "grupo",
    o: ["NET MAUI es un marco multiplataforma", "Java"], c: 0 };
  const b = { ...a, exam: "tai-li-2024-modelo-b", o: ["Java.", ".NET MAUI es un marco multiplataforma."], c: 1 };
  assert.equal(questionKey(a), questionKey(b));
  assert.notEqual(questionKey(a), questionKey({ ...b, c: 0 }));
});

test("el selector entrega el recuento publicado con la procedencia de cada clave", async t => {
  const edition = await publicEdition();
  if (!edition) return t.skip("Sin edición pública local");
  const { directory, blocks } = edition;
  const block = await pageBlock("const gradable =", "const button =") +
    await pageBlock("const acceptsProposals", "const civilDate") +
    await pageBlock("function answerProof", "function answerBody") +
    await pageBlock("  const loadExamRows = async data => {", '  if (get("exam-resume"))');
  const { loadExamRows, answerProof, paperTitle } = run(block, {
    directory, questions: async ids => ids.flatMap(id => blocks.get(id)),
  }, "return { loadExamRows, answerProof, paperTitle };");
  let editorial = 0, proposals = 0;
  for (const exam of directory.exams) {
    const { rows } = await loadExamRows(new Map([["origin", exam.id]]));
    assert.equal(rows.length, exam.count, exam.id);
    assert.ok(rows.length && rows.every(q => q.exam === exam.id), exam.id);
    if (exam.keyOrigin === "editorial" || exam.keyCounts?.propuesta) {
      assert.match(paperTitle(exam), /Práctica orientativa/);
      for (const q of rows) assert.equal(answerProof(q), "Respuesta orientativa", q.id);
      if (exam.keyOrigin === "editorial") editorial += rows.length;
      else proposals += rows.length;
    }
    for (const q of rows.filter(q => q.proof === "fuente" && q.keyState === "cotejada_fuente")) {
      assert.doesNotMatch(answerProof(q), /oficial/, q.id);
    }
  }
  t.diagnostic(`${directory.exams.length} convocatorias, ${editorial} editoriales y ${proposals} propuestas`);
});

test("simulacro aleatorio: solo claves oficiales salvo que se pidan orientativas", async () => {
  const block = await pageBlock("const gradable =", "const button =") +
    await pageBlock("const acceptsProposals", "const civilDate") +
    await pageBlock("function answerProof", "function answerBody") +
    await pageBlock("  const loadExamRows = async data => {", '  if (get("exam-resume"))');
  const q = (id, keyState, extra) => ({ id, c: 0, proof: "oficial", keyState, ...extra });
  const bank = [q("def", "definitiva"), q("prov", "provisional"), q("sin-etiqueta", "oficial_sin_etiqueta"),
    q("academia", "definitiva", { collectionAuthor: "haddouche" })];
  const api = run(block, {
    directory: { exams: [], blocks: [{ id: "b", name: "B" }] }, questions: async () => bank,
    scopeBlocks: () => ["b"], studySample: (rows, count) => rows.slice(0, count),
    number: new Intl.NumberFormat("es-ES"),
  }, "return { loadExamRows, examTitle };");
  const official = await api.loadExamRows(new Map([["count", "80"]]));
  assert.deepEqual(official.rows.map(p => p.id), ["def", "prov"]);
  assert.equal(official.notice, "Solo hay 2 preguntas con clave oficial para esta selección.");
  assert.equal(api.examTitle(official), "Simulacro");
  const all = await api.loadExamRows(new Map([["count", "80"], ["orientativas", "on"]]));
  assert.equal(all.rows.length, 4);
  assert.equal(all.notice, "Solo hay 4 preguntas para esta selección.");
  assert.equal(api.examTitle(all), "Simulacro · con orientativas");
});

test("simulacro aleatorio publicado: ninguna candidata oficial se corrige como orientativa", async t => {
  const edition = await publicEdition();
  if (!edition) return t.skip("Sin edición pública local");
  const { directory, blocks } = edition;
  const block = await pageBlock("const gradable =", "const button =") +
    await pageBlock("function matchesStudyScope", "function studyTopicOptions") +
    await pageBlock("const acceptsProposals", "const civilDate") +
    await pageBlock("function answerProof", "function answerBody") +
    await pageBlock("  const loadExamRows = async data => {", '  if (get("exam-resume"))');
  const { loadExamRows, answerProof } = run(block, {
    directory, questions: async ids => ids.flatMap(id => blocks.get(id)),
    studySample: rows => rows, number: new Intl.NumberFormat("es-ES"),
    quotaSample, GSI_QUOTA, TAI_QUOTA, CYL_QUOTA, cylGroup, answeredAt, cards: new Map(),
  }, "return { loadExamRows, answerProof };");
  for (const program of directory.programs) {
    for (const id of blocks.keys()) {
      const { rows } = await loadExamRows(new Map([["block", id], ["program", program.scope], ["count", "80"]]));
      for (const p of rows) assert.notEqual(answerProof(p), "Respuesta orientativa", p.id);
      if (rows.length) t.diagnostic(`${program.scope} ${id}: ${rows.length}`);
    }
  }
});

// Arranque con un simulacro a medias: el final de init() y finishSession() reales.
async function reloadExam(t, { catalogs, expired = false }) {
  const block = await pageBlock("const lazyPromises", "// Vistas que necesitan") +
    await pageBlock("const acceptsProposals", "const civilDate") +
    await pageBlock("function answerProof", "function answerBody") +
    await pageBlock("function startClock", "function questionOptions") +
    await pageBlock("async function finishSession", "function resultGroups") +
    "async function boot() {\n" + await pageBlock("  session = await progress.activeExam();", "  const primaryNav") + "}\n";
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const question = { id: "q", c: 0, exam: "x", keyState: "definitiva" };
  const out = { painted: 0, shown: null, archived: null, notices: [], closed: 0 };
  const exam = { id: "e", mode: "exam", title: "Simulacro", questions: [question], answers: { 0: 0 }, denom: 3,
    deadline: Date.now() + (expired ? -1 : 60_000), duration: 1 };
  const api = run(block, {
    directory: { examsFile: "e" }, glossaryLookup: terms => terms, json: file => catalogs(file), gradable: () => true,
    progress: { activeExam: async () => ({ ...exam }), finishExam: async (s, summary) => { out.archived = summary; } },
    iniciarRutas() {}, renderSession: () => { out.painted++; }, document: { hidden: false }, get: () => null, setInterval: () => 1, clearInterval() {}, home: assert.fail, examSheet: () => ({}),
    refreshCards: async () => {}, clearSavedPractice() {}, savePractice() {},
    notify: message => out.notices.push(message), closeConfirms: () => { out.closed++; },
    window: { scrollTo() {} }, show: () => { out.shown = api.proof(question); }, out,
  }, `let session, result, pausedExam, countdown, busy = false, definitions;
    const showResult = show;
    return { boot, finishSession, proof: answerProof, deadline: () => session.deadline };`);
  await api.boot();
  return { api, out, exam, question };
}
const settleAll = async () => { for (let i = 0; i < 10; i++) await new Promise(resolve => setImmediate(resolve)); };
const paper = [{ id: "x", keyOrigin: "oficial" }];

test("recarga en un simulacro: pinta sin esperar y corrige con la procedencia", async t => {
  let release;
  const gate = new Promise(resolve => { release = resolve; });
  const { api, out, exam } = await reloadExam(t, { catalogs: () => gate.then(() => paper) });
  assert.equal(out.painted, 1, "el examen no espera a los catálogos");
  assert.equal(api.deadline(), exam.deadline);
  const done = api.finishSession();
  await settleAll();
  assert.equal(out.archived, null);
  release();
  await done;
  assert.equal(out.shown, "Plantilla oficial");
  assert.equal(out.archived.correct, 1);
  assert.deepEqual([out.closed, out.notices], [1, []], "entregado a mano: sin aviso de tiempo");
});

test("recarga en un simulacro: un catálogo colgado no impide entregar", async t => {
  const { api, out } = await reloadExam(t, { catalogs: () => new Promise(() => {}) });
  const done = api.finishSession();
  await settleAll();
  assert.equal(out.shown, null);
  t.mock.timers.tick(3000);
  await done;
  assert.equal(out.shown, "Procedencia no disponible");
  assert.equal(out.archived.correct, 1);
});

test("recarga en un simulacro: un catálogo caído entrega sin llamarlo orientativo", async t => {
  const { api, out } = await reloadExam(t, { catalogs: async () => { throw Error("sin red"); } });
  await api.finishSession();
  assert.equal(out.shown, "Procedencia no disponible");
});

test("recarga con el tiempo agotado: se entrega sola y espera a la procedencia", async t => {
  let release;
  const gate = new Promise(resolve => { release = resolve; });
  const { out } = await reloadExam(t, { catalogs: () => gate.then(() => paper), expired: true });
  await settleAll();
  assert.equal(out.shown, null);
  release();
  await settleAll();
  assert.equal(out.shown, "Plantilla oficial");
  assert.equal(out.archived.correct, 1);
  assert.equal(out.closed, 1);
  assert.deepEqual(out.notices, ["Tiempo agotado: simulacro entregado."]);
});

test("simulacro vencido: se fecha en su hora límite; a tiempo, al entregar", async t => {
  const late = await reloadExam(t, { catalogs: async () => paper, expired: true });
  await settleAll();
  assert.equal(late.out.archived.date, late.exam.deadline);
  t.mock.timers.reset();
  const onTime = await reloadExam(t, { catalogs: async () => paper });
  const before = Date.now();
  await onTime.api.finishSession();
  assert.ok(onTime.out.archived.date >= before && onTime.out.archived.date < onTime.exam.deadline);
});

// Reloj real de estudio.mjs con la hora simulada.
async function examClock(t, { duration, warned, elapsed = 0 }) {
  const block = await pageBlock("function startClock", "function questionOptions");
  t.mock.timers.enable({ apis: ["Date"], now: 1_000_000 });
  const out = { notices: [], saved: [], finished: 0 };
  const session = { id: "e", mode: "exam", duration, warned, deadline: Date.now() + (duration - elapsed) * 60_000,
    questions: [{}, {}, {}], answers: { 0: 1 } };
  const scope = { session, busy: false, document: { hidden: false }, get: () => null,
    setInterval: fn => { out.tick = fn; }, clearInterval() {}, notify: message => out.notices.push(message),
    progress: { markExamWarnings: async (id, list) => { out.saved.push([id, [...list]]); } },
    finishSession: () => { out.finished++; } };
  const api = run(block, scope,
    "let countdown; startClock(); return { startClock, state: value => { ({ busy = busy } = value); } };");
  // Avanza segundo a segundo hasta que queden `minutes`.
  const until = minutes => {
    while (session.deadline - Date.now() > minutes * 60_000) { t.mock.timers.tick(1000); out.tick(); }
  };
  return { out, session, until, api, scope };
}
const ten = "Quedan 10 minutos · 2 sin responder.", five = "Quedan 5 minutos · 2 sin responder.";

for (const [duration, expected] of [[100, [ten, five]], [20, [ten, five]], [15, [five]], [5, []], [4, []]]) {
  test(`avisos de tiempo: simulacro de ${duration} minutos, una sola vez`, async t => {
    const { out, until, api } = await examClock(t, { duration });
    assert.deepEqual(out.notices, [], "al empezar no avisa");
    until(1);
    api.startClock(); // Cambiar de pregunta o volver reinicia el reloj.
    assert.deepEqual(out.notices, expected);
    assert.equal(out.saved.length, expected.length);
  });
}

test("avisos de tiempo: al despertar, uno solo con el tiempo real; al recargar, ninguno repetido", async t => {
  const woken = await examClock(t, { duration: 100, elapsed: 89 });
  t.mock.timers.tick(7 * 60_000);
  woken.out.tick();
  assert.deepEqual(woken.out.notices, ["Quedan 4 minutos · 2 sin responder."]);
  assert.deepEqual(woken.out.saved, [["e", [10, 5]]]);
  t.mock.timers.reset();
  const reloaded = await examClock(t, { duration: 100, warned: [10, 5], elapsed: 97 });
  assert.deepEqual(reloaded.out.notices, []);
});

test("avisos de tiempo: oculto u ocupado espera; los supuestos no avisan", async t => {
  const { out, session, until, scope } = await examClock(t, { duration: 100 });
  scope.document.hidden = true;
  until(9);
  assert.deepEqual([out.notices, session.warned], [[], undefined]);
  scope.document.hidden = false;
  out.tick();
  assert.deepEqual(out.notices, ["Quedan 9 minutos · 2 sin responder."]);
  session.mode = "cases";
  session.timed = true;
  until(1);
  assert.equal(out.notices.length, 1);
});

test("simulacro guardado: Inicio distingue el tiempo que queda del agotado", async t => {
  const code = await pageBlock("function packPractices()", "// Antes un supuesto descargado") +
    await pageBlock("const examExpired", "async function continuePractice");
  t.mock.timers.enable({ apis: ["Date"], now: 1_000_000 });
  const show = async left => {
    let html;
    const api = run(code, {
      cards: new Map(), savedDownloads: new Map(), initialDownloads: null, launchVersion: 0, homeVersion: undefined,
      directory: {}, libraryChoice: {}, getProgram() {}, directoryPrograms: () => [],
      packPracticeKey: "test", localStorage: { getItem: () => null }, savedPractice: () => null,
      pausedExam: { id: "e", title: "Simulacro", deadline: Date.now() + left },
      progress: { allGuidedStudies: async () => [] }, siguientePaso: () => ({}), civilDate: { format: () => "" },
      closingSoon, withGsiEvent, madridDay: { format: () => "" }, esc: String, number: new Intl.NumberFormat("es-ES"),
      get: () => null, setMain: (view, content) => { html = content; }, setSesion() {}, offerUpdate() {},
    }, "return { home };");
    await api.home();
    return html;
  };
  const running = await show(14 * 60_000);
  assert.match(running, /Simulacro en curso/);
  assert.match(running, /Quedan 14 min/);
  assert.match(await show(30_000), /Queda 1 min/);
  const late = await show(-3 * 86_400_000);
  assert.match(late, /Tiempo agotado · Ver resultado/);
  assert.doesNotMatch(late, /en curso|Continuar simulacro/);
});

test("arranque: si Inicio falla, se ofrece volver a intentar", async () => {
  const block = await pageBlock("  session = await progress.activeExam();", "  const primaryNav") +
    "\n" + await pageBlock("function abrirRutaInicial(", "function navegarARuta");
  for (const saved of [undefined, { paused: true }]) {
    const failures = [];
    const boot = run(`async function boot() {\n${block.slice(0, block.indexOf("function abrirRutaInicial("))}}\n${block.slice(block.indexOf("function abrirRutaInicial("))}`, {
      progress: { activeExam: async () => saved }, home: async () => { throw Error("fallo al pintar"); },
      iniciarRutas() {}, parsearRuta: () => ({ view: "home", vacia: true, clave: "inicio" }), location: { hash: "" },
      vistaDisponible: () => true, anclaInterna: () => false, irARuta: assert.fail,
      loadFailed: error => failures.push(error.message), session: null, pausedExam: null, rutaClave: "",
    }, "return boot;");
    await boot();
    await settleAll();
    assert.deepEqual(failures, ["fallo al pintar"]);
  }
  assert.match(await pageBlock("function loadFailed", "init().catch(loadFailed);"), /Volver a intentar/);
});

test("app: sin métodos que falten en navegadores aún en uso (Safari 15.4, Chrome 97)", async () => {
  const recent = /\.(toSpliced|toSorted|toReversed|union|intersection|difference|isSubsetOf)\(|\b(Object\.groupBy|Map\.groupBy\(|Array\.fromAsync|Promise\.withResolvers|AbortSignal\.(any|timeout))(?! \?)/g;
  const root = new URL("../app/", import.meta.url);
  const found = [];
  for (const name of (await readdir(root)).filter(name => name.endsWith(".mjs"))) {
    const source = await readFile(new URL(name, root), "utf8");
    // Map.groupBy solo vale tras comprobar que existe.
    for (const [match] of source.replace(/Map\.groupBy \? Map\.groupBy\(/g, "").matchAll(recent)) found.push(`${name}: ${match}`);
  }
  assert.deepEqual(found, []);
});

test("Oficiales recientes: cinco tandas respondidas por bloque sin repetir mientras queden oficiales", async t => {
  const edition = await publicEdition();
  if (!edition) return t.skip("Sin edición pública local");
  const { officialSample, questionKey } = await import("../app/estudio-recorrido.mjs");
  const { inStudyBank, matchesStudyScope, officialKey, answerProof } = run(await pageBlock("const gradable =", "const button =") +
    await pageBlock("const acceptsProposals", "const civilDate") +
    await pageBlock("function answerProof", "function answerBody") +
    await pageBlock("function matchesStudyScope", "function scopeBlocks"), { directory: edition.directory },
    "return { inStudyBank, matchesStudyScope, officialKey, answerProof };");
  const repeating = [];
  for (const scope of ["tai", "gsi", "cyl"]) for (const [block, bank] of edition.blocks) {
    const rows = bank.filter(q => inStudyBank(q) && matchesStudyScope(q.b, q.t, scope));
    if (!rows.length) continue;
    const official = new Set(rows.filter(officialKey).map(questionKey));
    const cards = new Map(), done = new Set();
    for (let round = 1; round <= 5; round++) {
      const fresh = [...official].filter(key => !done.has(key)).length;
      const tanda = officialSample(rows.filter(officialKey), bank, cards, 30);
      const keys = tanda.rows.map(questionKey), where = `${scope} ${block}, tanda ${round}`;
      assert.equal(new Set(keys).size, keys.length, where);
      assert.ok(tanda.rows.every(q => q.proof === "oficial" && answerProof(q) !== "Respuesta orientativa"), where);
      if (official.size < 30) continue;
      assert.equal(tanda.repeated, Math.max(0, keys.length - fresh), where);
      assert.equal(keys.filter(key => done.has(key)).length, tanda.repeated, where);
      if (tanda.repeated && !repeating.includes(`${scope} ${block}`)) repeating.push(`${scope} ${block}`);
      for (const q of tanda.rows) cards.set(q.id, { attempts: 1, updated: round });
      for (const key of keys) done.add(key);
    }
  }
  assert.deepEqual(repeating, ["tai b1", "tai b2", "cyl c1"]);
});

test("Oficiales recientes: años en orden, sorteo dentro del año y repetición por antigüedad", async () => {
  const { officialSample } = await import("../app/estudio-recorrido.mjs");
  const q = (id, year, proof = "oficial") => ({ id, year, proof });
  const bank = [q("v1", 2020), q("n1", 2026), q("n2", 2026), q("n3", 2026), q("x", 2027, "practica")];
  const ids = (cards, count, draw) => {
    const out = officialSample(bank, bank, cards, count, draw);
    return [out.rows.map(row => row.id), out.repeated];
  };
  const order = values => { let i = 0; return () => values[i++]; };
  assert.deepEqual(ids(new Map(), 4, order([0, .3, .2, .1, 0]))[0], ["n3", "n2", "n1", "v1"]);
  assert.deepEqual(ids(new Map(), 5, order([0, .3, .2, .1]))[0], ["n3", "n2", "n1", "v1"], "las no oficiales no rellenan");
  const cards = new Map([["n1", { attempts: 1, updated: 9 }], ["n2", { attempts: 1, updated: 5 }],
    ["n3", { attempts: 0, updated: 0 }]]);
  assert.deepEqual(ids(cards, 4), [["n3", "v1", "n2", "n1"], 2]);
});

test("Oficiales recientes: el botón sortea sin repetir y avisa; el formulario a medida no cambia", async () => {
  const code = await pageBlock("const acceptsProposals", "const civilDate") +
    await pageBlock("function answerProof", "function answerBody") +
    await pageBlock('  // Solo el botón «Oficiales recientes»', '  ensureLazy(["downloads"]).then(() => { if (form.isConnected)') +
    await pageBlock("  form.onsubmit = e => {", "\n}\n\n/* Defecto por programa");
  const { officialSample } = await import("../app/estudio-recorrido.mjs");
  const loads = [], button = { dataset: { preset: "official" }, querySelector: () => null, setAttribute() {} };
  const values = { queue: "all", count: "30", order: "official", presentation: "test" };
  const form = { requestSubmit: () => form.onsubmit({ preventDefault() {} }) };
  const rows = [{ id: "a", proof: "oficial", year: 2026 }, { id: "o", proof: "oficial", year: 2027, exam: "p" },
    { id: "h", proof: "oficial", year: 2027, collectionAuthor: "haddouche" }, { id: "x", proof: "practica", year: 2027 }];
  const custom = [], directory = { topics: [], blocks: [], exams: [{ id: "p", keyOrigin: "editorial" }] };
  const scope = {
    form, document: { querySelectorAll: () => [button] }, cards: new Map([["a", { attempts: 1, updated: 1 }]]),
    queue: {}, size: {}, order: {}, presentation: {}, updateFilters() {}, topic: { value: "t" }, block: { value: "" },
    setTimeout() {}, pool: rows, poolKey: "k", wantedKeyFor: () => "k", wantedFor() {}, topicPackRows() {}, questions() {},
    filtered: list => list, baseRows: list => list, pdfTopicFor() {}, directory,
    officialSample, studySample: (list, count, mode) => (custom.push(mode), []), mixTopics: list => list,
    number: new Intl.NumberFormat("es-ES"), loadSession: (mode, load) => loads.push(load()),
    FormData: class { get(name) { return values[name] ?? null; } },
  };
  run(code, scope, "let studyFilters; document.querySelectorAll()[0].onclick(); form.requestSubmit();");
  const [preset, manual] = await Promise.all(loads);
  assert.deepEqual(preset.rows.map(q => q.id), ["a"]);
  assert.match(preset.notice, /^Solo hay 1 pregunta con clave oficial.*se repiten/);
  assert.equal(manual.notice, "", "el envío manual no hereda el botón");
  assert.deepEqual(custom, ["official"]);
  delete directory.exams;
  loads.length = 0;
  run(code, scope, "let studyFilters; document.querySelectorAll()[0].onclick();");
  await assert.rejects(loads[0], /procedencia de las claves/);
});

test("Temas: sin catálogo de exámenes, la fuente de los ejemplos no rompe la lectura", async () => {
  const view = (await readFile(new URL("../app/estudio-tema-vista.mjs", import.meta.url), "utf8")).replaceAll("\r\n", "\n");
  const block = view.slice(view.indexOf("  function source(q) {"), view.indexOf("  function examples("));
  const read = exams => run(block, { directory: () => ({ exams }), questionSource: q => `${q.f}|${q.sourceUrl}` },
    "return { source, sourceText };");
  for (const exams of [undefined, []]) {
    const { source, sourceText } = read(exams);
    assert.equal(source({ exam: "e1" }), "e1|undefined");
    assert.equal(source({ exam: "e1", f: "Propia", sourceUrl: "u" }), "Propia|u");
    assert.equal(source({}), "");
    assert.equal(sourceText({ exam: "e1" }), "e1");
    assert.equal(sourceText({}), "");
  }
  const { source, sourceText } = read([{ id: "e1", title: "Examen", sourceUrl: "w" }]);
  assert.equal(source({ exam: "e1" }), "Examen|w");
  assert.equal(sourceText({ exam: "e1" }), "Examen");
});

test("Teclado: responder en simulacro y valorar un repaso no dejan el foco en el cuerpo", async () => {
  const bind = await pageBlock("  // Intro o Espacio sobre el propio control", '  if (get("previous")) get("previous").onclick');
  const actions = await pageBlock("async function choose(", "// Fin de una tanda con preguntas en blanco");
  const session = { mode: "exam", deadline: Infinity, index: 0, answers: {}, ratings: {}, questions: [{ id: "a", c: 0 }] };
  const document = { activeElement: null };
  let nodes, pending;
  // Cada pintado crea nodos nuevos y deja el foco en el cuerpo, como innerHTML.
  const paint = () => {
    document.activeElement = null;
    nodes = new Map(['[data-choice="0"]', '[data-choice="1"]', "rating", "clear", "next"].map(id => {
      const node = { id, dataset: { choice: id.includes('"1"') ? "1" : "0", rating: "3" },
        focus: () => { document.activeElement = node; } };
      return [id, node];
    }));
  };
  const wire = run(`function wire() {\n${bind}\n}\n${actions}`, {
    session, document, busy: false, get: id => nodes.get(id),
    main: { querySelector: selector => nodes.get(selector), querySelectorAll: selector =>
      [...nodes.values()].filter(node => selector === "[data-choice]" ? node.id.startsWith("[data-choice") : node.id === "rating") },
    renderSession: () => { paint(); pending(); },
    progress: { storeExam: async () => ({ revision: 1 }), answer: async () => ({}), holdReviewAnswer() {}, dropReviewAnswer() {}, Rating: {} }, cards: new Map(),
    gradable: () => true, notify: assert.fail, finishSession: assert.fail, innerHeight: 800,
  }, "return wire;");
  pending = wire;
  paint();
  wire();
  const press = async (id, { detail = 0, isTrusted = true, focused = true } = {}) => {
    const node = nodes.get(id);
    document.activeElement = focused ? node : null;
    node.onclick({ detail, isTrusted, currentTarget: node });
    await settleAll();
    return document.activeElement?.id ?? null;
  };
  assert.equal(await press('[data-choice="1"]'), '[data-choice="1"]', "Intro o Espacio");
  assert.equal(session.answers[0], 1);
  assert.equal(await press('[data-choice="0"]', { detail: 1 }), null, "ratón");
  assert.equal(await press('[data-choice="1"]', { isTrusted: false }), null, "atajo sobre la opción enfocada");
  assert.equal(await press('[data-choice="0"]', { focused: false }), null, "el foco no estaba en la opción");
  assert.equal(await press("clear"), '[data-choice="0"]', "dejar en blanco enfoca la que estaba marcada");
  assert.equal(session.answers[0], undefined);
  session.mode = "review";
  assert.equal(await press("rating"), "next");
});

test("vista imprimible: cada enunciado una vez y los exámenes oficiales completos", async t => {
  const edition = await publicEdition();
  if (!edition) return t.skip("Sin edición pública local");
  const { directory, blocks } = edition;
  const { printContexts } = await import("../app/estudio-recorrido.mjs");
  const code = await pageBlock("const gradable =", "const button =") +
    await pageBlock("const acceptsProposals", "const civilDate") +
    await pageBlock("function printableView", "function incidentText");
  let html = "";
  const { paperRows, printableView } = run(code, {
    printContexts, notify() {}, setSesion() {}, esc: String, readingText: String, window: {}, android: false,
    heading: (title, detail) => detail, setMain: (view, content) => { html = content; }, get: () => ({}),
  }, "return { paperRows, printableView };");
  const bank = [...blocks.values()].flat();
  const count = pattern => html.match(pattern)?.length ?? 0;
  const check = (rows, printed, name) => {
    const contexts = new Set(rows.slice(0, printed).map(q => q.context?.trim()).filter(Boolean));
    assert.equal(count(/class="print-question"/g), printed, name);
    assert.equal(count(/<tr><th>\d+<\/th>/g), printed, name);
    assert.equal(count(/<span>\d+\. /g), printed, name);
    assert.equal(count(/class="print-context reading"/g), contexts.size, name);
  };
  for (const exam of directory.exams) {
    const rows = paperRows(bank, exam);
    printableView(rows, exam.title, null, { complete: true });
    check(rows, rows.length, exam.id);
    assert.doesNotMatch(html, /se imprimen las primeras/, exam.id);
  }
  const rows = bank.filter(q => Number.isInteger(q.c) && q.o?.length).slice(0, 150);
  printableView(rows, "A medida");
  check(rows, 100, "a medida");
  assert.match(html, /se imprimen las primeras 100/);
});

test("vista imprimible: rango seguido y remisión cuando las preguntas van salteadas", async () => {
  const { printContexts } = await import("../app/estudio-recorrido.mjs");
  const seguidas = printContexts([{ context: "A" }, { context: "A " }, {}]);
  assert.deepEqual([...seguidas.intro], [[0, { title: "Enunciado para las preguntas 1 a 2", text: "A" }]]);
  assert.equal(seguidas.refs.size, 0);
  const salteadas = printContexts([{ context: "A" }, { context: "B" }, { context: "A" }]);
  assert.equal(salteadas.intro.get(0).title, "Enunciado 1, para las preguntas 1 y 3");
  assert.equal(salteadas.intro.get(1).title, "Enunciado para la pregunta 2");
  assert.deepEqual([...salteadas.refs], [[0, "Ver enunciado 1"], [2, "Ver enunciado 1"]]);
});

test("Repaso: con más de 50 se avisa y el resto queda para la tanda siguiente", async () => {
  const many = n => {
    const ids = Array.from({ length: n }, (_, i) => `p${i}`);
    return { banks: { b1: ids.map(q), b4: [] }, items: ids.map((id, i) => tarjeta(id, "b1", i)) };
  };
  for (const n of [0, 50]) {
    const { banks, items } = many(n);
    const small = await reviewRun(items, { banks });
    assert.deepEqual([small.ids.length, small.pending, small.notice], [n, undefined, ""]);
  }
  for (const [n, rest] of [[51, 1], [120, 70]]) {
    const { banks, items } = many(n);
    const first = await reviewRun(items, { banks });
    assert.equal(first.ids.length, 50);
    assert.equal(first.pending.length, rest);
    assert.equal(new Set([...first.ids, ...first.pending]).size, n, "sin repetir");
    assert.equal(first.notice, `Tanda de 50 de ${n}: podrás seguir con el resto al terminar.`);
  }
  const { banks, items } = many(60);
  const lost = await reviewRun([...items, tarjeta("retirada", "b1")], { banks });
  assert.equal(lost.pending.length, 10);
  assert.equal(lost.notice, "Tanda de 50 de 60: podrás seguir con el resto al terminar. " +
    "No se ha podido cargar 1 pregunta porque ya no está en esta edición.");
});

test("Resultados y archivo: el código se conserva íntegro, escapado y accesible por teclado", async () => {
  const code = await pageBlock("const esc =", "const letter =") +
    await pageBlock("function questionCode", "function avisoVigencia") +
    await pageBlock("function resultQuestion", "function printableView");
  const edition = await publicEdition();
  const bank = edition ? [...edition.blocks.values()].flat().filter(q => q.code) : [];
  const questions = [{ code: "a < b && c > d\n</code>" }, {}, ...bank];
  const { examRecord } = await import("../app/estudio-recorrido.mjs");
  const record = examRecord({ ids: bank.map(q => q.id), answers: {} }, bank);
  const empty = () => "";
  let html;
  for (const result of [{ mode: "study", questions, answers: {} }, { mode: "exam", ...record }]) {
    const show = run(code, {
      result, setSesion() {}, clearQuestionPdf() {}, setQuestionMain: (_, text) => { html = text; },
      questionPosition: empty, questionMeta: empty, correctedQuestion: empty, answerBody: empty, button: empty,
      caseContextAction: empty, questionPdfAction: empty, attachTheory() {}, bindMarkers() {}, bindCaseContext() {},
      bindQuestionPdf() {}, revealCorrectionDetails() {}, main: { querySelectorAll: () => [] }, get: () => ({}), showResult() {},
    }, "return resultQuestion;");
    result.questions.forEach((question, i) => {
      show(i);
      if (!question.code) return assert.doesNotMatch(html, /question-extra/);
      const match = html.match(/<pre class="reading-code" tabindex="0"><code>([^<]*)<\/code>/);
      assert.ok(match, question.id);
      assert.equal(match[1].replaceAll("&lt;", "<").replaceAll("&gt;", ">").replaceAll("&quot;", '"')
        .replaceAll("&#39;", "'").replaceAll("&amp;", "&"), question.code);
    });
  }
});

test("Repaso: el resultado ofrece seguir con las pendientes", async () => {
  const block = await pageBlock("function showResult", "function resultQuestion");
  const show = (pending, answers) => {
    const buttons = new Map(), started = [];
    let html = "";
    run(block, {
      result: { mode: "review", title: "Repaso programado", questions: [{ id: "a", c: 0 }], answers, pending,
        summary: { correct: answers[0] === 0 ? 1 : 0, wrong: answers[0] === 1 ? 1 : 0, blank: 0 } },
      cards: new Map([["b", { id: "b" }], ["c", { id: "c" }]]), gradable: () => true, setSesion() {},
      resultGroups: () => [], heading: () => "", esc: text => text, archivedNotes: () => "", metrics: () => "",
      resultSheet: () => "", proposalNote: () => "", score: new Intl.NumberFormat("es-ES"), number: new Intl.NumberFormat("es-ES"),
      button: (label, id, kind = "") => `[${id}|${label}|${kind}]`, setMain: (view, content) => { html = content; },
      get: id => html.includes(`[${id}|`) ? buttons.get(id) ?? buttons.set(id, {}).get(id) : null,
      main: { querySelectorAll: () => [] }, startReview: (items, title) => started.push([items.map(c => c.id), title]),
    }, "showResult();");
    buttons.get("more-review")?.onclick();
    return { html, started };
  };
  const ok = show(["b", "c"], { 0: 0 });
  assert.match(ok.html, /\[more-review\|Seguir con las pendientes \(2\)\|primary\]/);
  assert.deepEqual(ok.started, [[["b", "c"], "Repaso programado"]]);
  const failed = show(["b", "c"], { 0: 1 });
  assert.match(failed.html, /\[first-miss\|.*\[more-review\|Seguir con las pendientes \(2\)\|\]/s);
  assert.equal(failed.started.length, 1);
  assert.doesNotMatch(show(undefined, { 0: 0 }).html, /more-review/);
});

test("Repaso vacío conserva los accesos y recomienda el diagnóstico solo a un usuario nuevo de TAI", async () => {
  const block = await pageBlock("const recomendarDiagnostico", "const displayCase");
  for (const [programa, days, diagnostico] of [
    ["tai-2026", [], true],
    ["tai-2026", ["2026-12-29"], false],
    ["gsi-2026", [], false],
  ]) {
    let html = "";
    const buttons = new Map(), destinations = [];
    await run(block, {
      DIAGNOSTICO_PROGRAMA: "tai-2026", getProgram: () => programa, diagGuardado: () => null,
      cards: new Map(), excludedReviews: new Set(), launchVersion: 0,
      progress: { allStudyDays: async () => days, allCaseCompletions: async () => ({}), needsRetry: () => false },
      setMain: (_, content) => { html = content; }, heading: () => "",
      button: (label, id) => `<button id="${id}">${label}</button>`,
      get: id => html.includes(`id="${id}"`) ? buttons.get(id) ?? buttons.set(id, {}).get(id) : null,
      go: view => destinations.push(view), startQuickCards() {},
    }, "return reviewSetup();");
    assert.equal([...html.matchAll(/Siguiente paso recomendado/g)].length, 1);
    assert.equal(html.includes('data-go="diagnostico"'), diagnostico);
    buttons.get("review-test").onclick();
    buttons.get("review-topics").onclick();
    assert.deepEqual(destinations, ["study", "guided"]);
  }
});

test("Mi progreso: recomendación en vacío y copia de seguridad solo donde funciona", async () => {
  const block = await pageBlock("const recomendarDiagnostico", "async function reviewSetup") +
    await pageBlock("/* Recordatorio discreto", "async function countProgramProgress");
  const paint = async (android, completions = { x: 1 }, programa = "tai-2026", days = [], diagnostico = null) => {
    let html = "";
    const stored = [], nodes = new Map();
    await run(block, {
      android, pausedExam: null, localStorage: { getItem: () => null, setItem: key => stored.push(key) },
      setMain: (view, content) => { html = content; }, heading: () => "", activeView: "progress", cards: new Map(),
      progress: { allExams: async () => [], allCaseCompletions: async () => completions,
        allGuidedStudies: async () => [], allStudyDays: async () => days, needsRetry: () => false },
      directory: { cases: [{ id: "x" }], openCases: [], pdfTopics: [] }, getProgram: () => programa,
      DIAGNOSTICO_PROGRAMA: "tai-2026", diagGuardado: () => diagnostico,
      programShort: () => "TAI", directoryPrograms: () => [], option: () => "", esc: text => text,
      number: new Intl.NumberFormat("es-ES"), metrics: () => "", weekPanel: () => "", studyOnline: () => true,
      nativeLibrary: {}, button: (label, id) => `<button id="${id}">${label}</button>`,
      main: { querySelectorAll: () => [] }, countProgramProgress() {}, programScope: () => "tai",
      notify: message => assert.fail(message),
      get: id => html.includes(`id="${id}"`) ? nodes.get(id) ?? nodes.set(id, {}).get(id) : null,
    }, "return progressView();");
    return { html, nodes, stored };
  };
  const native = await paint(true);
  assert.match(native.html, /no hay copia de seguridad/);
  assert.doesNotMatch(native.html, /id="(export|import|import-file|backup-now|backup-nudge)"/);
  assert.deepEqual(native.stored, []);
  const web = await paint(false);
  assert.match(web.html, /id="backup-now"/);
  assert.equal(typeof web.nodes.get("export").onclick, "function");
  assert.equal(typeof web.nodes.get("import-file").onchange, "function");
  assert.doesNotMatch(web.html, /Siguiente paso recomendado/);

  const first = await paint(false, {});
  assert.match(first.html, /<h2>Siguiente paso recomendado<\/h2>/);
  assert.match(first.html, /data-go="diagnostico"/);
  for (const [programa, days, diagnostico] of [
    ["gsi-2026", [], null],
    ["tai-2026", ["2026-12-29"], null],
    ["tai-2026", [], { intento: 1 }],
  ]) {
    const empty = await paint(false, {}, programa, days, diagnostico);
    assert.doesNotMatch(empty.html, /data-go="diagnostico"/);
    assert.match(empty.html, /data-go="guided"/);
    assert.match(empty.html, /data-go="study"/);
  }
});

test("tiempo agotado: la confirmación abierta se cierra desde fuera y resuelve null una sola vez", async () => {
  const block = await pageBlock("function askConfirm", "function renderSession");
  const dialogs = [];
  const createElement = () => {
    const dialog = Object.assign(new EventTarget(), {
      open: false, returnValue: "", setAttribute() {}, querySelector: () => null,
      showModal() { dialog.open = true; },
      // Como en el navegador: close() sin valor conserva returnValue y avisa después.
      close(value) {
        if (!dialog.open) return;
        dialog.open = false;
        if (value !== undefined) dialog.returnValue = value;
        queueMicrotask(() => dialog.dispatchEvent(new Event("close")));
      },
      remove() { dialogs.splice(dialogs.indexOf(dialog), 1); },
    });
    return dialog;
  };
  const document = { createElement, body: { append: dialog => dialogs.push(dialog) },
    querySelectorAll: selector => selector === "dialog.confirm-dialog[open]" ?
      dialogs.filter(d => d.open && d.className.split(" ").includes("confirm-dialog")) : [] };
  const { askConfirm, closeConfirms } = run(block, { document, esc: String }, "return { askConfirm, closeConfirms };");
  const results = [];
  const asked = askConfirm({ title: "Entregar simulacro", message: "m" }).then(value => results.push(value));
  closeConfirms();
  assert.equal(dialogs.some(d => d.open), false, "cerrado al instante");
  closeConfirms();
  await asked;
  assert.deepEqual([results, dialogs.length], [[null], 0]);
});

test("Tarjetas rápidas: solo la oposición activa, con 5 vencidas y 10 nuevas", async () => {
  const block = await pageBlock("function matchesStudyScope", "function studyTopicOptions") +
    await pageBlock("function startQuickCards", "// Preguntas de los supuestos guardados");
  const areas = { tai: ["b1", "b1-t1"], cyl: ["cyl", "cyl-soporte-2026-t1"], gsi: ["c1", "gsi-2026-t1"] };
  const bank = Object.entries(areas).flatMap(([name, [b, t]]) =>
    Array.from({ length: 40 }, (_, i) => ({ id: `${name}-${i}`, b, t, x: "explicación" })));
  const studyIndex = Object.values(areas).map(([b, t]) => [b, t]);
  // Vencidas: 20 de cada oposición.
  const cards = new Map(bank.filter(p => Number(p.id.split("-")[1]) < 20).map(p => [p.id, { id: p.id }]));
  let active, loaded, asked;
  const startQuickCards = run(block, {
    directory: { studyIndex }, getProgram: () => active, programScope: id => id, cards,
    progress: { isDue: () => true }, usableForStudy: () => true,
    pendingQuestions: rows => rows.filter(p => !cards.has(p.id)),
    questions: async blocks => { asked = blocks; return bank.filter(p => !blocks || blocks.includes(p.b)); },
    studySample: (rows, count) => rows.slice(0, count), questionKey: p => p.id,
    loadSession: (mode, load) => { loaded = load(); },
  }, "return startQuickCards;");
  for (const [scope, [b]] of Object.entries(areas)) {
    active = scope;
    startQuickCards();
    const { rows } = await loaded;
    assert.deepEqual(asked, [b], scope);
    assert.equal(rows.length, 15, scope);
    assert.ok(rows.every(p => p.id.startsWith(`${scope}-`)), scope);
    assert.equal(rows.filter(p => cards.has(p.id)).length, 5, scope);
  }
});

test("Repaso: elegir anota la respuesta pendiente y valorar la borra", async () => {
  const block = await pageBlock("async function choose(", "// Fin de una tanda con preguntas en blanco");
  const log = [];
  const session = { mode: "review", index: 0, answers: {}, ratings: {}, questions: [{ id: "a", c: 1 }] };
  const { choose, rate } = run(block, {
    session, cards: new Map(), gradable: () => true, get: () => null, notify: assert.fail, finishSession: assert.fail,
    practiceReplaced: () => false, newerPractice: () => null, renderSession() {}, main: { querySelector: () => null }, document: {}, innerHeight: 800,
    progress: { Rating: {}, holdReviewAnswer: (q, correct) => log.push(["anota", q.id, correct]),
      dropReviewAnswer: id => log.push(["borra", id]), answer: async () => { log.push(["guarda"]); return {}; } },
  }, "let busy = false;\nreturn { choose, rate };");
  await choose(1);
  assert.deepEqual(log, [["anota", "a", true]]);
  await rate(3);
  assert.deepEqual(log.slice(1), [["guarda"], ["borra", "a"]]);
});

test("Repaso: los apuntes vistos antes de responder llegan al pendiente y a la valoración", async () => {
  const block = await pageBlock("async function choose(", "// Fin de una tanda con preguntas en blanco");
  for (const [name, consulted, hidden, expected] of [["clic en apuntes", { 0: true }, true, true],
    ["PDF ya abierto", undefined, false, true], ["PDF cerrado", undefined, true, false]]) {
    const log = [], pdf = { hidden };
    const session = { mode: "review", index: 0, answers: {}, ratings: {}, consulted, questions: [{ id: "a", c: 1 }] };
    const { choose, rate } = run(block, {
      session, cards: new Map(), gradable: () => true, get: id => id === "question-pdf" ? pdf : null,
      practiceReplaced: () => false, newerPractice: () => null, notify: assert.fail, finishSession: assert.fail, main: { querySelector: () => null }, document: {}, innerHeight: 800,
      // La corrección puede abrir el PDF sola: eso ya no es consultar.
      renderSession: () => { pdf.hidden = false; },
      progress: { Rating: {}, holdReviewAnswer: (q, correct, assisted) => log.push(assisted), dropReviewAnswer() {},
        answer: async (...args) => { log.push(args[4]); return {}; } },
    }, "let busy = false;\nreturn { choose, rate };");
    await choose(1);
    await rate(4);
    assert.deepEqual(log, [expected, expected], name);
  }
});

test("vista imprimible: una sola preparación y se descarta si se cambia de pantalla", async () => {
  const code = "let launchVersion = 0;\n" + await pageBlock("/* Preparar la hoja", "function printableView");
  const notices = [];
  const { preparePrintable, navigate } = run(code, { notify: text => notices.push(text) },
    "return { preparePrintable, navigate: () => ++launchVersion };");
  for (const away of ["", "navigate", "detach", "fail", "fail-away"]) {
    const button = { textContent: "Vista imprimible", disabled: false, isConnected: true };
    let release, built = 0, printed = 0;
    const gate = new Promise((resolve, reject) => { release = { resolve, reject }; });
    const build = async current => { built++; await gate; if (current()) printed++; };
    const first = preparePrintable(button, build);
    await preparePrintable(button, build);
    assert.deepEqual([built, button.disabled, button.textContent], [1, true, "Preparando…"], away);
    if (away === "navigate" || away === "fail-away") navigate();
    if (away === "detach") button.isConnected = false;
    if (away.startsWith("fail")) release.reject(Error(`caída ${away}`)); else release.resolve();
    await first;
    assert.equal(printed, Number(away === ""), away);
    assert.deepEqual([button.disabled, button.textContent], [false, "Vista imprimible"], away);
  }
  assert.deepEqual(notices, ["caída fail"]);
  assert.match(await readFile(new URL("../app/estudio.mjs", import.meta.url), "utf8"), /printable: "Vista imprimible"/);
});

// Azar fijo (LCG) para sorteos repetibles.
const seeded = (seed = 1) => () => (seed = (seed * 48271) % 2147483647) / 2147483647;
const countBlocks = rows => Object.fromEntries(Object.keys(TAI_QUOTA).map(b => [b, rows.filter(p => p.b === b).length]));

test("simulacro TAI: reparto exacto por bloques, sin repetidas y completando el que no llega", () => {
  const rows = Object.keys(TAI_QUOTA).flatMap(b => Array.from({ length: 60 }, (_, i) => ({ id: `${b}-${i}`, b })));
  rows.push({ id: "gemela", b: "b2", studyKey: "b1-0" });
  const random = seeded();
  for (const [count, expected] of [[15, [4, 2, 5, 4]], [30, [8, 5, 9, 8]], [50, [13, 8, 15, 14]],
    [80, [21, 13, 24, 22]], [100, [26, 16, 30, 28]]]) {
    const drawn = quotaSample(rows, count, TAI_QUOTA, random);
    assert.deepEqual(Object.values(countBlocks(drawn.rows)), expected, String(count));
    assert.equal(new Set(drawn.rows.map(questionKey)).size, count);
    assert.deepEqual(drawn.short, []);
  }
  const scarce = quotaSample(rows.filter(p => p.b !== "b3" || Number(p.id.slice(3)) < 5), 80, TAI_QUOTA, seeded(7));
  assert.deepEqual([scarce.rows.length, countBlocks(scarce.rows).b3, scarce.short], [80, 5, ["b3"]]);
  assert.equal(new Set(scarce.rows.map(p => p.id)).size, 80);
  const tiny = quotaSample(rows.slice(0, 3), 80, TAI_QUOTA, seeded(3));
  assert.equal(tiny.rows.length, 3);
});

test("simulacro TAI publicado: sin supuestos y cada bloque en su cuota, 200 sorteos por cantidad", async t => {
  const edition = await publicEdition();
  if (!edition) return t.skip("Sin edición pública local");
  const { directory, blocks } = edition;
  const block = await pageBlock("const gradable =", "const button =") +
    await pageBlock("function matchesStudyScope", "function studyTopicOptions") +
    await pageBlock("const acceptsProposals", "const civilDate") +
    await pageBlock("function answerProof", "function answerBody") +
    await pageBlock("  const loadExamRows = async data => {", '  if (get("exam-resume"))');
  let pool;
  const { loadExamRows } = run(block, {
    directory, questions: async ids => ids.flatMap(id => blocks.get(id)), scopeBlocks: () => Object.keys(TAI_QUOTA),
    studySample: rows => rows, number: new Intl.NumberFormat("es-ES"), TAI_QUOTA, answeredAt, cards: new Map(),
    quotaSample: (rows, count, weights) => quotaSample(pool = rows, count, weights, () => 0),
  }, "return { loadExamRows };");
  const first = await loadExamRows(new Map([["program", "tai"], ["count", "80"]]));
  assert.equal(first.notice, "");
  assert.ok(pool.every(p => !p.context));
  const unique = [...new Map(pool.map(p => [questionKey(p), p])).values()];
  t.diagnostic(`TAI sin supuestos: ${pool.length} candidatas, ${unique.length} distintas ${JSON.stringify(countBlocks(unique))}`);
  const random = seeded(11);
  for (const count of [15, 30, 50, 80, 100]) {
    const quota = Object.values(countBlocks(quotaSample(pool, count, TAI_QUOTA, random).rows));
    for (let i = 0; i < 200; i++) {
      const drawn = quotaSample(pool, count, TAI_QUOTA, random);
      assert.equal(drawn.rows.length, count);
      assert.equal(new Set(drawn.rows.map(questionKey)).size, count);
      assert.deepEqual(Object.values(countBlocks(drawn.rows)), quota);
      assert.ok(drawn.rows.every(p => !p.context));
    }
    Object.values(TAI_QUOTA).forEach((n, i) => assert.ok(Math.abs(quota[i] - count * n / 80) < 1, `${count}: ${quota}`));
  }
});

test("plazo de inscripción: diez días o menos, por día de Madrid y sin `program` en el índice", async () => {
  const { madridDay } = run(await pageBlock("const civilDate", "const dayLabel"), {}, "return { madridDay };");
  const events = [{ id: "tai-age-2026", start: "2026-11-27", end: "2026-12-29" },
    { id: "cyl-soporte-libre-2025", start: "2026-11-19", end: "2026-12-18" }];
  const zone = process.env.TZ;
  process.env.TZ = "America/Los_Angeles";
  try {
    for (const [day, left] of [[18, null], [19, 10], [28, 1], [29, 0], [30, null]]) {
      for (const time of ["00:00", "23:59"]) {
        const today = madridDay.format(new Date(`2026-12-${day}T${time}:00+01:00`));
        assert.equal(closingSoon(events, "tai-2026", today)?.left ?? null, left, `${day} ${time}`);
      }
    }
  } finally {
    if (zone === undefined) delete process.env.TZ; else process.env.TZ = zone;
  }
  assert.equal(closingSoon(events, "gsi-2026", "2026-12-25"), null);
  assert.equal(closingSoon(events, "cyl-soporte-2026", "2026-12-25"), null);
  assert.equal(closingSoon(events, "cyl-soporte-2026", "2026-12-18").left, 0);
  assert.equal(closingSoon([{ ...events[0], id: "otra", program: "gsi-2026" }], "gsi-2026", "2026-12-25").left, 4);
  assert.equal(closingSoon(events, "tai-2026", "2026-11-26"), null, "sin abrir todavía");
  assert.equal(closingSoon(undefined, "tai-2026", "2026-12-25"), null);
});

test("Inicio: avisa del cierre de la oposición activa y enlaza con Convocatorias", async () => {
  const code = await pageBlock("function packPractices()", "// Antes un supuesto descargado") +
    await pageBlock("async function home()", "async function continuePractice");
  const show = async (program, today) => {
    let html;
    const api = run(code, {
      cards: new Map(), savedDownloads: new Map(), initialDownloads: null, launchVersion: 0, homeVersion: undefined,
      directory: { convocatorias: { events: [{ id: "tai-age-2026", start: "2026-11-27", end: "2026-12-29" }] } },
      libraryChoice: { program }, getProgram() {}, directoryPrograms: () => [], programShort: () => "TAI",
      packPracticeKey: "test", localStorage: { getItem: () => null }, savedPractice: () => null, pausedExam: null,
      progress: { allGuidedStudies: async () => [] }, siguientePaso: () => ({}), civilDate: { format: () => "" },
      closingSoon, withGsiEvent, madridDay: { format: () => today }, dayLabel: () => "29 de diciembre de 2026",
      esc: String, number: new Intl.NumberFormat("es-ES"), get: () => null, setMain: (view, content) => { html = content; },
      setSesion() {}, offerUpdate() {},
    }, "return { home };");
    await api.home();
    return html;
  };
  const html = await show("tai-2026", "2026-12-25");
  assert.match(html, /data-go="agenda"/);
  assert.match(html, /Inscripción TAI: hasta el 29 de diciembre · quedan 4 días/);
  assert.match(html, /Comprueba el plazo oficial/);
  assert.match(await show("tai-2026", "2026-12-28"), /queda 1 día/);
  assert.match(await show("tai-2026", "2026-12-29"), /Inscripción TAI: cierra hoy/);
  assert.doesNotMatch(await show("tai-2026", "2026-12-30"), /Inscripción/);
  assert.match(await show("gsi-2026", "2026-12-25"), /hasta el 29 de diciembre · quedan 4 días/);
  assert.doesNotMatch(await show("cyl-soporte-2026", "2026-12-25"), /Inscripción/);
});

test("GSI: comparte plazo con TAI aunque el índice no la traiga, y manda el índice si la trae", () => {
  const events = [{ id: "tai-age-2026", start: "2026-11-27", end: "2026-12-29" },
    { id: "cyl-soporte-libre-2025", start: "2026-11-19", end: "2026-12-18" }];
  const all = withGsiEvent(events);
  assert.deepEqual(all.map(e => e.id), ["tai-age-2026", "gsi-age-2026", "cyl-soporte-libre-2025"]);
  assert.deepEqual([all[1].places, all[1].start, all[1].end], [400, "2026-11-27", "2026-12-29"]);
  assert.equal(all[1].deadlineSource, undefined);
  assert.equal(all[1].follow, undefined);
  assert.equal(events.length, 2, "no modifica el índice");
  // Safari 15 y Chrome < 110 no tienen toSpliced.
  const { toSpliced } = Array.prototype;
  delete Array.prototype.toSpliced;
  try {
    for (const [input, ids] of [[events, all.map(e => e.id)], [[], ["gsi-age-2026"]],
      [[events[0]], ["tai-age-2026", "gsi-age-2026"]], [[events[1]], ["gsi-age-2026", "cyl-soporte-libre-2025"]]])
      assert.deepEqual(withGsiEvent(input).map(e => e.id), ids);
  } finally {
    if (toSpliced) Object.defineProperty(Array.prototype, "toSpliced", { value: toSpliced, writable: true, configurable: true });
  }
  for (const [day, left] of [[18, null], [19, 10], [28, 1], [29, 0], [30, null]])
    assert.equal(closingSoon(all, "gsi-2026", `2026-12-${day}`)?.left ?? null, left, String(day));
  const own = [{ id: "gsi-age-2026", start: "2026-11-27", end: "2027-01-05" }];
  assert.equal(withGsiEvent(own), own);
  assert.deepEqual(withGsiEvent(undefined).map(e => e.id), ["gsi-age-2026"]);
});

test("Convocatorias: GSI con fechas, plazas e inscripción, sin tarjeta genérica repetida", async () => {
  const code = await pageBlock("const dayLabel", "function examArchive");
  let html;
  run(code, {
    civilDate: { format: date => date.toISOString().slice(0, 10) }, madridDay: { format: () => "2026-12-25" },
    esc: String, number: new Intl.NumberFormat("es-ES"), heading: () => "", withGsiEvent,
    programEntry: () => ({ url: "https://example.test/gsi" }), setMain: (view, content) => { html = content; },
    directory: { convocatorias: { checked: "2026-12-01", events: [], sources: [] } },
  }, "agenda();");
  assert.match(html, /GSI AGE · Ingreso libre/);
  assert.match(html, /<dd>400<\/dd>/);
  assert.match(html, /href="https:\/\/ips\.redsara\.es[^"]*"[^>]*>Inscribirse en IPS/);
  assert.match(html, /BOE-A-2026-24839/);
  assert.doesNotMatch(html, /<h2>GSI 2026<\/h2>/);
});

test("simulacro TAI por bloque: sin preguntas de supuestos y con la cifra real si no llega", async () => {
  const block = await pageBlock("const gradable =", "const button =") +
    await pageBlock("function matchesStudyScope", "function studyTopicOptions") +
    await pageBlock("const acceptsProposals", "const civilDate") +
    await pageBlock("function answerProof", "function answerBody") +
    await pageBlock("  const loadExamRows = async data => {", '  if (get("exam-resume"))');
  const q = (id, context) => ({ id, b: "b3", t: "b3-t01", c: 0, proof: "oficial", keyState: "definitiva", context });
  const bank = [...Array.from({ length: 20 }, (_, i) => q(`s${i}`)),
    ...Array.from({ length: 40 }, (_, i) => q(`caso${i}`, "Enunciado"))];
  const { loadExamRows } = run(block, {
    directory: { exams: [{ id: "p", count: 1 }], blocks: [{ id: "b3", name: "Bloque 3" }], studyIndex: [] },
    questions: async () => bank, scopeBlocks: () => ["b3"], number: new Intl.NumberFormat("es-ES"),
    studySample: assert.fail, quotaSample, GSI_QUOTA, TAI_QUOTA, CYL_QUOTA, cylGroup, answeredAt, cards: new Map(),
  }, "return { loadExamRows };");
  for (const orientativas of ["", "on"]) {
    const data = await loadExamRows(new Map([["program", "tai"], ["block", "b3"], ["count", "50"], ["orientativas", orientativas]]));
    assert.equal(data.rows.length, 20);
    assert.ok(data.rows.every(p => !p.context));
    assert.match(data.notice, /Solo hay 20 preguntas/);
  }
});

test("simulacro TAI publicado por bloque: 200 sorteos por cantidad sin supuestos", async t => {
  const edition = await publicEdition();
  if (!edition) return t.skip("Sin edición pública local");
  const { directory, blocks } = edition;
  const block = await pageBlock("const gradable =", "const button =") +
    await pageBlock("function matchesStudyScope", "function studyTopicOptions") +
    await pageBlock("const acceptsProposals", "const civilDate") +
    await pageBlock("function answerProof", "function answerBody") +
    await pageBlock("  const loadExamRows = async data => {", '  if (get("exam-resume"))');
  let pool;
  const { loadExamRows } = run(block, {
    directory, questions: async ids => ids.flatMap(id => blocks.get(id)), number: new Intl.NumberFormat("es-ES"),
    studySample: assert.fail, TAI_QUOTA, GSI_QUOTA, CYL_QUOTA, cylGroup, answeredAt, cards: new Map(),
    quotaSample: (rows, count, weights) => quotaSample(pool = rows, count, weights, () => 0),
  }, "return { loadExamRows };");
  const random = seeded(17);
  for (const id of Object.keys(TAI_QUOTA)) {
    await loadExamRows(new Map([["program", "tai"], ["block", id], ["count", "80"]]));
    assert.ok(pool.every(p => p.b === id && !p.context), id);
    const size = new Set(pool.map(questionKey)).size;
    t.diagnostic(`${id}: ${size} sin supuestos`);
    for (const count of [15, 30, 50, 80, 100]) {
      for (let i = 0; i < 200; i++) {
        const { rows } = quotaSample(pool, count, { [id]: 1 }, random);
        assert.equal(rows.length, Math.min(count, size));
        assert.ok(rows.every(p => !p.context));
      }
    }
  }
});

test("Revisar luego: se guarda con el simulacro, sobrevive a releerlo y no toca respuestas", async () => {
  const code = await pageBlock("// «Revisar luego» solo vive", "async function rate(");
  const old = { id: "e", mode: "exam", revision: 1, deadline: Infinity, index: 0, answers: { 0: 2 }, questions: [{}, {}] };
  let stored = structuredClone(old), painted = 0, finished = 0;
  const notices = [];
  const open = () => {
    const session = structuredClone(stored);
    const toggle = run(code, {
      session, busy: false, document: { activeElement: null }, main: { querySelector: () => null },
      renderSession: () => { painted++; }, notify: text => notices.push(text), finishSession: () => { finished++; },
      progress: { storeExam: async exam => {
        stored = structuredClone({ ...exam, revision: exam.revision + 1 });
        return stored;
      } },
    }, "return toggleFlag;");
    return { session, toggle };
  };
  let page = open();
  await page.toggle();
  page.session.index = 1;
  await page.toggle();
  assert.deepEqual(stored.flags, { 0: true, 1: true });
  assert.deepEqual(stored.answers, { 0: 2 });
  page = open();
  await page.toggle();
  assert.deepEqual([page.session.flags, stored.flags], [{ 0: true }, { 0: true }]);
  assert.deepEqual([painted, finished, notices], [3, 0, []]);
  page.session.deadline = 0;
  await page.toggle();
  assert.equal(finished, 1, "con el tiempo agotado no se marca: se entrega");
  assert.deepEqual(stored.flags, { 0: true });
});

test("Revisar luego: la entrega pregunta si hay marcadas, aunque no queden en blanco", async () => {
  const code = await pageBlock("    const submitExam = async () => {", '    if (get("submit-exam"))');
  const submit = async (answers, flags) => {
    const asked = [];
    let finished = 0;
    const s = { questions: [{}, {}], answers, flags };
    await run(code, { s, session: s, finishSession: () => { finished++; },
      askConfirm: async options => { asked.push(options.message); return false; } }, "return submitExam;")();
    return [asked, finished];
  };
  const full = { 0: 1, 1: 1 };
  assert.deepEqual(await submit(full, undefined), [[], 1], "simulacro anterior, sin el campo");
  assert.deepEqual(await submit(full, {}), [[], 1]);
  assert.deepEqual(await submit(full, { 0: true, 1: true }), [["2 marcadas para revisar. ¿Entregar el simulacro?"], 0]);
  assert.deepEqual(await submit({ 0: 1 }, { 1: true }),
    [["Quedan 1 preguntas en blanco. 1 marcada para revisar. ¿Entregar el simulacro?"], 0]);
});

test("atajos de una tecla: no responden sobre otros controles y se pueden apagar", async () => {
  const block = await pageBlock("const shortcutsKey", "/* Señal de sesión U4") +
    "function boot() {\n" + await pageBlock("  applyShortcuts(savedShortcuts());", "  session = await progress.activeExam();") + "}\n";
  const stored = new Map();
  const load = () => {
    const clicks = [], attributes = new Set(), box = { addEventListener: (type, fn) => { box.change = fn; } };
    let keydown;
    const target = name => ({ disabled: false, click: () => clicks.push(name) });
    run(block, {
      localStorage: { getItem: key => stored.get(key) ?? null, setItem: (key, value) => stored.set(key, value) },
      document: { addEventListener: (type, fn) => { keydown = fn; }, querySelector: () => null,
        documentElement: { toggleAttribute: (name, on) => on ? attributes.add(name) : attributes.delete(name) } },
      get: id => id === "mas-shortcuts" ? box : target(id), main: { querySelector: selector => target(selector) },
      activeView: "session", requestAnimationFrame() {}, fitExamSheet() {},
    }, "boot();");
    // closest() de un elemento con las etiquetas dadas, dentro de la sesión.
    const press = (key, ...tags) => {
      const before = clicks.length;
      keydown({ key, preventDefault() {}, target: { closest: selector =>
        selector.split(",").some(part => tags.includes(part.trim())) ? {} : null } });
      return clicks.length > before;
    };
    return { press, box, attributes };
  };
  const on = load();
  assert.equal(on.box.checked, true);
  for (const key of ["a", "b", "c", "d", "1", "2", "3", "4"]) {
    for (const tag of ["button", "a", "summary"]) assert.equal(on.press(key, tag), false, `${key} en ${tag}`);
    assert.equal(on.press(key), true, `${key} en el contenido`);
    assert.equal(on.press(key, "button", "[data-choice]"), true, `${key} en una opción`);
  }
  on.box.checked = false;
  on.box.change();
  assert.ok(on.attributes.has("data-sin-atajos"));
  const off = load();
  assert.equal(off.box.checked, false, "se conserva al recargar");
  assert.ok(off.attributes.has("data-sin-atajos"));
  for (const key of ["a", "1", "h", "m", "s", "ArrowRight", "Enter", " "]) assert.equal(off.press(key), false, key);
  const [html, css] = await Promise.all(["estudio.html", "estudio-shell.css"]
    .map(name => readFile(new URL(`../app/${name}`, import.meta.url), "utf8")));
  assert.match(html, /id="mas-shortcuts" checked> Atajos de una tecla/);
  assert.match(css, /html\[data-sin-atajos\] \.session-hints/);
});

test("simulacro TAI: no respondidas primero y después las más antiguas", () => {
  const rows = Object.keys(TAI_QUOTA).flatMap(b => Array.from({ length: TAI_QUOTA[b] * 4 + 3 }, (_, i) => ({ id: `${b}-${i}`, b })));
  const cards = new Map(), random = seeded(5), draws = [];
  let clock = 0;
  for (let run = 0; run < 5; run++) {
    const drawn = quotaSample(rows, 80, TAI_QUOTA, random, answeredAt(rows, cards));
    assert.deepEqual(Object.values(countBlocks(drawn.rows)), Object.values(TAI_QUOTA));
    assert.equal(drawn.repeated, drawn.rows.filter(p => cards.has(p.id)).length);
    for (const p of drawn.rows) cards.set(p.id, { attempts: 1, updated: ++clock });
    draws.push(drawn);
  }
  assert.equal(new Set(draws.slice(0, 4).flatMap(d => d.rows.map(p => p.id))).size, 320);
  assert.deepEqual(draws.map(d => d.repeated), [0, 0, 0, 0, 68]);
  // El quinto: las 3 nuevas de cada bloque y el resto, del primer simulacro en adelante.
  const fifth = new Set(draws[4].rows.map(p => p.id));
  for (const b of Object.keys(TAI_QUOTA)) {
    const seen = draws.slice(0, 4).flatMap(d => d.rows.filter(p => p.b === b));
    for (const p of seen.slice(0, TAI_QUOTA[b] - 3)) assert.ok(fifth.has(p.id), p.id);
  }
});

test("simulacro TAI: una equivalente respondida cuenta como vista y un bloque agotado se repite", () => {
  const rows = [{ id: "a", b: "b1", studyKey: "k" }, { id: "b", b: "b1" }, { id: "c", b: "b2" }];
  const bank = [...rows, { id: "gemela", b: "b1", studyKey: "k" }];
  const answered = answeredAt(bank, new Map([["gemela", { attempts: 1, updated: 1 }], ["c", { attempts: 1, updated: 2 }]]));
  const one = quotaSample(rows, 1, { b1: 1 }, seeded(2), answered);
  assert.deepEqual([one.rows.map(p => p.id), one.repeated], [["b"], 0]);
  const two = quotaSample(rows, 2, { b1: 1, b2: 1 }, seeded(2), answered);
  assert.deepEqual([two.rows.map(p => p.id).sort(), two.repeated, two.short], [["b", "c"], 1, []]);
});

test("simulacro GSI: sin históricas ni discutibles, 19/34/25/22 y aviso de repetidas", async () => {
  const block = await pageBlock("const gradable =", "const button =") +
    await pageBlock("function matchesStudyScope", "function studyTopicOptions") +
    await pageBlock("const acceptsProposals", "const civilDate") +
    await pageBlock("function answerProof", "function answerBody") +
    await pageBlock("  const loadExamRows = async data => {", '  if (get("exam-resume"))');
  const q = (id, b, vigencia) => ({ id, b, t: `g${b[1]}-t01`, c: 0, proof: "oficial", keyState: "definitiva", vigencia });
  const bank = Object.keys(GSI_QUOTA).flatMap(b => [...Array.from({ length: 60 }, (_, i) => q(`${b}-${i}`, b)),
    q(`${b}-h`, b, "historica"), q(`${b}-d`, b, "discrepancia")]);
  const cards = new Map();
  const { loadExamRows } = run(block, {
    directory: { exams: [{ id: "p", count: 1 }], blocks: Object.keys(GSI_QUOTA).map(id => ({ id, name: id })), studyIndex: [] },
    questions: async () => bank, scopeBlocks: () => Object.keys(GSI_QUOTA), number: new Intl.NumberFormat("es-ES"),
    studySample: assert.fail, quotaSample, GSI_QUOTA, TAI_QUOTA, answeredAt, cards,
  }, "return { loadExamRows };");
  const load = fields => loadExamRows(new Map(Object.entries({ program: "gsi", count: "100", ...fields })));
  const full = await load();
  assert.deepEqual(Object.values(countBlocks(full.rows)), [19, 34, 25, 22]);
  assert.ok(full.rows.every(p => !p.vigencia));
  assert.equal(full.notice, "");
  for (const count of [15, 30, 50, 80]) {
    const { rows } = await load({ count: String(count) });
    assert.equal(new Set(rows.map(p => p.id)).size, count);
  }
  const one = await load({ block: "b2" });
  assert.deepEqual([one.rows.length, one.rows.every(p => p.b === "b2" && !p.vigencia)], [60, true]);
  cards.set(one.rows[0].id, { attempts: 1, updated: 1 });
  assert.match((await load({ block: "b2" })).notice, /1 de estas 60 ya la habías respondido\./);
});

test("tanda rápida, mezcla y tarjetas: las históricas solo cuando no quedan otras", async () => {
  const sample = run(await pageBlock("function studySample", "const masViews"),
    { questionKey: p => p.id, shuffle: rows => [...rows].reverse() }, "return studySample;");
  const rows = Array.from({ length: 30 }, (_, i) => ({ id: `q${i}`, t: `t${i % 3}`, year: 2020,
    vigencia: i < 10 ? "historica" : undefined }));
  const old = list => list.filter(p => p.vigencia === "historica").length;
  for (const mode of [false, true, "official", "recent", "topic"]) {
    assert.equal(old(sample(rows, 20, mode)), 0, String(mode));
    assert.equal(old(sample(rows, 25, mode)), 5, String(mode));
    assert.equal(sample(rows.slice(0, 10), 15, mode).length, 10, "solo quedan históricas");
  }
  const mixed = sample(rows, rows.length, true);
  assert.equal(old(mixTopics(mixed, 20)), 0);
  assert.equal(old(mixTopics(mixed, 25)), 5);

  const block = await pageBlock("function startQuickCards", "// Preguntas de los supuestos guardados");
  const cards = async (bank, seen) => {
    let loaded;
    run(block, {
      getProgram: () => "gsi", programScope: id => id, scopeBlocks: () => [], questions: async () => bank,
      usableForStudy: () => true, matchesStudyScope: () => true, cards: new Map(seen.map(id => [id, {}])),
      progress: { isDue: () => true }, pendingQuestions: list => list.filter(p => !seen.includes(p.id)),
      studySample: sample, questionKey: p => p.id, loadSession: (mode, load) => { loaded = load(); },
    }, "return startQuickCards;")();
    return (await loaded).rows;
  };
  const bank = rows.map(p => ({ ...p, x: "explicación" }));
  // Todas las históricas vencidas y 20 vigentes sin ver: ninguna entra.
  assert.equal(old(await cards(bank, bank.slice(0, 10).map(p => p.id))), 0);
  // Vigentes de sobra entre las vencidas y ninguna nueva vigente: tampoco.
  assert.equal(old(await cards(bank, bank.slice(10).map(p => p.id))), 0);
  const scarce = await cards(bank.slice(0, 13), []);
  assert.deepEqual([scarce.length, old(scarce)], [13, 10]);
});

test("vista imprimible: al volver se conserva lo elegido; examen retirado, por defecto", async () => {
  const block = await pageBlock("/* Defecto por programa", "function startQuickCards");
  const programs = [{ id: "tai-2026", scope: "tai", name: "TAI", exam: { questions: 80, minutes: 120, timedQuestions: 100, denom: 3 } }];
  const show = async ajustes => {
    const elements = { block: { value: "" }, program: { value: "" }, origin: { value: "" }, count: { value: "80" },
      minutes: { value: "96" }, denom: { value: "3" }, orientativas: { checked: false } };
    const nodes = new Map([["exam-form", { elements }]]);
    run(block, {
      fallbackPrograms: programs, programEntry: () => programs[0], directoryPrograms: () => programs,
      getProgram: () => "tai-2026", programScope: () => "tai",
      directory: { blocks: [{ id: "b2", name: "B2" }], studyIndex: [], exams: [{ id: "tai-a", title: "A", count: 80 }] },
      pausedExam: null, number: new Intl.NumberFormat("es-ES"), setMain() {}, heading: () => "", option: () => "",
      blockOptions: () => "", keyTag: () => "", esc: text => text, countOptions: () => "", matchesStudyScope: () => true,
      external: () => "", orientativePaper: () => false, examArchive() {},
      get: id => nodes.get(id) ?? (/^exam-(resume|discard|printable)$/.test(id) ? null : nodes.set(id, {}).get(id)),
      ajustes,
    }, "examSetup(ajustes);");
    return { elements, hidden: nodes.get("exam-block")?.hidden };
  };
  const official = { origin: "tai-a", block: "", program: "tai", count: "80", minutes: "75", denom: "4", orientativas: false };
  const back = await show(official);
  assert.deepEqual([back.elements.origin.value, back.elements.minutes.value, back.elements.denom.value, back.hidden],
    ["tai-a", "75", "4", true]);
  const random = await show({ ...official, origin: "", block: "b2", count: "30", orientativas: true });
  const { block: chosen, count, minutes, denom, orientativas } = random.elements;
  assert.deepEqual([chosen.value, count.value, minutes.value, denom.value, orientativas.checked], ["b2", "30", "75", "4", true]);
  const gone = await show({ ...official, origin: "retirado" });
  assert.deepEqual([gone.elements.origin.value, gone.elements.minutes.value], ["", "96"]);
});

test("simulacro GSI publicado: 200 sorteos por cantidad y el oficial intacto", async t => {
  const edition = await publicEdition();
  if (!edition) return t.skip("Sin edición pública local");
  const { directory, blocks } = edition;
  const block = await pageBlock("const gradable =", "const button =") +
    await pageBlock("function matchesStudyScope", "function studyTopicOptions") +
    await pageBlock("const acceptsProposals", "const civilDate") +
    await pageBlock("function answerProof", "function answerBody") +
    await pageBlock("  const loadExamRows = async data => {", '  if (get("exam-resume"))');
  let pool;
  const { loadExamRows } = run(block, {
    directory, questions: async ids => ids.flatMap(id => blocks.get(id)), scopeBlocks: () => Object.keys(GSI_QUOTA),
    studySample: assert.fail, number: new Intl.NumberFormat("es-ES"), GSI_QUOTA, TAI_QUOTA, answeredAt, cards: new Map(),
    quotaSample: (rows, count, weights) => quotaSample(pool = rows, count, weights, () => 0),
  }, "return { loadExamRows };");
  await loadExamRows(new Map([["program", "gsi"], ["count", "100"]]));
  assert.ok(pool.every(p => p.vigencia !== "historica" && p.vigencia !== "discrepancia"));
  const random = seeded(13);
  for (const count of [15, 30, 50, 80, 100]) {
    const quota = Object.values(countBlocks(quotaSample(pool, count, GSI_QUOTA, random).rows));
    if (count === 100) assert.deepEqual(quota, [19, 34, 25, 22]);
    for (let i = 0; i < 200; i++) {
      const drawn = quotaSample(pool, count, GSI_QUOTA, random);
      assert.equal(new Set(drawn.rows.map(questionKey)).size, count);
      assert.deepEqual(Object.values(countBlocks(drawn.rows)), quota);
    }
  }
  const paper = directory.exams.find(e => /GSI libre 2004/.test(`${e.id} ${e.title}`));
  if (paper) assert.equal((await loadExamRows(new Map([["origin", paper.id]]))).rows.length, paper.count);
});

// loadExamRows de la página para Soporte CyL, anotando como respondido cada sorteo.
async function cylExam(context, cards) {
  const block = await pageBlock("const gradable =", "const button =") +
    await pageBlock("function matchesStudyScope", "function studyTopicOptions") +
    await pageBlock("const acceptsProposals", "const civilDate") +
    await pageBlock("function answerProof", "function answerBody") +
    await pageBlock("  const loadExamRows = async data => {", '  if (get("exam-resume"))');
  const { loadExamRows } = run(block, {
    number: new Intl.NumberFormat("es-ES"), studySample: assert.fail, quotaSample, GSI_QUOTA, TAI_QUOTA, CYL_QUOTA,
    cylGroup, answeredAt, cards, ...context,
  }, "return { loadExamRows };");
  let time = 0;
  return async (fields = {}) => {
    const drawn = await loadExamRows(new Map(Object.entries({ program: "cyl", count: "80", ...fields })));
    time++;
    for (const p of drawn.rows) cards.set(p.id, { attempts: 1, updated: time });
    return drawn;
  };
}
const cylCommon = rows => rows.filter(p => cylGroup(p) === "comun").length;
const drawnKeys = draws => draws.flatMap(d => d.rows.map(questionKey));

test("simulacro CyL: 16 comunes y 64 específicas, sin repetir y completando el grupo escaso", async () => {
  const q = (group, i) => ({ id: `${group}-${i}`, b: "cyl", t: `cyl-soporte-2026-${group}-t01`, c: 0,
    proof: "oficial", keyState: "definitiva" });
  const make = (common, own) => [...Array.from({ length: common }, (_, i) => q("comun", i)),
    ...Array.from({ length: own }, (_, i) => q("especifico", i))];
  const context = bank => ({ directory: { exams: [], blocks: [{ id: "cyl", name: "CyL" }], studyIndex: [] },
    questions: async () => bank, scopeBlocks: () => ["cyl"] });
  const load = await cylExam(context(make(100, 400)), new Map());
  const draws = [await load(), await load(), await load()];
  assert.equal(new Set(drawnKeys(draws)).size, 240);
  for (const d of draws) assert.deepEqual([cylCommon(d.rows), d.rows.length, d.notice], [16, 80, ""]);
  for (const [count, common] of [[15, 3], [30, 6], [50, 10], [100, 20]]) {
    const { rows } = await (await cylExam(context(make(100, 400)), new Map()))({ count: String(count) });
    assert.deepEqual([rows.length, cylCommon(rows)], [count, common], String(count));
  }
  const fewCommon = await (await cylExam(context(make(5, 200)), new Map()))();
  assert.deepEqual([fewCommon.rows.length, cylCommon(fewCommon.rows), fewCommon.notice],
    [80, 5, "Sin preguntas suficientes de materias comunes: se completa con las específicas."]);
  const fewOwn = await (await cylExam(context(make(100, 40)), new Map()))();
  assert.deepEqual([fewOwn.rows.length, cylCommon(fewOwn.rows), fewOwn.notice],
    [80, 40, "Sin preguntas suficientes de materias específicas: se completa con las comunes."]);
});

test("simulacro CyL publicado: cinco sorteos encadenados y cifra exacta de repetidas", async t => {
  const edition = await publicEdition();
  if (!edition) return t.skip("Sin edición pública local");
  const { directory, blocks } = edition;
  const load = await cylExam({ directory, questions: async ids => ids.flatMap(id => blocks.get(id)),
    scopeBlocks: () => ["c1", "cyl"] }, new Map());
  const seen = new Set();
  for (let i = 1; i <= 5; i++) {
    const { rows, notice } = await load();
    const repeated = drawnKeys([{ rows }]).filter(key => seen.has(key)).length;
    drawnKeys([{ rows }]).forEach(key => seen.add(key));
    assert.deepEqual([rows.length, cylCommon(rows)], [80, 16], `sorteo ${i}`);
    if (i <= 3) assert.equal(repeated, 0, `sorteo ${i}`);
    assert.equal(Number(/(\d+) de estas 80/.exec(notice)?.[1] ?? 0), repeated, `sorteo ${i}: ${notice}`);
    t.diagnostic(`sorteo ${i}: ${repeated} repetidas`);
  }
});

test("simulacro TAI por bloque: agota las no respondidas antes de repetir", async () => {
  const bank = Array.from({ length: 70 }, (_, i) => ({ id: `q${i}`, b: "b1", t: "b1-t01", c: 0,
    proof: "oficial", keyState: "definitiva" }));
  const load = await cylExam({ directory: { exams: [], blocks: [{ id: "b1", name: "B1" }], studyIndex: [] },
    questions: async () => bank, scopeBlocks: () => ["b1"] }, new Map());
  const fields = { program: "tai", block: "b1", count: "30" };
  const draws = [await load(fields), await load(fields)];
  assert.equal(new Set(drawnKeys(draws)).size, 60);
  const third = await load(fields);
  assert.equal(new Set(drawnKeys([...draws, third])).size, 70);
  assert.match(third.notice, /^20 de estas 30 ya las habías respondido\.$/);
});

test("resultado del simulacro: las preguntas en blanco se pueden añadir a Repaso, también con fallos", async () => {
  const block = await pageBlock("function showResult", "function resultQuestion");
  const show = (mode, known = []) => {
    const control = {}, marked = [], notices = [];
    let html = "";
    const cards = new Map(known.map(id => [id, { id, doubt: true }]));
    run(block, {
      result: { mode, title: "Simulacro", questions: ["a", "b", "c", "d"].map(id => ({ id, c: 0 })),
        answers: { 0: 0, 1: 1 }, summary: { correct: 1, wrong: 1, blank: 2, score: 1, denom: 3 } },
      cards, gradable: () => true, setSesion() {}, resultGroups: () => [], heading: () => "", esc: text => text,
      archivedNotes: () => "", metrics: () => "", resultSheet: () => "", proposalNote: () => "",
      score: new Intl.NumberFormat("es-ES"), number: new Intl.NumberFormat("es-ES"), bindSheet() {},
      button: (label, id) => `[${id}|${label}]`, setMain: (view, content) => { html = content; },
      get: id => id === "doubt-blanks" && html.includes(`id="${id}"`) ? control : null,
      main: { querySelectorAll: () => [] }, notify: text => notices.push(text),
      progress: { markDoubts: async rows => { marked.push(...rows.map(p => p.id)); } }, refreshCards: async () => {},
    }, "showResult();");
    return { html, control, marked, notices };
  };
  const exam = show("exam");
  assert.match(exam.html, /\[first-miss\|/);
  assert.match(exam.html, /id="doubt-blanks">Añadir las 2 en blanco a Repaso</);
  await exam.control.onclick({ currentTarget: exam.control });
  assert.deepEqual([exam.marked, exam.control.disabled, exam.notices],
    [["c", "d"], true, ["2 preguntas añadidas a Repaso."]]);
  const done = show("exam", ["c", "d"]);
  assert.match(done.html, /id="doubt-blanks" disabled>En blanco ya en Repaso</);
  assert.equal(done.control.onclick, undefined);
  assert.doesNotMatch(show("study").html, /doubt-blanks/);
});

test("vista imprimible en Android: sin botón Imprimir", async () => {
  const source = await pageBlock("function printableView", "function incidentText");
  assert.match(source, /\$\{android \? "" : `<button [^`]*id="print-now">/);
  assert.match(source, /if \(get\("print-now"\)\)/);
  assert.match(await readFile(new URL("../app/legal.html", import.meta.url), "utf8"), /Android todavía no permite exportar/);
});

// Inicio con la tanda general, una descarga y un supuesto sin descargar.
async function homeSaved({ standard = null, stored = {}, cases = [{ id: "x" }] }) {
  const code = await pageBlock("function packPractices()", "async function continuePractice");
  let html;
  const resumed = [], button = {};
  const api = run(code, {
    cards: new Map(), savedDownloads: new Map(), initialDownloads: null, launchVersion: 0, homeVersion: undefined,
    directory: { cases }, libraryChoice: {}, getProgram() {}, directoryPrograms: () => [], answerPrints,
    casePracticeKey: id => `caso:${id}`, packPracticeKey: "packs", practiceKey: "practica",
    localStorage: { getItem: key => stored[key] ?? (key === "practica" && standard ? JSON.stringify({ state: standard }) : null) },
    pausedExam: null, progress: { allGuidedStudies: async () => [] }, siguientePaso: () => ({}),
    civilDate: { format: () => "" }, closingSoon, withGsiEvent, madridDay: { format: () => "" }, esc: String,
    number: new Intl.NumberFormat("es-ES"), get: id => id === "resume-practice" ? button : null,
    setMain: (view, content) => { html = content; }, setSesion() {}, offerUpdate() {},
    continuePractice: saved => resumed.push(saved),
  }, "return { home };");
  await api.home();
  button.onclick?.();
  return { html, saved: resumed[0] };
}

test("Inicio: ofrece el supuesto a medias sin descargar y elige la práctica más reciente", async () => {
  const supuesto = savedAt => JSON.stringify({ id: "s", mode: "cases", title: "Supuesto sin descargar", index: 2,
    answers: { 0: 1, 1: 0 }, questionIds: ["a", "b", "c"], savedAt });
  const standard = { id: "t", mode: "study", title: "Tanda", index: 0, answers: {}, questionIds: ["q"], savedAt: 50 };
  const alone = await homeSaved({ stored: { "caso:x": supuesto(10) } });
  assert.match(alone.html, /Supuesto sin descargar[\s\S]*Continuar \(pregunta 3\)/);
  assert.equal(alone.saved.caseId, "x");
  assert.equal((await homeSaved({ standard, stored: { "caso:x": supuesto(100) } })).saved.title, "Supuesto sin descargar");
  assert.equal((await homeSaved({ standard, stored: { "caso:x": supuesto(10) } })).saved.title, "Tanda");
  for (const options of [{ stored: { "caso:x": "{roto" } }, { stored: { "caso:x": supuesto(10) }, cases: [{ id: "otro" }] },
    { stored: { "caso:x": supuesto(10).replace('{"0":1,"1":0}', "{}") } }]) {
    assert.doesNotMatch((await homeSaved(options)).html, /resume-practice/);
  }
});

test("Continuar un supuesto sin descargar: edición vigente; sin red avisa y conserva el avance", async () => {
  const code = await pageBlock("async function continuePractice", "const option = ") +
    await pageBlock("function topicEdition(", "let guided =") +
    await pageBlock("// Continúa una tanda guardada", "async function openDownload");
  const before = [{ id: "a", e: "A", o: ["1", "2"], c: 0 }, { id: "b", e: "B", o: ["3", "4"], c: 0 }];
  const saved = { id: "s", mode: "cases", caseId: "x", caseReturn: "cases", index: 1, answers: { 0: 1 },
    questionIds: ["a", "b"], prints: answerPrints(before, { 0: 1 }) };
  const resume = async (questions, offline = false) => {
    const notices = [], cleared = [];
    const api = run(code, {
      directory: { caseFile: "casos.json" }, savedDownloads: new Map(), nativeLibrary: {}, studyOnline: () => !offline,
      prepareSession: async () => {}, realignCase, reconcileAnswers, usableForStudy: () => true, caseMinutes: () => 10, newerPractice: () => null,
      resumeClock: async () => ({ timed: false }), displayCase: () => "Caso", renderSession() {}, startClock() {},
      notify: message => notices.push(message), clearSavedPractice: state => cleared.push(state),
      json: async () => {
        if (offline) throw Error("No se pudo cargar el material.");
        return [{ id: "x", context: "texto", questions }];
      },
    }, "let session, launchVersion = 0; return { continuePractice, session: () => session };");
    await api.continuePractice(saved);
    return { session: api.session(), notices, cleared };
  };
  const rotated = await resume([{ ...before[0], o: ["2", "1"], c: 1 }, before[1]]);
  assert.deepEqual([rotated.session.answers, rotated.session.index, rotated.session.context, rotated.notices],
    [{ 0: 0 }, 1, "texto", []]);
  const changed = await resume([{ ...before[0], e: "A corregida" }, before[1]]);
  assert.deepEqual([changed.session.answers, changed.notices],
    [{}, ["1 pregunta ha cambiado y queda sin responder."]]);
  const down = await resume(before, true);
  assert.deepEqual([down.session, down.cleared], [undefined, []]);
  assert.match(down.notices[0], /No se pudo cargar/);
});

test("Continuar Tests y tema descargado: las respuestas siguen a su texto en otra edición", async () => {
  const block = await pageBlock("const gradable =", "const button =") +
    await pageBlock("// Continúa una tanda guardada", "async function openDownload");
  const before = [{ id: "a", e: "A", o: ["1", "2"], c: 0 }, { id: "b", e: "B", o: ["3", "4"], c: 0 }];
  const after = [{ ...before[0], o: ["2", "1"], c: 1 }, { ...before[1], o: ["3", "cuatro"] }];
  const { realign } = await import("../app/estudio-recorrido.mjs");
  for (const download of [false, true]) {
    const notices = [];
    const api = run(block, {
      prepareSession: async () => {}, realign, reconcileAnswers, renderSession() {}, startClock() {},
      notify: message => notices.push(message), clearSavedPractice() {}, json: async () => ({ rows: after }),
      packSourceRows: data => data.rows, checkedPackRows: (_, rows) => rows, packPractice() {},
    }, "let session, launchVersion = 0; return { resumeSaved, startDownloadTest, session: () => session };");
    const saved = { id: "s", index: 0, answers: { 0: 1, 1: 1 }, questionIds: ["a", "b"],
      prints: answerPrints(before, { 0: 1, 1: 1 }) };
    if (download) await api.startDownloadTest({ id: "tema-x", kind: "tema", file: "B" }, false, saved);
    else api.resumeSaved(saved, after, 0);
    assert.deepEqual(api.session().answers, { 0: 0 }, `descarga ${download}`);
    assert.deepEqual(notices, ["1 pregunta ha cambiado y queda sin responder."]);
  }
});

// Dos pestañas sobre la misma sesión: cada una tiene su propio objeto.
for (const [kind, extra, stored] of [
  ["tanda", { mode: "study", caseId: undefined }, page => page.savedPractice()],
  ["descarga", { mode: "study", caseId: undefined, packId: "tema-t", packFile: "t.json" },
    page => JSON.parse(page.data.get("packs"))["tema-t"]],
  ["supuesto", {}, page => page.savedCase("x")],
]) {
  test(`dos pestañas: una ${kind} atrasada no reduce ni borra las respuestas guardadas`, async () => {
    const page = await practicePage();
    const first = caseSession({ ...extra, index: 2, answers: { 0: 1, 1: 1 } });
    assert.equal(page.savePractice(first), "saved");
    const other = { ...first, answers: { ...first.answers } };
    Object.assign(other, { index: 6, answers: { 0: 1, 1: 1, 2: 1, 3: 1, 4: 1, 5: 1 } });
    assert.equal(page.savePractice(other), "saved");
    assert.equal(page.newerPractice(first).revision, other.revision);
    assert.equal(page.savePractice(first), "stale");
    page.clearSavedPractice(first);
    assert.equal(Object.keys(stored(page).answers).length, 6);
    // Recorrer sin responder no deja atrasada a la otra pestaña.
    const reader = { ...other, index: 0 };
    assert.equal(page.savePractice(reader), "saved");
    assert.equal(page.newerPractice(other), null);
    // Al cargar el avance más reciente se puede seguir.
    const loaded = { ...first, ...stored(page), questions: first.questions };
    assert.equal(page.savePractice(loaded), "saved");
  });
}

test("dos pestañas: las tandas guardadas sin revisión siguen funcionando", async () => {
  const old = { id: "s", mode: "study", index: 0, answers: { 0: 1 }, questionIds: ["q0", "q1"] };
  const page = await practicePage({ practica: JSON.stringify({ state: old }) });
  const session = { ...old, title: "Antigua", questions: [{ id: "q0" }, { id: "q1" }] };
  assert.equal(page.newerPractice(session), null);
  assert.equal(page.savePractice({ ...session, answers: { 0: 1, 1: 0 } }), "saved");
  assert.equal(page.savedPractice().revision, 1);
});

test("dos pestañas: el conflicto se avisa antes de contar el intento", async () => {
  const block = await pageBlock("async function choose(", "// «Revisar luego» solo vive");
  for (const load of [true, false]) {
    const asked = [], loaded = [];
    const session = { mode: "study", index: 0, answers: {}, ratings: {}, questions: [{ id: "a", c: 1 }] };
    const latest = { id: "s", revision: 4 };
    const { choose } = run(block, {
      session, practiceReplaced: () => false, newerPractice: () => latest, askConfirm: async options => { asked.push(options); return load; },
      clearQuestionPdf() {}, continuePractice: async saved => loaded.push(saved),
      progress: { answer: assert.fail, holdReviewAnswer: assert.fail }, notify: assert.fail,
    }, "let busy = false;\nreturn { choose };");
    await choose(1);
    assert.equal(asked[0].confirmLabel, "Cargar el avance más reciente");
    assert.deepEqual(loaded, load ? [latest] : []);
    assert.deepEqual(session.answers, {});
  }
});

// La otra pestaña terminó o sustituyó la tanda: la atrasada no la recrea.
for (const [kind, extra, key] of [
  ["tanda", { mode: "study", caseId: undefined }, "practica"],
  ["descarga", { mode: "study", caseId: undefined, packId: "tema-t", packFile: "t.json" }, "packs"],
  ["supuesto", {}, "caso:x"],
]) {
  test(`dos pestañas: una ${kind} terminada o sustituida no se recrea ni se pisa`, async () => {
    for (const fate of ["terminada", "sustituida"]) {
      const page = await practicePage();
      const stale = caseSession({ ...extra, index: 2, answers: { 0: 1, 1: 1 } });
      assert.equal(page.savePractice(stale), "saved");
      const other = { ...stale };
      if (fate === "terminada") page.clearSavedPractice(other, true);
      else {
        const next = { ...stale, id: "otra", stored: false, revision: undefined, answers: { 0: 0, 1: 0, 2: 0, 3: 0 } };
        assert.equal(page.savePractice(next), "saved", "la primera respuesta de una nueva sí sustituye");
      }
      const before = page.data.get(key);
      assert.equal(page.practiceReplaced(stale), true, fate);
      assert.equal(page.savePractice({ ...stale, answers: { 0: 1, 1: 1, 2: 1 } }), "stale", fate);
      page.clearSavedPractice(stale, true);
      assert.equal(page.data.get(key), before, fate);
      const finished = Object.keys(JSON.parse(page.data.get("opofuente-tandas-terminadas-v1") ?? "{}"));
      assert.deepEqual(finished, fate === "terminada" ? ["s"] : [], "la atrasada no anota nada");
    }
  });
}

test("dos pestañas: con el almacenamiento bloqueado se avisa del fallo, no de un conflicto", async () => {
  const page = await practicePage();
  const session = caseSession();
  page.savePractice(session);
  page.localStorage.getItem = page.localStorage.setItem = () => { throw new DOMException("no", "SecurityError"); };
  assert.equal(page.practiceReplaced(session), false);
  assert.equal(page.savePractice(session), "failed");
});

test("tandas terminadas: se guardan las 50 últimas; los repasos no cuentan", async t => {
  t.mock.timers.enable({ apis: ["Date"], now: 1_000_000 });
  const key = "opofuente-tandas-terminadas-v1";
  const page = await practicePage({ [key]: "{roto" });
  for (let i = 0; i < 52; i++) {
    page.clearSavedPractice(tanda(`t${i}`, 2, {}), true);
    t.mock.timers.tick(1);
  }
  page.clearSavedPractice({ ...tanda("repaso", 2, {}), mode: "review" }, true);
  page.clearSavedPractice(tanda("descartada", 2, {}));
  const ids = Object.keys(JSON.parse(page.data.get(key)));
  assert.equal(ids.length, 50);
  assert.deepEqual([ids[0], ids.at(-1)], ["t51", "t2"]);
});

test("dos pestañas: la tanda sustituida se avisa antes de contar y ofrece Inicio", async () => {
  const block = await pageBlock("async function choose(", "// «Revisar luego» solo vive");
  for (const leave of [true, false]) {
    const asked = [], opened = [];
    const session = { mode: "study", index: 0, answers: {}, ratings: {}, questions: [{ id: "a", c: 1 }] };
    const { choose } = run(block, {
      session, practiceReplaced: () => true, newerPractice: () => null, go: async view => opened.push(view),
      askConfirm: async options => { asked.push(options); return leave; },
      progress: { answer: assert.fail, holdReviewAnswer: assert.fail }, notify: assert.fail,
    }, "let busy = false;\nreturn { choose };");
    await choose(1);
    assert.match(asked[0].message, /se terminó o se sustituyó en otra pestaña/);
    assert.deepEqual(opened, leave ? ["home"] : []);
    assert.deepEqual(session.answers, {});
  }
});
