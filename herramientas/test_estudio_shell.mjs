import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const read = async path => readFile(new URL(`../app/${path}`, import.meta.url), "utf8");

test("armazón U2a: barra inferior de 5 destinos y hoja Más", async () => {
  const html = await read("estudio.html");
  const mjs = await read("estudio.mjs");
  for (const view of ["home", "guided", "study", "review"]) {
    assert.match(html, new RegExp(`id="primary-nav"[\\s\\S]*data-view="${view}"`));
  }
  assert.match(html, /id="mas-toggle"[^>]*aria-haspopup="dialog"/);
  assert.match(html, /id="mas-sheet"/);
  for (const view of ["exam", "agenda", "cases", "library", "priorities", "progress", "downloads"]) {
    assert.match(html, new RegExp(`id="mas-sheet"[\\s\\S]*data-view="${view}"`));
  }
  for (const theme of ["auto", "light", "dark"]) {
    assert.match(html, new RegExp(`name="of-theme" value="${theme}"`));
  }
  assert.match(html, /opofuente-tema-v1/);
  assert.match(mjs, /applyTheme/);
  // Sin preferencia guardada se sigue al sistema y se marca «Automático».
  assert.match(mjs, /localStorage\.getItem\(themeKey\) \|\| "auto"; \} catch \{ return "auto"; \}/);
  assert.match(mjs, /closeMasSheet/);
  assert.equal(html.includes("sidebar"), false);
  assert.equal(html.includes("nav-toggle"), false);
});

test("armazón U4: Más agrupado y sin accesos repetidos en la cabecera", async () => {
  const html = await read("estudio.html");
  const sheet = html.match(/id="mas-sheet"[\s\S]*?<\/section>/)?.[0] ?? "";
  assert.match(sheet, /<h3 class="mas-group-title">Práctica<\/h3>/);
  assert.match(sheet, /<h3 class="mas-group-title">Consulta<\/h3>/);
  assert.match(sheet, /<h3 class="mas-group-title">Mi estudio<\/h3>/);
  assert.match(sheet, /Descargas sin conexión/);
  assert.match(sheet, /data-view="progress"/);
  assert.match(sheet, /data-view="downloads"/);
  // En escritorio hay accesos directos en la barra lateral; en Más quedan los
  // secundarios (Mi progreso se oculta en escritorio por CSS, pero está en el DOM).
  assert.equal((html.match(/data-view="downloads"/g) ?? []).length, 1);
  const nav = html.match(/id="primary-nav"[\s\S]*?<\/nav>/)?.[0] ?? "";
  assert.match(nav, /class="navitem nav-desktop" data-view="cases"/);
  assert.match(nav, /class="navitem nav-desktop" data-view="exam"/);
  assert.match(nav, /class="navitem nav-desktop" data-view="progress"/);
  assert.match(nav, /class="navitem" data-view="home"/);
  const header = html.match(/<header class="bar shell-bar">[\s\S]*?<\/header>/)?.[0] ?? "";
  assert.equal(/data-view=/.test(header), false);
});

