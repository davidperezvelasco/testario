const SHELL_CACHE = "opofuente-estudio-shell-v80";
const CONTENT_CACHE = "opofuente-descargas-v1";
const RECORD_CACHE = "opofuente-descargas-indice-v1";
const RUNTIME_CACHE = "opofuente-estudio-runtime-v1";
const BASE = self.registration.scope;
const SHELL = [
  "index.html", "estudio.html", "legal.html", "config-publica.json", "estudio.css", "estudio-tokens.css", "estudio-shell.css", "estudio-tema.css", "estudio-practica.css", "estudio-extras.css", "estudio-parati.css", "estudio.mjs", "estudio-progreso.mjs", "estudio-orientacion.mjs", "estudio-atras.mjs", "estudio-recorrido.mjs", "estudio-plan.mjs", "estudio-rutas.mjs", "estudio-diagnostico.mjs", "estudio-parati.mjs",
  "estudio-tema.mjs", "estudio-tema-vista.mjs", "estudio-pdf.mjs", "estudio-descargas.mjs", "estudio.webmanifest", "estudio-icon-192.png", "estudio-icon-maskable-192.png",
  "vendor/ts-fsrs.mjs", "vendor/ts-fsrs.LICENSE",
  "estudio-datos/creditos.json",
];
const MANIFEST = "estudio-datos/indice.json";
// El lector de PDF no entra en la instalación: se guarda al usarlo o al
// descargar material con PDF.
// Las huellas de los dos módulos distribuidos versionan también su caché.
const PDF_HASHES = {
  "vendor/pdfjs/pdf.min.mjs": "522ad2c83bc8a0010e7f0cc60d0892b77c8d2bf2c9702dc12288311d94270f42",
  "vendor/pdfjs/pdf.worker.min.mjs": "b4c8353ded0d88d2e2009574a29eb4e0c3ff7e942ecdf51ef5f71566a9667f31",
};
const PDF_LIBRARY = Object.keys(PDF_HASHES);
const PDF_CACHE = "opofuente-pdfjs-" + Object.values(PDF_HASHES).map(hash => hash.slice(0, 12)).join("-");
const CHUNK = /^estudio-datos\/(?:descarga|haddouche)-[a-z0-9-]+-[a-f0-9]{16}\.json$/;
const PDFTEXT = /^estudio-datos\/pdf-texto-(?:v\d+-)?[a-f0-9]{16}\.json$/;
const FIGURE = /^estudio-datos\/figuras\/[\w.-]+\.(?:png|jpe?g|webp|gif|svg)$/;
const PDF = /^pdf\/(?:tai-2026|cyl-soporte-2026|gsi-2026|lecturas|resumenes)\/[a-z0-9-]+\.pdf$/;
const RECORD = id => new URL("estudio-datos/.descarga-" + id, BASE).href;
// El armazón no lleva hash en el nombre: se pide sin pasar por la caché HTTP
// (max-age) para no instalar una versión nueva con ficheros de la anterior.
const uncached = path => new Request(new URL(path, BASE), { cache: "reload" });

self.addEventListener("install", event => {
  event.waitUntil(caches.open(SHELL_CACHE)
    .then(async cache => {
      // creditos.json puede faltar en una edición sin build público: su
      // ausencia no debe impedir instalar el resto del armazón.
      await cache.addAll([...SHELL.filter(path => path !== "estudio-datos/creditos.json"), MANIFEST]
        .map(uncached));
      await cache.add(uncached("estudio-datos/creditos.json")).catch(() => {});
      // El catálogo es perezoso en la página, pero se guarda en la instalación
      // para que Temas, glosario y exámenes funcionen sin conexión desde el
      // principio (los packs y PDFs siguen siendo bajo demanda).
      // Si falla alguno, se rechaza la instalación y sigue activa la edición anterior.
      const index = await cache.match(new URL(MANIFEST, BASE));
      await saveLazy(await readIndex(index));
      // Descargas con PDF hechas con una versión anterior: completar el lector.
      try {
        if ((await records()).some(pack => pack.withPdfs)) await savePdfLibrary();
      } catch { /* Se guardará al abrir un PDF o al volver a descargar. */ }
    }));
});

