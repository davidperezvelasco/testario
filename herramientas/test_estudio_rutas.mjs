import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import {
  RUTAS, coincideRuta, hashDeTema, hashDeVista, parsearRuta, programaDeBusqueda, urlDeRuta,
} from "../app/estudio-rutas.mjs";

const read = path => readFile(new URL(`../${path}`, import.meta.url), "utf8");
const slice = (source, from, to) => {
  const start = source.indexOf(from), end = source.indexOf(to, start + from.length);
  assert.ok(start >= 0 && end > start, `${from} … ${to}`);
  return source.slice(start, end);
};

test("cada vista principal tiene un fragmento estable y se ida y vuelta sin pérdidas", () => {
  assert.deepEqual(
    ["home", "guided", "study", "review", "cases", "exam", "progress"].map(hashDeVista),
    ["inicio", "temas", "tests", "repaso", "supuestos", "simulacros", "progreso"]);
  for (const [vista, hash] of Object.entries(RUTAS)) {
    assert.deepEqual(parsearRuta(`#${hash}`), { view: vista, clave: hash }, hash);
    assert.equal(hashDeVista(parsearRuta(`#${hash}`).view), hash);
  }
  assert.equal(hashDeVista("library"), "biblioteca");
  assert.equal(hashDeVista("downloads"), "descargas");
  assert.equal(hashDeVista("agenda"), "agenda");
  assert.equal(new Set(Object.values(RUTAS)).size, Object.keys(RUTAS).length, "fragmentos únicos");
});

test("las vistas sin URL propia (sesión, corrección) no tienen fragmento", () => {
  for (const vista of ["session", "results", "open-practice", "printable", "nada"]) assert.equal(hashDeVista(vista), undefined);
});

test("el fragmento admite # inicial, barra, mayúsculas y codificación", () => {
  for (const hash of ["#tests", "tests", "#/tests", "#Tests", "#TESTS/", "#%74ests"]) {
    assert.equal(parsearRuta(hash).view, "study", hash);
    assert.equal(parsearRuta(hash).clave, "tests", hash);
  }
});

test("sin fragmento: Inicio con URL limpia, sin aviso", () => {
  for (const hash of ["", "#", "#/", undefined, null]) {
    assert.deepEqual(parsearRuta(hash), { view: "home", vacia: true, clave: "inicio" }, String(hash));
  }
  assert.equal(coincideRuta("", "home"), true);
  assert.equal(coincideRuta("#inicio", "home"), true);
  assert.equal(coincideRuta("", "study"), false);
});

test("fragmento desconocido: cae en Inicio y lo marca para avisar", () => {
  for (const hash of ["#nada", "#tema", "#tema/", "#tema/a b", "#tests/extra", "#%E0%A4%A", "#<script>"]) {
    const ruta = parsearRuta(hash);
    assert.equal(ruta.desconocida, true, hash);
    assert.equal(ruta.view, "home", hash);
    assert.equal(coincideRuta(hash, "home"), false, "un hash desconocido no se da por válido ni para Inicio");
  }
  assert.equal(parsearRuta("#nada").texto, "nada");
});

test("#tema/<id> reconstruye la vista de Temas con su tema", () => {
  assert.deepEqual(parsearRuta("#tema/b1-t01"), { view: "guided", tema: "b1-t01", clave: "tema/b1-t01" });
  assert.deepEqual(parsearRuta("#Tema/tai-2026.t12"), { view: "guided", tema: "tai-2026.t12", clave: "tema/tai-2026.t12" });
  assert.equal(hashDeTema("b1-t01"), "tema/b1-t01");
  assert.equal(parsearRuta(`#${hashDeTema("b1-t01")}`).tema, "b1-t01");
  assert.equal(hashDeTema("../x"), "temas", "un id raro no se escribe en la URL");
  assert.equal(hashDeTema(undefined), "temas");
  assert.equal(coincideRuta("#tema/b1-t01", "guided"), true, "un tema abierto sigue siendo la vista Temas");
  assert.equal(coincideRuta("#tema/b1-t01", "study"), false);
});