test("armazón U2a: Inicio con datos reales y CSS enlazados", async () => {
  const [html, mjs, tokens, shell] = await Promise.all([
    read("estudio.html"), read("estudio.mjs"), read("estudio-tokens.css"), read("estudio-shell.css"),
  ]);
  assert.match(html, /estudio-tokens\.css/);
  assert.match(html, /estudio-shell\.css/);
  assert.match(html, /<body class="of">/);
  assert.match(mjs, /Tu estudio de hoy/);
  assert.match(mjs, /siguientePaso\(libraryChoice\.program, estudios, directory\?\.pdfTopics \?\? directory\?\.guidedSummary/);
  assert.match(mjs, /allGuidedStudies\(\).*pdfTopics/s);
  assert.match(mjs, /Objetivo diario/);
  assert.match(mjs, /semana/);
  assert.match(tokens, /--of-brand: #12624e/);
  assert.match(tokens, /\[data-theme="dark"\]/);
  assert.match(tokens, /prefers-reduced-motion/);
  assert.match(shell, /\.mas-sheet/);
  assert.match(shell, /\.guided-topic/);
  assert.match(shell, /grid-template-columns: 44px/);
});

test("inicio y sesiones U4-C: siguiente paso de B, presupuesto y salida local", async () => {
  const mjs = await read("estudio.mjs");
  // Inicio consume siguientePaso(programa, estudios, temas) y reanuda con open(id, true).
  assert.match(mjs, /abrirGuiado\(paso\.temaId, true\)/);
  assert.match(mjs, /id="home-review"/);
  assert.match(mjs, /Repasar pendientes \(\$\{number\.format\(due\)\}\)/);
  assert.doesNotMatch(mjs, /home-control|home-cards|home-next|id="quick"|Después de leer/);
  // Señal de sesión del contrato: C pone practica/examen y la retira al salir.
  assert.match(mjs, /setSesion\(s\.mode === "exam" \? "examen" : "practica"\)/);
  assert.match(mjs, /class="session-exit" id="exit-session"/);
  assert.match(mjs, /function exitSession\(\)/);
  // Resultado libre: Repasar fallos manda; sin afines como acción principal.
  assert.match(mjs, /Repasar fallos \(\$\{missed\.length\}\)/);
  assert.doesNotMatch(mjs, /variant-result/);
  // Hoja de respuestas plegada con el recuento en el resumen.
  assert.match(mjs, /class="exam-sheet" id="exam-sheet"/);
  assert.match(mjs, /placeholder\.replaceWith\(previous\.sheet\);/);
  assert.match(mjs, /if \(!sheet\.open\) \{\s*grid\.replaceChildren\(\);/);
});

test("armazón U4: sesión sin marco global, una cabecera y heredados en oscuro", async () => {
  const [tokens, shell] = await Promise.all([read("estudio-tokens.css"), read("estudio-shell.css")]);
  // body[data-sesion]: sin barra inferior, sin cabecera de marca y sin huecos.
  assert.match(shell, /body\.of\[data-sesion\] \.dock/);
  assert.match(shell, /body\.of\[data-sesion\] \.shell-bar/);
  assert.match(shell, /body\.of\[data-sesion\] main \{ padding-bottom:/);
  assert.match(shell, /body\.of\[data-sesion\] \{( )?padding-left: 0/);
  assert.match(shell, /display: none/);
  // Una cabecera por pantalla: Inicio e Índice del tema ocultan la de marca.
  assert.match(shell, /\.of:has\(\.of-home\) \.shell-bar/);
  assert.match(shell, /\.of:has\(\.guided-header\) \.shell-bar/);
  // Heredados de estudio.css aliasados a los tokens solo en oscuro.
  assert.match(tokens, /--muted: var\(--of-sub\)/);
  assert.match(tokens, /--paper: var\(--of-sheet\)/);
  assert.match(tokens, /\[data-theme="dark"\] :is\(\.quiet/);
  // La ilustración de Inicio cede sitio al título en tablet vertical.
  assert.match(tokens, /@media \(max-width: 900px\)/);
  assert.match(tokens, /\.of \.session-exit/);
});

test("distracciones U5-F3: Repaso, pregunta ⋯, simulacro, Inicio, Temario y marca", async () => {
  const [mjs, shell] = await Promise.all([read("estudio.mjs"), read("estudio-shell.css")]);
  // (1) Repaso: panel con aire y una sola acción primaria (las pendientes mandan).
  assert.match(mjs, /class="panel pad pr-review"/);
  assert.match(mjs, /button\(`Repetir falladas \(\$\{number\.format\(wrong\.length\)\}\)`, "mistakes", due\.length \? "secondary" : "primary"\)/);
  assert.match(mjs, /button\("Tarjetas rápidas", "review-cards", due\.length \|\| wrong\.length \? "secondary" : "primary"\)/);
  assert.match(mjs, /button\(`Repasar pendientes \(\$\{number\.format\(due\.length\)\}\)`, "due", "primary"\)/);
  // (2) Pregunta en test: Salir visible; Marcar/Saltar/apuntes/qué repasar en el menú «⋯».
  assert.match(mjs, /class="session-exit" id="exit-session"/);
  assert.match(mjs, /class="session-more question-more" id="question-more"/);
  assert.match(mjs, /Más acciones de la pregunta/);
  assert.match(mjs, /id="mark-label"/);
  assert.match(mjs, /id="repasar-question"/);
  assert.match(mjs, /class="study-aid" id="study-aid" hidden/);
  assert.match(mjs, /questionMeta\(q, !exam && reveal\)/);
  assert.match(mjs, /aria-label="Marcar como duda"/);
  assert.match(mjs, /aria-label="Marcar como errata"/);
  // (3) Simulacro: primaria Siguiente (Entregar en la última) y resto en «Más acciones».
  assert.match(mjs, /class="session-more exam-more" id="exam-more"/);
  assert.match(mjs, /<summary>Más acciones<\/summary>/);
  assert.match(mjs, /button\("Entregar", "submit-exam", "primary"\)/);
  assert.match(mjs, /id="next">Siguiente<\/button>/);
  assert.match(mjs, /button\("Entregar simulacro", "submit-exam-sheet", "primary"\)/);
  // (4) Mi progreso sin datos: sin panel «Detalle» vacío.
  assert.match(mjs, /const hasDetail = attempts > 0/);
  assert.match(mjs, /\$\{weekPanel\(dias\)\}\$\{detalle\}/);
  // (5) Inicio sin repaso pendiente: no se pinta nada (U6-G1, ember 5).
  assert.doesNotMatch(mjs, /home-today/);
  assert.doesNotMatch(mjs, /ninguna pregunta por repasar/);
  // (6) Temario: dos acciones principales por tarjeta y el resto bajo «Más».
  assert.match(mjs, /data-guided-topic="\$\{esc\(t\.id\)\}">Estudiar<\/button>/);
  assert.match(mjs, /title="\$\{t\.pages\} páginas">\$\{t\.summary \? `Completo · \$\{t\.pages\} pág\.` : "Temario PDF"\}<\/button>/);
  assert.match(mjs, /data-summary="true" title="\$\{t\.summary\.pages\} páginas">Resumen · \$\{t\.summary\.pages\} pág\.<\/button>/);
  assert.match(mjs, /class="topic-more"><summary>Más<\/summary>/);
  // (7)+(8) Marco: la marca no se repite en Temas y <main> no deja outline al enfocar.
  assert.match(shell, /\.of:has\(\.guided-catalog-head\) \.shell-bar/);
  assert.match(shell, /\.of main#principal:focus/);
  assert.match(shell, /\.session-more-list/);
  assert.match(shell, /\.topic-more > summary/);
});

test("U6-G1 SW: shell v22 y activate purga opofuente-* salvo vigentes", async () => {
  const sw = await read("estudio-sw.mjs");
  assert.match(sw, /opofuente-estudio-shell-v70/);
  assert.doesNotMatch(sw, /opofuente-estudio-shell-v11"/);
  const handlers = {};
  const deleted = [];
  let claimed = false;
  globalThis.self = {
    registration: { scope: "https://example.test/app/" },
    location: { origin: "https://example.test" },
    addEventListener: (type, fn) => { handlers[type] = fn; },
    skipWaiting: async () => {},
    clients: { claim: async () => { claimed = true; } },
  };
  globalThis.caches = {
    keys: async () => ["opofuente-estudio-shell-v2", "opofuente-estudio-shell-v8", "opofuente-estudio-shell-v9",
      "opofuente-estudio-shell-v11", "opofuente-estudio-shell-v12", "opofuente-estudio-shell-v13", "opofuente-estudio-shell-v14", "opofuente-estudio-shell-v15", "opofuente-estudio-shell-v16", "opofuente-estudio-shell-v17", "opofuente-estudio-shell-v18", "opofuente-estudio-shell-v19", "opofuente-estudio-shell-v20", "opofuente-estudio-shell-v21", "opofuente-estudio-shell-v22", "opofuente-estudio-shell-v23", "opofuente-estudio-shell-v24", "opofuente-estudio-shell-v25", "opofuente-estudio-shell-v26", "opofuente-estudio-shell-v27", "opofuente-estudio-shell-v28", "opofuente-estudio-shell-v29", "opofuente-estudio-shell-v30", "opofuente-estudio-shell-v31", "opofuente-estudio-shell-v32", "opofuente-estudio-shell-v33", "opofuente-estudio-shell-v34", "opofuente-estudio-shell-v35", "opofuente-estudio-shell-v36", "opofuente-estudio-shell-v37", "opofuente-estudio-shell-v38", "opofuente-estudio-shell-v39", "opofuente-estudio-shell-v40", "opofuente-estudio-shell-v41", "opofuente-descargas-v1", "opofuente-descargas-indice-v1", "opofuente-estudio-v1", "otra-cache"],
    delete: async name => { deleted.push(name); },
    open: async () => { throw Error("no usado en activate"); },
    match: async () => undefined,
    has: async () => false,
  };
  await import("../app/estudio-sw.mjs");
  let waited;
  handlers.activate({ waitUntil: promise => { waited = promise; } });
  await waited;
  assert.equal(claimed, true);
  assert.deepEqual([...deleted].sort(), ["opofuente-estudio-shell-v11", "opofuente-estudio-shell-v12", "opofuente-estudio-shell-v13", "opofuente-estudio-shell-v14", "opofuente-estudio-shell-v15", "opofuente-estudio-shell-v16", "opofuente-estudio-shell-v17", "opofuente-estudio-shell-v18", "opofuente-estudio-shell-v19", "opofuente-estudio-shell-v2", "opofuente-estudio-shell-v20", "opofuente-estudio-shell-v21", "opofuente-estudio-shell-v22", "opofuente-estudio-shell-v23", "opofuente-estudio-shell-v24", "opofuente-estudio-shell-v25", "opofuente-estudio-shell-v26", "opofuente-estudio-shell-v27", "opofuente-estudio-shell-v28", "opofuente-estudio-shell-v29", "opofuente-estudio-shell-v30", "opofuente-estudio-shell-v31", "opofuente-estudio-shell-v32", "opofuente-estudio-shell-v33", "opofuente-estudio-shell-v34", "opofuente-estudio-shell-v35", "opofuente-estudio-shell-v36", "opofuente-estudio-shell-v37", "opofuente-estudio-shell-v38", "opofuente-estudio-shell-v39", "opofuente-estudio-shell-v40", "opofuente-estudio-shell-v41", "opofuente-estudio-shell-v8", "opofuente-estudio-shell-v9", "opofuente-estudio-v1"]);
});

test("U8 SW v12: indice.json sirve la copia y revalida en segundo plano", async () => {
  const handlers = {};
  const store = new Map();
  const guardada = { ok: true, cuerpo: "catalogo-viejo", json: async () => ({}) };
  const fresca = { ok: true, cuerpo: "catalogo-nuevo", clone() { return this; }, json: async () => ({ blocks: [] }) };
  store.set("https://example.test/app/estudio-datos/indice.json", guardada);
  globalThis.self = {
    registration: { scope: "https://example.test/app/" },
    location: { origin: "https://example.test" },
    addEventListener: (type, fn) => { handlers[type] = fn; },
    skipWaiting: async () => {},
    clients: { claim: async () => {} },
  };
  globalThis.caches = {
    keys: async () => [],
    delete: async () => {},
    open: async () => ({
      match: async request => store.get(request.url),
      put: async (request, response) => { store.set(request.url, response); },
    }),
    match: async () => undefined,
    has: async () => false,
  };
  globalThis.fetch = async () => fresca;
  // Módulo aparte del ya importado (misma ruta con consulta distinta).
  await import("../app/estudio-sw.mjs?u8-indice");
  const peticion = cache => ({ method: "GET", cache,
    url: "https://example.test/app/estudio-datos/indice.json" });
  const servir = cache => {
    let respuesta, fondo;
    handlers.fetch({ request: peticion(cache),
      respondWith: promise => { respuesta = promise; },
      waitUntil: promise => { fondo = promise; } });
    // waitUntil llega tras un await: se lee después de tener la respuesta.
    return { respuesta, fondo: () => fondo };
  };
  // Con copia y petición normal: responde la copia al instante y revalida.
  let { respuesta, fondo } = servir("default");
  assert.equal(await respuesta, guardada);
  assert.ok(fondo());
  await fondo();
  assert.equal(store.get("https://example.test/app/estudio-datos/indice.json"), fresca);
  // Con recarga explícita: espera a la red aunque haya copia.
  store.set("https://example.test/app/estudio-datos/indice.json", guardada);
  ({ respuesta, fondo } = servir("no-cache"));
  assert.equal(await respuesta, fresca);
  assert.equal(fondo(), undefined);
});

test("UX-06 SW: save() pide el catálogo perezoso bajo estudio-datos/, no en la raíz", async () => {
  const handlers = {};
  const tiendas = new Map();
  const claveDe = peticion => typeof peticion === "string" ? peticion : peticion.url ?? peticion.href;
  const tienda = nombre => {
    if (!tiendas.has(nombre)) {
      const datos = new Map();
      tiendas.set(nombre, {
        // Como la Cache API real: cada match entrega una copia legible.
        match: async peticion => {
          const guardada = datos.get(claveDe(peticion));
          return guardada && typeof guardada.clone === "function" ? guardada.clone() : guardada;
        },
        put: async (peticion, respuesta) => { datos.set(claveDe(peticion), respuesta); },
        keys: async () => [...datos.keys()].map(url => ({ url })),
        delete: async peticion => datos.delete(claveDe(peticion)),
      });
    }
    return tiendas.get(nombre);
  };
  globalThis.self = {
    registration: { scope: "https://example.test/app/" },
    location: { origin: "https://example.test" },
    addEventListener: (type, fn) => { handlers[type] = fn; },
    skipWaiting: async () => {},
    clients: { claim: async () => {} },
  };
  globalThis.caches = {
    keys: async () => [...tiendas.keys()],
    delete: async nombre => tiendas.delete(nombre),
    open: async nombre => tienda(nombre),
    match: async () => undefined,
    has: async () => false,
  };
  const manifiesto = { downloadsFile: "descargas-0123456789abcdef.json", blocks: [], pdfBase: null };
  const catalogo = [{ id: "tema-x", file: "estudio-datos/descarga-x-0123456789abcdef.json",
    title: "Tema X", kind: "tema", count: 1, group: "", block: "b1",
    files: { "estudio-datos/descarga-x-0123456789abcdef.json": 3 }, pdfs: [] }];
  const pedidas = [];
  globalThis.fetch = async peticion => {
    const url = claveDe(peticion);
    pedidas.push(url);
    if (url.includes("estudio-datos/indice.json")) {
      const respuesta = { ok: true, status: 200, json: async () => manifiesto, clone() { return this; } };
      return respuesta;
    }
    if (url.includes("/descargas-")) {
      return Response.json(catalogo);
    }
    return { ok: true, status: 200, blob: async () => new Blob(["abc"]),
      headers: { get: () => null } };
  };
  await import("../app/estudio-sw.mjs?ux06-descargas");
  const mensajes = [];
  let esperada;
  handlers.message({
    data: { type: "packs-save", id: "tema-x", withPdfs: false },
    ports: [{ postMessage: mensaje => mensajes.push(mensaje) }],
    waitUntil: promesa => { esperada = promesa; },
  });
  await esperada;
  // La URL exacta del catálogo perezoso: junto al índice, no en la raíz.
  assert.ok(pedidas.includes("https://example.test/app/estudio-datos/descargas-0123456789abcdef.json"),
    pedidas.join(", "));
  assert.equal(pedidas.includes("https://example.test/app/descargas-0123456789abcdef.json"), false);
  assert.equal(mensajes.at(-1).ok, true, JSON.stringify(mensajes));
});

test("U6-G1 Más: inert al abrir, foco contenido y backdrop fuera del tabulador", async () => {
  const [html, mjs] = await Promise.all([read("estudio.html"), read("estudio.mjs")]);
  assert.match(html, /class="mas-backdrop"[^>]*tabindex="-1"/);
  assert.match(mjs, /querySelector\("\.shell-bar"\)\?\.toggleAttribute\("inert", true\)/);
  assert.match(mjs, /main\.toggleAttribute\("inert", true\)/);
  assert.match(mjs, /get\("primary-nav"\)\?\.toggleAttribute\("inert", true\)/);
  assert.match(mjs, /toggleAttribute\("inert", false\)/);
  assert.match(mjs, /masSheet\?\.addEventListener\("keydown"/);
  assert.match(mjs, /event\.key !== "Tab"/);
});

test("U6-G1 simulacro: defecto por programa, Anterior en el pie y reloj 1 s/250 ms", async () => {
  const mjs = await read("estudio.mjs");
  // Defecto por programa (indice.json → programs) y aviso sin dato oficial.
  assert.match(mjs, /find\(p => scope && p\.scope === scope\) \?\? programEntry\(getProgram\(\)\);/);
  assert.match(mjs, /\{ questions: exam\.questions, minutes, denom: exam\.denom, official: exam\.minutes, timed \}/);
  assert.match(mjs, /countOptions\(\[15, 30, 50, 80, 100\], formato\.questions \?\? 80\)/);
  assert.match(mjs, /chosen \? formatoExamen\(chosen\) : formatoSimulacro\(program\.value, form\.elements\.count\.value\)/);
  assert.match(mjs, /Duración orientativa \(sin dato oficial\)/);
  assert.match(mjs, /Penalización orientativa \(sin dato oficial\)/);
  assert.doesNotMatch(mjs, /chosen\?\.minutes \?\? 60/);
  // «Anterior» fuera del menú «Más acciones» y visible junto a la primaria del pie.
  const examMore = mjs.match(/const examMore = exam \? `<details[\s\S]*?<\/details>`/)?.[0] ?? "";
  assert.equal(examMore.includes("Anterior"), false);
  assert.match(mjs, /\$\{examMore\}\$\{s\.index \? button\("Anterior", "previous"\) : ""\}\$\{examPrimary\}/);
  // Reloj: 1 s normal y 250 ms solo en el último minuto.
  assert.match(mjs, /countdown = setInterval\(tick, remaining <= 60 \? 250 : 1000\)/);
  assert.doesNotMatch(mjs, /setInterval\(tick, 250\)/);
});

test("UX-04/UX-10 Inicio: selector de oposición visible y programa único persistido", async () => {
  const [mjs, shell, vista] = await Promise.all([read("estudio.mjs"), read("estudio-shell.css"), read("estudio-tema-vista.mjs")]);
  // Selector explícito (no rotación ciega): <select> con las opciones visibles.
  assert.match(mjs, /<select id="home-program" aria-label="Oposición activa">/);
  assert.doesNotMatch(mjs, /id="home-program" aria-label="Cambiar de programa/);
  assert.doesNotMatch(mjs, /nextProgram/);
  assert.match(mjs, /homeProgram\.onchange = \(\) => \{ setProgram\(homeProgram\.value\); home\(\); \};/);
  // Fuente única persistida y compartida con Temas.
  assert.match(mjs, /const programStorageKey = "opofuente-programa-v1";/);
  assert.match(mjs, /const getProgram = \(\) => \{/);
  assert.match(mjs, /const setProgram = id => \{/);
  assert.match(vista, /getProgram = null, setProgram = null/);
  assert.match(vista, /program = getProgram\?\.\(\) \|\| "tai-2026"/);
  assert.match(vista, /setProgram\?\.\(program\); updateList\(\);/);
  assert.match(mjs, /Lectura guiada con preguntas de control al final de cada apartado\./);
  assert.match(shell, /\.of-home button\.label \{[^}]*min-height: 44px/);
  assert.match(shell, /\.of-home #home-program \{/);
});

test("U6-G1 fallada única (needsRetry) y regex de negativos en plural", async () => {
  const mjs = await read("estudio.mjs");
  assert.doesNotMatch(mjs, /c\.last === false/);
  assert.match(mjs, /const wrong = all\.filter\(progress\.needsRetry\)/);
  assert.match(mjs, /const fallidas = all\.filter\(progress\.needsRetry\)/);
  assert.ok((mjs.match(/progress\.needsRetry/g) ?? []).length >= 4);
  const literal = mjs.match(/const questionPrompt[^;]+/)?.[0].match(/\/(?:\\.|[^/])+\/[a-z]*/)?.[0];
  assert.ok(literal, "regex de questionPrompt localizable");
  const promptRegex = new Function(`return ${literal}`)();
  const mark = text => text.replace(promptRegex, word => `<mark>${word}</mark>`);
  for (const word of ["incorrecta", "incorrecto", "incorrectas", "incorrectos", "incorrectas/os",
    "falsa", "falso", "falsas", "falsos", "falsas/os", "excepto", "FALSAS"]) {
    assert.ok(mark(`Señale la opción ${word}`).includes(`<mark>${word}</mark>`), word);
  }
  assert.equal(mark("incorrectamente"), "incorrectamente");
});

test("U6-G1 descargas: un registro fallido no se cachea y se reintenta", async () => {
  const descargas = await import("../app/estudio-descargas.mjs");
  let attempts = 0;
  const originalNavigator = Object.getOwnPropertyDescriptor(globalThis, "navigator");
  Object.defineProperty(globalThis, "navigator", { configurable: true, value: { serviceWorker: {
    register: async () => { attempts++; if (attempts === 1) throw Error("sin service worker"); return {}; },
    ready: Promise.resolve({ active: { postMessage() {} } }),
  } } });
  try {
    assert.equal(descargas.enableDownloads(), true);
    await assert.rejects(() => descargas.downloadCommand("packs-list"), /sin service worker/);
    assert.equal(attempts, 1);
    assert.equal(descargas.enableDownloads(), true);
    assert.equal(attempts, 2);
    await new Promise(resolve => setTimeout(resolve, 0));
  } finally {
    if (originalNavigator) Object.defineProperty(globalThis, "navigator", originalNavigator);
    else delete globalThis.navigator;
  }
});

test("U6-H contraste P1/P2: primario sin acotar, enlace en feature, Marcar cerrado y Detalle", async () => {
  const [tokens, shell, mjs] = await Promise.all([
    read("estudio-tokens.css"), read("estudio-shell.css"), read("estudio.mjs"),
  ]);
  // P1 raíz: el primario sin regla acotada (hoja/resultado de examen) no hereda
  // la tinta sobre el fondo heredado; par --brand/blanco en ambos temas.
  assert.match(tokens, /\.of \.button\.primary \{\s*background: var\(--brand\); color: #fff; \}/);
  // P1 Inicio: el enlace secundario dentro de la tarjeta oscura va en lima.
  assert.match(tokens, /\.of \.feature \.link \{ color: var\(--of-lime\); \}/);
  // P2 fantasma: con «Marcar» cerrado, #doubt/#report no ocupan nada medible.
  assert.match(shell, /\.mark-menu:not\(\[open\]\) > \.marking \{ display: none; \}/);
  assert.match(mjs, /id="doubt" aria-label="Marcar como duda"/);
  assert.match(mjs, /id="report" aria-label="Marcar como errata"/);
  // P2 Detalle: sin datos de ningún tipo no se pinta; con datos, abierto.
  assert.match(mjs, /const hasDetail = attempts > 0 \|\| assisted > 0 \|\| resolved > 0 \|\| rows\.length > 0 \|\| leidos > 0 \|\| controles > 0 \|\| fallidas\.length > 0;/);
  assert.match(mjs, /<details class="panel" open>\s*<summary>Detalle<\/summary>/);
});

test("U8 tema claro (deepseek 10): theme-color, manifest, fondo y APK coherentes", async () => {
  const html = await read("estudio.html");
  const manifest = JSON.parse(await read("estudio.webmanifest"));
  const java = await readFile(new URL("../android/MainActivity.java", import.meta.url), "utf8");
  // Marca verde en claro y fondo oscuro en oscuro; nada del índigo anterior.
  assert.match(html, /<meta name="theme-color" media="\(prefers-color-scheme: light\)" content="#103f36">/);
  assert.match(html, /<meta name="theme-color" media="\(prefers-color-scheme: dark\)" content="#101c19">/);
  assert.equal(manifest.theme_color, "#103f36");
  assert.equal(manifest.background_color, "#f5f6f1");
  assert.equal(manifest.theme_color === "#232167" || manifest.background_color === "#f5f6fc", false);
  // La APK arranca sobre el mismo fondo claro de la web (sin destello).
  assert.ok((java.match(/0xfff5f6f1/g) ?? []).length >= 4, "fondos Android en #f5f6f1");
  assert.equal(java.includes("0xfffafaf7"), false);
});

test("U8 títulos (lista y cabeceras): se leen enteros en dos líneas", async () => {
  const [css, tema] = await Promise.all([read("estudio.css"), read("estudio-tema.css")]);
  // Cabecera de sesión: dos líneas con recorte, no una sola con puntos.
  assert.match(css, /\.session-head strong \{[^}]*-webkit-line-clamp: 2;[^}]*line-clamp: 2;/);
  assert.equal(/\.session-head strong \{[^}]*white-space: nowrap/.test(css), false);
  // Lista de temas: la fila ya limita a dos líneas (U5).
  assert.match(tema, /\.gt-row-title \{[^}]*-webkit-line-clamp: 2;[^}]*line-clamp: 2;/);
});

test("GSI programas: rutas del SW, lista única y temas en preparación sin botones", async () => {
  const [mjs, sw, vista] = await Promise.all([
    read("estudio.mjs"), read("estudio-sw.mjs"), read("estudio-tema-vista.mjs"),
  ]);
  // El SW sirve los PDF del tercer programa.
  assert.match(sw, /tai-2026\|cyl-soporte-2026\|gsi-2026/);
  // Fuente única: el índice manda, con reserva de dos programas si es viejo.
  assert.match(mjs, /const directoryPrograms = \(\) => directory\?\.programs\?\.length/);
  assert.match(mjs, /const programScope = id => programEntry\(id\)\?\.scope \?\? "";/);
  assert.match(vista, /const programList = \(\) => \{/);
  // Temas sin PDF: aviso «En preparación» y filas sin ningún botón de material.
  assert.match(mjs, /En preparación \(\$\{pendingShown\.length\}\)/);
  assert.match(mjs, /Estos temas del programa aún no tienen PDF ni práctica\./);
  const pending = mjs.match(/pendingShown\.map\(t => `<article[\s\S]*?join\(""\)/)?.[0] ?? "";
  assert.ok(pending.length, "bloque En preparación localizable");
  assert.equal(pending.includes("data-pdf"), false);
  assert.equal(pending.includes("data-practice"), false);
  assert.equal(pending.includes("data-guided-topic"), false);
});

test("U7-I2 avisos (astra 9): #notification sobre la barra inferior real, sin taparla", async () => {
  const shell = await read("estudio-shell.css");
  // Sin sesión: altura real de .dock (--of-nav + borde 1 px) + hueco + área segura.
  assert.match(shell, /\.of:not\(\[data-sesion\]\) #notification \{\s*bottom: calc\(var\(--of-nav\) \+ 1px \+ 12px \+ env\(safe-area-inset-bottom\)\);/);
  // Con 1060+ la barra es lateral izquierda: el aviso vuelve abajo sin estorbar.
  assert.match(shell, /@media \(min-width: 1060px\) \{[^}]*\.of:not\(\[data-sesion\]\) #notification \{ bottom: calc\(16px \+ env\(safe-area-inset-bottom\)\); \}/);
  // En sesión no aplica: manda estudio-practica.css (pie de la sesión).
  assert.match(shell, /\.of:not\(\[data-sesion\]\) #notification/);
});

test("B accesibilidad y estado: skip, contraste oscuro, diálogo de entrega, título, denom y estados de clave", async () => {
  const [css, tokens, mjs, progreso] = await Promise.all([
    read("estudio.css"), read("estudio-tokens.css"), read("estudio.mjs"), read("estudio-progreso.mjs"),
  ]);
  assert.match(css, /\.skip \{[^}]*background: var\(--of-brand\); color: var\(--of-onbrand\)/);
  assert.match(tokens, /\[data-theme="dark"\][\s\S]*?--green: var\(--of-brand\); --red: var\(--of-red\);/);
  assert.ok(mjs.includes("document.title = `${labels[view] ?? view} · Testario`;"));
  assert.doesNotMatch(mjs, /\bconfirm\(/);
  assert.match(mjs, /function askConfirm\(/);
  assert.match(mjs, /setAttribute\("aria-labelledby", "confirm-title"\)/);
  assert.match(mjs, /setAttribute\("aria-describedby", "confirm-message"\)/);
  assert.match(progreso, /\[0, 2, 3, 4\]\.includes\(row\.denom\)/);
  assert.doesNotMatch(progreso, /\[3, 4\]\.includes\(row\.denom\)/);
  assert.doesNotMatch(mjs, /plantilla definitiva del tribunal|solucionario editorial|solución propuesta/);
  assert.match(mjs, /Plantilla oficial/);
  assert.match(mjs, /Plantilla provisional/);
  assert.match(mjs, /Respuesta orientativa/);
});

test("B SEO y legal: canonical, og:image, robots, sitemap, JSON-LD, créditos estáticos y contacto", async () => {
  const [estudio, legal, robots, sitemap, config] = await Promise.all([
    read("estudio.html"), read("legal.html"), read("robots.txt"), read("sitemap.xml"), read("config-publica.json"),
  ]);
  const cfg = JSON.parse(config);
  const base = typeof cfg.urlWeb === "string" && cfg.urlWeb.trim()
    ? cfg.urlWeb.trim().replace(/\/+$/, "/") : "";
  for (const [html, page] of [[estudio, "estudio.html"], [legal, "legal.html"]]) {
    assert.match(html, /<link rel="canonical" href="[^"]+">/);
    assert.match(html, /<meta name="twitter:card" content="summary_large_image">/);
    if (base) {
      // La fuente puede guardar la forma relativa: empaquetar_web la absolutiza en el build.
      assert.ok(html.includes(`<link rel="canonical" href="${base}${page}">`) || html.includes(`<link rel="canonical" href="./${page}">`));
      assert.ok(html.includes(`<meta property="og:image" content="${base}og-image.png">`) || html.includes('<meta property="og:image" content="./og-image.png">'));
    } else {
      assert.ok(html.includes(`<link rel="canonical" href="./${page}">`));
      assert.ok(html.includes('<meta property="og:image" content="./og-image.png">'));
    }
  }
  assert.match(estudio, /"@type": "WebApplication"/);
  assert.match(estudio, /"applicationCategory": "EducationalApplication"/);
  assert.match(robots, /Allow: \//);
  assert.match(robots, /Allow: \/legal\.html/);
  assert.match(robots, /Disallow: \/estudio-datos\//);
  assert.match(sitemap, /<loc>[^<]*estudio\.html<\/loc>/);
  assert.match(sitemap, /<loc>[^<]*legal\.html<\/loc>/);
  const og = await readFile(new URL("../app/og-image.png", import.meta.url));
  assert.ok(og.length > 1000 && og[0] === 0x89 && og[1] === 0x50, "og-image.png PNG");
  assert.match(legal, /<strong>ts-fsrs<\/strong>[\s\S]{0,220}MIT/);
  assert.match(legal, /<strong>pdf\.js<\/strong>[\s\S]{0,220}Apache-2\.0/);
  assert.match(legal, /.\/vendor\/ts-fsrs\.LICENSE/);
  assert.match(legal, /.\/vendor\/pdfjs\/LICENSE/);
  assert.match(legal, /6\.1\.f/);
  assert.match(legal, /banner de consentimiento de cookies/);
  assert.match(legal, /fetch\("\.\/config-publica\.json"/);
  assert.match(legal, /contactoEmail/);
  assert.match(legal, /mailto:/);
  assert.match(legal, /Aún no hay canales de contacto publicados\./);
});

test("C Fase 1: .skip con especificidad .of, diálogo con backdrop y foco explícito", async () => {
  const [css, legal, mjs] = await Promise.all([
    read("estudio.css"), read("legal.html"), read("estudio.mjs"),
  ]);
  // `.of .skip` (0,2,0) gana a `.of :is(a,…)` color:inherit (0,1,1) de tokens.
  assert.match(css, /\.of \.skip \{[^}]*background: var\(--of-brand\); color: var\(--of-onbrand\)/);
  assert.match(legal, /\.of \.skip \{[^}]*background: var\(--of-brand\); color: var\(--of-onbrand\)/);
  assert.match(mjs, /event\.target === dialog/);
  assert.match(mjs, /dialog\.close\("cancel"\)/);
  assert.match(mjs, /querySelector\('\[value="cancel"\]'\)\?\.focus\(\)/);
});

test("C rendimiento: índice partido, carga acotada, packs y compartir copia", async () => {
  const [mjs, sw] = await Promise.all([read("estudio.mjs"), read("estudio-sw.mjs")]);
  // Índice partido: perezosos bajo demanda con reserva inline para índices viejos.
  for (const fragmento of ["glossaryFile", "downloadsFile", "examsFile", "ensureLazy", "loadGlossary", "lazyForView"]) {
    assert.ok(mjs.includes(fragmento), fragmento);
  }
  assert.match(mjs, /if \(Array\.isArray\(directory\[field\]\)\) return Promise\.resolve/);
  // Carga acotada de questions(): por bloques o por temas, nunca todo por defecto en Tests.
  assert.match(mjs, /async function questions\(blocks = undefined, topicIds = undefined\)/);
  assert.match(mjs, /function blocksForTopics\(topicIds\)/);
  assert.match(mjs, /questions\(undefined, \[\.\.\.ids\]\)/);
  assert.match(mjs, /questions\(undefined, q\.t \? \[q\.t\] : undefined\)/);
  assert.match(mjs, /wantedFor/);
  assert.match(mjs, /cardBlocks/);
  // Packs: filas de bloque (lista) y de tema ({rows}) con el mismo lector.
  assert.match(mjs, /Array\.isArray\(data\) \? data : data\?\.rows/);
  assert.match(mjs, /packSourceRows\(material\)/);
  // Teoría por referencia al fichero de temario del pack.
  assert.match(mjs, /material\?\.theoryFile \?\? directory\.theoryFile/);
  // Exportar copia: compartir fichero si se puede, si no descargar (nombre con fecha intacto).
  assert.match(mjs, /navigator\.canShare\?\.\(\{ files: \[file\] \}\)/);
  assert.match(mjs, /navigator\.share\(\{ files: \[file\], title:/);
  assert.match(mjs, /testario-progreso-\$\{madridDay\.format\(new Date\(\)\)\}\.json/);
  // SW: catálogo perezoso y packs con bloque principal/fichero de teoría conocidos.
  assert.match(sw, /manifest\.downloadsFile/);
  assert.match(sw, /conocidos\.has\(path\)/);
  assert.match(sw, /manifest\.theoryFile/);
});

test("C revisión: async de go, degradación sin perezosos y ruta sin «Por leer»", async () => {
  const [mjs, vista] = await Promise.all([read("estudio.mjs"), read("estudio-tema-vista.mjs")]);
  // startPaperStudy debe esperar a go (que ahora espera perezosos) antes de loadSession.
  assert.match(mjs, /async function startPaperStudy\(exam\) \{\s*\n\s*await go\("study"\);/);
  // Sin índice perezoso disponible, los exámenes no rompen la vista ni la sesión.
  assert.equal(/directory\.exams\.(?:some|find|map|filter)\(/.test(mjs), false);
  assert.ok(mjs.includes("(directory.exams ?? []).find"));
  // Referencia muerta al antiguo botón #offline retirada (nota U4a).
  assert.equal(mjs.includes('get("offline")'), false);
  // Ruta del tema: «Por leer» pasa a sr-only; la señal visible es el control.
  assert.match(vista, /state\.label === "Por leer"/);
  assert.match(vista, /<span class="sr-only">\$\{esc\(state\.label\)\}<\/span>/);
  assert.match(vista, /Control · \$\{nControl\} preg\./);
  assert.doesNotMatch(vista, /<span class="label muted">Sin control<\/span>/);
});

test("Ronda 2: incidencia copiable sin red y error amable al importar", async () => {
  const [mjs, css] = await Promise.all([read("estudio.mjs"), read("estudio.css")]);
  // Botón en la corrección + diálogo con vista previa y comentario editable.
  assert.ok(mjs.includes('button("Copiar incidencia", "copy-incident", "quiet")'));
  assert.ok(mjs.includes('get("copy-incident").onclick = () => incidentDialog(q);'));
  assert.match(mjs, /function incidentText\(q, comment\) \{/);
  assert.match(mjs, /function incidentDialog\(q\) \{/);
  assert.ok(mjs.includes("Testario · incidencia"));
  assert.ok(mjs.includes("Se copia este texto, sin salir de la app ni enviar nada:"));
  // Sin red: solo portapapeles (con alternativa) y nada de fetch/envíos.
  assert.match(mjs, /navigator\.clipboard\?\.writeText/);
  assert.match(mjs, /document\.execCommand\("copy"\)/);
  assert.match(mjs, /Incidencia copiada\./);
  assert.match(css, /\.incident-dialog \{/);
  assert.match(css, /\.incident-preview \{/);
  // Importar: JSON roto avisa en claro y no toca nada (resetea el input).
  assert.ok(mjs.includes("El archivo está dañado o incompleto; no se ha cambiado nada."));
});

// save() con PDF y caché simulada: `lector` decide si PDF.js responde.
const descargaConPdf = async (marca, lector) => {
  const handlers = {};
  const tiendas = new Map();
  const claveDe = peticion => typeof peticion === "string" ? peticion : peticion.url ?? peticion.href;
  const tienda = nombre => {
    if (!tiendas.has(nombre)) {
      const datos = new Map();
      tiendas.set(nombre, { datos,
        match: async peticion => datos.get(claveDe(peticion))?.clone(),
        put: async (peticion, respuesta) => { datos.set(claveDe(peticion), respuesta); },
        keys: async () => [...datos.keys()].map(url => ({ url })),
        delete: async peticion => datos.delete(claveDe(peticion)),
      });
    }
    return tiendas.get(nombre);
  };
  globalThis.self = {
    registration: { scope: "https://example.test/app/" },
    location: { origin: "https://example.test" },
    addEventListener: (type, fn) => { handlers[type] = fn; },
    skipWaiting: async () => {},
    clients: { claim: async () => {} },
  };
  globalThis.caches = { open: async nombre => tienda(nombre), keys: async () => [...tiendas.keys()] };
  const catalogo = [{ id: "tema-x", file: "estudio-datos/descarga-x-0123456789abcdef.json",
    title: "Tema X", kind: "tema", count: 1, group: "", block: "b1",
    files: { "estudio-datos/descarga-x-0123456789abcdef.json": 3 },
    pdfs: [{ path: "pdf/lecturas/x.pdf", version: "abc123", bytes: 3 }] }];
  const json = data => new Response(JSON.stringify(data), { headers: { "Content-Type": "application/json" } });
  globalThis.fetch = async peticion => {
    const url = claveDe(peticion);
    if (url.includes("estudio-datos/indice.json")) return json({ downloads: catalogo, blocks: [], pdfBase: "./" });
    if (url.includes("/vendor/pdfjs/")) return lector(url);
    return new Response("abc");
  };
  await import(`../app/estudio-sw.mjs?${marca}`);
  const mensajes = [];
  let esperada;
  handlers.message({
    data: { type: "packs-save", id: "tema-x", withPdfs: true },
    ports: [{ postMessage: mensaje => mensajes.push(mensaje) }],
    waitUntil: promesa => { esperada = promesa; },
  });
  await esperada;
  const registro = await tienda("opofuente-descargas-indice-v1")
    .match("https://example.test/app/estudio-datos/.descarga-tema-x");
  return { final: mensajes.at(-1), registro: await registro.json(),
    runtime: [...tiendas].filter(([nombre]) => nombre.startsWith("opofuente-pdfjs-"))
      .flatMap(([, cache]) => [...cache.datos.keys()]).sort() };
};

const lectorReal = async url => new Response(await read(new URL(url).pathname.slice("/app/".length)),
  { headers: { "Content-Type": "text/javascript; charset=utf-8" } });

test("SW save(): con PDF guarda el lector antes de dar la descarga por completa", async () => {
  const { final, registro, runtime } = await descargaConPdf("lector-ok", lectorReal);
  assert.equal(final.ok, true, JSON.stringify(final));
  assert.equal(registro.partial, false);
  assert.deepEqual(runtime, ["https://example.test/app/vendor/pdfjs/pdf.min.mjs",
    "https://example.test/app/vendor/pdfjs/pdf.worker.min.mjs"]);
});

test("SW save(): si el lector falla, la descarga queda parcial", async () => {
  const { final, registro } = await descargaConPdf("lector-ko", url =>
    url.endsWith("worker.min.mjs") ? new Response("", { status: 503 }) : lectorReal(url));
  assert.equal(final.ok, false);
  assert.match(final.error, /lector de PDF/);
  assert.equal(registro.partial, true);
});

test("práctica sin red: no se borra la tanda con el banco incompleto y Continúa usa guidedSummary", async () => {
  const mjs = await read("estudio.mjs");
  assert.match(mjs, /&& !complete\) return notify\([^\n]+\);\s*if \(!kept\.length\) \{\s*clearSavedPractice\(saved\);/);
  assert.match(mjs, /const programaIds = new Set\(\(directory\.pdfTopics \?\? directory\.guidedSummary \?\? \[\]\)/);
});
