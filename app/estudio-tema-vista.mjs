import * as progress from "./estudio-progreso.mjs";
import { guidedQuestions, sampleGuided, guidedAttemptKey, makeGuidedAttempt,
  sectionReadingHtml, routeNodeState, percentOf, weakestGroup, termPattern, siguientePaso,
  esGlosarioDenso, fuenteLegible, claveTermino, desarrolloEntreParentesisCercano, debeReiniciarGlosario,
  grupoApartado, etiquetaGrupoApartado, esNegritaLarga, plegarBusqueda, rangosBusqueda, destinoBusqueda,
  dominioFuente, esTituloTemaRepetido, readingAnchor, anchorDelta } from "./estudio-tema.mjs";
import { searchKey, glossaryLookup } from "./estudio-orientacion.mjs";
import { questionKey } from "./estudio-recorrido.mjs";

// La hoja de estilos de esta vista la carga este módulo (el shell es de U2a):
// se añade una sola vez al <head> y se retira igual de fácil si U2a la enlaza.
if (typeof document !== "undefined" && !document.querySelector('link[data-gt-css="estudio-tema"]')) {
  const sheet = document.createElement("link");
  sheet.rel = "stylesheet"; sheet.dataset.gtCss = "estudio-tema";
  sheet.href = new URL("./estudio-tema.css", import.meta.url).href;
  document.head.appendChild(sheet);
}

