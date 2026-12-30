import * as progress from "./estudio-progreso.mjs";
import { explanationBlocks, glossaryLookup, mixTopics, searchKey, topicProgress, variants } from "./estudio-orientacion.mjs";
import { enableDownloads, watchUpdate, applyUpdate, downloadCommand, downloadSize, downloadAssets, megabytes } from "./estudio-descargas.mjs";
import { answeredAt, answerPrints, reconcileAnswers, closingSoon, cylGroup, CYL_QUOTA, examRecord, examSheet, officialSample, pendingQuestions, printContexts, questionCoverage, questionKey, quotaSample, realign, realignCase, studyStreak, withGsiEvent, GSI_QUOTA, TAI_QUOTA } from "./estudio-recorrido.mjs";
import { siguientePaso, dominioFuente } from "./estudio-tema.mjs";
import { seguirHistorial } from "./estudio-atras.mjs";
import { RUTAS, coincideRuta, hashDeTema, hashDeVista, parsearRuta, programaDeBusqueda, urlDeRuta } from "./estudio-rutas.mjs";
import { DIAGNOSTICO_BLOQUES, DIAGNOSTICO_PROGRAMA, DIAGNOSTICO_TOTAL, avanceDiagnostico, crearDiagnostico, dejarEnBlancoDiagnostico, destinoEstudioTema, diagnosticoIntroHtml, diagnosticoNoDisponibleHtml, diagnosticoPreguntaHtml, diagnosticoResultadoHtml, diagnosticoUltimoHtml, estadoDeRegistro, finalizarDiagnostico, guardarDiagnostico, leerDiagnostico, moverDiagnostico, prepararDiagnostico, registroDeDiagnostico, responderDiagnostico, semillaDiagnostico } from "./estudio-diagnostico.mjs";
import { DURACIONES, ITEMS_POR_DURACION, construirParaTi, guardarMicro, leerMicro, normalizarDuracion } from "./estudio-parati.mjs";
import { DAILY_GOALS, answeredToday, loadSettings as loadPlanSettings, resilientStorage, resumenPlan, saveSettings as savePlanSettings, summarizeCards, validateSettings, weakBlocks } from "./estudio-plan.mjs";

const main = document.querySelector("main");
const breadcrumb = document.querySelector("#breadcrumb");
const notification = document.querySelector("#notification");
const url = new URL("./estudio-datos/", import.meta.url);
const labels = { home: "Inicio", guided: "Temas", study: "Tests", review: "Repaso", exam: "Simulacros", agenda: "Convocatorias",
  cases: "Supuestos", printable: "Vista imprimible", "open-practice": "Práctica escrita", library: "Temario", priorities: "Qué estudiar", progress: "Mi progreso",
  session: "Sesión", results: "Corrección", downloads: "Descargas", diagnostico: "Diagnóstico inicial", parati: "Para ti" };
const number = new Intl.NumberFormat("es-ES", { useGrouping: "always" });
const score = new Intl.NumberFormat("es-ES", { maximumFractionDigits: 2 });
const cached = new Map();
const CACHE_MAX = 8;
const CACHE_FIJO = /^(?:indice\.json|pdf-catalogo-|glosario-|examenes-|descargas-|creditos\.json)/;
function cacheHit(file) {
  const value = cached.get(file);
  if (value === undefined) return undefined;
  cached.delete(file); cached.set(file, value);
  return value;
}
function cachePut(file, value) {
  cached.delete(file); cached.set(file, value);
  if (cached.size <= CACHE_MAX) return;
  for (const key of cached.keys()) {
    if (!CACHE_FIJO.test(key)) { cached.delete(key); break; }
  }
}
const practiceKey = "opofuente-practica-v1";
const packPracticeKey = "opofuente-practicas-descargables-v1";
const casePracticeKey = id => `opofuente-caso-${id}-v1`;
let directory, definitions, blockNames, session, result, noticeTimeout, countdown, activeView;
let diag = null, diagPlan = null, diagIntento = 0, diagVer = false;
let cards = new Map();
let studyFilters;
let studyScopePreselect = "";
let libraryChoice = { program: "tai-2026", blocks: {} };
// Programas registrados (indice.json → programs; reserva si el índice es viejo).
const fallbackPrograms = [
  { id: "tai-2026", short: "TAI", name: "TAI 2026", scope: "tai", exam: { questions: 80, minutes: 120, timedQuestions: 100, denom: 3 } },
  { id: "cyl-soporte-2026", short: "Soporte CyL", name: "Soporte informático · Castilla y León", scope: "cyl", exam: { questions: 80, minutes: 97, denom: 4 } },
];
const directoryPrograms = () => directory?.programs?.length ? directory.programs : fallbackPrograms;
const programEntry = id => directoryPrograms().find(p => p.id === id);
const programShort = id => programEntry(id)?.short ?? id;
const programName = id => programEntry(id)?.name ?? id;
const programScope = id => programEntry(id)?.scope ?? "";
// Programa activo único (UX-10): memoria (libraryChoice) y localStorage en
// sincronía. getProgram() adopta lo guardado si el índice ya lo registra;
// setProgram es la única vía de cambio desde Inicio, Temas, el temario,
// Qué estudiar, Simulacros (vía defecto) y Mi progreso.
const programStorageKey = "opofuente-programa-v1";
const getProgram = () => {
  try {
    const guardado = localStorage.getItem(programStorageKey);
    if (guardado && programEntry(guardado)) libraryChoice.program = guardado;
  } catch { /* Sin almacenamiento: manda la memoria de esta sesión. */ }
  return libraryChoice.program;
};
const setProgram = id => {
  if (!id || !programEntry(id)) return libraryChoice.program;
  libraryChoice.program = id;
  try { localStorage.setItem(programStorageKey, id); } catch { /* La memoria de la sesión sí queda. */ }
  return id;
};
let launchVersion = 0, homeVersion;
let busy = false;
let savedDownloads = new Map(), packSelection = "", loadedPacks = false, initialDownloads;
const android = location.hostname === "appassets.androidplatform.net";
let pcConnected = false;
let nativeLibrary = {};
const studyOnline = () => android ? pcConnected : navigator.onLine;
let checkingPc = false;
let pausedExam;

async function checkStudyConnection() {
  if (!android) { refreshDownloadConnection?.(); return; }
  if (checkingPc) return;
  checkingPc = true;
  try {
    const response = await fetch(new URL("./conexion-tablet.json", import.meta.url), { cache: "no-store" });
    if (!response.ok) return;
    const status = await response.json();
    const changed = status.connected !== pcConnected || status.complete !== nativeLibrary.complete;
    nativeLibrary = status;
    pcConnected = status.connected === true;
    if (status.updated && !session && ["home", "downloads"].includes(activeView) && !document.querySelector("dialog[open]")) {
      const applied = await fetch(new URL("./usar-biblioteca.json", import.meta.url), { cache: "no-store" });
      if (applied.ok && (await applied.json()).ready) { location.reload(); return; }
    }
    renderLibraryStatus();
    if (changed) refreshDownloadConnection?.();
  } catch { /* The downloaded library remains available. */ }
  finally { checkingPc = false; }
}

const esc = value => String(value ?? "").replace(/[&<>"']/g, c => ({
  "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
})[c]);
const letter = i => "ABCD"[i] ?? "";
const gradable = p => Number.isInteger(p.c) && p.keyState !== "sin_verificar";
const usableForStudy = gradable;
const inStudyBank = p => usableForStudy(p) && !p.outsideProgram;
const button = (label, id, extra = "") => `<button type="button" class="button ${extra}" id="${id}">${label}</button>`;
const heading = (title, copy = "") =>
  `<div class="heading"><h1>${title}</h1>${copy ? `<p>${copy}</p>` : ""}</div>`;
const get = id => document.getElementById(id);

// Lo que llega del catálogo o de un PDF entra en un atributo solo si es del tipo
// esperado: un número finito en rango, nunca una cadena que pueda cerrar el atributo.
const attrNumber = (value, { min = 0, max = 1e9, integer = false, fallback = 0 } = {}) => {
  const n = typeof value === "number" ? value : typeof value === "string" && value.trim() !== "" ? Number(value) : NaN;
  return Number.isFinite(n) && n >= min && n <= max && (!integer || Number.isInteger(n)) ? n : fallback;
};
// Página de un PDF del fondo: entero ≥ 1; 0 si no es válida.
const pdfPageNumber = value => attrNumber(value, { min: 1, max: 100_000, integer: true });
// Enlace externo de un catálogo: solo https.
const secureUrl = url => typeof url === "string" && url.startsWith("https://") ? url : "";

let pdfViewerPromise;
const loadPdfViewer = () => (pdfViewerPromise ??= import("./estudio-pdf.mjs")
  .catch(error => { pdfViewerPromise = undefined; throw error; }));

// Un módulo que no llega solo se recupera recargando. En una vista se pinta el
// aviso; con una sesión delante (PDF) se pregunta sin tocarla.
const moduleErrorText = "Recarga la aplicación para continuar. Tu progreso está guardado.";
function moduleFailed(view) {
  setMain(view, `<section class="panel pad" role="alert"><h1>No se ha podido cargar esta parte</h1>
    <p>${moduleErrorText}</p><p><button type="button" class="button primary" id="reload-app">Recargar</button></p></section>`);
  get("reload-app").onclick = () => location.reload();
}
let reloadOffer;
function offerReload() {
  reloadOffer ??= askConfirm({ title: "No se ha podido cargar el lector de PDF", message: moduleErrorText,
    confirmLabel: "Recargar", cancelLabel: "Ahora no" })
    .then(reload => { reloadOffer = undefined; if (reload) location.reload(); });
}

// La versión nueva se ofrece solo en Inicio: nunca recarga una sesión en curso.
let updateReady = false;
function offerUpdate() {
  const view = updateReady && main.querySelector("div.of-home");
  if (!view || get("app-update")) return;
  view.insertAdjacentHTML("afterbegin", `<div class="panel tight home-update" role="status"><button type="button" class="tile" id="app-update">
    <span class="grow"><strong>Hay una versión nueva · Actualizar</strong><small>La aplicación se recargará; tu progreso se conserva</small></span></button></div>`);
  get("app-update").onclick = () => applyUpdate().catch(error => notify(error.message));
}

function notify(message, duration = 4800) {
  clearTimeout(noticeTimeout);
  notification.textContent = message;
  noticeTimeout = setTimeout(() => { notification.textContent = ""; }, duration);
}

// Ficheros del índice con hash: <base>-<16 hex>.json.
const hashedName = /-[a-f0-9]{16}\.json$/;
let indexRefresh;
// Preparar juntos el índice y los catálogos en uso. Si falla alguno, el
// siguiente 404 reintentará la actualización desde la edición anterior.
async function refreshIndex() {
  const response = await fetch(new URL("indice.json", url), { cache: "no-cache" });
  if (!response.ok) return;
  const next = await response.json();
  const changed = Object.keys(lazyLoaders).filter(field =>
    next[field + "File"] !== directory[field + "File"] || !next[field + "File"]);
  await Promise.all(changed.map(async field => {
    const file = next[field + "File"];
    if (!file || (!directory[field] && !lazyPromises.has(field))) return;
    // Sin json(): otro 404 no debe esperar a este mismo refresco.
    const found = await fetchData(new URL(file, url));
    next[field] = checkCatalog(field, found.ok ? await found.json() : null);
  }));
  for (const field of changed) {
    const key = field + "File";
    cached.delete(directory[key]);
    lazyPromises.delete(field);
    delete directory[key];
    delete directory[field];
  }
  if (next.built && next.built !== directory.built) excludedReviews.clear();
  Object.assign(directory, next);
  if (changed.includes("glossary")) definitions = glossaryLookup(directory.glossary ?? []);
}
// El nombre que el índice o el catálogo de descargas dan hoy a un fichero
// retirado. Si lo que hay en memoria aún no lo trae, se pide una vez
// (compartida entre peticiones).
async function renamed(file) {
  if (!directory || !hashedName.test(file)) return undefined;
  const stem = file.replace(hashedName, "");
  const find = () => [...Object.values(directory), ...Object.values(directory.materialFiles ?? {}),
    ...(directory.blocks ?? []).map(block => block.file),
    ...(directory.downloads ?? []).map(pack => pack.file)]
    .find(name => typeof name === "string" && name !== file && hashedName.test(name) &&
      name.replace(hashedName, "") === stem);
  if (find()) return find();
  indexRefresh ??= refreshIndex()
    .catch(() => {})
    .finally(() => { indexRefresh = undefined; });
  await indexRefresh;
  return find();
}

// Espera máxima sin recibir datos, no duración total: lo que llega por
// cualquier petición renueva el plazo de todas (pueden ir en fila).
const STALL_MS = 10000;
const waiting = new Set();
const received = () => waiting.forEach(arm => arm());
// fetch() con el cuerpo ya leído; si la red se queda muda, falla como caída.
async function fetchData(address, options) {
  const controller = new AbortController();
  let timer, expire;
  const expired = new Promise((_, reject) => { expire = reject; });
  const arm = () => {
    clearTimeout(timer);
    timer = setTimeout(() => { expire(new TypeError("Sin datos")); controller.abort(); }, STALL_MS);
  };
  const wait = promise => Promise.race([promise, expired]);
  waiting.add(arm);
  arm();
  try {
    const response = await wait(fetch(address, { ...options, signal: controller.signal }));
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

function json(file, cache = true) {
  if (cache && cached.has(file)) return cacheHit(file);
  // El índice queda fuera: el service worker lo retiene hasta guardar sus
  // ficheros y la página no vería llegar nada.
  const request = name => (name === "indice.json" ? fetch : fetchData)(new URL(name, url), cache ? {} : { cache: "no-cache" });
  const promise = request(file).then(async response => {
    // Tras publicar, un índice anterior puede nombrar ficheros ya retirados:
    // un único reintento con el nombre nuevo. Sin red no se llega aquí.
    const next = response.status === 404 ? await renamed(file) : undefined;
    const found = next ? await request(next) : response;
    if (!found.ok) throw Error("Este material necesita una conexión o una copia sin conexión.");
    return found.json();
  }).catch(error => {
    cached.delete(file);
    // Fallo de red (o una portada de acceso en vez del JSON): llega en inglés.
    throw error instanceof TypeError || error instanceof SyntaxError ?
      Error("No se pudo cargar el material. Comprueba la conexión o usa una copia sin conexión.", { cause: error }) : error;
  });
  if (cache) cachePut(file, promise);
  return promise;
}
// fin de json()

// Ficheros perezosos del índice (glossaryFile/downloadsFile/examsFile): el
// índice ya no los trae inline y se piden bajo demanda, una sola vez. Los
// índices antiguos con los campos inline siguen funcionando sin pedir nada.
const lazyPromises = new Map();
function checkCatalog(field, data) {
  if (!Array.isArray(data) || data.some(row => field === "glossary"
    ? !Array.isArray(row) || typeof row[0] !== "string" : !row?.id || (field === "downloads" && !row.file))) {
    throw Error("No se pudo leer el catálogo. Vuelve a intentarlo con conexión.");
  }
  return data;
}

function loadLazy(field, fileField) {
  if (Array.isArray(directory[field])) return Promise.resolve(directory[field]);
  const file = directory[fileField];
  if (!file) { directory[field] = []; return Promise.resolve(directory[field]); }
  let pending = lazyPromises.get(field);
  if (!pending) {
    pending = json(file).then(data => {
      if (lazyPromises.get(field) !== pending) return loadLazy(field, fileField);
      directory[field] = checkCatalog(field, data);
      if (field === "glossary") definitions = glossaryLookup(directory.glossary);
      return directory[field];
    }).catch(error => {
      if (lazyPromises.get(field) !== pending) return loadLazy(field, fileField);
      cached.delete(file);
      throw error;
    }).finally(() => {
      if (lazyPromises.get(field) === pending) lazyPromises.delete(field);
    });
    lazyPromises.set(field, pending);
  }
  return pending;
}
const loadGlossary = () => loadLazy("glossary", "glossaryFile");
const loadExams = () => loadLazy("exams", "examsFile");
const loadDownloads = () => loadLazy("downloads", "downloadsFile");
const loadPdfTopics = () => loadLazy("pdfTopics", "pdfTopicsFile");
const lazyLoaders = { glossary: loadGlossary, exams: loadExams, downloads: loadDownloads, pdfTopics: loadPdfTopics };
async function ensureLazy(fields) {
  await Promise.all(fields.map(field => lazyLoaders[field]?.() ?? Promise.resolve()));
}
// Si falla un catálogo, esperamos igualmente a los que sí están disponibles.
const prepareSession = () => Promise.allSettled(["glossary", "exams", "downloads", "pdfTopics"]
  .map(field => lazyLoaders[field]()));

// Antes de corregir un simulacro se esperan un momento; sin ellos se entrega igual.
const CATALOG_WAIT_MS = 3000;
function waitCatalogs() {
  let timer;
  return Promise.race([prepareSession(), new Promise(resolve => { timer = setTimeout(resolve, CATALOG_WAIT_MS); })])
    .finally(() => clearTimeout(timer));
}

// Vistas que necesitan un perezoso antes de pintar (go espera su carga).
const lazyForView = { exam: ["exams", "pdfTopics"], agenda: ["exams"], study: ["downloads", "pdfTopics"],
  library: ["downloads", "glossary", "pdfTopics"], guided: ["downloads", "glossary", "pdfTopics"],
  priorities: ["pdfTopics"], review: ["pdfTopics"], cases: ["pdfTopics"], downloads: ["downloads", "pdfTopics"],
  diagnostico: ["downloads", "pdfTopics"], parati: ["downloads", "pdfTopics"] };

// Filas de un pack: los packs de tema traen {rows}, los de bloque apuntan al
// fichero principal del bloque, que es una lista directa de preguntas.
const packRows = data => Array.isArray(data) ? data : data?.rows ?? [];
const packSourceRows = material => {
  const rows = packRows(material);
  return rows.length ? rows : material?.case?.questions ?? material?.written?.questions ?? [];
};

// Bloques que contienen las preguntas de unos temas, según el índice de
// estudio (sin cargar el banco). Sin correspondencia: undefined (todos).
function blocksForTopics(topicIds) {
  const wanted = new Set();
  for (const [block, topic] of directory.studyIndex ?? []) {
    if (topicIds.has(topic)) wanted.add(block);
  }
  if (!wanted.size) {
    for (const topic of topicIds) {
      const prefix = String(topic).split("-")[0];
      if (directory.blocks.some(block => block.id === prefix)) wanted.add(prefix);
    }
  }
  return wanted.size ? [...wanted] : undefined;
}

// Con conexión, con la biblioteca completa o sin descargas, questions() lee el
// banco entero; si no, solo lo que cubren las descargas.
const fullBank = () => Boolean(studyOnline() || nativeLibrary.complete || !savedDownloads.size);

// Solo el fichero del índice acredita que el bloque sigue completo.
function currentDownload(pack) {
  if (!pack?.file) return false;
  const entry = pack.kind === "bloque"
    ? directory.blocks.find(block => block.id === pack.id.slice("bloque-".length))
    : directory.downloads?.find(item => item.id === pack.id);
  return entry?.file === pack.file;
}
const missingBlocks = wanted => wanted.filter(id => !currentDownload(savedDownloads.get(`bloque-${id}`)));
function partialRows(rows, wanted) {
  rows.partial = true;
  rows.missingBlocks = missingBlocks(wanted);
  return rows;
}

// Si el banco completo no llega (o no hay conexión y faltan bloques enteros), se
// devuelve lo que cubran las descargas con rows.partial: que falte ahí una
// pregunta no significa que se haya retirado.
async function questions(blocks = undefined, topicIds = undefined) {
  const wanted = blocks ?? (topicIds?.length ? blocksForTopics(new Set(topicIds)) : undefined) ??
    directory.blocks.map(b => b.id);
  if (!fullBank()) {
    const rows = await downloadedQuestions(wanted, topicIds);
    return missingBlocks(wanted).length ? partialRows(rows, wanted) : rows;
  }
  try {
    return (await Promise.all(directory.blocks.filter(b => wanted.includes(b.id)).map(b => json(b.file)))).flat();
  } catch (error) {
    // navigator.onLine sigue en true en una wifi sin salida.
    const rows = await downloadedQuestions(wanted, topicIds).catch(() => []);
    if (!rows.length && !rows.conflicts) throw error;
    if (!rows.conflicts) notify("No se pudo cargar el banco completo: solo se usan las preguntas de tus descargas.");
    return partialRows(rows, wanted);
  }
}

async function downloadedQuestions(wanted, topicIds) {
  const missing = new Set(missingBlocks(wanted));
  if (!missing.size) {
    const blocks = await Promise.all(wanted.map(id => json(savedDownloads.get(`bloque-${id}`).file)));
    return blocks.flatMap(packRows);
  }
  const packs = [...savedDownloads.values()].filter(item => {
    if (item.kind === "bloque") return wanted.includes(item.id.slice("bloque-".length));
    // Un tema puede aportar preguntas de varios bloques.
    if (item.kind !== "tema") return false;
    if (!topicIds?.length) return true;
    const id = item.id.slice("tema-".length), topic = pdfTopicFor(id);
    return topicIds.includes(id) || topicIds.includes(topic?.id) || topicIds.includes(topic?.studyTopic);
  });
  if (!directory.downloads && directory.downloadsFile && packs.some(p => p.kind === "tema")) {
    try { await loadDownloads(); } catch { /* Se contrastan las copias disponibles. */ }
  }
  const current = new Set(packs.filter(currentDownload));
  packs.sort((a, b) => Number(current.has(b)) - Number(current.has(a)) || a.id.localeCompare(b.id));
  const rows = new Map(), verified = new Set(), conflicts = new Set(), topics = new Set();
  // De uno en uno: con decenas de temas, leerlos a la vez agota la tablet.
  for (const pack of packs) {
    const material = await json(pack.file);
    const valid = current.has(pack);
    if (valid && pack.kind === "tema") {
      topics.add(pack.id.slice("tema-".length));
      if (material.topic?.studyTopic) topics.add(material.topic.studyTopic);
    }
    for (const q of packRows(material)) {
      // Los temas solo aportan a bloques sin cubrir. También respetamos las
      // bajas de un tema vigente, que ya no incluye las claves retiradas.
      if (!wanted.includes(q.b) || (pack.kind === "tema" && !missing.has(q.b))) continue;
      if (!valid && (verified.has(q.id) || topics.has(q.pdfTopic || q.t || q.theory))) continue;
      const previous = rows.get(q.id);
      if (!previous) rows.set(q.id, q);
      else if (questionSignature(previous) !== questionSignature(q)) conflicts.add(q.id);
      if (valid) verified.add(q.id);
    }
  }
  for (const id of conflicts) rows.delete(id);
  const result = [...rows.values()];
  if (conflicts.size) {
    result.conflicts = conflicts.size;
    notify("Se han excluido preguntas con versiones contradictorias. Actualiza tus descargas.");
  }
  return result;
}

const questionSignature = q => JSON.stringify([q.e, q.o, q.c, q.keyState, q.outsideProgram]);

// Temas que aportan estas filas, con el criterio de descargas_estudio.py. Un ID
// de pregunta no se repite entre temas: no hace falta leer los demás.
function packRowTopics(pack, rows) {
  const ids = new Set(pack.kind === "tema" ? [pack.id.slice("tema-".length)] : []);
  for (const q of rows) {
    const keys = [q.pdfTopic, q.t, q.theory].filter(Boolean);
    const owner = keys.map(pdfTopicFor).find(Boolean);
    for (const id of owner ? [owner.id, owner.studyTopic] : keys) if (id) ids.add(id);
  }
  return [...ids];
}

// Al abrir una descarga anterior directamente, conservar su orden sin
// recuperar claves retiradas ni aplicar respuestas a opciones reordenadas.
async function checkedPackRows(pack, rows, saved) {
  if (savedDownloads.size < 2 || currentDownload(pack)) return rows;
  const blocks = [...new Set(rows.map(q => q.b))];
  const bank = await downloadedQuestions(blocks, packRowTopics(pack, rows));
  const byId = new Map(bank.map(q => [q.id, q]));
  const pending = new Set(saved?.questionIds);
  return rows.map(q => {
    const match = byId.get(q.id);
    if (pending.has(q.id) && (!match || questionSignature(q) !== questionSignature(match))) {
      throw Error("Hay preguntas que han cambiado. Tu avance se conserva. Actualiza la descarga para continuar.");
    }
    return match;
  }).filter(Boolean);
}

function shuffle(items) {
  const copy = [...items];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

function studySample(rows, count, prioritizeRecent = false) {
  if (count < 1) return [];
  const year = new Date().getFullYear();
  const ordered = prioritizeRecent === "topic" ? [...rows].sort((a, b) =>
    Number(b.proof === "oficial") - Number(a.proof === "oficial") ||
    (b.year || 0) - (a.year || 0) ||
    Number(Boolean(b.x)) - Number(Boolean(a.x)) || a.id.localeCompare(b.id)) : prioritizeRecent === "official" ? [...rows].sort((a, b) =>
    Number(b.proof === "oficial") - Number(a.proof === "oficial") ||
    (b.year || 0) - (a.year || 0) ||
    Number(Boolean(b.x)) - Number(Boolean(a.x)) || a.id.localeCompare(b.id)) : prioritizeRecent ? rows.map(p => {
    const age = Number.isInteger(p.year) ? Math.max(0, year - p.year) : null;
    const recency = age === null ? 1 : 0.6 + 1.4 * Math.exp(-age / 4);
    const weight = recency * (p.proof === "oficial" ? 1.25 : 1);
    return { p, order: -Math.log(1 - Math.random()) / weight };
  }).sort((a, b) => a.order - b.order).map(({ p }) => p) : shuffle(rows);
  // La normativa derogada solo entra cuando no queda otra.
  ordered.sort((a, b) => Number(a.vigencia === "historica") - Number(b.vigencia === "historica"));
  const seen = new Set();
  return ordered.filter(p => {
    const key = questionKey(p);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  }).slice(0, count);
}

const masViews = ["exam", "agenda", "cases", "open-practice", "library", "priorities", "progress", "downloads"];
function setMain(view, html, focus = true) {
  if (activeView === "guided" && view !== "guided") guided?.leave();
  // El diagnóstico vive solo en memoria: salir de su vista lo descarta.
  if (activeView === "diagnostico" && view !== "diagnostico") diag = null;
  activeView = view;
  document.title = `${labels[view] ?? view} · Testario`;
  if (breadcrumb) breadcrumb.textContent = labels[view] ?? "";
  closeMasSheet();
  document.querySelectorAll("#primary-nav [data-view]").forEach(btn => {
    if (btn.dataset.view === (view === "diagnostico" ? "study" : view === "parati" ? "home" : view)) btn.setAttribute("aria-current", "page");
    else btn.removeAttribute("aria-current");
  });
  const masToggle = get("mas-toggle");
  if (masToggle) {
    const enNav = document.querySelector(`#primary-nav [data-view="${view}"]`);
    if (masViews.includes(view) && !enNav) masToggle.setAttribute("aria-current", "page");
    else masToggle.removeAttribute("aria-current");
  }
  main.innerHTML = html;
  sincronizarRuta(view);
  if (focus) main.focus();
}

/* Tema claro/oscuro/automático y hoja «Más» (U2a, armazón). */
const themeKey = "opofuente-tema-v1";
function savedTheme() {
  try { return localStorage.getItem(themeKey) || "auto"; } catch { return "auto"; }
}
function applyTheme(value) {
  try { localStorage.setItem(themeKey, value); } catch { /* Solo cambia esta sesión. */ }
  if (value === "light" || value === "dark") document.documentElement.dataset.theme = value;
  else document.documentElement.removeAttribute("data-theme");
  document.querySelectorAll('input[name="of-theme"]').forEach(input => { input.checked = input.value === value; });
}
function openMasSheet() {
  const sheet = get("mas-sheet"), toggle = get("mas-toggle");
  if (!sheet || !sheet.hidden) return;
  sheet.hidden = false;
  toggle?.setAttribute("aria-expanded", "true");
  document.querySelector(".shell-bar")?.toggleAttribute("inert", true);
  main.toggleAttribute("inert", true);
  document.querySelector(".legal-foot")?.toggleAttribute("inert", true);
  get("primary-nav")?.toggleAttribute("inert", true);
  get("mas-close")?.focus();
}
function closeMasSheet(restoreFocus = false) {
  const sheet = get("mas-sheet"), toggle = get("mas-toggle");
  if (!sheet || sheet.hidden) return;
  sheet.hidden = true;
  toggle?.setAttribute("aria-expanded", "false");
  document.querySelector(".shell-bar")?.toggleAttribute("inert", false);
  main.toggleAttribute("inert", false);
  document.querySelector(".legal-foot")?.toggleAttribute("inert", false);
  get("primary-nav")?.toggleAttribute("inert", false);
  if (restoreFocus) toggle?.focus();
}

/* Atajos de una tecla (WCAG 2.1.4): activos salvo que se apaguen en «Más». */
const shortcutsKey = "opofuente-atajos-v1";
let singleKeys = true;
function savedShortcuts() {
  try { return localStorage.getItem(shortcutsKey) !== "off"; } catch { return true; }
}
function applyShortcuts(on) {
  singleKeys = on;
  document.documentElement.toggleAttribute("data-sin-atajos", !on);
}

/* Señal de sesión U4 (contrato-u4.md): B pone lectura/enfoque; C, practica/examen. */
function setSesion(valor) {
  if (valor) document.body.dataset.sesion = valor;
  else delete document.body.dataset.sesion;
}

function metrics(entries) {
  return `<dl class="metrics">${entries.map(([label, value]) =>
    `<div><dt>${label}</dt><dd>${value}</dd></div>`).join("")}</dl>`;
}

/* Plan de estudio (Inicio y Mi progreso). Los ajustes (fecha de examen por
   oposición y objetivo diario) viven en localStorage, con copia en memoria si
   el navegador lo bloquea. El cálculo es de estudio-plan.mjs; aquí solo se
   recogen los datos y se pinta. Es un extra: si falla, Inicio sigue sin él. */
const planStore = resilientStorage();
const planTopic = (paso, tema) => paso?.temaId
  ? { id: paso.temaId, title: tema?.title ?? paso.temaLabel ?? "", etiqueta: paso.etiqueta, detalle: paso.detalle } : null;
function planInput(activeDays = [], topic = null) {
  const today = madridDay.format(new Date());
  const all = [...cards.values()].filter(card => !excludedReviews.has(card.id));
  return {
    settings: loadPlanSettings(planStore, getProgram()), today,
    todayCount: answeredToday(all, today, progress.studyDay),
    stats: summarizeCards(all, { isDue: card => progress.isDue(card), needsRetry: progress.needsRetry }),
    activeDays, topic, weak: weakBlocks(all, blockNames),
  };
}
// Objetivo diario y resumen semanal para Mi progreso.
function planParaSemana(days = []) {
  const input = planInput(days);
  const res = resumenPlan(input);
  const fecha = res.examen.fecha ? ` · ${dayLabel(res.examen.fecha)}` : "";
  return { goal: input.settings.dailyGoal, html: `<p class="sub plan-week" id="plan-week">Plan: ${esc(res.examen.texto + fecha)} · ${esc(res.semana.texto)}.
    <button type="button" class="link" data-go="home">Ajustar plan</button></p>` };
}
function planActionButton(action) {
  if (!action) return "";
  const attrs = action.topicId ? `data-plan-topic="${esc(action.topicId)}"` : action.view === "plan-date" ? "data-plan-date" : `data-go="${esc(action.view)}"`;
  return `<button type="button" class="plan-btn soft" ${attrs}>${esc(action.label)}</button>`;
}
function planSummaryHtml(res) {
  const { examen, hoy } = res;
  const lead = examen.kind === "none" ? "Sin fecha de examen: el plan sigue tu objetivo diario." : examen.texto + (examen.fecha ? ` · ${dayLabel(examen.fecha)}` : "");
  return `<p class="plan-lead">${esc(lead)}</p>
    <div class="plan-today"><div class="split wrap"><strong>Objetivo de hoy</strong><span class="sub">${esc(hoy.texto)}</span></div>
      <progress aria-label="Preguntas de hoy frente al objetivo" value="${Math.min(hoy.done, hoy.goal)}" max="${hoy.goal}"></progress></div>
    <p class="sub">${esc(res.semana.texto)}.</p>
    <h3>${res.hasHistory ? "Tus prioridades de esta semana" : "Primeros pasos"}</h3>
    <ol class="plan-list">${res.items.map(item => `<li><div class="plan-item"><strong>${esc(item.title)}</strong>
      <span class="sub">${esc(item.detail)}</span><span class="sub plan-why">Por qué: ${esc(item.why)}</span></div>${planActionButton(item.action)}</li>`).join("")}</ol>
    <p class="sub plan-explain">${esc(res.explicacion)}</p>`;
}
function planPanelHtml(res, settings, program, today) {
  const corto = esc(programShort(program));
  return `<section class="panel pad gap home-plan" id="home-plan" aria-labelledby="plan-title">
    <div class="split wrap"><h2 id="plan-title">Tu plan de estudio</h2><span class="label">${corto}</span></div>
    <div id="plan-summary">${planSummaryHtml(res)}</div>
    <details class="plan-settings" id="plan-settings"${res.hasHistory ? "" : " open"}>
      <summary>Ajustar fecha y objetivo</summary>
      <form id="plan-form" novalidate>
        <label for="plan-date">Fecha de examen (opcional)</label>
        <input type="date" id="plan-date" name="examDate" min="${esc(today)}" value="${esc(settings.examDate)}" aria-describedby="plan-date-help">
        <p class="sub" id="plan-date-help">Para ${corto}. La oposición se cambia arriba. Mira la fecha oficial en Convocatorias.</p>
        <label for="plan-goal">Objetivo diario</label>
        <select id="plan-goal" name="dailyGoal">${DAILY_GOALS.map(n => `<option value="${n}"${n === settings.dailyGoal ? " selected" : ""}>${n} preguntas al día</option>`).join("")}</select>
        <div class="plan-form-actions"><button type="submit" class="plan-btn">Guardar plan</button>
          <button type="button" class="plan-btn soft" id="plan-clear">Quitar fecha</button></div>
        <p id="plan-status" class="sub" role="status"></p>
      </form>
    </details>
  </section>`;
}
// Guardar o validar no recarga ni repinta Inicio: solo se actualiza el resumen.
function wirePlan(ctx) {
  const form = get("plan-form");
  if (!form) return;
  const status = get("plan-status"), summary = get("plan-summary");
  const dateField = get("plan-date"), goalField = get("plan-goal");
  const say = (text, bad = false) => { status.textContent = text; status.classList.toggle("is-error", bad); };
  const save = () => {
    const check = validateSettings({ examDate: dateField.value, dailyGoal: goalField.value }, madridDay.format(new Date()));
    dateField.removeAttribute("aria-invalid"); goalField.removeAttribute("aria-invalid");
    if (!check.ok) {
      const field = check.errors.examDate ? dateField : goalField;
      field.setAttribute("aria-invalid", "true");
      say(check.errors.examDate ?? check.errors.dailyGoal, true);
      field.focus();
      return;
    }
    const saved = savePlanSettings(planStore, check.settings, ctx.program);
    ctx.input = { ...ctx.input, settings: saved.settings };
    summary.innerHTML = planSummaryHtml(resumenPlan(ctx.input));
    say(saved.persisted ? "Plan guardado." : "Plan guardado solo en esta sesión: el navegador no deja guardar en este dispositivo.");
  };
  form.onsubmit = event => { event.preventDefault(); save(); };
  get("plan-clear").onclick = () => { dateField.value = ""; save(); };
  summary.onclick = event => {
    const topic = event.target.closest("[data-plan-topic]");
    if (topic) { abrirGuiado(topic.dataset.planTopic, true); return; }
    if (event.target.closest("[data-plan-date]")) { get("plan-settings").open = true; dateField.focus(); }
  };
}

/* Semana de estudio (U2a en Inicio; U4-C la traslada a Mi progreso). */
function weekPanel(days = []) {
  const dayNames = ["Lun", "Mar", "Mié", "Jue", "Vie", "Sáb", "Dom"];
  const todayStr = madridDay.format(new Date());
  // Calendario del día de Madrid a mediodía UTC: sin saltos por huso ni cambio de hora.
  const today = new Date(`${todayStr}T12:00:00Z`);
  const mondayOffset = (today.getUTCDay() + 6) % 7;
  const activeDays = new Set(days);
  const week = Array.from({ length: 7 }, (_, i) => {
    const date = new Date(today);
    date.setUTCDate(today.getUTCDate() - mondayOffset + i);
    return { label: dayNames[i], day: date.getUTCDate(), done: activeDays.has(date.toISOString().slice(0, 10)), today: i === mondayOffset };
  });
  const streak = studyStreak(activeDays, todayStr);
  const todayCount = [...cards.values()].filter(card =>
    !excludedReviews.has(card.id) && card.updated > 0 && progress.studyDay(card.updated) === todayStr).length;
  const plan = semanaPlan(days);
  const icoCheck = `<svg class="ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m5 12 4 4L19 6"/></svg>`;
  return `<section class="panel pad gap" id="semana">
      <div class="split wrap"><h2>Esta semana</h2><span class="label">${streak ? `${streak} ${streak === 1 ? "día seguido" : "días seguidos"}` : "Sin racha aún"}</span></div>
      <div class="week gap">${week.map(day => `<div class="day">${day.label}<b class="${day.done ? "done " : ""}${day.today ? "today" : ""}"${day.done ? ' aria-label="Día de estudio"' : ""}>${day.done ? icoCheck : day.day}</b></div>`).join("")}</div>
      <div class="split gap"><strong>Objetivo diario</strong><span class="sub">${todayCount} de ${plan.goal} preguntas hoy</span></div>
      <div class="tight"><progress aria-label="Objetivo diario" value="${Math.min(todayCount, plan.goal)}" max="${plan.goal}"></progress></div>
      ${plan.html}
    </section>`;
}
// Autónoma: sin el módulo de plan (pruebas aisladas) quedan los 15 de siempre.
const semanaPlan = days => {
  try { if (typeof planParaSemana === "function") return planParaSemana(days); } catch { /* Sin plan legible. */ }
  return { goal: 15, html: "" };
};

function packPractices() {
  try { return JSON.parse(localStorage.getItem(packPracticeKey)) || {}; }
  catch { return {}; }
}

const packStateKey = (id, short) => short ? `${id}:15` : id;

// Un supuesto tiene una sola copia a medias, esté descargado o no.
function savedCase(id) {
  try { return JSON.parse(localStorage.getItem(casePracticeKey(id))); }
  catch { return null; }
}

function packPractice(pack, short = false) {
  const isCase = pack.kind === "caso" && !short;
  const saved = isCase ? savedCase(pack.id.slice(5)) : packPractices()[packStateKey(pack.id, short)];
  if (!saved?.questionIds?.[saved.index]) return null;
  return isCase ? { ...saved, packId: pack.id, packFile: pack.file, caseReturn: saved.caseReturn ?? "downloads" } : saved;
}

// Antes un supuesto descargado se guardaba aparte: se pasa a la clave del
// supuesto y, si hay dos copias, gana la más reciente.
function migrateCasePractices() {
  try {
    const stored = packPractices();
    const keys = Object.keys(stored).filter(key => key.startsWith("caso-"));
    if (!keys.length) return;
    for (const key of keys) {
      const { packId, packFile, ...old } = stored[key] ?? {};
      const id = key.slice(5).replace(/:15$/, "");
      const current = savedCase(id);
      if (old.questionIds?.[old.index] &&
          (!current?.questionIds?.[current.index] || (old.savedAt ?? 0) > (current.savedAt ?? 0))) {
        localStorage.setItem(casePracticeKey(id), JSON.stringify({ ...old, caseId: id }));
      }
      delete stored[key];
    }
    // Si algo falla antes, la copia antigua sigue donde estaba.
    localStorage.setItem(packPracticeKey, JSON.stringify(stored));
  } catch { /* Almacenamiento bloqueado o lleno. */ }
}
// fin de migrateCasePractices()

const caseMinutes = count => Math.max(10, count * 2);
// Tiempo que quedaba al salir; las copias antiguas solo traen la hora límite.
const timeLeft = saved => Math.max(0, saved.remaining ?? (saved.deadline - saved.savedAt || 0));

// El reloj sigue con lo que quedaba; agotado, pregunta antes de continuar.
async function resumeClock(saved, minutes) {
  if (!saved.timed) return { timed: false, deadline: undefined };
  let left = timeLeft(saved);
  if (!left) {
    const restart = await askConfirm({ title: "Tiempo agotado",
      message: "El cronómetro de este supuesto llegó a cero. Tus respuestas siguen guardadas.",
      confirmLabel: "Reiniciar tiempo", cancelLabel: "Seguir sin tiempo" });
    if (!restart) return { timed: false, deadline: undefined };
    left = minutes * 60_000;
  }
  return { timed: true, deadline: Date.now() + left };
}
// fin de resumeClock()

function savedPractice() {
  try {
    const saved = JSON.parse(localStorage.getItem(practiceKey));
    if (saved?.state?.mode === "study" &&
        Number.isInteger(saved.state.index) &&
        (saved.state.questionIds?.[saved.state.index] || saved.state.questions?.[saved.state.index]?.id)) return saved.state;
  } catch { /* La práctica también funciona con el almacenamiento bloqueado. */ }
  return null;
}

// Con alguna respuesta, perder la tanda cuesta trabajo.
const practiceStarted = state => Boolean(state?.completed) || Object.keys(state?.answers ?? {}).length > 0;

// La copia guardada de esta misma sesión: tanda general, de descarga o supuesto.
function storedPractice(state) {
  const stored = state.caseId ? savedCase(state.caseId)
    : state.packId ? packPractices()[packStateKey(state.packId, state.packShort)] : savedPractice();
  return stored?.id === state.id ? stored : null;
}

// Otra pestaña ha guardado respuestas que esta no tiene.
function newerPractice(state) {
  if (state.packRetry || state.correctionReplay) return null;
  const stored = storedPractice(state);
  return stored && (stored.revision ?? 0) > (state.revision ?? 0) ? stored : null;
}

// La tanda ya estaba guardada y su copia ha desaparecido o es de otra: se
// terminó o se sustituyó en otra pestaña.
function practiceReplaced(state) {
  if (!state.stored || state.packRetry || state.correctionReplay || storedPractice(state)) return false;
  // Con el almacenamiento bloqueado no se sabe: no es un conflicto.
  try { localStorage.getItem(practiceKey); return true; } catch { return false; }
}

// La revisión solo sube al cambiar esto: abrir o recorrer la tanda no la mueve.
const progressMark = saved => JSON.stringify([saved?.completed ?? 0, saved?.answers ?? {}, saved?.questionIds ?? []]);

function savePractice(state) {
  if ((!state.packId && !state.caseId && state.mode !== "study") || state.correctionReplay || state.packRetry) return "skipped";
  try {
    const { id, mode, title, questions, index, answers, continuous, completed, compact, recall, recallShown, mix, denom, context, guide, packId, packFile,
      newOnly, rememberIds, topicPractice, consulted, pdfZoom, pdfPinned, pdfClosed, motivos } = state;
    const saved = { id, mode, title, index, answers, continuous, completed, compact, recall, recallShown, motivos,
      mix, denom, context, guide, newOnly, rememberIds, topicPractice, consulted, pdfZoom, pdfPinned, pdfClosed,
      timed: Boolean(state.timed),
      // Se guarda lo que queda, no la hora límite: fuera de la sesión no corre.
      remaining: state.timed ? state.pausedRemaining ?? Math.max(0, state.deadline - Date.now()) : undefined,
      blocks: [...new Set(questions.map(q => q.b).filter(Boolean))],
      ratings: {}, savedAt: Date.now(), packShort: Boolean(state.packShort), sheetFilter: state.sheetFilter, caseReturn: state.caseReturn,
      prints: answerPrints(questions, answers) };
    saved.questionIds = questions.map(q => q.id);
    // Una pestaña atrasada no escribe sobre un avance más reciente ni recrea
    // una tanda terminada o sustituida.
    if (practiceReplaced(state) || newerPractice(state)) return "stale";
    saved.revision = (state.revision ?? 0) + Number(progressMark(storedPractice(state)) !== progressMark(saved));
    if (state.caseId) {
      localStorage.setItem(casePracticeKey(state.caseId), JSON.stringify({ ...saved, caseId: state.caseId }));
    } else if (packId) {
      const packStates = packPractices();
      packStates[packStateKey(packId, state.packShort)] = { ...saved, packId, packFile };
      localStorage.setItem(packPracticeKey, JSON.stringify(packStates));
    } else {
      // La tanda a medias no se sustituye hasta que la nueva tenga una respuesta.
      const previous = savedPractice();
      if (previous && previous.id !== state.id && practiceStarted(previous) && !practiceStarted(state)) return "skipped";
      localStorage.setItem(practiceKey, JSON.stringify({ state: saved }));
    }
    state.revision = saved.revision;
    // Solo en memoria: desde ahora su copia tiene que seguir existiendo.
    state.stored = true;
    return "saved";
  } catch { return "failed"; }
}

// Últimas tandas terminadas, con su fecha: importar una copia anterior no las
// vuelve a dejar a medias.
const finishedKey = "opofuente-tandas-terminadas-v1";

function noteFinished(id) {
  let previous;
  try { previous = JSON.parse(localStorage.getItem(finishedKey)); } catch { /* Lista ilegible: se rehace. */ }
  const rows = Object.entries({ ...previous, [id]: Date.now() }).sort((a, b) => b[1] - a[1]).slice(0, 50);
  try { localStorage.setItem(finishedKey, JSON.stringify(Object.fromEntries(rows))); }
  catch { /* Almacenamiento bloqueado o lleno. */ }
}

function clearSavedPractice(state, finished = false) {
  // Terminar en una pestaña atrasada no borra lo que sigue en otra.
  if (state.packRetry || state.correctionReplay || practiceReplaced(state) || newerPractice(state)) return;
  if (finished && (state.caseId || state.packId || state.mode === "study")) noteFinished(state.id);
  if (state.caseId) {
    try { localStorage.removeItem(casePracticeKey(state.caseId)); } catch { /* Almacenamiento bloqueado. */ }
    return;
  }
  if (state.packId) {
    const stored = packPractices();
    const key = packStateKey(state.packId, state.packShort);
    if (stored[key]?.id === state.id) {
      delete stored[key];
      try { localStorage.setItem(packPracticeKey, JSON.stringify(stored)); } catch { /* Almacenamiento bloqueado. */ }
    }
    return;
  }
  if (state.mode !== "study" || savedPractice()?.id !== state.id) return;
  try { localStorage.removeItem(practiceKey); } catch { /* Almacenamiento bloqueado. */ }
}

const examExpired = exam => Date.now() >= exam.deadline;
function examTimeLeft(exam) {
  if (examExpired(exam)) return "tiempo agotado";
  const minutes = Math.ceil((exam.deadline - Date.now()) / 60_000);
  return `${minutes === 1 ? "queda" : "quedan"} ${minutes} min`;
}

function studyTotalForProgram(program) {
  const scope = programScope(program);
  const rows = directory.studyIndex ?? [];
  if (!scope || !rows.length) return directory.counts?.con_clave;
  const total = rows.filter(([block, topic]) => matchesStudyScope(block, topic, scope))
    .reduce((sum, row) => sum + (Number(row[5]) || 0), 0);
  return total || directory.counts?.con_clave;
}

async function home() {
  const version = ++launchVersion;
  homeVersion = version;
  setSesion(null);
  if (initialDownloads) await initialDownloads;
  if (version !== launchVersion) return;
  getProgram();
  const due = [...cards.values()].filter(card => !excludedReviews.has(card.id) && progress.isDue(card)).length;
  const packRuns = [...savedDownloads.values()].flatMap(item => [packPractice(item), packPractice(item, true)]);
  // Un supuesto empezado se ofrece esté descargado o no.
  const caseRuns = (directory.cases ?? []).map(item => {
    const run = savedCase(item.id);
    return run?.questionIds?.[run.index] && practiceStarted(run) ? { ...run, caseId: item.id } : null;
  });
  // A igual fecha manda el orden: tanda general, descarga y supuesto sin ella.
  const saved = [savedPractice(), ...packRuns, ...caseRuns].filter(Boolean)
    .sort((a, b) => (b.savedAt ?? 0) - (a.savedAt ?? 0))[0];
  let paso = { programa: libraryChoice.program, temaId: null, temaLabel: null, apartadoId: null,
    tipo: "elegir", etiqueta: "Elegir tema", detalle: "" };
  let estudios = [];
  const diasPlan = Promise.resolve().then(() => progress.allStudyDays()).catch(() => []);
  try {
    estudios = await progress.allGuidedStudies();
    paso = siguientePaso(libraryChoice.program, estudios, directory?.pdfTopics ?? directory?.guidedSummary ?? []);
  } catch { /* Sin progreso guiado legible: Inicio usa la práctica guardada o el estado vacío. */ }
  if (version !== launchVersion) return;
  const pasoTema = paso.temaId ? (directory.pdfTopics ?? directory.guidedSummary ?? []).find(t => t.id === paso.temaId) ?? null : null;
  let planHtml = "", planCtx = null, planHasHistory = false;
  try {
    const input = planInput(await diasPlan, planTopic(paso, pasoTema));
    if (version !== launchVersion) return;
    planCtx = { input, program: libraryChoice.program };
    const planRes = resumenPlan(input);
    planHasHistory = Boolean(planRes.hasHistory);
    planHtml = planPanelHtml(planRes, input.settings, libraryChoice.program, input.today);
  } catch { /* El plan es un extra: Inicio sigue sin él. */ }
  const programaIds = new Set((directory.pdfTopics ?? directory.guidedSummary ?? []).filter(t => t.program === libraryChoice.program).map(t => t.id));
  const guidedTs = estudios.filter(row => programaIds.has(row?.id) && row.updated)
    .reduce((max, row) => Math.max(max, row.updated), 0);
  const guidedPrimary = Boolean(paso.temaId) && (!saved || (saved.savedAt ?? 0) <= guidedTs);
  const now = new Date();
  const fecha = civilDate.format(now).replace(/^\p{L}/u, c => c.toUpperCase());
  const icoBookmark = `<svg class="ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 3h12v18l-6-4-6 4z"/></svg>`;
  const icoArrow = `<svg class="ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 12h18m-7-7 7 7-7 7"/></svg>`;
  const icoList = `<svg class="ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M8 6h13M8 12h13M8 18h13M3 6h.1M3 12h.1M3 18h.1"/></svg>`;
  const icoCards = `<svg class="ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M7 8h14v12H7zM3 16V4h14M11 12h6m-6 4h3"/></svg>`;
  const icoChevron = `<svg class="ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m9 6 6 6-6 6"/></svg>`;
  const icoLogo = `<svg viewBox="0 0 40 40" aria-hidden="true"><rect width="40" height="40" rx="12" fill="#125346"/><path d="M10 20l3 9m4-15 5 15" stroke="white" fill="none" stroke-width="4.3" stroke-linecap="round"/><path d="m25 10 6 19" stroke="#d8f39c" stroke-width="4.3" stroke-linecap="round"/></svg>`;
  // Sin historial, Inicio enseña además de la lectura guiada los otros tres
  // caminos con su cifra real, y una línea de confianza sobria al pie.
  const sinHistorial = !guidedPrimary && !saved && !pausedExam;
  let totalTests = directory.counts?.con_clave;
  try { totalTests = studyTotalForProgram(libraryChoice.program); } catch { /* Pruebas aisladas sin catálogo de programas. */ }
  const totalCasos = (directory.cases?.length ?? 0) + (directory.openCases?.length ?? 0);
  const totalExamenes = directory.exams?.length;
  const accesosTiles = `
    <div class="panel tight home-start">
      <button type="button" class="tile" data-go="study">
        <span class="symbol">${icoList}</span>
        <span class="grow"><strong>Hacer un test</strong><small>${totalTests ? `${number.format(totalTests)} preguntas con respuesta` : "Preguntas de todos los programas"}</small></span>
        ${icoChevron}
      </button>
      <button type="button" class="tile" data-go="exam">
        <span class="symbol">${icoCards}</span>
        <span class="grow"><strong>Simulacros oficiales</strong><small>${totalExamenes ? `${number.format(totalExamenes)} exámenes completos` : "Exámenes oficiales completos"}</small></span>
        ${icoChevron}
      </button>
      <button type="button" class="tile" data-go="cases">
        <span class="symbol amber">${icoBookmark}</span>
        <span class="grow"><strong>Supuestos prácticos</strong><small>${totalCasos ? `${number.format(totalCasos)} supuestos` : "Casos prácticos de desarrollo y sistemas"}</small></span>
        ${icoChevron}
      </button>
    </div>`;
  // Diagnóstico inicial (TAI): se destaca en Inicio solo mientras no hay historial.
  // Con un diagnóstico guardado, Inicio muestra su resumen (ver prioridades / repetir) en lugar del aviso.
  let diagUltimo = "";
  try { diagUltimo = diagnosticoUltimo(); } catch { /* Sin resumen del diagnóstico, Inicio sigue igual. */ }
  const diagCta = diagUltimo || (libraryChoice.program === "tai-2026" && sinHistorial && !planHasHistory ? `
    <div class="panel tight home-diagnostico"><button type="button" class="tile" id="home-diagnostico" data-go="diagnostico">
      <span class="symbol">${icoList}</span>
      <span class="grow"><strong>Hacer diagnóstico inicial (20 preguntas)</strong><small>5 por bloque · sin penalización · te decimos por dónde empezar</small></span>
      ${icoChevron}
    </button></div>` : "");
  const inicioConfianza = (sinHistorial ?
    `<p class="home-trust sub">Gratis y sin registro · Tu progreso se guarda en este dispositivo. <button type="button" class="link" data-go="downloads">Descarga tus temas para estudiar sin conexión</button>.</p>` : "");
  const art = `<svg class="art" viewBox="0 0 340 310" fill="none" aria-hidden="true">
    <circle cx="209" cy="169" r="127" fill="#23594b"/><circle cx="208" cy="168" r="147" stroke="#60917b" stroke-dasharray="2 6"/>
    <circle cx="118" cy="94" r="40" fill="#daef9e"/><path d="M10 162h118M1 170h94M255 73h71m-55-8h58M38 115h50" stroke="#548575"/>
    <path d="M231 88V21" stroke="#d6e5bb" stroke-width="2"/><path d="M232 22q20-9 42 0v22q-23-8-42 0" fill="#d8f39c"/>
    <path d="M92 135h284v158H92z" fill="#0c382f"/><path d="m70 135 161-61 161 61Z" fill="#e2edca"/>
    <path d="m95 130 136-50 136 50Z" fill="#326654"/><path d="m117 126 114-41 114 41Z" fill="#95b598"/>
    <circle cx="231" cy="110" r="14" fill="#e2edca" stroke="#23594b" stroke-width="3"/>
    <path d="M77 138h320v7H77zm9 10h300v9H86z" fill="#a8c6a9"/>
    <path d="M86 274h300v7H86zm-10 9h304v7H76zm-10 9h300v7H66zm-10 9h300v9H56z" fill="#a9c5a5"/>
    <path d="M0 310q44-55 94-17 42-5 63 17" fill="#3d7963"/></svg>`;
  const cierre = closingSoon(withGsiEvent(directory.convocatorias?.events), libraryChoice.program, madridDay.format(now));
  const diaCierre = cierre ? dayLabel(cierre.event.end).replace(/ de \d{4}$/, "") : "";
  const avisoCierre = cierre ? `<div class="panel tight home-deadline"><button type="button" class="tile" data-go="agenda">
      <span class="symbol amber">${icoBookmark}</span>
      <span class="grow"><strong>Inscripción ${esc(programShort(libraryChoice.program))}: ${cierre.left ?
        `hasta el ${esc(diaCierre)} · ${cierre.left === 1 ? "queda 1 día" : `quedan ${cierre.left} días`}` :
        `cierra hoy, ${esc(diaCierre)}`}</strong><small>Comprueba el plazo oficial en Convocatorias</small></span>
      ${icoChevron}
    </button></div>` : "";
  const paratiCta = `<div class="panel tight home-parati"><button type="button" class="tile parati-cta" id="home-parati" data-go="parati">
      <span class="symbol">${icoCards}</span>
      <span class="grow"><strong>Estudiar para mí</strong><small>Sesión de 3, 6 o 10 min con tu repaso, tus fallos y tu temario</small></span>
      ${icoChevron}
    </button></div>`;
  const detallePaso = paso.detalle || "";
  const btnExam = pausedExam
    ? `<button type="button" class="action soft" id="resume-exam">${examExpired(pausedExam) ? "Tiempo agotado · Ver resultado" :
      `Continuar simulacro guardado · ${examTimeLeft(pausedExam)}`} ${icoArrow}</button>` : "";
  const btnIndex = pasoTema
    ? `<button type="button" class="action link" id="home-index">${icoList} Índice del tema</button>` : "";
  const feature = guidedPrimary ? `
    <section class="feature gap">${art}<div class="feature-copy">
      <p class="eyebrow row">${icoBookmark} Continúa donde lo dejaste</p>
      <h2 class="space">${esc(pasoTema.title)}</h2>
      ${detallePaso ? `<p class="tight sub">${esc(detallePaso)}</p>` : ""}
      <div class="gap row"><button type="button" class="action lime" id="resume-guided">${esc(paso.etiqueta)} ${icoArrow}</button>${btnExam || btnIndex}</div>
    </div></section>` : saved ? `
    <section class="feature gap">${art}<div class="feature-copy">
      <p class="eyebrow row">${icoBookmark} Continúa donde lo dejaste</p>
      <h2 class="space">${esc(saved.title)}</h2>
      <p class="tight sub">Pregunta ${saved.index + 1} de la tanda guardada</p>
      <div class="gap row">
        <button type="button" class="action lime" id="resume-practice">Continuar (pregunta ${saved.index + 1}) ${icoArrow}</button>${btnExam}
      </div>
    </div></section>` : pausedExam ? `
    <section class="feature gap">${art}<div class="feature-copy">
      <p class="eyebrow row">${icoBookmark} Continúa donde lo dejaste</p>
      <h2 class="space">${examExpired(pausedExam) ? "Simulacro sin entregar" : "Simulacro en curso"}</h2>
      <p class="tight sub">${examTimeLeft(pausedExam).replace(/^./, c => c.toUpperCase())}</p>
      <div class="gap row"><button type="button" class="action lime" id="resume-exam">${examExpired(pausedExam) ? "Tiempo agotado · Ver resultado" : "Continuar simulacro"} ${icoArrow}</button></div>
    </div></section>` : `
    <section class="feature gap">${art}<div class="feature-copy">
      <p class="eyebrow row">${icoBookmark} Empieza tu estudio</p>
      <h2 class="space">Elige un tema y lee por apartados</h2>
      <p class="tight sub">${paso.detalle ? esc(paso.detalle) : libraryChoice.program === "cyl-soporte-2026" ? "Lectura guiada con preguntas de control al final de cada apartado." : "Lectura guiada con un control de 5 preguntas al final de cada apartado."}</p>
      <div class="gap row"><button type="button" class="action lime" data-go="guided">${esc(paso.etiqueta)} ${icoArrow}</button></div>
    </div></section>`;
  setMain("home", `
  <div class="of-home">
    <div class="split wrap"><div><p class="home-brand" aria-hidden="true">${icoLogo}<span>Testario</span></p><p class="eyebrow">${esc(fecha)}</p><h1>Tu estudio de hoy</h1></div><label class="home-program-field"><span class="sr-only">Oposición activa</span><select id="home-program" aria-label="Oposición activa">${directoryPrograms().map(p => option(p.id, p.name)).join("")}</select></label>${avisoCierre}</div>
    ${progress.temporary ? `<p class="panel pad" role="status">${progress.temporaryNotice}</p>` : ""}
    ${paratiCta}${feature}${diagCta}${accesosTiles}
    ${due ? `<div class="panel tight"><button type="button" class="tile" id="home-review">
      <span class="symbol amber">${icoCards}</span>
      <span class="grow"><strong>Repasar pendientes (${number.format(due)})</strong><small>Repaso programado para hoy</small></span>
      ${icoChevron}
    </button></div>` : ""}
    ${planHtml}${inicioConfianza}
  </div>`);
  try { if (planCtx) wirePlan(planCtx); } catch { /* Sin plan, Inicio sigue igual. */ }
  try { enlazarDiagnosticoUltimo(); } catch { /* Idem. */ }
  offerUpdate();
  if (due) get("home-review").onclick = () => go("review");
  const homeProgram = get("home-program");
  if (homeProgram) {
    homeProgram.value = libraryChoice.program;
    homeProgram.onchange = () => { setProgram(homeProgram.value); home(); };
  }
  if (pausedExam && get("resume-exam")) get("resume-exam").onclick = resumeExam;
  if (guidedPrimary && pasoTema) get("resume-guided").onclick = () => abrirGuiado(paso.temaId, true);
  if (get("home-index")) get("home-index").onclick = () => abrirGuiado(paso.temaId, false);
  if (saved && get("resume-practice")) get("resume-practice").onclick = () => continuePractice(saved);
}

async function continuePractice(saved) {
  // Inicio pudo pintarse antes de que otra pestaña siguiera la tanda.
  saved = { ...saved, ...newerPractice(saved) };
  if (saved.packId) return startDownloadTest(savedDownloads.get(saved.packId), saved.packShort, saved);
  const stamp = ++launchVersion;
  try {
    if (saved.caseId) return await resumeCase(saved.caseId, saved, undefined, stamp);
    await prepareSession();
    if (stamp !== launchVersion) return;
    let complete = fullBank();
    const load = async blocks => {
      const rows = await questions(blocks);
      complete &&= !rows.partial;
      return new Map(rows.map(q => [q.id, q]));
    };
    const ids = saved.questionIds ?? saved.questions.map(q => q.id);
    let byId = await load(saved.blocks?.length ? saved.blocks : undefined);
    // Una pregunta que ya no está en sus bloques guardados puede haberse
    // movido: antes de darla por retirada se mira en todo el banco.
    if (complete && ids.some(id => !byId.has(id))) byId = await load();
    complete &&= fullBank();
    if (stamp !== launchVersion) return;
    const rows = ids.map(id => byId.get(id));
    const kept = rows.filter(q => q && usableForStudy(q));
    if (rows.some(q => !q) && !complete) return notify("Sin conexión faltan preguntas de esta tanda. Queda guardada: continúa cuando vuelvas a tener red.");
    if (!kept.length) {
      clearSavedPractice(saved);
      home();
      return notify("El banco se ha actualizado. No quedan preguntas con clave verificada en esta tanda. Tu historial se conserva.");
    }
    resumeSaved(saved, kept, rows.length - kept.length);
  } catch (error) { if (stamp === launchVersion) notify(error.message); }
}

const option = (value, text) => `<option value="${esc(value)}">${esc(text)}</option>`;
const blockOptions = () => option("", "Todos los bloques") + directory.blocks.map(b => option(b.id, b.name)).join("");
const countOptions = (numbers, selected = numbers[0]) => numbers.map(n =>
  `<option value="${n}" ${n === selected ? "selected" : ""}>${n}</option>`).join("");

// Algunas colecciones (GSI) traen las plantillas en las propias preguntas.
const acceptsProposals = exam => ["editorial", "propuesta"].includes(exam.keyOrigin) || exam.keyStatus === "propuesta";
const orientativePaper = exam => exam.keyOrigin === "editorial" ||
  (acceptsProposals(exam) && !exam.keyCounts?.definitiva && !exam.keyCounts?.provisional);
const paperTitle = exam => orientativePaper(exam) ? exam.title + " · Práctica orientativa" : exam.title;
const examTitle = ({ origin, partial, orientative }) => origin ? paperTitle(origin) :
  `Simulacro${orientative ? " · con orientativas" : ""}${partial ? " · solo descargas" : ""}`;
function paperRows(bank, exam) {
  return bank.filter(q => q.exam === exam.id && usableForStudy(q) &&
    (acceptsProposals(exam) || q.proof === "oficial" || q.keyStatus === "provisional" ||
      (q.proof === "fuente" && q.keyState === "cotejada_fuente")))
    .sort((a, b) => a.examOrder - b.examOrder);
}

function keyTag(exam) {
  if (orientativePaper(exam)) return " · Respuesta orientativa";
  if (exam.keyStatus === "propuesta" && exam.keyCounts?.provisional === exam.count) return " · Plantilla provisional";
  if (exam.keyStatus === "propuesta" && exam.keyCounts?.definitiva === exam.count) return " · Plantilla definitiva";
  if (["fuente", "cotejada_fuente"].includes(exam.keyStatus)) return " · Respuestas cotejadas con fuente";
  if (["definitiva", "oficial"].includes(exam.keyStatus)) return " · Plantilla oficial";
  if (exam.keyStatus === "provisional") return " · Plantilla provisional";
  if (["propuesta", "oficial_sin_etiqueta", "sin verificar", "practica", "ampliacion"].includes(exam.keyStatus)) return " · Respuesta orientativa";
  return "";
}

const civilDate = new Intl.DateTimeFormat("es-ES", { dateStyle: "long", timeZone: "Europe/Madrid" });
const madridDay = new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Madrid", dateStyle: "short" });
const dayLabel = day => /^\d{4}-\d{2}-\d{2}$/.test(day ?? "") ?
  civilDate.format(new Date(day + "T12:00:00Z")) : day;
const external = (href, name) => href?.startsWith("https://") ?
  `<a class="source" href="${esc(href)}" target="_blank" rel="noopener">${esc(name)}</a>` : "";

function agenda() {
  const data = directory.convocatorias;
  const events = withGsiEvent(data.events);
  const today = madridDay.format(new Date());
  setMain("agenda", heading("Convocatorias") + `<div class="of-extras">
    <div class="agenda-list">
      ${events.map(event => {
        const status = today < event.start ? "Próxima inscripción" : today <= event.end ? "Inscripción abierta" : "Inscripción cerrada";
        const statusClass = today < event.start ? "is-next" : today <= event.end ? "is-open" : "is-closed";
        return `<section class="panel">
          <div class="agenda-heading"><h2>${esc(event.title)}</h2><span class="agenda-status ${statusClass}">${status}</span></div>
          <dl class="agenda-dates">
            <div><dt>Apertura</dt><dd>${esc(dayLabel(event.start))}</dd></div>
            <div><dt>Cierre</dt><dd>${esc(dayLabel(event.end))}</dd></div>
            <div><dt>Examen</dt><dd>${esc(dayLabel(event.examDate) || "Fecha por confirmar")}</dd></div>
            <div><dt>Plazas</dt><dd>${number.format(event.places)}</dd></div>
          </dl>
          ${event.format ? `<p class="muted">${esc(event.format)}</p>` : ""}
          <div class="actions">
            ${today >= event.start && today <= event.end && event.apply?.startsWith("https://") ? `<a class="button primary" href="${esc(event.apply)}" target="_blank" rel="noopener">${esc(event.applyLabel || "Inscribirse")}</a>` : ""}
            ${external(event.deadlineSource, "Plazo oficial")}
            ${external(event.notice, event.noticeLabel || "Convocatoria")}
            ${external(event.guide, "Guía de inscripción del INAP")}
            ${external(event.follow, event.followLabel || "Seguimiento")}
          </div>
        </section>`;
      }).join("")}
      <section class="panel">
        <h2>Castilla y León</h2>
        <ul class="agenda-sources">${data.sources.map(source => `<li>${external(source.url, source.title)}</li>`).join("")}</ul>
      </section>
      ${(() => {
        const gsi = programEntry("gsi-2026");
        if (!gsi?.url || events.some(event => /gsi/i.test(event.title))) return "";
        return `<section class="panel"><div class="agenda-heading"><h2>GSI 2026</h2><span class="agenda-status is-next">Convocatoria</span></div>
          <p class="muted">Consulta la convocatoria y los plazos oficiales de Gestión de Sistemas e Informática.</p>
          <div class="actions">${external(gsi.url, "Convocatoria oficial")}</div></section>`;
      })()}
      <p class="muted">Fuentes consultadas el ${esc(dayLabel(data.checked))}.</p>
    </div></div>`);
}

function examArchive(form) {
  const entries = [...(directory.exams ?? []), ...(directory.convocatorias?.archive ?? [])].map(exam => ({
    ...exam, year: (/^\d{4}/.exec(exam.date ?? "") || /\b(?:19|20)\d{2}\b/.exec(exam.title))?.[0],
    query: searchKey(`${exam.title} ${exam.organizer ?? ""} ${exam.date ?? ""}`),
  })).sort((a, b) => (b.year ?? "").localeCompare(a.year ?? "") || a.title.localeCompare(b.title, "es"));
  const years = [...new Set(entries.map(exam => exam.year).filter(Boolean))];
  const filter = get("archive-form");
  // U9: sin exámenes que buscar, la tarjeta no se pinta (nada de tarjeta
  // con solo el título). Con contenido va abierta por defecto (ver marcado):
  // cerrada y sin marcador parecía una tarjeta vacía en la tablet.
  if (!entries.length) { filter?.closest("details")?.remove(); return; }
  filter.elements.year.innerHTML = option("", "Todos los años") + years.map(year => option(year, year)).join("");
  const results = get("archive-results");
  const status = get("archive-count");
  const pageSize = 18;
  let visible = pageSize;
  function render() {
    const terms = searchKey(filter.elements.query.value).split(" ").filter(Boolean);
    const year = filter.elements.year.value;
    const onlyKeys = filter.elements.keys.checked;
    const matches = entries.filter(exam => (!year || exam.year === year) &&
      (!onlyKeys || (!orientativePaper(exam) && exam.keyUrl?.startsWith("https://"))) &&
      terms.every(term => exam.query.includes(term)));
    status.textContent = matches.length ? `${number.format(matches.length)} ${matches.length === 1 ? "resultado" : "resultados"}` : "No hay exámenes para esos filtros.";
    results.innerHTML = matches.slice(0, visible).map((exam, index) => `
      <article class="archive-item">
        <div class="archive-info"><h2 id="archive-title-${index}">${esc(exam.title)}</h2>
          <p class="muted">${[dayLabel(exam.date) || exam.year, exam.organizer,
            exam.count ? `${number.format(exam.count)} preguntas disponibles${keyTag(exam)}` : exam.openCaseIds?.length ? "Práctica escrita" : "Consulta de documentos"]
            .filter(Boolean).map(esc).join(" · ")}</p>
        <div class="archive-links">
          ${external(exam.sourceUrl, exam.sourceUrl === exam.keyUrl
            ? (exam.keyStatus === "provisional" ? "Cuadernillo con respuestas por confirmar" : "Cuadernillo con respuestas")
            : "Cuadernillo o fuente")}
          ${exam.sourceUrl === exam.keyUrl ? "" : external(exam.keyUrl, orientativePaper(exam) ? "Referencia de las respuestas" :
            exam.keyStatus === "provisional" ? "Plantilla por confirmar" : "Plantilla")}
          ${external(exam.decisionUrl, "Resolución posterior")}
        </div></div>
        <div class="archive-actions">
          ${exam.count ? `<button type="button" class="button quiet" aria-describedby="archive-title-${index}" data-exam-choice="${esc(exam.id)}">${orientativePaper(exam) ? "Practicar" : "Seleccionar"}</button>` : ""}
          ${(exam.openCaseIds ?? []).map(id => {
            const practice = directory.openCases?.find(item => item.id === id);
            return practice ? `<button type="button" class="button quiet" aria-describedby="archive-title-${index}" data-archive-practice="${esc(id)}">${esc(exam.openCaseIds.length === 1 ? "Practicar" : practice.title.replace(/^.*? · /, ""))}</button>` : "";
          }).join("")}
        </div>
      </article>`).join("") + (visible < matches.length
        ? '<button type="button" class="button" id="archive-more">Ver más exámenes</button>' : "");
  }
  filter.onsubmit = event => {
    event.preventDefault();
    visible = pageSize;
    render();
    (results.querySelector(".archive-item button, .archive-item a") || status).focus();
  };
  filter.oninput = () => {
    visible = pageSize;
    render();
  };
  results.onclick = event => {
    if (event.target.closest("#archive-more")) {
      const start = visible;
      visible += pageSize;
      render();
      const next = results.querySelectorAll(".archive-item")[start];
      next?.querySelector("button, a")?.focus();
      return;
    }
    const practice = event.target.closest("[data-archive-practice]");
    if (practice) {
      // go() y openPractice() se anulan si corren a la vez; si mientras tanto
      // se pide otra sección, el supuesto ya no se abre.
      const opening = go("cases"), version = launchVersion;
      opening.then(() => { if (version === launchVersion) openPractice(practice.dataset.archivePractice); });
      return;
    }
    const selected = event.target.closest("[data-exam-choice]");
    if (!selected) return;
    const exam = entries.find(item => item.id === selected.dataset.examChoice);
    if (exam && orientativePaper(exam)) {
      startPaperStudy(exam);
      return;
    }
    form.elements.origin.value = selected.dataset.examChoice;
    form.elements.origin.onchange();
    form.elements.origin.focus({ preventScroll: true });
    form.scrollIntoView({ block: "start" });
  };
  render();
}

async function startPaperStudy(exam) {
  await go("study");
  return loadSession("study", async () => {
    const bank = await questions(exam.blocks);
    return { title: paperTitle(exam), partial: bank.partial,
      notice: bank.partial ? "Solo con tus descargas: pueden faltar preguntas de este examen." : "",
      rows: paperRows(bank, exam) };
  });
}

/* U7-I2 (consenso astra 4): programa activo (Inicio/Temas) → ámbito del
   selector de Tests. «Todos los programas» ("") no se preselecciona nunca:
   solo vale como elección expresa dentro de Tests. */
const studyScopeForProgram = program => programScope(program);

function matchesStudyScope(block, topic, scope) {
  if (scope === "tai") return /^b[1-4]$/.test(block) && !/^(?:gsi-2026-|g[1-4]-)/.test(topic ?? "");
  if (scope === "cyl") return topic?.startsWith("cyl-soporte-2026-");
  if (scope === "gsi") return /^(?:gsi-2026-|g[1-4]-)/.test(topic ?? "");
  if (scope === "technical") return block === "c1" && /^b[2-4]-/.test(topic ?? "");
  return true;
}

// Bloques del banco con preguntas de un ámbito; sin correspondencia, todos.
function scopeBlocks(scope) {
  const found = scope ? [...new Set((directory.studyIndex ?? [])
    .filter(([block, topic]) => matchesStudyScope(block, topic, scope)).map(([block]) => block))] : [];
  return found.length ? found : undefined;
}

function studyTopicOptions(available) {
  const groups = new Map();
  for (const entry of directory.topics) {
    if (!available.has(entry.id)) continue;
    const pdf = pdfTopicFor(entry.id);
    const entryProgram = programEntry(pdf?.program);
    const group = pdf?.program === "tai-2026" ? `TAI 2026 · Bloque ${entry.id[1]}` :
      pdf?.program === "cyl-soporte-2026" ? "Soporte informático · Castilla y León" :
      entryProgram ? entryProgram.name : "Otras convocatorias";
    if (!groups.has(group)) groups.set(group, []);
    groups.get(group).push(option(entry.id, pdf ? `${pdf.label} · ${pdf.title}` : entry.title));
  }
  return option("", "Todos los temas") + [...groups].map(([label, choices]) =>
    `<optgroup label="${esc(label)}">${choices.join("")}</optgroup>`).join("");
}

function studySetup() {
  const diagEnTai = getProgram() === DIAGNOSTICO_PROGRAMA;
  let diagUltimo = "";
  try { diagUltimo = diagnosticoUltimo(); } catch { /* Sin resumen del diagnóstico, Tests sigue igual. */ }
  setMain("study", heading("Tests", "Elige qué quieres practicar. Corrección inmediata, hoja de respuestas para moverte entre preguntas y PDF del tema al lado.") + `
    <div class="panel tight study-diagnostico"><button type="button" class="tile" id="study-diagnostico" data-go="diagnostico">
      <span class="grow"><strong>Hacer diagnóstico inicial (${DIAGNOSTICO_TOTAL} preguntas)</strong><small>${diagEnTai ? "5 por bloque de TAI · te decimos por dónde empezar" : "Disponible solo para TAI: al abrirlo podrás cambiar de oposición"}</small></span>
    </button></div>
    ${diagUltimo}
    <div class="study-presets" role="group" aria-label="Tests rápidos">
      <button type="button" class="study-preset" data-preset="quick"><strong>Tanda rápida</strong><small>15 nuevas · corrección inmediata</small></button>
      <button type="button" class="study-preset" data-preset="official"><strong>Oficiales recientes</strong><small>30 · oficiales y recientes primero</small></button>
      <button type="button" class="study-preset" data-preset="due"><strong>Repasar fallos y dudas</strong><small>Pendientes de repaso</small></button>
    </div>
    <p id="study-offline" class="muted" role="status"></p>
    <form id="study-form" class="panel pr-setup">
      <h2>Configurar test a medida</h2>
      <div class="form-grid">
        <label class="field">Programa<select name="scope">${option("", "Todos los programas")}${directoryPrograms().map(p => option(p.scope, p.name)).join("")}${option("technical", "Tecnología de otros exámenes C1")}</select></label>
        <label class="field">Tema<select name="topic">${option("", "Todos los temas")}</select></label>
        <label class="field">Cantidad<select name="count">${[15, 30, 50, 80].map(n =>
          option(n, `${n} preguntas`)).join("")}${option("continua", "Todas las pendientes")}</select></label>
      </div>
      <details class="study-more">
        <summary>Más opciones</summary>
        <fieldset><legend>Filtro de banco</legend>
        <div class="form-grid">
          <label class="field">Bloque<select name="block">${blockOptions()}</select></label>
          <label class="field">Concepto<select name="tag">${option("", "Todos los conceptos")}</select></label>
        </div>
        <div class="actions">
          <label><input name="explained" type="checkbox"> Solo preguntas con explicación</label>
          ${directory.pdfBase ? `<label><input name="theory" type="checkbox"> Solo preguntas con PDF del tema</label>` : ""}
        </div></fieldset>
        <fieldset><legend>Modo de sesión</legend>
        <div class="form-grid">
          <label class="field">Preguntas<select name="queue">${option("new", "Solo nuevas")}${option("due", "Repaso pendiente")}${option("all", "Cualquiera")}</select></label>
          <label class="field">Presentación<select name="presentation">${option("test", "Test con corrección inmediata")}${option("cards", "Tarjetas rápidas")}
            ${option("recall", "Recordar antes de ver las opciones")}</select></label>
          <label class="field">Orden<select name="order">${option("official", "Oficiales y recientes primero")}${option("recent", "Ponderar exámenes recientes")}
            ${option("mix", "Alternar temas")}${option("random", "Aleatorio sin prioridad")}</select></label>
        </div></fieldset>
        <p class="muted bank-coverage" id="bank-coverage"></p>
        <button type="button" class="button quiet" id="study-pack" hidden>Descargar selección</button>
      </details>
      <div class="actions"><button class="button primary" id="study-start">Empezar test</button><button type="button" class="button quiet" id="study-printable">Vista imprimible</button><small id="available-count" aria-live="polite"></small></div>
    </form>`);
  try { enlazarDiagnosticoUltimo(); } catch { /* Idem. */ }
  const form = get("study-form");
  const offlineNote = get("study-offline");
  Promise.resolve(initialDownloads).then(() => {
    if (!offlineNote?.isConnected || android || studyOnline() || savedDownloads.size) return;
    offlineNote.innerHTML = 'Sin conexión y sin material descargado: no hay preguntas que cargar. Conéctate y guarda temas o bloques en <button type="button" class="link" data-go="downloads">Descargas</button>.';
  });
  const { block, topic, tag, explained, theory, scope, count: size, order, presentation, queue } = form.elements;
  let pool;
  const baseRows = (rows, data) => rows.filter(p => inStudyBank(p) &&
    matchesStudyScope(p.b, p.t, data.get("scope")) &&
    (!data.get("block") || p.b === data.get("block")) &&
    (!data.get("topic") || p.t === data.get("topic")) &&
    (!data.get("tag") || p.tags?.includes(data.get("tag"))));
  const filtered = (rows, bank, data) => {
    const candidates = rows.filter(p => (!data.get("explained") || p.x) && (!data.get("theory") || questionPdfTopic(p)));
    if (data.get("queue") === "new") return pendingQuestions(candidates, bank, cards);
    if (data.get("queue") === "due") return candidates.filter(p => cards.get(p.id) && progress.isDue(cards.get(p.id)));
    return candidates;
  };
  function showActualCount() {
    if (!pool) return;
    const data = new FormData(form);
    const selected = baseRows(pool, data);
    const remaining = new Set(filtered(selected, pool, data).map(questionKey)).size;
    const coverage = questionCoverage(selected, questionPdfTopic, sectionForQuestion);
    get("available-count").textContent = `${number.format(remaining)} ${queue.value === "new" ? "nuevas" : "disponibles"}`;
    get("bank-coverage").textContent = coverage.total ?
      (directory.pdfBase ?
        `${number.format(coverage.pdf)} de ${number.format(coverage.total)} preguntas tienen temario en PDF · ${number.format(coverage.linked)} con apartado concreto · ${number.format(coverage.suggested)} con página orientativa` :
        `${number.format(coverage.pdf)} de ${number.format(coverage.total)} preguntas tienen tema de estudio relacionado`) : "";
    get("study-start").disabled = !remaining;
  }
  function updateFilters() {
    const available = (directory.studyIndex ?? []).filter(([b, t, , x, related]) =>
      matchesStudyScope(b, t, scope.value) && (!explained.checked || x) && (!theory?.checked || related));
    const blocks = new Set(available.map(row => row[0]));
    const blockCounts = new Map();
    for (const row of available) blockCounts.set(row[0], (blockCounts.get(row[0]) ?? 0) + (row[5] ?? 0));
    const hasBlock = id => blocks.has(id) && (blockCounts.get(id) ?? 0) >= 5;
    const chosenBlock = block.value;
    block.innerHTML = option("", "Todos los bloques") + directory.blocks.filter(b => hasBlock(b.id))
      .map(b => option(b.id, b.name)).join("");
    if (hasBlock(chosenBlock)) block.value = chosenBlock;
    const rows = available.filter(([b, , , x, related]) =>
      (!block.value || block.value === b) && (!explained.checked || x) && (!theory?.checked || related));
    const topics = new Set(rows.map(row => row[1]).filter(Boolean));
    const chosenTopic = topic.value;
    topic.innerHTML = studyTopicOptions(topics);
    if (topics.has(chosenTopic)) topic.value = chosenTopic;
    topic.disabled = !topics.size;
    const scoped = rows.filter(([, t]) => !topic.value || t === topic.value);
    const tags = new Set(scoped.flatMap(([, , values]) => values).filter(value => {
      const assigned = directory.tagTopics?.[value] ?? "";
      if (topic.value && assigned) return topic.value.startsWith("cyl-") ||
        (assigned.includes("-") ? assigned === topic.value : topic.value.startsWith(assigned + "-"));
      return !block.value || !assigned || ["c1", "cyl", "sin"].includes(block.value) || assigned.split("-")[0] === block.value;
    }));
    const chosenTag = tag.value;
    tag.innerHTML = option("", tags.size ? "Todos los conceptos" : "Sin conceptos en esta selección") +
      Object.entries(directory.tags).filter(([id]) => tags.has(id)).map(([k, v]) => option(k, v)).join("");
    if (tags.has(chosenTag)) tag.value = chosenTag;
    tag.disabled = !tags.size;
    const count = scoped.filter(([, , tags]) => !tag.value || tags.includes(tag.value))
      .reduce((sum, row) => sum + row[5], 0);
    get("available-count").textContent = `${number.format(count)} preguntas disponibles`;
    get("study-start").disabled = !count;
    const topicPack = topic.value && pdfTopicFor(topic.value);
    const packId = topicPack ? `tema-${topicPack.id}` : block.value && `bloque-${block.value}`;
    const download = get("study-pack");
    download.hidden = android || !packId || !directory.downloads?.some(pack => pack.id === packId);
    download.dataset.packGo = packId || "";
    download.textContent = topicPack ? "Descargar el tema completo" : "Descargar el bloque completo";
    const full = size.querySelector('[value="continua"]');
    full.textContent = queue.value === "new" ? "Todas las pendientes" : "Todas las disponibles";
    showActualCount();
  }
  if (studyFilters) {
    scope.value = studyFilters.get("scope");
    size.value = studyFilters.get("count");
    order.value = studyFilters.get("order");
    queue.value = studyFilters.get("queue") || "new";
    presentation.value = studyFilters.get("presentation");
    explained.checked = studyFilters.has("explained");
    if (theory) theory.checked = studyFilters.has("theory");
    for (const element of [block, topic, tag]) {
      updateFilters();
      const saved = studyFilters.get(element.name);
      if (Array.from(element.options).some(option => option.value === saved)) element.value = saved;
    }
  } else if (studyScopePreselect) scope.value = studyScopePreselect;
  else scope.value = programScope(getProgram()) || scope.value;
  if (studyScopePreselect) studyScopePreselect = "";
  updateFilters();
  // U8 (deepseek 1): el banco (30,9 MB) no se carga al abrir Tests. Los
  // recuentos del formulario salen del índice; el banco solo se pide al
  // personalizar o al empezar el test.
  // Carga acotada: solo los bloques de la selección (bloque, tema o ámbito
  // del índice). Con «solo nuevas» se añaden los bloques con intentos
  // registrados, para que el conjunto de vistas coincida con el banco entero.
  let poolKey = "";
  const wantedFor = data => {
    if (data.get("block")) return [data.get("block")];
    if (data.get("topic")) return blocksForTopics(new Set([data.get("topic")]));
    const scope = data.get("scope");
    if (scope) {
      const wanted = new Set();
      for (const [block, topic] of directory.studyIndex ?? []) {
        if (matchesStudyScope(block, topic, scope)) wanted.add(block);
      }
      if (wanted.size) return [...wanted];
    }
    return undefined;
  };
  const wantedKeyFor = data => {
    const wanted = wantedFor(data);
    const topic = data.get("topic");
    const pdf = topic && pdfTopicFor(topic);
    const edition = pdf && topicEdition(pdf);
    const seenBlocks = data.get("queue") === "new"
      ? [...new Set([...cards.values()].filter(card => card.attempts > 0).map(card => card.block)
        .filter(block => directory.blocks.some(entry => entry.id === block)))].sort() : [];
    return [ (wanted ?? directory.blocks.map(block => block.id)).slice().sort().join(","), seenBlocks.join(","),
      topic, edition?.current?.file, edition?.selected?.file ].join("|");
  };
  const topicPackRows = async data => {
    const topicId = data.get("topic");
    if (!topicId) return null;
    try { await ensureLazy(["downloads"]); } catch { /* Sin red: vale la copia guardada. */ }
    const pdf = pdfTopicFor(topicId);
    if (!pdf) return null;
    // Con el bloque completo evitamos leer una segunda copia del tema.
    const wanted = wantedFor(data);
    if (!fullBank() && wanted?.length && !missingBlocks(wanted).length) return null;
    const result = await loadTopicPack(pdf).catch(() => null);
    if (!result) return null;
    const rows = packRows(result.material);
    return result.previous ? Object.assign(rows.slice(), { previousEdition: true }) : rows;
  };
  const bloquesPreset = count => {
    const opciones = shuffle([...block.options].map(opt => opt.value).filter(Boolean));
    const porBloque = new Map();
    for (const [b, , , , , n] of directory.studyIndex ?? []) porBloque.set(b, (porBloque.get(b) ?? 0) + (n ?? 0));
    const suficiente = id => (porBloque.get(id) ?? 0) >= count;
    return opciones.sort((a, b) => Number(suficiente(b)) - Number(suficiente(a)));
  };

  // En red basta normalmente un bloque. Sin red, los packs de tema pueden
  // cubrir varios bloques: se comprueban las preguntas reales una sola vez.
  async function presetSelection(data, blocks, seenBlocks, official) {
    await initialDownloads;
    const select = (bank, options) => {
      const rows = filtered(baseRows(bank, data), bank, data);
      const chosen = options.find(id => rows.some(p => p.b === id && (!official || officialKey(p))));
      return { bank, chosen, rows: rows.filter(p => p.b === chosen) };
    };
    const wanted = ids => [...new Set([...ids, ...seenBlocks])];
    if (!fullBank()) return select(await questions(wanted(blocks)), blocks);
    let selection;
    for (const id of blocks) {
      let bank;
      try {
        bank = await questions(wanted([id]));
      } catch (error) {
        if (!savedDownloads.size) throw error;
      }
      if (bank) {
        selection = select(bank, [id]);
        if (selection.chosen) return selection;
        if (!bank.partial) continue;
      }
      // Wifi sin salida: no encadenar un tiempo de espera por bloque.
      const all = wanted(blocks);
      return select(partialRows(await downloadedQuestions(all), all), blocks);
    }
    return selection;
  }

  const cargarBanco = () => {
    const data = new FormData(form);
    const key = wantedKeyFor(data);
    if (pool && poolKey === key) { showActualCount(); return; }
    const wanted = wantedFor(data);
    const seenBlocks = data.get("queue") === "new"
      ? [...new Set([...cards.values()].filter(card => card.attempts > 0).map(card => card.block)
        .filter(block => wanted?.includes(block) === false))].filter(Boolean) : [];
    const loadBlocks = wanted ? [...new Set([...wanted, ...seenBlocks])] : undefined;
    const counter = get("available-count");
    if (counter) counter.textContent = "Cargando banco…";
    const load = topicPackRows(data).then(packRowsFound => packRowsFound ?? questions(loadBlocks));
    load.then(rows => {
      if (!form.isConnected) return;
      if (wantedKeyFor(new FormData(form)) !== key) {
        // El catálogo perezoso o un 404 puede haber cambiado la edición.
        if (wantedKeyFor(data) !== key) cargarBanco();
        return;
      }
      pool = rows;
      poolKey = key;
      showActualCount();
      if (rows.partial || rows.previousEdition) poolKey = ""; // Se vuelve a pedir al empezar.
    }).catch(() => { showActualCount(); });
  };
  form.addEventListener("change", event => {
    updateFilters();
    studyFilters = new FormData(form);
    // Cantidad, orden y presentación no cambian el banco: no recargar.
    if (!["count", "order", "presentation"].includes(event.target.name)) cargarBanco();
  });
  // Solo el botón «Oficiales recientes» restringe la procedencia.
  let activePreset = "";
  document.querySelectorAll(".study-preset").forEach(btn => {
    btn.onclick = () => {
      const preset = btn.dataset.preset;
      if (preset === "due") {
        // Mismo recorrido que en Repaso: carga los bloques de las tarjetas.
        const due = [...cards.values()].filter(card => !excludedReviews.has(card.id) && progress.isDue(card));
        return due.length ? startReview(due, "Repaso programado") :
          notify("No tienes repaso pendiente. Cuando falles o marques una duda, aparecerá aquí.");
      }
      const resumen = btn.querySelector("small");
      const textoOriginal = resumen?.textContent;
      if (resumen) resumen.textContent = "Cargando preguntas…";
      btn.setAttribute("aria-busy", "true");
      btn.disabled = true;
      setTimeout(() => { if (btn.isConnected) { btn.disabled = false; btn.removeAttribute("aria-busy"); if (resumen && textoOriginal) resumen.textContent = textoOriginal; } }, 2500);
      if (preset === "quick") { queue.value = "new"; size.value = "15"; order.value = "recent"; presentation.value = "test"; }
      if (preset === "official") { queue.value = "all"; size.value = "30"; order.value = "official"; presentation.value = "test"; }
      updateFilters();
      activePreset = preset;
      form.requestSubmit();
      activePreset = "";
    };
  });
  ensureLazy(["downloads"]).then(() => { if (form.isConnected) updateFilters(); }).catch(() => {});
  if (get("study-printable")) get("study-printable").onclick = event => preparePrintable(event.currentTarget, async current => {
    const data = new FormData(form);
    const chosen = data.get("block");
    const key = wantedKeyFor(data);
    const bank = pool && poolKey === key ? pool : await topicPackRows(data) ?? await (async () => {
      const wanted = wantedFor(data);
      const seenBlocks = data.get("queue") === "new"
        ? [...new Set([...cards.values()].filter(card => card.attempts > 0).map(card => card.block)
          .filter(block => directory.blocks.some(entry => entry.id === block)))] : [];
      return questions(wanted ? [...new Set([...wanted, ...seenBlocks])] : undefined);
    })();
    const availableRows = filtered(baseRows(bank, data), bank, data);
    const full = data.get("count") === "continua";
    const limit = full ? availableRows.length : Number(data.get("count"));
    const name = pdfTopicFor(data.get("topic"))?.title ?? directory.topics.find(t => t.id === data.get("topic"))?.title ??
      directory.blocks.find(b => b.id === chosen)?.name;
    const order = data.get("order");
    const rows = order === "mix" ? mixTopics(studySample(availableRows, availableRows.length, true), limit) :
      studySample(availableRows, limit, order === "official" ? "official" : order === "recent");
    if (current()) printableView(rows, name || "Test de estudio", () => studySetup());
  });
  form.onsubmit = e => {
    e.preventDefault();
    const data = new FormData(form);
    studyFilters = data;
    const official = activePreset === "official";
    const blocks = activePreset && !topic.value && !block.value ? bloquesPreset(Number(data.get("count"))) : [];
    loadSession("study", async () => {
      if (official && !directory.exams) throw Error("No se pudo cargar la procedencia de las claves. Comprueba la conexión.");
      const seenBlocks = data.get("queue") === "new"
        ? [...new Set([...cards.values()].filter(card => card.attempts > 0).map(card => card.block)
          .filter(block => directory.blocks.some(entry => entry.id === block)))] : [];
      let chosen = data.get("block"), bank, rows;
      if (blocks.length) {
        ({ chosen, bank, rows } = await presetSelection(data, blocks, seenBlocks, official));
      } else {
        const wanted = wantedFor(data);
        bank = pool && poolKey === wantedKeyFor(data) ? pool : await topicPackRows(data) ??
          await questions(wanted ? [...new Set([...wanted, ...seenBlocks])] : undefined);
        rows = filtered(baseRows(bank, data), bank, data);
      }
      const full = data.get("count") === "continua";
      const count = full ? rows.length : Number(data.get("count"));
      const order = data.get("order");
      const presentation = data.get("presentation");
      const name = pdfTopicFor(data.get("topic"))?.title ?? directory.topics.find(t => t.id === data.get("topic"))?.title ??
        directory.blocks.find(b => b.id === chosen)?.name;
      const recent = official ? officialSample(rows.filter(officialKey), bank, cards, count) : null;
      const short = !recent || recent.rows.length >= count || bank.partial ? "" : !recent.rows.length ?
        "No hay preguntas con clave oficial para esta selección." :
        `Solo hay ${recent.rows.length === 1 ? "1 pregunta" : `${number.format(recent.rows.length)} preguntas`} con clave oficial para esta selección.`;
      const repeated = !recent?.repeated ? "" : recent.repeated === recent.rows.length ?
        "Ya has respondido las oficiales de esta selección: se repiten, empezando por las que hace más que contestaste." :
        `Quedaban pocas oficiales sin responder: ${recent.repeated === 1 ? "1 pregunta de esta tanda es repetida" :
          `${number.format(recent.repeated)} preguntas de esta tanda son repetidas`}.`;
      const notice = [short, repeated].filter(Boolean).join(" ");
      return { title: name || "Test de estudio", partial: bank.partial, newOnly: data.get("queue") === "new", rememberIds: full,
        compact: presentation !== "test", recall: presentation === "recall", mix: order === "mix", notice,
        rows: recent ? recent.rows : order === "mix" ? mixTopics(studySample(rows, rows.length, true), count) :
          studySample(rows, count, order === "official" ? "official" : order === "recent") };
    });
  };
}

/* Defecto por programa (indice.json → programs: TAI 80 preguntas y 120 min
   para 100 −1/3; CyL 80 en 97 min −1/4; GSI 100 en 100 min −1/3). Manda el
   programa del formulario; «Todos los programas» (scope vacío) usa la oposición
   activa. Los minutos siguen el ritmo del examen para las preguntas pedidas. */
const timedQuestions = (entry, exam) => exam.timedQuestions ??
  fallbackPrograms.find(p => p.id === entry?.id)?.exam.timedQuestions ?? exam.questions; // Índice anterior al campo.
const pacedMinutes = (count, minutes, timed) => Math.min(240, Math.max(1, Math.round(count * minutes / timed)));
const formatoSimulacro = (scope, count) => {
  const entry = directoryPrograms().find(p => scope && p.scope === scope) ?? programEntry(getProgram());
  const exam = entry?.exam ?? fallbackPrograms[0].exam;
  const timed = timedQuestions(entry ?? fallbackPrograms[0], exam);
  const minutes = pacedMinutes(Number(count) || exam.questions, exam.minutes, timed);
  return { questions: exam.questions, minutes, denom: exam.denom, official: exam.minutes, timed };
};
const paceNote = (count, { minutes, official, timed }) => Number(count) === timed ? "" :
  `${minutes} min: ${Number(count) < timed ? "parte proporcional de" : "al ritmo de"} los ${official} oficiales.`;

const examGroup = e => {
  const texto = `${e.id} ${e.title} ${e.organizer ?? ""}`;
  if (e.program === "gsi-2026" || /\bGSI\b/.test(texto)) return "GSI";
  if (e.program === "cyl-soporte-2026" || /CyL|Castilla y León|Soporte/i.test(texto)) return "Soporte CyL";
  if (e.program === "tai-2026" || /\bTAI\b/.test(texto)) return "TAI";
  return "Otros organismos C1";
};

/* Sin duración o penalización publicadas, un examen toma las del programa al que
   pertenece (no las de la oposición activa); los de otros organismos, las de TAI. */
const formatoExamen = paper => {
  const [scope, ref] = { GSI: ["gsi", "GSI"], "Soporte CyL": ["cyl", "Soporte CyL"] }[examGroup(paper)] ?? ["tai", "TAI"];
  const entry = directoryPrograms().find(p => p.scope === scope) ?? fallbackPrograms[0];
  const { minutes, denom } = entry.exam;
  return { ref, denom: paper.denom ?? denom,
    minutes: paper.minutes ?? pacedMinutes(paper.count, minutes, timedQuestions(entry, entry.exam)) };
};

function examOptionTitles(exams) {
  const groups = new Map();
  for (const exam of exams) {
    if (!groups.has(exam.title)) groups.set(exam.title, []);
    groups.get(exam.title).push(exam.id);
  }
  const titles = new Map();
  for (const [title, ids] of groups) {
    ids.sort((a, b) => a.localeCompare(b, "es", { numeric: true }));
    const cases = ids.map(id => /-s(\d+)$/.exec(id)?.[1]);
    const numberedCases = cases.every(Boolean) && new Set(cases).size === ids.length;
    ids.forEach((id, i) => {
      const suffix = numberedCases ? `supuesto ${cases[i]}` : `modelo ${i + 1}`;
      titles.set(id, ids.length > 1 ? `${title} · ${suffix}` : title);
    });
  }
  return titles;
}

// `ajustes`: lo elegido antes de abrir la hoja imprimible, para volver a ello.
function examSetup(ajustes) {
  const formato = formatoSimulacro();
  const examGroups = new Map();
  const exams = directory.exams ?? [];
  const titles = examOptionTitles(exams);
  for (const e of exams) {
    if (!examGroups.has(examGroup(e))) examGroups.set(examGroup(e), []);
    examGroups.get(examGroup(e)).push(option(e.id, `${titles.get(e.id)} (${e.count})${keyTag(e)}${e.programTopics ? ` · programa de ${e.programTopics} temas` : ""}`));
  }
  const examGroupOrder = ["TAI", "GSI", "Soporte CyL", "Otros organismos C1"];
  setMain("exam", heading("Simulacro cronometrado", "Puedes cambiar o dejar en blanco las respuestas hasta que entregues.") + `<div class="of-extras">
    ${pausedExam ? `<section class="panel"><h2>${examExpired(pausedExam) ? "Simulacro sin entregar" : "Simulacro en curso"}</h2><p class="muted">${esc(pausedExam.title)} · ${
      examTimeLeft(pausedExam)}${examExpired(pausedExam) ? "" : "; el tiempo sigue corriendo"}.</p>
      <div class="actions"><button type="button" class="button primary" id="exam-resume">${examExpired(pausedExam) ? "Ver resultado" : "Continuar simulacro"}</button>
      <button type="button" class="button quiet" id="exam-discard">Descartar simulacro</button></div></section>` : ""}
    <form id="exam-form" class="panel">
      <div class="form-grid">
        <label class="field span-two">Origen<select name="origin">
          ${option("", "Preguntas aleatorias con clave oficial")}
          ${examGroupOrder.filter(name => examGroups.has(name)).map(name => `<optgroup label="${esc(name)}">${examGroups.get(name).join("")}</optgroup>`).join("")}
        </select></label>
        <label class="field" id="exam-block">Bloque<select name="block">${blockOptions()}</select></label>
        <label class="field" id="exam-program">Programa<select name="program">${option("", "Todos los programas")}${directoryPrograms().map(p => option(p.scope, p.name)).join("")}</select></label>
        <label class="field" id="exam-length">Preguntas<select name="count">${countOptions([15, 30, 50, 80, 100], formato.questions ?? 80)}</select></label>
        <label class="field">Duración (minutos)<input name="minutes" type="number" min="1" max="240" value="${formato.minutes}" required></label>
        <label class="field">Penalización por fallo<select name="denom">${[[3, "−1/3 de un acierto"], [4, "−1/4 de un acierto"], [2, "−1/2 de un acierto"], [0, "Sin penalización"]].map(([value, label]) => `<option value="${value}"${value === formato.denom ? " selected" : ""}>${label}</option>`).join("")}</select></label>
        <label id="exam-orientative"><input type="checkbox" name="orientativas"> Incluir orientativas</label>
      </div>
      <div class="actions"><button class="button primary">Iniciar simulacro</button><button type="button" class="button quiet" id="exam-printable">Vista imprimible</button></div>
      <p class="muted" id="exam-note" aria-live="polite">${["Preguntas con clave oficial del banco.", paceNote(formato.questions, formato)].filter(Boolean).join(" ")}</p>
    </form>
    <details class="panel exam-archive" open>
      <summary>Buscar exámenes en el archivo</summary>
      <form id="archive-form" class="archive-filters">
        <label class="field">Organismo o examen<input type="search" name="query" enterkeyhint="search"></label>
        <label class="field">Año<select name="year"></select></label>
        <label><input type="checkbox" name="keys"> Con plantilla enlazada</label>
      </form>
      <p class="muted" id="archive-count" role="status" tabindex="-1"></p>
      <div id="archive-results"></div>
    </details></div>`);
  const form = get("exam-form");
  const { block, program } = form.elements;
  // Solo los bloques con preguntas del programa elegido.
  const programBlocks = () => {
    const chosen = block.value;
    const own = new Set((directory.studyIndex ?? []).filter(([b, t]) => matchesStudyScope(b, t, program.value)).map(([b]) => b));
    block.innerHTML = option("", "Todos los bloques") + directory.blocks.filter(b => !program.value || own.has(b.id))
      .map(b => option(b.id, b.name)).join("");
    block.value = !program.value || own.has(chosen) ? chosen : "";
  };
  // La oposición activa viene elegida; «Todos los programas» es elección expresa.
  program.value = programScope(getProgram());
  // Cambiar de programa trae su formato de examen, sin tocar la oposición activa.
  program.onchange = () => {
    programBlocks();
    const formato = formatoSimulacro(program.value);
    form.elements.count.innerHTML = countOptions([15, 30, 50, 80, 100], formato.questions ?? 80);
    form.elements.minutes.value = formato.minutes;
    form.elements.denom.value = String(formato.denom);
    showBankNote();
  };
  programBlocks();
  const bankNote = () => {
    const formato = formatoSimulacro(program.value, form.elements.count.value);
    return [form.elements.orientativas.checked ?
      "Incluye respuestas orientativas, sin plantilla oficial." : "Preguntas con clave oficial del banco.",
    // Con minutos escritos a mano, la proporción ya no describe el reloj.
    Number(form.elements.minutes.value) === formato.minutes ? paceNote(form.elements.count.value, formato) : "",
    ].filter(Boolean).join(" ");
  };
  const showBankNote = () => { if (!form.elements.origin.value) get("exam-note").textContent = bankNote(); };
  // Cambiar la cantidad recalcula el tiempo; cambiar de bloque no.
  form.elements.count.onchange = () => {
    form.elements.minutes.value = formatoSimulacro(program.value, form.elements.count.value).minutes;
    showBankNote();
  };
  form.elements.minutes.oninput = showBankNote;
  form.elements.origin.onchange = () => {
    const official = Boolean(form.elements.origin.value);
    get("exam-block").hidden = official;
    get("exam-program").hidden = official;
    get("exam-length").hidden = official;
    get("exam-orientative").hidden = official;
    const chosen = (directory.exams ?? []).find(paper => paper.id === form.elements.origin.value);
    const formato = chosen ? formatoExamen(chosen) : formatoSimulacro(program.value, form.elements.count.value);
    form.elements.minutes.value = formato.minutes;
    form.elements.denom.value = String(formato.denom);
    get("exam-note").innerHTML = chosen ? [
      chosen.keyStatus && keyTag(chosen) ? `${esc(keyTag(chosen).replace(" · ", ""))}.` : "",
      chosen.annulled?.length ? `Anuladas: ${esc(chosen.annulled.join(", "))}.` : "",
      chosen.reserveUsed?.length ? `Reservas activadas: ${esc(chosen.reserveUsed.join(", "))}.` : "",
      chosen.simulationNote ? esc(chosen.simulationNote) :
        chosen.excluded ? `${number.format(chosen.excluded)} preguntas anuladas o excluidas de este cuestionario.` : "",
      chosen.minutes ? "" : `Duración orientativa (sin dato oficial), al ritmo de ${formato.ref}.`,
      chosen.denom == null ? `Penalización orientativa (sin dato oficial), la de ${formato.ref}.` : "",
      external(chosen.sourceUrl, chosen.sourceUrl === chosen.keyUrl ? "Cuadernillo con respuestas" : "Cuestionario o fuente"),
      chosen.sourceUrl !== chosen.keyUrl ? external(chosen.keyUrl, orientativePaper(chosen) ? "Referencia de las respuestas" : "Plantilla de respuestas") : "",
      external(chosen.decisionUrl, "Resolución posterior"),
    ].filter(Boolean).join(" ") : bankNote();
  };
  if (form.elements.orientativas) form.elements.orientativas.onchange = showBankNote;
  // Si el examen elegido ya no está en el catálogo, queda el formulario por defecto.
  if (ajustes && (!ajustes.origin || (directory.exams ?? []).some(paper => paper.id === ajustes.origin))) {
    program.value = ajustes.program;
    programBlocks();
    block.value = ajustes.block;
    form.elements.count.value = ajustes.count;
    form.elements.orientativas.checked = ajustes.orientativas;
    form.elements.origin.value = ajustes.origin;
    form.elements.origin.onchange();
    // Después del origen, que repone los de su formato.
    form.elements.minutes.value = ajustes.minutes;
    form.elements.denom.value = ajustes.denom;
    showBankNote();
  }
  const loadExamRows = async data => {
    const origin = (directory.exams ?? []).find(exam => exam.id === data.get("origin"));
    const block = data.get("block");
    const scope = data.get("program");
    if (data.get("origin") && !origin) throw Error("No se pudo cargar la convocatoria.");
    const bank = await questions(origin?.blocks ?? (block ? [block] : scopeBlocks(scope)));
    const blockLabels = ids => ids.map(id => directory.blocks.find(b => b.id === id)?.name.split(" · ")[0] ?? id).join(", ");
    const missing = blockLabels(bank.missingBlocks ?? []);
    // Un examen recortado pasaría por completo: el oficial no empieza.
    if (bank.partial && (origin || !missing)) throw Error(missing ?
      `No se puede abrir el examen completo. Conéctate o descarga: ${missing}.` :
      "No se pudo cargar el banco completo para el simulacro. Comprueba la conexión.");
    if (origin) {
      const rows = paperRows(bank, origin);
      if (!rows.length || rows.length !== origin.count) throw Error("El examen está incompleto. Actualiza el material.");
      return { origin, rows };
    }
    // Sin el catálogo no se sabe qué claves son oficiales.
    if (!directory.exams) throw Error("No se pudo cargar la procedencia de las claves. Comprueba la conexión.");
    const orientative = new Set((directory.exams ?? []).filter(orientativePaper).map(exam => exam.id));
    const withOrientative = Boolean(data.get("orientativas"));
    // La misma regla que la corrección: answerProof().
    const rows = bank.filter(p => usableForStudy(p) && p.proof === "oficial" && !orientative.has(p.exam) &&
      (withOrientative || answerProof(p) !== "Respuesta orientativa") && !p.outsideProgram && (!scope || matchesStudyScope(p.b, p.t, scope)));
    const wanted = Number(data.get("count"));
    // TAI: como la primera parte, sin preguntas de supuestos, con o sin bloque.
    // GSI: ni normativa derogada ni claves discutibles. TAI y GSI reparten por
    // bloques y CyL entre materias comunes y específicas; con oposición elegida,
    // lo ya respondido queda para el final.
    const gsi = scope === "gsi", cyl = scope === "cyl";
    const inBlock = block ? rows.filter(p => p.b === block) : rows;
    const pool = gsi ? inBlock.filter(p => p.vigencia !== "historica" && p.vigencia !== "discrepancia") :
      scope === "tai" ? inBlock.filter(p => !p.context) : cyl ? inBlock : null;
    // Un solo bloque de TAI o GSI no tiene nada que repartir.
    const { rows: sample, short, repeated = 0 } = pool ?
      quotaSample(pool, wanted, cyl ? CYL_QUOTA : block ? { [block]: 1 } : gsi ? GSI_QUOTA : TAI_QUOTA, Math.random,
        answeredAt(bank, cards), cyl ? cylGroup : undefined) : { rows: studySample(rows, wanted), short: [] };
    if (bank.partial && sample.length && !await askConfirm({ title: "Solo con tus descargas",
      message: `Sin descargar: ${missing}. El simulacro saldrá solo con las preguntas que tienes guardadas.`,
      confirmLabel: "Usar mis descargas", cancelLabel: "Cancelar" })) return { origin, rows: [], cancelled: true };
    return { origin, rows: sample, partial: bank.partial, orientative: withOrientative,
      notice: [sample.length && sample.length < wanted ? `Solo hay ${number.format(sample.length)} preguntas${
        withOrientative ? "" : " con clave oficial"} para esta selección.` :
        !short.length ? "" : cyl ? `Sin preguntas suficientes de materias ${
          short[0] === "comun" ? "comunes: se completa con las específicas" : "específicas: se completa con las comunes"}.` :
          `Sin preguntas suficientes de ${blockLabels(short)}: se completa con los demás bloques.`,
      repeated ? `${number.format(repeated)} de estas ${number.format(sample.length)} ya ${
        repeated === 1 ? "la" : "las"} habías respondido.` : ""].filter(Boolean).join(" ") };
  };
  if (get("exam-resume")) get("exam-resume").onclick = resumeExam;
  if (get("exam-discard")) get("exam-discard").onclick = async () => {
    if (!await askConfirm({ title: "Descartar simulacro", message: "Se borrará el simulacro en curso sin entregarlo. Esta acción no se puede deshacer.", confirmLabel: "Descartar", cancelLabel: "Cancelar" })) return;
    try { await progress.discardExam(pausedExam); pausedExam = null; examSetup(); notify("Simulacro descartado."); }
    catch (error) { notify(error.message); }
  };
  if (get("exam-printable")) get("exam-printable").onclick = event => preparePrintable(event.currentTarget, async current => {
    const { origin, block, program, count, minutes, denom, orientativas } = form.elements;
    const ajustes = { origin: origin.value, block: block.value, program: program.value, count: count.value,
      minutes: minutes.value, denom: denom.value, orientativas: Boolean(orientativas?.checked) };
    const data = await loadExamRows(new FormData(form));
    const { rows, notice, cancelled } = data;
    if (cancelled || !current()) return;
    // Un examen oficial se imprime entero.
    printableView(rows, examTitle(data), () => examSetup(ajustes), { complete: Boolean(data.origin) });
    if (notice) notify(notice);
  });
  form.onsubmit = e => {
    e.preventDefault();
    const data = new FormData(form);
    loadSession("exam", async () => {
      const loaded = await loadExamRows(data);
      const { rows, notice, partial, cancelled } = loaded;
      return {
        title: examTitle(loaded), rows, notice, partial, cancelled,
        denom: Number(data.get("denom")), duration: Number(data.get("minutes")),
      };
    });
  };
  examArchive(form);
}

function startQuickCards() {
  return loadSession("study", async () => {
    const scope = programScope(getProgram());
    const bank = await questions(scopeBlocks(scope));
    const rows = bank.filter(p => usableForStudy(p) && p.x && !p.outsideProgram && matchesStudyScope(p.b, p.t, scope));
    const due = rows.filter(p => cards.has(p.id) && progress.isDue(cards.get(p.id)));
    const fresh = pendingQuestions(rows, rows, cards);
    const selected = [], next = [], used = new Set();
    const take = (pool, size, recent) => {
      const picked = studySample(pool.filter(p => !used.has(questionKey(p))), size, recent);
      for (const p of picked) used.add(questionKey(p));
      return picked;
    };
    // Primero lo vigente; las históricas solo rellenan lo que falte.
    for (const old of [false, true]) {
      const group = list => list.filter(p => (p.vigencia === "historica") === old);
      const left = () => 15 - selected.length - next.length;
      selected.push(...take(group(due), group(fresh).length ? Math.min(5, left()) : left()));
      next.push(...take(group(fresh), left(), true));
      // Antes de tirar de históricas, los vencidos vigentes que no cupieron.
      if (!old && rows.some(p => p.vigencia === "historica")) selected.push(...take(group(due), left()));
    }
    return { title: "Tarjetas rápidas", partial: bank.partial, rows: [...next, ...selected], compact: true };
  });
}

// Preguntas de los supuestos guardados para usar sin conexión y las de la red,
// siempre con el enunciado de su caso y sin repetirlo.
const caseQuestions = cases => cases.flatMap(c => (c?.questions ?? []).map(q =>
  !c.context || q.context?.includes(c.context) ? q :
    { ...q, context: [c.context, q.context].filter(Boolean).join("\n\n") }));
async function downloadedCaseQuestions() {
  const packs = await Promise.all([...savedDownloads.values()].filter(item => item.kind === "caso")
    .map(item => json(item.file).catch(() => null)));
  return caseQuestions(packs.map(pack => pack?.case));
}

// Solo se apartan claves conocidas de esta edición. Una descarga incompleta
// no debe ocultar fichas, ni una edición nueva heredar estas exclusiones.
const excludedReviews = new Set();
const exclusionKey = "opofuente-repaso-apartadas-v1";
const exclusionNotice = count => `${count === 1 ? "1 pregunta apartada" : `${number.format(count)} preguntas apartadas`} por falta de clave verificada. Se conserva el historial.`;

async function reviewSources(items, recovery = false) {
  const references = new Map();
  let partial = false;
  const missing = () => items.filter(c => !references.has(c.id)).length;
  // Cada origen solo se pide si aún faltan preguntas; si falla, se repasa el resto.
  const add = async load => {
    if (!missing()) return;
    try {
      const rows = await load();
      partial ||= Boolean(rows.partial);
      for (const p of rows) references.set(p.id, p);
    } catch { partial = true; }
  };
  const blocks = [...new Set(items.map(c => c.block))].filter(id => directory.blocks.some(b => b.id === id));
  if (blocks.length) await add(() => questions(blocks));
  // Al recuperar solo hace falta validar la clave. En una sesión también
  // buscamos el enunciado de los supuestos que el banco guarda sin él.
  const loadCases = () => json(directory.caseFile).then(caseQuestions, () => {
    partial ||= missing() > 0;
    return downloadedCaseQuestions();
  });
  const cases = recovery && !missing() ? [] :
    recovery && !fullBank() ? await downloadedCaseQuestions() : await loadCases();
  const fromCases = new Map(cases.map(p => [p.id, p]));
  for (const [id, p] of fromCases) if (!references.has(id)) references.set(id, p);
  // Último recurso: el banco completo (preguntas movidas o tarjetas sin bloque).
  await add(() => questions());
  const lost = missing();
  partial ||= lost > 0 && !fullBank();
  const excluded = items.filter(c => references.has(c.id) && !usableForStudy(references.get(c.id)));
  const gone = !partial && lost ? items.filter(c => !references.has(c.id)) : [];
  if (excluded.length || gone.length) {
    for (const c of [...excluded, ...gone]) excludedReviews.add(c.id);
    try {
      localStorage.setItem(exclusionKey, JSON.stringify({ built: directory.built, ids: [...excludedReviews] }));
    } catch { /* En memoria mientras dure la sesión. */ }
  }
  return { references, fromCases, partial, lost, excluded };
}

function startReview(items, title) {
  return loadSession("review", async () => {
    const { references, fromCases, lost, excluded, partial } = await reviewSources(items);
    const notice = lost ? `${lost === 1 ? "No se ha podido cargar 1 pregunta" : `No se han podido cargar ${number.format(lost)} preguntas`}${
      partial ? ": comprueba la conexión." : ` porque ya no ${lost === 1 ? "está" : "están"} en esta edición.`}` : "";
    const found = items.sort((a, b) => Number(b.doubt) - Number(a.doubt) ||
      Number(a.card?.due ?? 0) - Number(b.card?.due ?? 0))
      .map(c => references.get(c.id)).filter(q => q && usableForStudy(q));
    const rows = found.slice(0, 50)
      .map(p => p.context || !fromCases.get(p.id)?.context ? p : { ...p, context: fromCases.get(p.id).context });
    // Lo que no cabe en la tanda se ofrece al terminarla, sin repetir lo ya preguntado.
    const rest = found.slice(50).map(p => p.id);
    const limit = rest.length ? `Tanda de ${rows.length} de ${number.format(found.length)}: podrás seguir con el resto al terminar.` : "";
    return { title, partial, rows, notice: [excluded.length && exclusionNotice(excluded.length), limit, notice].filter(Boolean).join(" "),
      pending: rest.length ? rest : undefined };
  });
}

const recomendarDiagnostico = (programa, conHistorial) =>
  programa === DIAGNOSTICO_PROGRAMA && !conHistorial && !cards.size && !diagGuardado();
const accesoDiagnostico = '<button type="button" class="button primary" data-go="diagnostico">Hacer el diagnóstico TAI</button>';

async function reviewSetup() {
  const all = [...cards.values()].filter(card => !excludedReviews.has(card.id));
  const excluded = cards.size - all.length;
  const due = all.filter(c => progress.isDue(c));
  const wrong = all.filter(progress.needsRetry);
  const errata = all.filter(c => c.errata);
  const nada = !due.length && !wrong.length && !errata.length;
  let diagnosticoRecomendado = false;
  if (nada && recomendarDiagnostico(getProgram(), false)) {
    const version = launchVersion;
    setMain("review", heading("Repaso") + '<p role="status">Cargando historial…</p>');
    diagnosticoRecomendado = await Promise.all([progress.allStudyDays(), progress.allCaseCompletions()])
      .then(([days, completions]) => !days.length && !Object.values(completions).some(date => date > 0), () => false);
    if (version !== launchVersion) return;
  }
  setMain("review", heading("Repaso") + `
    <section class="panel pad pr-review">
      ${excluded ? `<p role="note">${exclusionNotice(excluded)}</p>` : ""}
      ${nada ? `<p>${cards.size ? "Todo al día: no tienes nada pendiente de repasar." : "Aquí aparecerán las preguntas que falles o marques como duda y, pasados unos días, las que aciertes."}</p>
      <h2>Siguiente paso recomendado</h2>
      <div class="actions">
        ${diagnosticoRecomendado ? accesoDiagnostico : ""}
        ${button("Empezar un test", "review-test", diagnosticoRecomendado ? "" : "primary")}
        ${button("Tarjetas rápidas", "review-cards-empty")}
        ${cards.size ? button("Volver al estudio", "review-home") : button("Ir a Temas", "review-topics")}
      </div>` :
      `<div class="actions">
        ${due.length ? button(`Repasar pendientes (${number.format(due.length)})`, "due", "primary") : ""}
        ${wrong.length ? button(`Repetir falladas (${number.format(wrong.length)})`, "mistakes", due.length ? "secondary" : "primary") : ""}
        ${errata.length ? button(`Revisar erratas (${number.format(errata.length)})`, "errata", "secondary") : ""}
        ${button("Tarjetas rápidas", "review-cards", due.length || wrong.length ? "secondary" : "primary")}
      </div>`}
    </section>`);
  if (get("review-test")) get("review-test").onclick = () => go("study");
  if (get("review-cards-empty")) get("review-cards-empty").onclick = startQuickCards;
  if (get("review-topics")) get("review-topics").onclick = () => go("guided");
  if (get("due")) get("due").onclick = () => startReview(due, "Repaso programado");
  if (get("review-cards")) get("review-cards").onclick = startQuickCards;
  if (get("mistakes")) get("mistakes").onclick = () => startReview(wrong, "Preguntas falladas");
  if (get("errata")) get("errata").onclick = () => startReview(errata, "Revisión de erratas");
  if (get("review-home")) get("review-home").onclick = () => go("home");
}

/* «Para ti»: micro-sesión de 3 / 6 / 10 min elegida por estudio-parati.mjs (puro y determinista).
   Aquí solo se recogen datos, se pinta y se enlaza: al empezar se usa el mismo flujo que Tarjetas
   rápidas (loadSession "study"), así que la corrección, FSRS, el guardado y Atrás son los de siempre.
   El estado de la micro-sesión del día vive en localStorage (opofuente-micro-v1, «micro:<fecha>:<programa>»). */
let microStore;
const almacenMicro = () => (microStore ??= resilientStorage());
let paratiDuracion = 0;
const tandaTerminada = id => {
  try { return Object.hasOwn(JSON.parse(localStorage.getItem(finishedKey)) ?? {}, id); } catch { return false; }
};
const paratiVacios = {
  sin_banco: ["No hemos podido cargar preguntas", "Sin conexión y sin material descargado no hay de dónde sacar tu sesión. Conéctate o descarga tus temas para estudiar sin red."],
  sin_candidatas: ["Aún no hay preguntas para tu sesión", "Haz un test o una lectura guiada y Testario empezará a repasar lo que falles."],
  al_dia: ["Estás al día", "No tienes repasos pendientes hoy ni material nuevo que priorizar. Descansar también fija lo aprendido."],
  todo_hoy: ["Ya has practicado todo lo que tocaba hoy", "Vuelve mañana: tus repasos se reprogramarán solos."],
  dia_examen: ["Hoy es tu examen", "No abras temas nuevos. Repasa solo si quieres y descansa: ya has hecho el trabajo."],
};

async function paraTi() {
  const version = ++launchVersion;
  setSesion(null);
  if (initialDownloads) await initialDownloads;
  if (version !== launchVersion) return;
  const programa = getProgram();
  const ahora = Date.now(), dia = madridDay.format(ahora);
  const cabecera = heading("Para ti", "Una sesión corta y con final, elegida con tu repaso, tus fallos y tu temario.");
  const vista = html => setMain("parati", `<div class="of-home parati">${cabecera}${html}</div>`);
  const volver = '<button type="button" class="button quiet" data-go="home">Volver a Inicio</button>';
  let micro = leerMicro(almacenMicro(), programa, dia);
  const guardada = savedPractice();
  if (micro?.estado === "en_curso") {
    const viva = Boolean(micro.practicaId) && guardada?.id === micro.practicaId && practiceStarted(guardada);
    if (viva) {
      const total = guardada.questionIds?.length ?? guardada.questions?.length ?? micro.ids.length;
      vista(`<section class="panel pad pr-review parati-panel" aria-labelledby="parati-titulo">
        <h2 id="parati-titulo">Tu micro-sesión de hoy sigue abierta</h2>
        <p>Vas por la pregunta ${guardada.index + 1} de ${total}. Continúa donde lo dejaste: no se repite nada.</p>
        <div class="actions parati-acciones">${button("Continuar", "parati-seguir", "primary")}${button("Listo por hoy", "parati-listo", "quiet")}</div></section>`);
      get("parati-seguir").onclick = () => continuePractice(guardada);
      get("parati-listo").onclick = () => { guardarMicro(almacenMicro(), { ...micro, estado: "hecha", ts: Date.now() }); paraTi(); };
      return;
    }
    micro = tandaTerminada(micro.practicaId) ? { ...micro, estado: "terminada" } : null;
    if (micro) guardarMicro(almacenMicro(), micro);
  }
  if (micro?.estado === "hecha") {
    vista(`<section class="panel pad pr-review parati-panel" aria-labelledby="parati-titulo">
      <h2 id="parati-titulo">Listo por hoy</h2>
      <p>Has cerrado el estudio de hoy. Descansar también es estudiar: mañana tus repasos estarán esperando.</p>
      <div class="actions parati-acciones"><button type="button" class="button primary" data-go="home">Volver a Inicio</button>${button("Estudiar un poco más", "parati-mas", "quiet")}</div></section>`);
    get("parati-mas").onclick = () => { guardarMicro(almacenMicro(), { ...micro, estado: "terminada", ts: Date.now() }); paraTi(); };
    return;
  }

  vista('<p role="status">Preparando tu sesión…</p>');
  let banco, plan, diagnosticoGuardado = null;
  try {
    await prepareSession();
    banco = await questions(scopeBlocks(programScope(programa)));
    if (version !== launchVersion) return;
    const dias = await Promise.resolve().then(() => progress.allStudyDays()).catch(() => []);
    let pasoTema = null;
    try {
      const temas = directory.pdfTopics ?? directory.guidedSummary ?? [];
      const paso = siguientePaso(programa, await progress.allGuidedStudies(), temas);
      pasoTema = paso?.temaId ? temas.find(t => t.id === paso.temaId) ?? null : null;
    } catch { /* Sin progreso guiado legible: se sigue sin tema en curso. */ }
    const resumen = resumenPlan(planInput(dias, null));
    plan = { mode: resumen.mode, daysLeft: resumen.daysLeft,
      temaEnCurso: pasoTema && { titulo: pasoTema.title, coincide: q => q.t === pasoTema.id || q.theory === pasoTema.id || q.pdfTopic === pasoTema.id } };
    try { diagnosticoGuardado = diagGuardado(); } catch { /* Sin diagnóstico legible. */ }
  } catch (error) {
    if (version !== launchVersion) return;
    vista(`<section class="panel pad pr-review parati-panel" role="alert"><h2 id="parati-titulo">No se ha podido preparar la sesión</h2><p>${esc(error?.message || "Inténtalo de nuevo.")}</p>
      <div class="actions parati-acciones">${button("Reintentar", "parati-reintentar", "primary")}${volver}</div></section>`);
    get("parati-reintentar").onclick = () => paraTi();
    return;
  }
  const reservas = [...(pausedExam?.questionIds ?? []), ...(pausedExam?.questions ?? []).map(q => q?.id)].filter(Boolean);
  const generar = duracion => construirParaTi({ cards, preguntas: banco, programa: programEntry(programa) ?? programa, ahora, plan,
    diagnostico: diagnosticoGuardado, duracion, reservas, excluirIds: [...excludedReviews], nombresBloque: blockNames,
    vencida: card => progress.isDue(card, ahora) });
  let duracion = normalizarDuracion(paratiDuracion || micro?.duracion);
  let res = generar(duracion);

  const tarjeta = r => {
    if (r.vacio) {
      const [titulo, texto] = paratiVacios[r.motivoVacio] ?? paratiVacios.sin_candidatas;
      return `<h2 id="parati-titulo">${esc(titulo)}</h2><p>${esc(texto)}</p>
        <div class="actions parati-acciones">
          ${r.sugerirDiagnostico && r.motivoVacio !== "sin_banco" ? accesoDiagnostico : ""}
          ${r.motivoVacio === "sin_banco" ? '<button type="button" class="button primary" data-go="downloads">Ir a Descargas</button>' : '<button type="button" class="button primary" data-go="guided">Ir a Temas</button>'}
          ${r.motivoVacio === "sin_banco" ? "" : '<button type="button" class="button" data-go="study">Hacer un test</button>'}
          ${volver}</div>`;
    }
    return `<h2 id="parati-titulo">${esc(r.resumen.titulo)}</h2>
      <p class="parati-texto">${esc(r.resumen.texto)}</p>
      ${r.escaso ? '<p role="note" class="parati-aviso">Hoy hay menos material útil que el de una sesión completa: la hacemos más corta.</p>' : ""}
      ${r.sugerirDiagnostico ? '<p role="note" class="parati-aviso">Consejo: el diagnóstico de 20 preguntas ajusta mejor las siguientes sesiones. Puedes hacerlo cuando quieras.</p>' : ""}
      <div class="actions parati-acciones">${button("Empezar", "parati-empezar", "primary")}${button("Cambiar duración", "parati-cambiar")}${button("Listo por hoy", "parati-listo", "quiet")}</div>
      <details class="parati-por-que"><summary>¿Por qué estas preguntas?</summary>
        <ul class="parati-razones">${r.resumen.porQue.map(l => `<li>${esc(l)}</li>`).join("")}</ul>
        <ol class="parati-lista">${r.items.map(i => `<li><span class="parati-chip">${esc(i.etiqueta)}</span> <span>${esc(i.motivo)}</span></li>`).join("")}</ol>
      </details>`;
  };
  const cerrarHoy = r => { guardarMicro(almacenMicro(), { programa, dia, duracion: r.duracion, ids: r.items.map(i => i.id), practicaId: "", estado: "hecha", ts: Date.now() }); paraTi(); };
  const enlazar = () => {
    if (get("parati-empezar")) get("parati-empezar").onclick = () => empezarParaTi(res, banco, programa, dia);
    if (get("parati-cambiar")) get("parati-cambiar").onclick = () => main.querySelector('input[name="parati-duracion"]:checked')?.focus();
    if (get("parati-listo")) get("parati-listo").onclick = () => cerrarHoy(res);
  };
  vista(`${micro?.estado === "terminada" ? '<p class="panel pad" role="status">Ya terminaste una micro-sesión hoy. Puedes hacer otra con preguntas distintas o dar el día por cerrado.</p>' : ""}
    ${progress.temporary ? `<p class="panel pad" role="status">${progress.temporaryNotice}</p>` : ""}
    <section class="panel pad pr-review parati-panel" aria-labelledby="parati-titulo">
      <fieldset class="parati-duracion"><legend>Duración</legend>${DURACIONES.map(d => `<label class="parati-opcion"><input type="radio" name="parati-duracion" value="${d}"${d === duracion ? " checked" : ""}><span><strong>${d} min</strong><small>${ITEMS_POR_DURACION[d]} preguntas</small></span></label>`).join("")}</fieldset>
      <div id="parati-sesion">${tarjeta(res)}</div>
      <p class="sr-only" id="parati-estado" role="status"></p>
    </section>`);
  main.querySelectorAll('input[name="parati-duracion"]').forEach(radio => {
    radio.onchange = () => {
      duracion = paratiDuracion = normalizarDuracion(radio.value);
      res = generar(duracion);
      get("parati-sesion").innerHTML = tarjeta(res);
      get("parati-estado").textContent = res.vacio ? "Sin preguntas para esta duración." : `Sesión de ${duracion} minutos: ${res.items.length} preguntas.`;
      enlazar();
    };
  });
  enlazar();
}

async function empezarParaTi(res, banco, programa, dia) {
  const filas = res.items.map(i => i.fila);
  const motivos = Object.fromEntries(res.items.map(i => [i.id, { etiqueta: i.etiqueta, motivo: i.motivo }]));
  await loadSession("study", async () => ({ title: res.resumen.titulo, partial: banco.partial, rows: filas, compact: true, motivos }));
  // Solo si la sesión que se abrió es esta: la tanda en curso se reconoce luego por su id.
  const abierta = session;
  if (abierta?.mode === "study" && abierta.questions?.length === filas.length && abierta.questions.every((q, i) => q.id === filas[i].id)) {
    guardarMicro(almacenMicro(), { programa, dia, duracion: res.duracion, ids: filas.map(q => q.id), practicaId: abierta.id, estado: "en_curso", ts: Date.now() });
  }
}

const displayCase = item => item.number ? `Supuesto ${item.number} · ${item.studyTitle}` : item.studyTitle || item.title;
let lastCaseWritten = false;
let lastCaseTrack = "";
let lastCaseStatus = "pending";
let lastCaseProgram = "";
let lastCaseYear = "";

function caseSetup() {
  setMain("cases", heading("Supuestos", "Casos prácticos para razonar: lee el enunciado, guarda tu planteamiento y comprueba cada paso.") + `<div class="of-extras">
    <div class="download-tabs" aria-label="Tipo de supuesto">
      <button type="button" class="button quiet" id="cases-test" aria-pressed="true">Tipo test</button>
      <button type="button" class="button quiet" id="cases-written" aria-pressed="false">Escritos</button>
    </div>
    <div class="case-filter"><label class="field" id="case-track-field">Itinerario<select id="case-track">
      <option value="">Todos</option><option value="desarrollo">II + III · Desarrollo</option><option value="sistemas">II + IV · Sistemas</option>
      <option value="cyl">Soporte CyL</option></select></label>
      <label class="field">Estado<select id="case-status"><option value="pending">Pendientes</option><option value="">Todos</option>
        <option value="done">Resueltos</option></select></label>
      <label class="field" id="case-program-field">Programa<select id="case-program"><option value="">Todos</option></select></label>
      <label class="field" id="case-year-field">Año<select id="case-year"><option value="">Todos</option></select></label>
      <label class="field">Buscar<input id="case-search" type="search" placeholder="Número o materia"></label></div>
    <p class="muted bank-coverage" id="case-count"></p>
    <div id="case-results"></div></div>`);
  let written = false;
  let completed = {};
  const track = get("case-track"), term = get("case-search"), results = get("case-results");
  const status = get("case-status");
  const programSel = get("case-program"), yearSel = get("case-year");
  track.value = lastCaseTrack;
  status.value = lastCaseStatus;
  const caseProgramOf = item => item.program || item.tipo || item.category || item.track || "";
  const caseYearOf = item => String(item.year ?? (/((?:19|20)\d{2})/.exec(`${item.title ?? ""} ${item.id}`)?.[1] ?? ""));
  const grupoLegible = raw => ({
    "II + III": "Desarrollo (II + III)", "II + IV": "Sistemas (II + IV)",
    III: "Bloque III · Desarrollo", IV: "Bloque IV · Sistemas",
    desarrollo: "Desarrollo (GSI)", sistemas: "Sistemas (GSI)",
    "cyl-soporte-2026": "Soporte CyL", "gsi-2026": "GSI 2026", "tai-2026": "TAI 2026",
    "Soporte CyL": "Soporte CyL", Otros: "Otros supuestos",
  })[raw] ?? raw;
  const buildCaseFilters = () => {
    const items = written ? directory.openCases : directory.cases;
    const programs = [...new Set(items.map(caseProgramOf).filter(Boolean))].sort((a, b) => a.localeCompare(b, "es"));
    programSel.innerHTML = option("", "Todos") + programs.map(p => option(p, grupoLegible(p))).join("");
    if (programs.includes(lastCaseProgram)) programSel.value = lastCaseProgram;
    const years = [...new Set(items.map(caseYearOf).filter(Boolean))].sort().reverse();
    yearSel.innerHTML = option("", "Todos") + years.map(y => option(y, y)).join("");
    if (years.includes(lastCaseYear)) yearSel.value = lastCaseYear;
    get("case-year-field").hidden = !years.length;
    get("case-program-field").hidden = !programs.length;
  };
  const enCurso = item => {
    if (written) return 0;
    try {
      const saved = JSON.parse(localStorage.getItem(casePracticeKey(item.id)));
      return saved && Number.isInteger(saved.index) &&
        Object.values(saved.answers ?? {}).some(Number.isInteger) ? saved.index + 1 : 0;
    } catch { return 0; }
  };
  const render = () => {
    const query = searchKey(term.value.trim());
    const ordinal = query.match(/^(?:supuesto\s+)?(\d+)$/)?.[1];
    const selected = track.value === "desarrollo" ? ["III", "II + III"] : track.value === "sistemas" ? ["IV", "II + IV"] : [track.value];
    const matched = (written ? directory.openCases : directory.cases).filter(item => item.count &&
      (written || !track.value || selected.includes(item.track || (item.category === "Soporte CyL" ? "cyl" : ""))) &&
      (!programSel.value || caseProgramOf(item) === programSel.value) &&
      (!yearSel.value || caseYearOf(item) === yearSel.value) &&
      (ordinal ? item.number === Number(ordinal) : query.split(/\s+/).every(word => searchKey(displayCase(item)).includes(word))));
    const solved = item => completed[item.id] > 0;
    const done = matched.filter(solved).length;
    get("case-count").textContent = `${matched.length - done} pendientes · ${done} resueltos`;
    const rows = matched.filter(item => !status.value || solved(item) === (status.value === "done"));
    if (!written && selected.length === 2) {
      rows.sort((a, b) => Number(b.track === selected[1]) - Number(a.track === selected[1]));
    }
    const groupOf = item => grupoLegible(written
      ? (item.tipo === "desarrollo" ? "Desarrollo (GSI)" : caseProgramOf(item) || "Soporte CyL")
      : (item.track || (item.category === "Soporte CyL" ? "Soporte CyL" : "Otros")));
    const groups = new Map();
    for (const item of rows) {
      if (!groups.has(groupOf(item))) groups.set(groupOf(item), []);
      groups.get(groupOf(item)).push(item);
    }
    results.innerHTML = rows.length ? [...groups].map(([label, items]) => {
      const resueltos = items.filter(solved).length;
      return `<h2 class="case-group-title">${esc(label)} · ${items.length - resueltos} pendientes · ${resueltos} resueltos</h2>
      <div class="question-list">${items.map(item => {
        const curso = enCurso(item);
        return `<button type="button" class="case-row${solved(item) ? " is-solved" : ""}" data-case="${esc(item.id)}"><strong>${esc(displayCase(item))}${curso ? `<span class="case-progress-pill">En curso · preg. ${curso}</span>` : ""}</strong>
      <small>${item.count} ${written ? (item.tipo === "desarrollo" ? "preguntas" : "ejercicios") : "preguntas"}${item.tipo === "desarrollo" ? ` · desarrollo · ${esc(String(item.minutos ?? 180))} min · GSI` : ""}${item.track ? ` · ${esc(item.track)}` : ""}${item.partial ? " · fragmento" : ""}${solved(item) ? " · resuelto" : ""}</small></button>`;
      }).join("")}</div>`;
    }).join("") :
      '<p class="muted">No hay supuestos en esta selección.</p>';
  };
  const pick = mode => {
    written = lastCaseWritten = mode;
    get("cases-test").setAttribute("aria-pressed", String(!mode));
    get("cases-written").setAttribute("aria-pressed", String(mode));
    get("case-track-field").hidden = mode;
    buildCaseFilters();
    render();
  };
  get("cases-test").onclick = () => pick(false);
  get("cases-written").onclick = () => pick(true);
  track.onchange = () => { lastCaseTrack = track.value; render(); };
  status.onchange = () => { lastCaseStatus = status.value; render(); };
  programSel.onchange = () => { lastCaseProgram = programSel.value; render(); };
  yearSel.onchange = () => { lastCaseYear = yearSel.value; render(); };
  term.oninput = render;
  results.onclick = event => {
    const selected = event.target.closest("[data-case]");
    if (selected) (written ? openPractice : prepareCase)(selected.dataset.case);
  };
  pick(lastCaseWritten);
  progress.allCaseCompletions().then(saved => {
    if (!results.isConnected) return;
    completed = saved;
    render();
  }).catch(() => { /* El catálogo también se puede abrir sin el historial. */ });
}

function caseGuide(guide) {
  if (!guide) return "";
  return `<div class="case-guide">
    <h2>Cómo resolverlo</h2><p>${esc(guide.objective)}</p>
    <ol>${guide.steps.map(step => `<li>${esc(step)}</li>`).join("")}</ol>
    <h3>Ejercicio previo</h3><p>${esc(guide.task)}</p>
  </div>`;
}

const figureOnly = text => /^!\[[^\]]+\]\(figuras\/[a-z0-9.-]+\)$/i.test(String(text ?? "").trim());

function bindCaseContext(state, question) {
  const trigger = get("show-case-context");
  if (!trigger) return;
  const inline = get("case-inline");
  if (inline) {
    trigger.setAttribute("aria-controls", inline.id);
    trigger.removeAttribute("aria-haspopup");
    const change = () => {
      state.caseExpanded = inline.open;
      trigger.setAttribute("aria-expanded", String(inline.open));
    };
    inline.ontoggle = change;
    trigger.onclick = () => {
      inline.open = !inline.open;
      if (inline.open) inline.querySelector("summary").scrollIntoView({ block: "nearest" });
    };
    change();
    return;
  }
  const context = [state.context, question.context === state.context ? null : question.context].filter(Boolean).join("\n\n");
  const title = state.context ? state.title : figureOnly(context) ? "Figura del enunciado" : "Enunciado";
  trigger.onclick = () => {
    const dialog = document.createElement("dialog");
    dialog.className = "study-reader case-reader";
    dialog.setAttribute("aria-labelledby", "case-reader-title");
    dialog.innerHTML = `<header class="reader-head"><h2 id="case-reader-title">${esc(title)}</h2>
      <form method="dialog"><button class="quiet">Cerrar</button></form></header>
      <div class="reader-pages" tabindex="0" aria-label="Enunciado y figuras"><div id="case-context" class="reader-copy reading">${readingText(context)}</div>
      ${glossaryDetails(definitions(context, questionPdfTopic(question)?.id || question.t), "case-reader-guide")}
      ${state.guide ? `<details class="case-reader-guide"><summary>Ver el planteamiento</summary>${caseGuide(state.guide)}</details>` : ""}</div>`;
    document.body.append(dialog);
    dialog.addEventListener("click", event => { if (event.target === dialog) dialog.close(); });
    const pages = dialog.querySelector(".reader-pages");
    const savePosition = () => { state.caseReading = { context, scroll: pages.scrollTop }; };
    dialog.addEventListener("cancel", savePosition);
    dialog.querySelector("form").addEventListener("submit", savePosition);
    dialog.addEventListener("close", () => {
      dialog.remove();
      trigger.focus({ preventScroll: true });
    }, { once: true });
    dialog.showModal();
    if (state.caseReading?.context === context) pages.scrollTop = state.caseReading.scroll;
  };
}

const caseContextAction = (state, q) => state.context || q.context
  ? `<button type="button" class="button quiet" id="show-case-context" aria-haspopup="dialog" aria-keyshortcuts="E">${figureOnly(q.context) ? (state.context ? "Enunciado y figura" : "Figura") : "Enunciado"}</button>` : "";

async function prepareCase(id, fromDownload = undefined) {
  const version = ++launchVersion;
  try { await loadGlossary(); } catch { /* Sin glosario: la guía no muestra términos. */ }
  try { await ensureLazy(["downloads"]); } catch { /* Offline: queda la copia guardada. */ }
  if (version !== launchVersion) return;
  try {
    const edition = packEdition(`caso-${id}`, fromDownload);
    const [loaded, draft] = await Promise.all([loadEdition(edition, directory.caseFile), progress.caseDraft(id)]);
    if (version !== launchVersion || activeView !== "cases") return;
    const { material: data, pack, notice } = loaded;
    const original = edition.selected ? data.case : data.find(c => c.id === id);
    const found = original && { ...original, questions: original.questions.filter(usableForStudy) };
    if (!found?.questions.length) throw Error("El caso no está disponible en esta edición.");
    if (notice) notify(notice);
    const guide = found.guide;
    const caseReturn = fromDownload ? "downloads" : "cases";
    const previous = savedCase(found.id) || (found.previousCaseId && savedCase(found.previousCaseId));
    const saved = caseProgress(previous, found.questions, loaded);
    const themes = (guide?.topics ?? []).map(pdfTopicFor).filter(pdfAvailable);
    const amplified = found.questions.filter(q => q.ampliacion).length;
    const minutosMeta = caseMinutes(found.questions.length);
    const left = saved?.timed ? timeLeft(saved) : undefined;
    const timerLabel = left === undefined ? `~${minutosMeta} min`
      : left ? `quedan ${Math.ceil(left / 60_000)} min` : "tiempo agotado";
    const itinerario = found.track || found.category || "";
    const asideHtml = guide || (themes.length && directory.pdfBase)
      ? `<aside class="panel">${guide ? `<details class="case-guide-fold"><summary>Ver la guía de resolución</summary>${caseGuide(guide)}</details>` : ""}
          ${themes.length && directory.pdfBase ? `<div class="actions case-topics">${themes.map(t => `<button type="button" class="quiet" data-case-pdf="${esc(t.id)}">PDF · ${esc(t.label)}</button>`).join("")}</div>` : ""}
        </aside>` : "";
    setMain("cases", heading(esc(displayCase(found))) + `<div class="of-extras">
      <div class="actions"><button type="button" class="quiet" id="back-case-top" data-atras>‹ ${fromDownload ? "Descargas" : "Supuestos"}</button></div>
      <p class="case-meta">${found.questions.length} preguntas · ~${minutosMeta} min${itinerario ? ` · ${esc(itinerario)}` : ""}</p>
      <div class="case-workspace">
        <section class="panel"><h2>Enunciado</h2><div class="reading">${readingText(found.context)}</div>
        ${amplified ? `<p class="muted case-amplified">Incluye ${amplified} preguntas adicionales de práctica para completar el supuesto.</p>` : ""}
        </section>
        <section class="panel case-draft"><label class="field case-notes" for="case-notes">Tu planteamiento <small>(opcional)</small></label>
          <textarea id="case-notes" rows="2" maxlength="12000" placeholder="Datos relevantes, pasos y cálculos…">${esc(draft ?? "")}</textarea>
          <small id="draft-status" aria-live="polite">Borrador en este navegador</small>
        </section>
        ${asideHtml}
      </div>
      <div class="actions"><label class="case-timer"><input type="checkbox" id="case-timer"${saved?.timed ? " checked" : ""}> Con cronómetro (${timerLabel})</label>${button(saved ? `Continuar · pregunta ${saved.index + 1}` : "Empezar las preguntas", "start-case", "primary")}${button(fromDownload ? "Volver a descargas" : "Volver a los supuestos", "back-case")}
      ${edition.saved || android ? "" : `<button type="button" class="button quiet" data-pack-go="caso-${esc(id)}">Descargar supuesto</button>`}</div></div>`);
    const notes = get("case-notes");
    const status = get("draft-status");
    const save = async () => {
      try {
        await progress.storeCaseDraft(id, notes.value);
        status.textContent = "Guardado";
      } catch (error) { notify(error.message); }
    };
    // Dos líneas que crecen al escribir (U8, astra 8): sin enfocar al abrir.
    const autoFilas = () => {
      notes.style.height = "auto";
      notes.style.height = `${notes.scrollHeight}px`;
    };
    let draftTimer;
    notes.oninput = () => {
      autoFilas();
      status.textContent = "Guardando…";
      clearTimeout(draftTimer);
      draftTimer = setTimeout(() => save(), 600);
    };
    autoFilas();
    notes.onchange = save;
    window.addEventListener("pagehide", () => { if (notes.isConnected) save(); }, { once: true });
    get("start-case").onclick = async () => {
      const conCronometro = Boolean(get("case-timer")?.checked);
      await save();
      if (!notes.isConnected) return;
      if (saved) {
        const clock = !conCronometro ? { timed: false, deadline: undefined }
          : saved.timed ? await resumeClock(saved, minutosMeta)
          : { timed: true, deadline: Date.now() + minutosMeta * 60_000 };
        if (!notes.isConnected) return;
        resumeSaved({ ...saved, title: displayCase(found), context: found.context,
          guide, caseId: found.id, caseReturn, packId: pack?.id, packFile: pack?.file, material: pack && data,
          ...clock }, found.questions);
        return;
      }
      if (previous && !await askConfirm({ title: "El supuesto ha cambiado",
        message: "Ninguna pregunta guardada sigue en esta edición. Si empiezas de nuevo se sustituirá el avance anterior.",
        confirmLabel: "Empezar de nuevo", cancelLabel: "Conservar avance" })) return;
      if (!notes.isConnected) return;
      loadSession("cases", async () => ({
        title: displayCase(found), rows: found.questions, context: found.context, guide, pack,
        caseId: found.id, caseReturn, material: pack && data,
        timed: conCronometro, minutes: minutosMeta,
      }));
    };
    get("back-case").onclick = get("back-case-top").onclick = () => go(caseReturn);
    main.querySelectorAll("[data-case-pdf]").forEach(btn => {
      btn.onclick = () => openPdf(themes.find(t => t.id === btn.dataset.casePdf), 1, { resume: true });
    });
  } catch (error) {
    if (version === launchVersion) notify(error.message);
  }
}

async function openPractice(id, fromDownload = undefined) {
  const version = ++launchVersion;
  try { await loadGlossary(); } catch { /* Sin glosario: no se muestran términos. */ }
  try { await ensureLazy(["downloads"]); } catch { /* Offline: queda la copia guardada. */ }
  if (version !== launchVersion) return;
  const edition = packEdition(`escrito-${id}`, fromDownload);
  let found;
  try {
    const { material: data, notice } = await loadEdition(edition, directory.openFile);
    if (version !== launchVersion || activeView !== "cases") return;
    found = edition.selected ? data.written : data.find(item => item.id === id);
    if (!found) throw Error("El supuesto escrito no está disponible en esta edición.");
    if (notice) notify(notice);
  } catch (error) {
    if (version === launchVersion && activeView === "cases") notify(error.message);
    return;
  }
  const sources = found.sources ?? [];
  const topic = pdfTopicFor(found.topic);
  const glossary = definitions(found.context, topic?.id || found.topic);
  const readings = found.questions.map(question => {
    const target = pdfTopicFor(question.topic);
    return pdfAvailable(target) ? { target, section: sectionForQuestion(question, target) } : null;
  });
  const practiceBlocks = [...new Set(found.questions.map(question => question.practiceBlock).filter(Boolean))];
  const rubricPoints = question => (question.criterios ?? []).reduce((sum, item) => sum + (Number(item.puntos) || 0), 0);
  const totalRubric = found.questions.reduce((sum, question) => sum + rubricPoints(question), 0);
  const totalCriterios = found.questions.reduce((sum, question) => sum + (question.criterios?.length ?? 0), 0);
  const desarrollo = found.tipo === "desarrollo";
  setQuestionMain("open-practice", heading(esc(displayCase(found))) + `<div class="of-extras">
    <section class="panel">
      <div class="actions written-actions"><button type="button" class="button quiet" id="open-practice-back" data-atras>Salir del supuesto</button>
      <button type="button" class="button" id="written-complete" aria-pressed="false">Marcar resuelto</button>
      ${pdfAvailable(topic) ? questionPdfAction({ t: topic.id, e: "" }) : ""}</div>
      ${desarrollo ? `<p class="case-dev-meta"><strong>Supuesto de desarrollo</strong> · ${esc(String(found.minutos ?? 180))} min · ${found.questions.length} preguntas · ${totalRubric} puntos${totalRubric ? " · rúbrica orientativa de 10 puntos por pregunta" : ""}</p>` : ""}
      <div class="case-context reading">${readingText(found.context)}</div>
      ${glossaryDetails(glossary, "topic-sources", "Términos del enunciado")}
      ${(found.guide ?? []).length ? `<details class="topic-sources"><summary>Cómo abordar el supuesto</summary>
        <ul>${found.guide.map(item => `<li>${esc(item)}</li>`).join("")}</ul></details>` : ""}
      ${practiceBlocks.length ? `<label class="field practice-block-picker" for="practice-block">Bloque específico
        <select id="practice-block">${practiceBlocks.map(block => option(block, block)).join("")}</select></label>` : ""}
      ${totalCriterios ? `<p class="rubric-progress" id="rubric-progress" aria-live="polite">0 de ${totalCriterios} criterios autoevaluados · Estimación: 0 ptos</p>` : ""}
      <ol class="practice${practiceBlocks.length ? " practice-grouped" : ""}">${found.questions.map((question, index) => `
        <li${question.practiceBlock ? ` data-practice-block="${esc(question.practiceBlock)}"${question.practiceBlock !== practiceBlocks[0] ? " hidden" : ""}` : ""}>
        <div class="practice-prompt">${readingText(question.e)}</div>
        ${question.o?.length ? `<ul>${question.o.map((option, index) => `<li>${"ABCD"[index]}) ${esc(option)}</li>`).join("")}</ul>` : ""}
        ${glossaryDetails(definitions(question.e, readings[index]?.target?.id || topic?.id), "topic-sources", "Términos de la pregunta")}
        ${question.criterios?.length ? `<details class="case-rubric case-rubric-fold"><summary>Autoevaluación y rúbrica · ${rubricPoints(question)} ptos</summary>
          <ul>${question.criterios.map(item => `<li><label><input type="checkbox" data-rubric-points="${Number(item.puntos) || 0}" data-rubric-q="${index}"><span>${esc(item.criterio)}</span></label><b>${Number(item.puntos) || 0} ${(Number(item.puntos) || 0) === 1 ? "pto" : "ptos"}</b></li>`).join("")}</ul>
        </details>` : ""}
        ${readings[index] ? `<button type="button" class="button quiet" data-practice-pdf="${index}" title="${esc(readings[index].section?.label || readings[index].target.title)}">${readings[index].section ? `Temario PDF · p. ${readings[index].section.page}` : "Temario PDF"}</button>` : ""}
        ${question.solution ? `<details class="case-solution"><summary>Ver solución orientativa</summary>
          <div class="reading">${readingText(question.solution)}</div>
          ${glossaryDetails(definitions(question.solution, readings[index]?.target?.id || topic?.id), "topic-sources", "Términos de la solución")}
          </details>` : ""}</li>`).join("")}</ol>
      ${sources.length ? `<details class="topic-sources"><summary>Fuentes (${sources.length})</summary>
        <ul>${sources.map(item => `<li>${secureUrl(item.url) ? `<a href="${esc(item.url)}" target="_blank" rel="noopener">${esc(item.label || item.url)}</a>` : esc(item.label || item.url)}</li>`).join("")}</ul></details>` : ""}
      ${edition.saved || android ? "" : `<button type="button" class="button quiet" data-pack-go="escrito-${esc(id)}">Descargar supuesto</button>`}
    </section></div>`);
  get("open-practice-back").onclick = () => go(fromDownload ? "downloads" : "cases");
  const complete = get("written-complete");
  const setComplete = resolved => {
    complete.setAttribute("aria-pressed", String(resolved));
    complete.textContent = resolved ? "Resuelto · volver a pendiente" : "Marcar resuelto";
  };
  progress.allCaseCompletions().then(saved => { if (complete.isConnected) setComplete(saved[id] > 0); }).catch(() => {});
  complete.onclick = async () => {
    complete.disabled = true;
    const resolved = complete.getAttribute("aria-pressed") !== "true";
    try { await progress.completeCase(id, resolved); setComplete(resolved); }
    catch (error) { notify(error.message); }
    finally { complete.disabled = false; }
  };
  if (get("answer-pdf")) bindQuestionPdf({ t: topic.id, e: "" });
  const rubricProgress = get("rubric-progress");
  if (rubricProgress) {
    const casillas = [...main.querySelectorAll("[data-rubric-points]")];
    const claveRubrica = `opofuente-rubrica-${id}`;
    try {
      const guardadas = JSON.parse(localStorage.getItem(claveRubrica) || "[]");
      if (Array.isArray(guardadas)) guardadas.forEach(i => { if (casillas[i]) casillas[i].checked = true; });
    } catch { /* Sin almacenamiento: solo esta sesión. */ }
    const actualizaRubrica = () => {
      const marcadas = casillas.filter(c => c.checked);
      const puntos = marcadas.reduce((sum, c) => sum + (Number(c.dataset.rubricPoints) || 0), 0);
      rubricProgress.textContent = `${marcadas.length} de ${casillas.length} criterios autoevaluados · Estimación: ${puntos} ptos`;
    };
    actualizaRubrica();
    casillas.forEach(c => {
      c.onchange = () => {
        try { localStorage.setItem(claveRubrica, JSON.stringify(casillas.flatMap((casilla, i) => casilla.checked ? [i] : []))); } catch { /* Sin almacenamiento. */ }
        actualizaRubrica();
      };
    });
  }
  const blockPicker = get("practice-block");
  if (blockPicker) blockPicker.onchange = () => {
    main.querySelectorAll("[data-practice-block]").forEach(row => {
      row.hidden = row.dataset.practiceBlock !== blockPicker.value;
    });
  };
  main.querySelectorAll("[data-practice-pdf]").forEach(button => {
    button.onclick = () => {
      const { target, section } = readings[button.dataset.practicePdf];
      bindQuestionPdf({ t: target.id, e: "", pdfSection: section?.heading }, false, button).show(true);
    };
  });
}
function figureMarkup(figure, base = url) {
  if (!figure) return "";
  const source = /^(?:https?:|\/|\.\/)/.test(figure.src) ? figure.src : new URL(figure.src, base);
  const image = `<img src="${esc(source)}" alt="${esc(figure.alt || "")}" loading="lazy" decoding="async">`;
  const canOpen = /^figuras\/[a-z0-9.-]+\.(?:png|jpe?g|webp)$/i.test(figure.src);
  return `<figure class="text-figure">${canOpen ? `<a href="${esc(source)}" target="_blank" rel="noopener" aria-label="Abrir figura a tamaño completo">${image}</a>` : image}`
    + `<figcaption>${esc(figure.alt || "")}</figcaption></figure>`;
}

function figureGrid(figures) {
  return `<div class="figure-grid">${figures.map(figure => figure.text ?
    `<figure class="text-figure"><figcaption>${esc(figure.pie || "Figura de texto")}</figcaption>`
    + `<div class="reading">${readingText(figure.text)}</div></figure>` :
    `<figure><img src="${esc(new URL(figure.src, url))}"`
    + ` alt="${esc(figure.alt || figure.pie || "")}" loading="lazy" decoding="async"><figcaption>${esc(figure.pie || figure.alt || "")}`
    + `${figure.page ? ` <span class="muted">· ${esc(figure.page)}</span>` : ""}</figcaption></figure>`).join("")}</div>`;
}

function readingInline(text) {
  const inlineCode = value => value.replace(/\x60([^\x60\n]+)\x60/g, "<code>$1</code>");
  return esc(text).replace(/`([^`\n]+)`|\*\*([^*\n]+)\*\*|\*([^*\n]+)\*/g, (_, code, strong, italic) =>
    code !== undefined ? `<code>${code}</code>` : strong !== undefined ? `<strong>${inlineCode(strong)}</strong>` : `<em>${inlineCode(italic)}</em>`);
}

const questionPrompt = text => esc(text).replace(/\b(?:incorrect[ao](?:s)?(?:\/[ao]s?)?|fals[ao](?:s)?(?:\/[ao]s?)?|excepto)\b/gi, word => `<mark>${word}</mark>`);

function readingText(prose, base = url) {
  const codeBlocks = [];
  const images = [];
  const tokens = String(prose).replace(/^ {0,3}(`{3,}|~{3,})[\w+-]*[ \t]*\r?\n([\s\S]*?)\r?\n {0,3}\1[ \t]*$/gm, (_, fence, code) => {
    codeBlocks.push(code);
    return `\n\n\u0000code${codeBlocks.length - 1}\u0000\n\n`;
  }).replace(/!\[([^\]]*)\]\(([^)\s]+)\)/g, (match, alt, src) => {
    images.push({ alt, src });
    return `\u0000fig${images.length - 1}\u0000`;
  });
  const html = tokens.replace(/^\s*(#{1,6}\s+.+)$/gm, "\n\n$1\n\n").split(/\n\s*\n/).map(part => {
    const line = part.trim();
    if (!line) return "";
    const heading = line.match(/^#{1,6}\s+(.+)$/);
    const rows = line.split("\n");
    const cells = row => row.trim().replace(/^\||\|$/g, "").split("|").map(cell => readingInline(cell.trim()));
    if (rows.length > 2 && rows.every(row => row.trim().startsWith("|")) && /^[|\s:-]+$/.test(rows[1])) {
      const headings = cells(rows[0]);
      return `<div class="reader-table"><table><thead><tr>${headings.map(cell => `<th scope="col">${cell}</th>`).join("")}</tr></thead>
        <tbody>${rows.slice(2).map(row => `<tr>${cells(row).map(cell => `<td>${cell}</td>`).join("")}</tr>`).join("")}</tbody></table></div>`;
    }
    if (rows.every(row => /^\s*[-*•]\s+/.test(row))) {
      return `<ul>${rows.map(row => `<li>${readingInline(row.replace(/^\s*[-*•]\s+/, ""))}</li>`).join("")}</ul>`;
    }
    if (rows.length > 1 && rows.every(row => /^\s*\d+[.)]\s+/.test(row))) {
      const start = Number(rows[0].match(/\d+/)[0]);
      return `<ol start="${start}">${rows.map(row => `<li>${readingInline(row.replace(/^\s*\d+[.)]\s+/, ""))}</li>`).join("")}</ol>`;
    }
    if (/^\u0000(?:fig|code)\d+\u0000$/.test(line)) return line;
    return heading ? `<h4>${readingInline(heading[1])}</h4>` : `<p>${readingInline(line)}</p>`;
  }).join("");
  return html.replace(/\u0000fig(\d+)\u0000/g, (match, index) => figureMarkup(images[Number(index)], base))
    .replace(/\u0000code(\d+)\u0000/g, (_, index) => `<pre class="reading-code" tabindex="0"><code>${esc(codeBlocks[Number(index)])}</code></pre>`);
}

function shortContext(text, limit = 310) {
  const clean = String(text ?? "").trim().replace(/\s+/g, " ");
  if (clean.length <= limit) return clean;
  const brief = clean.slice(0, limit);
  const end = Math.max(brief.lastIndexOf(". "), brief.lastIndexOf("? "), brief.lastIndexOf("! "));
  return end > 90 ? brief.slice(0, end + 1) : brief.slice(0, brief.lastIndexOf(" ")).trimEnd() + "…";
}

function teachingSections(text) {
  const sections = [];
  let title = "Lectura de la fuente";
  let content = [];
  function commit() {
    let remaining = content.join("\n").trim();
    let number = 0;
    while (remaining) {
      let end = remaining.length;
      if (end > 2300) {
        const far = remaining.slice(0, 2300);
        end = Math.max(far.lastIndexOf("\n\n"), far.lastIndexOf(". "), far.lastIndexOf(" "));
        if (end < 100) end = 2300;
        else if (remaining[end] === ".") end++;
      }
      sections.push({ title: number ? `${title} · continuación ${number}` : title, text: remaining.slice(0, end) });
      remaining = remaining.slice(end).trim();
      number++;
    }
    content = [];
  }
  for (const line of String(text ?? "").split(/\r?\n/)) {
    const match = line.match(/^\s*#{1,6}\s+(.+)$/);
    if (match) {
      commit();
      title = match[1].trim();
    } else {
      content.push(line);
    }
  }
  commit();
  return sections;
}

function openReader(entry, start = "") {
  const chapters = entry.chapters ?? teachingSections(entry.text || entry.summary || (entry.outline ?? []).join("\n"));
  if (!chapters.length && !entry.url) return;
  const focused = document.activeElement;
  const dialog = document.createElement("dialog");
  dialog.className = "study-reader";
  dialog.setAttribute("aria-labelledby", "reader-title");
  dialog.innerHTML = `<div class="reader-head"><div><small>Lectura</small>
    <h2 id="reader-title">${esc(entry.title)}</h2></div><form method="dialog"><button class="quiet">Cerrar</button></form></div>
    ${chapters.length ? `<label class="field reader-index">Apartado<select id="reader-chapters">
      ${chapters.map((chapter, i) => option(i, chapter.title)).join("")}</select></label>` : ""}
    <div class="reader-pages" id="reader-page" tabindex="0"></div>
    <footer class="reader-foot">
      ${entry.url?.startsWith("https://") ? `<a class="source" href="${esc(entry.url)}" target="_blank" rel="noopener">${esc(entry.source)}</a>` :
      `<small class="source">${esc(entry.source)}</small>`}
      ${chapters.length > 1 ? `<div class="reader-controls">${button("Anterior", "reader-previous")}
        ${button("Siguiente apartado", "reader-next", "primary")}</div>` : ""}
    </footer>`;
  document.body.append(dialog);
  dialog.addEventListener("click", event => { if (event.target === dialog) dialog.close(); });
  const selection = dialog.querySelector("#reader-chapters");
  const page = dialog.querySelector("#reader-page");
  const previous = dialog.querySelector("#reader-previous");
  const next = dialog.querySelector("#reader-next");
  if (selection) {
    const show = () => {
      const index = Number(selection.value);
      const chapter = chapters[index];
      page.innerHTML = `${entry.review ? `<p class="review-note">Tema en actualización. Contrasta las referencias con la norma vigente.</p>` : ""}<h3>${esc(chapter.title)}</h3><div class="reader-copy">${readingText(chapter.text)}</div>`;
      page.scrollTop = 0;
      if (previous) previous.disabled = index === 0;
      if (next) next.disabled = index === chapters.length - 1;
    };
    selection.onchange = show;
    if (previous) previous.onclick = () => { selection.selectedIndex--; show(); };
    if (next) next.onclick = () => { selection.selectedIndex++; show(); };
    if (start) {
      const match = chapters.findIndex(chapter => chapter.title.toLowerCase().includes(String(start).toLowerCase()));
      if (match > 0) selection.selectedIndex = match;
    }
    show();
  } else {
    page.textContent = "Abre el enlace de la fuente para consultar el documento.";
  }
  dialog.addEventListener("close", () => { dialog.remove(); focused?.focus(); }, { once: true });
  dialog.showModal();
}


function topicSheet(entry, materials, table, info, id) {
  const annexes = materials.annexes ?? [];
  const figures = materials.figures ?? [];
  const sections = (materials.sections ?? []).map(section => table[section.id]).filter(Boolean);
  const long = materials.long;
  const tabs = [
    ["texto", long ? "Temario largo" : "Texto disponible", long || entry.text],
    ["resumen", "Resumen", entry.summary],
    ["esquema", "Esquema", Array.isArray(entry.outline) && entry.outline.length],
    ["apartados", "Apartados", sections.length],
    ["anexos", `Recursos (${annexes.length})`, annexes.length],
    ["figuras", `Figuras (${figures.length})`, figures.length],
  ].filter(([, , available]) => available);
  const source = entry.url?.startsWith("https://")
    ? `<a class="source" href="${esc(entry.url)}" rel="noopener" target="_blank">${esc(entry.source)}</a>`
    : `<small class="source">${esc(entry.source)}</small>`;
  const badge = materials.status && materials.status !== "cotejado" ? `<span class="topic-badge review">Borrador de estudio</span>` : "";
  return `<div class="topic-heading">
    <h2>${esc(entry.title)} ${badge}</h2>
    ${entry.program ? `<p class="muted">${esc(entry.program)}</p>` : ""}
    ${source}
  </div>${info?.count ? `<div class="actions"><button id="start-topic" class="button primary">Practicar este tema</button>
      <small>${number.format(info.count)} preguntas con respuesta</small></div>` : ""}
    ${tabs.length ? `<div class="topic-tabs" aria-label="Material del tema">${tabs.map(([key, label]) =>
      `<button type="button" class="quiet" data-topic-view="${key}" aria-pressed="false">${label}</button>`).join("")}</div>
      <div id="topic-content" class="topic-content"></div>` :
      `<p class="muted">${id.startsWith("cyl-") ? "Epígrafe del programa oficial. Borrador de estudio." : "Borrador de estudio."}</p>`}`;
}

function hydrateTopicSheet(entry, materials, table, info, id) {
  const figures = materials.figures ?? [];
  const presentation = {
    texto: () => {
      const long = materials.long;
      const content = long?.text ?? entry.text;
      return `${materials.reviewed === false ? `<p class="review-note">Tema en actualización. Contrasta las referencias con la norma vigente.</p>` : ""}
        <p>${esc(teachingSections(content)[0]?.title ?? entry.title)}</p>
        <div class="actions">${button("Leer por apartados", "open-topic-reader")}${materials.hasCase ? button("Abrir caso práctico", "open-topic-case") : ""}</div>
        <small class="source">${esc(long?.source ?? entry.source)}${materials.updated ? ` · actualizado ${esc(materials.updated)}` : ""}</small>
        ${(materials.officialSources ?? []).length ? `<details class="topic-sources"><summary>Normativa y documentos oficiales (${materials.officialSources.length})</summary>
          <ul>${materials.officialSources.map(item => `<li>${esc(item.title)}${item.edition ? ` · ${esc(item.edition)}` : ""}${secureUrl(item.url) ? ` · <a href="${esc(item.url)}" target="_blank" rel="noopener">abrir</a>` : ""}</li>`).join("")}</ul></details>` : ""}`;
    },
    resumen: () => `<article class="reading">${readingText(entry.summary)}</article>`,
    esquema: () => `<ul class="topic-outline">${entry.outline.map(item => `<li>${esc(item)}</li>`).join("")}</ul>`,
    apartados: () => (materials.sections ?? []).map(item => table[item.id]).filter(Boolean).map(section =>
      `<details><summary>${esc(section.title)}</summary><article class="reading">${readingText(section.text)}</article>
      <small class="source">${esc(section.source)}</small></details>`).join(""),
    anexos: () => (materials.annexes ?? []).map((annex, i) =>
      `<details data-annex="${i}"><summary>${esc(annex.title)}</summary><small class="source">${esc(annex.source)}</small></details>`).join(""),
    figuras: () => figureGrid(figures),
  };
  const tabs = [...main.querySelectorAll("[data-topic-view]")];
  const container = get("topic-content");
  for (const tab of tabs) {
    tab.onclick = () => {
      for (const peer of tabs) peer.setAttribute("aria-pressed", peer === tab);
      const view = tab.dataset.topicView;
      container.innerHTML = presentation[view]();
      if (view === "texto") get("open-topic-reader").onclick = () => openReader({ ...entry, ...(materials.long ?? {}) });
      if (view === "texto" && get("open-topic-case")) get("open-topic-case").onclick =
        () => openReader({ ...entry, ...(materials.long ?? {}) }, "Caso práctico");
      if (view === "anexos") {
        container.querySelectorAll("[data-annex]").forEach(detail => {
          detail.addEventListener("toggle", () => {
            if (detail.open && !detail.querySelector("article")) {
              detail.insertAdjacentHTML("beforeend", `<article class="reading">${readingText(
                materials.annexes[Number(detail.dataset.annex)].text)}</article>`);
            }
          });
        });
      }
    };
  }
  (tabs.find(tab => tab.dataset.topicView === "resumen") ?? tabs[0])?.click();
  if (info?.count) {
    get("start-topic").onclick = () => loadSession("study", async () => {
      const bank = await questions(undefined, [id]);
      return { title: entry.title, partial: bank.partial,
        rows: studySample(bank.filter(p => p.t === id && usableForStudy(p) && p.x), 15) };
    });
  }
}

function savedPdfAsset(topic) {
  if (!topic?.pdf) return null;
  const target = new URL(topic.pdf, new URL(directory.pdfBase, import.meta.url)).pathname;
  let previous = null;
  for (const pack of savedDownloads.values()) {
    for (const asset of pack.assets ?? []) {
      try {
        const url = new URL(asset.url);
        if (url.pathname !== target) continue;
        if (url.searchParams.get("v") === topic.version) return url;
        previous ??= url;
      } catch { /* URL guardada inválida: se ignora. */ }
    }
  }
  return previous;
}

// El índice pertenece a una versión del PDF, aunque otra tenga las mismas páginas.
function pdfEdition(topic, page = 1) {
  const current = new URL(topic.pdf, new URL(directory.pdfBase, import.meta.url));
  current.searchParams.set("v", topic.version);
  const saved = savedPdfAsset(topic);
  const previous = saved && saved.searchParams.get("v") !== current.searchParams.get("v");
  const offline = saved && !studyOnline() && !nativeLibrary.complete;
  const file = offline ? saved : current;
  file.hash = `page=${page}`;
  const fallback = previous && !offline ? saved.href : "";
  const index = previous && offline ? " data-older" :
    topic.textFile ? ` data-text-index="./estudio-datos/${esc(topic.textFile)}"` : "";
  return { file: file.href, attributes: `data-pdf="${esc(file.href)}" data-fallback="${esc(fallback)}"${index}` };
}

function collectionPdf(kind, page, label, title) {
  const valid = pdfPageNumber(page);
  if (!valid) return "";
  return `<button type="button" class="quiet" data-collection-pdf="${esc(kind)}" data-collection-page="${valid}"
    data-collection-title="${esc(title)}">${esc(label)}</button>`;
}

function collectionCredit(collection) {
  return `<p class="collection-credit">${esc(collection.author)} · ${external(collection.licenseUrl, collection.license)}</p>`;
}

function collectionQuestionLinks(question) {
  const collection = directory.pdfCollection;
  const entry = question.collectionRef;
  if (!directory.pdfBase || !entry || typeof entry.kind !== "string" ||
      !Object.hasOwn(collection?.documents ?? {}, entry.kind)) return "";
  const original = pdfPageNumber(entry.page), key = pdfPageNumber(entry.key);
  if (!original && !key) return "";
  return `<div class="actions">${collectionPdf(entry.kind, original, `Original · p. ${original}`, question.e)}
    ${collectionPdf(entry.kind, key, `Solucionario · p. ${key}`, question.e)}</div>${collectionCredit(collection)}`;
}

// resume: apertura sin destino propio (Temario, resumen, descargas): continúa
// donde se cerró. Los saltos a un apartado, pregunta o repaso no lo usan.
async function openPdf(topic, page = 1, { position, onClose, offset = 0, resume = false } = {}) {
  if (!topic || !directory.pdfBase) return;
  try { await ensureLazy(["pdfTopics"]); } catch { /* El tema ya trae sus datos o se usará la copia guardada. */ }
  let places;
  try { places = await loadPdfViewer(); } catch { offerReload(); return; }
  const { file, attributes } = pdfEdition(topic, page);
  const place = resume ? places.savedPlace(file) : undefined;
  const focused = document.activeElement;
  const dialog = document.createElement("dialog");
  dialog.className = "pdf-reader";
  dialog.setAttribute("aria-label", topic.title);
  const start = attrNumber(place?.page ?? page, { min: 1, max: 100_000, integer: true, fallback: 1 });
  const from = attrNumber(place?.offset ?? offset, { min: 0, max: 1e7 });
  dialog.innerHTML = `<study-pdf ${attributes} data-start="${start}" data-offset="${from}" ${place ? "data-resume" : ""}></study-pdf>`;
  document.body.append(dialog);
  const viewer = dialog.querySelector("study-pdf");
  viewer.restorePosition(position);
  viewer.configure({ title: topic.title, close: () => dialog.close(),
    exams: pdfTopicFor(topic.id)?.pdf === topic.pdf ? () => examsForTopic(topic) : undefined });
  const remember = () => {
    // Sin documento abierto, o sin haberse movido, no hay sitio que guardar.
    if (!resume || !viewer.document || (!place && viewer.page === page && viewer.offset < .01)) return;
    places.savePlace(file, viewer.page, viewer.offset);
  };
  window.addEventListener("pagehide", remember);
  document.addEventListener("visibilitychange", remember);
  dialog.addEventListener("close", () => {
    remember();
    window.removeEventListener("pagehide", remember);
    document.removeEventListener("visibilitychange", remember);
    onClose?.(viewer.readingPosition());
    dialog.remove();
    focused?.focus();
  }, { once: true });
  dialog.showModal();
}

async function examsForTopic(topic) {
  if (!directory.examenesFile) return [];
  return (await json(directory.examenesFile))[topic.id] ?? [];
}

function pdfTopicFor(id) {
  return (directory.pdfTopics ?? []).find(topic => topic.id === id || topic.studyTopic === id);
}

function pdfVariant(topic, variante, titulo) {
  return { ...topic, ...variante, title: `${topic.title} · ${titulo}`, textFile: variante?.textFile };
}

// Una descarga antigua puede tener solo una parte de los PDF del tema.
function topicDocument(topic, action) {
  if (!topic) return null;
  const doc = action === "summary" ? topic.summary?.pdf && pdfVariant(topic, topic.summary, "Resumen breve")
    : action === "read" ? topic.reading?.pdf && pdfVariant(topic, topic.reading, "Lectura de estudio")
    : topic;
  return pdfAvailable(doc) ? doc : null;
}

function summaryOf(topic) {
  return topicDocument(pdfTopicFor(topic?.id) ?? topic, "summary");
}

function pdfAvailable(topic) {
  if (!directory.pdfBase || !topic) return false;
  if (studyOnline() || nativeLibrary.complete) return true;
  return Boolean(savedPdfAsset(topic));
}

const questionPdfTopic = q => {
  const current = (session ?? result)?.material?.topic;
  if (current && [q.t, q.theory].some(id => id === current.id || id === current.studyTopic)) return current;
  return pdfTopicFor(q.pdfTopic) || pdfTopicFor(q.t) || pdfTopicFor(q.theory);
};

function sectionForQuestion(q, topic) {
  const linked = topic?.sections?.find(section => section.heading === q.pdfSection);
  if (linked) return linked;
  const words = value => " " + searchKey(value).replace(/[^\p{L}\p{N}]+/gu, " ").trim() + " ";
  const stem = words(q.e), choice = words(q.o?.[q.c]);
  const sections = (topic?.sections ?? []).map(section => {
    const weights = (section.terms ?? []).map(term => {
      const literal = words(term);
      return stem.includes(literal) ? 100 + literal.length : !section.stemOnly && choice.includes(literal) ? literal.length : 0;
    });
    return { section, weight: Math.max(0, ...weights) };
  }).filter(match => match.weight).sort((a, b) => b.weight - a.weight);
  if (sections[0]?.weight !== sections[1]?.weight) return sections[0]?.section;
  if (q.pdfHint && q.pdfHint.topic === topic?.id) return { page: q.pdfHint.page, suggested: true };
}

function setQuestionMain(view, content, focus = true) {
  const flow = get("question-flow");
  if (activeView === view && flow) {
    flow.innerHTML = content;
    if (focus) main.focus();
    return;
  }
  setMain(view, `<div class="question-workspace" id="question-workspace">
    <div class="question-flow" id="question-flow">${content}</div>
    <aside class="question-pdf" id="question-pdf" aria-label="Temario en PDF" hidden></aside>
  </div>`, focus);
}

function clearQuestionPdf(state) {
  const reader = get("question-pdf");
  const position = reader?.querySelector("study-pdf")?.readingPosition();
  if (!position) return;
  if (state) {
    state.pdfZoom = position.zoom;
  }
  reader.hidden = true;
  reader.replaceChildren();
  return position;
}

function bindQuestionPdf(q, auto = false, trigger = get("answer-pdf")) {
  const reader = get("question-pdf");
  const topic = questionPdfTopic(q);
  if (!trigger || !reader || !topic) return;
  const section = sectionForQuestion(q, topic);
  const overview = topic.quickPage || topic.overviewPage;
  const start = section?.page ?? overview ?? 1;
  const target = `${topic.id}:${start}:${section?.offset ?? 0}`;
  const readingState = activeView === "session" ? session : result;
  let closedPosition;
  trigger.setAttribute("aria-expanded", String(!reader.hidden && reader.dataset.target === target));
  const show = focus => {
    // El lector se carga bajo demanda: sin él, <study-pdf> aún no tiene métodos.
    if (!customElements.get("study-pdf")) {
      loadPdfViewer().then(() => { if (trigger.isConnected) show(focus); },
        offerReload);
      return;
    }
    if (reader.hidden || reader.dataset.target !== target) {
      const text = closedPosition?.text ?? false;
      const zoom = readingState?.pdfZoom ?? 1;
      reader.dataset.target = target;
      reader.innerHTML = `<study-pdf ${pdfEdition(topic).attributes} data-start="${attrNumber(start, { min: 1, max: 100_000, integer: true, fallback: 1 })}" data-offset="${attrNumber(section?.offset, { min: 0, max: 1e7 })}" data-zoom="${attrNumber(zoom, { min: .1, max: 10, fallback: 1 })}" ${text ? "data-text" : ""}></study-pdf>`;
      const viewer = reader.querySelector("study-pdf");
      viewer.restorePosition(closedPosition);
      viewer.configure({
        title: topic.title, closeId: "close-question-pdf", exams: () => examsForTopic(topic),
        close: () => {
          closedPosition = clearQuestionPdf(readingState);
          if (session) { session.pdfClosed = true; session.pdfPinned = false; }
          const current = get("answer-pdf");
          current?.setAttribute("aria-expanded", "false");
          (current ?? main).focus();
        },
        section: section && !section.suggested && (() => viewer.go(start, section.offset)),
        overview: overview && (() => viewer.go(overview)),
        expand: () => openPdf(topic, viewer.page, {
          position: viewer.readingPosition(),
          onClose: position => { if (viewer.isConnected) viewer.restorePosition(position); },
        }),
      });
      reader.onkeydown = event => {
        if (event.key === "Escape") {
          get("close-question-pdf").click();
          event.stopPropagation();
        }
      };
      reader.hidden = false;
    }
    trigger.setAttribute("aria-expanded", "true");
    if (!focus) return;
    if (session) { session.pdfClosed = false; session.pdfPinned = true; }
    reader.querySelector(".pdf-paper").focus({ preventScroll: true });
    if (matchMedia("(max-width: 759px)").matches) reader.scrollIntoView({ block: "start" });
    else {
      const feedback = get("feedback-title");
      if (feedback && feedback.getBoundingClientRect().bottom > innerHeight * .75) {
        feedback.scrollIntoView({ block: "center" });
      }
    }
  };
  trigger.onclick = () => {
    document.querySelectorAll(".session-more[open]").forEach(menu => { menu.open = false; });
    if (session?.mode !== "exam" && session && !Number.isInteger(session.answers[session.index])) {
      (session.consulted ??= {})[session.index] = true;
      savePractice(session);
    }
    show(true);
  };
  if (auto && matchMedia("(min-width: 760px) and (orientation: landscape)").matches) {
    if (reader.hidden) show(false);
    else trigger.setAttribute("aria-expanded", "true");
  }
  return { show };
}

function revealCorrectionDetails() {
  main.querySelectorAll(".answer-links > details").forEach(details => {
    details.addEventListener("toggle", () => {
      if (details.open && details.isConnected) details.querySelector("summary").scrollIntoView({ block: "nearest" });
    });
  });
}

function glossaryDetails(entries, className, label = "Términos") {
  if (!entries.length) return "";
  return `<details class="${className}"><summary>${label}</summary>
    <dl class="answer-glossary">${entries.map(([term, name, meaning]) => `<div><dt><strong>${esc(term)}</strong> ${esc(name)}</dt><dd>${esc(meaning)}</dd></div>`).join("")}</dl>
  </details>`;
}

function startTopicPractice(topic, related = false, size = 15) {
  return loadSession("study", async () => {
    const ids = new Set(related ? topic.related : [topic.studyTopic, topic.id]);
    const pool = await questions(undefined, [...ids]);
    const selected = pool.filter(p => inStudyBank(p) && (ids.has(p.t) || ids.has(questionPdfTopic(p)?.id)));
    const pending = pendingQuestions(selected, pool, cards);
    return { title: related ? `Temas afines · ${topic.label}` : topic.title,
      partial: pool.partial, newOnly: true, topicPractice: related ? undefined : { id: topic.id, size },
      rows: studySample(pending, size || pending.length, "topic") };
  });
}

async function chooseTopicPractice(topic) {
  const stamp = launchVersion;
  const pool = await questions(undefined, [topic.studyTopic, topic.id]);
  if (launchVersion !== stamp) return;
  const rows = pool.filter(p => inStudyBank(p) && questionPdfTopic(p)?.id === topic.id);
  if (pool.partial && !rows.length) return notify("Tus descargas no cubren este tema. Comprueba la conexión.");
  const total = new Set(rows.map(questionKey)).size;
  const remaining = new Set(pendingQuestions(rows, pool, cards).map(questionKey)).size;
  const dialog = document.createElement("dialog");
  dialog.className = "topic-practice-dialog";
  dialog.setAttribute("aria-labelledby", "topic-practice-title");
  const focused = document.activeElement;
  dialog.innerHTML = `<form method="dialog"><h2 id="topic-practice-title">${esc(topic.title)}</h2>
    <p>${number.format(remaining)} preguntas nuevas · ${number.format(total - remaining)} respondidas</p>
    <div class="actions">${remaining ? `<button class="button primary" value="15">${Math.min(15, remaining)} nuevas</button>
      ${remaining > 15 ? `<button class="button" value="30">${Math.min(30, remaining)} nuevas</button>` : ""}
      ${remaining > 30 ? '<button class="button" value="0">Todas las pendientes</button>' : ""}` :
      '<button class="button primary" value="review">Ir a repaso</button>'}
      <button class="button quiet" value="cancel">Cerrar</button></div></form>`;
  document.body.append(dialog);
  dialog.addEventListener("click", event => { if (event.target === dialog) dialog.close("cancel"); });
  dialog.addEventListener("close", () => {
    const choice = dialog.returnValue;
    dialog.remove();
    focused?.focus?.();
    if (choice === "review") go("review");
    else if (choice && choice !== "cancel") startTopicPractice(topic, false, Number(choice));
  }, { once: true });
  dialog.showModal();
}

function pdfShelf() {
  if (!directory.pdfBase || !directory.pdfTopics?.length) return "";
  return `<section class="panel pdf-shelf" aria-label="Temarios en PDF">
    <div class="form-grid">
      <label class="field">Programa<select id="pdf-program">${directoryPrograms().map(p => option(p.id, p.name)).join("")}</select></label>
      <label class="field">Buscar tema<input id="pdf-search" type="search" placeholder="Ej. normalización o redes"></label>
    </div>
    <nav id="pdf-blocks" class="block-picker" aria-label="Bloques del temario"></nav>
    <div id="pdf-topics"></div>
  </section>`;
}

function priorityView() {
  getProgram();
  const topics = (directory.pdfTopics ?? []).filter(topic => topic.priority);
  const since = topics[0]?.priority.since;
  const changes = {
    "b1-t07": "Reglamento europeo de inteligencia artificial",
    "b1-t08": "Guías CCN-STIC de la serie 800",
    "b2-t02": "Videoconferencia",
    "b2-t06": "Inteligencia artificial, riesgos, inteligencia de negocio, OLTP y OLAP",
    "b3-t09": "Enfoques clásicos y ágiles e integración continua",
    "b4-t03": "Computación en la nube y servicios en la nube",
  };
  setMain("priorities", heading("Qué estudiar") + `<div class="of-extras">
    <section class="panel exam-roadmap" id="tai-roadmap">
      <h2>TAI 2026 · Ingreso libre</h2>
      <p>Hasta 80 preguntas de temario y 20 del supuesto elegido. Cada parte vale 50 puntos y exige 25.
        El bloque II entra en ambos itinerarios. Practica tu itinerario y usa tandas de preguntas para localizar los artículos y excepciones del bloque I que te cuestan.</p>
      <div class="actions">
        <button type="button" class="button primary" data-roadmap-topic="b2-t06">Practicar inteligencia artificial e inteligencia de negocio</button>
        <button type="button" class="button" data-roadmap-track="desarrollo">Supuestos II + III</button>
        <button type="button" class="button" data-roadmap-track="sistemas">Supuestos II + IV</button>
        ${external("https://www.boe.es/diario_boe/txt.php?id=BOE-A-2026-24839", "Convocatoria oficial")}
      </div>
    </section>
    <section class="panel priority-filters">
      <div class="form-grid">
        <label class="field">Programa<select id="priority-program">${directoryPrograms().map(p => option(p.id, p.name)).join("")}</select></label>
        <label class="field">Orden<select id="priority-sort">${option("exams", "Más presencia en exámenes")}
          ${option("recent", `Más presencia desde ${since ?? "el corte reciente"}`)}
          ${option("changes", "Cambios en la convocatoria")}${option("mine", "Mis fallos y repasos")}</select></label>
        <label class="field">Buscar tema<input id="priority-query" type="search" placeholder="Ej. SQL o seguridad"></label>
      </div>
      <details class="priority-method"><summary>Cómo se calculan estas prioridades</summary>
        <p>La prioridad refleja la frecuencia de cada tema en exámenes oficiales recientes. En GSI se calcula con las preguntas oficiales con clave definitiva (58 temas; la muestra puede variar según la convocatoria). El orden personal prioriza los temas donde acumulas más fallos o repasos pendientes.</p>
      </details>
    </section><div id="priority-list"></div></div>`);
  get("tai-roadmap").onclick = event => {
    const topic = event.target.closest("[data-roadmap-topic]");
    if (topic) chooseTopicPractice(pdfTopicFor(topic.dataset.roadmapTopic)).catch(error => notify(error.message));
    const track = event.target.closest("[data-roadmap-track]");
    if (track) {
      lastCaseTrack = track.dataset.roadmapTrack;
      lastCaseWritten = false;
      lastCaseStatus = "pending";
      go("cases");
    }
  };
  const list = get("priority-list"), program = get("priority-program"), sort = get("priority-sort"), query = get("priority-query");
  program.value = libraryChoice.program;
  const personal = { counts: new Map(), ready: !cards.size };
  let limit = 12;
  const histories = (t, group) => t.priority[group].series;
  function render() {
    const term = searchKey(query.value);
    get("tai-roadmap").hidden = program.value !== "tai-2026";
    sort.querySelector('[value="changes"]').disabled = program.value !== "tai-2026";
    const corte = topics.find(t => t.program === program.value)?.priority?.since ?? since;
    sort.querySelector('[value="recent"]').textContent = `Más presencia desde ${corte ?? "el corte reciente"}`;
    if (sort.value === "changes" && program.value !== "tai-2026") sort.value = "exams";
    const selected = topics.filter(t => t.program === program.value &&
      (sort.value !== "changes" || changes[t.id]) &&
      searchKey(`${t.label} ${t.scope} ${t.review?.summary ?? ""} ${t.review?.example ?? ""}`).includes(term));
    const current = t => personal.counts.get(t.id);
    selected.sort((a, b) => {
      const av = current(a), bv = current(b);
      return (sort.value === "mine" ? (bv?.wrong ?? 0) - (av?.wrong ?? 0) || (bv?.due ?? 0) - (av?.due ?? 0) : 0) ||
        (sort.value === "recent" ? histories(b, "recent") - histories(a, "recent") : 0) ||
        histories(b, "own") - histories(a, "own") || histories(b, "recent") - histories(a, "recent") ||
        b.priority.own.preguntas - a.priority.own.preguntas || a.id.localeCompare(b.id);
    });
    if (!selected.length) {
      const hayPrograma = topics.some(t => t.program === program.value);
      if (term) {
        list.innerHTML = '<section class="panel">No hay temas con esa búsqueda.</section>';
      } else if (hayPrograma) {
        list.innerHTML = '<section class="panel">No hay temas con prioridad para este programa con ese orden.</section>';
      } else {
        list.innerHTML = `<section class="panel"><p>Aún no hay estadísticas de frecuencia por tema para ${esc(programName(program.value))}. Puedes estudiar sus temas desde Temas o practicar exámenes oficiales en Simulacros.</p>
          <div class="actions"><button type="button" class="button primary" id="priority-go-guided">Ir a Temas</button><button type="button" class="button" id="priority-go-exam">Ir a Simulacros</button></div></section>`;
        get("priority-go-guided").onclick = () => go("guided");
        get("priority-go-exam").onclick = () => go("exam");
      }
      return;
    }
    const maximum = Math.max(1, ...selected.map(t => histories(t, "own")));
    const personalMessage = sort.value !== "mine" || personal.counts.size ? "" :
      `<p class="priority-empty">${personal.ready ? "Cuando respondas preguntas, aquí verás tus fallos y repasos por tema." : "Cargando tu historial…"}</p>`;
    list.innerHTML = personalMessage + selected.slice(0, limit).map(t => {
      const { own, recent, extra, concepts } = t.priority;
      const study = current(t);
      return `<article class="panel priority-card">
        <div class="priority-heading"><div><small>${esc(t.label)}</small><h2>${esc(t.title)}</h2></div>
          <div class="exam-signal"><strong>${own.series}</strong> <span>exámenes oficiales</span>
            <progress max="${maximum}" value="${own.series}" aria-label="${esc(t.label)} en ${own.series} exámenes oficiales"></progress>
          </div></div>
        ${changes[t.id] ? `<p class="program-change"><strong>Programa 2026.</strong> ${esc(changes[t.id])}</p>` : ""}
        <p>${esc(t.review?.summary ?? (own.series ? "Prioridad calculada con preguntas oficiales de esta oposición; aún no hay ficha de repaso publicada." : "Este tema aún no tiene preguntas oficiales en la muestra."))}</p>
        <ul class="priority-evidence"><li>${own.preguntas} preguntas distintas</li>
          <li>${recent.series} exámenes desde ${t.priority.since}</li>${extra.series ? `<li>${extra.series} exámenes de referencia</li>` : ""}</ul>
        ${study ? `<p class="personal-signal">${study.seen} practicadas · ${study.wrong} con último intento fallado · ${study.due} pendientes</p>` : ""}
        <div class="actions">
          <button type="button" class="button primary" data-priority-test="${esc(t.id)}">Practicar tema</button>
          ${directory.pdfBase ? `<button type="button" class="button" data-priority-pdf="${esc(t.id)}">Ver repaso en PDF</button>` : ""}
        </div>
        ${concepts.length ? `<details class="topic-details"><summary>Conceptos y frecuencia</summary><ul class="concept-evidence">
          ${concepts.map(c => `<li><strong>${esc(c.name)}</strong><span>${c.own.series ?
            `${c.own.series} exámenes oficiales · ${c.own.preguntas} preguntas` :
            c.extra.series ? `${c.extra.series} exámenes de referencia` : "Incluido en el programa"}</span></li>`).join("")}
        </ul></details>` : ""}</article>`;
    }).join("") + (selected.length > limit ? `<div class="actions">${button(`Ver más temas (${selected.length - limit})`, "priority-more")}</div>` : "");
  }
  // U8 (deepseek 1): el banco (30,9 MB) no se carga al abrir Qué estudiar:
  // solo se pide al ordenar por «Mis fallos y repasos», que es lo único
  // que necesita el historial personal por tema.
  const ensurePersonal = () => {
    if (personal.cargando || personal.ready) return;
    personal.cargando = true;
    if (!cards.size) { personal.ready = true; return; }
    // Pack mínimo: solo los bloques con tarjetas tuyas; el fichero de casos
    // entero solo si quedan tarjetas sin resolver en esos bloques.
    const cardBlocks = [...new Set([...cards.values()].map(card => card.block)
      .filter(block => directory.blocks.some(entry => entry.id === block)))];
    questions(cardBlocks.length ? cardBlocks : undefined).then(async items => {
      let extra = [];
      if ([...cards.keys()].some(id => !items.some(question => question.id === id))) {
        const cases = await json(directory.caseFile);
        extra = cases.flatMap(c => c.questions).filter(question => cards.has(question.id));
      }
      return [...items, ...extra];
    }).then(items => {
      if (!list.isConnected) return;
      personal.counts = topicProgress(topics, items.filter(usableForStudy), cards, progress.isDue);
      personal.ready = true;
      if (sort.value === "mine") render();
    }).catch(error => { personal.cargando = false; if (list.isConnected) notify(error.message); });
  };
  const update = () => { limit = 12; if (sort.value === "mine") ensurePersonal(); render(); };
  program.onchange = () => { setProgram(program.value); update(); };
  sort.onchange = query.oninput = update;
  list.onclick = event => {
    const target = event.target.closest("button");
    if (target?.id === "priority-more") {
      const start = limit;
      limit += 12;
      render();
      list.querySelectorAll("[data-priority-test]")[start]?.focus();
    }
    if (target?.dataset.priorityPdf) {
      const topic = pdfTopicFor(target.dataset.priorityPdf);
      openPdf(topic, topic.quickPage || topic.overviewPage || 1);
    }
    if (target?.dataset.priorityTest) startTopicPractice(pdfTopicFor(target.dataset.priorityTest), false);
  };
  if (sort.value === "mine") ensurePersonal();
  render();
}

function bindPdfShelf() {
  const shelf = get("pdf-topics");
  if (!shelf) return;
  const program = get("pdf-program"), search = get("pdf-search"), blocks = get("pdf-blocks");
  const packs = new Map((directory.downloads ?? []).filter(pack => pack.kind === "tema").map(pack => [pack.id, pack]));
  program.value = getProgram();
  const fold = s => s.normalize("NFD").replace(/\p{Mark}/gu, "").toLowerCase();
  function render() {
    const terms = fold(search.value.trim()).split(/\s+/).filter(Boolean);
    const groups = new Map();
    const topics = directory.pdfTopics.filter(t => t.program === program.value);
    for (const topic of topics) {
      if (!groups.has(topic.block)) groups.set(topic.block, []);
      groups.get(topic.block).push(topic);
    }
    const activeBlock = libraryChoice.blocks[program.value] || groups.keys().next().value;
    blocks.hidden = Boolean(terms.length);
    blocks.innerHTML = [...groups.keys()].map((name, index) => {
      const short = name.match(/bloque\s+(?:[IVX]+|\d+)/i)?.[0] || name;
      return `<button type="button" class="button quiet" data-pdf-block="${index}" aria-pressed="${name === activeBlock}">${esc(short)} <small>${groups.get(name).length}</small></button>`;
    }).join("");
    const selected = (terms.length ? topics : groups.get(activeBlock) ?? []).filter(t => {
      const content = fold(`${t.label} ${t.title} ${t.scope}`);
      return terms.every(word => content.includes(word) || (word.length >= 5 && word.endsWith("s") && content.includes(word.slice(0, -1))));
    });
    // Temas oficiales del programa sin PDF: se muestran como «En preparación»,
    // sin ningún botón que abra material (evita botones rotos).
    const pendingShown = (directory.pendingTopics ?? []).filter(t => {
      if (t.program !== program.value) return false;
      const content = fold(`${t.label} ${t.title}`);
      return terms.every(word => content.includes(word) || (word.length >= 5 && word.endsWith("s") && content.includes(word.slice(0, -1))));
    });
    blocks.onclick = event => {
      const button = event.target.closest("[data-pdf-block]");
      if (!button) return;
      libraryChoice.blocks[program.value] = [...groups.keys()][Number(button.dataset.pdfBlock)];
      render();
      blocks.querySelector('[aria-pressed="true"]')?.focus({ preventScroll: true });
    };
    shelf.innerHTML = selected.length ? `
        ${terms.length ? "" : `<h2 class="pdf-block-heading">${esc(activeBlock)}</h2>`}
        <div class="pdf-rows">${selected.map(t => `<article class="pdf-topic">
          <small>${esc(t.label)} · ${t.pages} pág.${packs.has(`tema-${t.id}`) ? ` · ${number.format(packs.get(`tema-${t.id}`).count)} preguntas` : ""}</small>
          <h3>${esc(t.title)}</h3>
          <div class="topic-actions">
            ${t.guided ? `<button class="button primary" type="button" data-guided-topic="${esc(t.id)}">Estudiar</button>` : ""}
            ${topicDocument(t, "summary") ? `<button class="button ${t.guided ? "" : "primary"}" type="button" data-pdf="${esc(t.id)}" data-summary="true" title="${t.summary.pages} páginas">Resumen · ${t.summary.pages} pág.</button>` : ""}
            ${pdfAvailable(t) ? `<button class="button ${t.guided || t.summary ? "" : "primary"}" type="button" data-pdf="${esc(t.id)}" title="${t.pages} páginas">${t.summary ? `Completo · ${t.pages} pág.` : "Temario PDF"}</button>` : ""}
          </div>
          <details class="topic-more"><summary>Más</summary>
            <div class="topic-actions">
              <button class="button quiet" type="button" data-practice="${esc(t.id)}">Practicar tema</button>
              ${topicDocument(t, "read") ? `<button class="button quiet" type="button" data-pdf="${esc(t.id)}" data-reading="true" title="${t.reading.pages} páginas">Lectura de estudio</button>` : ""}
              ${android ? "" : `<button class="button quiet" type="button" data-pack-go="tema-${esc(t.id)}">Descargar tema</button>`}
            </div>
          </details>
          ${t.directed ? `<details class="topic-details"><summary>PDF de referencia</summary><div class="actions">
            ${t.related.map(id => pdfTopicFor(id)).filter(Boolean).map(source =>
              `<button type="button" class="quiet" data-pdf="${esc(source.id)}">${esc(source.label)} · ${esc(source.title)}</button>`).join("")}
            </div></details>` : ""}</article>`).join("")}</div>` : '<p class="muted">No hay temas con esa búsqueda.</p>';
    if (!terms.length && pendingShown.length) {
      shelf.innerHTML += `<h2 class="pdf-block-heading">En preparación (${pendingShown.length})</h2>
        <p class="muted">Estos temas del programa aún no tienen PDF ni práctica.</p>
        <div class="pdf-rows">${pendingShown.map(t => `<article class="pdf-topic">
          <small>${esc(t.label)}</small>
          <h3>${esc(t.title)}</h3>
        </article>`).join("")}</div>`;
    }
  }
  program.onchange = () => { setProgram(program.value); render(); };
  search.oninput = render;
  shelf.onclick = event => {
    const btn = event.target.closest("[data-pdf], [data-practice], [data-guided-topic]");
    if (!btn) return;
    if (btn.dataset.guidedTopic) return abrirGuiado(btn.dataset.guidedTopic);
    const topic = pdfTopicFor(btn.dataset.pdf || btn.dataset.practice);
    if (!topic) return;
    if (!btn.dataset.pdf) return chooseTopicPractice(topic).catch(error => notify(error.message));
    const doc = topicDocument(topic, btn.dataset.summary ? "summary" : btn.dataset.reading ? "read" : "pdf");
    if (!doc) return notify("Este PDF no está disponible sin conexión.");
    const page = btn.dataset.quick ? topic.quickPage || topic.overviewPage : topic.overviewPage || topic.quickPage;
    openPdf(doc, doc === topic ? page || 1 : 1, { resume: !btn.dataset.quick });
  };
  render();
}

function library() {
  const blocks = directory.blocks.filter(b => directory.topics.some(t => t.id.startsWith(b.id + "-")));
  const topicLinks = prefix => directory.topics.filter(t => t.id.startsWith(prefix))
    .map(t => `<button type="button" data-topic="${esc(t.id)}">${esc(t.title)}</button>`).join("");
  const list = prefix => `<div class="question-list">${topicLinks(prefix)}</div>`;
  const cylProgram = (directory.cylPrograms ?? []).map(program =>
    `<details><summary>${esc(program.title)}</summary>
      ${secureUrl(program.url) ? `<a class="source" href="${esc(program.url)}" target="_blank" rel="noopener">Programa oficial</a>` : ""}
      <details><summary>Materias comunes</summary>${list(program.id + "-comun-")}</details>
      <details><summary>Materias específicas</summary>${list(program.id + "-especifico-")}</details></details>`).join("");
  setMain("library", heading("Temario") + `<div class="of-extras">` + pdfShelf() + `<details class="panel complementary" ${directory.pdfBase ? "" : "open"}>
    <summary>Lectura web y material complementario</summary>
    ${blocks.map(b => `<details><summary>${esc(b.name)}</summary>${
      b.id === "cyl" ? `${cylProgram}<details><summary>Técnico Superior · programa de 2025</summary>
      <details><summary>Materias comunes</summary>${list("cyl-comun-")}</details>
      <details><summary>Materias específicas</summary>${list("cyl-especifico-")}</details></details>` :
      `${list(b.id + "-")}${directory.materialCounts?.[b.id]?.annexes ? `<button type="button" class="quiet" data-topic="${esc(b.id)}">
      Recursos generales del bloque</button>` : ""}`
    }</details>`).join("")}
    <section id="reading"></section>
  </details></div>`);
  bindPdfShelf();
  let selection = 0;
  main.querySelectorAll("[data-topic]").forEach(btn => {
    btn.onclick = async () => {
      const version = ++selection;
      try {
        const id = btn.dataset.topic;
        const file = directory.materialFiles?.[id.split("-", 1)[0]];
        const [table, materials] = await Promise.all([json(directory.theoryFile), file ? json(file) : {}]);
        if (activeView !== "library" || version !== selection || !get("reading")) return;
        const entry = table[id] ?? { title: "Recursos generales del bloque",
          source: directory.blocks.find(block => block.id === id)?.name ?? "" };
        const scoped = materials[id] ?? {};
        const info = directory.topics.find(topic => topic.id === id);
        get("reading").innerHTML = topicSheet(entry, scoped, table, info, id);
        hydrateTopicSheet(entry, scoped, table, info, id);
        get("reading").scrollIntoView({ block: "nearest" });
      } catch (error) { notify(error.message); }
    };
  });
}

/* Recordatorio discreto de copia de seguridad (U8, spark 7): una línea
   descartable en Mi progreso cuando la última copia tiene más de 7 días.
   Claves propias de presentación; sin notificaciones ni cambios de formato. */
const copiaKey = "opofuente-ultima-copia-v1";
const avisoCopiaKey = "opofuente-aviso-copia-v1";
const leerFechaCopia = key => {
  try {
    const fecha = Number(localStorage.getItem(key));
    return Number.isFinite(fecha) && fecha > 0 ? fecha : 0;
  } catch { return 0; }
};
function avisoCopia() {
  const ultima = leerFechaCopia(copiaKey);
  if ((Date.now() - ultima) / 86400000 <= 7 || (Date.now() - leerFechaCopia(avisoCopiaKey)) / 86400000 <= 7) return "";
  const texto = ultima ? `Última copia: hace ${Math.floor((Date.now() - ultima) / 86400000)} días` : "Aún no has guardado una copia de seguridad.";
  return `<p class="backup-nudge" id="backup-nudge">${texto} <button type="button" class="quiet" id="backup-now">Exportar ahora</button>
    <button type="button" class="quiet" id="backup-later" aria-label="Descartar el recordatorio">Descartar</button></p>`;
}

async function progressView() {
  setMain("progress", heading("Mi progreso") + '<p role="status">Cargando historial…</p>');
  try {
    const [exams, completions, estudios, dias] = await Promise.all([
      progress.allExams(), progress.allCaseCompletions(),
      progress.allGuidedStudies().catch(() => []), progress.allStudyDays().catch(() => []),
    ]);
    if (activeView !== "progress") return;
    const all = [...cards.values()].filter(card => !excludedReviews.has(card.id));
    const attempts = all.reduce((total, card) => total + card.attempts, 0);
    const hits = all.reduce((total, card) => total + card.hits, 0);
    const assisted = all.reduce((total, card) => total + (card.assisted ?? 0), 0);
    const resolved = [...directory.cases, ...directory.openCases].filter(item => completions[item.id] > 0).length;
    const rows = exams.sort((a, b) => b.date - a.date).slice(0, 12);
    const programa = getProgram();
    const programaLabel = programShort(programa);
    const temas = (directory.pdfTopics ?? directory.guidedSummary ?? []).filter(t => t.program === programa && t.guided);
    const porId = new Map(temas.map(t => [t.id, t]));
    const filas = (estudios ?? []).filter(row => porId.has(row?.id));
    const leidos = filas.reduce((total, row) =>
      total + Math.min(row.read?.length ?? 0, porId.get(row.id).guided?.sections ?? 0), 0);
    const controles = filas.reduce((total, row) =>
      total + new Set((row.history ?? []).filter(h => h.kind === "checkpoint").map(h => h.section)).size, 0);
    const fallidas = all.filter(progress.needsRetry);
    const hasDetail = attempts > 0 || assisted > 0 || resolved > 0 || rows.length > 0 || leidos > 0 || controles > 0 || fallidas.length > 0;
    // U8 (deepseek 1): los pendientes del banco se calculan tras pintar, sin
    // bloquear la vista con los 30,9 MB. La casilla se rellena al llegar.
    const etiquetaPendientes = studyOnline() || nativeLibrary.complete ? "Pendientes del banco" : "Pendientes en las descargas";
    const detalle = hasDetail ? `
      <details class="panel" open>
        <summary>Detalle</summary>
        ${metrics([["Preguntas practicadas", number.format(all.filter(c => c.attempts).length)],
          ["Respuestas registradas", number.format(attempts)], ["Aciertos", attempts ? `${score.format(hits / attempts * 100)} %` : "—"]])}
        <dl class="metrics"><div><dt>${etiquetaPendientes}</dt><dd id="progress-pending" aria-live="polite">…</dd></div></dl>
        ${metrics([
          ["Consultas de apuntes", number.format(assisted)], ["Supuestos resueltos", `${resolved} de ${directory.cases.length + directory.openCases.length}`]])}
        ${rows.length ? `<section class="panel progress-exams"><h2>Últimos simulacros</h2>
          <ul>${rows.map((row, i) => `<li>${esc(row.title)} · ${new Date(row.date).toLocaleDateString("es-ES")} ·
          ${score.format(row.score)} de ${number.format(row.correct + row.wrong + row.blank)} puntos netos
          ${row.ids?.length ? `<button type="button" class="button quiet" data-exam-record="${i}">Ver corrección</button>` : ""}</li>`).join("")}</ul></section>` : ""}
      </details>` : "";
    const diagnosticoRecomendado = !hasDetail && recomendarDiagnostico(programa, dias.length > 0);
    setMain("progress", heading("Mi progreso") + `<div class="of-extras">
      ${progress.temporary ? `<p class="panel pad" role="status">${progress.temporaryNotice}</p>` : ""}
      <section class="panel">
        <label class="field">Oposición activa<select id="progress-program" aria-label="Oposición activa">${directoryPrograms().map(p => option(p.id, p.name)).join("")}</select></label>
        <h2>${esc(programaLabel)}</h2>
        ${metrics([["Apartados leídos", number.format(leidos)],
          ["Controles completados", number.format(controles)],
          ["Fallos por revisar", `<span id="progress-mistakes" aria-live="polite">${fallidas.length ? "…" : "0"}</span>`]])}
        <p class="sub" id="progress-case-mistakes" hidden></p>
      </section>
      ${hasDetail ? "" : `<section class="panel">
        <h2>Siguiente paso recomendado</h2>
        <div class="actions">${diagnosticoRecomendado ? accesoDiagnostico :
          '<button type="button" class="button primary" data-go="guided">Ir a Temas</button><button type="button" class="button" data-go="study">Empezar un test</button>'}</div>
      </section>`}
      ${weekPanel(dias)}${detalle}
      <section class="panel">
        <h2>Copia de seguridad</h2>
        ${android ? `<p>La app Android todavía no puede exportar ni importar el progreso: no hay copia de seguridad.
          Si desinstalas la app o borras sus datos, lo perderás.</p>` : `${progress.temporary ? `<p>${progress.temporaryBackupNotice}</p>` : `
        ${hasDetail ? avisoCopia() : ""}
        <p>Exporta tu progreso para llevarlo a otro navegador o dispositivo. Incluye las tandas y supuestos a medias.</p>`}
        ${pausedExam ? `<p role="note">El simulacro en curso no viaja en la copia: su reloj sigue corriendo.</p>` : ""}
        <div class="actions">${button("Exportar progreso", "export")} ${button("Importar progreso", "import")}
          <input type="file" accept=".json,application/json" id="import-file" hidden></div>`}
      </section>
      </div>`, false);
    main.querySelectorAll("[data-exam-record]").forEach(btn => {
      btn.onclick = () => openExamRecord(rows[Number(btn.dataset.examRecord)]);
    });
    const selectorPrograma = get("progress-program");
    if (selectorPrograma) {
      selectorPrograma.value = programa;
      selectorPrograma.onchange = () => { setProgram(selectorPrograma.value); progressView(); };
    }
    // Pendientes y fallos del programa visible: solo se cargan sus bloques y
    // cada pregunta cuenta según su tema.
    if (hasDetail) countProgramProgress(programScope(programa), fallidas);
    const exportarCopia = async () => {
      if (progress.temporary) return notify(progress.temporaryBackupNotice);
      try {
        const omitted = [];
        const data = await progress.exportProgress(omitted);
        if (omitted.length && !await askConfirm({ title: "La copia no estará completa",
          message: `Quedará fuera, por estar dañado o superar el límite: ${omitted.join(", ")}. Seguirá guardado en este dispositivo.`,
          confirmLabel: "Exportar sin ello" })) return;
        const text = JSON.stringify(data);
        const name = `testario-progreso-${madridDay.format(new Date())}.json`;
        // En móvil, compartir el fichero (Drive, correo…) en vez de descargar;
        // si el usuario cancela, no se marca como guardada. Sin compartir
        // disponible, descarga como hasta ahora.
        try {
          const file = new File([text], name, { type: "application/json" });
          if (navigator.canShare?.({ files: [file] })) {
            await navigator.share({ files: [file], title: "Copia de seguridad de Testario" });
            try { localStorage.setItem(copiaKey, String(Date.now())); } catch {}
            get("backup-nudge")?.remove();
            return;
          }
        } catch (error) {
          if (error?.name === "AbortError") return;
          // Compartir no disponible o fallido: se sigue con la descarga.
        }
        const href = URL.createObjectURL(new Blob([text], { type: "application/json" }));
        const a = document.createElement("a");
        a.href = href;
        a.download = name;
        a.click();
        setTimeout(() => URL.revokeObjectURL(href), 1000);
        try { localStorage.setItem(copiaKey, String(Date.now())); } catch {}
        get("backup-nudge")?.remove();
      } catch (error) { notify(error.message); }
    };
    // El WebView de Android ignora la descarga y el selector: sin botones allí.
    if (get("export")) get("export").onclick = exportarCopia;
    if (get("backup-now")) get("backup-now").onclick = exportarCopia;
    if (get("backup-later")) get("backup-later").onclick = () => {
      try { localStorage.setItem(avisoCopiaKey, String(Date.now())); } catch {}
      get("backup-nudge")?.remove();
    };
    if (get("import")) get("import").onclick = () => progress.temporary
      ? notify(progress.temporaryBackupNotice) : get("import-file").click();
    if (get("import-file")) get("import-file").onchange = async e => {
      if (progress.temporary) return notify(progress.temporaryBackupNotice);
      const file = e.target.files[0];
      if (!file) return;
      let data;
      try {
        // El tamaño se comprueba antes de leer: un fichero enorme no llega a parsearse.
        progress.checkImportSize(file.size);
      } catch (error) {
        e.target.value = "";
        notify(error.message, 12000);
        return;
      }
      try {
        data = JSON.parse(await file.text());
      } catch {
        e.target.value = "";
        notify("El archivo está dañado o incompleto; no se ha cambiado nada.");
        return;
      }
      try {
        const outcome = await progress.importProgress(data);
        await refreshCards();
        if (activeView === "progress") await progressView();
        const message = importMessage(outcome);
        if (outcome?.planFailed) showPlanFailed();
        let waiting = [];
        if (data.practices?.packs) {
          await initialDownloads;
          await ensureLazy(["downloads"]).catch(() => {});
          waiting = waitingRuns(data.practices.packs, savedDownloads, directory.downloads);
        }
        if (waiting.length) showWaitingRuns(waiting, message);
        else notify(message, outcome?.planFailed || outcome?.microFailed || outcome?.diagnosticoFailed ? 15000 : undefined);
      } catch (error) { notify(error.message); }
      finally { e.target.value = ""; }
    };
  } catch (error) { notify(error.message); }
}

const planFailedText = "Tu progreso se importó, pero los ajustes del plan (fecha de examen y objetivo diario) no se pudieron restaurar. Vuelve a configurarlos en Inicio; si quieres, repite la importación cuando haya espacio de almacenamiento.";
// Aviso que se queda en Mi progreso hasta cambiar de vista (el aviso flotante dura pocos segundos).
function showPlanFailed() {
  const view = activeView === "progress" && main.querySelector(".of-extras");
  if (!view) return;
  get("import-plan-failed")?.remove();
  view.insertAdjacentHTML("afterbegin", `<section class="panel pad" id="import-plan-failed" role="alert"><p>${esc(planFailedText)}</p>
    <div class="actions"><button type="button" class="button quiet" data-go="home">Ajustar plan en Inicio</button></div></section>`);
}

// Resultado de importar una copia: avisa de lo que se importó pero no se pudo restaurar por completo.
function importMessage(outcome) {
  const parts = [outcome?.practicesFailed ?
    "Progreso importado, pero faltan tandas a medias: libera espacio y vuelve a importar el archivo." :
    "Progreso importado."];
  if (outcome?.planFailed) {
    parts.push("Los ajustes del plan (fecha de examen y objetivo diario) no se pudieron restaurar: vuelve a configurarlos en Inicio.");
  }
  const missing = [];
  if (outcome?.microFailed) missing.push("las micro-sesiones de «Para ti»");
  if (outcome?.diagnosticoFailed) missing.push("los últimos diagnósticos");
  if (missing.length) {
    parts.push(`No se pudieron restaurar ${missing.join(" ni ")}. Cuando el navegador permita guardar los datos, vuelve a importar la copia.`);
  }
  return parts.join(" ");
}

// Tandas importadas cuyo material no está en este dispositivo. No se borra
// nada: esperan a la descarga. Sin catálogo no se da ninguna por retirada.
function waitingRuns(copies, saved, catalog) {
  const stored = packPractices();
  return Object.keys(copies).map(key => stored[key])
    .filter(run => run?.questionIds?.[run.index] && !saved.has(run.packId) && !run.packId.startsWith("caso-"))
    .map(run => {
      const pack = catalog?.find(item => item.id === run.packId);
      return { id: run.packId, title: pack?.title ?? run.title, index: run.index, short: Boolean(run.packShort),
        retired: Boolean(catalog) && !pack };
    });
}

function waitingText(waiting) {
  const names = list => [...new Set(list.map(run => `«${run.title}»`))].join(", ");
  const missing = waiting.filter(run => !run.retired), gone = waiting.filter(run => run.retired);
  return [
    missing.length && `${missing.length === 1 ? "1 tanda a medias necesita" : `${missing.length} tandas a medias necesitan`} descargar su material para continuar: ${names(missing)}.`,
    gone.length && `Ya no está en el catálogo de descargas: ${names(gone)}. El avance se conserva.`,
  ].filter(Boolean).join(" ");
}
// fin de waitingText()

// El aviso queda fijo en Mi progreso, con un acceso a cada material.
function showWaitingRuns(waiting, message) {
  const text = `${message} ${waitingText(waiting)}`;
  const view = activeView === "progress" && main.querySelector(".of-extras");
  if (!view) return notify(text);
  get("import-pending")?.remove();
  view.insertAdjacentHTML("afterbegin", `<section class="panel pad" id="import-pending"><p role="status" tabindex="-1"></p>
    <div class="actions">${waiting.filter(run => !run.retired).map(run =>
      `<button type="button" class="button quiet" data-pack-go="${esc(run.id)}">Descargar «${esc(run.title)}» · ${run.short ? "tanda corta, " : ""}pregunta ${run.index + 1}</button>`).join("")}</div></section>`);
  const panel = get("import-pending");
  panel.querySelector("p").textContent = text;
  (panel.querySelector("button") ?? panel.querySelector("p")).focus();
}

async function countProgramProgress(scope, failed) {
  // Los huecos de esta pintura: si se repinta, la respuesta tardía no los toca.
  const pendingSlot = get("progress-pending"), missSlot = get("progress-mistakes"), caseSlot = get("progress-case-mistakes");
  try {
    const blocks = scopeBlocks(scope);
    const bank = await questions(blocks);
    if (activeView !== "progress") return;
    const own = bank.filter(p => matchesStudyScope(p.b, p.t, scope));
    const eligible = own.filter(inStudyBank);
    const pending = new Set(pendingQuestions(eligible, bank, cards).map(questionKey)).size;
    const distinct = new Set(eligible.map(questionKey)).size;
    // Sin conexión, la etiqueta de pendientes ya dice «en las descargas».
    const suffix = bank.partial ? " en las descargas" : "";
    if (pendingSlot) pendingSlot.textContent = `${number.format(pending)} de ${number.format(distinct)}${
      studyOnline() || nativeLibrary.complete ? suffix : ""}`;
    const ownIds = new Set(own.map(q => q.id));
    if (missSlot) missSlot.textContent = `${number.format(failed.filter(c => ownIds.has(c.id)).length)}${suffix}`;
    // Los fallos de supuestos que no están en el banco van aparte.
    const inBank = new Set(bank.map(q => q.id));
    const loaded = new Set(blocks ?? directory.blocks.map(b => b.id)).add("casos");
    const outside = failed.filter(c => !inBank.has(c.id) && loaded.has(c.block));
    if (!outside.length) return;
    const cases = await json(directory.caseFile).then(rows => rows.flatMap(c => c.questions), downloadedCaseQuestions);
    const caseIds = new Set(cases.map(q => q.id));
    const count = outside.filter(c => caseIds.has(c.id)).length;
    if (count && caseSlot) {
      caseSlot.textContent = `Fallos de supuestos, fuera del banco: ${number.format(count)}`;
      caseSlot.hidden = false;
    }
  } catch {
    for (const slot of [pendingSlot, missSlot]) if (slot?.textContent === "…") slot.textContent = "sin conexión";
  }
}

// Corrección de un simulacro ya entregado. Solo lee: la nota guardada manda.
async function openExamRecord(row) {
  const stamp = ++launchVersion;
  notify("Cargando la corrección…");
  try {
    await prepareSession();
    if (stamp !== launchVersion) return;
    let complete = fullBank();
    const load = async blocks => {
      const rows = await questions(blocks);
      complete &&= !rows.partial;
      return rows;
    };
    let record = examRecord(row, await load(row.blocks?.length ? row.blocks : undefined));
    // Una pregunta puede haber cambiado de bloque desde el simulacro.
    if (record.missing && complete && row.blocks?.length) record = examRecord(row, await load());
    complete &&= fullBank();
    if (stamp !== launchVersion) return;
    if (!record.questions.length) {
      return notify(complete ? "Las preguntas de este simulacro ya no están en esta edición." :
        "Sin conexión no se pueden cargar las preguntas de este simulacro. Sigue guardado.");
    }
    result = { ...record, mode: "exam", title: row.title, summary: row, archived: { complete } };
    showResult();
    window.scrollTo(0, 0);
  } catch (error) { if (stamp === launchVersion) notify(error.message); }
}

// Avisos de una corrección guardada: qué falta y si ya no cuadra con la nota.
function archivedNotes({ archived, missing, questions, answers, summary }) {
  if (!archived) return "";
  const count = test => questions.filter((q, i) => gradable(q) && test(q, answers[i])).length;
  const changed = !missing && (count((q, a) => a === q.c) !== summary.correct ||
    count((q, a) => Number.isInteger(a) && a !== q.c) !== summary.wrong);
  const one = missing === 1, lost = one ? "1 pregunta" : `${number.format(missing)} preguntas`;
  return `<p role="note">Simulacro del ${new Date(summary.date).toLocaleDateString("es-ES")}: la nota es la de ese día.${
    missing ? archived.complete ? ` ${one ? "Falta" : "Faltan"} ${lost} que ya no ${one ? "está" : "están"} en esta edición; se muestra el resto.` :
      ` No se han podido cargar ${lost}: comprueba la conexión.` : ""}${
    changed ? " El banco ha cambiado desde entonces y la hoja puede no coincidir con la nota." : ""}</p>`;
}
// fin de archivedNotes()

async function refreshCards() {
  cards = new Map((await progress.allCards()).map(c => [c.id, c]));
}

function topicEdition(topic) {
  return packEdition(`tema-${topic.id}`);
}

function packEdition(id, saved = savedDownloads.get(id)) {
  const current = directory.downloads?.find(item => item.id === id);
  const selected = studyOnline() || nativeLibrary.complete ? current ?? saved : saved ?? current;
  return { current, saved, selected };
}

function caseProgress(previous, questions, loaded) {
  // El primer render vuelve a guardar la sesión. Una copia temporal no
  // acredita que se hayan retirado las preguntas que le faltan.
  if (previous && loaded.previous) {
    const ids = new Set(questions.map(q => q.id));
    if (previous.questionIds?.some(id => !ids.has(id))) {
      throw Error("Faltan preguntas en la descarga. Tu avance se conserva. Vuelve a intentarlo con conexión.");
    }
  }
  return realignCase(previous, questions);
}

async function loadTopicPack(topic) {
  const { material, notice, previous, pack } = await loadEdition(topicEdition(topic));
  if (notice) notify(notice);
  if (previous) return { material: { ...material, rows: await checkedPackRows(pack, material.rows) }, previous };
  return { material, previous };
}

async function loadEdition({ current, saved, selected }, collection) {
  if (!selected && collection) return { material: await json(collection) };
  if (!selected) throw Error("Descarga este tema para estudiarlo sin conexión.");
  let pack = selected, material;
  try {
    material = await json(pack.file);
  } catch (error) {
    if (!saved || saved.file === pack.file) throw error;
    pack = saved;
    material = await json(pack.file);
  }
  const previous = pack === saved && current?.file !== saved.file;
  const notice = !previous ? "" : current ? "Estás usando la descarga de una edición anterior." :
    "Estás usando la descarga guardada. No se pudo comprobar la edición.";
  return { material, previous, notice, pack: pack.file === saved?.file ? saved : undefined };
}

// Guardar un tema desde su índice, sin pasar por Descargas. Android trae su biblioteca.
function topicOffline(topic) {
  const id = `tema-${topic.id}`;
  const pack = directory.downloads?.find(item => item.id === id);
  if (android || !pack || !("serviceWorker" in navigator)) return null;
  const saved = savedDownloads.get(id);
  return { saved: Boolean(saved) && !saved.missingReader, size: megabytes(downloadSize(pack)) };
}

async function saveTopic(topic, onProgress) {
  navigator.storage?.persist?.().catch(() => {});
  updateDownloads(await downloadCommand("packs-save", { id: `tema-${topic.id}`, withPdfs: true }, onProgress));
}

let guided = null, guidedPromise = null;
function loadGuided() {
  if (guided) return Promise.resolve(guided);
  guidedPromise ??= import("./estudio-tema-vista.mjs").then(({ createGuidedView }) => {
    guided = createGuidedView({
  main, directory: () => directory, render: html => setMain("guided", html),
  loadPack: async topic => {
    await prepareSession();
    return (await loadTopicPack(topic)).material;
  },
  packAvailable: topic => Boolean(savedDownloads.has(`tema-${topic.id}`) ||
    (studyOnline() || nativeLibrary.complete) && topicEdition(topic).current),
  offline: () => !studyOnline() && !nativeLibrary.complete, topicOffline, saveTopic,
  esc, inline: readingInline, reading: readingText, questionPrompt, questionOptions, answerVerdict, proposalNote, usableForStudy, whyNot, questionCode,
  questionSource, figureMarkup, openPdf, pdfAvailable, notify, refreshCards, summaryOf,
  getProgram, setProgram, practiceTopic: topic => startTopicPractice(topic, false, 10), goView: go,
});
    return guided;
  }).finally(() => { guidedPromise = null; });
  return guidedPromise;
}
const abrirGuiado = (...args) => ensureLazy(["pdfTopics"]).catch(() => {}).then(() => loadGuided())
  .then(g => { rutaDeTema(args[0]); return g.open(...args); }, () => moduleFailed("guided")).catch(error => notify(error.message));

// «Temas» abre el catálogo; si llega por «#tema/<id>» (temaAlLlegar), abre ese tema.
let temaAlLlegar = "";
function paginaTemas() {
  const id = temaAlLlegar;
  temaAlLlegar = "";
  if (id && directory.pdfTopics?.some(t => t.id === id)) return abrirGuiado(id);
  if (id) notify("No encontramos ese tema. Te mostramos todos los temas.");
  sincronizarRuta("guided", RUTAS.guided, true);
  return guided.catalog();
}

/* Diagnóstico inicial de TAI: 20 preguntas (5 por bloque) del banco actual.
   La selección, la corrección y las prioridades son de estudio-diagnostico.mjs;
   aquí solo se carga el banco, se pinta y se enlaza con Temas y Tests. El estado
   (diag) vive en memoria: salir o recargar a mitad no guarda nada ni toca sesiones,
   prácticas o tarjetas. Solo al terminar se guarda el último resultado por programa
   y las falladas o en blanco se marcan como dudas en Repaso (sin contar intentos). */
const diagAyudas = () => ({
  esc, inline: readingInline, enunciado: questionPrompt,
  opciones: (q, elegida) => questionOptions(q, elegida, false),
  bloque: b => blockNames?.[b] ?? `Bloque ${String(b).replace(/^b/i, "")}`,
  tema: t => { const topic = pdfTopicFor(t); return topic ? `${topic.label} · ${topic.title}` : String(t); },
  temaCorto: t => pdfTopicFor(t)?.label ?? String(t),
  fecha: dayLabel,
});

// Último resultado por programa (almacén local con copia en memoria si el navegador lo bloquea o falla).
const diagStore = resilientStorage();
const diagGuardado = () => leerDiagnostico(diagStore, getProgram());
const diagnosticoUltimo = () => {
  try { return diagnosticoUltimoHtml(diagGuardado(), diagAyudas()); } catch { return ""; }
};
// «Ver prioridades» reabre el resultado guardado; «Repetir» empieza otro intento con otra selección.
function enlazarDiagnosticoUltimo() {
  main.querySelectorAll("[data-diag-ultimo]").forEach(boton => {
    boton.onclick = () => {
      if (boton.dataset.diagUltimo === "ver") diagVer = true;
      else diagIntento += 1;
      return go("diagnostico");
    };
  });
}

// «Estudiar <tema>»: lectura guiada directa (#tema/<id>) o, si no hay, el catálogo de Temas (#temas).
function estudiarTemaDiagnostico(tema) {
  const destino = destinoEstudioTema(tema, directory.pdfTopics);
  if (destino.tipo === "lectura") return abrirGuiado(destino.id, true);
  notify(destino.aviso);
  return go("guided");
}

async function diagnostico() {
  const version = ++launchVersion;
  const ver = diagVer;
  diagVer = false;
  setSesion(null);
  diag = null;
  getProgram();
  if (libraryChoice.program !== DIAGNOSTICO_PROGRAMA) {
    setMain("diagnostico", diagnosticoNoDisponibleHtml(programName(libraryChoice.program), diagAyudas()));
    get("diag-use-tai").onclick = () => {
      if (setProgram(DIAGNOSTICO_PROGRAMA) !== DIAGNOSTICO_PROGRAMA) return notify("TAI no está disponible en esta edición.");
      diagnostico();
    };
    return;
  }
  const guardado = diagGuardado();
  // Un intento nuevo el mismo día no repite la selección del ya guardado.
  if (guardado) diagIntento = Math.max(diagIntento, guardado.intento);
  if (ver && guardado) {
    diag = estadoDeRegistro(guardado);
    return diagResultado(diag);
  }
  setMain("diagnostico", '<p role="status">Preparando el diagnóstico…</p>');
  try {
    if (initialDownloads) await initialDownloads;
    await prepareSession();
    if (version !== launchVersion) return;
    const blocks = DIAGNOSTICO_BLOQUES.filter(id => directory.blocks.some(block => block.id === id));
    const bank = blocks.length ? await questions(blocks) : [];
    if (version !== launchVersion) return;
    const seen = new Set();
    const rows = bank.filter(p => inStudyBank(p) && matchesStudyScope(p.b, p.t, "tai") && p.vigencia !== "historica" &&
      !seen.has(questionKey(p)) && seen.add(questionKey(p)));
    diagPlan = { ...prepararDiagnostico(rows, { semilla: semillaDiagnostico(madridDay.format(new Date()), diagIntento + 1) }),
      parcial: Boolean(bank.partial) };
    diagIntro();
  } catch (error) {
    if (version !== launchVersion) return;
    setMain("diagnostico", `<section class="panel gap diag pr-result" role="alert"><h1>No se ha podido preparar el diagnóstico</h1>
      <p>${esc(error.message)}</p><div class="actions"><button type="button" class="button primary" id="diag-retry">Reintentar</button>
      <button type="button" class="button quiet" data-go="home">Volver a Inicio</button></div></section>`);
    get("diag-retry").onclick = diagnostico;
  }
}

function diagIntro() {
  setMain("diagnostico", diagnosticoIntroHtml(diagPlan, diagAyudas()));
  const start = get("diag-start");
  if (start) start.onclick = () => { diag = crearDiagnostico(diagPlan); diagPregunta(); };
}

// opcion: tras elegir se devuelve el foco a esa opción; si no, al enunciado.
function diagPregunta(opcion) {
  const estado = diag;
  if (!estado || estado.fase !== "curso") return;
  setMain("diagnostico", diagnosticoPreguntaHtml(estado, diagAyudas()), false);
  const ultima = estado.indice === estado.preguntas.length - 1;
  const ir = destino => { moverDiagnostico(estado, destino); diagPregunta(); };
  main.querySelectorAll("[data-choice]").forEach(boton => {
    boton.onclick = () => {
      const eleccion = Number(boton.dataset.choice);
      responderDiagnostico(estado, estado.indice, eleccion);
      diagPregunta(eleccion);
      if (avanceDiagnostico(estado).completo) notify(`Has respondido las ${estado.preguntas.length} preguntas. Pulsa «Ver resultado» cuando quieras.`);
    };
  });
  get("diag-prev").onclick = () => ir(estado.indice - 1);
  if (get("diag-next")) get("diag-next").onclick = () => ir(estado.indice + 1);
  get("diag-skip").onclick = () => {
    dejarEnBlancoDiagnostico(estado, estado.indice);
    if (ultima) diagPregunta(); else ir(estado.indice + 1);
  };
  for (const id of ["diag-finish", "diag-finish-early"]) if (get(id)) get(id).onclick = () => diagTerminar(estado);
  if (Number.isInteger(opcion)) main.querySelector(`[data-choice="${opcion}"]`)?.focus({ preventScroll: true });
  else get("diag-q")?.focus();
}

async function diagTerminar(estado) {
  const { blancos } = avanceDiagnostico(estado);
  if (blancos) {
    const seguir = await askConfirm({ title: "Finalizar el diagnóstico",
      message: `${blancos === 1 ? "Queda 1 pregunta sin responder y contará" : `Quedan ${blancos} preguntas sin responder y contarán`} como en blanco. ¿Ver el resultado?`,
      confirmLabel: "Ver resultado", cancelLabel: "Seguir respondiendo" });
    if (seguir !== true) return;
  }
  if (diag !== estado || estado.fase !== "curso") return;
  finalizarDiagnostico(estado);
  await diagGuardarResultado(estado);
  if (diag === estado) diagResultado(estado);
}

// Una sola vez por diagnóstico (la fase ya no es «curso»): guarda el último resultado y pasa las
// falladas y en blanco a Repaso como dudas. markDoubts no cuenta intentos y no repite tarjetas
// (lo ya marcado conserva su fecha), así que repetir el diagnóstico no infla el historial.
async function diagGuardarResultado(estado) {
  const fallos = new Set(estado.fin.resultado.detalle.filter(d => d.estado !== "acierto").map(d => String(d.id)));
  const filas = estado.preguntas.filter(q => fallos.has(String(q.id)) && usableForStudy(q));
  if (filas.length) {
    estado.repaso = { n: filas.length, ok: false };
    try {
      await progress.markDoubts(filas);
      estado.repaso.ok = true;
      await refreshCards();
    } catch (error) {
      if (!estado.repaso.ok) notify(`No se pudieron añadir las falladas a Repaso: ${error.message}`);
    }
  }
  const registro = registroDeDiagnostico(estado, { fecha: madridDay.format(new Date()), ts: Date.now(),
    intento: diagIntento + 1, repaso: estado.repaso });
  if (!registro || !guardarDiagnostico(diagStore, DIAGNOSTICO_PROGRAMA, registro)) {
    notify("No se pudo guardar el resultado en este dispositivo. Seguirá visible mientras no cierres la pestaña.");
  }
}

function diagResultado(estado) {
  setMain("diagnostico", diagnosticoResultadoHtml(estado, diagAyudas()));
  main.querySelectorAll("[data-diag-tema]").forEach(boton => {
    boton.onclick = () => estudiarTemaDiagnostico(boton.dataset.diagTema);
  });
  main.querySelectorAll("[data-diag-bloque]").forEach(boton => { boton.onclick = () => diagPracticarBloque(boton.dataset.diagBloque); });
  get("diag-repeat").onclick = () => { diagIntento += 1; diagnostico(); };
}

// Tanda de refuerzo del bloque: preguntas aún sin responder, como el resto de tandas.
function diagPracticarBloque(block) {
  return loadSession("study", async () => {
    const pool = await questions([block]);
    const rows = pool.filter(p => inStudyBank(p) && matchesStudyScope(p.b, p.t, "tai"));
    return { title: `Refuerzo · ${blockNames?.[block] ?? block}`, partial: pool.partial, newOnly: true,
      rows: studySample(pendingQuestions(rows, pool, cards), 15, "official") };
  });
}

const pages = { home, parati: paraTi, guided: paginaTemas, study: studySetup, exam: examSetup, agenda, review: reviewSetup,
  cases: caseSetup, library, priorities: priorityView, progress: progressView, downloads: downloadsView, diagnostico };

// Salir de un repaso no pierde la última respuesta aún sin valorar.
async function rateLeftAnswer() {
  const s = session;
  if (!Number.isInteger(s.answers[s.index]) || s.ratings[s.index]) return;
  await rate(s.answers[s.index] === s.questions[s.index].c ? progress.Rating.Good : progress.Rating.Again, false);
}

async function go(view) {
  if (session?.mode === "exam") return leaveExam(view);
  const version = ++launchVersion;
  if (session?.mode === "review") {
    await rateLeftAnswer();
    if (version !== launchVersion) return;
  }
  // Salir, el menú y Atrás deben proteger el mismo avance.
  if (session && session.mode !== "review") {
    const s = session;
    const status = savePractice(s);
    if (status === "failed") {
      const leave = await askConfirm({ title: "No se pudo guardar el avance",
        message: "Comprueba el espacio y los permisos de almacenamiento. Pulsa Salir de nuevo para reintentar. Si sales ahora, perderás los últimos cambios.",
        confirmLabel: "Salir sin guardar", cancelLabel: "Seguir aquí" });
      if (!leave || version !== launchVersion || s !== session) return;
    } else if (s.packRetry || s.correctionReplay) {
      notify("El repaso de falladas no se puede reanudar.");
    } else if (status === "saved" && s.caseId) {
      notify("Supuesto guardado. Puedes continuar donde lo dejaste.");
    }
    if (s.timed) clearInterval(countdown);
  }
  session = null;
  result = null;
  setSesion(null);
  const needs = lazyForView[view];
  if (needs?.length) {
    const aviso = setTimeout(() => {
      if (version === launchVersion) setMain(view, '<p role="status" class="of-home">Cargando…</p>');
    }, 150);
    try { await ensureLazy(needs); } catch { /* Sin el perezoso, la vista pinta lo que haya en el índice. */ }
    finally { clearTimeout(aviso); }
    if (version !== launchVersion) return;
  }
  if (view === "guided" && !guided) {
    const aviso = setTimeout(() => { if (version === launchVersion) setMain("guided", '<p role="status" class="of-home">Cargando temas.</p>'); }, 150);
    try { await loadGuided(); }
    catch { if (version === launchVersion) moduleFailed("guided"); return; }
    finally { clearTimeout(aviso); }
    if (version !== launchVersion) return;
  }
  getProgram();
  const guidedProgram = activeView === "guided" ? document.querySelector("#guided-program")?.value : "";
  studyScopePreselect = view === "study" && (activeView === "home" || activeView === "guided") ? studyScopeForProgram(guidedProgram || libraryChoice.program) : "";
  pages[view]();
}

/* URLs compartibles (#tests, #progreso, #tema/<id>…; ?programa= se conserva).
   El hash sigue a la vista que pinta setMain: pushState al navegar, nada si la URL
   ya la representa (así popstate/hashchange no crean bucles). «go» es el único
   camino de entrada desde el hash, igual que desde el menú. La guarda de Atrás
   (estudio-atras.mjs) sigue mandando: ver escribirRuta y alCambiarRuta. */
let rutasListas = false, rutaClave = "inicio", guardaArriba = false, rutaLongitud = 0;
const esGuardaAtras = () => history.state?.testarioAtras === true;

// reemplazar: sustituye la entrada actual. suave: Inicio sustituye a la vista de la que sube en
// vez de apilarse encima (así Atrás desde Inicio no vuelve a ella en bucle).
// Con la guarda de Atrás encima solo se reescribe su URL: la entrada de debajo se corrige
// cuando la guarda se retira (alCambiarRuta), sin apilar entradas de más.
function escribirRuta(hash, reemplazar, suave = false) {
  try {
    const url = urlDeRuta(location, hash);
    // La envoltura Android no usa el historial del WebView: solo se reescribe.
    if (android || reemplazar || esGuardaAtras()) history.replaceState(history.state, "", url);
    else if (suave) history.replaceState({ opofuenteRuta: true }, "", url);
    else history.pushState({ opofuenteRuta: true }, "", url);
    rutaClave = parsearRuta(hash).clave;
  } catch { /* Sin historial la app funciona igual, sin URL propia. */ }
}

// exacto: la URL debe ser justo ese hash (tema abierto o catálogo); si no, vale cualquier
// URL de la misma vista.
function sincronizarRuta(view, hash = hashDeVista(view), exacto = false) {
  if (!rutasListas || hash === undefined) return;
  const actual = parsearRuta(location.hash);
  if (!actual.desconocida && (exacto ? actual.clave === parsearRuta(hash).clave : actual.view === view)) {
    rutaClave = actual.clave;
    return;
  }
  escribirRuta(hash, false, view === "home");
}

function rutaDeTema(id) {
  if (directory?.pdfTopics?.some(t => t.id === id)) sincronizarRuta("guided", hashDeTema(id), true);
}

const vistaDisponible = view => view !== "library" || Boolean(directory.pdfBase);
const anclaInterna = id => { try { return Boolean(id && document.getElementById(id)); } catch { return false; } };

function avisoRuta(ruta) {
  notify(ruta.desconocida
    ? `No encontramos «${String(ruta.texto).slice(0, 40)}». Te llevamos a Inicio.`
    : "Esa sección no está disponible en esta edición. Te llevamos a Inicio.");
}

// A partir de aquí la URL sigue a las vistas. Un simulacro en marcha manda sobre cualquier hash.
function iniciarRutas(sesion) {
  rutaClave = parsearRuta(location.hash).clave;
  rutasListas = true;
  try {
    // Se anota cuándo estudio-atras.mjs coloca su guarda y cuántas entradas hay, para distinguir
    // un popstate que la deja atrás (Atrás) de una entrada nueva del navegador (hash tecleado).
    guardaArriba = esGuardaAtras();
    rutaLongitud = history.length;
    const apilar = history.pushState;
    history.pushState = function (estado, ...resto) {
      const resultado = apilar.call(this, estado, ...resto);
      guardaArriba = estado?.testarioAtras === true;
      rutaLongitud = history.length;
      return resultado;
    };
  } catch { /* Sin historial no hay guarda que seguir. */ }
  if (sesion?.mode === "exam" && !sesion.paused && !coincideRuta(location.hash, "exam")) escribirRuta(RUTAS.exam, true);
}

// Arranque: hash válido → su vista; sin hash → Inicio con la URL limpia; desconocido → Inicio con aviso.
function abrirRutaInicial() {
  const ruta = parsearRuta(location.hash);
  let destino = ruta;
  if (ruta.desconocida && anclaInterna(ruta.texto)) { escribirRuta("", true); destino = parsearRuta(""); }
  else if (ruta.desconocida || !vistaDisponible(ruta.view)) {
    avisoRuta(ruta);
    escribirRuta("", true);
    destino = parsearRuta("");
  }
  rutaClave = destino.clave;
  return destino.view === "home" ? home().catch(loadFailed) : irARuta(destino.view, destino.tema).catch(loadFailed);
}

// Mismo camino que el menú: go() guarda la sesión y comprueba que no se pierda nada.
function irARuta(view, tema) {
  temaAlLlegar = tema ?? "";
  return go(view).finally(() => { temaAlLlegar = ""; });
}

function navegarARuta(ruta) {
  if (session?.mode === "exam") {
    // El reloj del simulacro no se detiene: Atrás o un hash cambiado a mano no te sacan sin avisar.
    notify("Simulacro en curso: pulsa Salir si quieres dejarlo en pausa.");
    escribirRuta(rutaClave, true);
    return;
  }
  let destino = ruta;
  if (ruta.desconocida || !vistaDisponible(ruta.view)) {
    avisoRuta(ruta);
    escribirRuta(RUTAS.home, true);
    destino = parsearRuta(RUTAS.home);
  }
  rutaClave = destino.clave;
  irARuta(destino.view, destino.tema);
}

function alCambiarRuta(event) {
  if (!rutasListas) return;
  if (event?.type === "popstate") {
    const dejaGuarda = guardaArriba, nueva = history.length > rutaLongitud;
    guardaArriba = esGuardaAtras();
    rutaLongitud = history.length;
    // Atrás de la app (o su retirada) deja la guarda y cae en la entrada de la misma vista: no se
    // navega, solo se corrige su URL si la vista cambió mientras la guarda estaba encima.
    if (dejaGuarda && !guardaArriba && !nueva) {
      if (parsearRuta(location.hash).clave !== rutaClave && !android) {
        try { history.replaceState(history.state, "", urlDeRuta(location, rutaClave)); } catch { /* Sin historial. */ }
      }
      return;
    }
    if (guardaArriba) return;
  }
  const ruta = parsearRuta(location.hash);
  if (ruta.desconocida ? anclaInterna(ruta.texto) : ruta.clave === rutaClave) return;
  navegarARuta(ruta);
}

function exitSession() {
  const s = session;
  if (!s || busy) return;
  return go(s.mode === "cases" ? s.caseReturn || (s.packId ? "downloads" : "cases") : "home");
}

async function leaveExam(view) {
  if (busy) return;
  busy = true;
  try {
    pausedExam = await progress.storeExam({ ...session, paused: true });
    clearInterval(countdown);
    session = null;
    go(view);
    notify("Simulacro guardado. El tiempo sigue corriendo.");
  } catch (error) { notify(error.message); }
  finally { busy = false; }
}

async function resumeExam() {
  if (busy) return;
  busy = true;
  const stamp = ++launchVersion;
  try {
    await prepareSession();
    if (stamp !== launchVersion) return;
    session = await progress.storeExam({ ...pausedExam, paused: false });
    pausedExam = null;
    renderSession();
  } catch (error) { notify(error.message); }
  finally { busy = false; }
  if (session?.mode === "exam") startClock();
}

// ownStore: la sesión nueva no escribe en la tanda guardada (descargas, repetir falladas).
async function loadSession(mode, load, { ownStore = false } = {}) {
  if (mode === "exam" && pausedExam) {
    go("home");
    notify("Continúa el simulacro guardado desde Inicio.");
    return;
  }
  const previous = mode === "study" && !ownStore ? savedPractice() : null;
  if (practiceStarted(previous)) {
    const version = launchVersion;
    const choice = await askConfirm({ title: "Tienes una tanda a medias",
      message: `«${previous.title}», pregunta ${previous.index + 1}. Si empiezas otra, la sustituirá cuando respondas su primera pregunta.`,
      confirmLabel: "Continuar la anterior", cancelLabel: "Empezar otra", dismissLabel: "Cancelar" });
    if (version !== launchVersion || choice === null) return;
    if (choice) return continuePractice(previous);
  }
  const stamp = ++launchVersion;
  const view = activeView;
  const restore = view === "results" ? showResult : pages[view];
  try {
    setMain(view, '<p role="status">Preparando preguntas…</p>');
    await prepareSession();
    if (launchVersion !== stamp) return;
    const data = await load();
    if (launchVersion !== stamp) return;
    if (data.cancelled) return restore();
    if (!data.rows.length) {
      restore();
      notify(data.notice ? data.notice : data.partial ? "Tus descargas no tienen preguntas para esta selección. Comprueba la conexión." :
        data.newOnly ? "Has respondido todas las preguntas de esta selección. Tienes los repasos en Repaso." :
        "No hay preguntas disponibles para esta selección.");
      return;
    }
    let next = { mode, title: data.title, questions: data.rows, index: 0, answers: {}, ratings: {},
      continuous: Boolean(data.continuous), completed: 0,
      context: data.context, guide: data.guide, caseId: data.caseId, caseReturn: data.caseReturn, compact: Boolean(data.compact),
      recall: Boolean(data.recall), recallShown: false, mix: Boolean(data.mix),
      correctionReplay: Boolean(data.correctionReplay), pending: data.pending,
      newOnly: Boolean(data.newOnly), rememberIds: Boolean(data.rememberIds), topicPractice: data.topicPractice,
      motivos: data.motivos, packId: data.pack?.id, packFile: data.pack?.file, material: data.material, packShort: data.short, packRetry: data.retry,
      denom: data.denom, timed: Boolean(data.timed), deadline: data.deadline,
      id: globalThis.crypto?.randomUUID?.() ?? `exam-${Date.now()}-${Math.random()}` };
    if (mode === "exam") {
      next.deadline = Date.now() + data.duration * 60_000;
      next.duration = Number(data.duration);
      next = await progress.storeExam(next, true);
      if (launchVersion !== stamp) {
        session = next;
        renderSession();
        startClock();
        return;
      }
    } else if (next.timed && !next.deadline) {
      next.deadline = Date.now() + (Number(data.minutes) || 45) * 60_000;
      savePractice(next);
    }
    session = next;
    renderSession();
    if (mode === "exam" || next.timed) startClock();
    if (data.notice) notify(data.notice);
  } catch (error) {
    if (launchVersion !== stamp) return;
    restore();
    notify(error.message);
  }
}

// La pantalla bloqueada puede provocar tanto visibilitychange como pagehide.
// Solo la primera señal congela el saldo. Los simulacros conservan su hora límite.
function pauseCaseClock() {
  if (session?.mode !== "cases" || !session.timed || session.pausedRemaining != null) return;
  clearInterval(countdown);
  session.pausedRemaining = Math.max(0, session.deadline - Date.now());
  savePractice(session);
}

function restoreCaseClock() {
  if (document.hidden || session?.pausedRemaining == null) return;
  session.deadline = Date.now() + session.pausedRemaining;
  delete session.pausedRemaining;
  startClock();
}

function startClock() {
  clearInterval(countdown);
  if (session?.mode === "cases" && document.hidden) return pauseCaseClock();
  const tick = () => {
    if (!session || (session.mode !== "exam" && !session.timed)) {
      clearInterval(countdown);
      return;
    }
    if (session.pausedRemaining != null) return;
    const remaining = Math.max(0, Math.ceil((session.deadline - Date.now()) / 1000));
    const clock = get("clock");
    if (clock) {
      clock.textContent = `${Math.floor(remaining / 60)}:${String(remaining % 60).padStart(2, "0")}`;
      clock.classList.toggle("urgent", remaining < 60);
    }
    if (session.mode === "exam" && remaining > 0) warnExamTime(session, remaining);
    if (remaining === 0 && !busy) { clearInterval(countdown); finishSession(); return; }
    clearInterval(countdown);
    countdown = setInterval(tick, remaining <= 60 ? 250 : 1000);
  };
  countdown = setInterval(tick, 1000);
  tick();
}

// Avisa una vez a falta de 10 y de 5 minutos (solo de 5 en simulacros de menos
// de 20). Oculta u ocupada, la página espera al siguiente tic.
function warnExamTime(s, remaining) {
  if (busy || document.hidden) return;
  const duration = s.duration ?? Infinity;
  const due = (duration < 20 ? [5] : [10, 5]).filter(minutes =>
    minutes < duration && remaining <= minutes * 60 && !s.warned?.includes(minutes));
  if (!due.length) return;
  s.warned = [...(s.warned ?? []), ...due];
  const left = Math.ceil(remaining / 60);
  const blank = s.questions.length - Object.keys(s.answers).length;
  notify(`${left === 1 ? "Queda 1 minuto" : `Quedan ${left} minutos`} · ${blank} sin responder.`);
  // Si no se puede anotar, como mucho el aviso se repite al recargar.
  progress.markExamWarnings(s.id, s.warned).catch(() => {});
}

function questionOptions(q, chosen, reveal) {
  const verdict = reveal && answerVerdict(q, chosen);
  return q.o.map((text, i) => {
    const selected = i === chosen;
    const correct = verdict && i === q.c;
    const wrong = verdict && selected && !correct;
    const status = correct ? verdict.caption : wrong ? "Tu respuesta" : selected && reveal ? "Tu elección" : "";
    return `<button type="button" class="option ${correct ? "correct" : wrong ? "wrong" : selected ? "selected" : ""}"
      data-choice="${i}" aria-pressed="${selected}" ${reveal ? "disabled" : ""}>
      <span class="letter">${letter(i)}</span><span>${readingInline(text)}${status ? `<small class="option-status">${status}</small>` : ""}</span></button>`;
  }).join("");
}

function whyNot(q, chosen) {
  if (!Array.isArray(q.w) || !gradable(q)) return "";
  const rows = q.o.map((text, i) => q.w[i] ? `<li class="${i === chosen ? "chosen" : ""}"><span class="letter">${letter(i)}</span>
    <div><strong>${readingInline(text)}</strong>${i === chosen ? '<small class="option-status">Tu respuesta</small>' : ""}
    <p>${readingInline(q.w[i])}</p></div></li>` : "").join("");
  return rows ? `<div class="answer-why-not"><h3>Por qué las otras no</h3><ul>${rows}</ul></div>` : "";
}

// El resultado se dice con palabras, sin depender del color. Sin clave no hay
// veredicto; con clave propuesta no se afirma que la respuesta sea correcta.
const proposedKey = q => (q.keyState ?? q.keyStatus ?? q.proof) === "propuesta";
function proposalNote(rows) {
  return rows.some(proposedKey)
    ? '<p class="muted" role="note">En las preguntas con respuesta propuesta, se cuenta como acierto coincidir con la propuesta.</p>' : "";
}

function answerVerdict(q, chosen) {
  if (!gradable(q)) return null;
  const proposed = proposedKey(q);
  const caption = proposed ? "Respuesta propuesta" : "Respuesta correcta";
  const proof = proposed ? "Respuesta orientativa" : answerProof(q);
  const blank = !Number.isInteger(chosen);
  const hit = chosen === q.c;
  const text = blank ? "En blanco" : proposed
    ? (hit ? "Coincide con la respuesta propuesta" : "No coincide con la respuesta propuesta")
    : hit ? "Correcta" : "Incorrecta";
  return { mark: blank ? "" : hit ? "✓" : "✗", text, caption, proof };
}

function correctedQuestion(q, chosen) {
  const verdict = answerVerdict(q, chosen);
  const rule = verdict ? q.c : chosen;
  const caption = verdict?.caption ?? "Tu respuesta";
  const missed = Number.isInteger(chosen) && chosen !== rule;
  const state = !verdict ? "" : missed ? "incorrect" : chosen === rule ? "accepted" : "";
  const long = q.e.trim().length > 315 || q.e.split("\n").length > 5;
  const preview = long ? shortContext(q.e, 315) : q.e;
  return `<h1 class="question-title">${questionPrompt(preview)}</h1>
    ${long ? `<details class="question-extra">
      <summary>Leer enunciado completo</summary><p>${questionPrompt(q.e)}</p></details>` : ""}
    ${Number.isInteger(rule) ? `<div class="corrected-option ${state}">
      ${verdict ? `<p class="answer-verdict">${verdict.mark ? `<span aria-hidden="true">${verdict.mark}</span> ` : ""}${verdict.text}</p>` : ""}
      <p><small>${caption}</small><strong><span class="answer-letter">${letter(rule)}.</span> ${readingInline(q.o[rule])}</strong></p>
      ${missed ? `<p class="chosen-answer"><small>Marcaste ${letter(chosen)}</small> ${readingInline(shortContext(q.o[chosen], 110))}</p>` : ""}
    </div>` : ""}
    `;
}

function questionPdfAction(q, beforeAnswer = false) {
  // Sin PDFs en esta edición (pdfBase null) nunca se promete un PDF: ni el
  // lector ni un pack «sin descargar» que jamás contendría el documento.
  if (!directory.pdfBase) return "";
  const topic = questionPdfTopic(q);
  if (!pdfAvailable(topic)) {
    const pack = topic && directory.downloads?.find(item => item.id === `tema-${topic.id}`);
    return pack?.pdfs?.length ? `<button type="button" class="button quiet" data-pack-go="${esc(pack.id)}">PDF sin descargar</button>` : "";
  }
  const section = sectionForQuestion(q, topic);
  const label = beforeAnswer ? "Consultar apuntes" : "PDF";
  const page = section ? `p. ${section.page}` : "";
  return `<button type="button" class="button quiet answer-pdf" id="answer-pdf" aria-controls="question-pdf"
    aria-keyshortcuts="P" title="${esc(beforeAnswer ? topic.title : section?.label || section?.heading || topic.title)}">${page ? `${label} · ${page}` : label}</button>`;
}

function questionCode(q, open = false) {
  return q.code ? `<details class="question-extra" ${open ? "open" : ""}><summary>Código del ejercicio</summary>
    <pre class="reading-code" tabindex="0"><code>${esc(q.code)}</code></pre></details>` : "";
}

function avisoVigencia(q) {
  const text = q?.vigencia === "historica" ? "Normativa o tecnología de su convocatoria; puede no estar vigente." :
    q?.vigencia === "discrepancia" ? "La clave oficial es discutible; lee la explicación." : "";
  return text ? `<p class="answer-vigencia" role="note">${text}</p>` : "";
}

function answerProof(q) {
  if (q.collectionAuthor === "haddouche") return "Respuesta orientativa";
  // Catálogo sin cargar (recarga sin red): no es lo mismo que orientativa.
  if (q.exam && !directory.exams) return "Procedencia no disponible";
  const exam = q.exam && (directory.exams ?? []).find(item => item.id === q.exam);
  if (q.exam && (!exam || orientativePaper(exam))) return "Respuesta orientativa";
  const source = q.proof === "oficial" ? "Plantilla oficial" : "Respuesta cotejada con fuente";
  const labels = { definitiva: "Plantilla oficial", oficial: "Plantilla oficial",
    cotejada_fuente: source, fuente: source,
    provisional: "Plantilla provisional",
    propuesta: "Respuesta orientativa", oficial_sin_etiqueta: "Respuesta orientativa",
    "sin verificar": "Respuesta orientativa", practica: "Respuesta orientativa",
    ampliacion: "Respuesta orientativa" };
  return labels[q.keyState] ?? labels[q.keyStatus] ?? labels[q.proof] ?? "Respuesta orientativa";
}

// Con el catálogo de exámenes cargado: sin él no se distinguen las orientativas.
const officialKey = q => q.proof === "oficial" && answerProof(q) !== "Respuesta orientativa";

function answerBody(q, choice, compact = false, context) {
  if (!gradable(q)) return '<section><h2>Plantilla pendiente</h2></section>';
  const verdict = answerVerdict(q, choice);
  const { main: explanation, rest } = explanationBlocks(q.x, compact);
  const topic = questionPdfTopic(q);
  const section = sectionForQuestion(q, topic);
  const reason = explanation || section?.reason;
  const topicId = topic?.id || q.t;
  const glossary = definitions([q.e, q.o[q.c], q.o[choice], q.x, section?.reason, section?.contrast, section?.lesson, ...q.o, q.context, context]
    .filter(Boolean).join(" "), topicId);
  const [term, , meaning] = definitions(q.o[q.c], topicId).find(([term, name, meaning]) =>
    /^[A-Z][A-Z0-9-]{1,10}$/.test(term) && !searchKey(reason || "").includes(searchKey(name)) && meaning.length <= 205) ?? [];
  const motivoElegido = gradable(q) && Number.isInteger(choice) && choice !== q.c && q.w?.[choice]
    ? `<div class="answer-chosen-reason"><p><strong>Por qué se descarta ${letter(choice)}:</strong> ${readingInline(q.w[choice])}</p></div>` : "";
  // El título recibe el foco al responder: lleva el veredicto en su nombre.
  return `<section><h2 id="feedback-title" tabindex="-1"><span class="sr-only">${verdict.text}. </span>Explicación</h2>
    ${avisoVigencia(q)}
    ${reason ? `<div class="answer-reading answer-key-idea">${readingText(reason)}</div>` :
      `<p>${q.collectionAuthor ? (directory.pdfBase ? "Consulta Temario PDF para repasar este concepto." : "Consulta el apartado del tema en Temas para repasar este concepto.") : "Explicación pendiente."}</p>`}
    ${term ? `<p class="answer-term"><strong>${esc(term)}</strong> ${esc(meaning)}</p>` : ""}
    ${motivoElegido}
    <div class="answer-links">
    <details class="answer-detail-group" name="correction-detail"><summary>Detalle de la corrección</summary>
      ${whyNot(q, choice)}
      <h3>Opciones</h3><div class="options">${questionOptions(q, choice, true)}</div>
    ${rest || section?.lesson || section?.contrast || section?.example ? `<h3>Profundizar</h3>
      ${section?.contrast ? `<p>${readingInline(section.contrast)}</p>` : ""}
      ${section?.example ? `<p><strong>Ejemplo.</strong> ${readingInline(section.example)}</p>` : ""}
      ${rest ? `<div class="answer-reading">${readingText(rest)}</div>` : ""}
      ${section?.flow?.length ? `<ol class="learning-flow">${section.flow.map(([label, detail]) =>
        `<li><strong>${esc(label)}</strong><span>${esc(detail)}</span></li>`).join("")}</ol>` : ""}
      ${section?.lesson ? `<div class="answer-reading">${readingText(section.lesson)}</div>` : ""}` : ""}
    ${glossaryDetails(glossary, "answer-more")}
      <h3>Fuentes</h3>
      <p class="muted">${esc(verdict.proof)}</p>
      ${questionSource(q)}
      ${collectionQuestionLinks(q)}
      ${external(section?.reference?.url, section?.reference?.label || "Referencia")}
      ${q.keyUrl !== section?.reference?.url ? external(q.keyUrl, verdict.proof.startsWith("Plantilla") ? "Plantilla" : "Referencia de las respuestas") : ""}
      ${q.reference !== section?.reference?.url ? external(q.reference, "Referencia de la explicación") : ""}
    </details></div></section>
    ${q.theory && !topic && !compact ? '<section id="theory" hidden></section>' : ""}`;
}

async function attachTheory(q) {
  const target = get("theory");
  if (!target || !q.theory) return;
  try {
    const material = (session ?? result)?.material;
    const theoryFile = material?.theoryFile ?? directory.theoryFile;
    const entry = material?.theory?.[q.theory] ?? (theoryFile ? (await json(theoryFile))[q.theory] : undefined);
    if (!target.isConnected) return;
    if (!entry) return target.remove();
    const hints = (Array.isArray(entry.outline) ? entry.outline : []).filter(x => typeof x === "string").slice(0, 3);
    target.innerHTML = `<details><summary>Temario web · ${esc(entry.title)}</summary>
      ${entry.focus || entry.summary ? `<p>${esc(shortContext(entry.focus || entry.summary))}</p>` : ""}
      ${hints.length ? `<ul>${hints.map(item => `<li>${esc(shortContext(item, 135))}</li>`).join("")}</ul>` : ""}
      <div class="actions">${button("Leer por apartados", "read-theory")}</div></details>`;
    target.hidden = false;
    get("read-theory").onclick = () => openReader(entry);
  } catch {
    if (target.isConnected) target.replaceChildren();
  }
}

function questionMeta(q, allowMarks) {
  const card = cards.get(q.id);
  const topic = questionPdfTopic(q);
  const motivo = session?.motivos?.[q.id];
  return `<div class="question-meta"><span>${esc(topic?.label || blockNames[q.b] || "Supuesto práctico")}</span>${motivo ? `<span class="parati-chip">${esc(motivo.etiqueta)}</span><details class="parati-motivo"><summary>¿Por qué sale?</summary><p>${esc(motivo.motivo)}</p></details>` : ""}
    ${allowMarks ? `<details class="mark-menu"><summary>Marcar${card?.doubt || card?.errata ? " · con aviso" : ""}</summary><div class="marking">
      <button type="button" class="quiet ${card?.doubt ? "marked" : ""}" id="doubt" aria-label="Marcar como duda" aria-pressed="${Boolean(card?.doubt)}">Duda</button>
      <button type="button" class="quiet ${card?.errata ? "marked" : ""}" id="report" aria-label="Marcar como errata" aria-pressed="${Boolean(card?.errata)}">Errata</button></div></details>` : ""}</div>`;
}

function questionPosition(title, current, total, trailing = "", wrapTitle = false) {
  return `<div class="session-head${wrapTitle ? " case-session-head" : ""}"><strong title="${esc(title)}">${esc(title)}</strong>
    <span class="session-position">${current} / ${total}${trailing}</span></div>`;
}

function questionSource(q) {
  if (!q.f) return "";
  // U9: si el texto de origen es una URL a pelo, se lee como su dominio
  // legible («BOE ↗») y la dirección completa queda en title.
  const esUrl = /^https?:\/\//i.test(q.f);
  const etiqueta = esUrl ? `${dominioFuente(q.f) || "Fuente"} ↗` : q.f;
  const titulo = esUrl ? ` title="${esc(q.f)}"` : "";
  return q.sourceUrl?.startsWith("https://")
    ? `<a class="source" href="${esc(q.sourceUrl)}"${titulo} target="_blank" rel="noopener" aria-label="Fuente del enunciado · ${esc(q.f)} (abre en otra pestaña)">Fuente del enunciado · ${esc(etiqueta)}</a>`
    : `<small class="source">Fuente · <span${titulo}>${esc(etiqueta)}</span></small>`;
}

function bindMarkers(q) {
  async function toggle(field, btn, label) {
    btn.disabled = true;
    try {
      const card = await progress.flag(q, field);
      cards.set(q.id, card);
      btn.classList.toggle("marked", card[field]);
      btn.setAttribute("aria-pressed", card[field]);
      const markMenu = btn.closest(".mark-menu");
      if (markMenu) markMenu.querySelector("summary").textContent = card.doubt || card.errata ? "Marcar · con aviso" : "Marcar";
      if (field === "doubt") sheetViews.get(session)?.refresh();
      const markLabel = get("mark-label");
      if (markLabel) markLabel.textContent = card.doubt || card.errata ? "Marcar · con aviso" : "Marcar";
      notify(card[field] ? `${label} guardada.` : `${label} retirada.`);
    } catch (error) { notify(error.message); }
    finally { btn.disabled = false; }
  }
  if (get("doubt")) get("doubt").onclick = e => toggle("doubt", e.currentTarget, "Duda");
  if (get("report")) get("report").onclick = e => toggle("errata", e.currentTarget, "Errata");
}

function askConfirm({ title, message, confirmLabel = "Aceptar", cancelLabel = "Cancelar", dismissLabel }) {
  return new Promise(resolve => {
    const dialog = document.createElement("dialog");
    dialog.className = "topic-practice-dialog confirm-dialog";
    dialog.setAttribute("aria-labelledby", "confirm-title");
    dialog.setAttribute("aria-describedby", "confirm-message");
    dialog.innerHTML = `<form method="dialog"><h2 id="confirm-title">${esc(title)}</h2>
      <p id="confirm-message">${esc(message)}</p>
      <div class="actions"><button class="button primary" value="confirm">${esc(confirmLabel)}</button>
      <button class="button quiet" value="cancel" autofocus>${esc(cancelLabel)}</button>${
        dismissLabel ? `<button class="button quiet" value="dismiss">${esc(dismissLabel)}</button>` : ""}</div></form>`;
    document.body.append(dialog);
    let dismissed = false;
    dialog.addEventListener("close", () => {
      // true: confirmar; false: botón de cancelar; null: descartar, Escape o fuera.
      const choice = dialog.returnValue === "confirm" ? true
        : dialog.returnValue === "cancel" && !dismissed ? false : null;
      dialog.remove();
      resolve(choice);
    }, { once: true });
    dialog.addEventListener("click", event => {
      if (event.target !== dialog) return;
      dismissed = true;
      dialog.close("cancel");
    });
    dialog.showModal();
    dialog.querySelector('[value="cancel"]')?.focus();
  });
}

// Si la sesión termina con una confirmación delante, se cierra y resuelve null.
const closeConfirms = () => document.querySelectorAll("dialog.confirm-dialog[open]").forEach(dialog => dialog.close());

function renderSession(focus = true, afterAnswer = false) {
  const s = session;
  setSesion(s.mode === "exam" ? "examen" : "practica");
  const failed = savePractice(s) === "failed";
  if (failed && !s.saveFailed) notify("No se pudo guardar el avance. Comprueba el espacio y los permisos de almacenamiento.");
  s.saveFailed = failed;
  const q = s.questions[s.index];
  const chosen = s.answers[s.index];
  const answered = Number.isInteger(chosen);
  const exam = s.mode === "exam";
  const reveal = !exam && answered;
  const review = s.mode === "review";
  const rated = s.ratings[s.index];
  const last = s.index + 1 === s.questions.length;
  const answeredCount = Object.keys(s.answers).length;
  const hideChoices = s.recall && !s.recallShown && !answered;
  const inlineFigure = !s.context && figureOnly(q.context);
  const abrirContexto = !reveal && !inlineFigure && matchMedia("(min-width: 760px)").matches;
  const caseText = !exam && s.mode === "cases" && [s.context, q.context === s.context ? "" : q.context].filter(Boolean).join("\n\n");
  const aidQuestion = reveal ? q : { ...q, o: undefined, c: undefined };
  const aidTopic = exam ? undefined : questionPdfTopic(q);
  const section = reveal && !s.context && !q.context && !s.compact && sectionForQuestion(q, questionPdfTopic(q));
  const title = section?.label || section?.heading || s.title;
  const timed = exam || Boolean(s.timed);
  const position = s.continuous
    ? `<div class="session-head"><strong>${esc(title)}</strong><span class="session-position">${number.format(s.completed + answeredCount)} respondidas</span></div>`
    : questionPosition(title, s.index + 1, s.questions.length,
        timed ? ' · <span id="clock" class="elapsed" role="timer" aria-label="Tiempo restante"></span>' : "",
        s.mode === "cases");
  const markCard = cards.get(q.id);
  const aidLabel = s.guide ? "Cómo plantear el supuesto" : "Qué repasar antes de responder";
  const hasAid = !exam && !reveal && Boolean(s.guide || aidTopic);
  const questionMore = !exam && !reveal ? `<details class="session-more question-more" id="question-more">
      <summary aria-label="Más acciones de la pregunta"><span aria-hidden="true">⋯</span><span class="sr-only">Más acciones de la pregunta</span></summary>
      <div class="session-more-list">
        <span class="session-more-label" id="mark-label">Marcar${markCard?.doubt || markCard?.errata ? " · con aviso" : ""}</span>
        <div class="marking session-more-marking">
          <button type="button" class="button quiet ${markCard?.doubt ? "marked" : ""}" id="doubt" aria-label="Marcar como duda" aria-pressed="${Boolean(markCard?.doubt)}">Duda</button>
          <button type="button" class="button quiet ${markCard?.errata ? "marked" : ""}" id="report" aria-label="Marcar como errata" aria-pressed="${Boolean(markCard?.errata)}">Errata</button>
        </div>
        ${hasAid ? `<button type="button" class="button" id="repasar-question">${aidLabel}</button>` : ""}
        ${questionPdfAction(aidQuestion, true)}
        ${button("Saltar", "skip-question", "secondary")}
      </div>
    </details>` : "";
  const examMore = exam ? `<details class="session-more exam-more" id="exam-more">
      <summary>Más acciones</summary>
      <div class="session-more-list">
        ${answered ? button("Dejar en blanco", "clear") : ""}
        ${!last ? button("Entregar", "submit-exam") : ""}
        ${button("Salir sin entregar", "exit-exam", "quiet")}
      </div>
    </details>` : "";
  const examPrimary = exam ? (last ? button("Entregar", "submit-exam", "primary") :
    `<button type="button" class="button primary" id="next">Siguiente</button>`) : "";
  const salirEstudio = s.mode === "cases" ? button("Salir del supuesto", "exit-case", "quiet")
    : `<button type="button" class="session-exit" id="exit-session">Salir</button>`;
  const correctionMore = !exam && reveal ? `<details class="session-more correction-more" id="correction-more">
      <summary aria-label="Más acciones de la corrección"><span aria-hidden="true">⋯</span><span class="sr-only">Más acciones de la corrección</span></summary>
      <div class="session-more-list">
        ${s.index ? salirEstudio : ""}
        ${s.continuous ? button("Cerrar práctica", "end-practice", "quiet") : ""}
        ${s.mode === "study" && !s.newOnly && !s.correctionReplay && q.t && q.x ? button("Pregunta similar", "variant-next", "quiet") : ""}
        ${button("Copiar incidencia", "copy-incident", "quiet")}
        ${caseContextAction(s, q)}
      </div>
    </details>` : "";
  setQuestionMain("session", `
    ${position}
    ${s.questions.length > 1 ? `<progress class="session-track" aria-label="Preguntas respondidas"
      max="${s.questions.length}" value="${answeredCount}"></progress>` : ""}
    ${!exam && s.questions.length > 1 ? studyNavigation(s, answeredCount) : ""}
    ${caseText ? `<details class="context study-aid" id="case-inline" ${s.caseExpanded ? "open" : ""}><summary>Enunciado del supuesto</summary>
      <div class="reading">${readingText(caseText)}</div></details>` : ""}
    ${!caseText && !s.context && q.context && !(inlineFigure && reveal) ? `<details class="panel context question-context${inlineFigure ? " question-figure" : ""}" ${abrirContexto ? "open" : ""}>
      <summary>${inlineFigure ? "Figura del enunciado" : "Contexto"}</summary><div class="reading">${readingText(q.context)}</div></details>` : ""}
    <div class="session-grid ${s.compact ? "compact-session" : ""} ${!exam ? "pr-session" : ""}">
      <article class="question-panel">
        ${exam ? `<div class="exam-flag">${questionMeta(q, false)}<button type="button" class="button quiet${
          s.flags?.[s.index] ? " marked" : ""}" id="flag-question" aria-pressed="${Boolean(s.flags?.[s.index])}" aria-keyshortcuts="M"><span
          aria-hidden="true">${s.flags?.[s.index] ? "⚑" : "⚐"} </span>Revisar luego</button></div>` : questionMeta(q, !exam && reveal)}
        ${reveal ? correctedQuestion(q, chosen) + questionCode(q) : `<h1 class="question-title">${questionPrompt(q.e)}</h1>
          ${questionCode(q, true)}
          ${hideChoices ? `<div class="recall-prompt"><p>Intenta decir la respuesta y su motivo.</p>
            ${button("Mostrar opciones", "show-choices", "primary")} <small><kbd>Espacio</kbd></small></div>`
            : `<div class="options">${questionOptions(q, chosen, false)}</div>`}`}
      </article>
      ${!exam && !reveal && (s.guide || aidTopic) ? `<details class="study-aid" id="study-aid" hidden><summary>${s.guide ? "Cómo plantear el supuesto" : "Qué repasar antes de responder"}</summary>
        ${s.guide ? caseGuide(s.guide) : `<p>${esc(aidTopic.scope || aidTopic.title)}</p>`}
        ${glossaryDetails(definitions(q.e, aidTopic?.id || q.t), "study-terms", "Términos de la pregunta")}</details>` : ""}
      <aside class="insight" aria-label="${exam ? "Navegación del simulacro" : "Explicación"}" ${!exam && !reveal ? "hidden" : ""}>
        ${exam ? examNavigation(s, answeredCount) : reveal ? answerBody(q, chosen, s.compact, s.context) : ""}
        ${review && reveal && gradable(q) ? `<section><h3>¿Cuánto te costó?</h3><div class="actions" id="ratings">
          ${[["Repetir", progress.Rating.Again], ["Difícil", progress.Rating.Hard], ["Bien", progress.Rating.Good], ["Fácil", progress.Rating.Easy]]
            .filter(([, grade]) => chosen === q.c || grade === progress.Rating.Again)
            .map(([label, grade]) => `<button type="button" class="button ${rated === grade ? "primary" : ""}" data-rating="${grade}" ${rated ? "disabled" : ""}>${label}</button>`).join("")}</div></section>` : ""}
      </aside>
    </div>
    <div class="session-actions${!exam && reveal ? " session-actions-compact" : ""}">
      ${exam ? "" : '<button type="button" id="session-back" data-atras hidden></button>'}
      <span class="muted session-hints">${hideChoices ? "<kbd>Espacio</kbd> opciones" : !exam && reveal ? "<kbd>Intro</kbd> avanzar · <kbd>←</kbd> <kbd>→</kbd> preguntas · <kbd>H</kbd> hoja" :
        `<kbd>1</kbd>-<kbd>${q.o.length}</kbd> opciones · <kbd>M</kbd> ${exam ? "revisar luego" : "duda"}`}</span>
      ${exam ? `${examMore}${s.index ? button("Anterior", "previous") : ""}${examPrimary}` : reveal ? `
        ${s.index ? button("‹ Anterior", "previous") : salirEstudio}
        ${correctionMore}
        ${questionPdfAction(aidQuestion, false)}
        <button type="button" class="button primary" id="next">${last && !s.continuous ? "Terminar" : "Siguiente"}</button>` : `
        ${s.mode !== "cases" && !s.continuous ? `<button type="button" class="session-exit" id="exit-session">Salir</button>` : ""}
        ${s.mode === "cases" ? button("Salir del supuesto", "exit-case", "quiet") : ""}
        ${s.continuous ? button("Cerrar práctica", "end-practice") : ""}
        ${s.index ? button("‹ Anterior", "previous") : ""}
        ${caseContextAction(s, q)}
        ${questionMore}`}
    </div>`, focus);
  bindCaseContext(s, q);
  if (timed) startClock();
  if (exam) {
    const seconds = Math.max(0, Math.ceil((s.deadline - Date.now()) / 1000));
    const clock = get("clock");
    if (clock) clock.textContent = `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
    const submitExam = async () => {
      const blank = s.questions.length - Object.keys(s.answers).length;
      const flagged = Object.keys(s.flags ?? {}).length;
      if (!(blank || flagged) || await askConfirm({ title: "Entregar simulacro",
        message: [blank ? `Quedan ${blank} preguntas en blanco.` : "",
          flagged ? `${flagged} ${flagged === 1 ? "marcada" : "marcadas"} para revisar.` : "",
          "¿Entregar el simulacro?"].filter(Boolean).join(" "),
        confirmLabel: "Entregar", cancelLabel: "Cancelar" })) {
        if (session === s) finishSession();
      }
    };
    if (get("submit-exam")) get("submit-exam").onclick = submitExam;
    if (get("submit-exam-sheet")) get("submit-exam-sheet").onclick = submitExam;
    get("exit-exam").onclick = () => leaveExam("home");
    if (get("flag-question")) get("flag-question").onclick = toggleFlag;
  } else {
    if (get("exit-session")) get("exit-session").onclick = exitSession;
    // Atrás sale y guarda, como «Salir»; no recorre las preguntas.
    if (get("session-back")) get("session-back").onclick = exitSession;
    if (get("repasar-question")) get("repasar-question").onclick = () => {
      const aid = get("study-aid");
      const menu = get("question-more");
      if (menu) menu.open = false;
      if (!aid) return;
      aid.hidden = false;
      aid.open = true;
      aid.scrollIntoView({ block: "nearest" });
      aid.querySelector("summary")?.focus({ preventScroll: true });
    };
    bindMarkers(q);
    if (reveal) {
      attachTheory(q);
      revealCorrectionDetails();
    }
    if (get("exit-case")) get("exit-case").onclick = exitSession;
    bindQuestionPdf(aidQuestion, (s.pdfPinned && (reveal || s.consulted?.[s.index])) ||
      afterAnswer && !s.newOnly && !s.compact && !s.pdfClosed && (!s.packId || chosen !== q.c));
  }
  bindSheet(s, get(exam ? "exam-sheet" : "study-sheet"));
  // Intro o Espacio sobre el propio control; no el ratón ni los atajos 1-4 (click()).
  const keyed = event => event?.isTrusted && !event.detail && document.activeElement === event.currentTarget
    ? event.currentTarget : null;
  main.querySelectorAll("[data-choice]").forEach(btn => {
    btn.onclick = event => choose(Number(btn.dataset.choice), keyed(event));
  });
  main.querySelectorAll("[data-rating]").forEach(btn => { btn.onclick = () => rate(Number(btn.dataset.rating)); });
  if (get("clear")) get("clear").onclick = event => choose(null, keyed(event));
  if (get("previous")) get("previous").onclick = () => move(s.index - 1);
  if (get("next")) get("next").onclick = () => move(s.index + 1, { skipAnswered: true });
  if (get("show-choices")) get("show-choices").onclick = () => {
    s.recallShown = true;
    renderSession(false);
    main.querySelector("[data-choice]")?.focus();
  };
  if (get("copy-incident")) get("copy-incident").onclick = () => incidentDialog(q);
  if (get("skip-question")) get("skip-question").onclick = () => move(s.index + 1, { skipAnswered: true, skipping: true });
  if (get("variant-next")) get("variant-next").onclick = async () => {
    const index = s.index;
    const trigger = get("variant-next");
    trigger.disabled = true;
    try {
      const pool = s.packId ? s.questions : await questions(undefined, q.t ? [q.t] : undefined);
      if (session !== s || s.index !== index || busy) return;
      // Tampoco las respondidas más adelante saltando con la hoja.
      const used = s.questions.filter((_, i) => i <= index || Number.isInteger(s.answers[i]));
      const [next] = variants(pool, [q], used, 1);
      if (!next) {
        notify("No queda otra pregunta explicada de este tema.");
        return;
      }
      const key = questionKey(next);
      const rows = [...s.questions];
      const position = rows.findIndex((item, i) => i > index && questionKey(item) === key);
      if (position >= 0) rows.splice(position, 1);
      rows.splice(index + 1, 0, next);
      Object.assign(s, realign({ ...s, ids: s.questions.map(item => item.id) }, rows));
      await move(index + 1);
    } catch (error) { notify(error.message); }
    finally { trigger.disabled = false; }
  };
  if (get("end-practice")) get("end-practice").onclick = () => {
    if (busy) return;
    const visited = s.index + Number(answered);
    if (!visited) {
      clearSavedPractice(s, true);
      session = null;
      go("study");
      return;
    }
    s.questions = s.questions.slice(0, visited);
    finishSession();
  };
}

/* U7-I2 (consenso astra 3): altura de la rejilla a filas completas y
   desplazamiento mínimo solo de la rejilla hasta la casilla activa.
   Se llama al abrir la hoja y tras cada render de sesión (saltos de
   pregunta incluidos); no desplaza la página ni el enunciado. Las
   acciones quedan fuera de la rejilla (hermano posterior en el marcado). */
function fitExamSheet() {
  const sheet = get("exam-sheet") ?? get("study-sheet") ?? get("result-sheet");
  const grid = sheet?.querySelector(".number-grid");
  if (!sheet?.open || !grid) return;
  const cells = [...grid.querySelectorAll("button")].filter(cell => !cell.hidden);
  const active = cells.find(cell => cell.getAttribute("aria-current") === "true") ?? cells[0];
  if (!cells.length || !active) return;
  const styles = getComputedStyle(grid);
  const gap = parseFloat(styles.rowGap) || 8;
  const padTop = parseFloat(styles.paddingTop) || 0;
  const padBottom = parseFloat(styles.paddingBottom) || 0;
  const cellHeight = cells[0].offsetHeight;
  if (!cellHeight) return;
  const rows = new Set(cells.map(cell => cell.offsetTop)).size;
  // U9 (verificación en tablet): con 80 preguntas solo cabían 66 casillas.
  // El tope sube de 0,36 a 0,48 del alto de ventana para que quepan todas;
  // si aun así sobran filas, el envoltorio muestra un degradado discreto de
  // «hay más» arriba/abajo (clases has-more-*, en estudio-extras.css).
  const cap = Math.floor(innerHeight * 0.48);
  const fitting = Math.max(1, Math.floor((cap - padTop - padBottom + gap) / (cellHeight + gap)));
  const shown = Math.min(rows, fitting);
  grid.style.height = `${padTop + padBottom + shown * cellHeight + (shown - 1) * gap}px`;
  const gridRect = grid.getBoundingClientRect();
  const activeRect = active.getBoundingClientRect();
  const outline = 5;
  if (activeRect.top < gridRect.top + padTop + outline) {
    grid.scrollTop += activeRect.top - (gridRect.top + padTop + outline);
  } else if (activeRect.bottom > gridRect.bottom - padBottom - outline) {
    grid.scrollTop += activeRect.bottom - (gridRect.bottom - padBottom - outline);
  }
  const wrap = grid.parentElement;
  const pistasMas = () => {
    if (!wrap?.classList?.contains("number-grid-wrap")) return;
    wrap.classList.toggle("has-more-below", grid.scrollTop + grid.clientHeight < grid.scrollHeight - 4);
    wrap.classList.toggle("has-more-above", grid.scrollTop > 4);
  };
  grid.onscroll = pistasMas;
  pistasMas();
}

function examNavigation(s, answeredCount) {
  const flagged = Object.keys(s.flags ?? {}).length;
  return `<details class="exam-sheet" id="exam-sheet">
    <summary>Hoja de respuestas · ${answeredCount} respondidas · ${s.questions.length - answeredCount} en blanco${
      flagged ? ` · ${flagged} para revisar` : ""}</summary>
    <div class="sheet-filters" role="group" aria-label="Filtrar preguntas de la hoja">
      ${[["all", "Todas"], ["flag", "Para revisar"]].map(([id, label]) =>
        `<button type="button" data-sheet-filter="${id}">${label}</button>`).join("")}
    </div>
    <div class="number-grid-wrap"><div class="number-grid" aria-label="Ir a la pregunta"></div></div>
    <div class="exam-sheet-actions">${button("Entregar simulacro", "submit-exam-sheet", "primary")}</div>
  </details>`;
}

const sheetSize = 100;
function sheetState(s, i) {
  const choice = s.answers[i], q = s.questions[i];
  if (!q || !Number.isInteger(choice)) return "blank";
  return gradable(q) ? (choice === q.c ? "ok" : "bad") : "done";
}

function studyNavigation(s, answeredCount, results = false) {
  let ok = 0, bad = 0;
  for (const i in s.answers) {
    const state = sheetState(s, i);
    if (state === "ok") ok++;
    if (state === "bad") bad++;
  }
  const blank = s.questions.length - answeredCount;
  const id = results ? "result-sheet" : "study-sheet";
  return `<details class="exam-sheet ${id}" id="${id}">
    <summary>Hoja de ${results ? "resultados" : "respuestas"} · ✓ ${ok} aciertos · ✗ ${bad} fallos · ${blank} en blanco</summary>
    <div class="sheet-filters" role="group" aria-label="Filtrar preguntas de la hoja">
      ${[["all", "Todas"], ["bad", "Falladas"], ["blank", "En blanco"]].map(([id, label]) =>
        `<button type="button" data-sheet-filter="${id}">${label}</button>`).join("")}
    </div>
    <div class="number-grid-wrap"><div class="number-grid" aria-label="Ir a la pregunta"></div></div>
  </details>`;
}

// Las posiciones siempre son las de la tanda, incluso al paginar un filtro.
function sheetPage(s, filter, requested, current) {
  const matches = [];
  if (filter !== "all") {
    for (let i = 0; i < s.questions.length; i++)
      if (filter === "flag" ? s.flags?.[i] : sheetState(s, i) === filter) matches.push(i);
  }
  const total = filter === "all" ? s.questions.length : matches.length;
  const pages = Math.ceil(total / sheetSize);
  const position = filter === "all" ? current : matches.indexOf(current);
  const page = Math.max(0, Math.min(requested ?? Math.floor(position / sheetSize), pages - 1));
  const start = page * sheetSize;
  const indices = filter === "all" ? Array.from({ length: Math.min(sheetSize, total - start) }, (_, i) => start + i)
    : matches.slice(start, start + sheetSize);
  return { indices, page, pages };
}

// Se reutiliza la rejilla al repintar la pregunta. El DOM queda fuera del
// estado que se guarda en IndexedDB al pausar un simulacro.
const sheetViews = new WeakMap();
function bindSheet(s, placeholder) {
  if (!placeholder) return;
  const results = placeholder.id === "result-sheet";
  const exam = placeholder.id === "exam-sheet";
  const previous = sheetViews.get(s);
  if (previous) {
    const summary = previous.sheet.querySelector("summary");
    summary.textContent = placeholder.querySelector("summary").textContent;
    placeholder.replaceWith(previous.sheet);
    previous.refresh();
    return;
  }
  const sheet = placeholder;
  sheetViews.set(s, { sheet, refresh });
  const grid = sheet.querySelector(".number-grid");
  const pager = document.createElement("div");
  pager.className = "sheet-filters";
  grid.parentElement.before(pager);
  let filter = results ? "all" : s.sheetFilter || "all";
  let current = results ? 0 : s.index, page, pages;

  function refresh() {
    if (!sheet.open) {
      grid.replaceChildren();
      pager.replaceChildren();
      pages = undefined;
      page = undefined;
      return;
    }
    if (!results && current !== s.index) {
      current = s.index;
      page = undefined;
    }
    const view = sheetPage(s, filter, page, current);
    page = view.page;
    sheet.querySelectorAll("[data-sheet-filter]").forEach(btn =>
      btn.setAttribute("aria-pressed", String(btn.dataset.sheetFilter === filter)));
    if (pages !== view.pages) {
      pages = view.pages;
      pager.hidden = pages <= 1;
      pager.innerHTML = pages > 1 ? `<label>Página <select aria-label="Página de la hoja">${Array.from({ length: pages },
        (_, i) => `<option value="${i}">${i + 1} de ${pages}</option>`).join("")}</select></label>` : "";
    }
    if (pages > 1) pager.querySelector("select").value = String(page);
    if (!pages) {
      grid.textContent = "No hay preguntas con este filtro.";
      grid.style.height = "";
      grid.parentElement.classList.remove("has-more-above", "has-more-below");
      return;
    }
    if (!grid.children.length) grid.textContent = "";
    while (grid.children.length > view.indices.length) grid.lastElementChild.remove();
    view.indices.forEach((i, slot) => {
      const q = s.questions[i];
      const state = exam ? (Number.isInteger(s.answers[i]) ? "done" : "blank") : sheetState(s, i);
      const doubt = !results && !exam && Boolean(cards.get(q.id)?.doubt);
      const flag = exam && Boolean(s.flags?.[i]);
      const active = !results && i === current;
      const cell = grid.children[slot];
      const key = `${q.id}-${i}-${state}-${doubt}-${flag}`;
      if (cell?.dataset.cell !== key) {
        const verdict = !exam && state !== "blank" && answerVerdict(q, s.answers[i]);
        const label = verdict ? verdict.text : state === "blank" ? "En blanco" : "Respondida";
        const icon = verdict ? `<span aria-hidden="true"> ${verdict.mark}</span>` : "";
        const html = `<button type="button" data-cell="${esc(key)}" ${results ? "data-result-index" : "data-index"}="${i}"
          data-state="${state}" data-doubt="${doubt}" data-flag="${flag}" data-answered="${state !== "blank"}"
          aria-label="Pregunta ${i + 1}, ${label}${doubt ? ", marcada como duda" : ""}${flag ? ", para revisar" : ""}">${i + 1}${icon}</button>`;
        if (cell) cell.outerHTML = html;
        else grid.insertAdjacentHTML("beforeend", html);
      }
      const button = grid.children[slot];
      if (active && !button.hasAttribute("aria-current")) button.setAttribute("aria-current", "true");
      if (!active && button.hasAttribute("aria-current")) button.removeAttribute("aria-current");
    });
    requestAnimationFrame(fitExamSheet);
  }

  sheet.ontoggle = refresh;
  pager.onchange = event => { page = Number(event.target.value); refresh(); };
  sheet.onclick = event => {
    const btn = event.target.closest("button");
    if (!btn) return;
    if (btn.dataset.sheetFilter) {
      filter = btn.dataset.sheetFilter;
      if (!results) s.sheetFilter = filter;
      page = undefined;
      refresh();
    } else if (btn.dataset.resultIndex != null) resultQuestion(Number(btn.dataset.resultIndex));
    else if (btn.dataset.index != null) move(Number(btn.dataset.index));
  };
  if (sheet.open) refresh();
}

async function choose(choice, keyboardControl) {
  if (!session || busy) return;
  const s = session;
  const exam = s.mode === "exam";
  if (exam && Date.now() >= s.deadline) return finishSession();
  if (!exam && Number.isInteger(s.answers[s.index])) return;
  // Antes de contar el intento: esta pestaña puede ir por detrás de otra.
  if (!exam && practiceReplaced(s)) return offerReplacedPractice(s);
  if (!exam && newerPractice(s)) return offerNewerPractice(s);
  busy = true;
  try {
    const answers = { ...s.answers };
    if (choice === null) delete answers[s.index];
    else answers[s.index] = choice;
    if (exam) s.revision = (await progress.storeExam({ ...s, answers })).revision;
    else {
      const q = s.questions[s.index];
      // Se mira antes de corregir: después el PDF puede abrirse solo.
      const assisted = Boolean(s.consulted?.[s.index]) || get("question-pdf")?.hidden === false;
      if (assisted && gradable(q) && !s.correctionReplay) (s.consulted ??= {})[s.index] = true;
      if (gradable(q) && s.mode !== "review" && !s.correctionReplay) {
        const correct = choice === q.c;
        cards.set(q.id, await progress.answer(q, correct, correct ? progress.Rating.Good : progress.Rating.Again, false, assisted));
      } else if (gradable(q) && s.mode === "review") {
        // Aún sin valorar: se anota ya, antes de que la app pueda cerrarse.
        progress.holdReviewAnswer(q, choice === q.c, assisted);
      }
    }
    const marked = choice ?? s.answers[s.index];
    s.answers = answers;
    if (session === s) {
      // Repintar quita el control enfocado: con teclado, se vuelve a la opción.
      const refocus = exam && keyboardControl && document.activeElement === keyboardControl;
      renderSession(false, !exam);
      if (refocus) main.querySelector(`[data-choice="${marked}"]`)?.focus({ preventScroll: true });
      const feedback = get("feedback-title");
      if (!exam && feedback) {
        feedback.focus({ preventScroll: true });
        if (feedback.getBoundingClientRect().bottom > innerHeight * .75) feedback.scrollIntoView({ block: "center" });
      }
    }
  } catch (error) { notify(error.message); }
  finally { busy = false; }
}

async function offerNewerPractice(s) {
  busy = true;
  let load;
  try {
    load = await askConfirm({ title: "Hay un avance más reciente",
      message: "Esta tanda siguió en otra pestaña. La respuesta que acabas de marcar no se ha contado.",
      confirmLabel: "Cargar el avance más reciente", cancelLabel: "Ahora no" });
  } finally { busy = false; }
  const latest = newerPractice(s);
  if (!load || session !== s || !latest) return;
  clearQuestionPdf(s);
  await continuePractice(latest);
}

async function offerReplacedPractice(s) {
  busy = true;
  let leave;
  try {
    leave = await askConfirm({ title: "Tanda terminada o sustituida",
      message: "Esta tanda se terminó o se sustituyó en otra pestaña. La respuesta que acabas de marcar no se ha contado.",
      confirmLabel: "Ir a Inicio", cancelLabel: "Ahora no" });
  } finally { busy = false; }
  if (leave && session === s) await go("home");
}

// «Revisar luego» solo vive en el simulacro en curso: no cambia respuestas,
// nota ni Repaso.
async function toggleFlag() {
  if (session?.mode !== "exam" || busy) return;
  const s = session;
  if (Date.now() >= s.deadline) return finishSession();
  busy = true;
  try {
    const flags = { ...s.flags };
    if (flags[s.index]) delete flags[s.index];
    else flags[s.index] = true;
    s.revision = (await progress.storeExam({ ...s, flags })).revision;
    s.flags = flags;
    if (session !== s) return;
    // Repintar quita el control enfocado: se vuelve al botón o a la opción.
    const { id, dataset } = document.activeElement ?? {};
    const back = id === "flag-question" ? "#flag-question" : dataset?.choice ? `[data-choice="${dataset.choice}"]` : "";
    renderSession(false);
    if (back) main.querySelector(back)?.focus({ preventScroll: true });
  } catch (error) { notify(error.message); }
  finally { busy = false; }
}

async function rate(grade, repaint = true) {
  const s = session;
  const q = s.questions[s.index];
  const i = s.index;
  if (busy || s.ratings[i] || !gradable(q)) return false;
  busy = true;
  try {
    cards.set(q.id, await progress.answer(q, s.answers[i] === q.c, grade, true, Boolean(s.consulted?.[i])));
    progress.dropReviewAnswer(q.id);
    s.ratings[i] = grade;
    if (repaint && session === s) {
      renderSession(false);
      get("next")?.focus({ preventScroll: true });
    }
    return true;
  } catch (error) {
    notify(error.message);
    return false;
  } finally { busy = false; }
}

// Fin de una tanda con preguntas en blanco: devuelve a qué posición ir (el total
// para terminar) o null para quedarse. «Saltar» vuelve a la primera en blanco.
async function beforeEnd(s, skipping) {
  const blanks = s.questions.flatMap((q, i) => Number.isInteger(s.answers[i]) ? [] : [i]);
  if (!blanks.length) return s.questions.length;
  const other = blanks.find(i => i !== s.index);
  if (skipping && other !== undefined) return other;
  const one = blanks.length === 1;
  const finish = await askConfirm({ title: one ? "Queda 1 sin responder" : `Quedan ${blanks.length} sin responder`,
    message: `Si terminas ahora, ${one ? "quedará" : "quedarán"} en blanco.`,
    confirmLabel: "Terminar", cancelLabel: blanks[0] === s.index ? "Volver a la pregunta" : "Volver a la primera" });
  if (finish === null) return null;
  return finish ? s.questions.length : blanks[0];
}

async function move(index, { skipAnswered = false, skipping = false } = {}) {
  if (!session || busy) return;
  const s = session;
  if (s.mode === "exam" && Date.now() >= s.deadline) return finishSession();
  if (skipAnswered && s.caseId && index > s.index) {
    while (index < s.questions.length && Number.isInteger(s.answers[index])) index++;
  }
  if (index >= s.questions.length && !s.continuous && s.mode !== "exam") {
    const from = s.index;
    index = await beforeEnd(s, skipping);
    // Mientras se decidía pudo agotarse el tiempo o cambiar la vista.
    if (index === null || index === from || session !== s || s.index !== from || busy) return;
  }
  if (s.mode === "review" && Number.isInteger(s.answers[s.index]) && !s.ratings[s.index]) {
    const ok = s.answers[s.index] === s.questions[s.index].c;
    if (!await rate(ok ? progress.Rating.Good : progress.Rating.Again, false)) return;
  }
  if (session !== s) return;
  if (index >= s.questions.length) {
    if (!s.continuous) return finishSession();
    s.completed += Object.keys(s.answers).length;
    const previous = s.questions.at(-1);
    s.questions = s.mix ? mixTopics(shuffle(s.questions), s.questions.length) : shuffle(s.questions);
    if (s.questions.length > 1 && s.questions[0].id === previous.id) s.questions.push(s.questions.shift());
    s.answers = {};
    s.consulted = {};
    index = 0;
  }
  busy = true;
  try {
    if (s.mode === "exam") s.revision = (await progress.storeExam({ ...s, index })).revision;
    s.index = index;
    s.recallShown = false;
    clearQuestionPdf(s);
    renderSession();
    window.scrollTo(0, 0);
  } catch (error) { notify(error.message); }
  finally { busy = false; }
}

async function finishSession() {
  if (!session || busy) return;
  const s = session;
  busy = true;
  const expired = (s.mode === "exam" || s.timed) && Date.now() >= s.deadline;
  closeConfirms();
  let correct = 0, wrong = 0, blank = 0;
  s.questions.forEach((q, i) => {
    if (!gradable(q)) return;
    const response = s.answers[i];
    if (!Number.isInteger(response)) blank++;
    else if (response === q.c) correct++;
    else wrong++;
  });
  // Un simulacro abandonado se fecha cuando venció, no cuando se vuelve a él.
  const date = s.mode === "exam" ? Math.min(Date.now(), s.deadline) : Date.now();
  const summary = { id: s.id, title: s.title, date, correct, wrong, blank,
    denom: s.denom, score: correct - (s.denom ? wrong / s.denom : 0) };
  try {
    if (s.mode === "exam") {
      await waitCatalogs();
      await progress.finishExam(s, { ...summary, ...examSheet(s) });
      clearInterval(countdown);
      await refreshCards();
    }
    if (s.timed) clearInterval(countdown);
    if (s.caseId && !s.packRetry && correct + wrong > 0 && !blank) await progress.completeCase(s.caseId);
    result = { ...s, summary };
    if (s.caseId && !s.packRetry && blank) {
      savePractice({ ...s, index: s.questions.findIndex((q, i) => gradable(q) && !Number.isInteger(s.answers[i])) });
    } else clearSavedPractice(s, true);
    session = null;
    showResult();
    window.scrollTo(0, 0);
    if (expired) notify(`Tiempo agotado: ${s.mode === "exam" ? "simulacro entregado" : "tanda terminada"}.`);
  } catch (error) {
    if (s.mode === "exam" && Date.now() >= s.deadline) clearInterval(countdown);
    notify(error.message);
  }
  finally { busy = false; }
}

function resultGroups(result) {
  const groups = new Map();
  if (!result?.questions) return [];
  result.questions.forEach((q, i) => {
    if (!gradable(q)) return;
    const topic = (q.pdfTopic && pdfTopicFor(q.pdfTopic)) || pdfTopicFor(q.t) || pdfTopicFor(q.theory);
    const key = topic?.id || q.t || q.b || "otros";
    const label = topic ? `${topic.label} · ${topic.title}` : (blockNames?.[q.b] || q.t || "Otros");
    if (!groups.has(key)) groups.set(key, { key, label, total: 0, ok: 0, topic });
    const group = groups.get(key);
    group.total++;
    if (result.answers[i] === q.c) group.ok++;
  });
  return [...groups.values()].filter(group => group.total)
    .sort((a, b) => (a.ok / a.total) - (b.ok / b.total) || b.total - a.total);
}

function resultSheet(result) {
  return result.questions.length < 2 ? "" : studyNavigation(result, Object.keys(result.answers).length, true);
}

function showResult() {
  setSesion(null);
  const { title, summary: r, mode } = result;
  const exam = mode === "exam";
  const answered = r.correct + r.wrong;
  const missed = result.questions.filter((q, i) => gradable(q) && Number.isInteger(result.answers[i]) && result.answers[i] !== q.c);
  const blanks = result.questions.map((q, i) => gradable(q) && !Number.isInteger(result.answers[i]) ? i : -1).filter(i => i >= 0);
  const assisted = Object.keys(result.consulted ?? {}).filter(i => Number.isInteger(result.answers[i])).length;
  const more = result.topicPractice;
  const groups = resultGroups(result);
  const weak = groups.length > 1 ? groups[0] : null;
  const rest = (result.pending ?? []).map(id => cards.get(id)).filter(Boolean);
  // Lo dejado en blanco solo llega a Repaso si se pide.
  const unmarked = exam ? blanks.map(i => result.questions[i]).filter(q => !cards.get(q.id)?.doubt) : [];
  const doubtLabel = !exam || !blanks.length ? "" : !unmarked.length ? "En blanco ya en Repaso" :
    blanks.length === 1 ? "Añadir la pregunta en blanco a Repaso" : `Añadir las ${blanks.length} en blanco a Repaso`;
  const restLabel = `Seguir con las pendientes (${number.format(rest.length)})`;
  const primary = missed.length ? button(`Repasar fallos (${missed.length})`, "first-miss", "primary")
    : blanks.length ? button(`Revisar omitidas (${blanks.length})`, "first-blank", "primary")
    : rest.length ? button(restLabel, "more-review", "primary")
    : more ? button("Siguiente tanda nueva", "more-topic", "primary")
    : mode === "cases" ? button("Volver a supuestos", "more-cases", "primary")
    : button("Volver al inicio", "home-result", "primary");
  const secondary = [
    rest.length && (missed.length || blanks.length) ? button(restLabel, "more-review") : "",
    missed.length ? button(`Rehacer falladas (${missed.length})`, "retry-result") : "",
    mode === "cases" && missed.length ? button("Volver a supuestos", "more-cases") : "",
    more && missed.length ? button("Siguiente tanda nueva", "more-topic") : "",
    button("Revisar preguntas", "review-result"),
    missed.length || blanks.length || more || mode === "cases" ? button("Volver al inicio", "home-result") : "",
  ].filter(Boolean).slice(0, 2);
  setMain("results", heading(exam ? "Resultado del simulacro" : "Sesión terminada", esc(title)) + `
    ${result.archived ? '<button type="button" id="archived-back" data-atras hidden></button>' : ""}
    <section class="panel result-panel ${mode === "study" || mode === "review" ? "pr-result" : ""}">
      ${archivedNotes(result)}
      ${proposalNote(result.questions)}
      ${metrics([["Aciertos", r.correct], ["Fallos", r.wrong], ["En blanco", r.blank]])}
      ${answered ? `<p class="result-rate"><strong>${score.format(100 * r.correct / answered)} %</strong> de aciertos entre las respondidas</p>` : ""}
      ${!missed.length && blanks.length ? `<p>Sin fallos. Dejaste ${blanks.length} ${blanks.length === 1 ? "pregunta" : "preguntas"} en blanco.</p>` : ""}
      ${!missed.length && !blanks.length && answered ? `<p>Sin fallos: tanda completa.</p>` : ""}
      ${assisted ? `<p>${assisted} con consulta de apuntes. Volverán en Repaso.</p>` : ""}
      ${result.completed ? `<p>Resumen de esta vuelta. En las vueltas anteriores respondiste ${number.format(result.completed)} preguntas.</p>` : ""}
      ${exam ? `<p><strong>${score.format(r.score)} puntos netos</strong> de ${r.correct + r.wrong + r.blank} · ${r.denom ? `-1/${r.denom} por fallo` : "sin penalización por fallo"}.</p>` : ""}
      ${groups.length > 1 ? `<section class="result-breakdown" aria-label="Desglose por tema">
        <h2>Desglose por tema</h2>
        ${groups.map(group => {
          const pct = Math.round(100 * group.ok / group.total);
          return `<div class="result-breakdown-row"><span class="result-breakdown-label">${esc(group.label)}</span>
            <progress max="${group.total}" value="${group.ok}" aria-label="${esc(group.label)}: ${group.ok} de ${group.total}"></progress>
            <small>${group.ok} / ${group.total} · ${pct} %</small></div>`;
        }).join("")}
        ${weak?.topic ? `<div class="actions">${button(`Practicar ${esc(weak.label)}`, "weak-topic", "quiet")}</div>` : ""}
      </section>` : ""}
      ${resultSheet(result)}
      <div class="actions">${primary}${secondary.join("")}</div>
      ${doubtLabel ? `<div class="actions"><button type="button" class="button quiet" id="doubt-blanks"${
        unmarked.length ? "" : " disabled"}>${doubtLabel}</button></div>` : ""}
    </section>`);
  if (get("review-result")) get("review-result").onclick = () => resultQuestion(0);
  if (get("home-result")) get("home-result").onclick = () => go("home");
  if (get("archived-back")) get("archived-back").onclick = () => go("progress");
  if (rest.length && get("more-review")) {
    const { title: reviewTitle } = result;
    get("more-review").onclick = () => startReview(rest, reviewTitle);
  }
  if (more && get("more-topic")) get("more-topic").onclick = () => startTopicPractice(pdfTopicFor(more.id), false, more.size || 15);
  if (weak?.topic && get("weak-topic")) get("weak-topic").onclick = () => startTopicPractice(pdfTopicFor(weak.topic.id), false, 15);
  if (result.questions.length > 1) bindSheet(result, get("result-sheet"));
  if (mode === "cases" && get("more-cases")) get("more-cases").onclick = () => go(result.caseReturn || "cases");
  if (get("first-miss")) get("first-miss").onclick = () => resultQuestion(result.questions.indexOf(missed[0]));
  if (get("first-blank")) get("first-blank").onclick = () => resultQuestion(blanks[0]);
  if (unmarked.length && get("doubt-blanks")) get("doubt-blanks").onclick = async event => {
    const control = event.currentTarget;
    control.disabled = true;
    try {
      await progress.markDoubts(unmarked);
      await refreshCards();
      control.textContent = "En blanco ya en Repaso";
      notify(unmarked.length === 1 ? "1 pregunta añadida a Repaso." : `${number.format(unmarked.length)} preguntas añadidas a Repaso.`);
    } catch (error) {
      control.disabled = false;
      notify(error.message);
    }
  };
  if (get("retry-result")) get("retry-result").onclick = () => {
    const { context, guide, compact } = result;
    loadSession("study", async () => ({ title: "Volver a intentar las falladas", rows: missed, context, guide, compact, correctionReplay: true }), { ownStore: true });
  };
}

function resultQuestion(index) {
  if (index < 0 || index >= result.questions.length) return;
  setSesion(result.mode === "exam" ? "examen" : "practica");
  const q = result.questions[index];
  const choice = result.answers[index];
  clearQuestionPdf(result);
  setQuestionMain("results", `
    ${questionPosition("Corrección", index + 1, result.questions.length)}
    <div class="session-grid pr-session"><article class="question-panel">
      ${questionMeta(q, true)}${correctedQuestion(q, choice)}${questionCode(q)}</article>
      <aside class="insight" aria-label="Explicación">${answerBody(q, choice, false, result.context)}</aside>
    </div>
    <div class="session-actions session-actions-compact">
      <button type="button" data-atras data-result-summary hidden></button>
      ${index ? button("‹ Anterior", "previous-result") : ""}
      <details class="session-more" id="result-more"><summary aria-label="Más acciones"><span aria-hidden="true">⋯</span><span class="sr-only">Más acciones</span></summary>
      <div class="session-more-list">
        <button type="button" class="button quiet" data-result-summary>Resultado</button>
        ${caseContextAction(result, q)}
        ${button("Copiar incidencia", "copy-incident", "quiet")}
      </div></details>
      ${questionPdfAction(q)}
      ${index + 1 < result.questions.length ? button("Siguiente", "next-result", "primary") : button("Resultado", "summary-result", "primary")}
    </div>`);
  attachTheory(q);
  bindMarkers(q);
  bindCaseContext(result, q);
  bindQuestionPdf(q);
  revealCorrectionDetails();
  main.querySelectorAll("[data-result-summary]").forEach(btn => btn.onclick = showResult);
  if (get("summary-result")) get("summary-result").onclick = showResult;
  get("copy-incident").onclick = () => incidentDialog(q);
  if (get("previous-result")) get("previous-result").onclick = () => resultQuestion(index - 1);
  if (get("next-result")) get("next-result").onclick = () => resultQuestion(index + 1);
}

/* Preparar la hoja puede tardar: si entretanto se cambia de pantalla o se pide
   otra cosa, se descarta sin avisos ni mover el foco. */
async function preparePrintable(button, build) {
  if (button.disabled) return;
  const stamp = ++launchVersion, label = button.textContent;
  const current = () => stamp === launchVersion && button.isConnected;
  button.disabled = true;
  button.textContent = "Preparando…";
  try {
    await build(current);
  } catch (error) {
    if (current()) notify(error.message);
  } finally {
    button.disabled = false;
    button.textContent = label;
  }
}

function printableView(rows, title, onBack, { complete = false } = {}) {
  const todos = (rows ?? []).filter(q => Array.isArray(q.o) && q.o.length);
  if (!todos.length) {
    notify("No hay preguntas para imprimir en esta selección.");
    return;
  }
  const MAX_PRINT = 100;
  const usable = complete ? todos : todos.slice(0, MAX_PRINT);
  const recortado = usable.length < todos.length;
  setSesion(null);
  const { intro, refs } = printContexts(usable);
  const shared = i => intro.has(i) ? `<li class="print-shared"><h3>${esc(intro.get(i).title)}</h3>
    <div class="print-context reading">${readingText(intro.get(i).text)}</div></li>` : "";
  // «value» fija el número: los enunciados ocupan su propio elemento, sin numerar.
  const questions = usable.map((q, i) => `${shared(i)}<li value="${i + 1}">
    ${refs.has(i) ? `<p class="muted">${esc(refs.get(i))}</p>` : ""}
    <p class="print-question">${esc(q.e)}</p>
    ${q.code ? `<pre class="reading-code" tabindex="0"><code>${esc(q.code)}</code></pre>` : ""}
    <ol class="print-options" type="A">${q.o.map(opt => `<li>${esc(opt)}</li>`).join("")}</ol>
  </li>`).join("");
  const sheet = usable.map((_, i) => `<tr><th>${i + 1}</th>${["A", "B", "C", "D"].map(letter => `<td>[ ] ${letter}</td>`).join("")}</tr>`).join("");
  const keys = usable.map((q, i) => `<span>${i + 1}. ${gradable(q) ? "ABCD"[q.c] + (q.keyState === "propuesta" ? " (propuesta)" : "") : "—"}</span>`).join(" ");
  setMain("printable", heading(title, `Vista imprimible: ${usable.length} preguntas${recortado ? ` (de ${todos.length}; límite ${MAX_PRINT} por hoja)` : ""}, hoja de respuestas y claves en páginas separadas.`) + `<div class="of-extras"><div class="printable">
    <div class="actions print-actions">${android ? "" : `<button type="button" class="button primary" id="print-now">Imprimir</button>`}
      <button type="button" class="button quiet" id="print-back" data-atras>Volver</button></div>
    ${recortado ? `<p class="muted">La selección tiene ${todos.length} preguntas; se imprimen las primeras ${MAX_PRINT}. Acota el tema o el bloque para una hoja más corta.</p>` : ""}
    <ol class="print-questions">${questions}</ol>
    <section class="print-sheet"><h2>Hoja de respuestas</h2>
      <table><thead><tr><th>N.º</th><th>A</th><th>B</th><th>C</th><th>D</th></tr></thead><tbody>${sheet}</tbody></table>
    </section>
    <section class="print-keys"><h2>Claves</h2><p class="print-key-list">${keys}</p></section>
  </div></div>`, false);
  // La WebView de la app Android no implementa window.print().
  if (get("print-now")) get("print-now").onclick = () => window.print();
  get("print-back").onclick = () => onBack?.();
}

function incidentText(q, comment) {
  const key = gradable(q) ? "ABCD"[q.c] + (q.keyState === "propuesta" ? " (propuesta)" : "") : "—";
  const topic = questionPdfTopic(q)?.label || blockNames[q.b] || "Supuesto práctico";
  return ["Testario · incidencia",
    `Fecha: ${new Date().toISOString().slice(0, 10)}`,
    `Banco: ${directory.built || "banco local"}`,
    `Tema: ${topic}`,
    `Pregunta: ${q.id}`,
    `Clave mostrada: ${key}`,
    `Comentario: ${comment.trim() || "—"}`,
  ].join("\n");
}

function incidentDialog(q) {
  const focused = document.activeElement;
  const dialog = document.createElement("dialog");
  dialog.className = "incident-dialog";
  dialog.setAttribute("aria-labelledby", "incident-title");
  dialog.innerHTML = `<div class="reader-head"><div><small>Incidencia</small>
    <h2 id="incident-title">Copiar incidencia</h2></div>
    <form method="dialog"><button class="quiet">Cerrar</button></form></div>
    <div class="incident-body">
    <label class="field">Tu comentario (opcional)<textarea id="incident-comment" rows="3" maxlength="500"></textarea></label>
    <p class="muted">Se copia este texto, sin salir de la app ni enviar nada:</p>
    <pre id="incident-text" class="incident-preview"></pre>
    <p class="muted">Copia el texto y envíalo desde <a href="./legal.html#contacto">Contacto</a> en la información legal.</p>
    <div class="actions"><button type="button" class="button primary" id="incident-copy">Copiar</button></div>
    </div>`;
  document.body.append(dialog);
  const comment = dialog.querySelector("#incident-comment");
  const preview = dialog.querySelector("#incident-text");
  const refresh = () => { preview.textContent = incidentText(q, comment.value); };
  comment.oninput = refresh;
  refresh();
  dialog.querySelector("#incident-copy").onclick = async () => {
    const text = preview.textContent;
    try {
      if (navigator.clipboard?.writeText) await navigator.clipboard.writeText(text);
      else {
        const scratch = document.createElement("textarea");
        scratch.value = text;
        document.body.append(scratch);
        scratch.select();
        try {
          if (!document.execCommand("copy")) throw Error("portapapeles");
        } finally { scratch.remove(); }
      }
      notify("Incidencia copiada.");
      dialog.close();
    } catch { notify("No se pudo copiar."); }
  };
  dialog.addEventListener("click", event => { if (event.target === dialog) dialog.close(); });
  dialog.addEventListener("close", () => { dialog.remove(); focused?.focus(); }, { once: true });
  dialog.showModal();
}

function updateDownloads(data) {
  savedDownloads = new Map(data.packs.map(pack => [pack.id, pack]));
  loadedPacks = true;
}

function packNeedsUpdate(savedPack, catalogPack) {
  if (!catalogPack) return false;
  if (savedPack.file !== catalogPack.file) return true;
  const oldAssets = new Map((savedPack.assets ?? []).map(asset => {
    const url = new URL(asset.url);
    return [url.pathname, url];
  }));
  // Archivos nuevos del pack (índice de texto, exámenes…) aunque el principal
  // no cambie; save() solo descarga los que faltan.
  if (Object.keys(catalogPack.files ?? {}).some(path => !oldAssets.has(new URL(path, import.meta.url).pathname))) return true;
  return Boolean(directory.pdfBase) && (catalogPack.pdfs ?? []).some(pdf => {
    const target = new URL(pdf.path, new URL(directory.pdfBase, import.meta.url)).pathname;
    const old = oldAssets.get(target);
    return !old || old.searchParams.get("v") !== pdf.version || (pdf.bytes && Number(assetBytes(savedPack, old.href)) !== pdf.bytes);
  });
}

// fin de packNeedsUpdate()

function assetBytes(pack, url) {
  return (pack.assets ?? []).find(asset => asset.url === url)?.bytes ?? 0;
}

// Descargas con edición nueva y bytes que faltan: los archivos ya guardados
// (propios o compartidos) no se vuelven a bajar.
function pendingUpdates(catalog) {
  const stale = catalog.filter(pack => savedDownloads.has(pack.id) && packNeedsUpdate(savedDownloads.get(pack.id), pack));
  const stored = downloadAssets([...savedDownloads.values()]);
  const missing = new Map();
  const add = (url, bytes) => { if (!stored.has(url.href)) missing.set(url.href, bytes); };
  for (const pack of stale) {
    for (const [path, bytes] of Object.entries(pack.files)) add(new URL(path, import.meta.url), bytes);
    for (const pdf of directory.pdfBase ? pack.pdfs : []) {
      const target = new URL(pdf.path, new URL(directory.pdfBase, import.meta.url));
      target.searchParams.set("v", pdf.version);
      add(target, pdf.bytes);
    }
  }
  return { stale, bytes: [...missing.values()].reduce((sum, size) => sum + size, 0) };
}

// «Actualizar todas» sigue aunque se cambie de vista.
let bulkUpdate = null, paintBulkUpdate = () => {};

// En serie: cada descarga terminada queda al día y las demás conservan su
// edición anterior. Cancelar detiene tras la que está en curso.
async function updateAllDownloads(ids) {
  if (bulkUpdate?.running) return;
  const run = bulkUpdate = { running: true, cancelled: false, total: ids.length, done: 0, failed: 0, current: "" };
  navigator.storage?.persist?.().catch(() => {});
  let streak = 0, reason = "";
  for (const id of ids) {
    // Dos fallos seguidos: sin red o sin espacio, no se insiste con el resto.
    if (run.cancelled || streak >= 2 || (streak && !navigator.onLine)) break;
    const pack = savedDownloads.get(id);
    if (!pack) continue;
    run.current = pack.title;
    paintBulkUpdate();
    try {
      updateDownloads(await downloadCommand("packs-save", { id, withPdfs: true }));
      run.done++;
      streak = 0;
    } catch (error) {
      run.failed++;
      streak++;
      reason = error.message;
    }
  }
  run.running = false;
  const count = `${run.done} de ${run.total} actualizadas`;
  run.message = run.cancelled && run.done < run.total ? `Actualización cancelada: ${count}. Las demás conservan su edición anterior.` :
    run.failed ? `${count}. ${reason} Las demás conservan su edición anterior.` :
    run.done === 1 ? "1 descarga actualizada." : `${run.done} descargas actualizadas.`;
  paintBulkUpdate();
  notify(run.message);
}
// fin de updateAllDownloads()

function packRow(pack, saved = false, hasMisses = false) {
  const full = saved ? savedDownloads.get(pack.id) : pack;
  const state = full && packPractice(full);
  const shortState = full && packPractice(full, true);
  const bytes = saved ? pack.assets.reduce((sum, item) => sum + item.bytes, 0) : downloadSize(pack);
  const pending = directory.downloads?.find(item => item.id === pack.id);
  const print = label => `<button type="button" class="button quiet" data-pack-action="${label[0]}">${label[1]}</button>`;
  const topic = pack.kind === "tema";
  const outdated = Boolean(saved && pending && packNeedsUpdate(full, pending));
  const source = saved && topic && pack.withPdfs && pdfTopicFor(pack.id.slice("tema-".length));
  const documentButton = (action, label) => topicDocument(source, action) ? print([action, label]) : "";
  const test = topic || pack.kind === "bloque";
  const shortFirst = test && pack.count > 15 && !state;
  const label = test ? (state ? `Continuar · ${state.index + 1}` : "Test completo") : "Abrir supuesto";
  // Sin descargar (tanda importada o descarga borrada) también se anuncia.
  const halfway = saved ? [] : [state, shortState].filter(run => run && (pack.kind !== "caso" || practiceStarted(run)));
  const management = `${pack.kind !== "escrito" && hasMisses ? print(["missed", "Repasar falladas"]) : ""}
    ${print(["delete", "Borrar descarga"])}`;
  return `<article class="download-row${saved ? " is-saved" : ""}" data-pack-card="${esc(pack.id)}">
    <div><h3>${esc(pack.title)}</h3><p class="muted">${pack.count} ${pack.kind === "escrito" ? "ejercicios" : "preguntas"}
      · ${megabytes(bytes)}${!saved ? "" : full.missingReader ? " · <strong>Falta el lector de PDF</strong>" : ' · <strong class="ready-pack">Listo sin conexión</strong>'}</p>
      ${outdated ? `<p class="pack-outdated"><strong>Hay una edición nueva</strong></p>` : ""}
      ${halfway.map(run => `<p><strong>Tanda a medias · pregunta ${run.index + 1}</strong></p>`).join("")}</div>
    <div class="actions">
      ${outdated ? `<button type="button" class="button quiet" data-pack-action="download"${studyOnline() ? "" : " disabled"}>Actualizar</button>` : ""}
      ${saved ? `${documentButton("summary", "Resumen breve")}
        ${documentButton("read", "Lectura de estudio")}
        ${documentButton("pdf", "Temario PDF")}
        ${test && pack.count > 15 ? `<button type="button" class="button ${shortFirst ? "primary" : "quiet"}" data-pack-action="short">${shortState ? `Continuar tanda · ${shortState.index + 1}` : "15 preguntas"}</button>` : ""}
        <button type="button" class="button ${shortFirst ? "" : "primary"}" data-pack-action="open">${label}</button>
        ${full.missingReader ? `<button type="button" class="button quiet" data-pack-action="repair"${studyOnline() ? "" : " disabled"}>Reparar lector</button>` : ""}
        <details class="download-manage"><summary>Gestionar</summary><div>${management}</div></details>`
      : `<button type="button" class="button primary" data-pack-action="download"${studyOnline() ? "" : " disabled"}>${topic && pack.pdfs.length ? "Descargar tema" : "Descargar"}</button>`}
    </div><p class="pack-feedback muted" role="status" hidden></p>
  </article>`;
}

// Continúa una tanda guardada con las preguntas que sigan en la edición actual.
function resumeSaved(saved, rows, retired) {
  // `ratings` no viaja en la copia de seguridad.
  session = { ratings: {}, ...saved, stored: true, questions: rows,
    ...(retired && realign({ ...saved, ids: saved.questionIds ?? saved.questions.map(q => q?.id) }, rows)) };
  const checked = saved.prints && reconcileAnswers(session);
  if (checked) session.answers = checked.answers;
  try {
    renderSession(true, Number.isInteger(session.answers[session.index]));
  } catch (error) {
    // Sin esto quedaría una sesión a medio pintar y sin menú.
    console.error(error);
    session = null;
    setSesion(null);
    home();
    return notify("No se pudo abrir la tanda. Tu avance sigue guardado.");
  }
  if (session.timed) startClock();
  const notices = [];
  if (retired) notices.push(`${retired === 1 ? "Se ha retirado 1 pregunta" : `Se han retirado ${retired} preguntas`} por cambios en el banco o en la verificación de la clave. Continúas con ${rows.length}.`);
  if (checked?.changed) notices.push(checked.changed === 1 ? "1 pregunta ha cambiado y queda sin responder." :
    `${checked.changed} preguntas han cambiado y quedan sin responder.`);
  if (notices.length) notify(notices.join(" "));
}
// fin de resumeSaved()

// Supuesto a medias, descargado o no: la misma carga de edición que Supuestos.
async function resumeCase(id, previous, pack, stamp) {
  await prepareSession();
  if (launchVersion !== stamp) return;
  const edition = packEdition(`caso-${id}`, pack);
  const loaded = await loadEdition(edition, directory.caseFile);
  if (launchVersion !== stamp) return;
  const { material, pack: local, notice } = loaded;
  const original = edition.selected ? material.case : material.find(item => item.id === id);
  const found = original && { ...original, questions: original.questions.filter(usableForStudy) };
  if (!found?.questions.length) throw Error("El caso no está disponible en esta edición. Tu avance se conserva.");
  const saved = caseProgress(previous, found.questions, loaded);
  if (!saved) {
    if (pack) return openDownload(pack, "open");
    activeView = "cases";
    return prepareCase(id);
  }
  const clock = await resumeClock(saved, caseMinutes(found.questions.length));
  if (launchVersion !== stamp) return;
  if (notice) notify(notice);
  return resumeSaved({ ...saved, ...clock, title: displayCase(found), context: found.context,
    guide: found.guide, caseId: found.id, packId: local?.id, packFile: local?.file, material: local && material }, found.questions);
}

// El pack de bloque es el fichero entero del bloque: solo entra lo que usaría
// Tests. Los demás packs también necesitan una clave apta.
const packTestRows = (pack, rows) => rows.filter(pack.kind === "bloque" ? inStudyBank : usableForStudy);
const historicLast = (pack, rows) => pack.kind !== "bloque" ? rows :
  [...rows].sort((a, b) => Number(a.vigencia === "historica") - Number(b.vigencia === "historica"));

async function startDownloadTest(pack, short = false, previous = packPractice(pack, short)) {
  if (!previous) return loadSession("study", async () => {
    const data = await json(pack.file);
    const rows = packTestRows(pack, await checkedPackRows(pack, packRows(data)));
    return { title: pack.title, pack, material: data, short,
      rows: historicLast(pack, short ? studySample(rows, 15, true) : rows) };
  }, { ownStore: true });
  const stamp = ++launchVersion;
  try {
    if (pack.kind === "caso" && !short) return await resumeCase(pack.id.slice(5), previous, pack, stamp);
    const [material] = await Promise.all([json(pack.file), prepareSession()]);
    if (launchVersion !== stamp) return;
    const source = packTestRows(pack, await checkedPackRows(pack, packSourceRows(material), previous));
    if (launchVersion !== stamp) return;
    const byId = new Map(source.map(q => [q.id, q]));
    const questions = previous.questionIds.map(id => byId.get(id)).filter(Boolean);
    if (!questions.length) {
      clearSavedPractice(previous);
      notify("El conjunto de preguntas ha cambiado. Empieza una nueva tanda para esta edición.");
      return;
    }
    const clock = previous.timed ? await resumeClock(previous, caseMinutes(source.length)) : {};
    if (launchVersion !== stamp) return;
    resumeSaved({ ...previous, ...clock, packFile: pack.file, material }, questions, previous.questionIds.length - questions.length);
  } catch (error) {
    if (launchVersion === stamp) notify(error.message);
  }
}

async function openDownload(pack, action) {
  if (action === "missed") {
    const version = launchVersion;
    const material = await json(pack.file);
    if (version !== launchVersion) return;
    const source = packSourceRows(material);
    const checked = material.case ? source : await checkedPackRows(pack, source);
    if (version !== launchVersion) return;
    const rows = packTestRows(pack, checked).filter(q => progress.needsRetry(cards.get(q.id)));
    if (!rows.length) return notify("No hay preguntas falladas pendientes en esta descarga.");
    return loadSession(material.case ? "cases" : "study", async () => ({
      title: `Falladas · ${pack.title}`, rows, pack, material, retry: true,
      notice: "Este repaso de falladas no se puede reanudar.",
      context: material.case?.context, guide: material.case?.guide,
    }), { ownStore: true });
  }
  if (action === "open" && pack.kind === "caso") {
    activeView = "cases";
    return prepareCase(pack.id.slice(5), pack);
  }
  if (action === "open" && pack.kind === "escrito") {
    activeView = "cases";
    return openPractice(pack.id.slice(8), pack);
  }
  if (action === "summary" || action === "read" || action === "pdf") {
    const doc = topicDocument(pdfTopicFor(pack.id.slice("tema-".length)), action);
    if (!doc) return notify("Este PDF no está disponible sin conexión.");
    return openPdf(doc, 1, { resume: true });
  }
  return startDownloadTest(pack, action === "short");
}

const downloadPreferences = { tab: "tema", modes: {}, groups: {}, blocks: {} };
const downloadGroups = { "tai-2026": "TAI 2026", "cyl-soporte-2026": "Soporte CyL", "gsi-2026": "GSI 2026", "otros-c1": "Otros exámenes C1",
  "II + III": "Bloques II + III · Desarrollo", "II + IV": "Bloques II + IV · Sistemas",
  III: "Bloque III · Desarrollo", IV: "Bloque IV · Sistemas", "other-cases": "Otros supuestos" };
const downloadGroupName = id => downloadGroups[id] ?? id;
let refreshDownloadConnection;

function downloadsView() {
  if (android) {
    refreshDownloadConnection = null;
    setMain("downloads", heading("Biblioteca sin conexión") + `<div class="of-extras"><section class="panel"><p id="library-status" role="status"></p>
      <progress id="library-transfer" max="100" value="0" aria-label="Descarga de la biblioteca" hidden></progress>
      <div class="actions">${button("Temario", "library-topics", "primary")}${button("Tests", "library-tests")}${button("Supuestos", "library-cases")}</div></section></div>`);
    get("library-topics").onclick = () => go("library");
    get("library-tests").onclick = () => go("study");
    get("library-cases").onclick = () => go("cases");
    renderLibraryStatus();
    checkStudyConnection();
    return;
  }
  const catalog = directory.downloads ?? [];
  const byId = new Map(catalog.map(pack => [pack.id, pack]));
  const direct = byId.get(packSelection);
  const preference = downloadPreferences;
  let tab = direct ? (["caso", "escrito"].includes(direct.kind) ? "caso" : direct.kind) : preference.tab;
  let kind = tab === "caso" ? (direct?.kind ?? preference.modes.caso ?? "caso") : tab;
  let scope = direct ? (savedDownloads.has(direct.id) ? "saved" : "catalog") : preference.modes.scope;
  let query = "";
  let limit = 12;
  let operation = false;
  let folded;
  if (!bulkUpdate?.running) bulkUpdate = null;
  setMain("downloads", heading("Descargas") + `<div class="of-extras">
    <section class="panel download-panel">
      <nav class="download-tabs" id="download-tabs" aria-label="Tipo de material">
        ${[["tema", "Temas"], ["bloque", "Tests por bloque"], ["caso", "Supuestos"]].map(([key, title]) =>
          `<button type="button" class="button quiet" data-download-tab="${key}">${title}</button>`).join("")}
      </nav>
      <div class="download-toolbar">
        <div class="download-segments" aria-label="Ubicación del material">
          <button type="button" class="button quiet" id="show-catalog">Catálogo</button>
          <button type="button" class="button quiet" id="show-saved">En dispositivo</button>
        </div>
        <label class="sr-only" for="download-query">Buscar material</label>
        <input type="search" id="download-query" placeholder="Buscar por número o nombre">
        <p id="download-connection" class="download-connection muted" role="status"></p>
      </div>
      <div class="download-filters" id="download-filters">
        <label class="field" id="download-kind-label">Modalidad<select id="download-kind">${option("caso", "Tipo test")}${option("escrito", "Escritos")}</select></label>
        <details class="download-refine" id="download-refine"><summary id="download-refine-summary">Más filtros</summary>
          <div class="download-filters">
            <label class="field" id="download-group-label"><span id="download-group-name">Programa</span><select id="download-group"></select></label>
            <label class="field" id="download-block-label">Bloque<select id="download-block"></select></label>
          </div>
        </details>
        ${button("Limpiar filtros", "download-clear", "quiet")}
      </div>
      <div class="download-updates">
        <div class="actions">${button("Actualizar todas", "download-update-all", "primary")}${button("Cancelar actualización", "download-update-cancel", "quiet")}</div>
        <p id="download-update-status" class="muted" role="status" tabindex="-1"></p>
      </div>
      <section id="download-catalog" aria-label="Catálogo"><div id="download-results"></div></section>
      <section id="download-device" aria-label="En este dispositivo">
        <div class="downloads-heading"><h2 class="sr-only">En este dispositivo</h2><p id="download-storage" class="muted" hidden></p></div>
        <div id="download-saved"></div>
      </section>
      <p class="sr-only" id="download-selection" aria-live="polite"></p>
    </section></div>`);
  const area = get("download-saved"), list = get("download-results"), formKind = get("download-kind");
  const group = get("download-group"), block = get("download-block"), search = get("download-query");
  const catalogPanel = get("download-catalog"), devicePanel = get("download-device");
  const showCatalog = get("show-catalog"), showSaved = get("show-saved");
  const storage = get("download-storage"), status = get("download-connection");
  const refine = get("download-refine"), refineSummary = get("download-refine-summary"), clear = get("download-clear");
  const updateAll = get("download-update-all"), cancelUpdate = get("download-update-cancel"), updateStatus = get("download-update-status");
  const scopeFor = () => scope ?? (studyOnline() ? "catalog" : "saved");
  const groupOf = pack => pack.group ?? (pack.kind === "caso" || pack.kind === "escrito" ? "other-cases" : "");
  const sortNames = new Intl.Collator("es", { numeric: true });
  const activeItems = () => {
    const saved = scopeFor() === "saved";
    return (saved ? [...savedDownloads.values()].map(item => ({ ...byId.get(item.id), ...item })) : catalog)
      .filter(pack => pack.kind === kind);
  };

  function updateFilters(items) {
    get("download-kind-label").hidden = tab !== "caso";
    if (tab === "caso") formKind.value = kind;
    get("download-group-name").textContent = kind === "caso" ? "Bloque o procedencia" : "Programa";
    const groups = [...new Set(items.map(groupOf).filter(Boolean))].sort((a, b) => sortNames.compare(downloadGroupName(a), downloadGroupName(b)));
    get("download-group-label").hidden = !groups.length;
    const preferred = direct && packSelection ? groupOf(direct) : preference.groups[kind];
    group.innerHTML = option("", "Todos") + groups.map(key => option(key, downloadGroupName(key))).join("");
    group.value = groups.includes(preferred) ? preferred : preferred === undefined && groups.includes("tai-2026") &&
      kind === "tema" && scopeFor() === "catalog" ? "tai-2026" : "";
    const blocks = [...new Set(items.filter(pack => !group.value || groupOf(pack) === group.value).map(pack => pack.block).filter(Boolean))]
      .sort((a, b) => sortNames.compare(a, b));
    get("download-block-label").hidden = !blocks.length;
    block.innerHTML = option("", "Todos") + blocks.map(key => option(key, key)).join("");
    const blockKey = packSelection ? direct?.block : preference.blocks[kind];
    block.value = blocks.includes(blockKey) ? blockKey : "";
  }

  function render() {
    if (!area.isConnected) return;
    const saved = scopeFor() === "saved";
    const items = activeItems();
    updateFilters(items);
    catalogPanel.hidden = saved;
    devicePanel.hidden = !saved;
    // Modalidad siempre a la vista; programa y bloque se pliegan con muchas
    // descargas y el resumen nombra lo que sigue aplicado.
    const fold = saved && savedDownloads.size >= 6;
    if (fold !== folded) refine.open = !(folded = fold);
    refine.hidden = get("download-group-label").hidden && get("download-block-label").hidden;
    const active = [group.value && downloadGroupName(group.value), block.value].filter(Boolean);
    refineSummary.textContent = active.length ? `Filtros activos: ${active.join(" · ")}` : "Más filtros";
    clear.hidden = !active.length && !query.trim();
    renderUpdates();
    status.textContent = navigator.onLine ? "" : "Sin conexión";
    showCatalog.setAttribute("aria-pressed", String(!saved));
    showSaved.setAttribute("aria-pressed", String(saved));
    const total = [...downloadAssets([...savedDownloads.values()]).values()].reduce((sum, size) => sum + size, 0);
    const guardado = total ? `${megabytes(total)} guardados` : "";
    storage.hidden = !guardado;
    storage.textContent = guardado;
    if (navigator.storage?.estimate) {
      navigator.storage.estimate().then(({ usage = 0, quota = 0 } = {}) => {
        if (!storage.isConnected || !quota) return;
        const libre = Math.max(0, quota - usage);
        storage.textContent = [guardado, `${megabytes(libre)} libres en este dispositivo`].filter(Boolean).join(" · ");
        storage.hidden = false;
      }).catch(() => {});
    }
    get("download-tabs").querySelectorAll("[data-download-tab]").forEach(button => {
      button.setAttribute("aria-pressed", String(button.dataset.downloadTab === tab));
    });
    const text = searchKey(query.trim());
    const filtered = items.filter(pack => (!packSelection || pack.id === packSelection) &&
      (!group.value || groupOf(pack) === group.value) && (!block.value || pack.block === block.value) &&
      text.split(/\s+/).every(word => searchKey(`${pack.title} ${downloadGroupName(groupOf(pack))} ${pack.block ?? ""}`).includes(word)));
    const grouped = new Map();
    for (const pack of filtered) {
      const groupLabel = downloadGroupName(groupOf(pack));
      const label = kind === "tema" || kind === "escrito" ?
        [group.value ? "" : groupLabel, pack.block].filter(Boolean).join(" · ") || groupLabel : groupLabel;
      if (!grouped.has(label)) grouped.set(label, []);
      grouped.get(label).push(pack);
    }
    const target = saved ? area : list;
    const hasMisses = [...cards.values()].some(progress.needsRetry);
    let remaining = limit;
    target.innerHTML = [...grouped].map(([label, packs]) => {
      if (!remaining) return "";
      const visible = packs.slice(0, remaining);
      remaining -= visible.length;
      return `<section class="download-group">${label ? `<h3>${esc(label)}</h3>` : ""}<div class="download-grid">
        ${visible.map(pack => packRow(savedDownloads.has(pack.id) ? { ...pack, ...savedDownloads.get(pack.id) } : pack,
          savedDownloads.has(pack.id), hasMisses)).join("")}</div></section>`;
    }).join("") || `<p class="muted">${saved && !loadedPacks ? "Comprobando descargas…" : saved && !savedDownloads.size ?
      "Aún no tienes descargas." : "No hay materiales con estos filtros."}</p>`;
    if (filtered.length > limit) target.insertAdjacentHTML("beforeend", `<div class="actions">${button("Ver más", "download-more")}</div>`);
    if (packSelection) target.insertAdjacentHTML("beforeend", `<div class="actions">${button("Quitar filtro del material", "download-reset")}</div>`);
    if (saved) list.replaceChildren(); else area.replaceChildren();
    get("download-selection").textContent = `${filtered.length} ${filtered.length === 1 ? "material" : "materiales"}`;
    if (get("download-reset")) get("download-reset").onclick = reset;
    if (get("download-more")) get("download-more").onclick = () => {
      const first = limit;
      limit += 12;
      render();
      target.querySelectorAll("[data-pack-card]")[first]?.querySelector("button")?.focus();
    };
  }

  function renderUpdates() {
    const run = bulkUpdate?.running ? bulkUpdate : null;
    const { stale, bytes } = pendingUpdates(catalog);
    const focused = document.activeElement;
    updateAll.hidden = Boolean(run) || !stale.length;
    updateAll.disabled = !studyOnline();
    updateAll.textContent = `Actualizar todas (${stale.length} · ${megabytes(bytes)})`;
    cancelUpdate.hidden = !run;
    cancelUpdate.disabled = Boolean(run?.cancelled);
    const text = run?.cancelled ? `Se detendrá al terminar «${run.current}».` :
      run ? `Actualizando ${run.done + run.failed + 1} de ${run.total}: ${run.current}` :
      bulkUpdate?.message ?? (!stale.length ? "" : stale.length === 1 ? "1 descarga tiene una edición nueva." :
        `${stale.length} descargas tienen una edición nueva.`);
    // Reescribir lo mismo lo volvería a anunciar.
    if (updateStatus.textContent !== text) updateStatus.textContent = text;
    // El botón con el foco desaparece: el foco pasa a su relevo.
    if (focused === updateAll && updateAll.hidden) (run ? cancelUpdate : updateStatus).focus();
    else if (focused === cancelUpdate && (cancelUpdate.hidden || cancelUpdate.disabled)) updateStatus.focus();
  }

  // Repinta el listado sin perder el foco ni los menús abiertos.
  function repaint() {
    if (!area.isConnected) return;
    const focused = document.activeElement;
    const id = focused?.closest?.("[data-pack-card]")?.dataset.packCard, action = focused?.dataset?.packAction;
    const more = focused?.id === "download-more";
    const open = [...document.querySelectorAll("[data-pack-card] details[open]")]
      .map(details => details.closest("[data-pack-card]").dataset.packCard);
    render();
    const cardFor = key => document.querySelector(`[data-pack-card="${key}"]`);
    for (const key of open) {
      const details = cardFor(key)?.querySelector("details");
      if (details) details.open = true;
    }
    if (!focused || focused.isConnected) return;
    const card = id && cardFor(id);
    (card?.querySelector(action ? `[data-pack-action="${action}"]` : "summary") ?? card?.querySelector("button") ??
      (more ? get("download-more") : null))?.focus();
  }

  function reset() { packSelection = ""; limit = 12; render(); }
  clear.onclick = () => {
    if (operation) return;
    preference.groups[kind] = preference.blocks[kind] = "";
    search.value = query = "";
    reset();
    (refine.hidden ? search : refineSummary).focus();
  };
  updateAll.onclick = () => {
    if (operation || !studyOnline()) return;
    updateAllDownloads(pendingUpdates(catalog).stale.map(pack => pack.id));
  };
  cancelUpdate.onclick = () => {
    if (!bulkUpdate?.running) return;
    bulkUpdate.cancelled = true;
    renderUpdates();
  };
  get("download-tabs").onclick = event => {
    const target = event.target.closest("[data-download-tab]");
    if (!target || operation) return;
    tab = preference.tab = target.dataset.downloadTab;
    kind = tab === "caso" ? preference.modes.caso ?? "caso" : tab;
    search.value = query = "";
    reset();
  };
  showCatalog.onclick = () => { if (!operation) { scope = preference.modes.scope = "catalog"; reset(); } };
  showSaved.onclick = () => { if (!operation) { scope = preference.modes.scope = "saved"; reset(); } };
  formKind.onchange = () => { kind = preference.modes.caso = formKind.value; reset(); };
  group.onchange = () => { preference.groups[kind] = group.value; preference.blocks[kind] = ""; reset(); };
  block.onchange = () => { preference.blocks[kind] = block.value; reset(); };
  search.oninput = () => { query = search.value; reset(); };
  refreshDownloadConnection = () => { if (!operation) repaint(); };
  paintBulkUpdate = repaint;
  render();

  async function mutate(type, pack, card, actionButton) {
    if (operation) return;
    operation = true;
    const status = card?.querySelector(".pack-feedback");
    if (status) {
      status.hidden = false;
      status.textContent = type === "reader-repair" ? "Reparando lector…" :
        type === "packs-save" ? "Preparando descarga…" : "Borrando archivos…";
    }
    actionButton.disabled = true;
    try {
      if (type === "packs-save") navigator.storage?.persist?.().catch(() => {});
      const data = await downloadCommand(type, pack ? { id: pack.id, withPdfs: true } : {}, (bytes, total) => {
        if (status?.isConnected) status.textContent = `Descargando · ${Math.round(bytes / total * 100)} %`;
      });
      if (type === "packs-delete") cached.delete(pack.file);
      updateDownloads(data);
      render();
      const material = document.querySelector(`[data-pack-card="${pack?.id}"]`);
      material?.querySelector("button")?.focus();
      notify(type === "reader-repair" ? "Lector de PDF reparado." :
        type === "packs-save" ? "Descarga lista sin conexión." : "Descarga borrada. El progreso se conserva.");
    } catch (error) {
      if (status?.isConnected) status.textContent = error.message;
      else notify(error.message);
    } finally {
      if (actionButton.isConnected) actionButton.disabled = false;
      operation = false;
    }
  }

  for (const section of [area, list]) section.onclick = event => {
    const trigger = event.target.closest("[data-pack-action]");
    if (!trigger || operation) return;
    const card = trigger.closest("[data-pack-card]");
    const pack = savedDownloads.get(card.dataset.packCard) ?? byId.get(card.dataset.packCard);
    if (!pack) return;
    const action = trigger.dataset.packAction;
    if (bulkUpdate?.running && ["download", "repair", "delete"].includes(action)) {
      notify("Espera a que termine la actualización o cancélala.");
    } else if (action === "download") mutate("packs-save", pack, card, trigger);
    else if (action === "repair") mutate("reader-repair", pack, card, trigger);
    else if (action === "delete") mutate("packs-delete", pack, card, trigger);
    else openDownload(pack, action).catch(error => notify(error.message));
  };

  if (!enableDownloads()) {
    loadedPacks = true;
    area.innerHTML = '<p>Las descargas sin conexión solo están disponibles al abrir Testario mediante HTTPS.</p>';
    list.querySelectorAll('[data-pack-action="download"]').forEach(btn => { btn.disabled = true; });
    return;
  }
  downloadCommand("packs-list").then(data => {
    updateDownloads(data);
    repaint();
  }).catch(error => {
    if (area.isConnected) area.textContent = error.message;
  });
}

function renderLibraryStatus() {
  const status = get("library-status"), transfer = get("library-transfer");
  if (!status || !transfer) return;
  const state = nativeLibrary;
  transfer.hidden = !state.syncing || !state.total;
  const percent = state.total ? Math.floor(state.bytes / state.total * 100) : 0;
  if (!transfer.hidden) transfer.value = percent;
  status.textContent = state.syncing && state.total ? `Descargando la biblioteca · ${percent} %` :
    state.updated ? "Biblioteca nueva descargada. Se aplica al volver a Inicio." :
    state.error || (state.complete ? `Biblioteca completa disponible sin conexión · ${megabytes(state.size)}` :
      state.connected ? "Comprobando actualizaciones de la biblioteca…" : "Conéctate a internet para descargar la biblioteca sin conexión.");
}

async function init() {
  if (location.protocol === "file:") return;
  // U8 (deepseek 4): la copia del service worker responde al instante y se
  // revalida en segundo plano; sin no-cache en cada arranque.
  directory = await json("indice.json");
  try {
    const elegido = programaDeBusqueda(location.search);
    if (elegido) setProgram(elegido);
  } catch { /* Sin URL válida se conserva el programa guardado. */ }
  // Sin PDFs en esta edición, «Temario en PDF» de Más no promete nada: se oculta.
  document.querySelectorAll('[data-view="library"]').forEach(tile => { tile.hidden = !directory.pdfBase; });
  checkStudyConnection();
  window.addEventListener("online", checkStudyConnection);
  window.addEventListener("offline", checkStudyConnection);
  if (android) {
    window.addEventListener("focus", checkStudyConnection);
    setInterval(() => { if (!document.hidden) checkStudyConnection(); }, 6000);
  }
  definitions = glossaryLookup(directory.glossary ?? []);
  // El glosario perezoso se pide tras el primer pintado; las vistas que lo
  // necesitan lo esperan con ensureLazy (go/loadSession).
  blockNames = Object.fromEntries(directory.blocks.map(b => [b.id, b.name.split(" · ")[0]]));
  // Sin controlador todavía no hay copias accesibles. No esperar a que
  // termine una primera instalación, que puede necesitar la red.
  const controlled = navigator.serviceWorker?.controller;
  const inventory = enableDownloads() ? downloadCommand("packs-list").then(data => {
    const before = [...savedDownloads.values()].map(pack => `${pack.id}:${pack.savedAt ?? ""}`).sort().join("|");
    updateDownloads(data);
    const after = [...savedDownloads.values()].map(pack => `${pack.id}:${pack.savedAt ?? ""}`).sort().join("|");
    // Con controlador, Inicio ya espera este inventario. La primera instalación
    // puede terminar mientras otra vista está cargando y aún se ve Inicio.
    if (!controlled && homeVersion === launchVersion && before !== after && (activeView ? activeView === "home" : rutaClave === "inicio")) home();
  }).catch(() => {}) : null;
  initialDownloads = controlled ? inventory : Promise.resolve();
  await progress.migrateLegacy();
  // Antes de que una respuesta nueva sustituya las fechas que ya había.
  await progress.seedStudyDays().catch(() => {});
  try {
    const saved = JSON.parse(localStorage.getItem(exclusionKey));
    if (saved?.built && saved.built === directory.built) for (const id of saved.ids) excludedReviews.add(id);
  } catch { /* Sin exclusiones guardadas. */ }
  await progress.recoverReviewAnswers(async items => {
    await initialDownloads;
    const { references } = await reviewSources(items, true);
    return id => references.has(id) ? usableForStudy(references.get(id)) : undefined;
  }).catch(() => {});
  await refreshCards();
  migrateCasePractices();
  // Recargar, cerrar o apagar la pantalla no debe gastar el cronómetro.
  window.addEventListener("pagehide", pauseCaseClock);
  window.addEventListener("pageshow", restoreCaseClock);
  document.addEventListener("visibilitychange", () => document.hidden ? pauseCaseClock() : restoreCaseClock());
  const precalentarPdf = event => {
    if (event.target.closest?.("[data-pdf],[data-case-pdf],[data-summary],[data-reading]")) loadPdfViewer().catch(() => {});
  };
  main.addEventListener("pointerover", precalentarPdf, { passive: true });
  main.addEventListener("focusin", precalentarPdf);
  main.addEventListener("click", event => {
    const packButton = event.target.closest("[data-pack-go]");
    if (packButton?.dataset.packGo) {
      packSelection = packButton.dataset.packGo;
      go("downloads").then(() =>
        document.querySelector(`[data-pack-card="${packSelection}"]`)?.querySelector("button")?.focus());
      return;
    }
    const target = event.target.closest("[data-collection-pdf]");
    if (!target) return;
    const collection = directory.pdfCollection;
    const doc = collection?.documents[target.dataset.collectionPdf];
    const page = Number(target.dataset.collectionPage);
    if (doc && Number.isInteger(page) && page >= 1 && page <= doc.pages) {
      openPdf({ ...doc, title: target.dataset.collectionTitle, label: `${doc.title} · ${collection.author}` }, page);
    }
  });
  // Dentro de Temas, abrir un tema o volver al catálogo también cambia la URL (#tema/<id> ↔ #temas).
  main.addEventListener("click", event => {
    const boton = event.target.closest?.('[data-guided="open"], [data-guided="next-topic"], [data-guided="catalog"]');
    if (!boton || boton.disabled || activeView !== "guided") return;
    if (boton.dataset.guided === "catalog") sincronizarRuta("guided", RUTAS.guided, true);
    else rutaDeTema(boton.dataset.value);
  }, true);
  document.addEventListener("click", event => {
    const target = event.target.closest("[data-view], [data-go], .brand");
    if (!target) return;
    event.preventDefault();
    go(target.dataset.view || target.dataset.go || "home");
  });
  const masSheet = get("mas-sheet");
  get("mas-toggle")?.addEventListener("click", () => masSheet?.hidden ? openMasSheet() : closeMasSheet(true));
  masSheet?.addEventListener("click", event => {
    if (event.target.closest("[data-mas-close]")) closeMasSheet(true);
  });
  masSheet?.addEventListener("keydown", event => {
    if (event.key !== "Tab" || masSheet.hidden) return;
    const focusables = [...masSheet.querySelectorAll("a[href], button, input, select, [tabindex]")]
      .filter(el => el.tabIndex >= 0 && !el.disabled && el.getClientRects().length);
    if (!focusables.length) return;
    const first = focusables[0], last = focusables[focusables.length - 1];
    if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
    else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
  });
  document.addEventListener("keydown", event => {
    if (event.key === "Escape" && masSheet && !masSheet.hidden) closeMasSheet(true);
  });
  document.addEventListener("click", event => {
    document.querySelectorAll(".session-more[open]").forEach(details => {
      if (!details.contains(event.target)) details.open = false;
    });
  });
  document.addEventListener("keydown", event => {
    if (event.key !== "Escape") return;
    const abierto = [...document.querySelectorAll(".session-more[open]")].at(-1);
    if (!abierto) return;
    abierto.open = false;
    abierto.querySelector("summary")?.focus({ preventScroll: true });
  });
  window.addEventListener("resize", fitExamSheet);
  masSheet?.querySelectorAll('input[name="of-theme"]').forEach(input => {
    const theme = savedTheme();
    input.checked = input.value === (["light", "dark"].includes(theme) ? theme : "auto");
    input.addEventListener("change", () => applyTheme(input.value));
  });
  applyShortcuts(savedShortcuts());
  const atajos = get("mas-shortcuts");
  if (atajos) {
    atajos.checked = singleKeys;
    atajos.addEventListener("change", () => {
      try { localStorage.setItem(shortcutsKey, atajos.checked ? "on" : "off"); } catch { /* Solo cambia esta sesión. */ }
      applyShortcuts(atajos.checked);
    });
  }
  document.addEventListener("keydown", event => {
    if (!singleKeys) return;
    const key = event.key.toLowerCase();
    const resultShortcut = activeView === "results" && ["e", "p", "arrowleft", "arrowright", "enter"].includes(key);
    if ((activeView !== "session" && !resultShortcut) || document.querySelector("dialog[open]") || event.repeat || event.ctrlKey || event.altKey || event.metaKey ||
        event.target.closest("input, textarea, select, [contenteditable], #question-pdf, .reading-code")) return;
    if (activeView === "session" && key === "h") {
      const sheet = get("study-sheet") ?? get("exam-sheet");
      if (sheet) {
        sheet.open = !sheet.open;
        requestAnimationFrame(fitExamSheet);
        event.preventDefault();
      }
      return;
    }
    const index = /^[1-4]$/.test(key) ? Number(key) - 1 : key.length === 1 ? "abcd".indexOf(key) : -1;
    // Sobre «Salir», «Saltar» o un menú, una letra suelta no responde.
    if (index >= 0 && event.target.closest("button, a, summary") && !event.target.closest("[data-choice]")) return;
    const target = index >= 0 ? main.querySelector(`[data-choice="${index}"]:enabled`)
      : key === "m" ? get("doubt") ?? get("flag-question") : key === "!" ? get("report") : key === "s" ? get("skip-question")
      : key === "arrowleft" ? (activeView === "results" ? get("previous-result") : get("previous"))
      : key === "arrowright" ? (activeView === "results" ? get("next-result") : get("next"))
      : key === " " && !event.target.closest("button, a, summary") ? get("show-choices")
      : key === "enter" && !event.target.closest("button, a, summary")
        ? (activeView === "results" ? get("next-result") ?? get("summary-result") : get("next"))
      : key === "t" ? main.querySelector(".answer-theory > summary") ?? get("read-theory")
      : key === "p" ? get("answer-pdf") : key === "e" ? get("show-case-context") : null;
    if (target && !target.disabled) {
      target.click();
      event.preventDefault();
    }
  });
  session = await progress.activeExam();
  iniciarRutas(session);
  if (session?.paused) {
    pausedExam = session;
    session = null;
    abrirRutaInicial();
  } else if (session?.mode === "exam") {
    renderSession();
    startClock();
    // En paralelo: el examen no espera a los catálogos de la corrección.
    prepareSession();
  } else abrirRutaInicial();
  const primaryNav = get("primary-nav");
  if (primaryNav) primaryNav.inert = false;
  document.querySelectorAll('[data-view="progress"]').forEach(btn => { btn.disabled = false; });
  seguirHistorial();
  window.addEventListener("popstate", alCambiarRuta);
  window.addEventListener("hashchange", alCambiarRuta);
  watchUpdate(() => { updateReady = true; offerUpdate(); }).catch(() => {});
  // Ya en memoria: si otra pestaña activa una versión nueva, esta no mezcla
  // módulos de dos versiones al abrir Temas o un PDF.
  import("./estudio-tema-vista.mjs").catch(() => {});
  loadPdfViewer().catch(() => {});
}

function loadFailed(error) {
  main.innerHTML = `<section class="panel pad"><h1>El estudio no se ha podido cargar</h1><p>${esc(error.message)}</p>
    <p><button class="button primary" id="reload">Volver a intentar</button></p></section>`;
  get("reload").onclick = () => location.reload();
}

init().catch(loadFailed);