test("la URL conserva ruta y ?programa= junto al fragmento", () => {
  const ubicacion = { pathname: "/estudio.html", search: "?programa=gsi" };
  assert.equal(urlDeRuta(ubicacion, "tests"), "/estudio.html?programa=gsi#tests");
  assert.equal(urlDeRuta(ubicacion, "tema/b1-t01"), "/estudio.html?programa=gsi#tema/b1-t01");
  assert.equal(urlDeRuta(ubicacion, ""), "/estudio.html?programa=gsi", "sin hash: URL limpia");
  assert.equal(urlDeRuta({ pathname: "/app/estudio.html", search: "" }, "inicio"), "/app/estudio.html#inicio");
  assert.equal(urlDeRuta({}, "tests"), "#tests");
});

test("?programa= se interpreta igual con o sin fragmento", () => {
  assert.equal(programaDeBusqueda("?programa=gsi"), "gsi-2026");
  assert.equal(programaDeBusqueda("?programa=TAI"), "tai-2026");
  assert.equal(programaDeBusqueda("?x=1&programa=cyl"), "cyl-soporte-2026");
  assert.equal(programaDeBusqueda("?programa=cyl-soporte-2026"), "cyl-soporte-2026");
  assert.equal(programaDeBusqueda("?programa=otro"), undefined);
  assert.equal(programaDeBusqueda(""), undefined);
  assert.equal(programaDeBusqueda(undefined), undefined);
  // El fragmento nunca llega a location.search: el programa y la vista son independientes.
  const url = new URL("https://x.test/estudio.html?programa=gsi#tests");
  assert.equal(programaDeBusqueda(url.search), "gsi-2026");
  assert.equal(parsearRuta(url.hash).view, "study");
});