const CURRENT_CACHES = [SHELL_CACHE, RUNTIME_CACHE, CONTENT_CACHE, RECORD_CACHE, PDF_CACHE];
const LAZY_JSON = /^estudio-datos\/(?:pdf-catalogo|glosario|descargas|examenes|descarga-examenes-temario)-[a-f0-9]{16}\.json$/;

const PREVIOUS = new URL("estudio-datos/.catalogos-anteriores", BASE).href;
const lazyFiles = { pdfTopicsFile: "pdf-catalogo", glossaryFile: "glosario", downloadsFile: "descargas", examsFile: "examenes" };
const lazyPaths = manifest => Object.keys(lazyFiles)
  .map(field => manifest[field]).filter(Boolean).map(name => "estudio-datos/" + name);
const catalogs = manifest => [...lazyPaths(manifest),
  ...(manifest.examenesFile ? ["estudio-datos/" + manifest.examenesFile] : [])];

class InvalidCatalog extends Error {
  constructor() { super("No se pudo leer el catálogo. Vuelve a intentarlo con conexión."); }
}

async function readIndex(response) {
  const index = await response.json().catch(() => null);
  if (!Array.isArray(index?.blocks) || index.blocks.some(block => typeof block?.name !== "string" || !block.id || !block.file) ||
      Object.entries(lazyFiles).some(([field, prefix]) =>
    index[field] != null && (typeof index[field] !== "string" || !index[field].startsWith(prefix + "-") ||
      !LAZY_JSON.test("estudio-datos/" + index[field])))) throw new InvalidCatalog();
  return index;
}

// Un portal de acceso puede devolver HTML con estado 200. Se revisan también
// las entradas de versiones que solo comprobaban el estado HTTP.
async function validCatalog(path, response) {
  if (!LAZY_JSON.test(path)) return true;
  const rows = await response.clone().json().catch(() => null);
  if (path.startsWith("estudio-datos/descarga-examenes-temario-")) {
    return rows && typeof rows === "object" && !Array.isArray(rows) && Object.values(rows).every(Array.isArray);
  }
  if (!Array.isArray(rows)) return false;
  const text = value => typeof value === "string" && value.length > 0;
  if (path.startsWith("estudio-datos/glosario-")) return rows.every(row =>
    Array.isArray(row) && text(row[0]) && text(row[1]) && typeof row[2] === "string" && (row[3] == null || Array.isArray(row[3])));
  return rows.every(row => {
    if (!text(row?.id) || !text(row.title)) return false;
    if (path.startsWith("estudio-datos/examenes-")) return Array.isArray(row.blocks);
    if (path.startsWith("estudio-datos/descargas-")) return text(row.file) && row.files &&
      typeof row.files === "object" && !Array.isArray(row.files) && Array.isArray(row.pdfs);
    return text(row.program) && Array.isArray(row.sections);
  });
}

async function cachedResource(cache, request, path) {
  const saved = await cache.match(request);
  if (!saved || await validCatalog(path, saved)) return saved;
  await cache.delete(request);
}

// El índice puede revalidarse muchas veces sin cambiar de catálogos.
async function rememberPrevious(shell, previous, manifest) {
  if (!previous) return;
  const paths = catalogs(await previous.json());
  if (paths.join() !== catalogs(manifest).join()) await shell.put(PREVIOUS, Response.json(paths));
}

