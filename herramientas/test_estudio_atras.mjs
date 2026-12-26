import test from "node:test";
import assert from "node:assert/strict";

// DOM mínimo: cada «elemento» tiene click(), closest() y getBoundingClientRect().
function el(name, { visible = true, log, hidden = false, text = "" } = {}) {
  return {
    name, hidden, textContent: text,
    closest: () => (hidden ? {} : null),
    getBoundingClientRect: () => ({ width: visible ? 10 : 0, height: visible ? 10 : 0 }),
    click: () => log.push(name),
    close: () => log.push(`${name}.close`),
    getAttribute: () => null,
  };
}

async function entorno(mapa, todos = {}) {
  globalThis.window = globalThis;
  globalThis.document = {
    querySelector: s => mapa[s] || null,
    querySelectorAll: s => todos[s] || (mapa[s] ? [mapa[s]] : []),
    getElementById: id => mapa[`#${id}`] || null,
  };
  return (await import(`../app/estudio-atras.mjs?${Math.random()}`)).atras;
}

test("Atrás cierra primero diálogo/PDF, luego Enfoque, luego el control, y en Inicio no hace nada", async () => {
  let log = [];
  let atras = await entorno({ "dialog[open]": el("dialogo", { log }) });
  assert.equal(atras(), true);
  assert.deepEqual(log, ["dialogo.close"]);

  log = [];
  atras = await entorno({
    '[data-guided="unfocus"]': el("salir-enfoque", { log }),
    '[data-guided="pause"]': el("pausa", { log }),
  });
  assert.equal(atras(), true);
  assert.deepEqual(log, ["salir-enfoque"]);

  log = [];
  atras = await entorno({ '[data-guided="pause"]': el("pausa", { log }), '[data-guided="overview"]': el("indice", { log }) });
  assert.equal(atras(), true);
  assert.deepEqual(log, ["pausa"]);

  log = [];
  const inicio = el("inicio", { log });
  inicio.getAttribute = () => "page";
  atras = await entorno({ '.navitem[data-view="home"]': inicio });
  assert.equal(atras(), false, "en Inicio sin nada abierto, la app pasa a segundo plano");
  assert.deepEqual(log, []);
});

test("Atrás ignora controles ocultos o inertes y vuelve a Inicio desde otra pestaña", async () => {
  const log = [];
  const inicio = el("inicio", { log });
  inicio.getAttribute = () => null;
  const atras = await entorno({
    '[data-guided="pause"]': el("pausa-oculta", { log, visible: false }),
    '[data-guided="overview"]': el("indice-inerte", { log, hidden: true }),
    '.navitem[data-view="home"]': inicio,
  });
  assert.equal(atras(), true);
  assert.deepEqual(log, ["inicio"]);
});

test("Atrás cierra el buscador del tema antes que la vista", async () => {
  const log = [];
  const atras = await entorno({
    "[data-cerrar-buscar]": el("buscador", { log }),
    '[data-guided="overview"]': el("indice", { log }),
  });
  assert.equal(atras(), true);
  assert.deepEqual(log, ["buscador"]);
});

// Navegador: pila de entradas, vista actual y capas abiertas sobre ella.
async function navegador({ hostname = "example.test", estado = null } = {}) {
  const pila = [null, ...(estado ? [estado] : [])];
  let posicion = pila.length - 1, popstate, salidas = 0;
  const capas = [], log = [], cola = [];
  const history = {
    get state() { return pila[posicion]; },
    pushState(state) { pila.splice(++posicion, Infinity, state); },
    back() {
      cola.push(() => {
        if (!posicion) { salidas++; return; }
        popstate({ state: pila[--posicion] });
      });
    },
  };
  const inicio = { actual: true, getAttribute: () => inicio.actual ? "page" : null,
    click: () => { log.push("inicio"); inicio.actual = true; } };
  const capa = (selector, nombre) => {
    const quitar = () => { capas.splice(capas.indexOf(item), 1); log.push(nombre); };
    const item = { selector, el: { ...el(nombre, { log }), click: quitar, close: quitar } };
    capas.push(item);
  };
  let observar;
  globalThis.window = { history, location: { hostname },
    addEventListener: (type, fn) => { popstate = fn; },
    MutationObserver: class { constructor(fn) { observar = fn; } observe() {} } };
  const buscar = selector => capas.find(item => item.selector === selector)?.el ?? null;
  globalThis.document = {
    body: {},
    querySelector: s => s === '.navitem[data-view="home"]' ? inicio : buscar(s),
    querySelectorAll: s => buscar(s) ? [buscar(s)] : [],
    getElementById: () => null,
  };
  const modulo = await import(`../app/estudio-atras.mjs?${Math.random()}`);
  const asentar = async () => {
    for (let i = 0; i < 6; i++) {
      await new Promise(resolve => setTimeout(resolve, 1));
      cola.splice(0).forEach(run => run());
    }
  };
  modulo.seguirHistorial();
  await asentar();
  return {
    log, capa, asentar, inicio,
    get entradas() { return posicion; },
    get salidas() { return salidas; },
    // Cambio hecho por la app (un toque): el observador lo recoge.
    async cambiar(fn) { fn(); observar?.(); await asentar(); },
    async atrasNavegador() { history.back(); await asentar(); },
  };
}

