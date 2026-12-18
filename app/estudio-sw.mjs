const SHELL_CACHE = "opofuente-estudio-shell-v26";
const CONTENT_CACHE = "opofuente-descargas-v1";
const RECORD_CACHE = "opofuente-descargas-indice-v1";
const BASE = self.registration.scope;
const SHELL = [
  "estudio.html", "legal.html", "config-publica.json", "estudio.css", "estudio-tokens.css", "estudio-shell.css", "estudio-tema.css", "estudio-practica.css", "estudio-extras.css", "estudio.mjs", "estudio-progreso.mjs", "estudio-orientacion.mjs", "estudio-pdf.mjs", "estudio-atras.mjs", "estudio-recorrido.mjs",
  "estudio-tema.mjs", "estudio-tema-vista.mjs", "estudio-descargas.mjs", "estudio.webmanifest", "estudio-icon-192.png", "estudio-icon-512.png", "estudio-icon-maskable-192.png", "estudio-icon-maskable-512.png",
  "vendor/ts-fsrs.mjs", "vendor/ts-fsrs.LICENSE", "vendor/pdfjs/pdf.min.mjs", "vendor/pdfjs/pdf.worker.min.mjs",
  "estudio-datos/creditos.json",
];
const MANIFEST = "estudio-datos/indice.json";
const CHUNK = /^estudio-datos\/(?:descarga|haddouche)-[a-z0-9-]+-[a-f0-9]{16}\.json$/;
const FIGURE = /^estudio-datos\/figuras\/[\w.-]+\.(?:png|jpe?g|webp|gif|svg)$/;
const PDF = /^pdf\/(?:tai-2026|cyl-soporte-2026|gsi-2026|lecturas|resumenes)\/[a-z0-9-]+\.pdf$/;
const RECORD = id => new URL("estudio-datos/.descarga-" + id, BASE).href;

self.addEventListener("install", event => {
  event.waitUntil(caches.open(SHELL_CACHE)
    .then(async cache => {
      // creditos.json puede faltar en una edición sin build público: su
      // ausencia no debe impedir instalar el resto del armazón.
      await cache.addAll([...SHELL.filter(path => path !== "estudio-datos/creditos.json"), MANIFEST]
        .map(path => new URL(path, BASE)));
      await cache.add(new URL("estudio-datos/creditos.json", BASE)).catch(() => {});
    })
    .then(() => self.skipWaiting()));
});

const CURRENT_CACHES = [SHELL_CACHE, CONTENT_CACHE, RECORD_CACHE];

self.addEventListener("activate", event => {
  event.waitUntil((async () => {
    const names = await caches.keys();
    await Promise.all(names
      .filter(name => name.startsWith("opofuente-") && !CURRENT_CACHES.includes(name))
      .map(name => caches.delete(name)));
    await self.clients.claim();
  })());
});

async function core(request) {
  const cache = await caches.open(SHELL_CACHE);
  try {
    const response = await fetch(request);
    if (response.ok) await cache.put(request, response.clone());
    if (response.status < 500) return response;
    return await cache.match(request) ?? response;
  } catch (error) {
    const saved = await cache.match(request);
    if (saved) return saved;
    throw error;
  }
}