// Solo se poda al abrir la aplicación sin otras pestañas. Una pestaña viva
// puede seguir usando incluso una edición anterior a las dos últimas.
async function pruneRuntime() {
  if (self.registration.installing || self.registration.waiting) return;
  const clients = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
  if (clients.some(client => client.url.startsWith(BASE))) return;
  const shell = await caches.open(SHELL_CACHE);
  const saved = await shell.match(new URL(MANIFEST, BASE));
  if (!saved) return;
  const previous = await shell.match(PREVIOUS);
  const keep = new Set([...catalogs(await saved.json()), ...(previous ? await previous.json() : [])]
    .map(path => new URL(path, BASE).href));
  const cache = await caches.open(RUNTIME_CACHE);
  for (const request of await cache.keys()) {
    let relative = "";
    try { relative = new URL(request.url).pathname.slice(new URL(BASE).pathname.length); } catch { continue; }
    if (LAZY_JSON.test(relative) && !keep.has(request.url)) await cache.delete(request);
  }
}

self.addEventListener("activate", event => {
  event.waitUntil((async () => {
    const names = await caches.keys();
    const old = names.filter(name => name.startsWith("opofuente-estudio-shell-") && name !== SHELL_CACHE).at(-1);
    if (old) {
      try {
        const shell = await caches.open(SHELL_CACHE), previous = await caches.open(old);
        const index = new URL(MANIFEST, BASE);
        const paths = await previous.match(PREVIOUS);
        if (paths) await shell.put(PREVIOUS, paths);
        await rememberPrevious(shell, await previous.match(index), await (await shell.match(index)).json());
      } catch { /* Una edición antigua puede no tener índice. */ }
    }
    await Promise.all(names
      .filter(name => name.startsWith("opofuente-") && !CURRENT_CACHES.includes(name))
      .map(name => caches.delete(name)));
    await self.clients.claim();
  })());
});

// Espera máxima sin recibir datos, no duración total: lo que llega por
// cualquier petición renueva el plazo de todas (pueden ir en fila).
const STALL_MS = 20000;
const waiting = new Set();
const received = () => waiting.forEach(arm => arm());
// fetch() con el cuerpo ya leído; si la red se queda muda, aborta y libera la cola.
async function fetchData(address) {
  const controller = new AbortController();
  let timer, expire;
  const expired = new Promise((_, reject) => { expire = reject; });
  const arm = () => {
    clearTimeout(timer);
    timer = setTimeout(() => {
      expire(Error("La descarga se ha parado porque no llegan datos. Comprueba la conexión y vuelve a intentarlo."));
      controller.abort();
    }, STALL_MS);
  };
  const wait = promise => Promise.race([promise, expired]);
  waiting.add(arm);
  arm();
  try {
    const response = await wait(fetch(address, { signal: controller.signal }));
    received();
    if (!response.ok || !response.body) return response;
    const reader = response.body.getReader(), chunks = [];
    for (;;) {
      const { done, value } = await wait(reader.read());
      if (done) break;
      chunks.push(value);
      received();
    }
    return new Response(new Blob(chunks), { status: response.status, headers: response.headers });
  } finally {
    waiting.delete(arm);
    clearTimeout(timer);
  }
}

// Guarda en la caché de uso los recursos que falten; espera a todos aunque
// alguno falle, para que el trabajador no se detenga con escrituras a medias.
async function saveRuntime(paths, message) {
  const cache = await caches.open(RUNTIME_CACHE);
  const results = await Promise.allSettled(paths.map(async path => {
    const url = new URL(path, BASE).href;
    if (await cachedResource(cache, url, path)) return;
    const response = await fetchData(LAZY_JSON.test(path) ? uncached(path) : url);
    if (!response.ok) throw Error(message);
    if (!await validCatalog(path, response)) throw new InvalidCatalog();
    await cache.put(url, response);
  }));
  const failed = results.find(result => result.reason instanceof InvalidCatalog) ?? results.find(result => result.status === "rejected");
  if (failed) throw failed.reason;
}

const saveLazy = manifest => saveRuntime(lazyPaths(manifest), "No se pudo guardar el catálogo.");