// El bloque real de rutas de estudio.mjs, sobre un historial y una ubicación simulados.
async function entorno(inicial, { session = null, topics = ["b1-t01"], pdfBase = "x", android = false } = {}) {
  const source = (await read("app/estudio.mjs")).replaceAll("\r\n", "\n");
  const block = slice(source, "/* URLs compartibles", "function exitSession");
  const entradas = [{ url: inicial, state: null }];
  let indice = 0;
  const location = {
    get pathname() { return entradas[indice].url.split(/[?#]/)[0]; },
    get search() { return /\?[^#]*/.exec(entradas[indice].url)?.[0] ?? ""; },
    get hash() { const i = entradas[indice].url.indexOf("#"); return i < 0 ? "" : entradas[indice].url.slice(i); },
  };
  const oyentes = [];
  const llamadas = [], avisos = [];
  const history = {
    get length() { return entradas.length; },
    get state() { return entradas[indice].state; },
    pushState(state, _, url) { entradas.splice(indice + 1, Infinity, { url, state }); indice++; },
    replaceState(state, _, url) { entradas[indice] = { url, state }; },
  };
  const ir = delta => { indice += delta; for (const oyente of oyentes) oyente({ type: "popstate", state: entradas[indice].state }); };
  const scope = {
    location, history, android, notify: m => avisos.push(m), parsearRuta, coincideRuta, hashDeTema, hashDeVista, urlDeRuta, RUTAS,
    directory: { pdfTopics: topics.map(id => ({ id })), pdfBase }, document: { getElementById: id => id === "principal" ? {} : null },
    get: () => null, session, loadFailed: e => avisos.push(`fallo: ${e.message}`), temaAlLlegar: "",
    go: async view => { llamadas.push(view); scope.activeView = view; sincronizarDesdeVista(view); },
    home: async () => { llamadas.push("home"); sincronizarDesdeVista("home"); },
  };
  let sincronizarDesdeVista = () => {};
  const api = new Function(...Object.keys(scope), `${block}
    return { iniciarRutas, abrirRutaInicial, sincronizarRuta, alCambiarRuta, rutaDeTema, clave: () => rutaClave };`)(...Object.values(scope));
  sincronizarDesdeVista = vista => api.sincronizarRuta(vista);
  return { api, entradas, location, history, llamadas, avisos, oyentes, ir, urlActual: () => entradas[indice].url, total: () => entradas.length, indice: () => indice,
    escuchar: () => oyentes.push(api.alCambiarRuta) };
}

test("arranque: hash válido abre su vista y deja la URL como está", async () => {
  for (const [url, vista] of [["/estudio.html#tests", "study"], ["/estudio.html#progreso", "progress"], ["/estudio.html?programa=gsi#tests", "study"],
    ["/estudio.html#repaso", "review"], ["/estudio.html#SIMULACROS", "exam"]]) {
    const e = await entorno(url);
    e.api.iniciarRutas(null);
    await e.api.abrirRutaInicial();
    assert.deepEqual(e.llamadas, [vista], url);
    assert.equal(e.total(), 1, "no se añaden entradas al abrir");
    assert.equal(e.urlActual(), url);
    assert.deepEqual(e.avisos, []);
  }
});

test("arranque: sin hash o #inicio abre Inicio y la URL queda limpia", async () => {
  for (const url of ["/estudio.html", "/estudio.html?programa=tai", "/estudio.html#inicio", "/estudio.html#principal"]) {
    const e = await entorno(url);
    e.api.iniciarRutas(null);
    await e.api.abrirRutaInicial();
    assert.deepEqual(e.llamadas, ["home"], url);
    assert.equal(e.urlActual(), url === "/estudio.html#principal" ? "/estudio.html" : url, "no se fuerza ningún hash");
    assert.equal(e.total(), 1);
    assert.deepEqual(e.avisos, []);
  }
});

test("arranque: hash desconocido o sección no disponible cae en Inicio con aviso y URL limpia", async () => {
  let e = await entorno("/estudio.html?programa=gsi#nada");
  e.api.iniciarRutas(null);
  await e.api.abrirRutaInicial();
  assert.deepEqual(e.llamadas, ["home"]);
  assert.equal(e.urlActual(), "/estudio.html?programa=gsi", "el programa se conserva, el hash roto no");
  assert.equal(e.total(), 1);
  assert.match(e.avisos[0], /No encontramos «nada»\. Te llevamos a Inicio/);

  e = await entorno("/estudio.html#biblioteca", { pdfBase: "" });
  e.api.iniciarRutas(null);
  await e.api.abrirRutaInicial();
  assert.deepEqual(e.llamadas, ["home"]);
  assert.match(e.avisos[0], /no está disponible/);
  assert.equal(e.urlActual(), "/estudio.html");
});

test("arranque: #tema/<id> abre ese tema y un tema desconocido enseña el catálogo con aviso", async () => {
  const e = await entorno("/estudio.html#tema/b1-t01");
  e.api.iniciarRutas(null);
  await e.api.abrirRutaInicial();
  assert.deepEqual(e.llamadas, ["guided"]);
  assert.equal(e.urlActual(), "/estudio.html#tema/b1-t01");
  const pagina = slice((await read("app/estudio.mjs")).replaceAll("\r\n", "\n"), "function paginaTemas()", "const pages =");
  assert.match(pagina, /id && directory\.pdfTopics\?\.some\(t => t\.id === id\)\) return abrirGuiado\(id\)/);
  assert.match(pagina, /if \(id\) notify\("No encontramos ese tema/);
});

test("un simulacro en marcha manda sobre el hash del arranque", async () => {
  const e = await entorno("/estudio.html#progreso");
  e.api.iniciarRutas({ mode: "exam" });
  assert.equal(e.urlActual(), "/estudio.html#simulacros");
  assert.equal(e.total(), 1);
  const pausado = await entorno("/estudio.html#progreso");
  pausado.api.iniciarRutas({ mode: "exam", paused: true });
  assert.equal(pausado.urlActual(), "/estudio.html#progreso", "en pausa no manda");
});

test("navegar por la app añade una entrada por vista y no repite la misma", async () => {
  const e = await entorno("/estudio.html?programa=gsi");
  e.api.iniciarRutas(null);
  e.api.sincronizarRuta("home");
  assert.equal(e.total(), 1, "Inicio inicial: URL limpia y sin entrada nueva");
  e.api.sincronizarRuta("study");
  assert.equal(e.urlActual(), "/estudio.html?programa=gsi#tests");
  e.api.sincronizarRuta("study");
  assert.equal(e.total(), 2, "repintar la misma vista no apila entradas");
  e.api.sincronizarRuta("session");
  e.api.sincronizarRuta("results");
  assert.equal(e.total(), 2, "sesión y corrección no tienen URL propia");
  e.api.sincronizarRuta("progress");
  e.api.sincronizarRuta("home");
  assert.deepEqual(e.entradas.map(x => x.url), ["/estudio.html?programa=gsi", "/estudio.html?programa=gsi#tests",
    "/estudio.html?programa=gsi#inicio"], "Inicio sustituye a la vista, no se apila");
  assert.equal(e.api.clave(), "inicio");
});

test("Atrás/Adelante del navegador llevan a la vista de su entrada por go() sin crear bucles", async () => {
  const e = await entorno("/estudio.html");
  e.api.iniciarRutas(null);
  e.escuchar();
  e.api.sincronizarRuta("study");
  e.api.sincronizarRuta("progress");
  e.llamadas.length = 0;
  e.ir(-1);
  assert.deepEqual(e.llamadas, ["study"]);
  assert.equal(e.total(), 3, "volver no apila nada: go() ve que la URL ya representa la vista");
  e.ir(-1);
  assert.deepEqual(e.llamadas, ["study", "home"]);
  e.ir(+2);
  assert.deepEqual(e.llamadas, ["study", "home", "progress"]);
  assert.equal(e.total(), 3);
  e.ir(0);
  assert.equal(e.llamadas.length, 3, "un popstate sin cambio de vista no navega");
});

test("un hash tecleado a mano navega; uno desconocido o un ancla interna no rompen nada", async () => {
  const e = await entorno("/estudio.html");
  e.api.iniciarRutas(null);
  e.escuchar();
  e.entradas[0].url = "/estudio.html#supuestos";
  e.ir(0);
  assert.deepEqual(e.llamadas, ["cases"]);
  e.ir(0);
  assert.equal(e.llamadas.length, 1, "popstate y hashchange seguidos solo navegan una vez");
  e.entradas[0].url = "/estudio.html#que-sea";
  e.ir(0);
  assert.deepEqual(e.llamadas, ["cases", "home"]);
  assert.match(e.avisos.at(-1), /«que-sea»/);
  assert.equal(e.urlActual(), "/estudio.html#inicio", "el hash roto se sustituye, sin entrada nueva");
  assert.equal(e.total(), 1);
  e.entradas[0].url = "/estudio.html#principal";
  e.ir(0);
  assert.equal(e.llamadas.length, 2, "«Ir al contenido» (#principal) no es una ruta");
});

test("con un simulacro en marcha, Atrás o un hash ajeno no lo abandonan", async () => {
  const e = await entorno("/estudio.html", { session: { mode: "exam" } });
  e.api.iniciarRutas({ mode: "exam" });
  e.escuchar();
  e.entradas.unshift({ url: "/estudio.html#inicio", state: null });
  e.ir(0);
  assert.deepEqual(e.llamadas, [], "no se llama a go()");
  assert.match(e.avisos.at(-1), /Simulacro en curso/);
  assert.equal(e.urlActual(), "/estudio.html#simulacros");
});

test("con la guarda de Atrás encima solo se reescribe su URL; al retirarla se corrige la entrada de debajo sin navegar", async () => {
  const e = await entorno("/estudio.html#tests");
  e.api.iniciarRutas(null);
  e.escuchar();
  e.history.pushState({ testarioAtras: true }, "", "/estudio.html#tests");
  e.api.sincronizarRuta("progress");
  assert.deepEqual(e.entradas.map(x => x.url), ["/estudio.html#tests", "/estudio.html#progreso"], "sin entradas de más");
  assert.equal(e.entradas[1].state.testarioAtras, true, "la guarda sigue siendo guarda: estudio-atras.mjs la ve armada");
  // Atrás (o la retirada de la guarda) cae en la entrada de debajo: no es navegar a #tests.
  e.ir(-1);
  assert.deepEqual(e.llamadas, []);
  assert.equal(e.urlActual(), "/estudio.html#progreso", "la entrada de la vista queda con su URL");
  assert.equal(e.total(), 2);
  // Sin guarda debajo, volver a una entrada propia sí navega.
  e.api.sincronizarRuta("review");
  e.ir(-1);
  assert.deepEqual(e.llamadas, ["progress"]);
});

test("Inicio no se apila sobre una vista: Atrás desde Inicio no vuelve a ella en bucle", async () => {
  const e = await entorno("/estudio.html");
  e.api.iniciarRutas(null);
  e.escuchar();
  e.api.sincronizarRuta("study");
  e.api.sincronizarRuta("progress");
  // Sin guarda, Inicio sustituye a Mi progreso.
  e.api.sincronizarRuta("home");
  assert.deepEqual(e.entradas.map(x => x.url), ["/estudio.html", "/estudio.html#tests", "/estudio.html#inicio"]);
  assert.equal(e.indice(), 2);
  // Con la guarda encima (Atrás de la app sube a Inicio) la entrada de debajo se sustituye al retirarla.
  const f = await entorno("/estudio.html");
  f.api.iniciarRutas(null);
  f.escuchar();
  f.api.sincronizarRuta("study");
  f.history.pushState({ testarioAtras: true }, "", "/estudio.html#tests");
  f.api.sincronizarRuta("home");
  assert.equal(f.api.clave(), "inicio");
  f.ir(-1);
  assert.deepEqual(f.llamadas, [], "retirar la guarda no navega a la vista de la que se sube");
  assert.deepEqual(f.entradas.slice(0, 2).map(x => x.url), ["/estudio.html", "/estudio.html#inicio"]);
  assert.equal(f.urlActual(), "/estudio.html#inicio");
  f.ir(-1);
  assert.deepEqual(f.llamadas, [], "un Atrás más llega a la entrada inicial, que también es Inicio");
});

test("un hash tecleado a mano (entrada sin estado propio) navega aunque haya una guarda encima", async () => {
  const e = await entorno("/estudio.html#tests");
  e.api.iniciarRutas(null);
  e.escuchar();
  e.history.pushState({ testarioAtras: true }, "", "/estudio.html#tests");
  e.entradas.push({ url: "/estudio.html#supuestos", state: null }); // el navegador, no la app
  e.ir(+1);
  assert.deepEqual(e.llamadas, ["cases"]);
});

test("abrir un tema escribe #tema/<id> y Temas vuelve a #temas; los ids desconocidos no se escriben", async () => {
  const e = await entorno("/estudio.html?programa=tai#temas");
  e.api.iniciarRutas(null);
  e.api.rutaDeTema("b1-t01");
  assert.equal(e.urlActual(), "/estudio.html?programa=tai#tema/b1-t01");
  assert.equal(e.total(), 2);
  e.api.rutaDeTema("b1-t01");
  assert.equal(e.total(), 2);
  e.api.rutaDeTema("no-existe");
  assert.equal(e.total(), 2);
  e.api.sincronizarRuta("guided", "temas", true);
  assert.equal(e.urlActual(), "/estudio.html?programa=tai#temas");
  assert.equal(e.total(), 3);
});

test("en la envoltura Android la URL solo se reescribe, sin entradas de historial", async () => {
  const e = await entorno("/estudio.html", { android: true });
  e.api.iniciarRutas(null);
  e.api.sincronizarRuta("study");
  e.api.sincronizarRuta("progress");
  assert.equal(e.total(), 1);
  assert.equal(e.urlActual(), "/estudio.html#progreso");
});

test("estudio.mjs: enlaces data-view/data-go, setMain y go() comparten el mismo camino", async () => {
  const source = await read("app/estudio.mjs");
  assert.match(source, /import \{[^}]*parsearRuta[^}]*\} from "\.\/estudio-rutas\.mjs";/);
  assert.match(slice(source, "function setMain(", "/* Tema claro/oscuro"), /main\.innerHTML = html;\s*sincronizarRuta\(view\);/);
  assert.match(source, /document\.addEventListener\("click", event => \{\s*const target = event\.target\.closest\("\[data-view\], \[data-go\], \.brand"\);[\s\S]*?go\(target\.dataset\.view \|\| target\.dataset\.go \|\| "home"\);/);
  assert.match(source, /window\.addEventListener\("popstate", alCambiarRuta\);\s*window\.addEventListener\("hashchange", alCambiarRuta\);/);
  assert.match(source, /const elegido = programaDeBusqueda\(location\.search\);\s*if \(elegido\) setProgram\(elegido\);/, "?programa= sigue funcionando");
  assert.match(source, /data-guided="open"\], \[data-guided="next-topic"\], \[data-guided="catalog"\]'\);[\s\S]*?rutaDeTema\(boton\.dataset\.value\)/, "los temas abiertos desde el catálogo también escriben su URL");
  assert.match(source, /ensureLazy\(\["pdfTopics"\]\)[\s\S]{0,200}rutaDeTema\(args\[0\]\)/);
  assert.match(slice(source, "function irARuta(", "function navegarARuta"), /return go\(view\)\.finally/);
  assert.match(slice(source, "async function init()", "function loadFailed"), /session = await progress\.activeExam\(\);\s*iniciarRutas\(session\);/);
});

test("armazón: el módulo de rutas se empaqueta y se precachea, con caché nueva", async () => {
  const [sw, packer] = await Promise.all([read("app/estudio-sw.mjs"), read("herramientas/empaquetar_estudio.py")]);
  assert.match(sw, /"estudio-rutas\.mjs"/);
  assert.match(packer, /"estudio-rutas\.mjs"/);
  assert.match(sw, /opofuente-estudio-shell-v80/);
});
