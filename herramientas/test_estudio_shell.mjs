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
  assert.match(sheet, /Biblioteca sin conexión/);
  assert.match(sheet, /data-view="progress"/);
  assert.match(sheet, /data-view="downloads"/);
  // Una sola aparición de cada destino secundario (nada en la cabecera de marca).
  assert.equal((html.match(/data-view="progress"/g) ?? []).length, 1);
  assert.equal((html.match(/data-view="downloads"/g) ?? []).length, 1);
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
  assert.match(mjs, /siguientePaso\(libraryChoice\.program, estudios, directory\?\.pdfTopics/);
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
  assert.match(mjs, /guided\.open\(paso\.temaId, true\)/);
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
  assert.match(mjs, /s\.sheetOpen = sheet\.open/);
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
  // (1) Repaso: panel con aire y una sola acción primaria según haya falladas.
  assert.match(mjs, /class="panel pad pr-review"/);
  assert.match(mjs, /button\(`Repetir falladas \(\$\{number\.format\(wrong\.length\)\}\)`, "mistakes", "primary"\)/);
  assert.match(mjs, /button\("Tarjetas rápidas", "review-cards", wrong\.length \? "secondary" : "primary"\)/);
  assert.match(mjs, /button\(`Repasar pendientes \(\$\{number\.format\(due\.length\)\}\)`, "due", "secondary"\)/);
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
  assert.match(mjs, /\$\{weekPanel\(filas\.map\(row => row\.updated\)\)\}\$\{detalle\}/);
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

test("U6-G1 SW: shell v10 y activate purga opofuente-* salvo vigentes y legacy", async () => {
  const sw = await read("estudio-sw.mjs");
  assert.match(sw, /opofuente-estudio-shell-v18/);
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
      "opofuente-estudio-shell-v11", "opofuente-estudio-shell-v12", "opofuente-estudio-shell-v13", "opofuente-estudio-shell-v14", "opofuente-estudio-shell-v15", "opofuente-estudio-shell-v16", "opofuente-estudio-shell-v17", "opofuente-estudio-shell-v18", "opofuente-descargas-v1", "opofuente-descargas-indice-v1", "opofuente-estudio-v1", "otra-cache"],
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
  assert.deepEqual([...deleted].sort(), ["opofuente-estudio-shell-v11", "opofuente-estudio-shell-v12", "opofuente-estudio-shell-v13", "opofuente-estudio-shell-v14", "opofuente-estudio-shell-v15", "opofuente-estudio-shell-v16", "opofuente-estudio-shell-v17", "opofuente-estudio-shell-v2", "opofuente-estudio-shell-v8", "opofuente-estudio-shell-v9"]);
});

test("U8 SW v12: indice.json sirve la copia y revalida en segundo plano", async () => {
  const handlers = {};
  const store = new Map();
  const guardada = { ok: true, cuerpo: "catalogo-viejo" };
  const fresca = { ok: true, cuerpo: "catalogo-nuevo", clone() { return this; } };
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
    return { respuesta, fondo };
  };
  // Con copia y petición normal: responde la copia al instante y revalida.
  let { respuesta, fondo } = servir("default");
  assert.equal(await respuesta, guardada);
  await fondo;
  assert.equal(store.get("https://example.test/app/estudio-datos/indice.json"), fresca);
  // Con recarga explícita: espera a la red aunque haya copia.
  store.set("https://example.test/app/estudio-datos/indice.json", guardada);
  ({ respuesta, fondo } = servir("no-cache"));
  assert.equal(fondo, undefined);
  assert.equal(await respuesta, fresca);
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
  assert.match(mjs, /const exam = programEntry\(libraryChoice\.program\)\?\.exam;/);
  assert.match(mjs, /\{ questions: exam\.questions, minutes: exam\.minutes, denom: exam\.denom \}/);
  assert.match(mjs, /countOptions\(\[15, 30, 50, 80, 100\], formato\.questions \?\? 80\)/);
  assert.match(mjs, /chosen\?\.minutes \?\? formato\.minutes/);
  assert.match(mjs, /chosen\?\.denom \?\? formato\.denom/);
  assert.match(mjs, /Los campos sin dato oficial usan valores ajustables\./);
  assert.doesNotMatch(mjs, /chosen\?\.minutes \?\? 60/);
  // «Anterior» fuera del menú «Más acciones» y visible junto a la primaria del pie.
  const examMore = mjs.match(/const examMore = exam \? `<details[\s\S]*?<\/details>`/)?.[0] ?? "";
  assert.equal(examMore.includes("Anterior"), false);
  assert.match(mjs, /\$\{examMore\}\$\{exam && s\.index \? button\("Anterior", "previous"\) : ""\}\$\{examPrimary\}/);
  // Reloj: 1 s normal y 250 ms solo en el último minuto.
  assert.match(mjs, /countdown = setInterval\(tick, remaining <= 60 \? 250 : 1000\)/);
  assert.doesNotMatch(mjs, /setInterval\(tick, 250\)/);
});

test("U6-G1 Inicio: pastilla-botón de programa y texto del control veraz", async () => {
  const [mjs, shell] = await Promise.all([read("estudio.mjs"), read("estudio-shell.css")]);
  assert.match(mjs, /<button type="button" class="label" id="home-program" aria-label="Cambiar de programa/);
  assert.doesNotMatch(mjs, /<span class="label">\$\{esc\(programLabel\)\}<\/span>/);
  assert.match(mjs, /libraryChoice\.program = nextProgram\(libraryChoice\.program\);\s*\n\s*home\(\);/);
  assert.match(mjs, /const nextProgram = id => \{/);
  assert.match(mjs, /Lectura guiada con un control con preguntas del apartado\./);
  assert.match(shell, /\.of-home button\.label \{[^}]*min-height: 44px/);
});

test("U6-G1 fallada única (needsRetry) y regex de negativos en plural", async () => {
  const mjs = await read("estudio.mjs");
  assert.doesNotMatch(mjs, /c\.last === false/);
  assert.match(mjs, /const wrong = all\.filter\(progress\.needsRetry\)/);
  assert.match(mjs, /progress\.needsRetry\(c\) && \(!bloques\.size/);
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
  assert.match(mjs, /const hasDetail = attempts > 0 \|\| assisted > 0 \|\| resolved > 0 \|\| rows\.length > 0 \|\| leidos > 0 \|\| controles > 0 \|\| fallos > 0;/);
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