// El índice nuevo solo sustituye al guardado cuando sus ficheros perezosos ya
// están en caché: sin red, índice y ficheros tienen que ser de la misma edición.
let updating = Promise.resolve();
function keepIndex(cache, request, response) {
  const copy = response.clone();
  // Dos revalidaciones concurrentes deben encadenar la misma pareja de ediciones.
  const update = updating.then(async () => {
    const manifest = await readIndex(copy.clone());
    await saveLazy(manifest);
    await rememberPrevious(cache, await cache.match(request), manifest);
    await cache.put(request, copy);
  });
  updating = update.catch(() => { /* Sigue disponible la última edición completa. */ });
  // La consulta de nombres retirados puede aprovechar el índice de red si
  // falta otro fichero, pero nunca una edición de formato inválido.
  return update.catch(error => { if (error instanceof InvalidCatalog) throw error; });
}

async function core(request) {
  const cache = await caches.open(SHELL_CACHE);
  try {
    const response = await fetchData(request);
    if (response.ok) await keepIndex(cache, request, response);
    if (response.status < 500) return response;
    return await cache.match(request) ?? response;
  } catch (error) {
    const saved = await cache.match(request);
    if (saved) return saved;
    throw error;
  }
}

// Armazón versionado: la caché de esta versión es inmutable; si falta un
// recurso (p. ej. un módulo recién dividido) se pide y se guarda.
async function shell(request) {
  const cache = await caches.open(SHELL_CACHE);
  const saved = await cache.match(request);
  if (saved) return saved;
  const response = await fetch(request, { cache: "reload" });
  if (response.ok) await cache.put(request, response.clone());
  return response;
}

// Recursos pesados que no deben frenar la instalación (legal, iconos
// grandes): se guardan la primera vez que se usan y luego salen de caché.
async function runtime(request, event, path) {
  const cache = await caches.open(RUNTIME_CACHE);
  const saved = await cachedResource(cache, request, path);
  if (saved) return saved;
  // Los packs descargados (índices de texto, exámenes) viven en CONTENT_CACHE:
  // sin red también deben poder servirse desde runtime().
  const content = await caches.open(CONTENT_CACHE);
  const downloaded = await content.match(request);
  if (downloaded && await validCatalog(path, downloaded)) return downloaded;
  const response = await fetch(request, LAZY_JSON.test(path) ? { cache: "reload" } : {});
  // Se entrega mientras se guarda: la página tiene que ver llegar los datos.
  if (response.ok) {
    const copy = response.clone();
    event.waitUntil(validCatalog(path, copy).then(valid => valid && cache.put(request, copy)).catch(() => {}));
  }
  return response;
}

// Catálogo con validación (U8, deepseek 4): sirve la copia guardada al
// instante y revalida en segundo plano (ETag del servidor); con petición de
// recarga explícita (no-cache) espera a la red y cae a la copia si falla.
async function fresh(request, event) {
  const cache = await caches.open(SHELL_CACHE);
  const saved = await cache.match(request);
  const reload = request.cache === "no-cache" || request.cache === "no-store" || request.cache === "reload";
  const update = fetch(request).then(async response => {
    if (response.ok) await keepIndex(cache, request, response);
    return response;
  }).catch(() => saved);
  if (saved && !reload) {
    event.waitUntil(update);
    return saved;
  }
  return update;
}

