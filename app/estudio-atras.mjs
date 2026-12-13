// Botón Atrás de Android (y gesto Atrás): un solo recorrido hacia atrás,
// sin salir nunca de la app a mitad de una lectura, un control o un simulacro.
// Devuelve true si la app ha hecho algo; false solo si ya está en Inicio sin
// nada que cerrar (entonces la envoltura nativa manda la app a segundo plano).
// Orden: diálogo/hoja abierta → Enfoque → control/pausa → «‹ …» de la vista →
// pestaña de Inicio.
const visible = el => {
  if (!el || el.closest("[hidden],[inert]")) return false;
  const r = el.getBoundingClientRect();
  return r.width > 0 && r.height > 0;
};
const primero = selector => [...document.querySelectorAll(selector)].find(visible);

export function atras() {
  const dialogo = document.querySelector("dialog[open]");
  if (dialogo) { dialogo.close(); return true; }
  const pdf = document.querySelector("#close-question-pdf");
  if (pdf) { pdf.click(); return true; }
  const mas = document.getElementById("mas-sheet");
  if (mas && !mas.hidden) { document.getElementById("mas-toggle")?.click(); return true; }
  const glosario = primero(".gt-gloss > button");
  if (glosario) { glosario.click(); return true; }
  const volver = primero('[data-guided="unfocus"]')
    || primero('[data-guided="pause"]')
    || primero('[data-guided="overview"]')
    || primero('[data-guided="catalog"]')
    || [...document.querySelectorAll("main button, main a")].find(el => visible(el) && /^\s*‹/.test(el.textContent || ""));
  if (volver) { volver.click(); return true; }
  const inicio = document.querySelector('.navitem[data-view="home"]');
  if (inicio && inicio.getAttribute("aria-current") !== "page") { inicio.click(); return true; }
  return false;
}

if (typeof window !== "undefined") window.opofuenteAtras = atras;
