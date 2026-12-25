import { searchKey } from "./estudio-orientacion.mjs";

let library;
let lastDoc = null;
const PDF_CACHE_MS = 120000;

// Mismo criterio que normalizar() de optimizar_pdfs.py: une las palabras
// cortadas a final de línea, salvo en enumeraciones como «pre- y post-».
const joinBroken = text => text.replace(/(\p{L})[-\u2010]\s+(?!(?:y|o|e|u|ni)(?!\p{L}))(?=\p{Ll})/gu, "$1");

// Un compuesto cortado justo en su guion queda unido en el texto: si la frase
// con guion no aparece, se prueba sin él.
const findIn = (text, query) => {
  const position = text.indexOf(query);
  return position < 0 && query.includes("-") ? text.indexOf(query.replaceAll("-", "")) : position;
};
const textKey = text => searchKey(joinBroken(text));

// Los enlaces del PDF son contenido no confiable: solo web y correo.
function safeExternalUrl(value) {
  try {
    const url = new URL(value);
    return ["http:", "https:", "mailto:"].includes(url.protocol) ? url.href : null;
  } catch {
    return null;
  }
}

// Última página leída por ruta de PDF (sin ?v ni #): una edición nueva del
// documento conserva el sitio. La más reciente va al final.
const PLACES_KEY = "opofuente-pdf-posiciones-v1";
const PLACES_MAX = 100;
const placeKey = url => new URL(url, globalThis.document?.baseURI).pathname;

function readPlaces() {
  try {
    const data = JSON.parse(localStorage.getItem(PLACES_KEY));
    return Array.isArray(data) ? data.filter(item => Array.isArray(item) && typeof item[0] === "string" &&
      Number.isInteger(item[1]) && item[1] >= 1 && Number.isFinite(item[2]) && item[2] >= 0 && item[2] <= 1) : [];
  } catch {
    return [];
  }
}

export function savedPlace(url) {
  const key = placeKey(url);
  const found = readPlaces().find(item => item[0] === key);
  return found && { page: found[1], offset: found[2] };
}

// El principio del documento no se guarda: borra la posición anterior.
export function savePlace(url, page, offset = 0) {
  const key = placeKey(url);
  const places = readPlaces().filter(item => item[0] !== key);
  const fraction = Math.min(1, Math.max(0, Number(offset) || 0));
  if (Number.isInteger(page) && page >= 1 && (page > 1 || fraction >= .01)) places.push([key, page, fraction]);
  try { localStorage.setItem(PLACES_KEY, JSON.stringify(places.slice(-PLACES_MAX))); } catch { /* Sin almacenamiento. */ }
}

async function pageParagraphs(page) {
  const { items } = await page.getTextContent();
  const height = page.view[3] - page.view[1];
  const lines = [];
  for (const item of items) {
    if (!item.str) {
      if (item.hasEOL && lines.length) lines.at(-1).end = true;
      continue;
    }
    const y = page.view[3] - item.transform[5];
    const previous = lines.at(-1);
    if (previous && Math.abs(previous.y - y) < 2 && !previous.end) {
      previous.text += item.str;
      previous.end = item.hasEOL;
    } else {
      lines.push({ y, text: item.str, size: Math.abs(item.transform[3]), end: item.hasEOL });
    }
  }
  const paragraphs = [];
  let previous;
  for (const line of lines) {
    if (line.y > height * .9 && /^\s*\d+\s*$/.test(line.text)) continue;
    const text = line.text.trim().replace(/ϐ(?=[il])/g, "f").replace(/ı\u0301/g, "í").normalize("NFC");
    const gap = previous ? line.y - previous.y : 0;
    if (!text) continue;
    const paragraph = paragraphs.at(-1);
    if (!previous || gap < 0 || gap > Math.max(11, previous.size * 1.75) ||
        Math.abs(line.size - previous.size) > 1.2) {
      paragraphs.push({ text, offset: line.y / height });
    } else if (/[\u2010\u2011\u00ad]$/.test(paragraph.text) && /^\p{Ll}/u.test(text)) {
      paragraph.text = paragraph.text.slice(0, -1) + text;
    } else paragraph.text += " " + text;
    previous = line;
  }
  return paragraphs;
}

function loadLibrary() {
  library ??= import("./vendor/pdfjs/pdf.min.mjs").then(pdf => {
    pdf.GlobalWorkerOptions.workerSrc = new URL("./vendor/pdfjs/pdf.worker.min.mjs", import.meta.url).href;
    return pdf;
  }).catch(error => {
    library = undefined;
    throw error;
  });
  return library;
}

function destroyEntry(entry) {
  if (!entry) return;
  clearTimeout(entry.timer);
  entry.loading?.destroy?.().catch(() => {});
  if (lastDoc === entry) lastDoc = null;
}

function releaseEntry(entry) {
  if (!entry) return;
  entry.refs = Math.max(0, entry.refs - 1);
  if (entry.refs > 0) return;
  if (entry !== lastDoc) { destroyEntry(entry); return; }
  clearTimeout(entry.timer);
  entry.timer = setTimeout(() => {
    if (entry.refs === 0) destroyEntry(entry);
  }, PDF_CACHE_MS);
}

async function acquireDocument(url, pdf) {
  const key = new URL(url, document.baseURI).href;
  if (lastDoc?.url === key) {
    const entry = lastDoc;
    entry.refs++;
    clearTimeout(entry.timer);
    try {
      await entry.loading.promise;
      return entry;
    } catch (error) {
      releaseEntry(entry);
      throw error;
    }
  }
  if (lastDoc) {
    const prev = lastDoc;
    lastDoc = null;
    if (prev.refs === 0) { clearTimeout(prev.timer); prev.loading?.destroy?.().catch(() => {}); }
  }
  const loading = pdf.getDocument({ url, isEvalSupported: false, useWasm: false,
    disableAutoFetch: true, disableStream: true, rangeChunkSize: 65536 });
  const entry = { url: key, loading, doc: null, refs: 1, timer: 0 };
  lastDoc = entry;
  try {
    entry.doc = await loading.promise;
    return entry;
  } catch (error) {
    if (lastDoc === entry) lastDoc = null;
    throw error;
  }
}

// ¿Contesta la red? Basta con las cabeceras: se pide un byte y se suelta.
async function reachable(url, ms, request) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), ms);
  try {
    const response = await request(url, { headers: { Range: "bytes=0-0" }, signal: controller.signal });
    if (!response.ok) throw Error("PDF no disponible");
    response.body?.cancel().catch(() => {});
  } finally { clearTimeout(timer); }
}

// Abre la edición actual; si no llega y hay copia descargada de otra, esa.
export async function currentOrSaved(open, url, saved, ms = 10000, request = fetch) {
  if (!saved) return { entry: await open(url), url };
  try {
    await reachable(url, ms, request);
    return { entry: await open(url), url };
  } catch {
    return { entry: await open(saved), url: saved, older: true };
  }
}

if (typeof window !== "undefined") {
  // Si la página pasa a la caché de «atrás/adelante» el visor sigue vivo.
  window.addEventListener("pagehide", event => { if (!event.persisted && lastDoc) { const entry = lastDoc; lastDoc = null; destroyEntry(entry); } });
}