// Catálogo con validación (U8, deepseek 4): sirve la copia guardada al
// instante y revalida en segundo plano (ETag del servidor); con petición de
// recarga explícita (no-cache) espera a la red y cae a la copia si falla.
async function fresh(request, event) {
  const cache = await caches.open(SHELL_CACHE);
  const saved = await cache.match(request);
  const reload = request.cache === "no-cache" || request.cache === "no-store" || request.cache === "reload";
  const update = fetch(request).then(async response => {
    if (response.ok) await cache.put(request, response.clone());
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
  if (relative === "") relative = "estudio.html";
  else if (relative === "legal") relative = "legal.html";
  if (relative === MANIFEST) {
    event.respondWith(fresh(request, event));
    return;
  }
  if (SHELL.includes(relative)) {
    event.respondWith(fresh(request, event));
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

async function prune(content, downloads) {
  const inUse = new Set(downloads.flatMap(pack => pack.assets.map(({ url }) => url)));
  await Promise.all((await content.keys()).filter(key => !inUse.has(key.url)).map(key => content.delete(key)));
}

async function overview() {
  const content = await caches.open(CONTENT_CACHE);
  const index = await caches.open(RECORD_CACHE);
  const existing = [];
  for (const pack of await records()) {
    if ((await Promise.all(pack.assets.map(({ url }) => content.match(url)))).every(Boolean)) existing.push(pack);
    else await index.delete(RECORD(pack.id));
  }
  await prune(content, existing);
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
    if (!(CHUNK.test(path) || FIGURE.test(path) || conocidos.has(path))) throw Error("Archivo de descarga inválido.");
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

async function save(id, withPdfs, reply) {
  const manifestUrl = new URL(MANIFEST, BASE);
  const manifest = await (await core(new Request(manifestUrl))).json();
  // El catálogo puede venir perezoso (downloadsFile) en vez de inline. Su
  // nombre es relativo a estudio-datos/ (donde vive el índice), no a BASE:
  // se resuelve contra la URL del manifiesto y se exige respuesta válida
  // antes de parsear (un 404 devuelve HTML y rompería el JSON).
  const catalog = manifest.downloads ?? [];
  if (!manifest.downloads && manifest.downloadsFile) {
    const respuesta = await fetch(new URL(manifest.downloadsFile, manifestUrl));
    if (!respuesta.ok) throw Error("No se pudo leer el catálogo de descargas. Vuelve a intentarlo con conexión.");
    const datosCatalogo = await respuesta.json();
    if (Array.isArray(datosCatalogo)) catalog.push(...datosCatalogo);
  }
  const pack = catalog.find(item => item.id === id);
  if (!pack) throw Error("Esta descarga ya no está disponible.");
  const content = await caches.open(CONTENT_CACHE);
  const index = await caches.open(RECORD_CACHE);
  const assets = packAssets(pack, manifest, withPdfs);
  let loaded = 0;
  try {
    for (const asset of assets) {
      if (!await content.match(asset.url)) {
        const response = await fetch(asset.url, { cache: "no-store" });
        if (!response.ok) throw Error("No se pudo guardar todo el material. Vuelve a intentarlo con conexión.");
        const blob = await response.blob();
        if (blob.size !== asset.bytes) throw Error("El material cambió durante la descarga. Recarga e inténtalo de nuevo.");
        await content.put(asset.url, new Response(blob, { headers: { "Content-Type": response.headers.get("Content-Type") || blob.type } }));
      }
      loaded += asset.bytes;
      reply.postMessage({ progress: loaded, total: assets.reduce((sum, item) => sum + item.bytes, 0) });
    }
    await index.put(RECORD(id), new Response(JSON.stringify({ id, file: pack.file, title: pack.title, kind: pack.kind,
      count: pack.count, group: pack.group, block: pack.block, assets,
      withPdfs: Boolean(withPdfs && manifest.pdfBase && pack.pdfs.length),
      savedAt: Date.now() }), { headers: { "Content-Type": "application/json" } }));
  } finally {
    await prune(content, await records());
  }
}

let queue = Promise.resolve();
self.addEventListener("message", event => {
  const { type, id, withPdfs } = event.data ?? {};
  const reply = event.ports[0];
  if (!reply || !["packs-list", "packs-save", "packs-delete"].includes(type)) return;
  if (id !== undefined && !/^[a-z0-9-]{1,140}$/.test(id)) return;
  const task = queue.then(async () => {
    if (type === "packs-save") await save(id, withPdfs, reply);
    if (type === "packs-delete") await (await caches.open(RECORD_CACHE)).delete(RECORD(id));
    reply.postMessage({ ok: true, packs: await overview() });
  }).catch(error => {
    reply.postMessage({ ok: false, error: error.name === "QuotaExceededError" ?
      "No queda espacio para esta descarga. Libera una descarga y vuelve a intentarlo." : error.message });
  });
  queue = task;
  event.waitUntil(task);
});