self.addEventListener("fetch", event => {
  const { request } = event;
  const target = new URL(request.url);
  if (request.method !== "GET" || target.origin !== self.location.origin) return;
  let relative = request.url.startsWith(BASE) ? target.pathname.slice(new URL(BASE).pathname.length) : "";
  // En Cloudflare Pages/otros hosting la raíz y /legal sirven las páginas
  // sin extensión: se mapean a sus ficheros reales del armazón.
  if (relative === "") relative = "index.html";
  else if (relative === "legal") relative = "legal.html";
  // La raíz y estudio.html son entradas distintas: la portada comercial se
  // sirve como index.html y la app como estudio.html, sin secuestrar la landing.
  if (request.mode === "navigate" && (relative === "estudio.html" || relative === "index.html")) {
    updating = updating.then(pruneRuntime).catch(() => {});
    event.waitUntil(updating);
    event.respondWith(shell(new URL(relative, BASE).href));
    return;
  }
  if (relative === MANIFEST) {
    event.respondWith(fresh(request, event));
    return;
  }
  if (SHELL.includes(relative)) {
    event.respondWith(shell(request));
    return;
  }
  if (PDF_LIBRARY.includes(relative)) {
    event.respondWith(readerModule(relative, true));
    return;
  }
  if (relative.startsWith("vendor/pdfjs/") || relative.startsWith("estudio-icon/") || relative.startsWith("estudio-icon-")
      || PDFTEXT.test(relative)
      || LAZY_JSON.test(relative)) {
    event.respondWith(runtime(request, event, relative));
    return;
  }
  if (!relative.startsWith("estudio-datos/") && !target.pathname.endsWith(".pdf")) return;
  event.respondWith((async () => {
    const cache = await caches.open(CONTENT_CACHE);
    const saved = await cache.match(request);
    if (saved) return saved;
    try {
      const response = await fetch(request);
      if (response.status < 500) return response;
      return response;
    } catch (error) {
      throw error;
    }
  })());
});

async function records() {
  const index = await caches.open(RECORD_CACHE);
  return Promise.all((await index.keys()).map(async key => (await index.match(key)).json()));
}

const putRecord = (index, record) => index.put(RECORD(record.id),
  new Response(JSON.stringify(record), { headers: { "Content-Type": "application/json" } }));

async function prune(content, downloads) {
  // La edición anterior de una actualización a medias también está en uso.
  const inUse = new Set(downloads.flatMap(pack => [...pack.assets, ...(pack.previous?.assets ?? [])]
    .map(({ url }) => url)));
  await Promise.all((await content.keys()).filter(key => !inUse.has(key.url)).map(key => content.delete(key)));
}

// "ready": todo guardado; "reader": está el material pero falta PDF.js;
// "missing": faltan archivos del material.
async function readiness(pack, content, reader = readerCheck()) {
  const files = await Promise.all(pack.assets.map(({ url }) => content.match(url)));
  if (!files.every(Boolean)) return "missing";
  if (!pack.withPdfs) return "ready";
  return await reader() ? "ready" : "reader";
}

// Con `tidy` en falso solo lee: hay una descarga en curso y no se toca nada.
async function overview(tidy = true) {
  const content = await caches.open(CONTENT_CACHE);
  const index = await caches.open(RECORD_CACHE);
  const existing = [];
  const reader = readerCheck();
  for (const record of await records()) {
    const { previous, ...pack } = record;
    const state = await readiness(pack, content, reader);
    if (state === "ready") {
      // Actualización completada: se suelta la edición anterior.
      if (tidy && (record.partial || previous)) await putRecord(index, { ...pack, partial: false });
      existing.push({ ...pack, partial: false });
      continue;
    }
    const oldState = previous ? await readiness(previous, content, reader) : "missing";
    // Se ofrece la anterior si está completa; si no, la que solo carezca del
    // lector, marcada como incompleta (sus preguntas sí se pueden usar).
    if (oldState === "ready") existing.push({ ...previous, partial: false });
    else if (state === "reader") existing.push({ ...pack, partial: true, missingReader: true });
    else if (oldState === "reader") existing.push({ ...previous, partial: true, missingReader: true });
    if (!tidy || state !== "missing") continue;
    // Descarga interrumpida: se conserva hasta 24 h para reanudarla sin volver
    // a bajar lo ya guardado; después se restaura la anterior o se limpia.
    if (record.partial && Date.now() - (record.updatedAt ?? record.savedAt ?? 0) < 86400000) continue;
    if (oldState !== "missing") await putRecord(index, { ...previous, partial: false });
    else await index.delete(RECORD(pack.id));
  }
  if (tidy) await prune(content, await records());
  return existing;
}

