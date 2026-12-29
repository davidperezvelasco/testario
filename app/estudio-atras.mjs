// Botón Atrás de Android y del navegador (y gesto Atrás): un solo recorrido hacia atrás,
// sin salir nunca de la app a mitad de una lectura, un control o un simulacro.
// Devuelve true si la app ha hecho algo; false solo si ya está en Inicio sin
// nada que cerrar (entonces la envoltura nativa manda la app a segundo plano,
// o el navegador sale de la web).
// Orden: diálogo/hoja/menú abierto → Enfoque → buscador del tema → control/pausa →
// destino [data-atras] de la vista (salir de la sesión, volver al resultado) → pestaña de Inicio.
const visible = el => {
  if (!el || el.closest("[hidden],[inert]")) return false;
  const r = el.getBoundingClientRect();
  return r.width > 0 && r.height > 0;
};
const primero = selector => [...document.querySelectorAll(selector)].find(visible);

// El siguiente paso hacia atrás, sin ejecutarlo; null si no queda nada.
function pendiente() {
  const dialogo = document.querySelector("dialog[open]");
  if (dialogo) return () => dialogo.close();
  const pdf = document.querySelector("#close-question-pdf");
  if (pdf) return () => pdf.click();
  const mas = document.getElementById("mas-sheet");
  if (mas && !mas.hidden) return () => document.getElementById("mas-toggle")?.click();
  const glosario = primero(".gt-gloss > button");
  if (glosario) return () => glosario.click();
  const menu = primero("details.session-more[open]");
  if (menu) return () => { menu.open = false; };
  const volver = primero('[data-guided="unfocus"]')
    || primero("[data-cerrar-buscar]")
    || primero('[data-guided="pause"]')
    || primero('[data-guided="overview"]')
    || primero('[data-guided="catalog"]')
    // El destino de la vista puede ser un botón oculto: se pulsa igual.
    || [...document.querySelectorAll("main [data-atras]")].find(el => !el.closest("[inert]"));
  if (volver) return () => volver.click();
  const inicio = document.querySelector('.navitem[data-view="home"]');
  if (inicio && inicio.getAttribute("aria-current") !== "page") return () => inicio.click();
  return null;
}

export function atras() {
  const paso = pendiente();
  paso?.();
  return Boolean(paso);
}

// Web: mientras quede algo que cerrar se mantiene una sola entrada de guarda en
// el historial (misma URL); Atrás la consume, da un paso y, si aún queda algo,
// se repone. En Inicio se retira, para salir de la web con una sola pulsación.
// La app Android llama a atras() por su cuenta y no usa el historial.
export function seguirHistorial() {
  if (typeof window.history?.pushState !== "function" || !window.MutationObserver ||
      window.location.hostname === "appassets.androidplatform.net") return;
  const { history } = window;
  const esGuarda = state => state?.testarioAtras === true;
  let armado = esGuarda(history.state), retirando = false, cola;
  let urlGuardada = armado ? (window.location?.href ?? "") : "";
  const sincronizar = () => {
    if (retirando || Boolean(pendiente()) === armado) return;
    if (armado) { retirando = true; history.back(); urlGuardada = ""; }
    else { history.pushState({ testarioAtras: true }, ""); armado = true; urlGuardada = window.location?.href ?? ""; }
  };
  const programar = () => {
    cola ??= setTimeout(() => { cola = undefined; sincronizar(); }, 0);
  };
  history.scrollRestoration = "manual";
  window.addEventListener("popstate", event => {
    const guarda = esGuarda(event.state);
    // Vuelta pedida aquí, avance hasta la guarda o entrada ajena: solo se anota.
    if (retirando || guarda || !armado) {
      retirando = false;
      armado = guarda;
      if (armado) urlGuardada = location.href;
      programar();
      return;
    }
    // Un hash tecleado o un enlace a otra vista cambia la URL: es navegación de
    // ruta, no Atrás; la guarda no debe cerrar el tema o diálogo actual.
    if ((window.location?.href ?? "") !== urlGuardada) {
      armado = false;
      retirando = false;
      programar();
      return;
    }
    armado = false;
    urlGuardada = "";
    atras();
    sincronizar();
  });
  // «Ir al contenido» no debe crear una entrada con ancla.
  document.querySelector("a.skip")?.addEventListener("click", event => {
    event.preventDefault();
    document.getElementById("principal")?.focus();
  });
  new window.MutationObserver(programar).observe(document.body,
    { subtree: true, childList: true, attributes: true, attributeFilter: ["open", "hidden", "inert", "aria-current"] });
  programar();
}

if (typeof window !== "undefined") window.opofuenteAtras = atras;