test("web: Atrás cierra capas y vista, y desde Inicio sale con una pulsación", async () => {
  const web = await navegador();
  assert.equal(web.entradas, 0, "en Inicio no se añade nada");
  await web.cambiar(() => { web.inicio.actual = false; });
  await web.cambiar(() => web.capa("#close-question-pdf", "pdf"));
  await web.cambiar(() => web.capa("dialog[open]", "dialogo"));
  assert.equal(web.entradas, 1, "una sola guarda");
  for (const paso of ["dialogo", "pdf", "inicio"]) {
    await web.atrasNavegador();
    assert.equal(web.log.at(-1), paso);
  }
  assert.deepEqual(web.log, ["dialogo", "pdf", "inicio"]);
  assert.equal(web.entradas, 0);
  await web.atrasNavegador();
  assert.equal(web.salidas, 1);
});

test("web: Enfoque y buscador se cierran en orden", async () => {
  const web = await navegador();
  await web.cambiar(() => {
    web.inicio.actual = false;
    web.capa("[data-cerrar-buscar]", "buscador");
    web.capa('[data-guided="unfocus"]', "enfoque");
  });
  await web.atrasNavegador();
  await web.atrasNavegador();
  assert.deepEqual(web.log, ["enfoque", "buscador"]);
});

test("web: volver a Inicio tocando retira la guarda, también tras recargar", async () => {
  const web = await navegador();
  await web.cambiar(() => { web.inicio.actual = false; });
  await web.cambiar(() => { web.inicio.actual = true; });
  assert.deepEqual([web.entradas, web.log], [0, []]);
  const recargada = await navegador({ estado: { testarioAtras: true } });
  assert.deepEqual([recargada.entradas, recargada.log, recargada.salidas], [0, [], 0]);
});

test("la app Android no toca el historial", async () => {
  const app = await navegador({ hostname: "appassets.androidplatform.net" });
  await app.cambiar(() => { app.inicio.actual = false; });
  assert.equal(app.entradas, 0);
});

test("Atrás en una sesión usa su destino, también oculto, desde cualquier pregunta", async () => {
  for (const [vista, anterior] of [["pregunta 1", ""], ["pregunta 6", "‹ Anterior"], ["corrección", "‹ Anterior"]]) {
    const log = [];
    const inicio = el("inicio", { log });
    const atras = await entorno({ '.navitem[data-view="home"]': inicio }, {
      "main [data-atras]": [el(vista, { log, visible: false, hidden: false })],
      "main button, main a": anterior ? [el("anterior", { log, text: anterior })] : [],
    });
    assert.equal(atras(), true);
    assert.deepEqual(log, [vista], "no recorre las preguntas");
  }
});

test("Atrás cierra diálogo, PDF, «Más» y menú de la sesión antes de salir; el simulacro va a Inicio", async () => {
  let log = [];
  const salida = () => ({ "main [data-atras]": [el("salir", { log })] });
  for (const [selector, paso] of [["dialog[open]", "capa.close"], ["#close-question-pdf", "capa"]]) {
    log = [];
    const atras = await entorno({ [selector]: el("capa", { log }) }, salida());
    atras();
    assert.deepEqual(log, [paso]);
  }
  log = [];
  const menu = { ...el("menu", { log }), open: true };
  let atras = await entorno({ "details.session-more[open]": menu }, salida());
  atras();
  assert.deepEqual([menu.open, log], [false, []]);
  log = [];
  atras = await entorno({ '.navitem[data-view="home"]': el("inicio", { log }) });
  atras();
  assert.deepEqual(log, ["inicio"], "sin destino marcado, como en el simulacro");
});

test("la sesión, la corrección y el supuesto marcan su destino de Atrás", async () => {
  const { readFile } = await import("node:fs/promises");
  const app = await readFile(new URL("../app/estudio.mjs", import.meta.url), "utf8");
  assert.match(app, /exam \? "" : '<button type="button" id="session-back" data-atras hidden><\/button>'/);
  assert.match(app, /get\("session-back"\)\.onclick = exitSession/);
  assert.match(app, /<button type="button" data-atras data-result-summary hidden><\/button>/);
  assert.match(app, /id="back-case-top" data-atras/);
});

test("escritos, vista imprimible y corrección guardada marcan su destino de Atrás", async () => {
  const { readFile } = await import("node:fs/promises");
  const app = await readFile(new URL("../app/estudio.mjs", import.meta.url), "utf8");
  for (const id of ["open-practice-back", "print-back", "archived-back"]) {
    assert.match(app, new RegExp(`id="${id}" data-atras`), id);
  }
  assert.match(app, /get\("archived-back"\)\.onclick = \(\) => go\("progress"\)/);
});