function packAssets(pack, manifest, withPdfs) {
  // Además de los descarga-*, el pack puede traer el bloque principal y el
  // fichero de teoría si el índice los nombra (packs de bloque y teoría por
  // referencia); nada más fuera de esa lista es válido en un pack.
  const conocidos = new Set([
    ...(manifest.blocks ?? []).map(block => `estudio-datos/${block.file}`),
    ...(manifest.theoryFile ? [`estudio-datos/${manifest.theoryFile}`] : []),
  ]);
  const assets = Object.entries(pack.files).map(([path, bytes]) => {
    if (!(CHUNK.test(path) || FIGURE.test(path) || PDFTEXT.test(path) || conocidos.has(path))) throw Error("Archivo de descarga inválido.");
    return { url: new URL(path, BASE).href, bytes };
  });
  const pdfBase = manifest.pdfBase && new URL(manifest.pdfBase, BASE);
  if (withPdfs && pdfBase) for (const pdf of pack.pdfs) {
    if (!PDF.test(pdf.path) || !/^[a-f0-9]+$/i.test(pdf.version)) throw Error("Ruta de PDF inválida.");
    const url = new URL(pdf.path, pdfBase);
    if (url.origin !== self.location.origin) throw Error("El PDF tiene que pertenecer a la aplicación.");
    url.searchParams.set("v", pdf.version);
    assets.push({ url: url.href, bytes: pdf.bytes });
  }
  return assets;
}

async function validReader(path, response) {
  const mime = response.headers.get("Content-Type")?.split(";")[0].trim();
  if (response.status !== 200 || !/^(application|text)\/(java|ecma)script$/i.test(mime)) return false;
  const digest = await crypto.subtle.digest("SHA-256", await response.clone().arrayBuffer());
  return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, "0")).join("") === PDF_HASHES[path];
}

async function readerModule(path, download) {
  const url = new URL(path, BASE).href;
  const cache = await caches.open(PDF_CACHE);
  // Hasta v64 el lector compartía caché con los catálogos. Se aprovecha
  // también sin red si coincide con la versión instalada.
  for (const source of [cache, await caches.open(RUNTIME_CACHE)]) {
    const saved = await source.match(url);
    if (!saved) continue;
    if (await validReader(path, saved)) {
      if (source !== cache) {
        await cache.put(url, saved.clone());
        await source.delete(url);
      }
      return saved;
    }
    await source.delete(url);
  }
  if (!download) return;
  const response = await fetchData(uncached(path));
  if (!await validReader(path, response)) throw Error("No se pudo guardar el lector de PDF. Vuelve a intentarlo con conexión.");
  await cache.put(url, response.clone());
  return response;
}

// Una sola comprobación por inventario, aunque haya muchos temas con PDF.
function readerCheck() {
  let pending;
  return () => pending ??= Promise.all(PDF_LIBRARY.map(path => readerModule(path, false))).then(files => files.every(Boolean));
}

async function savePdfLibrary() {
  const results = await Promise.allSettled(PDF_LIBRARY.map(path => readerModule(path, true)));
  const failed = results.find(result => result.status === "rejected");
  if (failed) throw failed.reason;
}

