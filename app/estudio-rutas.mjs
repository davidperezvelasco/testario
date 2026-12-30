// URLs compartibles de Testario: cada vista principal tiene un fragmento estable
// (estudio.html#tests, #progreso...) y el programa sigue yendo en ?programa=.
// Solo helpers puros: no tocan el DOM ni el historial (eso vive en estudio.mjs).

// vista interna → fragmento. El orden es el de la barra de navegación.
export const RUTAS = {
  home: "inicio", parati: "parati", guided: "temas", study: "tests", review: "repaso", cases: "supuestos",
  exam: "simulacros", progress: "progreso", agenda: "agenda", priorities: "prioridades",
  library: "biblioteca", downloads: "descargas",
};
const VISTAS = Object.fromEntries(Object.entries(RUTAS).map(([vista, hash]) => [hash, vista]));
const TEMA = /^[A-Za-z0-9][\w.-]{0,119}$/;

// «#tests», «tests» o «#/tests» → "tests" (minúsculas, sin # ni barra inicial).
const limpio = hash => {
  let texto = String(hash ?? "");
  try { texto = decodeURIComponent(texto); } catch { /* Se usa tal cual. */ }
  return texto.replace(/^#\/?/, "").replace(/\/+$/, "").trim();
};

// Fragmento de una vista, sin «#»; undefined si no tiene URL propia (sesión, resultados...).
export const hashDeVista = vista => RUTAS[vista];

// Tema abierto: «#tema/<id>» (el id es el del catálogo, p. ej. tai-2026-t12).
export const hashDeTema = id => TEMA.test(String(id ?? "")) ? `tema/${encodeURIComponent(id)}` : RUTAS.guided;

// Fragmento → { view, tema?, vacia?, desconocida?, clave }.
// Vacío = Inicio sin fragmento (URL limpia). Desconocido = cae en Inicio con aviso.
export function parsearRuta(hash) {
  const texto = limpio(hash);
  if (!texto) return { view: "home", vacia: true, clave: "inicio" };
  const bajo = texto.toLowerCase();
  if (VISTAS[bajo]) return { view: VISTAS[bajo], clave: bajo };
  const tema = /^tema\/(.+)$/i.exec(texto)?.[1];
  if (tema && TEMA.test(tema)) return { view: "guided", tema, clave: `tema/${tema}` };
  return { view: "home", desconocida: true, texto, clave: bajo };
}

// ¿El fragmento actual ya representa esta vista? (sin duplicar entradas del historial).
// Cualquier «#tema/<id>» vale para la vista de Temas. Un fragmento desconocido nunca coincide.
export function coincideRuta(hash, vista) {
  const ruta = parsearRuta(hash);
  return !ruta.desconocida && ruta.view === vista;
}

// URL de una vista conservando ruta y consulta (?programa=...). Sin hash para Inicio inicial.
export function urlDeRuta(ubicacion, hash) {
  const base = `${ubicacion.pathname ?? ""}${ubicacion.search ?? ""}`;
  return hash ? `${base}#${hash}` : base;
}

// Programa pedido por ?programa= (alias cortos incluidos); undefined si no hay uno válido.
const PROGRAMAS = { tai: "tai-2026", gsi: "gsi-2026", cyl: "cyl-soporte-2026",
  "tai-2026": "tai-2026", "gsi-2026": "gsi-2026", "cyl-soporte-2026": "cyl-soporte-2026" };
export function programaDeBusqueda(busqueda) {
  try { return PROGRAMAS[new URLSearchParams(busqueda).get("programa")?.toLowerCase()]; }
  catch { return undefined; }
}