class StudyPdf extends HTMLElement {
  connectedCallback() {
    this.page = Math.max(1, Number(this.dataset.start) || 1);
    this.zoom = Number(this.dataset.zoom) || 1;
    this.showText = this.hasAttribute("data-text");
    this.offset = Number(this.dataset.offset) || 0;
    this.version = 0;
    this.navigation = 0;
    this.searchVersion = 0;
    this.paragraphCache = new Map();
    this.inFlight = new Map();
    this.historyStack = [];
    this.findMatches = [];
    this.findIndex = -1;
    this.innerHTML = `<div class="pdf-toolbar"><form class="pdf-controls pdf-main-controls" aria-label="Controles del PDF">
      <button type="button" data-back aria-label="Página anterior">‹</button>
      <label><input type="number" inputmode="numeric" aria-label="Número de página" min="1" required disabled></label>
      <button type="submit" data-pdf-go class="sr-only" tabindex="-1" disabled>Ir</button>
      <button type="button" data-next aria-label="Página siguiente">›</button>
      <button type="button" data-history aria-label="Volver al apartado anterior" hidden>‹ p. 1</button>
      <output aria-live="polite">Cargando…</output>
      <button type="button" data-exams class="pdf-exams-toggle" aria-pressed="false" title="Preguntas de examen de este apartado" hidden>Examen<span data-exam-count></span></button>
      <button type="button" data-outline-open class="pdf-outline-open" aria-expanded="false">Índice</button>
      <span class="pdf-zoom-main" role="group" aria-label="Zoom">
        <button type="button" data-less-main aria-label="Reducir tamaño">−</button>
        <output data-zoom-label>100%</output>
        <button type="button" data-more-main aria-label="Ampliar tamaño">+</button>
      </span>
      <button type="button" data-search aria-label="Buscar en el PDF" title="Buscar en el PDF">⌕</button>
      <details class="pdf-menu"><summary aria-label="Opciones del PDF" title="Opciones del PDF">⋯</summary><div>
        <select data-outline aria-label="Índice del PDF" hidden><option value="">Índice</option></select>
        <button type="button" data-fit aria-label="Ajustar página">Ajustar página</button>
        <span class="pdf-zoom"><button type="button" data-less aria-label="Reducir tamaño">−</button>
          <button type="button" data-more aria-label="Ampliar tamaño">+</button></span>
        <button type="button" data-section hidden>Apartado</button>
        <button type="button" data-overview hidden>Repaso</button>
        <button type="button" data-text-mode>Leer texto</button>
        <button type="button" data-night aria-pressed="false">Lectura nocturna</button>
        <a class="pdf-download" data-download download aria-label="Descargar PDF" title="Descargar PDF">Descargar PDF</a>
        <button type="button" data-expand hidden>Ampliar visor</button>
      </div></details>
      <button type="button" data-close aria-label="Cerrar PDF" title="Cerrar PDF"><svg class="ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" aria-hidden="true"><path d="m6 6 12 12M18 6 6 18"/></svg></button>
    </form><section class="pdf-find" aria-label="Buscar en el PDF" hidden>
      <form class="pdf-controls" role="search">
        <input type="search" name="term" aria-label="Buscar palabra o frase en el PDF" minlength="2" maxlength="120" required>
        <button type="submit">Buscar</button>
        <button type="button" data-close-find>Cerrar</button>
      </form>
      <div class="pdf-results"><p role="status"></p><span class="pdf-find-nav"><button type="button" data-find-prev aria-label="Coincidencia anterior" disabled>‹</button><output data-find-count aria-live="polite"></output><button type="button" data-find-next aria-label="Coincidencia siguiente" disabled>›</button></span><select aria-label="Coincidencias del PDF" hidden></select></div>
    </section><div class="pdf-resume"><p role="status"></p><button type="button" class="button quiet" data-restart hidden>Ir al inicio</button></div></div><div class="pdf-paper" tabindex="0" aria-label="Página del documento. Toca para mostrar los controles"><p>Cargando PDF…</p></div>
    <aside class="pdf-outline" aria-label="Índice del PDF" hidden><header><strong>Índice</strong><button type="button" data-outline-close>Cerrar</button></header><nav></nav></aside>
    <div class="pdf-rail" role="scrollbar" aria-orientation="vertical" aria-label="Posición en el documento" tabindex="0" hidden>
      <span class="pdf-rail-thumb"></span><output class="pdf-rail-label" aria-hidden="true"></output></div>
    <aside class="pdf-exams" aria-label="Preguntas de examen de las últimas convocatorias" hidden></aside>`;
    this.paper = this.querySelector(".pdf-paper");
    this.rail = this.querySelector(".pdf-rail");
    this.thumb = this.rail.querySelector(".pdf-rail-thumb");
    this.railLabel = this.rail.querySelector(".pdf-rail-label");
    this.examPanel = this.querySelector(".pdf-exams");
    this.examButton = this.querySelector("[data-exams]");
    this.bindRail();
    this.examButton.onclick = () => this.toggleExams();
    this.historyButton = this.querySelector("[data-history]");
    this.historyButton.onclick = () => {
      const destino = this.historyStack.pop();
      if (!destino) return;
      this.updateHistoryButton();
      this.go(destino.page, destino.offset);
    };
    this.outlinePanel = this.querySelector(".pdf-outline");
    this.outlineButton = this.querySelector("[data-outline-open]");
    this.outlineButton.onclick = () => this.toggleOutline();
    this.outlinePanel.querySelector("[data-outline-close]").onclick = () => this.toggleOutline(false);
    const nightButton = this.querySelector("[data-night]");
    let noche = false;
    try { noche = localStorage.getItem("opofuente-pdf-noche-v1") === "1"; } catch { /* Solo esta sesión. */ }
    const aplicarNoche = value => {
      noche = value;
      this.toggleAttribute("data-night", value);
      nightButton.setAttribute("aria-pressed", String(value));
      try { localStorage.setItem("opofuente-pdf-noche-v1", value ? "1" : "0"); } catch { /* Solo esta sesión. */ }
    };
    if (noche) aplicarNoche(true);
    nightButton.onclick = () => { aplicarNoche(!noche); this.menu.open = false; };
    this.restart = this.querySelector("[data-restart]");
    this.restart.onclick = () => {
      this.clearResume();
      this.go(1);
      this.paper.focus({ preventScroll: true });
    };
    this.addEventListener("pdf-page", () => {
      this.renderExams();
      // El aviso deja de tener sentido al pasar de página.
      if (this.resumedPage && this.page !== this.resumedPage && document.activeElement !== this.restart) this.clearResume();
    });
    this.input = this.querySelector("input");
    this.output = this.querySelector("output");
    this.back = this.querySelector("[data-back]");
    this.next = this.querySelector("[data-next]");
    this.less = this.querySelector("[data-less]");
    this.more = this.querySelector("[data-more]");
    this.lessMain = this.querySelector("[data-less-main]");
    this.moreMain = this.querySelector("[data-more-main]");
    this.zoomLabel = this.querySelector("[data-zoom-label]");
    this.lessMain.onclick = () => this.changeZoom(-0.25);
    this.moreMain.onclick = () => this.changeZoom(0.25);
    this.outline = this.querySelector("[data-outline]");
    this.find = this.querySelector(".pdf-find");
    this.menu = this.querySelector(".pdf-menu");
    this.toolbar = this.querySelector(".pdf-toolbar");
    const download = this.querySelector("[data-download]");
    if (download) {
      const source = new URL(this.dataset.pdf, this.ownerDocument.baseURI);
      source.hash = "";
      download.href = source.href;
    }
    this.dismissMenu = event => {
      if (!this.menu.open || event.composedPath().includes(this.menu)) return;
      this.menu.open = false;
      if (event.composedPath().includes(this.paper)) this.menuDismissal = event;
    };
    this.ownerDocument.addEventListener("click", this.dismissMenu, true);
    this.querySelector("[data-search]").onclick = () => this.toggleSearch(true);
    this.querySelector("[data-text-mode]").onclick = () => { this.toggleText(); this.menu.open = false; };
    this.querySelector("form").onsubmit = event => {
      event.preventDefault();
      this.go(this.input.valueAsNumber);
    };
    this.back.onclick = () => this.go(this.page - 1);
    this.next.onclick = () => this.go(this.page + 1);
    this.less.onclick = () => this.changeZoom(-0.25);
    this.more.onclick = () => this.changeZoom(0.25);
    this.querySelector("[data-fit]").onclick = () => {
      if (!this.document || this.showText) return;
      const ratio = this.ratios[this.page] ?? this.ratios[1];
      const full = Math.min(1, (this.paper.clientHeight - 24) / ((this.paper.clientWidth - 24) * ratio));
      const alreadyFits = Math.abs(this.zoom - full) < .02;
      const anchor = alreadyFits ? this.anchorAt(0, 0) : { page: this.page, fraction: 0, x: .5 };
      this.resizePages(alreadyFits ? 1 : full, anchor);
      this.menu.open = false;
    };
    this.find.querySelector("[data-find-prev]").onclick = () => this.stepFind(-1);
    this.find.querySelector("[data-find-next]").onclick = () => this.stepFind(1);
    this.find.querySelector("[data-close-find]").onclick = () => this.toggleSearch(false);
    this.find.querySelector("form").onsubmit = event => {
      event.preventDefault();
      const term = event.currentTarget.elements.term.value;
      if (term === this.findTerm && this.findMatches.length) this.stepFind(1);
      else this.findPages(term);
    };
    this.find.querySelector("select").onchange = event => {
      if (event.currentTarget.value !== "") this.goToMatch(Number(event.currentTarget.value));
    };
    this.onkeydown = event => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "f") {
        event.preventDefault();
        this.toggleSearch(true);
      }
      if (event.key === "Escape" && !this.find.hidden) {
        event.preventDefault();
        event.stopPropagation();
        this.toggleSearch(false);
      }
      if (event.key === "Escape" && this.outlinePanel && !this.outlinePanel.hidden) {
        event.preventDefault();
        event.stopPropagation();
        this.toggleOutline(false);
        this.outlineButton.focus();
      }
      if (event.key === "Escape" && this.menu.open) {
        event.stopPropagation();
        this.menu.open = false;
        this.menu.querySelector("summary").focus();
      }
    };
    this.paper.onkeydown = event => {
      if (event.altKey || event.ctrlKey || event.metaKey || (event.key !== "PageUp" && event.key !== "PageDown")) return;
      const direction = event.key === "PageUp" ? -1 : 1;
      const max = this.paper.scrollHeight - this.paper.clientHeight;
      if (!this.showText || !this.document || this.page + direction < 1 || this.page + direction > this.document.numPages) return;
      if (direction < 0 ? this.paper.scrollTop > 1 : this.paper.scrollTop < max - 1) return;
      event.preventDefault();
      this.go(this.page + direction);
    };
    this.paper.addEventListener("scroll", () => {
      if (this.showText) this.trackText();
      const top = this.paper.scrollTop;
      if (this.manualScroll > performance.now() && Math.abs(top - (this.controlScroll ?? 0)) > 16 && !this.pinching) {
        if (top > (this.controlScroll ?? 0)) this.showControls(false);
        else this.showControls(true);
      }
      this.controlScroll = top;
      this.syncRail();
      if (!this.stack || this.pinching || this.pendingScroll) return;
      // Con el visor ya cerrado no se recalcula: se perdería la página leída.
      this.pendingScroll = requestAnimationFrame(() => { this.pendingScroll = 0; if (this.paper.clientHeight) this.visiblePages(); });
    });
    this.paper.addEventListener("touchstart", event => this.pinch(event), { passive: false });
    this.paper.addEventListener("touchmove", event => {
      if (event.touches.length === 1) this.manualScroll = performance.now() + 1500;
      this.pinch(event);
    }, { passive: false });
    this.paper.addEventListener("wheel", event => {
      if (event.ctrlKey) {
        event.preventDefault();
        this.changeZoom(event.deltaY < 0 ? 0.1 : -0.1);
        return;
      }
      this.manualScroll = performance.now() + 500;
    }, { passive: false });
    this.paper.addEventListener("click", event => {
      if (event === this.menuDismissal || event.target.closest("a,button") || getSelection()?.toString()) return;
      this.showControls(this.hasAttribute("data-controls-hidden"));
    });
    this.paper.addEventListener("keydown", event => {
      // Los enlaces y botones dibujados sobre el papel conservan su teclado.
      if (event.target === this.paper && (event.key === "Enter" || event.key === " ")) {
        event.preventDefault();
        this.showControls(true);
        this.querySelector("[data-close]").focus();
      }
    });
    for (const name of ["touchend", "touchcancel"]) this.paper.addEventListener(name, () => {
      if (!this.pinching) return;
      this.pinching = null;
      this.visiblePages(true);
    });
    this.updateControls();
    this.observer = new ResizeObserver(() => {
      this.syncRail();
      const width = this.paper.clientWidth;
      if (this.document && this.ratios && width && Math.abs(width - this.width) > 2) {
        if (this.stack) this.resizePages(this.zoom, this.anchorAt(0, 0));
        else this.renderText({ spot: this.textSpot });
      }
    });
    this.observer.observe(this.paper);
    this.open();
  }

  showControls(visible) {
    if (!visible && (!this.find.hidden || this.menu.open)) return;
    if (!visible && matchMedia("(min-width: 1060px)").matches) return;
    this.toggleAttribute("data-controls-hidden", !visible);
    this.toolbar.inert = !visible;
  }

  configure({ title, close, expand, section, overview, closeId, exams }) {
    this.setAttribute("aria-label", title);
    const closeButton = this.querySelector("[data-close]");
    if (closeId) closeButton.id = closeId;
    closeButton.onclick = close;
    if (exams) this.loadExams(exams);
    for (const [name, action] of [["expand", expand], ["section", section], ["overview", overview]]) {
      if (!action) continue;
      const control = this.querySelector(`[data-${name}]`);
      control.hidden = false;
      control.onclick = () => { this.menu.open = false; action(); };
    }
  }

  bindRail() {
    const rail = this.rail;
    let drag = null;
    const range = () => {
      const max = this.paper.scrollHeight - this.paper.clientHeight;
      const size = this.thumb.offsetHeight;
      return { max, size, travel: Math.max(1, rail.clientHeight - size) };
    };
    const move = event => {
      if (!drag) return;
      const { max, travel } = range();
      const fraction = Math.min(1, Math.max(0, (event.clientY - rail.getBoundingClientRect().top - drag.grab) / travel));
      this.paper.scrollTop = fraction * max;
      this.railLabel.textContent = this.document ? `p. ${this.page} / ${this.document.numPages}` : "";
      this.railLabel.style.top = `${fraction * travel + range().size / 2}px`;
    };
    rail.addEventListener("pointerdown", event => {
      if (event.button > 0 || !this.document) return;
      event.preventDefault();
      const { size } = range();
      const thumb = this.thumb.getBoundingClientRect();
      const onThumb = event.clientY >= thumb.top && event.clientY <= thumb.bottom;
      drag = { grab: onThumb ? event.clientY - thumb.top : size / 2 };
      rail.setPointerCapture(event.pointerId);
      rail.dataset.dragging = "";
      move(event);
    });
    rail.addEventListener("pointermove", move);
    for (const name of ["pointerup", "pointercancel", "lostpointercapture"]) rail.addEventListener(name, () => {
      drag = null;
      delete rail.dataset.dragging;
    });
    rail.addEventListener("keydown", event => {
      const step = { ArrowUp: -80, ArrowDown: 80, PageUp: -this.paper.clientHeight * .9, PageDown: this.paper.clientHeight * .9 }[event.key];
      if (step !== undefined) this.paper.scrollBy({ top: step });
      else if (event.key === "Home") this.paper.scrollTop = 0;
      else if (event.key === "End") this.paper.scrollTop = this.paper.scrollHeight;
      else return;
      event.preventDefault();
    });
  }

  syncRail() {
    const max = this.paper.scrollHeight - this.paper.clientHeight;
    const track = this.rail.clientHeight;
    const visible = Boolean(this.document) && max > 8;
    this.rail.hidden = !visible;
    if (!visible) return;
    const size = Math.min(track, Math.max(48, track * this.paper.clientHeight / this.paper.scrollHeight));
    this.thumb.style.height = `${size}px`;
    this.thumb.style.transform = `translateY(${(track - size) * Math.min(1, Math.max(0, this.paper.scrollTop / max))}px)`;
    this.rail.setAttribute("aria-valuemin", "1");
    this.rail.setAttribute("aria-valuemax", this.document.numPages);
    this.rail.setAttribute("aria-valuenow", this.page);
  }

  async loadExams(source) {
    try {
      this.examEntries = (await source()) ?? [];
    } catch {
      this.examEntries = [];
    }
    if (!this.isConnected) return;
    this.examButton.hidden = !this.examEntries.length;
    this.renderExams();
  }

  toggleExams(open = this.examPanel.hidden) {
    this.examPanel.hidden = !open;
    this.toggleAttribute("data-exams-open", open);
    this.examButton.setAttribute("aria-pressed", String(open));
    this.renderExams();
    if (open) this.examPanel.focus({ preventScroll: true });
  }

  renderExams() {
    const entries = this.examEntries;
    if (!entries?.length) return;
    const page = this.page;
    const here = entries.filter(entry => entry[0] === page);
    const count = this.examButton.querySelector("[data-exam-count]");
    count.textContent = here.length ? String(here.length) : "";
    this.examButton.toggleAttribute("data-has-exams", here.length > 0);
    if (this.examPanel.hidden) return;
    const pages = [...new Set(entries.map(entry => entry[0]))];
    const before = pages.filter(number => number < page).at(-1);
    const after = pages.find(number => number > page);
    const escape = value => String(value).replace(/[&<>"]/g, character => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[character]);
    this.examPanel.tabIndex = -1;
    this.examPanel.innerHTML = `<header><strong>En examen · p. ${page}</strong>
      <span><button type="button" data-exam-page="${before ?? ""}" aria-label="Página anterior con preguntas de examen" ${before ? "" : "disabled"}>‹</button>
      <button type="button" data-exam-page="${after ?? ""}" aria-label="Página siguiente con preguntas de examen" ${after ? "" : "disabled"}>›</button></span></header>
      ${here.length ? `<ul>${here.map(([, label, stem, answer]) => `<li><span class="exam-tag">${escape(label)}</span>
        <p>${escape(stem)}</p><p class="exam-answer"><b>Resp.</b> ${escape(answer)}</p></li>`).join("")}</ul>`
        : `<p class="exam-empty">Sin preguntas de las últimas convocatorias en esta página.${before || after ? " Usa ‹ y › para ir a la página anterior o siguiente que sí las tiene." : ""}</p>`}`;
    for (const control of this.examPanel.querySelectorAll("[data-exam-page]")) {
      control.onclick = () => this.go(Number(control.dataset.examPage));
    }
  }

  disconnectedCallback() {
    this.ownerDocument.removeEventListener("click", this.dismissMenu, true);
    this.version++;
    this.searchVersion++;
    this.observer?.disconnect();
    this.cancelCanvas();
    clearTimeout(this.zoomTimer);
    cancelAnimationFrame(this.pendingScroll);
    this.pendingScroll = 0;
    if (this.pdfEntry) { releaseEntry(this.pdfEntry); this.pdfEntry = null; }
    this.loading = undefined;
    this.document = undefined;
    this.ratios = undefined;
  }

  async open() {
    try {
      const pdf = await loadLibrary();
      if (!this.isConnected) return;
      const { entry, url, older = this.hasAttribute("data-older") } = await currentOrSaved(address => acquireDocument(address, pdf),
        this.dataset.pdf, this.dataset.fallback);
      if (!this.isConnected) { releaseEntry(entry); return; }
      if (older) this.useSavedCopy(url);
      this.pdfEntry = entry;
      this.loading = entry.loading;
      this.document = entry.doc;
      this.input.disabled = this.querySelector("[data-pdf-go]").disabled = false;
      this.input.max = this.document.numPages;
      const first = await this.document.getPage(1);
      const view = first.getViewport({ scale: 1 });
      if (!this.isConnected) return;
      this.ratios = entry.ratios ??= { 1: view.height / view.width };
      // La posición guardada puede ser de una edición más larga.
      this.page = Math.min(this.page, this.document.numPages);
      this.switchLayout(this.initialPosition);
      if (this.hasAttribute("data-resume")) this.announceResume();
      if (older) this.querySelector(".pdf-resume p").textContent =
        "Sin acceso a la edición actual: es tu copia descargada, de una edición anterior.";
      this.loadOutline().catch(() => {});
    } catch {
      if (!this.isConnected) return;
      this.output.textContent = "PDF no disponible";
      this.paper.innerHTML = `<p>El lector no pudo abrir la página ${this.page}.</p>
        <button type="button" class="button" data-pdf-original>Abrir el PDF original</button>`;
      const button = this.paper.querySelector("[data-pdf-original]");
      button.onclick = async () => {
        button.disabled = true;
        try {
          const response = await fetch(this.dataset.pdf);
          if (!response.ok) throw Error();
          const file = URL.createObjectURL(await response.blob());
          const link = document.createElement("a");
          link.href = `${file}#page=${this.page}`;
          link.textContent = `Ver documento · página ${this.page}`;
          link.target = "_blank";
          link.rel = "noopener";
          button.replaceWith(link);
          link.focus();
          setTimeout(() => URL.revokeObjectURL(file), 120000);
        } catch {
          button.disabled = false;
          button.textContent = "Reintentar abrir el PDF";
          this.output.textContent = "El PDF no se pudo cargar";
        }
      };
    }
  }

  // El índice de texto y los enlaces eran de la edición que no ha llegado.
  useSavedCopy(url) {
    this.dataset.pdf = url;
    delete this.dataset.textIndex;
    const download = this.querySelector("[data-download]");
    if (download) download.href = new URL(url.split("#")[0], this.ownerDocument.baseURI).href;
  }

  // La región de estado ya está en el documento: el texto nuevo se anuncia.
  announceResume() {
    this.resumedPage = this.page;
    this.querySelector(".pdf-resume p").textContent = `Continúas en la p. ${this.page}`;
    this.restart.hidden = false;
  }

  clearResume() {
    this.resumedPage = 0;
    this.querySelector(".pdf-resume p").textContent = "";
    this.restart.hidden = true;
  }

  go(number, offset = 0) {
    if (!Number.isInteger(number)) return;
    this.navigation++;
    this.page = Math.max(1, Math.min(this.document?.numPages ?? number, number));
    this.offset = offset;
    if (this.stack) {
      this.jump(this.page, this.offset);
      this.visiblePages(true);
      this.dispatchEvent(new Event("pdf-page"));
    } else if (this.document) this.renderText();
  }

  pushHistory() {
    (this.historyStack ??= []).push({ page: this.page, offset: this.offset });
    if (this.historyStack.length > 20) this.historyStack.shift();
    this.updateHistoryButton();
  }

  updateHistoryButton() {
    if (!this.historyButton) return;
    const destino = this.historyStack?.at(-1);
    this.historyButton.hidden = !destino;
    if (destino) this.historyButton.textContent = `‹ p. ${destino.page}`;
  }

  toggleOutline(open = this.outlinePanel.hidden) {
    this.outlinePanel.hidden = !open;
    this.outlineButton.setAttribute("aria-expanded", String(open));
    if (open) this.outlinePanel.querySelector("[data-outline-close]")?.focus({ preventScroll: true });
  }

  updateFindNav() {
    const prev = this.find.querySelector("[data-find-prev]");
    const next = this.find.querySelector("[data-find-next]");
    const count = this.find.querySelector("[data-find-count]");
    const total = this.findMatches.length;
    prev.disabled = next.disabled = !total;
    count.textContent = total ? `${this.findIndex < 0 ? "–" : this.findIndex + 1} / ${total}` : "";
  }

  // Tras buscar no hay coincidencia activa: «Siguiente» va a la primera y
  // «Anterior» a la última.
  stepFind(direction) {
    this.goToMatch(this.findIndex < 0 ? (direction > 0 ? 0 : -1) : this.findIndex + direction);
  }

  // Única vía de salto: desplegable, botones ‹ › y Enter.
  goToMatch(index) {
    const total = this.findMatches.length;
    if (!total) return;
    this.findIndex = ((index % total) + total) % total;
    const item = this.findMatches[this.findIndex];
    this.find.querySelector("select").value = String(this.findIndex);
    this.updateFindNav();
    this.pushHistory();
    if (!item.pending) {
      this.setHit(item.page, item.offset);
      this.go(item.page, item.offset);
      return;
    }
    // El índice de texto solo da la página: se localiza el párrafo al llegar.
    this.setHit(null, null);
    this.go(item.page, 0);
    const navigation = this.navigation;
    this.locateHit(item).then(offset => {
      item.offset = offset;
      item.pending = false;
      if (!this.isConnected || navigation !== this.navigation || this.findMatches[this.findIndex] !== item) return;
      this.setHit(item.page, offset);
      this.go(item.page, offset);
    });
  }

  async loadOutline() {
    const entries = await this.document.getOutline();
    if (!entries?.length || !this.isConnected) return;
    const destinations = [];
    const panelEntries = [];
    const add = (items, depth) => {
      for (const item of items) {
        if (item.dest) {
          const option = document.createElement("option");
          option.value = destinations.push(item.dest) - 1;
          option.textContent = "— ".repeat(Math.min(depth, 2)) + item.title;
          this.outline.append(option);
          panelEntries.push({ title: item.title, depth, dest: item.dest });
        }
        if (item.items?.length) add(item.items, depth + 1);
      }
    };
    add(entries, 0);
    this.outline.hidden = !destinations.length;
    const nav = this.outlinePanel?.querySelector("nav");
    if (nav) {
      nav.replaceChildren(...panelEntries.map(entry => {
        const btn = document.createElement("button");
        btn.type = "button";
        btn.textContent = entry.title;
        btn.style.paddingInlineStart = `${10 + Math.min(entry.depth, 3) * 14}px`;
        btn.onclick = () => { this.toggleOutline(false); this.menu.open = false; this.goToDestination(entry.dest); };
        return btn;
      }));
      if (this.outlineButton) this.outlineButton.hidden = !panelEntries.length;
    }
    this.outline.onchange = async () => {
      if (this.outline.value === "") return;
      const selected = destinations[this.outline.value];
      this.outline.value = "";
      this.menu.open = false;
      await this.goToDestination(selected);
    };
  }

  async goToDestination(selected) {
    if (!selected || !this.document) return false;
    const navigation = ++this.navigation;
    try {
      const destination = typeof selected === "string"
        ? await this.document.getDestination(selected) : Array.isArray(selected) ? selected : null;
      if (!destination) return false;
      const [reference, view, leftOrTop, top] = destination;
      const index = Number.isInteger(reference) ? reference : await this.document.getPageIndex(reference);
      const page = await this.document.getPage(index + 1);
      if (navigation !== this.navigation || !this.isConnected) return false;
      const name = view?.name;
      const y = name === "XYZ" ? top : name === "FitH" || name === "FitBH" ? leftOrTop : null;
      const offset = Number.isFinite(y)
        ? Math.max(0, Math.min(1, (page.view[3] - y) / (page.view[3] - page.view[1]))) : 0;
      this.pushHistory();
      this.go(index + 1, offset);
      return true;
    } catch {
      if (this.isConnected && navigation === this.navigation) this.output.textContent = "Apartado no disponible";
      return false;
    }
  }

  // Enlaces internos y externos dibujados sobre la pagina: el indice del PDF
  // (y cualquier referencia cruzada) es clicable dentro del visor web.
  async addLinkLayer(page, view, holder, number) {
    let annotations = [];
    try { annotations = await page.getAnnotations({ intent: ["display"] }); } catch { return; }
    const links = annotations.filter(annotation => annotation.subtype === "Link" &&
      (annotation.dest || annotation.url || annotation.unsafeUrl || annotation.action?.dest));
    if (!links.length) return;
    const layer = document.createElement("div");
    layer.className = "pdf-links";
    const [a, b, c, d, e, f] = view.transform;
    for (const annotation of links) {
      const rect = annotation.rect;
      if (!Array.isArray(rect)) continue;
      const points = [[rect[0], rect[1]], [rect[2], rect[1]], [rect[0], rect[3]], [rect[2], rect[3]]]
        .map(([x, y]) => [a * x + c * y + e, b * x + d * y + f]);
      const xs = points.map(point => point[0]), ys = points.map(point => point[1]);
      const left = Math.min(...xs), top = Math.min(...ys);
      const width = Math.max(...xs) - left, height = Math.max(...ys) - top;
      if (width < 2 || height < 2) continue;
      const raw = annotation.url || annotation.unsafeUrl;
      const external = raw ? safeExternalUrl(raw) : null;
      // Un enlace externo con protocolo no admitido no se crea.
      if (raw && !external) continue;
      const dest = annotation.dest ?? annotation.action?.dest;
      const node = document.createElement(external ? "a" : "button");
      if (external) {
        node.href = external;
        node.target = "_blank";
        node.rel = "noopener";
        node.title = "Abrir enlace externo";
      } else {
        node.type = "button";
        const text = (annotation.overlaidText || annotation.contentsObj?.str || "").replace(/\s+/g, " ").trim();
        node.title = text ? `Ir a: ${text}` : "Ir al apartado enlazado en el PDF";
        node.setAttribute("aria-label", text ? `Ir a: ${text} (enlace de la página ${number})`
          : `Ir al apartado enlazado de la página ${number}`);
        node.onclick = event => {
          event.preventDefault();
          event.stopPropagation();
          if (dest) this.goToDestination(dest);
        };
      }
      node.className = "pdf-link";
      node.style.left = `${left / view.width * 100}%`;
      node.style.top = `${top / view.height * 100}%`;
      node.style.width = `${width / view.width * 100}%`;
      node.style.height = `${height / view.height * 100}%`;
      layer.append(node);
    }
    if (layer.children.length) holder.append(layer);
  }

  readingPosition() {
    // Oculto no hay medidas: se conservan la página y la fracción ya seguidas.
    const anchor = this.stack && this.paper.clientHeight && this.anchorAt(0, 0);
    const spot = this.showText ? this.textPlace() : null;
    return { page: this.page, offset: spot?.offset ?? this.offset, zoom: this.zoom, text: this.showText,
      ...(anchor && { anchor }), ...(spot && { spot }) };
  }

  // «Leer texto»: primer párrafo a la vista y fracción suya ya pasada. Sin
  // desplazamiento desde la última vez se reutiliza, para no acumular deriva.
  textPlace() {
    const reading = this.paper?.querySelector(".pdf-reflow");
    if (!reading || Number(reading.dataset.page) !== this.page) return null;
    const last = this.textSpot;
    // Visor ya oculto (diálogo cerrado): no hay medidas; vale lo último leído.
    if (!this.paper.clientHeight) return last?.page === this.page ? last : null;
    const top = this.paper.scrollTop;
    if (last?.page === this.page && Math.abs(last.top - top) < 1) return last;
    if (top <= 1) return { page: this.page, index: 0, fraction: 0, offset: 0, top };
    const edge = this.paper.getBoundingClientRect().top;
    const blocks = [...reading.children];
    let index = blocks.findIndex(block => block.getBoundingClientRect().bottom > edge + 1);
    if (index < 0) index = blocks.length - 1;
    const box = blocks[index].getBoundingClientRect();
    return { page: this.page, index, fraction: Math.min(1, (edge - box.top) / (box.height || 1)),
      offset: Number(blocks[index].dataset.offset), top };
  }

  trackText() {
    // Con el ancho ya cambiado y sin repintar, el párrafo visible no es el leído.
    if (Math.abs(this.paper.clientWidth - this.width) > 2) return;
    const spot = this.textPlace();
    if (!spot) return;
    this.textSpot = spot;
    this.offset = spot.offset;
  }

  restorePosition(position) {
    if (!position) return;
    this.navigation++;
    this.page = position.page;
    this.offset = position.offset;
    this.zoom = position.zoom;
    this.showText = position.text;
    if (this.document && this.ratios) this.switchLayout(position);
    else this.initialPosition = position;
  }

  changeZoom(delta) {
    if (!this.document) return;
    const zoom = Math.min(3, Math.max(.3, this.zoom + delta));
    if (this.stack) {
      const y = this.paper.clientHeight / 2;
      this.resizePages(zoom, this.anchorAt(this.paper.clientWidth / 2, y), undefined, y, false);
      clearTimeout(this.zoomTimer);
      this.zoomTimer = setTimeout(() => { if (this.stack && this.isConnected) this.visiblePages(true); }, 120);
    } else {
      const spot = this.textPlace();
      this.zoom = Math.max(.8, zoom);
      this.renderText({ spot });
    }
  }

  toggleSearch(open = this.find.hidden) {
    if (open && this.find.hidden) this.findFocus = document.activeElement;
    this.find.hidden = !open;
    this.querySelector(".pdf-main-controls").hidden = open;
    if (open) this.showControls(true);
    if (open) this.find.querySelector("input").focus();
    else {
      this.searchVersion++;
      (this.findFocus?.isConnected ? this.findFocus : this.paper).focus({ preventScroll: true });
      if (this.find.querySelector("[role=status]").textContent === "Buscando…") {
        this.find.querySelector("[role=status]").textContent = "";
      }
    }
    return open;
  }

  paragraphs(page) {
    if (!this.paragraphCache.has(page.pageNumber)) {
      this.paragraphCache.set(page.pageNumber, pageParagraphs(page).catch(() => []));
    }
    return this.paragraphCache.get(page.pageNumber);
  }

  setHit(page, offset) {
    this.hitPage = page;
    this.hitOffset = offset;
    this.stack?.querySelectorAll(".pdf-hit").forEach(el => el.remove());
    if (!this.stack || !Number.isInteger(page) || typeof offset !== "number") return;
    const holder = this.stack.children[page - 1];
    if (holder?.querySelector("canvas")) this.addHitMark(holder, page);
  }

  addHitMark(holder, number) {
    holder.querySelectorAll(".pdf-hit").forEach(el => el.remove());
    if (this.hitPage !== number || typeof this.hitOffset !== "number") return;
    const mark = document.createElement("div");
    mark.className = "pdf-hit";
    mark.setAttribute("aria-hidden", "true");
    mark.style.top = `${Math.max(0, Math.min(96, this.hitOffset * 100))}%`;
    holder.append(mark);
  }

  async locateHit(item) {
    try {
      const page = await this.document.getPage(item.page);
      const paragraphs = await this.paragraphs(page);
      const needle = textKey(item.term || "");
      const found = paragraphs.find(p => findIn(textKey(p.text), needle) >= 0);
      return found?.offset ?? 0;
    } catch {
      return 0;
    }
  }

  async findPages(value) {
    const query = textKey(value);
    const revision = ++this.searchVersion;
    const stale = () => !this.isConnected || revision !== this.searchVersion;
    const output = this.find.querySelector("[role=status]");
    const results = this.find.querySelector("select");
    results.hidden = true;
    results.replaceChildren(new Option("Ir a una coincidencia", ""));
    this.setHit(null, null);
    this.findTerm = value;
    this.findMatches = [];
    this.findIndex = -1;
    this.updateFindNav();
    if (!this.document || query.length < 2) {
      output.textContent = this.document ? "Escribe dos caracteres como mínimo." : "El PDF todavía se está abriendo.";
      return;
    }
    output.textContent = "Buscando…";
    const pdf = this.document;
    let found = 0;
    try {
      if (this.dataset.textIndex) {
        try {
          const response = await fetch(this.dataset.textIndex);
          if (stale()) return;
          if (response.ok) {
            const indice = await response.json();
            if (stale()) return;
            if (Array.isArray(indice?.pages) && indice.pages.length === pdf.numPages) {
              const rapidos = [];
              for (let i = 0; i < indice.pages.length && rapidos.length < 30; i++) {
                const texto = indice.pages[i] || "";
                const pos = findIn(texto, query);
                if (pos >= 0) rapidos.push({ page: i + 1, texto, pos });
              }
              for (const hit of rapidos) {
                const start = Math.max(0, hit.pos - 24);
                const excerpt = (start ? "…" : "") + hit.texto.slice(start, start + 100);
                results.append(new Option(`p. ${hit.page} · ${excerpt}`, this.findMatches.length));
                this.findMatches.push({ page: hit.page, offset: 0, pending: true, term: value });
                results.hidden = false;
                found++;
              }
              output.textContent = found === 30 ? "Primeras 30 páginas con coincidencia." : found === 1
                ? "Una página con coincidencia." : found ? `${found} páginas con coincidencias.` : "Sin coincidencias en el texto del PDF.";
              this.updateFindNav();
              return;
            }
          }
        } catch { /* Sin índice: se usa la búsqueda página a página. */ }
        if (stale()) return;
      }
      const hits = [];
      let next = 1;
      const worker = async () => {
        while (next <= pdf.numPages && hits.length < 30) {
          const number = next++;
          if (stale()) return;
          const page = await pdf.getPage(number);
          if (stale()) return;
          const paragraphs = await this.paragraphs(page);
          if (stale()) return;
          const match = paragraphs.find(paragraph => findIn(textKey(paragraph.text), query) >= 0);
          if (match) hits.push({ page: number, match });
        }
      };
      await Promise.all(Array.from({ length: 4 }, () => worker()));
      if (stale()) return;
      hits.sort((a, b) => a.page - b.page);
      for (const { page: number, match } of hits.slice(0, 30)) {
        const text = joinBroken(match.text);
        const start = Math.max(0, findIn(searchKey(text), query) - 24);
        const excerpt = (start ? "…" : "") + text.slice(start, start + 100);
        results.append(new Option(`p. ${number} · ${excerpt}`, this.findMatches.length));
        this.findMatches.push({ page: number, offset: match.offset });
        results.hidden = false;
        found++;
      }
      output.textContent = found === 30 ? "Primeras 30 páginas con coincidencia." : found === 1
        ? "Una página con coincidencia." : found ? `${found} páginas con coincidencias.` : "Sin coincidencias en el texto del PDF.";
      this.updateFindNav();
    } catch {
      if (this.isConnected && revision === this.searchVersion) output.textContent = "No se pudo terminar la búsqueda.";
    }
  }
  toggleText() {
    const position = this.readingPosition();
    this.showText = !this.showText;
    // El ancla de la página continua puede ser el final de la página anterior.
    const { page, anchor, offset, spot } = position;
    if (this.document) this.switchLayout({ page, spot, offset: anchor ? anchor.page === page ? anchor.fraction : 0 : offset });
    return this.showText;
  }

  updateControls() {
    const total = this.document?.numPages;
    this.back.disabled = !total || this.page <= 1;
    this.next.disabled = !total || this.page >= total;
    const minZoom = this.showText ? .8 : .3;
    this.less.disabled = !total || this.zoom <= minZoom;
    this.more.disabled = !total || this.zoom >= 3;
    this.lessMain.disabled = this.less.disabled;
    this.moreMain.disabled = this.more.disabled;
    if (this.zoomLabel) this.zoomLabel.textContent = `${Math.round(this.zoom * 100)}%`;
    this.updateHistoryButton();
    this.querySelector("[data-fit]").hidden = this.showText;
    this.querySelector("[data-text-mode]").textContent = this.showText ? "Ver página" : "Leer texto";
    if (total) {
      if (document.activeElement !== this.input) this.input.value = this.page;
      this.output.textContent = `/ ${total}`;
    }
    this.syncRail();
  }

  switchLayout(position) {
    this.version++;
    this.cancelCanvas();
    this.stack = null;
    this.paper.classList.toggle("continuous-pdf", !this.showText);
    if (this.showText) { this.renderText(position); return; }
    this.stack = document.createElement("div");
    this.stack.className = "pdf-stack";
    this.stack.style.setProperty("--pdf-ratio", this.ratios[1]);
    for (let number = 1; number <= this.document.numPages; number++) {
      const holder = document.createElement("figure");
      holder.dataset.pdfPage = number;
      if (this.ratios[number]) holder.style.setProperty("--pdf-ratio", this.ratios[number]);
      this.stack.append(holder);
    }
    this.paper.replaceChildren(this.stack);
    const anchor = position?.anchor ?? { page: position?.page ?? this.page, fraction: position?.offset ?? this.offset, x: .5 };
    anchor.page = Math.min(anchor.page, this.document.numPages);
    this.resizePages(this.zoom, anchor);
  }

  anchorAt(x, y) {
    if (!this.stack) return null;
    const top = this.paper.scrollTop + y;
    // La cuadrícula acumula alturas y separaciones, incluso tras el zoom.
    const pages = this.stack.children;
    let low = 0, high = pages.length;
    while (low + 1 < high) {
      const mid = Math.floor((low + high) / 2);
      if (pages[mid].offsetTop <= top) low = mid;
      else high = mid;
    }
    const holder = pages[low];
    const first = this.stack.firstElementChild;
    const centered = x === 0;
    return { page: low + 1, fraction: Math.min(1, Math.max(0, (top - holder.offsetTop) / holder.clientHeight)),
      x: centered ? (this.paper.scrollLeft + this.paper.clientWidth / 2 - this.stack.offsetLeft) / first.clientWidth :
        (this.paper.scrollLeft + x - this.stack.offsetLeft) / first.clientWidth };
  }

  resizePages(zoom, anchor, x = this.paper.clientWidth / 2, y = 0, render = true) {
    this.zoom = zoom;
    this.width = this.paper.clientWidth;
    const width = Math.max(100, (this.width - 24) * this.zoom);
    this.stack.style.setProperty("--pdf-page-width", `${width}px`);
    this.jump(anchor.page, anchor.fraction, y);
    this.paper.scrollLeft = this.stack.offsetLeft + anchor.x * width - x;
    if (render) this.visiblePages(true);
  }

  jump(page, fraction, y = 0) {
    const holder = this.stack.children[page - 1];
    this.paper.scrollTop = holder.offsetTop + fraction * holder.clientHeight - y;
  }

  pinch(event) {
    if (!this.stack || event.touches.length !== 2) return;
    if (event.cancelable) event.preventDefault();
    const [first, second] = event.touches;
    const rect = this.paper.getBoundingClientRect();
    const x = (first.clientX + second.clientX) / 2 - rect.left;
    const y = (first.clientY + second.clientY) / 2 - rect.top;
    const distance = Math.hypot(first.clientX - second.clientX, first.clientY - second.clientY);
    if (!this.pinching) {
      this.pinching = { distance: Math.max(distance, 1), zoom: this.zoom, anchor: this.anchorAt(x, y) };
      return;
    }
    const zoom = Math.min(3, Math.max(.3, this.pinching.zoom * distance / this.pinching.distance));
    this.resizePages(zoom, this.pinching.anchor, x, y, false);
  }

  cancelCanvas() {
    for (const state of this.inFlight.values()) state.task?.cancel();
    this.inFlight.clear();
  }

  visiblePages(sharp = false) {
    if (!this.stack || !this.isConnected) return;
    const first = this.anchorAt(0, 0);
    const last = this.anchorAt(0, this.paper.clientHeight);
    const page = this.anchorAt(0, Math.min(50, this.paper.clientHeight / 4)).page;
    const changed = page !== Number(this.dataset.currentPage);
    this.page = page;
    this.offset = page === first.page ? first.fraction : 0;
    this.dataset.currentPage = page;
    this.updateControls();
    if (changed) this.dispatchEvent(new Event("pdf-page"));
    const keep = new Set();
    for (let n = Math.max(1, first.page - 1); n <= Math.min(this.document.numPages, last.page + 1); n++) keep.add(n);
    for (const n of this.rendered ?? []) if (!keep.has(n)) {
      const holder = this.stack.children[n - 1];
      if (!holder) continue;
      for (const canvas of holder.querySelectorAll("canvas")) { canvas.width = 0; canvas.height = 0; }
      holder.replaceChildren();
    }
    for (const [n, state] of this.inFlight) if (!keep.has(n) || (sharp && state.zoom !== this.zoom)) {
      state.task?.cancel();
      this.inFlight.delete(n);
    }
    this.rendered = keep;
    const visibles = [];
    for (let n = Math.max(1, first.page); n <= Math.min(this.document.numPages, last.page); n++) {
      if (keep.has(n) && n !== page) visibles.push(n);
    }
    const vecinas = [...keep].filter(n => n !== page && !visibles.includes(n))
      .sort((a, b) => Math.abs(a - page) - Math.abs(b - page));
    for (const n of [page, ...visibles, ...vecinas]) if (keep.has(n)) this.drawPage(n);
  }

  async drawPage(number) {
    const holder = this.stack.children[number - 1], zoom = this.zoom;
    const width = holder.clientWidth;
    // Una página fallida espera a «Reintentar» (o a salir de la zona visible).
    if (this.inFlight.has(number) || holder.querySelector("[data-retry]") ||
        holder.querySelector("canvas")?.dataset.width === String(width)) return;
    const state = { zoom };
    this.inFlight.set(number, state);
    try {
      const page = await this.document.getPage(number);
      if (this.inFlight.get(number) !== state) return;
      const original = page.getViewport({ scale: 1 });
      // Solo pedimos las páginas cercanas. Al medir una por primera vez,
      // conservamos el punto de lectura aunque cambie la página anterior.
      const ratio = original.height / original.width;
      if ((this.ratios[number] ?? this.ratios[1]) !== ratio) {
        const anchor = this.anchorAt(0, 0);
        this.ratios[number] = ratio;
        holder.style.setProperty("--pdf-ratio", ratio);
        this.jump(anchor.page, anchor.fraction);
        this.visiblePages();
        if (this.inFlight.get(number) !== state) return;
      }
      const view = page.getViewport({ scale: width / original.width });
      const scale = Math.min(devicePixelRatio || 1, 2, Math.sqrt(4200000 / (view.width * view.height)));
      const canvas = document.createElement("canvas");
      canvas.width = Math.ceil(view.width * scale);
      canvas.height = Math.ceil(view.height * scale);
      canvas.dataset.width = width;
      canvas.setAttribute("aria-label", `Página ${number}`);
      state.task = page.render({ canvas, viewport: view, transform: [scale, 0, 0, scale, 0, 0] });
      await state.task.promise;
      if (this.inFlight.get(number) === state) {
        holder.replaceChildren(canvas);
        this.addLinkLayer(page, view, holder, number);
        this.addHitMark(holder, number);
        try { page.cleanup(); } catch { /* Recursos ya liberados. */ }
      }
    } catch (error) {
      if (error.name !== "RenderingCancelledException" && this.inFlight.get(number) === state) {
        const message = document.createElement("p");
        message.textContent = `No se pudo mostrar la página ${number}.`;
        const retry = document.createElement("button");
        retry.type = "button";
        retry.className = "button";
        retry.dataset.retry = "";
        retry.textContent = "Reintentar";
        retry.onclick = () => {
          holder.replaceChildren();
          this.paper.focus({ preventScroll: true });
          this.drawPage(number);
        };
        holder.replaceChildren(message, retry);
      }
    } finally {
      if (this.inFlight.get(number) === state) this.inFlight.delete(number);
    }
  }

  async renderText(position) {
    this.updateControls();
    const version = ++this.version, pageNumber = this.page;
    this.width = this.paper.clientWidth;
    try {
      const page = await this.document.getPage(pageNumber);
      const paragraphs = await this.paragraphs(page);
      if (this.version !== version || !this.isConnected) return;
      if (paragraphs.map(paragraph => paragraph.text).join(" ").length < 40) {
        this.showText = false;
        this.switchLayout();
        return;
      }
      const reading = document.createElement("div");
      reading.className = "pdf-reflow";
      reading.style.fontSize = `${this.zoom}rem`;
      let target;
      reading.dataset.page = pageNumber;
      for (const paragraph of paragraphs) {
        const p = document.createElement("p");
        p.textContent = paragraph.text;
        p.dataset.offset = paragraph.offset;
        reading.append(p);
        if (paragraph.offset <= this.offset + .005) target = p;
      }
      this.dataset.currentPage = this.page;
      this.paper.replaceChildren(reading);
      const spot = position?.spot?.page === pageNumber ? position.spot : null;
      const kept = spot && reading.children[spot.index];
      if (kept && (spot.index || spot.fraction)) {
        const box = kept.getBoundingClientRect();
        this.paper.scrollTop += box.top - this.paper.getBoundingClientRect().top + spot.fraction * box.height;
      } else if (!kept && target) {
        this.paper.scrollTop += target.getBoundingClientRect().top - this.paper.getBoundingClientRect().top;
      } else this.paper.scrollTop = 0;
      // replaceChildren conserva el desplazamiento anterior: se parte de él y se corrige.
      this.textSpot = kept ? { ...spot, top: this.paper.scrollTop } : null;
      if (kept) this.offset = spot.offset;
      this.dispatchEvent(new Event("pdf-page"));
    } catch {
      if (this.version === version && this.isConnected) {
        this.showText = false;
        this.switchLayout();
      }
    }
  }

}

customElements.define("study-pdf", StudyPdf);