async function save(id, withPdfs, reply) {
  const manifestUrl = new URL(MANIFEST, BASE);
  const manifest = await (await core(new Request(manifestUrl))).json();
  let catalog = manifest.downloads ?? [];
  if (!manifest.downloads && manifest.downloadsFile) {
    const path = "estudio-datos/" + manifest.downloadsFile;
    const request = uncached(path);
    const saved = await cachedResource(await caches.open(RUNTIME_CACHE), request, path);
    const response = saved ?? await fetchData(request);
    if (!response.ok || (!saved && !await validCatalog(path, response))) throw new InvalidCatalog();
    catalog = await response.json();
  }
  const pack = catalog.find(item => item.id === id);
  if (!pack) throw Error("Esta descarga ya no está disponible.");
  const content = await caches.open(CONTENT_CACHE);
  const index = await caches.open(RECORD_CACHE);
  const assets = packAssets(pack, manifest, withPdfs);
  const total = assets.reduce((sum, item) => sum + item.bytes, 0);
  const baseRecord = { id, file: pack.file, title: pack.title, kind: pack.kind,
    count: pack.count, group: pack.group, block: pack.block, assets,
    withPdfs: Boolean(withPdfs && manifest.pdfBase && pack.pdfs.length) };
  const stored = await index.match(RECORD(id)).then(r => r ? r.json() : null).catch(() => null);
  // Última edición utilizable: se conserva hasta completar la nueva. Si lo
  // guardado está a medias, se arrastra la que ya venía protegida.
  const { previous: kept, ...last } = stored ?? {};
  const previous = stored && await readiness(last, content) !== "missing" ? last : kept;
  // Registro parcial: si se corta la red, prune() respeta lo ya bajado y la
  // próxima pulsación de Descargar continúa desde ahí.
  await putRecord(index, { ...baseRecord, ...(previous && { previous }),
    partial: true, savedAt: stored?.savedAt ?? Date.now(), updatedAt: Date.now() });
  let loaded = 0;
  let firstError;
  const pending = [...assets];
  const worker = async () => {
    while (pending.length && !firstError) {
      const asset = pending.shift();
      try {
        if (!await content.match(asset.url)) {
          const response = await fetchData(asset.url);
          if (!response.ok) throw Error("No se pudo guardar todo el material. Vuelve a intentarlo con conexión.");
          const blob = await response.blob();
          if (blob.size !== asset.bytes) throw Error("El material cambió durante la descarga. Recarga e inténtalo de nuevo.");
          await content.put(asset.url, new Response(blob, { headers: { "Content-Type": response.headers?.get?.("Content-Type") || blob.type || "application/octet-stream" } }));
        }
        loaded += asset.bytes;
        reply.postMessage({ progress: loaded, total });
      } catch (error) {
        if (!firstError) firstError = error;
      }
    }
  };
  try {
    await Promise.all([worker(), worker(), worker()]);
    if (firstError) throw firstError;
    // Antes de cerrar el registro: sin el lector, «Listo sin conexión» no
    // permitiría abrir los PDF guardados.
    if (baseRecord.withPdfs) await savePdfLibrary();
    await putRecord(index, { ...baseRecord, partial: false, savedAt: Date.now() });
  } finally {
    if (!firstError) await prune(content, await records());
  }
}
let queue = Promise.resolve();
const saving = new Map(); // id → descargas pedidas y sin terminar
self.addEventListener("message", event => {
  const { type, id, withPdfs } = event.data ?? {};
  // Una versión nueva no entra sola: la página abierta sigue con su armazón
  // hasta que pide actualizar (o se cierran todas las pestañas).
  if (type === "skip-waiting") return event.waitUntil(self.skipWaiting());
  const reply = event.ports[0];
  if (!reply || !["packs-list", "packs-save", "packs-delete", "reader-repair"].includes(type)) return;
  if (id !== undefined && !/^[a-z0-9-]{1,140}$/.test(id)) return;
  // Con una descarga en marcha, listar o borrar otra no espera en la cola
  // ni limpia archivos: lo hará la descarga al terminar o la siguiente lista.
  const direct = saving.size > 0 && (type === "packs-list" || (type === "packs-delete" && !saving.has(id)));
  if (type === "packs-save") saving.set(id, (saving.get(id) ?? 0) + 1);
  const finished = () => {
    if (saving.get(id) > 1) saving.set(id, saving.get(id) - 1);
    else saving.delete(id);
  };
  const run = async () => {
    if (type === "reader-repair") await savePdfLibrary();
    if (type === "packs-save") await save(id, withPdfs, reply).finally(finished);
    if (type === "packs-delete") await (await caches.open(RECORD_CACHE)).delete(RECORD(id));
    reply.postMessage({ ok: true, packs: await overview(!direct) });
  };
  const task = (direct ? run() : queue.then(run)).catch(error => {
    reply.postMessage({ ok: false, error: error.name === "QuotaExceededError" ?
      "No queda espacio para esta descarga. Libera una descarga y vuelve a intentarlo." : error.message });
  });
  if (!direct) queue = task;
  event.waitUntil(task);
});
