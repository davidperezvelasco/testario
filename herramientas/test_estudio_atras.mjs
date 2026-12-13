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