export function createGuidedView({ main, render, directory, loadPack, packAvailable, esc, inline, reading,
  questionPrompt, questionOptions, answerVerdict, proposalNote, usableForStudy, whyNot, questionCode, questionSource, figureMarkup, openPdf, pdfAvailable, notify, refreshCards, summaryOf = () => null, getProgram = null, setProgram = null, practiceTopic = null, goView = null, offline = null, topicOffline = null, saveTopic = null }) {
  const formatScore = new Intl.NumberFormat("es-ES", { maximumFractionDigits: 1 });
  const date = new Intl.DateTimeFormat("es-ES", { dateStyle: "medium", timeStyle: "short" });
  const icoCheck = '<svg class="ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m5 12 4 4L19 6"/></svg>';
  const icoCross = '<svg class="ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m6 6 12 12M18 6 6 18"/></svg>';
  // Programas registrados (indice.json → programs; reserva si el índice es viejo).
  // Se resuelve en cada render: la vista se crea antes de que cargue el índice.
  const programList = () => {
    const registered = (typeof directory === "function" ? directory() : directory)?.programs;
    return registered?.length ? registered.map(p => [p.id, p.short ?? p.id])
      : [["tai-2026", "TAI"], ["cyl-soporte-2026", "Soporte Informático CyL"]];
  };
  let version = 0, observer = null, scrollTimer, program = getProgram?.() || "tai-2026";

  // Señal de sesión (contrato U4) y modo Enfoque. B pone lectura/enfoque en
  // sus vistas y retira la señal al salir; la preferencia vive en
  // sessionStorage y solo dura la sesión de pestaña.
  const ENFOQUE_KEY = "opofuente-enfoque-v1";
  let lecturaActual = null, enfoqueCtx = null, barTimer = 0, avisoEnfoque = false;
  const enfoqueActivo = () => { try { return sessionStorage.getItem(ENFOQUE_KEY) === "1"; } catch { return false; } };
  const guardarEnfoque = on => { try { on ? sessionStorage.setItem(ENFOQUE_KEY, "1") : sessionStorage.removeItem(ENFOQUE_KEY); } catch {} };
  function setSesion(valor) {
    if (valor) document.body.dataset.sesion = valor;
    else delete document.body.dataset.sesion;
  }
  function mostrarBarraEnfoque(conPista) {
    const bar = enfoqueCtx?.host.querySelector(".gt-enfoque-bar");
    if (!bar) return;
    bar.classList.toggle("con-pista", Boolean(conPista));
    bar.classList.add("visible");
    clearTimeout(barTimer);
    barTimer = setTimeout(() => { if (!bar.contains(document.activeElement)) bar.classList.remove("visible"); }, 3800);
  }
  function entrarEnfoque(host, article) {
    if (!host || !article) return;
    enfoqueCtx = { host, article };
    host.classList.add("gt-enfoque");
    guardarEnfoque(true);
    setSesion("enfoque");
    mostrarBarraEnfoque(!avisoEnfoque);
    avisoEnfoque = true;
  }
  function salirEnfoque() {
    if (!enfoqueCtx) return;
    const { host } = enfoqueCtx;
    enfoqueCtx = null;
    host.classList.remove("gt-enfoque");
    host.querySelector(".gt-enfoque-bar")?.classList.remove("visible");
    guardarEnfoque(false);
    setSesion("lectura");
  }
  // Escape cierra en pila (U8, ember 8); Atrás lo resuelve estudio-atras.mjs.
  document.addEventListener("keydown", event => {
    if (event.key !== "Escape") return;
    // Con el PDF u otro diálogo abierto, Escape es suyo: el buscador sigue.
    if (busqueda) { if (!document.querySelector("dialog[open]")) cerrarBuscador(); return; }
    // La hoja de glosario (fija, fuera del flujo) se cierra con Escape también
    // fuera de Enfoque; en Enfoque se cierra antes que ninguna otra ayuda.
    const cerrarGloss = document.querySelector(".gt-gloss > button");
    if (cerrarGloss && (!enfoqueCtx || enfoqueCtx.article.contains(cerrarGloss))) { cerrarGloss.click(); return; }
    if (!enfoqueCtx) return;
    const { article } = enfoqueCtx;
    const ayuda = article.querySelector("details.gt-revelar[open]");
    if (ayuda) { ayuda.open = false; return; }
    salirEnfoque();
  });

  // Altura real de la barra local fija (stickybar de lectura/pregunta),
  // medida en el DOM en cada uso: fija el scroll-margin-top de los destinos
  // al enfocarlos (U6-G2, consenso ember 1) en vez de un valor fijo en CSS.
  function medirBarraLocal(host) {
    const bar = host?.querySelector(".stickybar");
    const alto = bar ? Math.ceil(bar.getBoundingClientRect().height) : 0;
    return alto + 12;
  }
  function fijarScrollMargin(host, destino) {
    if (!host || !destino) return 0;
    const offset = medirBarraLocal(host);
    destino.style.scrollMarginTop = `${offset}px`;
    host.style.setProperty("--gt-bar-offset", `${offset}px`);
    return offset;
  }

  const button = (label, action, value = "", primary = false, extra = "") =>
    `<button type="button" class="button action ${primary ? "primary" : ""} ${extra}" data-guided="${action}" data-value="${esc(value)}">${esc(label)}</button>`;
  const actions = (...buttons) => `<div class="actions">${buttons.join("")}</div>`;
  // Botón-fila de la ruta/desglose: ya lleva su HTML, no se escapa la etiqueta.
  const tileButton = (inner, action, value = "", classes = "") =>
    `<button type="button" class="gt-tile ${classes}" data-guided="${action}" data-value="${esc(value)}">${inner}</button>`;
  const chev = '<span class="chev" aria-hidden="true">›</span>';

  // Glosario perezoso desde los datos del directorio (misma fuente que
  // estudio.mjs); la definición la elige glossaryLookup de orientacion.
  let glossCache = { entries: null, lookup: null, pattern: null };
  function glossary() {
    const entries = directory()?.glossary ?? [];
    if (glossCache.entries !== entries) {
      glossCache = { entries, lookup: glossaryLookup(entries), pattern: termPattern(entries) };
    }
    return glossCache;
  }

  // El HTML de U1 viene escapado y sin scripts por contrato; aun así se
  // retiran elementos y atributos ejecutables antes de insertarlo.
  function sanitizeReading(html) {
    const template = document.createElement("template");
    template.innerHTML = html;
    const blocked = "script, iframe, object, embed, form, base, link, meta, style, title";
    template.content.querySelectorAll(blocked).forEach(node => node.remove());
    template.content.querySelectorAll("*").forEach(node => {
      for (const attr of [...node.attributes]) {
        const name = attr.name.toLowerCase(), value = attr.value.trim().toLowerCase();
        const linkAttr = name === "href" || name === "src" || name === "xlink:href";
        const dangerous = name.startsWith("on") || name === "srcdoc" ||
          (linkAttr && (value.startsWith("javascript:") || value.startsWith("data:text/html")));
        if (dangerous) node.removeAttribute(attr.name);
      }
    });
    return template.innerHTML;
  }

  // Oculta la respuesta de las autoevaluaciones heredadas (datos sin
  // regenerar): en las cajas «Intenta responder» el párrafo «Respuesta: …»
  // pasa a un desplegable «Mostrar respuesta». El HTML nuevo ya trae el
  // desplegable y no se toca dos veces.
  function ocultarRespuestas(container) {
    container.querySelectorAll('.box[data-box="examen"]').forEach(box => {
      if ((box.querySelector("h3")?.textContent ?? "").trim() !== "Intenta responder") return;
      box.querySelectorAll(":scope > p").forEach(p => {
        if (p.querySelector("details, .gt-respuesta")) return;
        const lead = p.querySelector("strong");
        if (!lead || !lead.textContent.trim().toLowerCase().startsWith("respuesta")) return;
        const details = document.createElement("details");
        details.className = "gt-revelar";
        const summary = document.createElement("summary");
        summary.textContent = "Mostrar respuesta";
        const body = document.createElement("div");
        body.className = "gt-respuesta";
        body.append(p.cloneNode(true));
        details.append(summary, body);
        p.replaceWith(details);
      });
    });
  }

  // Reúne las cajas «Idea clave» consecutivas bajo un solo rótulo.
  function reunirIdeas(container) {
    const copy = container.querySelector(".guided-copy") ?? container;
    const cajaClave = el => el.classList?.contains("box") && el.dataset?.box === "clave";
    let hijos = [...copy.children];
    for (let i = 0; i < hijos.length;) {
      if (!cajaClave(hijos[i])) { i++; continue; }
      let j = i;
      while (j < hijos.length && cajaClave(hijos[j])) j++;
      const grupo = hijos.slice(i, j);
      if (grupo.length > 1) {
        const section = document.createElement("section");
        section.className = "box gt-idea-group";
        section.dataset.box = "clave";
        const title = document.createElement("h3");
        title.textContent = "Ideas clave";
        section.append(title);
        for (const box of grupo) {
          const parte = document.createElement("div");
          parte.className = "gt-idea";
          [...box.children].forEach(child => { if (child.tagName !== "H3") parte.append(child); });
          section.append(parte);
        }
        copy.insertBefore(section, grupo[0]);
        grupo.forEach(box => box.remove());
        hijos = [...copy.children];
        i = hijos.indexOf(section) + 1;
        continue;
      }
      i = j;
    }
  }

  // Prepara el cuerpo de lectura ya insertado: tablas con scroll horizontal y
  // siglas del glosario. U6-G2 (consenso ember 3 y spark 9): en este ámbito
  // —el apartado en lectura; en correcciones, el contenedor que pasa
  // prepareReading: la caja de corrección, el descarte visible o el cuerpo
  // de cada fallo— solo se enlaza la primera aparición de cada término (las
  // demás quedan en texto plano). U7-i1 (consenso astra 7): el conjunto de
  // ya enlazadas se reinicia al cambiar de subtítulo (último h2–h6 previo
  // en el ámbito) y al entrar en una tabla independiente
  // (debeReiniciarGlosario en estudio-tema.mjs), para recuperar la
  // definición a mitad de lectura sin saturar el texto: no se reinicia
  // por viñeta, fila ni párrafo. Una aparición cuyo desarrollo está entre
  // paréntesis pegados (a <~60 caracteres) tampoco se enlaza y no consume el
  // turno: la primera aparición sin desarrollo cercano es la única enlazada,
  // si la hay. La puntuación de cierre se pega al término (sin espacio antes
  // de «.»): se retira el espacio que la precede en los nodos de prosa y la
  // puntuación queda fuera del botón, como texto pegado tras él (U9): la
  // pastilla cubre solo la sigla y no añade hueco antes de la coma o el punto.
  function prepareReading(container, topicId) {
    // U9: la fuente a pie de lectura trae la URL entera en monoespaciada
    // («Fuente: <code>https://www.boe.es/…</code>»). Se muestra como
    // «Fuente: BOE ↗» enlazando a la dirección completa, que queda en title.
    container.querySelectorAll(".fuente").forEach(parrafo => {
      const url = (parrafo.querySelector("code")?.textContent ?? "").trim();
      if (!/^https?:\/\//i.test(url)) return;
      const enlace = document.createElement("a");
      enlace.href = url;
      enlace.title = url;
      enlace.target = "_blank";
      enlace.rel = "noopener";
      enlace.textContent = `${dominioFuente(url) || "Fuente"} ↗`;
      parrafo.replaceChildren(document.createTextNode("Fuente: "), enlace);
    });
    container.querySelectorAll("a[href]").forEach(enlace => {
      const texto = enlace.textContent.trim();
      if (!/^https?:\/\//i.test(texto) || texto !== (enlace.getAttribute("href") ?? "").trim()) return;
      enlace.title = texto;
      enlace.textContent = `${dominioFuente(texto)} ↗`;
    });
    container.querySelectorAll("table").forEach(table => {
      if (table.parentElement?.classList.contains("gt-scroll")) return;
      const wrap = document.createElement("div");
      wrap.className = "gt-scroll";
      // Solo las tablas de 4+ columnas llevan scroll horizontal (CSS);
      // data-cols deja constancia del ancho para 2–3 columnas sin min-width.
      const cols = table.querySelector("tr")?.children.length ?? 0;
      if (cols) wrap.dataset.cols = String(cols);
      wrap.tabIndex = 0;
      wrap.setAttribute("aria-label", "Tabla con desplazamiento horizontal");
      table.parentElement.insertBefore(wrap, table);
      wrap.appendChild(table);
    });
    ocultarRespuestas(container);
    reunirIdeas(container);
    // U8 (consenso astra 6): jerarquía de negritas. El <strong> largo (más de
    // ~12 palabras) baja a peso medio (.gt-media en estudio-tema.css); solo
    // los términos cortos quedan en negrita fuerte. Sin tocar el .tex ni el
    // conversor: se decide en la vista. Fuera quedan resúmenes y títulos.
    container.querySelectorAll("strong").forEach(el => {
      if (el.closest("summary, h1, h2, h3, h4") || !esNegritaLarga(el.textContent)) return;
      el.classList.add("gt-media");
    });
    const { lookup, pattern } = glossary();
    if (!pattern) return;
    const walker = document.createTreeWalker(container, NodeFilter.SHOW_TEXT, node => {
      const parent = node.parentElement;
      if (!parent || parent.closest("a, button, code, pre, script, h1, h2, h3, h4, summary, .term, .gloss")) return NodeFilter.FILTER_REJECT;
      // También los nodos de un solo carácter (p. ej. « .» tras un <strong>):
      // sin ellos la puntuación pegada no llega a esos cierres de frase.
      return node.nodeValue.length ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_REJECT;
    });
    const nodes = [];
    while (walker.nextNode()) nodes.push(walker.currentNode);
    for (const node of nodes) {
      node.nodeValue = node.nodeValue.replace(/\s+([.,;:!?])/g, "$1").replace(/^\s+([.,;:!?])/, "$1");
    }
    const texts = nodes.map(node => node.nodeValue);
    // Bloques del glosario (U7-i1): subtítulos h2–h6 del ámbito en orden
    // del documento y tabla que contiene cada nodo; el reinicio lo decide
    // debeReiniciarGlosario comparando el bloque con el del nodo anterior.
    const subtitulos = [...container.querySelectorAll("h2, h3, h4, h5, h6")];
    let vistos = new Set(), segmentoPrevio = null;
    let totalTerms = 0;
    nodes.forEach((node, nodeIdx) => {
      let subtitulo = null;
      for (const titulo of subtitulos) {
        if (titulo.compareDocumentPosition(node) & Node.DOCUMENT_POSITION_FOLLOWING) subtitulo = titulo;
      }
      const segmento = { subtitulo, tabla: node.parentElement?.closest("table") ?? null };
      if (debeReiniciarGlosario(segmentoPrevio, segmento)) vistos = new Set();
      segmentoPrevio = segmento;
      const text = node.nodeValue;
      pattern.lastIndex = 0;
      let match, builds = null;
      while ((match = pattern.exec(text))) {
        const term = match[1];
        if (term.length < 2) continue;
        const start = match.index + match[0].indexOf(term), end = start + term.length;
        const clave = claveTermino(term);
        if (vistos.has(clave)) continue;
        if (!lookup(term, topicId).length) continue;
        const antes = (texts.slice(0, nodeIdx).join("") + text.slice(0, start)).slice(-24);
        const despues = (text.slice(end) + texts.slice(nodeIdx + 1).join("")).slice(0, 90);
        if (desarrolloEntreParentesisCercano(antes, despues)) continue;
        let fin = end, punct = "";
        const mPunt = /^([.,;:!?)\]}»"'’”]+)/.exec(text.slice(end));
        if (mPunt) { punct = mPunt[1]; fin = end + punct.length; }
        else if (end === text.length && nodeIdx + 1 < nodes.length) {
          const siguiente = nodes[nodeIdx + 1];
          const mSig = /^([.,;:!?)\]}»"'’”]+)/.exec(siguiente.nodeValue);
          if (mSig) { punct = mSig[1]; siguiente.nodeValue = siguiente.nodeValue.slice(punct.length); }
        }
        vistos.add(clave);
        (builds ??= []).push({ start, end: fin, term, punct });
      }
      if (!builds?.length) return;
      const fragment = document.createDocumentFragment();
      let cursor = 0;
      for (const { start, end, term, punct } of builds) {
        if (start < cursor) continue;
        fragment.append(document.createTextNode(text.slice(cursor, start)));
        const btn = document.createElement("button");
        btn.type = "button"; btn.className = "term"; btn.dataset.term = term;
        btn.setAttribute("aria-expanded", "false");
        btn.setAttribute("aria-label", `Definición de ${term}`);
        btn.textContent = term;
        fragment.append(btn);
        if (punct) fragment.append(document.createTextNode(punct));
        totalTerms++;
        cursor = end;
      }
      fragment.append(document.createTextNode(text.slice(cursor)));
      node.replaceWith(fragment);
    });
    // Con muchas siglas enlazadas en este ámbito, subrayado discreto en vez de pastillas.
    container.classList.toggle("gt-dense", esGlosarioDenso(totalTerms));
  }

  function enlazarTerminos(scope, topicId) {
    scope.querySelectorAll(".term").forEach(el => {
      el.onclick = () => glossPanel(el, topicId);
    });
  }

  // Hoja inferior del glosario (U6-G2, consenso ember 3): el panel es fijo
  // (.gt .gloss en estudio-tema.css), no entra en el flujo ni desplaza el
  // texto. Al cerrar se restaura el scrollY exacto guardado al abrir y el
  // foco vuelve a la sigla sin desplazar la página.
  function glossPanel(buttonEl, topicId) {
    const host = buttonEl.closest(".gt") ?? document.body;
    const article = buttonEl.closest(".gt-prose") ?? buttonEl.closest("article");
    document.querySelectorAll(".gt-gloss").forEach(panel => {
      const previo = panel._gtTerm;
      panel.remove();
      previo?.setAttribute("aria-expanded", "false");
    });
    (article ?? host)?.querySelectorAll(".term[aria-expanded='true']").forEach(el => el.setAttribute("aria-expanded", "false"));
    const term = buttonEl.dataset.term;
    const [row] = glossary().lookup(term, topicId);
    if (!row) return;
    const scrollY = window.scrollY;
    buttonEl.setAttribute("aria-expanded", "true");
    const panel = document.createElement("aside");
    panel.className = "gloss gt-gloss";
    panel._gtTerm = buttonEl;
    panel.setAttribute("role", "region");
    panel.setAttribute("aria-label", `Glosario: ${term}`);
    const body = document.createElement("div");
    body.className = "grow";
    const eyebrow = document.createElement("p");
    eyebrow.className = "eyebrow"; eyebrow.textContent = `Glosario · ${term}`;
    const title = document.createElement("strong"); title.textContent = row[1];
    const meaning = document.createElement("span"); meaning.className = "sub"; meaning.textContent = row[2] ? ` · ${row[2]}` : "";
    body.append(eyebrow, title, meaning);
    const close = document.createElement("button");
    close.type = "button"; close.setAttribute("aria-label", "Cerrar definición"); close.innerHTML = icoCross;
    close.onclick = () => {
      panel.remove();
      buttonEl.setAttribute("aria-expanded", "false");
      if (window.scrollY !== scrollY) window.scrollTo(0, scrollY);
      buttonEl.focus({ preventScroll: true });
      if (window.scrollY !== scrollY) window.scrollTo(0, scrollY);
    };
    panel.append(body, close);
    host.appendChild(panel);
  }
  // Letra de la lectura en 3 pasos (U8, ember 8: A−/A+ en el menú ⋯ de la
  // lectura). Clave propia de presentación: no toca claves de progreso.
  const LETRA_KEY = "opofuente-lectura-letra-v1";
  const letraGuardada = () => {
    try {
      const paso = Number(localStorage.getItem(LETRA_KEY));
      return paso >= 0 && paso <= 2 ? paso : 1;
    } catch { return 1; }
  };
  function aplicarLetra(article) {
    const paso = letraGuardada();
    article?.classList.remove("gt-letra-0", "gt-letra-2");
    if (paso !== 1) article?.classList.add(`gt-letra-${paso}`);
    return paso;
  }

  // Buscador dentro del tema (U8, ember 8: solo desde ⋯, cierra con Atrás).
  // El estado vive aquí para sobrevivir al repintado al saltar de apartado;
  // el DOM (barra y marcas) se rehace en cada lectura desde busqueda.query.
  // Buscar no es leer: mientras está abierto no se guarda la posición, solo
  // Intro y las flechas cambian de apartado y al cerrar se vuelve al origen.
  let busqueda = null;
  // Se busca en lo que la lectura pinta y puede marcar: título y texto del
  // apartado. Ejemplos, tarjetas y controles de la vista quedan fuera.
  const SIN_BUSQUEDA = "script, select, textarea, input, summary, output, button:not(.term), .gt-repaso-controls";
  function nodosBuscables(article) {
    const nodos = [];
    for (const raiz of article.querySelectorAll(":scope > header h1, :scope > .guided-copy")) {
      raiz.normalize();
      const walker = raiz.ownerDocument.createTreeWalker(raiz, NodeFilter.SHOW_TEXT);
      while (walker.nextNode()) {
        if (!walker.currentNode.parentElement.closest(SIN_BUSQUEDA)) nodos.push(walker.currentNode);
      }
    }
    return nodos;
  }
  function desmarcarHallazgos(host) {
    host.querySelectorAll(".guided-reading mark.gt-hallazgo").forEach(mark => {
      const parent = mark.parentNode;
      mark.replaceWith(...mark.childNodes);
      parent.normalize();
    });
  }
  function destacarHallazgos(article, consulta) {
    const marcas = [];
    for (const nodo of nodosBuscables(article)) {
      const rangos = rangosBusqueda(nodo.nodeValue, consulta);
      if (!rangos.length) continue;
      const fragment = document.createDocumentFragment();
      let cursor = 0;
      for (const [inicio, fin] of rangos) {
        fragment.append(document.createTextNode(nodo.nodeValue.slice(cursor, inicio)));
        const mark = document.createElement("mark");
        mark.className = "gt-hallazgo";
        mark.textContent = nodo.nodeValue.slice(inicio, fin);
        fragment.append(mark);
        marcas.push(mark);
        cursor = fin;
      }
      fragment.append(document.createTextNode(nodo.nodeValue.slice(cursor)));
      nodo.replaceWith(fragment);
    }
    return marcas;
  }
  // La lectura vuelve a registrar posiciones; la barra puede haber movido el texto.
  function reanudarSeguimiento() {
    if (!observer?.pausado) return;
    observer.top = Math.round(window.scrollY + observer.el.getBoundingClientRect().top);
    observer.pausado = false;
    updateReadProgress();
  }
  // Cierre del buscador: desmarca, oculta la barra y vuelve al punto de partida.
  function cerrarBuscador() {
    try { busqueda?.cerrar?.(); } catch {}
    busqueda = null;
  }
  function latest(state, kind, section) {
    const history = state?.history ?? [];
    for (let i = history.length - 1; i >= 0; i--) {
      const run = history[i];
      if (run.kind === kind && (section === undefined || run.section === section)) return run;
    }
  }
  const readCount = (state, route) => route.sections.filter(s => state?.read.includes(s.id)).length;

  function display(html, onAction, scroll = true) {
    render(`<div class="guided gt">${html}</div>`);
    const host = main.querySelector(".guided");
    host.addEventListener("click", async event => {
      const button = event.target.closest("[data-guided]");
      if (!button || !host.contains(button) || button.disabled) return;
      button.disabled = true;
      try { await onAction?.(button.dataset.guided, button.dataset.value); }
      catch (error) { notify(error.message); }
      finally { button.disabled = false; }
    });
    if (scroll) window.scrollTo(0, 0);
    return host;
  }

  // Bloques del apartado (los del texto, uno a uno) y línea bajo la cabecera fija.
  const blockBoxes = article => [...article.children]
    .flatMap(el => el.classList.contains("guided-copy") ? [...el.children] : [el])
    .map(el => el.getBoundingClientRect());
  const readingLine = () => main.querySelector(".guided-reader-head")?.offsetHeight ?? 0;
  const anchorOf = (article, offset) => !offset ? null :
    article?.isConnected ? readingAnchor(blockBoxes(article), readingLine()) : undefined;

  function flush() {
    clearTimeout(scrollTimer);
    const tracked = observer;
    if (!tracked || tracked.pausado) return Promise.resolve();
    const offset = Math.max(0, Math.round(window.scrollY - tracked.top));
    return offset === tracked.offset ? Promise.resolve() :
      progress.storeGuidedPosition(tracked.topic, tracked.section, offset, false, false,
        anchorOf(tracked.el, offset)).then(() => { tracked.offset = offset; });
  }

  function leave() {
    version++;
    flush().catch(error => notify(error.message));
    observer = null;
    lecturaActual = null;
    busqueda = null;
    if (enfoqueCtx) { enfoqueCtx.host.classList.remove("gt-enfoque"); enfoqueCtx = null; }
    setSesion(null);
  }

  let pctFrame = 0;
  function updateReadProgress() {
    pctFrame = 0;
    if (!observer?.el?.isConnected) return;
    const height = observer.el.offsetHeight - window.innerHeight;
    const pct = height > 0 ? Math.min(100, Math.max(0, Math.round(100 * (window.scrollY - observer.top) / height))) : 0;
    const bar = main.querySelector("[data-gt-readbar]");
    if (bar) bar.value = pct;
  }

  window.addEventListener("scroll", () => {
    if (!observer) return;
    if (!pctFrame) pctFrame = requestAnimationFrame(updateReadProgress);
    clearTimeout(scrollTimer);
    scrollTimer = setTimeout(() => flush().catch(error => notify(error.message)), 220);
  }, { passive: true });
  window.addEventListener("pagehide", () => flush().catch(() => {}));

  // Repaso de un vistazo (Neon P1/P2): meta breve, «Qué te preguntan» como
  // pastillas y tabla Mapa con modo activo que oculta la decisión por fila.
  function prepararRepaso(article) {
    if (!article || article.dataset.repasoListo) return;
    article.dataset.repasoListo = "1";
    const copy = article.querySelector(".guided-copy");
    if (!copy) return;
    const esMapa = table => {
      const head = [...table.querySelectorAll("th")].map(th => th.textContent.trim().toLowerCase()).join(" ");
      return /pista/.test(head) && /decisi/.test(head);
    };
    const mapa = [...copy.querySelectorAll("table")].find(esMapa);
    // «Qué te preguntan» en pastillas si el párrafo siguiente es texto plano.
    copy.querySelectorAll("h4").forEach(h4 => {
      if (!/qué te preguntan/i.test(h4.textContent)) return;
      const parrafo = h4.nextElementSibling;
      if (!parrafo || parrafo.tagName !== "P" || parrafo.querySelector("button, a")) return;
      const partes = parrafo.textContent.split(/(?=¿)/).map(t => t.trim()).filter(Boolean);
      if (partes.length < 2) return;
      const ul = document.createElement("ul");
      ul.className = "gt-preguntas-pills";
      partes.forEach(texto => { const li = document.createElement("li"); li.textContent = texto; ul.append(li); });
      parrafo.replaceWith(ul);
    });
    if (mapa) {
      const celdas = mapa.querySelectorAll("th, td");
      celdas.forEach(celda => { if (celda.cellIndex === 1) celda.classList.add("decision"); });
      const wrap = mapa.closest(".gt-scroll") ?? mapa;
      const controls = document.createElement("div");
      controls.className = "gt-repaso-controls";
      controls.innerHTML = `<label><input type="checkbox" class="gt-repaso-toggle"> Modo repaso activo (ocultar decisiones)</label>
        <button type="button" class="button action gt-repaso-all" disabled>Revelar todo</button>`;
      wrap.before(controls);
      const toggle = controls.querySelector(".gt-repaso-toggle");
      const revelar = controls.querySelector(".gt-repaso-all");
      toggle.onchange = () => {
        mapa.classList.toggle("gt-repaso-activo", toggle.checked);
        revelar.disabled = !toggle.checked;
        if (!toggle.checked) mapa.querySelectorAll("tr.revealed").forEach(tr => tr.classList.remove("revealed"));
      };
      revelar.onclick = () => mapa.querySelectorAll("tbody tr").forEach(tr => tr.classList.add("revealed"));
      mapa.querySelectorAll("tbody tr").forEach(tr => {
        tr.tabIndex = 0;
        tr.setAttribute("aria-label", "Fila del mapa: pulsa para revelar la decisión");
        tr.addEventListener("click", () => { if (toggle.checked) tr.classList.toggle("revealed"); });
        tr.addEventListener("keydown", event => {
          if (toggle.checked && (event.key === "Enter" || event.key === " ")) { event.preventDefault(); tr.classList.toggle("revealed"); }
        });
      });
    }
    // Línea meta bajo el título (~2 min · N pistas · N ideas).
    const titulo = article.querySelector("header h1");
    if (titulo && !article.querySelector(".gt-repaso-meta")) {
      const pistas = mapa ? Math.max(0, mapa.querySelectorAll("tbody tr").length) :
        copy.querySelectorAll(".gt-preguntas-pills li").length;
      const ideas = article.querySelectorAll(".gt-idea, .guided-essentials .ge-list li").length;
      const meta = document.createElement("p");
      meta.className = "sub gt-repaso-meta";
      meta.textContent = `~2 min${pistas ? ` · ${pistas} ${pistas === 1 ? "pista" : "pistas"}` : ""}${ideas ? ` · ${ideas} ${ideas === 1 ? "idea" : "ideas"}` : ""}`;
      titulo.after(meta);
    }
  }

  function essentials(items) {
    if (!items?.length) return "";
    const lista = grupo => `<ul class="ge-list">${grupo.map(item => {
      const tipo = String(item.type ?? "").trim();
      const etiqueta = tipo && tipo.toLowerCase() !== "idea" ? `<strong>${esc(tipo)}</strong>` : "";
      return `<li>${etiqueta}<span>${inline(item.text)}</span></li>`;
    }).join("")}</ul>`;
    const resto = items.slice(3);
    return `<section class="guided-essentials" aria-label="Con qué me quedo">
      <div class="ge-head"><span class="ge-kicker">Para recordar</span><h2>Con qué me quedo</h2></div>
      ${lista(items.slice(0, 3))}
      ${resto.length ? `<details class="gt-revelar ge-more"><summary>Ver ${resto.length} ${resto.length === 1 ? "clave más" : "claves más"}</summary>
        <div class="gt-respuesta">${lista(resto)}</div></details>` : ""}</section>`;
  }

  function context(q, route) {
    const shared = route.cases[q.guidedCase];
    const parts = [shared?.context, q.context].filter(Boolean);
    return `${parts.length || shared?.figure ? `<details class="guided-context" open>
      <summary>${shared ? `Enunciado del supuesto${shared.studyTitle ? " · " + esc(shared.studyTitle) : ""}` : "Contexto de la pregunta"}</summary>
      ${[...new Set(parts)].map(text => reading(text)).join("")}
      ${shared?.figure?.src ? figureMarkup(shared.figure) : ""}
      </details>` : ""}${questionCode(q, true)}`;
  }

  // Corrección breve: veredicto, opción correcta y explicación. Los descartes
  // completos van aparte, plegados (ver distractores). Con la pregunta a la
  // vista, la línea «Respuesta correcta <texto>» se omite (U9): la opción ya
  // lleva ese rótulo en su letra; en el resultado se conserva, porque allí
  // no se pintan las opciones.
  function correction(q, answer, repetirEnLinea = true) {
    const verdict = answerVerdict(q, answer?.choice);
    return `<section class="guided-correction correction panel pad" ${answer ? `data-correct="${answer.correct}"` : ""}>
      ${answer ? `<div class="row"><span class="node ${answer.correct ? "done" : "gt-node-bad"}" aria-hidden="true">${answer.correct ? icoCheck : icoCross}</span>
        <h2>${verdict.text}</h2></div>` : ""}
      <small>${verdict.proof}</small>
      ${repetirEnLinea ? `<p class="space"><b>${verdict.caption}</b> ${inline(q.o[q.c])}</p>` : ""}
      ${q.vigencia === "historica" ? '<p class="answer-vigencia" role="note">Normativa o tecnología de su convocatoria; puede no estar vigente.</p>' :
        q.vigencia === "discrepancia" ? '<p class="answer-vigencia" role="note">La clave oficial es discutible; lee la explicación.</p>' : ""}
      <div class="space" style="font:1.16rem/1.58 var(--of-book)">${reading(q.x)}</div>
      </section>`;
  }

  function distractores(q, answer) {
    const html = whyNot(q, answer?.choice);
    return html ? `<details class="gt-revelar guided-distractors"><summary>Por qué las otras no</summary>
      <div class="gt-respuesta">${html}</div></details>` : "";
  }

  // U6-G2 (consenso ember 1): el descarte de la opción elegida («Tu respuesta»
  // en el propio li que emite whyNot) queda siempre visible, fuera del
  // desplegable; el desplegable conserva solo las demás. Si la elegida no
  // tiene descarte (p. ej. es la correcta), no se crea bloque visible. Se
  // aplica tras insertar el HTML, en la corrección inmediata y en cada
  // fallo del resultado: cada ámbito se prepara luego por separado.
  function mostrarDescarteElegido(scope) {
    scope?.querySelectorAll(".guided-distractors").forEach(det => {
      const elegido = det.querySelector(".answer-why-not li.chosen");
      if (!elegido) return;
      const lista = elegido.closest("ul");
      const visible = document.createElement("div");
      visible.className = "answer-why-not gt-why-chosen";
      const titulo = document.createElement("h3");
      titulo.textContent = "Tu respuesta: por qué no";
      const ul = document.createElement("ul");
      ul.append(elegido);
      visible.append(titulo, ul);
      det.before(visible);
      if (lista && !lista.querySelector("li")) det.remove();
    });
  }

  function source(q) {
    const exam = (directory().exams ?? []).find(row => row.id === q.exam);
    const origin = q.f || exam?.title || q.exam;
    return origin ? questionSource({ ...q, f: origin, sourceUrl: q.sourceUrl ?? exam?.sourceUrl }) : "";
  }

  function sourceText(q) {
    const exam = (directory().exams ?? []).find(row => row.id === q.exam);
    return q.f || exam?.title || q.exam || "";
  }

  function examples(items, bank, route, limite = 1) {
    const disponibles = items.filter(item => bank.has(item.id));
    const rows = limite > 0 ? disponibles.slice(0, limite) : disponibles;
    if (!rows.length) return "";
    return `<section class="guided-examples" aria-label="Cómo preguntan"><h2>Cómo preguntan</h2>
      ${rows.map(item => {
        const q = bank.get(item.id);
        const verdict = answerVerdict(q);
        const wrong = q.w?.findIndex((reason, i) => reason && i !== q.c) ?? -1;
        return `<details class="guided-example"><summary class="gt-tile tilelike"><strong class="grow">${questionPrompt(q.e)}</strong>${chev}</summary>
          <div class="guided-example-body">${source(q)}
          <p><b>Enfoque habitual</b> ${esc(item.pattern)}</p>
          ${context(q, route)}<ol type="A">${q.o.map(text => `<li>${inline(text)}</li>`).join("")}</ol>
          <details class="gt-revelar"><summary>Mostrar respuesta</summary><div class="gt-respuesta">
          <p><b>${verdict.caption}</b> ${inline(q.o[q.c])}</p><small>${verdict.proof}</small>
          ${wrong >= 0 ? `<p><b>Error frecuente</b> ${inline(String(q.o[wrong]).trim().replace(/\.+$/, ""))}.</p><p>${inline(q.w[wrong])}</p>` : reading(q.x)}
          </div></details>
          </div></details>`;
      }).join("")}</section>`;
  }

  function cardMarkup(card) {
    return `<div class="guided-card"><p class="guided-card-prompt">${inline(card.pregunta)}</p>
      <details class="guided-card-answer"><summary>Mostrar respuesta</summary>
        <div>${reading(card.respuesta)}${card.ref ? `<small>${esc(card.ref)}</small>` : ""}</div></details></div>`;
  }

  async function catalog() {
    leave();
    const stamp = version;
    display('<h1>Temas</h1><p role="status">Cargando temas…</p>');
    try {
      const records = await progress.allGuidedStudies();
      if (stamp !== version) return;
      if (!Array.isArray(directory().pdfTopics)) {
        throw Error("No se pudo cargar el catálogo de temas. Comprueba la conexión y vuelve a intentarlo.");
      }
      const topics = directory().pdfTopics.filter(t => t.guided);
      const states = new Map(records.map(row => [row.id, row]));
      const recent = records.filter(row => row.section && topics.some(t => t.id === row.id))
        .sort((a, b) => b.updated - a.updated)[0];
      const recentTopic = topics.find(t => t.id === recent?.id);
      const pasoReciente = recentTopic ? siguientePaso(recentTopic.program, records, topics) : null;
      const host = display(`<header class="guided-catalog-head"><h1>Temas</h1>
        <p>Lee por apartados, comprueba lo aprendido y repasa los fallos del test final.</p>
        <span id="guided-continue">${recentTopic && packAvailable(recentTopic) ? actions(button(
          `${pasoReciente?.etiqueta ?? "Continuar lectura"} · ${recentTopic.label}`, "read", recentTopic.id, true)) : ""}</span></header>
        <div class="guided-filters"><label class="field">Programa<select id="guided-program">
          ${programList().map(([id, title]) => `<option value="${id}" ${program === id ? "selected" : ""}>${title}</option>`).join("")}
          </select></label><label class="field">Buscar tema<input id="guided-search" type="search" placeholder="Título o número"></label></div>
        <p class="muted" id="guided-offline" role="status"></p>
        <div id="guided-topics" class="guided-topics"></div>`, (action, id) => open(id, action === "read"));
      const search = host.querySelector("#guided-search");
      const list = host.querySelector("#guided-topics");
      function updateList() {
        const continueSlot = host.querySelector("#guided-continue");
        if (continueSlot) continueSlot.innerHTML = recentTopic && recentTopic.program === program && packAvailable(recentTopic)
          ? actions(button(`${pasoReciente?.etiqueta ?? "Continuar lectura"} · ${recentTopic.label}`, "read", recentTopic.id, true)) : "";
        const query = searchKey(search.value.trim());
        const visible = topics.filter(t => t.program === program && searchKey(t.label + " " + t.title).includes(query));
        const note = host.querySelector("#guided-offline");
        const nothing = offline?.() && !topics.some(t => t.program === program && packAvailable(t));
        // Reescribir lo mismo lo volvería a anunciar al buscar.
        if (note && Boolean(note.firstChild) !== Boolean(nothing)) note.innerHTML = nothing
          ? 'Sin conexión y sin temas descargados de este programa. Conéctate y guárdalos desde su índice o en <button type="button" class="link" data-go="downloads">Descargas</button>.' : "";
        const grouped = Map.groupBy ? Map.groupBy(visible, t => t.block) :
          visible.reduce((map, item) => map.set(item.block, [...(map.get(item.block) ?? []), item]), new Map());
        list.innerHTML = [...grouped].map(([block, entries]) => `<section class="gt-block">
          <h2 class="gt-block-title">${esc(block)} <span>${entries.length} ${entries.length === 1 ? "tema" : "temas"}</span></h2>
          <div class="panel guided-topic-list">
          ${entries.map(t => {
            const row = states.get(t.id);
            const last = latest(row, "final");
            const read = Math.min(row?.read.length ?? 0, t.guided.sections);
            const passed = new Set(row?.history.filter(x => x.kind === "checkpoint").map(x => x.section)).size;
            const enCurso = Object.keys(row?.active ?? {}).length > 0;
            const estado = enCurso ? "En curso" : read ? `${read} de ${t.guided.sections} leídos` +
              (passed ? ` · ${passed} controles` : "") : last ? `último test · ${notes(last)} / 10` :
              [t.guided?.sections ? `${t.guided.sections} apartados` : "", t.guided?.questions ? `${t.guided.questions} preguntas` : ""]
                .filter(Boolean).join(" · ");
            const cuerpo = `<span class="grow"><small class="gt-row-label">${esc(t.label)}</small>
              <strong class="gt-row-title">${esc(t.title)}</strong>
              ${estado ? `<small class="gt-row-state">${esc(estado)}</small>` : ""}</span>`;
            return packAvailable(t)
              ? tileButton(`${cuerpo}${chev}`, "open", t.id, recent?.id === t.id ? "current" : "")
              : `<div class="gt-tile gt-topic-row gt-row-off">${cuerpo}<small class="gt-row-state">Sin descargar</small></div>`;
          }).join("")}</div></section>`).join("") || '<p class="muted">No hay temas con esa búsqueda.</p>';
      }
      host.querySelector("#guided-program").onchange = e => { program = e.target.value; setProgram?.(program); updateList(); };
      search.oninput = updateList;
      updateList();
    } catch (error) {
      if (stamp === version) display(`<h1>Temas</h1><p role="alert">${esc(error.message)}</p>
        ${actions(button("Reintentar", "catalog", "", true), button("Ir a Descargas", "downloads"))}`,
        action => goView?.(action === "downloads" ? "downloads" : "guided"));
    }
  }

  const notes = result => formatScore.format(10 * result.correct / result.total);

  async function open(id, resume = false) {
    if (!Array.isArray(directory().pdfTopics)) return catalog();
    let topic = directory().pdfTopics.find(t => t.id === id);
    if (!topic) return;
    leave();
    const stamp = version;
    display(`<h1>${esc(topic.title)}</h1><p role="status">Cargando lectura…</p>`);
    try {
      const [{ guided: route, rows, topic: packageTopic }, state] = await Promise.all([loadPack(topic), progress.guidedStudy(id)]);
      if (stamp !== version) return;
      if (!route) throw Error("Actualiza la descarga de este tema para abrir el recorrido.");
      topic = packageTopic ? { ...packageTopic, ...topic } : topic;
      const bank = guidedQuestions(route, rows);
      for (const [id, q] of bank) if (!usableForStudy(q)) bank.delete(id);
      const sections = new Map(route.sections.map(s => [s.id, s]));
      const cards = route.cards.length ? route.cards : topic.review?.exercise && topic.review?.answer
        ? [{ pregunta: topic.review.exercise, respuesta: topic.review.answer }] : [];
      let current = state;
      let cardIndex = 0;
      let lastChapter = sections.has(current?.section) ? current.section : route.sections[0].id;
      program = topic.program;
      setProgram?.(program);
      const title = `<p class="guided-topic-label">${esc(topic.label)}</p><h1>${esc(topic.title)}</h1>`;
      const overviewButton = () => button("Índice del tema", "overview");
      const finalCount = new Set([...bank.values()].map(questionKey)).size;
      const finalButton = () => button(current?.active.final ? "Continuar test final" :
        finalCount < 15 ? `Test final del tema (${finalCount} preguntas)` : "Test final del tema", "start", "final", true);

      async function stopReading() {
        const tracked = observer;
        observer = null;
        clearTimeout(scrollTimer);
        if (!tracked || tracked.pausado) return;
        const offset = Math.max(0, Math.round(window.scrollY - tracked.top));
        current = await progress.storeGuidedPosition(topic.id, tracked.section, offset, false, false,
          anchorOf(tracked.el, offset));
      }

      // Paso pendiente del tema con la ruta delante (la misma prioridad que
      // siguientePaso): tanda interrumpida, primer apartado sin terminar
      // (leer o su control) y, al final, el test final. Regla única U6-G2:
      // el control pendiente o aplazado de cualquier apartado se devuelve
      // antes que el test final (el final solo sale cuando el recorrido
      // anterior no encuentra ningún control pendiente); el pie de la
      // última sección y el resultado de su control aplican lo mismo.
      function resolverPaso() {
        if (current?.active?.final) return { tipo: "final" };
        if (current?.active?.retry) return { tipo: "control", sid: null, retry: current.active.retry };
        const activa = Object.keys(current?.active ?? {}).find(k => k !== "final" && k !== "retry");
        if (activa) return { tipo: "control", sid: activa };
        for (const s of route.sections) {
          const done = latest(current, "checkpoint", s.id);
          const hasQ = countCheckpoint(s) > 0;
          if (done || (current?.read.includes(s.id) && !hasQ)) continue;
          if (current?.read.includes(s.id) && hasQ) return { tipo: "control", sid: s.id, pendiente: true };
          return { tipo: "leer", sid: s.id };
        }
        return current?.history.some(h => h.kind === "final") ? { tipo: "fin" } : { tipo: "final" };
      }

      function overview() {
        lecturaActual = null;
    busqueda = null;
        setSesion(null);
        const n = readCount(current, route);
        const available = route.sections.filter(s => countCheckpoint(s) > 0).length;
        const assessed = route.sections.filter(s => latest(current, "checkpoint", s.id)).length;
        const finals = current?.history.filter(a => a.kind === "final").slice().reverse() ?? [];
        const pageLabel = esc(topic.label);
        const resumenPdf = summaryOf(topic);
        const pdfCompleto = pdfAvailable(topic)
          ? button(`Temario completo · ${topic.pages} pág. (PDF)`, "pdf", "", false, "soft gt-pdf-completo") : "";
        const paso = resolverPaso();
        const tituloDe = sid => sections.get(sid)?.title ?? "";
        const local = topicOffline?.(topic);
        const guardar = !local ? "" : `<div class="row space wrap">${local.saved
          ? '<span class="sub">Guardado en este dispositivo: se puede estudiar sin conexión.</span>'
          : button(`Guardar este tema sin conexión · ${local.size}`, "offline", "", false, "soft")}</div>
          <p class="sub" role="status" data-gt-offline></p>`;
        const pasoPrincipal = paso.tipo === "final"
          ? button(current?.active.final ? `Continuar test final · ${current.active.final.answers.length}/${current.active.final.items.length}` :
              finalCount < 15 ? `Test final del tema (${finalCount} preguntas) ›` : "Test final del tema ›", "step", "", true, "lime")
          : paso.tipo === "control"
            ? button(paso.retry ? `Retomar repaso de fallos · ${paso.retry.answers.length}/${paso.retry.items.length} ›` :
                current?.active[paso.sid] ? `Retomar control · ${tituloDe(paso.sid)} · ${current.active[paso.sid].answers.length}/${current.active[paso.sid].items.length} ›` :
                `Ir al control · ${tituloDe(paso.sid)} ›`, "step", "", true, "lime")
            : paso.tipo === "leer"
              ? button(`${current?.section === paso.sid && (current.positions[paso.sid] ?? 0) > 0 ? "Seguir leyendo" : "Leer"} · ${tituloDe(paso.sid)} ›`, "step", "", true, "lime")
              : button("Leer de nuevo ›", "read", route.sections[0].id, true, "lime");
        const accesoFinal = bank.size && paso.tipo !== "final"
          ? `<div class="panel space">${tileButton(`<span class="node" aria-hidden="true">≡</span><span class="grow"><strong>Test final del tema</strong><small style="display:block">${esc(finalButtonLabel())}</small></span>${chev}`, "start", "final")}</div>` : "";
        display(`<header class="bar" style="background:var(--of-sheet);border-bottom:1px solid var(--of-edge)"><div class="frame split" style="min-height:64px;padding:0 var(--of-gutter)">
            ${button("‹ Temas", "catalog", "", false, "link")}</div></header>
          <div class="page">
          <p class="eyebrow">${pageLabel}</p><h1 class="tight">${esc(topic.title)}</h1>
          <div class="split space wrap"><span>${n} de ${route.sections.length} apartados leídos</span><span class="sub">${assessed} de ${available} controles</span></div>
          <div class="tight"><progress value="${n}" max="${route.sections.length}" aria-label="Apartados leídos"></progress></div>
          <div class="row space wrap">${pasoPrincipal}${cards.length ? button("Repaso rápido", "cards", "", false, "link gt-repaso-link") : ""}</div>
          ${pdfCompleto || resumenPdf ? `<div class="row space wrap">${pdfCompleto}${resumenPdf ? button(`Resumen breve · ${resumenPdf.pages} pág. (PDF)`, "resumen", "", false, "soft gt-resumen") : ""}</div>` : ""}
          ${guardar}
          <h2 class="gap">Ruta de estudio</h2>
          <div class="route panel space" role="list">
          ${(() => {
            // U8 (consenso astra 5): subtítulos discretos por función editorial
            // (Repaso / Desarrollo / Esquema y claves / Práctica) sin cambiar el
            // orden, los números ni las anclas; con un solo grupo no hay cabeceras.
            const conGrupos = new Set(route.sections.map(grupoApartado)).size > 1;
            let grupoPrevio = null;
            const filas = grupo => {
              const cabecera = conGrupos && grupo !== grupoPrevio
                ? `<p class="gt-route-group" role="presentation">${esc(etiquetaGrupoApartado[grupo])}</p>` : "";
              grupoPrevio = grupo;
              return cabecera;
            };
            return route.sections.map((s, i) => {
            const done = latest(current, "checkpoint", s.id);
            const state = routeNodeState({ read: current?.read.includes(s.id), done,
              active: current?.active[s.id], hasQuestions: countCheckpoint(s) > 0,
              sinControl: s.sinControl, current: paso.sid === s.id });
            const node = state.done
              ? `<span class="node done" aria-hidden="true">${icoCheck}</span>`
              : `<span class="node" aria-hidden="true">${String(i + 1).padStart(2, "0")}</span>`;
            // Sin fila resaltada: la única acción principal es el botón de arriba.
            // Las filas futuras no repiten «Por leer»: el estado queda en el
            // nombre accesible. La señal visible es tener control (cuántas
            // preguntas), no la ausencia de control en los apartados de lectura.
            const nControl = countCheckpoint(s);
            const etiqueta = state.label === "Por leer"
              ? (nControl ? `<span class="label">Control · ${nControl} preg.</span>`
                : `<span class="sr-only">${esc(state.label)}</span>`)
              : `<span class="label ${state.tone}">${esc(state.label)}</span>`;
            return filas(grupoApartado(s)) + tileButton(`${node}<strong class="grow">${esc(s.title)}</strong>
              ${etiqueta}${chev}`,
              "read", s.id, "");
          }).join("");
          })()}</div>
          ${accesoFinal}
          </div>`, dispatch);
      }

      function finalButtonLabel() {
        return current?.active.final ? `A medias · ${current.active.final.answers.length} de ${current.active.final.items.length} respondidas` :
          finalCount < 15 ? `${finalCount} preguntas disponibles` : "15 preguntas · Corrección al terminar";
      }

      async function readChapter(sid, where = "saved") {
        await stopReading();
        if (stamp !== version) return;
        const section = sections.get(sid);
        if (!section) return overview();
        // Solo los saltos del buscador lo mantienen abierto y no cuentan como
        // lectura; cualquier otra navegación lo da por terminado.
        const buscando = where === "buscar";
        if (!buscando) { busqueda = null; lastChapter = sid; }
        const index = route.sections.indexOf(section);
        const offset = where === "top" || buscando ? 0 : current?.positions[sid] ?? 0;
        if (!buscando) current = await progress.storeGuidedPosition(topic.id, sid, offset);
        if (stamp !== version) return;
        const attempted = current.active[sid];
        const done = latest(current, "checkpoint", sid);
        const totalControl = countCheckpoint(section);
        const hayControl = totalControl > 0;
        const esUltima = index === route.sections.length - 1;
        let nextLabel = esUltima ? (bank.size ? "Ir al test final" : "Terminar") : "Siguiente apartado";
        if (esUltima) {
          // Regla única U6-G2 en el pie de la última sección: si queda un
          // control pendiente o aplazado (este apartado cuenta como leído
          // porque «siguiente» lo marca al salir), el pie ofrece ese control
          // antes que el test final; dispatch("next") lo hace efectivo al
          // llegar al final del recorrido.
          const pendiente = route.sections.find(s => countCheckpoint(s) > 0 &&
            !latest(current, "checkpoint", s.id) && (current?.read.includes(s.id) || s.id === sid));
          if (pendiente) nextLabel = `Ir al control · ${pendiente.title}`;
        }
        const readingHtml = sectionReadingHtml(section);
        const bodyHtml = cuerpoApartado(section);
        const hasClaveBox = readingHtml?.includes('data-box="clave"') ?? false;
        const hasExamenBox = readingHtml?.includes('data-box="examen"') ?? false;
        const pdfLabel = `PDF${section.page ? ` · pág. ${esc(section.page)}` : ""}`;
        // Cierre del apartado (U7-i1, consenso astra 1): un solo camino.
        // Con control pendiente o a medias, la tarjeta ofrece el botón
        // principal del control y un único enlace secundario, «Aplazar
        // control y seguir» (dispatch "next": marca el apartado como
        // leído y sigue; el pendiente queda para resolverPaso/
        // siguientePaso, que lo devuelven antes que el test final). Con
        // el control ya hecho, el avance es el botón principal de la
        // tarjeta. Sin control no se pinta la tarjeta vacía: el avance
        // va directo en el pie. Cuando hay tarjeta, el pie no repite el
        // avance: conserva solo «‹ Apartado anterior» como enlace
        // discreto (y nada si es el primer apartado).
        const tarjetaControl = hayControl ? `<section id="guided-checkpoint" class="guided-checkpoint compact-checkpoint" tabindex="-1">
            <div class="split wrap">
              <div><p class="eyebrow">Control del apartado · ${totalControl} preguntas</p>
              <p class="sub tight">${done ? `Último resultado · ${done.correct}/${done.total} aciertos.` :
                attempted ? `Control a medias · ${attempted.answers.length} de ${attempted.items.length} respondidas.` :
                `Responde y consulta la explicación.`}</p></div>
              <div class="actions">${done
                ? `${button(`${nextLabel} ›`, "next", sid, false, "primary gt-avance")}${button("Repetir control", "start", sid, false, "soft")}`
                : attempted ? `${button(`Retomar control (${attempted.answers.length}/${attempted.items.length}) ›`, "start", sid, false, "primary gt-avance")}${button("Aplazar control y seguir", "next", sid, false, "link")}`
                : `${button(`Empezar control (${totalControl}) ›`, "start", sid, false, "primary gt-avance")}${button("Aplazar control y seguir", "next", sid, false, "link")}`}</div>
            </div>
            ${done ? `<div class="tight">${button("Ver resultado", "result", done.id, false, "link")}</div>` : ""}
            </section>` : "";
        const pieLectura = hayControl && !index ? "" :
          `<footer class="split gap wrap guided-reader-foot${hayControl ? "" : " gt-foot-avance"}">${index ? button("‹ Apartado anterior", "read", route.sections[index - 1].id, false, "link") : "<span></span>"}${hayControl ? "" : button(`${nextLabel} →`, "next", sid, false, "lime gt-avance")}</footer>`;
        const host = display(`<header class="stickybar guided-reader-head">
            <div class="frame split">
              ${button("‹ Índice", "overview", "", false, "link")}
              <span class="sub wide">${esc(topic.label)} · Apartado ${index + 1} de ${route.sections.length}</span><span class="sub gt-posicion" aria-label="Apartado ${index + 1} de ${route.sections.length}">${index + 1}/${route.sections.length}</span>
              <div class="row">${button("Enfoque", "focus", "", false, "soft")}
              ${pdfAvailable(topic) ? button(pdfLabel, "pdf", sid, false, "soft") : ""}
              <details class="gt-reader-more">
                <summary aria-label="Más acciones de la lectura"><span aria-hidden="true">⋯</span><span class="sr-only">Más acciones de la lectura</span></summary>
                <div class="gt-more-list">
                  <button type="button" data-letra="-1">A− <small>Reducir letra</small></button>
                  <button type="button" data-letra="1">A+ <small>Aumentar letra</small></button>
                  <button type="button" data-buscar>Buscar en el tema</button>
                </div>
              </details></div>
            </div>
            <div class="gt-buscar" hidden>
              <input type="search" id="gt-buscar-texto" aria-label="Buscar en el tema" placeholder="Buscar en el tema…" autocomplete="off" enterkeyhint="search">
              <output id="gt-buscar-cuenta" aria-live="polite"></output>
              <button type="button" data-hallar="-1" aria-label="Anterior coincidencia">‹</button>
              <button type="button" data-hallar="1" aria-label="Siguiente coincidencia">›</button>
              <button type="button" data-cerrar-buscar aria-label="Cerrar búsqueda">${icoCross}</button>
            </div>
            <progress data-gt-readbar value="0" max="100" aria-label="Posición en el apartado"></progress>
          </header>
          <nav class="gt-toc" aria-label="Apartados del tema">
            <p class="eyebrow">Apartados</p>
            ${route.sections.map((s, i) => `<button type="button" class="gt-toc-item${s.id === sid ? " current" : ""}" data-guided="read" data-value="${esc(s.id)}">
              <span>${String(i + 1).padStart(2, "0")}</span>${esc(s.title)}</button>`).join("")}
          </nav>
          <div class="page focuspage">
          <article class="guided-reading gt-prose prose" tabindex="-1">
            <header><p class="eyebrow">${String(index + 1).padStart(2, "0")} &nbsp; / &nbsp; ${esc(topic.title)}</p>
            <h1 class="tight">${esc(section.title)}</h1></header>
            <div class="guided-copy">${bodyHtml}</div>
            ${hasExamenBox ? "" : examples(section.examples, bank, route, 1)}
            ${tarjetaControl}${pieLectura}
          </article></div>
          <div class="gt-margin gt-margin-l" aria-hidden="true"></div><div class="gt-margin gt-margin-r" aria-hidden="true"></div><div class="gt-margin-b" aria-hidden="true"></div>
          <div class="gt-enfoque-bar" role="group" aria-label="Enfoque">
            <span class="gt-enfoque-hint">Toca el margen para salir</span>
            ${button("Salir de Enfoque", "unfocus", "", false, "lime")}
            ${pdfAvailable(topic) ? button(pdfLabel, "pdf", sid, false, "soft") : ""}
          </div>`, dispatch, false);
        host.classList.add("reader");
        const article = host.querySelector(".guided-reading");
        prepararArticulo(article);
        aplicarLetra(article);
        // Menú ⋯ de la lectura (U8, ember 8): A−/A+ persistidos y buscador.
        const more = host.querySelector("details.gt-reader-more");
        const actualizarLetra = () => {
          const paso = letraGuardada();
          more?.querySelectorAll("[data-letra]").forEach(boton => {
            boton.disabled = Number(boton.dataset.letra) < 0 ? paso === 0 : paso === 2;
          });
        };
        more?.querySelectorAll("[data-letra]").forEach(boton => {
          boton.onclick = () => {
            const paso = Math.min(2, Math.max(0, letraGuardada() + Number(boton.dataset.letra)));
            try { localStorage.setItem(LETRA_KEY, String(paso)); } catch {}
            aplicarLetra(article);
            actualizarLetra();
          };
        });
        actualizarLetra();
        more?.addEventListener("toggle", () => {
          if (!more.open || !more.isConnected) return;
          const fuera = event => {
            if (!more.isConnected) return document.removeEventListener("click", fuera, true);
            if (!more.contains(event.target)) { more.open = false; document.removeEventListener("click", fuera, true); }
          };
          document.addEventListener("click", fuera, true);
        });
        const dispararBuscador = more?.querySelector("[data-buscar]");
        if (dispararBuscador) dispararBuscador.onclick = () => {
          abrirBuscador(host, route);
          host.querySelector("#gt-buscar-texto").focus({ preventScroll: true });
        };
        article.addEventListener("click", event => {
          const term = event.target.closest(".term");
          if (term && article.contains(term)) glossPanel(term, topic.id);
        });
        host.addEventListener("click", event => {
          if (event.target.classList?.contains("gt-margin")) mostrarBarraEnfoque(false);
        });
        lecturaActual = { host, article, sid };
        if (enfoqueActivo()) entrarEnfoque(host, article);
        else setSesion("lectura");
        const chapterSelect = host.querySelector("#guided-chapter");
        if (chapterSelect) chapterSelect.onchange = e => readChapter(e.target.value).catch(error => notify(error.message));
        const top = Math.round(window.scrollY + article.getBoundingClientRect().top);
        // Sin tarjeta de control (U7-i1) no hay destino «checkpoint»: se
        // cae a la lectura normal de abajo.
        const checkpoint = where === "checkpoint" ? host.querySelector("#guided-checkpoint") : null;
        if (checkpoint) {
          fijarScrollMargin(host, checkpoint);
          checkpoint.focus({ preventScroll: true });
          checkpoint.scrollIntoView();
        } else {
          if (!buscando) article.focus({ preventScroll: true });
          window.scrollTo(0, where === "top" || buscando ? top : offset ? top + offset : 0);
          // Los píxeles solo valen con el mismo ancho y letra: manda el bloque.
          const delta = offset ? anchorDelta(blockBoxes(article), current?.anchors?.[sid], readingLine()) : undefined;
          if (delta !== undefined) window.scrollTo(0, Math.max(0, Math.round(window.scrollY + delta)));
        }
        observer = { top, offset, section: sid, topic: topic.id, el: article, pausado: buscando };
        updateReadProgress();
        if (buscando && busqueda) abrirBuscador(host, route);
      }

      function cuerpoApartado(section) {
        const html = sectionReadingHtml(section);
        return html ? sanitizeReading(html) : section.text.map(text => reading(text)).join("");
      }

      // Mismos retoques en la lectura visible y en las copias donde se cuenta.
      function prepararArticulo(article) {
        // U9: el cuerpo del «Repaso de un vistazo» abre con «B1 · T1 · <título
        // del tema>», ya visible en el encabezado del apartado: se retira
        // en la vista (sin tocar los .tex) cuando repite ese título.
        const primeroCopia = article.querySelector(".guided-copy")?.firstElementChild;
        if (primeroCopia && esTituloTemaRepetido(primeroCopia.textContent, topic.label, topic.title))
          primeroCopia.remove();
        prepareReading(article, topic.id);
        prepararRepaso(article);
      }

      // Copia de un apartado que no está a la vista, en un documento inerte.
      const buscables = new Map();
      function articuloBuscable(section) {
        let article = buscables.get(section.id);
        if (!article) {
          article = document.implementation.createHTMLDocument("").createElement("article");
          article.innerHTML = `<header><h1>${esc(section.title)}</h1></header><div class="guided-copy">${cuerpoApartado(section)}</div>`;
          prepararArticulo(article);
          buscables.set(section.id, article);
        }
        return article;
      }

      function countCheckpoint(section) {
        return Math.min(5, new Set(section.questionIds.map(id => bank.get(id)).filter(Boolean).map(questionKey)).size);
      }

      // --- Buscador dentro del tema (U8, ember 8): helpers con acceso a
      // readChapter para saltar de apartado. El estado (query, conteos)
      // vive fuera; el DOM se rehace en cada lectura.
      function cuentaBusqueda(host, texto) {
        const cuenta = host.querySelector("#gt-buscar-cuenta");
        if (cuenta) cuenta.textContent = texto;
      }
      function mostrarMarca(host, route) {
        if (!busqueda) return;
        host.querySelectorAll("mark.gt-hallazgo.actual").forEach(mark => mark.classList.remove("actual"));
        const mark = busqueda.marcas[busqueda.actual];
        if (!mark) return;
        mark.classList.add("actual");
        for (let plegado = mark.closest("details"); plegado; plegado = plegado.parentElement.closest("details"))
          plegado.open = true;
        mark.scrollIntoView({ block: "center" });
        let previo = 0;
        for (const section of route.sections) {
          if (section.id === lecturaActual?.sid) break;
          previo += busqueda.conteos.get(section.id) ?? 0;
        }
        cuentaBusqueda(host, `${previo + busqueda.actual + 1} de ${busqueda.total}`);
      }
      // Intro y flechas: la única vía para moverse, incluso a otro apartado.
      function moverHallazgo(host, route, delta) {
        if (!busqueda) return;
        const entrada = host.querySelector("#gt-buscar-texto");
        if (entrada.value !== busqueda.query) ejecutarBusqueda(host, route, entrada.value);
        if (!busqueda.total) return;
        const marcas = busqueda.marcas;
        let i = busqueda.actual < 0 ? (delta > 0 ? 0 : marcas.length - 1) : busqueda.actual + delta;
        if (i < 0 || i >= marcas.length) {
          const destino = destinoBusqueda(route.sections.map(s => s.id), busqueda.conteos, lecturaActual?.sid, delta);
          if (!destino) return;
          if (destino !== lecturaActual?.sid) {
            busqueda.salto = delta;
            busqueda.foco = document.activeElement?.closest?.(".gt-buscar button")?.dataset.hallar ?? "";
            readChapter(destino, "buscar").catch(error => notify(error.message));
            return;
          }
          i = delta > 0 ? 0 : marcas.length - 1;
        }
        busqueda.actual = i;
        mostrarMarca(host, route);
      }
      // Cuenta en todo el tema y marca el apartado abierto, sin moverse.
      function ejecutarBusqueda(host, route, texto) {
        if (!busqueda) return;
        clearTimeout(busqueda.espera);
        desmarcarHallazgos(host);
        Object.assign(busqueda, { query: texto, marcas: [], actual: -1, total: 0, conteos: new Map() });
        const consulta = plegarBusqueda(texto).plegado.trim();
        if (consulta.length < 2) return cuentaBusqueda(host, "");
        for (const section of route.sections) {
          let n = 0;
          if (section.id === lecturaActual?.sid) {
            busqueda.marcas = destacarHallazgos(lecturaActual.article, consulta);
            n = busqueda.marcas.length;
          } else {
            for (const nodo of nodosBuscables(articuloBuscable(section))) n += rangosBusqueda(nodo.nodeValue, consulta).length;
          }
          if (n) { busqueda.conteos.set(section.id, n); busqueda.total += n; }
        }
        cuentaBusqueda(host, busqueda.total ? `${busqueda.marcas.length} aquí de ${busqueda.total}` : "Sin resultados");
      }
      // Abre la barra: desde ⋯ (primera vez) o al repintar tras un salto.
      function abrirBuscador(host, route) {
        const barra = host.querySelector(".gt-buscar");
        const entrada = barra?.querySelector("input");
        if (!barra || !entrada) return;
        host.querySelector("details.gt-reader-more")?.removeAttribute("open");
        if (!busqueda) {
          // Se guarda el punto de partida y se deja de registrar el scroll.
          const y = window.scrollY;
          flush().catch(error => notify(error.message));
          if (observer) {
            const offset = Math.max(0, Math.round(y - observer.top));
            const anchor = anchorOf(observer.el, offset);
            current.positions[observer.section] = offset;
            if (anchor) current.anchors = { ...current.anchors, [observer.section]: anchor };
            else if (current.anchors) delete current.anchors[observer.section];
            observer.pausado = true;
          }
          busqueda = { query: "", marcas: [], actual: -1, total: 0, conteos: new Map(), salto: 0, foco: "",
            espera: 0, origen: { sid: lecturaActual?.sid, y }, cerrar: null };
        }
        busqueda.cerrar = () => {
          if (!host.isConnected) return;
          clearTimeout(busqueda.espera);
          const { sid, y } = busqueda.origen;
          if (lecturaActual?.sid !== sid) {
            readChapter(sid).catch(error => notify(error.message));
            return;
          }
          desmarcarHallazgos(host);
          barra.hidden = true;
          window.scrollTo(0, y);
          reanudarSeguimiento();
        };
        barra.hidden = false;
        entrada.value = busqueda.query;
        entrada.oninput = () => {
          clearTimeout(busqueda?.espera);
          if (busqueda) busqueda.espera = setTimeout(() => {
            if (entrada.isConnected) ejecutarBusqueda(host, route, entrada.value);
          }, 180);
        };
        entrada.onkeydown = event => {
          if (event.key === "Enter") { event.preventDefault(); moverHallazgo(host, route, event.shiftKey ? -1 : 1); }
        };
        barra.querySelector('[data-hallar="-1"]').onclick = () => moverHallazgo(host, route, -1);
        barra.querySelector('[data-hallar="1"]').onclick = () => moverHallazgo(host, route, 1);
        barra.querySelector("[data-cerrar-buscar]").onclick = () => cerrarBuscador();
        ejecutarBusqueda(host, route, busqueda.query);
        const { salto, foco } = busqueda;
        if (!salto) return;
        busqueda.salto = 0;
        (foco ? barra.querySelector(`[data-hallar="${foco}"]`) : entrada).focus({ preventScroll: true });
        // Un salto pedido pinta como mucho una vez: sin marcas, se queda y avisa.
        if (!busqueda.marcas.length) return cuentaBusqueda(host, "Sin marcas aquí");
        busqueda.actual = salto > 0 ? 0 : busqueda.marcas.length - 1;
        mostrarMarca(host, route);
      }

      // Enfocar es ponerse a leer: el buscador termina sin volver atrás y el
      // apartado a la vista pasa a ser la lectura actual.
      async function leerDondeSeEsta() {
        if (!busqueda || !lecturaActual) return;
        const { host, sid } = lecturaActual;
        clearTimeout(busqueda.espera);
        desmarcarHallazgos(host);
        host.querySelector(".gt-buscar").hidden = true;
        busqueda = null;
        lastChapter = sid;
        reanudarSeguimiento();
        if (!observer) return;
        const offset = Math.max(0, Math.round(window.scrollY - observer.top));
        current = await progress.storeGuidedPosition(topic.id, sid, offset, false, true, anchorOf(observer.el, offset));
      }

      async function start(kind, sid = null, result = null, replace = false) {
        await stopReading();
        if (stamp !== version) return;
        if (sid) {
          current = await progress.storeGuidedPosition(topic.id, sid, current?.positions[sid] ?? 0, true);
          if (stamp !== version) return;
        }
        const key = guidedAttemptKey(kind, sid);
        let attempt = current?.active[key];
        if (attempt && kind === "retry" && result && attempt.from !== result.id) replace = true;
        if (!attempt || replace) {
          const previous = latest(current, kind, sid)?.items.map(item => item.id);
          const items = result ? result.items.filter((item, index) => !result.answers[index].correct && bank.has(item.id)) :
            sampleGuided(route, bank, kind, sid, previous);
          if (!items.length) return notify("No hay preguntas disponibles para esta tanda.");
          attempt = makeGuidedAttempt(kind, sid, items);
          if (result) attempt.from = result.id;
          current = await progress.startGuidedAttempt(topic.id, key, attempt, replace);
          if (stamp !== version) return;
          attempt = current.active[key];
        }
        if (attempt.items.some(item => !bank.has(item.id))) {
          display(`<h1>El banco de preguntas ha cambiado</h1><p>Puedes empezar otra tanda con la edición actual.</p>
            ${actions(button("Empezar otra tanda", "replace", "", true), overviewButton())}`,
            (action) => action === "replace" ? start(kind, sid, result, true) : overview());
          return;
        }
        question(attempt, attempt.answers.length);
      }

      function question(attempt, index, answer = null, finished = null) {
        lecturaActual = null;
    busqueda = null;
        setSesion("lectura");
        const item = attempt.items[index];
        const q = bank.get(item.id);
        const final = attempt.kind === "final";
        const name = final ? "Test final del tema" : attempt.kind === "retry" ? "Repaso de fallos" : "Comprueba lo aprendido";
        const itemSection = item.section ? sections.get(item.section) : null;
        const kindLabel = attempt.kind === "checkpoint" ? "Control" : final ? "Test final" : "Repaso de fallos";
        const paginaPdf = itemSection?.page ?? route.sections.find(s => s.page)?.page ?? topic.overviewPage;
        const textoFuente = sourceText(q);
        const fuente = fuenteLegible(textoFuente);
        const urlFuente = /^https?:\/\//i.test(textoFuente.trim()) ? textoFuente.trim() : "";
        const accionesCorreccion = answer ? `<div class="split gap wrap gt-corr-actions">
            <div class="row wrap">
            ${itemSection ? button("Leer el apartado", "read-section", item.section, false, "link") : ""}
            ${pdfAvailable(topic) ? (itemSection
              ? button(`PDF${itemSection.page ? ` · pág. ${esc(itemSection.page)}` : ""}`, "pdf-section", item.section, false, "soft")
              : button(paginaPdf ? `PDF · pág. ${esc(paginaPdf)}` : "PDF", "pdf-pregunta", "", false, "soft")) : ""}
            </div>
            ${button(finished ? "Ver resultado ›" : "Siguiente pregunta ›", "advance", "", false, "lime gt-avance")}
          </div>` : "";
        const host = display(`<header class="stickybar guided-quiz-header">
            <div class="frame split">
              ${button(attempt.section ? "‹ Volver al apartado" : "‹ Guardar y salir", "pause", "", false, "link")}
              <strong>Pregunta ${index + 1} de ${attempt.items.length}</strong>
            </div>
            <progress value="${answer ? index + 1 : index}" max="${attempt.items.length}" aria-label="Preguntas respondidas"></progress>
          </header>
          <div class="page focuspage">
          <article class="guided-question" tabindex="-1">
            <p class="eyebrow">${kindLabel} · ${esc(topic.label)} &nbsp; / &nbsp; ${esc(item.section ? item.title : topic.title)}</p>
            <h1 class="prompt space">${questionPrompt(q.e)}</h1>
            ${context(q, route)}
            <div class="options">${questionOptions(q, answer?.choice, Boolean(answer))}</div>
            ${answer ? correction(q, answer, false) + accionesCorreccion + distractores(q, answer) +
              (fuente ? `<p class="tight"><small>${urlFuente
                ? `<a href="${esc(urlFuente)}" title="${esc(urlFuente)}" target="_blank" rel="noopener">Fuente: ${esc(fuente)} ↗</a>`
                : `Fuente: ${esc(fuente)}`}</small></p>` : "") : ""}
          </article></div>`, action => {
          if (action === "pause") return attempt.section ? readChapter(attempt.section, "checkpoint") : overview();
          if (action === "advance") return finished ? resultView(finished) : question(attempt, index + 1);
          if (action === "read-section") return readChapter(item.section, "top");
          if (action === "pdf-section") { const s = sections.get(item.section); return openPdf(topic, s.page, { offset: s.offset }); }
          if (action === "pdf-pregunta") return openPdf(topic, paginaPdf);
        });
        if (answer) {
          mostrarDescarteElegido(host);
          const feedback = host.querySelector(".guided-correction");
          if (feedback) {
            prepareReading(feedback, topic.id);
            enlazarTerminos(feedback, topic.id);
          }
          host.querySelectorAll(".gt-why-chosen, .guided-distractors").forEach(scope => {
            prepareReading(scope, topic.id);
            enlazarTerminos(scope, topic.id);
          });
          if (feedback) {
            feedback.tabIndex = -1;
            fijarScrollMargin(host, feedback);
            feedback.focus({ preventScroll: true });
            feedback.scrollIntoView({ block: "nearest" });
            // Al revelar la corrección, la barra local no debe tapar la
            // primera línea del enunciado: si el prompt quedó bajo la barra
            // fija, se retrocede justo lo necesario (la corrección sigue
            // visible completa en el viewport).
            const prompt = host.querySelector(".prompt");
            const barra = host.querySelector(".stickybar");
            if (prompt && barra) {
              const delta = barra.getBoundingClientRect().bottom - prompt.getBoundingClientRect().top + 8;
              if (delta > 0 && feedback.getBoundingClientRect().bottom + delta <= window.innerHeight - 8)
                window.scrollTo(0, window.scrollY - delta);
            }
          }
          return;
        }
        const controls = [...host.querySelectorAll("[data-choice]")];
        controls.forEach(control => {
          control.onclick = async () => {
            controls.forEach(item => { item.disabled = true; });
            try {
              const key = guidedAttemptKey(attempt.kind, attempt.section);
              const choice = Number(control.dataset.choice);
              current = await progress.storeGuidedAnswer(topic.id, key, attempt, index, q, choice);
              refreshCards().catch(() => {});
              if (stamp !== version || !host.isConnected) return;
              const finished = current.history.find(entry => entry.id === attempt.id);
              const updated = finished ?? current.active[key];
              if (updated?.id !== attempt.id || !updated.answers[index]) return overview();
              if (final) finished ? resultView(finished) : question(updated, index + 1);
              else question(updated, index, updated.answers[index], finished);
            } catch (error) {
              notify(error.message);
              controls.forEach(item => { item.disabled = false; });
            }
          };
        });
      }

      function resultView(run) {
        lecturaActual = null;
    busqueda = null;
        setSesion("lectura");
        const esFinal = run.kind === "final";
        const title = esFinal ? "Resultado del test final" : run.kind === "retry" ? "Resultado del repaso" : "Resultado del apartado";
        const misses = run.total - run.correct;
        const groups = [...run.groups].sort((a, b) => Number(Boolean(b.section)) - Number(Boolean(a.section)) ||
          a.correct / a.total - b.correct / b.total || b.total - a.total);
        const weakest = weakestGroup(groups);
        const canRetry = misses && run.items.some((item, index) => !run.answers[index].correct && bank.has(item.id));
        const scoreLabel = esFinal ? notes(run) : `${run.correct}/${run.total}`;
        const scoreSub = esFinal ? "sobre 10" : "aciertos";
        const hint = esFinal
          ? (misses ? `${misses} ${misses === 1 ? "fallo" : "fallos"}${weakest ? ` en ${esc(weakest.title.replace(/\.$/, ""))}` : ""}. Empieza por ${weakest ? esc(weakest.title.replace(/\.$/, "")) : "el apartado con más fallos"}.` :
              "Sin fallos. Tema completado.")
          : (misses ? `${misses} ${misses === 1 ? "fallo" : "fallos"} en este apartado. Revísalos abajo o sigue adelante.` :
              "Sin fallos. Puedes seguir con el siguiente apartado.");
        // Una sola acción principal según el tipo de resultado; el resto son
        // enlaces secundarios (revisar fallos, volver a leer).
        const temaIdx = run.section ? route.sections.findIndex(s => s.id === run.section) : -1;
        const esUltimo = temaIdx >= 0 && temaIdx === route.sections.length - 1;
        let principal = "";
        if (run.section) {
          // Regla única U6-G2 también al cerrar el control de la última
          // sección: un control pendiente o aplazado va antes que el final.
          const pasoUltimo = esUltimo ? resolverPaso() : null;
          principal = esUltimo && pasoUltimo?.tipo === "control" && pasoUltimo.sid
            ? button(`Ir al control · ${sections.get(pasoUltimo.sid)?.title ?? ""} ›`, "step", "", false, "lime gt-avance")
            : esUltimo && pasoUltimo?.tipo === "control" && pasoUltimo.retry
              ? button(`Retomar repaso de fallos · ${pasoUltimo.retry.answers.length}/${pasoUltimo.retry.items.length} ›`, "step", "", false, "lime gt-avance")
              : esUltimo && bank.size
            ? button(finalCount < 15 ? `Test final del tema (${finalCount} preguntas) ›` : "Test final del tema (15 preguntas) ›", "next", run.section, false, "lime gt-avance")
            : esUltimo ? button("Ir al índice ›", "overview", "", false, "lime gt-avance")
            : button("Siguiente apartado ›", "next", run.section, false, "lime gt-avance");
        } else if (esFinal && misses && canRetry) {
          principal = button(`${current?.active.retry?.from === run.id ? "Continuar repaso" : "Repasar fallos"} (${misses}) ›`, "retry", run.id, false, "lime gt-avance");
        } else if (esFinal) {
          const catalogo = directory().pdfTopics.filter(t => t.guided && t.program === topic.program);
          const siguienteTema = catalogo[catalogo.findIndex(t => t.id === topic.id) + 1];
          principal = siguienteTema && packAvailable(siguienteTema)
            ? button(`Siguiente tema · ${esc(siguienteTema.label)} ›`, "next-topic", siguienteTema.id, false, "lime gt-avance")
            : button("Volver a Temas ›", "catalog", "", false, "lime gt-avance");
        } else {
          principal = button("Volver a la lectura ›", "read", lastChapter, false, "lime gt-avance");
        }
        // U8 (consenso astra 2): en el control del apartado, la corrección de
        // las falladas va PRIMERO (la primera abierta) y el avance después;
        // el botón «Ver los fallos» sobra ahí porque ya están a la vista.
        const fallosPrimero = Boolean(run.section) && misses > 0;
        const verFallos = misses && !fallosPrimero ? button(`Ver los ${misses} fallos`, "ver-fallos", "", false, "soft") : "";
        const secundarias = `${verFallos}
          ${run.section ? button("Volver a leer el apartado", "review-section", run.section, false, "link") : ""}
          ${run.section ? "" : button("Índice del tema", "overview", "", false, "link")}`;
        let primeraAbierta = true;
        const fallos = misses ? `<h2 class="${fallosPrimero ? "space" : "gap"}" id="guided-fallos" tabindex="-1">Corrección de los fallos</h2>
            <section class="panel space guided-examples">
            ${run.items.map((item, index) => {
              const q = bank.get(item.id), answer = run.answers[index];
              if (!answer || answer.correct || !q) return "";
              const abierta = fallosPrimero && primeraAbierta;
              primeraAbierta = false;
              return `<details class="guided-example"${abierta ? " open" : ""}><summary class="gt-tile tilelike"><strong class="grow">${questionPrompt(q.e)}</strong>${chev}</summary>
                <div class="guided-example-body inside">${context(q, route)}${correction(q, answer)}
                <p><b>Tu respuesta</b> ${inline(q.o[answer.choice])}</p>
                ${distractores(q, answer)}
                ${sections.has(item.section) ? button("Leer el apartado", "review-section", item.section, false, "link") : ""}</div></details>`;
            }).join("")}</section>` : "";
        const desglose = groups.length > 1 ? `<div class="split gap wrap"><h2>Desglose por apartado</h2><small>Aciertos / preguntas</small></div>
          <section class="panel space guided-section-index">
            ${groups.map(group => {
              const groupMisses = group.total - group.correct;
              return `<div class="gt-tile breakdown ${groupMisses ? "miss" : ""}">
                <div class="grow"><strong>${esc(group.title)}</strong>
                  ${groupMisses ? `<small>${groupMisses} ${groupMisses === 1 ? "fallo" : "fallos"} · Volver a leer</small>` : `<small>${group.correct}/${group.total} aciertos</small>`}</div>
                <progress value="${group.correct}" max="${group.total}" aria-label="Aciertos en ${esc(group.title)}"></progress>
                <b>${group.correct}/${group.total}</b>
                ${sections.has(group.section) ? tileButton(chev, "review-section", group.section, "tilelike") : "<span></span>"}
                </div>`;
            }).join("")}</section>` : "";
        const host = display(`<header style="background:var(--of-sheet);border-bottom:1px solid var(--of-edge)"><div class="frame split" style="min-height:64px;padding:0 var(--of-gutter)">
            ${button("‹ Índice del tema", "overview", "", false, "link")}
            <span class="sub wide">${esc(topic.label)}</span></div></header>
          <div class="page">
          <p class="eyebrow">${esc(topic.title)}</p><h1 class="tight">${title}</h1>
          <section class="feature gap guided-result-head"><div class="row wrap" style="gap:clamp(16px,4vw,36px)">
            <div class="score guided-score" style="--value:${percentOf(run.correct, run.total)}%" role="img" aria-label="Nota ${scoreLabel} ${scoreSub}">
              <strong>${esc(scoreLabel)}</strong><span>${esc(scoreSub)}</span></div>
            <div class="grow" style="min-width:210px"><h2>${run.correct} de ${run.total} aciertos</h2>
              <p class="tight sub">${hint}</p>
              ${proposalNote(run.items.map(item => bank.get(item.id)).filter(Boolean))}
              <p class="tight sub">${Number.isFinite(+new Date(run.date)) ? date.format(run.date) : "Fecha no disponible"}</p>
            </div></div></section>
          ${fallosPrimero ? fallos : ""}
          <div class="row ${fallosPrimero ? "gap" : "space"} wrap">${principal}${secundarias}</div>
          ${desglose}
          ${fallosPrimero ? "" : fallos}
          </div>`, dispatch);
        mostrarDescarteElegido(host);
        host.querySelectorAll(".guided-example-body").forEach(body => {
          prepareReading(body, topic.id);
          enlazarTerminos(body, topic.id);
        });
      }

      function quickReview() {
        lecturaActual = null;
    busqueda = null;
        setSesion("lectura");
        display(`<div class="page stack">${button("‹ Índice del tema", "overview", "", false, "link")}
          <header class="guided-header"><p class="eyebrow">${esc(topic.label)}</p><h1 class="tight">Repaso rápido</h1>
          <p class="sub tight">${esc(topic.title)}</p></header>
          <section class="guided-review-card stack"><p>Ficha ${cardIndex + 1} de ${cards.length}</p>
          ${cardMarkup(cards[cardIndex])}
          ${actions(cardIndex > 0 ? button("Anterior", "previous-card") : "",
          cardIndex < cards.length - 1 ? button("Siguiente ficha", "next-card", "", true) : button("Volver al tema", "overview", "", true))}</section></div>`, dispatch);
      }

      async function keepOffline() {
        const status = main.querySelector("[data-gt-offline]");
        const say = text => { if (status) status.textContent = text; };
        say("Preparando descarga…");
        try {
          await saveTopic(topic, (bytes, total) => say(`Descargando · ${Math.round(bytes / total * 100)} %`));
        } catch (error) { return say(error.message); }
        // Si entretanto se pasó a otra pantalla, solo se avisa.
        if (stamp !== version || !status?.isConnected) return notify("Tema guardado para estudiar sin conexión.");
        overview();
        const done = main.querySelector("[data-gt-offline]");
        if (done) done.textContent = "Descarga lista sin conexión.";
      }

      async function dispatch(action, value) {
        if (action === "practice10") return practiceTopic?.(topic);
        if (action === "downloads") return goView?.("downloads");
        if (action === "catalog") return catalog();
        if (action === "offline") return keepOffline();
        if (action === "resumen") { const resumen = summaryOf(topic); return resumen && openPdf(resumen, 1, { resume: true }); }
        if (action === "pdf") {
          const section = sections.get(value);
          return section
            ? openPdf(topic, section.page, { offset: section.offset })
            : openPdf(topic, topic.overviewPage || topic.quickPage || 1, { resume: true });
        }
        if (action === "read") return readChapter(value);
        if (action === "review-section") return readChapter(value, "top");
        if (action === "start") return value === "final" ? start("final") : start("checkpoint", value);
        if (action === "focus") {
          if (!lecturaActual) return;
          const guardado = leerDondeSeEsta();
          entrarEnfoque(lecturaActual.host, lecturaActual.article);
          return guardado;
        }
        if (action === "unfocus") return salirEnfoque();
        if (action === "next-topic") return open(value, false);
        if (action === "step") {
          const paso = resolverPaso();
          if (paso.tipo === "final") return start("final");
          if (paso.tipo === "control" && paso.retry)
            return start("retry", null, current?.history.find(h => h.id === paso.retry.from) ?? null);
          if (paso.tipo === "control") return start("checkpoint", paso.sid);
          if (paso.tipo === "leer") return readChapter(paso.sid);
          return overview();
        }
        await stopReading();
        if (stamp !== version) return;
        if (action === "overview") return overview();
        if (action === "cards") { cardIndex = 0; return quickReview(); }
        if (action === "next-card") { cardIndex++; return quickReview(); }
        if (action === "previous-card") { cardIndex--; return quickReview(); }
        if (action === "ver-fallos") {
          const destino = main.querySelector("#guided-fallos");
          if (destino) {
            fijarScrollMargin(main.querySelector(".guided"), destino);
            destino.scrollIntoView();
            destino.focus({ preventScroll: true });
          }
          return;
        }
        if (action === "result") return resultView(current.history.find(run => run.id === value));
        if (action === "retry") return start("retry", null, current.history.find(run => run.id === value));
        if (action === "next") {
          const section = sections.get(value);
          current = await progress.storeGuidedPosition(topic.id, value, current?.positions[value] ?? 0, true);
          if (stamp !== version) return;
          const next = route.sections[route.sections.indexOf(section) + 1];
          if (next) return readChapter(next.id);
          // Al salir de la última sección ya está marcada como leída:
          // resolverPaso manda (regla única U6-G2) y un control pendiente
          // o aplazado va antes que el test final, como en Inicio/Índice.
          const paso = resolverPaso();
          if (paso.tipo === "control" && paso.retry)
            return start("retry", null, current?.history.find(h => h.id === paso.retry.from) ?? null);
          if (paso.tipo === "control" && paso.sid) return start("checkpoint", paso.sid);
          if (paso.tipo === "leer" && paso.sid) return readChapter(paso.sid);
          if (paso.tipo === "final" && bank.size) return start("final");
          return overview();
        }
      }

      if (resume) {
        const paso = resolverPaso();
        if (paso.tipo === "final") await start("final");
        else if (paso.tipo === "control" && paso.retry)
          await start("retry", null, current?.history.find(h => h.id === paso.retry.from) ?? null);
        else if (paso.tipo === "control") await start("checkpoint", paso.sid);
        else if (paso.tipo === "leer") await readChapter(paso.sid);
        else overview();
      } else overview();
    } catch (error) {
      if (stamp === version) display(`<h1>${esc(topic.title)}</h1><p role="alert">${esc(error.message)}</p>
        ${actions(button("Todos los temas", "catalog"), button("Ir a Descargas", "downloads"))}`,
        action => action === "downloads" ? goView?.("downloads") : catalog());
    }
  }

  return { catalog, open, leave };
}

