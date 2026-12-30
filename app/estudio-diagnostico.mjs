/* Diagnóstico MVP de 20 preguntas (5 por bloque): selección determinista,
   corrección sin penalización arbitraria y priorización de hasta 3 bloques con
   lagunas. Módulo puro: sin DOM ni red. La persistencia del último resultado
   recibe el almacén por parámetro (getItem/setItem) y nunca lanza. */

import { RUTAS, hashDeTema } from "./estudio-rutas.mjs";

export const DIAGNOSTICO_POR_BLOQUE = 5;
export const DIAGNOSTICO_BLOQUES_MAX = 3;

const ESTADOS_EXCLUIDOS = new Set([
  "sin_verificar",
  "sin verificar",
  "anulada",
  "anulado",
  "propuesta",
  "provisional",
  "oficial_sin_etiqueta",
  "invalida",
  "invalid",
]);

const ESTADOS_OFICIALES = new Set(["definitiva", "oficial"]);
const ESTADOS_COTEJADOS = new Set(["cotejada_fuente", "fuente"]);

const esObjeto = valor => Boolean(valor) && typeof valor === "object" && !Array.isArray(valor);

function normalizarEstado(valor) {
  return typeof valor === "string" ? valor.trim().toLowerCase() : "";
}

function textoNoVacio(valor) {
  if (typeof valor === "string") return valor.trim().length > 0;
  if (Array.isArray(valor)) return valor.some(item => textoNoVacio(item));
  return false;
}

function idValido(valor) {
  if (typeof valor === "string") return valor.trim().length > 0;
  return typeof valor === "number" && Number.isFinite(valor);
}

function claveBloque(valor) {
  return String(valor ?? "").trim();
}

function compararBloques(a, b) {
  const na = Number(a);
  const nb = Number(b);
  if (Number.isFinite(na) && Number.isFinite(nb) && na !== nb) return na - nb;
  return String(a).localeCompare(String(b), "es", { numeric: true });
}

/** Hash FNV-1a de 32 bits para ordenar de forma determinista según semilla. */
function hashSemilla(texto) {
  let hash = 0x811c9dc5;
  for (let i = 0; i < texto.length; i += 1) {
    hash ^= texto.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

/** Indica si una fila tiene clave utilizable para diagnóstico puntuable. */
export function esClaveValida(fila) {
  if (!esObjeto(fila) || !idValido(fila.id)) return false;
  if (fila.outsideProgram === true || fila.anulada === true) return false;
  if (!Number.isInteger(fila.c) || fila.c < 0) return false;
  if (Array.isArray(fila.o) && fila.o.length > 0 && fila.c >= fila.o.length) return false;
  const estado = normalizarEstado(fila.keyState ?? fila.keyStatus ?? fila.proof);
  if (estado && ESTADOS_EXCLUIDOS.has(estado)) return false;
  return true;
}

function prioridadCalidad(fila) {
  const explicacion = textoNoVacio(fila.x) ? 1 : 0;
  const estado = normalizarEstado(fila.keyState ?? fila.keyStatus);
  const prueba = normalizarEstado(fila.proof);
  let fuente = 0;
  if (ESTADOS_OFICIALES.has(estado) || prueba === "oficial") fuente = 2;
  else if (ESTADOS_COTEJADOS.has(estado) || ESTADOS_COTEJADOS.has(prueba)) fuente = 1;
  // Primero con explicación, luego calidad de la fuente (oficial > cotejada > sin etiqueta).
  return explicacion * 10 + fuente;
}

function leerBloques(filas, bloquesOpt) {
  if (Array.isArray(bloquesOpt) && bloquesOpt.length > 0) {
    const vistos = new Set();
    const lista = [];
    for (const raw of bloquesOpt) {
      const clave = claveBloque(raw);
      if (!clave || vistos.has(clave)) continue;
      vistos.add(clave);
      lista.push(clave);
    }
    return lista;
  }
  const vistos = new Set();
  for (const fila of filas) {
    if (!esObjeto(fila) || fila.b === undefined || fila.b === null) continue;
    const clave = claveBloque(fila.b);
    if (clave) vistos.add(clave);
  }
  return [...vistos].sort(compararBloques);
}

/**
 * Selecciona hasta `porBloque` preguntas distintas por cada bloque de forma
 * determinista según `semilla`, priorizando clave válida y explicación.
 * Si un bloque no alcanza `porBloque`, devuelve las disponibles y documenta el hueco.
 */
export function seleccionarDiagnostico(filas, opciones = {}) {
  const lista = Array.isArray(filas) ? filas : [];
  const opts = esObjeto(opciones) ? opciones : {};
  const porBloqueObjetivo = Number.isInteger(opts.porBloque) && opts.porBloque > 0
    ? opts.porBloque
    : DIAGNOSTICO_POR_BLOQUE;
  const semilla = opts.semilla === undefined || opts.semilla === null ? "diagnostico-v1" : String(opts.semilla);
  const bloques = leerBloques(lista, opts.bloques);
  const bloquesSet = new Set(bloques);

  const candidatosPorBloque = new Map(bloques.map(b => [b, []]));
  const idsVistos = new Set();
  let excluidas = 0;

  for (const fila of lista) {
    if (!esClaveValida(fila)) {
      excluidas += 1;
      continue;
    }
    const id = String(fila.id);
    if (idsVistos.has(id)) {
      excluidas += 1;
      continue;
    }
    const bloque = claveBloque(fila.b);
    if (!bloquesSet.has(bloque)) {
      excluidas += 1;
      continue;
    }
    idsVistos.add(id);
    candidatosPorBloque.get(bloque).push(fila);
  }

  const seleccion = [];
  const recuentoPorBloque = {};
  const huecos = {};
  let faltantes = 0;

  for (const bloque of bloques) {
    const candidatos = candidatosPorBloque.get(bloque) ?? [];
    candidatos.sort((a, b) => {
      const difCalidad = prioridadCalidad(b) - prioridadCalidad(a);
      if (difCalidad !== 0) return difCalidad;
      const ha = hashSemilla(`${semilla}|${bloque}|${a.id}`);
      const hb = hashSemilla(`${semilla}|${bloque}|${b.id}`);
      if (ha !== hb) return ha - hb;
      return String(a.id).localeCompare(String(b.id), "es");
    });
    const elegidas = candidatos.slice(0, porBloqueObjetivo);
    seleccion.push(...elegidas);
    recuentoPorBloque[bloque] = elegidas.length;
    const hueco = porBloqueObjetivo - elegidas.length;
    if (hueco > 0) {
      huecos[bloque] = hueco;
      faltantes += hueco;
    }
  }

  return {
    seleccion,
    ids: seleccion.map(q => q.id),
    bloques,
    porBloque: recuentoPorBloque,
    huecos,
    faltantes,
    objetivo: bloques.length * porBloqueObjetivo,
    semilla,
    excluidas,
  };
}

function leerRespuesta(respuestas, id, indice) {
  if (respuestas instanceof Map) {
    if (respuestas.has(id)) return respuestas.get(id);
    return respuestas.get(String(id));
  }
  if (Array.isArray(respuestas)) return respuestas[indice];
  if (esObjeto(respuestas)) {
    if (Object.prototype.hasOwnProperty.call(respuestas, id)) return respuestas[id];
    const k = String(id);
    if (Object.prototype.hasOwnProperty.call(respuestas, k)) return respuestas[k];
  }
  return undefined;
}

function normalizarRespuesta(raw) {
  if (raw === undefined || raw === null || raw === "") return null;
  if (typeof raw === "number") return Number.isInteger(raw) && raw >= 0 ? raw : null;
  if (typeof raw === "string" && /^\d+$/.test(raw.trim())) return Number(raw.trim());
  return null;
}

function crearCubo(extra) {
  return { ...extra, aciertos: 0, errores: 0, blancos: 0, total: 0 };
}

/**
 * Corrige una selección del diagnóstico sin penalización arbitraria.
 * `respuestas` puede indexarse por `id` (objeto o Map) o por posición (array).
 * Valores null/undefined/"" cuentan como blanco; ids repetidos en la selección
 * solo puntúan una vez.
 */
export function corregirDiagnostico(seleccion, respuestas = {}, opciones = {}) {
  const lista = Array.isArray(seleccion) ? seleccion : [];
  const opts = esObjeto(opciones) ? opciones : {};
  const penalizacion = Number.isFinite(opts.penalizacion) && opts.penalizacion > 0 ? opts.penalizacion : 0;

  let aciertos = 0;
  let errores = 0;
  let blancos = 0;
  let duplicadosIgnorados = 0;
  const idsProcesados = new Set();
  const porBloque = {};
  const porTema = {};
  const detalle = [];

  for (let i = 0; i < lista.length; i += 1) {
    const q = lista[i];
    if (!esObjeto(q) || !idValido(q.id)) continue;
    const idKey = String(q.id);
    if (idsProcesados.has(idKey)) {
      duplicadosIgnorados += 1;
      continue;
    }
    idsProcesados.add(idKey);

    const bloque = claveBloque(q.b) || "sin_bloque";
    const tema = claveBloque(q.t) || "sin_tema";
    if (!porBloque[bloque]) porBloque[bloque] = crearCubo({ bloque });
    if (!porTema[tema]) porTema[tema] = crearCubo({ tema, bloque });

    const respuesta = normalizarRespuesta(leerRespuesta(respuestas, q.id, i));
    let estado;
    if (respuesta === null) {
      estado = "blanco";
      blancos += 1;
      porBloque[bloque].blancos += 1;
      porTema[tema].blancos += 1;
    } else if (respuesta === q.c) {
      estado = "acierto";
      aciertos += 1;
      porBloque[bloque].aciertos += 1;
      porTema[tema].aciertos += 1;
    } else {
      estado = "error";
      errores += 1;
      porBloque[bloque].errores += 1;
      porTema[tema].errores += 1;
    }

    porBloque[bloque].total += 1;
    porTema[tema].total += 1;
    detalle.push({
      id: q.id,
      bloque,
      tema,
      respuesta,
      clave: q.c,
      estado,
    });
  }

  const total = aciertos + errores + blancos;
  const puntosNetos = penalizacion > 0 ? Math.max(0, aciertos - errores * penalizacion) : aciertos;
  const notaOrientativa = total > 0 ? Math.round((puntosNetos / total) * 1000) / 100 : 0;
  const porcentaje = total > 0 ? Math.round((aciertos / total) * 1000) / 10 : 0;

  return {
    aciertos,
    errores,
    blancos,
    total,
    notaOrientativa,
    porcentaje,
    penalizacion,
    porBloque,
    porTema,
    detalle,
    duplicadosIgnorados,
  };
}

function buscarFila(filasPorId, id) {
  if (!filasPorId) return null;
  if (filasPorId instanceof Map) return filasPorId.get(id) ?? filasPorId.get(String(id)) ?? null;
  if (esObjeto(filasPorId)) {
    if (Object.prototype.hasOwnProperty.call(filasPorId, id)) return filasPorId[id];
    const k = String(id);
    if (Object.prototype.hasOwnProperty.call(filasPorId, k)) return filasPorId[k];
  }
  return null;
}

function textoMotivo(errores, blancos, total) {
  const partes = [];
  if (errores > 0) partes.push(errores === 1 ? "1 error" : `${errores} errores`);
  if (blancos > 0) partes.push(blancos === 1 ? "1 blanco" : `${blancos} blancos`);
  return `${partes.join(" y ")} de ${total} ${total === 1 ? "pregunta" : "preguntas"}`;
}

/**
 * Ordena los bloques por errores + blancos descendente (desempate: número de bloque asc)
 * y devuelve hasta 3 bloques con lagunas y temas fallados/omitidos sugeridos.
 * Sin lagunas devuelve modo "ampliacion".
 */
export function prioridadesDiagnostico(resultado, filasPorId = null) {
  const res = esObjeto(resultado) ? resultado : {};
  const porBloque = esObjeto(res.porBloque) ? res.porBloque : {};
  const detalle = Array.isArray(res.detalle) ? res.detalle : [];

  const temasPorBloque = new Map();
  for (const item of detalle) {
    if (!esObjeto(item) || (item.estado !== "error" && item.estado !== "blanco")) continue;
    const fila = buscarFila(filasPorId, item.id);
    const bloque = claveBloque(item.bloque ?? fila?.b) || "sin_bloque";
    const tema = claveBloque(item.tema ?? fila?.t) || "sin_tema";
    if (!temasPorBloque.has(bloque)) temasPorBloque.set(bloque, new Map());
    const mapa = temasPorBloque.get(bloque);
    if (!mapa.has(tema)) mapa.set(tema, { tema, errores: 0, blancos: 0, total: 0 });
    const entry = mapa.get(tema);
    if (item.estado === "error") entry.errores += 1;
    else entry.blancos += 1;
    entry.total += 1;
  }

  const conLagunas = [];
  let totalLagunas = 0;

  for (const [clave, datos] of Object.entries(porBloque)) {
    if (!esObjeto(datos)) continue;
    const errores = Number.isFinite(datos.errores) ? datos.errores : 0;
    const blancos = Number.isFinite(datos.blancos) ? datos.blancos : 0;
    const aciertos = Number.isFinite(datos.aciertos) ? datos.aciertos : 0;
    const total = Number.isFinite(datos.total) ? datos.total : aciertos + errores + blancos;
    const lagunas = errores + blancos;
    totalLagunas += lagunas;
    if (lagunas <= 0) continue;

    const temasMapa = temasPorBloque.get(clave) ?? new Map();
    const temas = [...temasMapa.values()]
      .sort((a, b) => (b.total - a.total) || a.tema.localeCompare(b.tema, "es", { numeric: true }))
      .map(entry => entry.tema);

    conLagunas.push({
      bloque: clave,
      aciertos,
      errores,
      blancos,
      total,
      lagunas,
      temas,
      motivo: textoMotivo(errores, blancos, total),
    });
  }

  conLagunas.sort((a, b) => (b.lagunas - a.lagunas) || compararBloques(a.bloque, b.bloque));
  const bloques = conLagunas.slice(0, DIAGNOSTICO_BLOQUES_MAX);

  if (bloques.length === 0) {
    const aciertos = Number.isFinite(res.aciertos) ? res.aciertos : 0;
    const total = Number.isFinite(res.total) ? res.total : 0;
    return {
      modo: "ampliacion",
      sinLagunas: true,
      totalLagunas: 0,
      bloques: [],
      mensaje: total > 0
        ? `Sin lagunas detectadas (${aciertos}/${total} aciertos). Ningún bloque crítico: puedes pasar a ampliación o simulacro.`
        : "Sin datos suficientes para priorizar bloques.",
    };
  }

  const primero = bloques[0];
  return {
    modo: "refuerzo",
    sinLagunas: false,
    totalLagunas,
    bloques,
    mensaje: `Prioriza el bloque ${primero.bloque} (${primero.motivo}).`,
  };
}

/* ---------------------------------------------------------------------------
   Flujo del diagnóstico inicial (estado + plantillas). Sigue sin tocar el DOM,
   la red ni el almacenamiento: estudio.mjs inyecta lo que depende de la app
   (escapado, opciones, nombres de bloque/tema) y pinta el HTML resultante.
   El diagnóstico en curso vive solo en memoria: salir lo descarta. Al terminar,
   estudio.mjs guarda el último resultado por programa (ver más abajo). */

export const DIAGNOSTICO_PROGRAMA = "tai-2026";
export const DIAGNOSTICO_BLOQUES = ["b1", "b2", "b3", "b4"];
export const DIAGNOSTICO_TOTAL = DIAGNOSTICO_BLOQUES.length * DIAGNOSTICO_POR_BLOQUE;
// Con menos preguntas que esto no se ofrece un diagnóstico fiable.
export const DIAGNOSTICO_MINIMO = 10;

/** Semilla estable por día e intento: recargar el mismo día repite la selección; «Repetir» la cambia. */
export const semillaDiagnostico = (dia, intento = 1) => `diagnostico-${dia}-${intento}`;

/**
 * Prepara la selección a partir del banco ya filtrado. `disponible` indica si hay
 * material suficiente; `reducido`, que faltan preguntas pero se puede empezar.
 */
export function prepararDiagnostico(filas, opciones = {}) {
  const plan = seleccionarDiagnostico(filas, { bloques: DIAGNOSTICO_BLOQUES, porBloque: DIAGNOSTICO_POR_BLOQUE, ...opciones });
  const total = plan.seleccion.length;
  return { ...plan, total, disponible: total >= DIAGNOSTICO_MINIMO, reducido: total > 0 && plan.faltantes > 0 };
}

/** Estado inicial de un diagnóstico en curso (preguntas fijas, respuestas por id). */
export function crearDiagnostico(plan) {
  const preguntas = Array.isArray(plan?.seleccion) ? [...plan.seleccion] : [];
  return { preguntas, respuestas: {}, indice: 0, semilla: plan?.semilla ?? "", faltantes: plan?.faltantes ?? 0,
    huecos: plan?.huecos ?? {}, fase: "curso", fin: null };
}

/** Marca o desmarca una opción. Volver a pulsar la elegida la deja en blanco. */
export function responderDiagnostico(estado, indice, opcion) {
  const q = estado.preguntas[indice];
  if (!q || estado.fase !== "curso") return estado;
  const clave = String(q.id);
  const maximo = Array.isArray(q.o) && q.o.length ? q.o.length : 4;
  if (!Number.isInteger(opcion) || opcion < 0 || opcion >= maximo || estado.respuestas[clave] === opcion) delete estado.respuestas[clave];
  else estado.respuestas[clave] = opcion;
  return estado;
}

export function dejarEnBlancoDiagnostico(estado, indice) {
  const q = estado.preguntas[indice];
  if (q) delete estado.respuestas[String(q.id)];
  return estado;
}

export function moverDiagnostico(estado, destino) {
  const ultimo = estado.preguntas.length - 1;
  estado.indice = Math.min(Math.max(0, Number.isInteger(destino) ? destino : estado.indice), Math.max(0, ultimo));
  return estado;
}

export function avanceDiagnostico(estado) {
  const total = estado.preguntas.length;
  const respondidas = estado.preguntas.filter(q => Number.isInteger(estado.respuestas[String(q.id)])).length;
  return { total, respondidas, blancos: total - respondidas, completo: total > 0 && respondidas === total };
}

/** Corrige y prioriza. Una vez finalizado el estado ya no admite cambios. */
export function finalizarDiagnostico(estado) {
  const resultado = corregirDiagnostico(estado.preguntas, estado.respuestas);
  const filasPorId = new Map(estado.preguntas.map(q => [String(q.id), q]));
  const prioridades = prioridadesDiagnostico(resultado, filasPorId);
  estado.fase = "resultado";
  estado.fin = { resultado, prioridades };
  return estado.fin;
}

const num = valor => (Number.isFinite(valor) ? valor : 0);
const plural = (n, uno, otros) => `${n} ${n === 1 ? uno : otros}`;
const letraOpcion = i => "ABCD"[i] ?? String(i + 1);

function ayudas(h = {}) {
  const esc = h.esc ?? (v => String(v ?? ""));
  return { esc, inline: h.inline ?? esc, bloque: h.bloque ?? (b => `Bloque ${String(b).replace(/^b/i, "")}`),
    tema: h.tema ?? (t => String(t)), temaCorto: h.temaCorto ?? h.tema ?? (t => String(t)), opciones: h.opciones };
}

/** Pantalla de entrada: qué es, cuántas preguntas hay y avisos si falta material. */
export function diagnosticoIntroHtml(plan, h = {}) {
  const { esc, bloque } = ayudas(h);
  const total = num(plan?.total);
  const aviso = !plan?.disponible
    ? `<p class="diag-aviso" role="alert">No hay preguntas suficientes para el diagnóstico en este dispositivo${total ? ` (solo ${total})` : ""}. Conéctate o descarga los bloques en Descargas y vuelve a intentarlo.</p>`
    : plan.reducido
      ? `<p class="diag-aviso" role="status">Diagnóstico reducido: hay ${total} de ${num(plan.objetivo)} preguntas disponibles (${Object.entries(plan.huecos ?? {})
        .map(([b, n]) => `${esc(bloque(b))}: faltan ${n}`).join(" · ")}).</p>` : "";
  return `<section class="panel gap diag diag-intro pr-result" aria-labelledby="diag-title">
    <h1 id="diag-title">Diagnóstico inicial</h1>
    <p>${plural(total || DIAGNOSTICO_TOTAL, "pregunta", "preguntas")} de TAI, ${DIAGNOSTICO_POR_BLOQUE} por bloque, para saber por dónde empezar. Sin tiempo ni penalización.</p>
    <ul class="diag-reglas"><li>Puedes dejar preguntas en blanco o saltarlas.</li><li>No verás las respuestas correctas hasta terminar.</li><li>Si sales antes, no se guarda ni afecta a tu progreso.</li><li>Al terminar se guarda tu último resultado en este dispositivo y las falladas o en blanco pasan a Repaso como dudas, sin contar intentos.</li></ul>
    ${aviso}
    ${plan?.parcial ? `<p class="sub" role="status">Sin el banco completo: solo se usan las preguntas de tus descargas.</p>` : ""}
    <div class="actions"><button type="button" class="button primary" id="diag-start"${plan?.disponible ? "" : " disabled"}>Empezar diagnóstico</button>
      <button type="button" class="button quiet" data-go="home">Volver a Inicio</button></div>
  </section>`;
}

/** Aviso cuando el programa activo no es el del diagnóstico: no se inventan preguntas. */
export function diagnosticoNoDisponibleHtml(programa, h = {}) {
  const { esc } = ayudas(h);
  return `<section class="panel gap diag diag-intro pr-result" aria-labelledby="diag-title">
    <h1 id="diag-title">Diagnóstico inicial</h1>
    <p role="status">El diagnóstico inicial de 20 preguntas solo está disponible para TAI 2026. Tu oposición activa es ${esc(programa)}.</p>
    <div class="actions"><button type="button" class="button primary" id="diag-use-tai">Cambiar a TAI y hacer el diagnóstico</button>
      <button type="button" class="button quiet" data-go="home">Volver a Inicio</button></div>
  </section>`;
}

/** Pregunta en curso: posición «n / 20», opciones sin corrección y navegación. */
export function diagnosticoPreguntaHtml(estado, h = {}) {
  const { esc, inline, bloque } = ayudas(h);
  const i = estado.indice, total = estado.preguntas.length, q = estado.preguntas[i];
  const elegida = estado.respuestas[String(q.id)];
  const { respondidas, completo } = avanceDiagnostico(estado);
  const opciones = typeof h.opciones === "function" ? h.opciones(q, Number.isInteger(elegida) ? elegida : undefined)
    : (q.o ?? []).map((texto, k) => `<button type="button" class="option${k === elegida ? " selected" : ""}" data-choice="${k}" aria-pressed="${k === elegida}"><span class="letter">${letraOpcion(k)}</span><span>${inline(texto)}</span></button>`).join("");
  const ultima = i === total - 1;
  return `<section class="panel gap diag diag-pregunta pr-session" aria-labelledby="diag-q">
    <div class="session-head"><strong>Diagnóstico inicial</strong><span class="session-position" id="diag-pos" aria-live="polite">${i + 1} / ${total}</span></div>
    <progress class="session-track" aria-label="Preguntas respondidas" max="${total}" value="${respondidas}"></progress>
    <p class="question-meta">${esc(bloque(q.b))}${Number.isInteger(elegida) ? " · respondida" : " · sin responder"}</p>
    <h1 id="diag-q" class="question-title" tabindex="-1">${(h.enunciado ?? inline)(q.e)}</h1>
    <div class="options" role="group" aria-labelledby="diag-q">${opciones}</div>
    <div class="diag-nav">
      <button type="button" class="button" id="diag-prev"${i === 0 ? " disabled" : ""}>‹ Anterior</button>
      <button type="button" class="button quiet" id="diag-skip">${Number.isInteger(elegida) || ultima ? "Dejar en blanco" : "Saltar"}</button>
      ${ultima ? `<button type="button" class="button primary" id="diag-finish">${completo ? "Ver resultado" : "Finalizar"}</button>`
        : `<button type="button" class="button primary" id="diag-next">Siguiente ›</button>`}
    </div>
    <p class="sub diag-resumen">${plural(respondidas, "respondida", "respondidas")} de ${total}. ${ultima ? "" : `<button type="button" class="link" id="diag-finish-early">${completo ? "Ver resultado" : "Terminar ahora"}</button>`}</p>
  </section>`;
}

/** Resultado: aciertos/errores/blancos, desglose por bloque, hasta 3 prioridades y repaso.
 *  También pinta un resultado guardado (estadoDeRegistro): sin preguntas, sin correcciones. */
export function diagnosticoResultadoHtml(estado, h = {}) {
  const { esc, inline, bloque, tema, temaCorto } = ayudas(h);
  const { resultado, prioridades } = estado.fin;
  const preguntas = Array.isArray(estado.preguntas) ? estado.preguntas : [];
  const detalle = Array.isArray(resultado.detalle) ? resultado.detalle : [];
  const porBloque = Object.values(resultado.porBloque).sort((a, b) => String(a.bloque).localeCompare(String(b.bloque), "es", { numeric: true }));
  const filas = porBloque.map(b => `<tr><th scope="row">${esc(bloque(b.bloque))}</th><td>${b.aciertos}</td><td>${b.errores}</td><td>${b.blancos}</td><td>${b.total}</td></tr>`).join("");
  const prior = prioridades.sinLagunas
    ? `<p class="diag-mensaje">${esc(prioridades.mensaje)}</p>`
    : `<ol class="diag-prioridades">${prioridades.bloques.map(p => {
      const temas = (p.temas ?? []).slice(0, 3);
      const acciones = temas.slice(0, 2).map(t => `<button type="button" class="button" data-diag-tema="${esc(t)}" title="${esc(tema(t))}">Estudiar ${esc(temaCorto(t))}</button>`).join("");
      return `<li><strong>${esc(bloque(p.bloque))}</strong> <span class="sub">${esc(p.motivo)}</span>
        ${temas.length ? `<p class="sub">Temas a reforzar: ${temas.map(t => esc(tema(t))).join(", ")}.</p>` : ""}
        <div class="actions">${acciones}<button type="button" class="button primary" data-diag-bloque="${esc(p.bloque)}">Practicar ${esc(bloque(p.bloque))}</button></div></li>`;
    }).join("")}</ol>`;
  const letra = i => (Number.isInteger(i) ? letraOpcion(i) : "—");
  const repaso = detalle.map((d, k) => {
    const q = preguntas.find(p => String(p.id) === String(d.id)) ?? {};
    const estadoTxt = d.estado === "acierto" ? "Acierto" : d.estado === "error" ? "Error" : "En blanco";
    return `<li class="diag-rev diag-${d.estado}"><strong>${k + 1}. ${estadoTxt}</strong> · ${esc(bloque(d.bloque))}
      <p>${inline(q.e ?? "")}</p>
      <p class="sub">Tu respuesta: ${esc(letra(d.respuesta))} · Correcta: ${esc(letra(d.clave))}${Array.isArray(q.o) && q.o[d.clave] !== undefined ? ` — ${inline(q.o[d.clave])}` : ""}</p>
      ${q.x ? `<p class="sub">${inline(Array.isArray(q.x) ? q.x.join(" ") : q.x)}</p>` : ""}</li>`;
  }).join("");
  const fecha = h.fecha ?? (d => d);
  const guardado = estado.guardado?.fecha
    ? `<p class="sub diag-guardado" role="status">Resultado guardado el ${esc(fecha(estado.guardado.fecha))}. Repetir el diagnóstico lo sustituye.</p>` : "";
  const aRepaso = estado.repaso
    ? `<p class="sub diag-repaso" role="status">${estado.repaso.ok
      ? `${plural(estado.repaso.n, "pregunta fallada o en blanco añadida", "preguntas falladas o en blanco añadidas")} a Repaso como dudas (sin contar intentos).`
      : "No se pudieron añadir las falladas y en blanco a Repaso."}</p>` : "";
  return `<section class="panel gap diag diag-resultado pr-result" aria-labelledby="diag-title">
    <h1 id="diag-title">Resultado del diagnóstico</h1>
    ${guardado}
    <p class="diag-total" role="status"><strong>${resultado.aciertos} aciertos</strong> de ${resultado.total} · ${resultado.errores} errores · ${resultado.blancos} en blanco (${String(resultado.porcentaje).replace(".", ",")} % de aciertos)</p>
    ${estado.faltantes ? `<p class="diag-aviso">Diagnóstico reducido: faltaban ${estado.faltantes} preguntas en el material disponible.</p>` : ""}
    ${aRepaso}
    <h2>Por bloque</h2>
    <div class="table-scroll"><table class="diag-tabla"><thead><tr><th scope="col">Bloque</th><th scope="col">Aciertos</th><th scope="col">Errores</th><th scope="col">Blancos</th><th scope="col">Total</th></tr></thead><tbody>${filas}</tbody></table></div>
    <h2>${prioridades.sinLagunas ? "Siguiente paso" : "Por dónde empezar"}</h2>
    ${prior}
    ${repaso ? `<details class="diag-detalle"><summary>Ver respuestas y correcciones</summary><ol class="diag-revision">${repaso}</ol></details>` : ""}
    <div class="actions"><button type="button" class="button primary" id="diag-repeat">Repetir diagnóstico</button>
      <button type="button" class="button quiet" data-go="home">Volver a Inicio</button></div>
  </section>`;
}

/* ---------------------------------------------------------------------------
   Último resultado por programa. Se guarda en un único almacén JSON
   (`opofuente-diagnostico-v1`) con la forma { v: 1, programas: { <id>: registro } }.
   Solo lleva fecha, aciertos/errores/blancos, desglose por bloque, prioridades y
   los ids de las falladas o en blanco: ni enunciados ni respuestas. Todo se
   valida al leer y al escribir; un dato corrupto se ignora como si no existiera. */

export const DIAGNOSTICO_STORAGE_KEY = "opofuente-diagnostico-v1";
const MAX_CONTADOR = 200, MAX_BLOQUES = 12, MAX_TEMAS = 10, MAX_IDS = 60, MAX_TEXTO = 300;
const PROGRAMA_VALIDO = /^[a-z0-9][a-z0-9-]{0,39}$/;
const FECHA_VALIDA = /^\d{4}-\d{2}-\d{2}$/;

const contador = (valor, max = MAX_CONTADOR) => (Number.isInteger(valor) && valor >= 0 && valor <= max ? valor : null);
const cadena = (valor, max = 80) => (typeof valor === "string" && valor.trim() !== "" && valor.length <= max ? valor : null);

function normalizarCubo(raw) {
  if (!esObjeto(raw)) return null;
  const bloque = cadena(raw.bloque, 40);
  const aciertos = contador(raw.aciertos), errores = contador(raw.errores), blancos = contador(raw.blancos);
  if (!bloque || aciertos === null || errores === null || blancos === null) return null;
  const total = aciertos + errores + blancos;
  if (raw.total !== undefined && raw.total !== total) return null;
  return { bloque, aciertos, errores, blancos, total };
}

function leerPrioridades(raw) {
  if (esObjeto(raw) && Array.isArray(raw.bloques) && raw.bloques.length <= DIAGNOSTICO_BLOQUES_MAX && (raw.modo === "refuerzo" || raw.modo === "ampliacion")) {
    const lista = [];
    for (const item of raw.bloques) {
      const cubo = normalizarCubo(item);
      if (!cubo) return null;
      const temas = Array.isArray(item.temas) ? item.temas.map(t => cadena(t, 120)).filter(Boolean).slice(0, MAX_TEMAS) : [];
      lista.push({ ...cubo, lagunas: cubo.errores + cubo.blancos, temas,
        motivo: cadena(item.motivo, MAX_TEXTO) ?? textoMotivo(cubo.errores, cubo.blancos, cubo.total) });
    }
    const sinLagunas = raw.modo === "ampliacion";
    if (sinLagunas !== (lista.length === 0)) return null;
    return { modo: raw.modo, sinLagunas, totalLagunas: contador(raw.totalLagunas) ?? lista.reduce((n, b) => n + b.lagunas, 0),
      bloques: lista, mensaje: cadena(raw.mensaje, MAX_TEXTO) ?? "" };
  }
  return null;
}

// Prioridades ausentes o ilegibles: se recalculan desde el desglose (sin los temas).
const normalizarPrioridades = (raw, bloques, aciertos, total) => leerPrioridades(raw) ??
  prioridadesDiagnostico({ aciertos, total, porBloque: Object.fromEntries(bloques.map(b => [b.bloque, b])), detalle: [] });

/** Valida y normaliza un registro; null si no es utilizable. */
export function normalizarRegistro(raw) {
  if (!esObjeto(raw) || !FECHA_VALIDA.test(raw.fecha ?? "")) return null;
  if (!Array.isArray(raw.bloques) || raw.bloques.length === 0 || raw.bloques.length > MAX_BLOQUES) return null;
  const bloques = [];
  for (const item of raw.bloques) {
    const cubo = normalizarCubo(item);
    if (!cubo || bloques.some(b => b.bloque === cubo.bloque)) return null;
    bloques.push(cubo);
  }
  bloques.sort((a, b) => compararBloques(a.bloque, b.bloque));
  const aciertos = bloques.reduce((n, b) => n + b.aciertos, 0);
  const errores = bloques.reduce((n, b) => n + b.errores, 0);
  const blancos = bloques.reduce((n, b) => n + b.blancos, 0);
  const total = aciertos + errores + blancos;
  if (total < 1 || total > MAX_CONTADOR) return null;
  // Los totales declarados deben coincidir con el desglose: si no, el dato no es fiable.
  for (const [campo, valor] of [["aciertos", aciertos], ["errores", errores], ["blancos", blancos], ["total", total]]) {
    if (raw[campo] !== undefined && raw[campo] !== valor) return null;
  }
  const prioridades = normalizarPrioridades(raw.prioridades, bloques, aciertos, total);
  if (!prioridades) return null;
  const ids = Array.isArray(raw.fallos) ? [...new Set(raw.fallos.map(id => cadena(String(id ?? ""), 120)).filter(Boolean))].slice(0, MAX_IDS) : [];
  const repaso = esObjeto(raw.repaso) && contador(raw.repaso.n) !== null ? { n: raw.repaso.n, ok: raw.repaso.ok === true } : null;
  return {
    fecha: raw.fecha,
    ts: Number.isFinite(raw.ts) && raw.ts >= 0 ? raw.ts : 0,
    intento: Number.isInteger(raw.intento) && raw.intento >= 1 && raw.intento <= 9999 ? raw.intento : 1,
    semilla: typeof raw.semilla === "string" ? raw.semilla.slice(0, 80) : "",
    aciertos, errores, blancos, total,
    porcentaje: Math.round((aciertos / total) * 1000) / 10,
    faltantes: contador(raw.faltantes) ?? 0,
    bloques, prioridades, fallos: ids, repaso,
  };
}

/** Proyecta un registro acotado para comprobar la copia antes de importarla. */
export function proyectarDiagnosticoParaCopia(raw, programa) {
  const prioridadesRaw = raw?.prioridades?.bloques;
  if (!PROGRAMA_VALIDO.test(programa) || typeof raw?.fecha !== "string" ||
      !Array.isArray(raw.fallos) || raw.fallos.length > MAX_IDS || raw.fallos.some(id => typeof id !== "string") ||
      !Array.isArray(prioridadesRaw) || prioridadesRaw.length > DIAGNOSTICO_BLOQUES_MAX ||
      prioridadesRaw.some(bloque => bloque?.temas?.length > MAX_TEMAS)) return null;
  const registro = normalizarRegistro(raw);
  if (!registro) return null;
  const { prioridades, bloques, errores, blancos, fallos } = registro;
  if (prioridades.totalLagunas !== errores + blancos || prioridades.sinLagunas !== (errores + blancos === 0) ||
      fallos.length > errores + blancos || new Set(prioridades.bloques.map(b => b.bloque)).size !== prioridades.bloques.length ||
      !prioridades.bloques.every(p => p.lagunas > 0 && bloques.some(b => b.bloque === p.bloque &&
        b.aciertos === p.aciertos && b.errores === p.errores && b.blancos === p.blancos))) return null;
  return registro;
}

/** Registro de un diagnóstico terminado (estado.fin). meta: { fecha, ts, intento, repaso }. */
export function registroDeDiagnostico(estado, meta = {}) {
  const fin = estado?.fin;
  if (!esObjeto(fin?.resultado) || !esObjeto(fin.prioridades)) return null;
  const { resultado, prioridades } = fin;
  const detalle = Array.isArray(resultado.detalle) ? resultado.detalle : [];
  return normalizarRegistro({
    fecha: meta.fecha, ts: meta.ts, intento: meta.intento, semilla: estado.semilla, faltantes: estado.faltantes,
    aciertos: resultado.aciertos, errores: resultado.errores, blancos: resultado.blancos,
    bloques: Object.values(resultado.porBloque ?? {}), prioridades,
    fallos: detalle.filter(d => d?.estado === "error" || d?.estado === "blanco").map(d => d.id),
    repaso: meta.repaso,
  });
}

function leerProgramas(almacen) {
  try {
    const bruto = almacen?.getItem(DIAGNOSTICO_STORAGE_KEY);
    if (!bruto) return {};
    const datos = JSON.parse(bruto);
    return esObjeto(datos) && esObjeto(datos.programas) ? datos.programas : {};
  } catch { return {}; }
}

/** Último diagnóstico guardado de un programa; null si no hay, está corrupto o el almacén falla. */
export function leerDiagnostico(almacen, programa) {
  if (typeof programa !== "string" || !PROGRAMA_VALIDO.test(programa)) return null;
  const programas = leerProgramas(almacen);
  return Object.hasOwn(programas, programa) ? normalizarRegistro(programas[programa]) : null;
}

/** Sustituye el último diagnóstico del programa y conserva los demás. true si quedó escrito. */
export function guardarDiagnostico(almacen, programa, registro) {
  try {
    if (typeof programa !== "string" || !PROGRAMA_VALIDO.test(programa)) return false;
    const nuevo = normalizarRegistro(registro);
    if (!nuevo || !almacen) return false;
    const programas = {};
    for (const [id, valor] of Object.entries(leerProgramas(almacen))) {
      const registroValido = PROGRAMA_VALIDO.test(id) && id !== programa ? normalizarRegistro(valor) : null;
      if (registroValido) programas[id] = registroValido;
    }
    programas[programa] = nuevo;
    return almacen.setItem(DIAGNOSTICO_STORAGE_KEY, JSON.stringify({ v: 1, programas })) !== false;
  } catch { return false; }
}

/** Estado de «resultado» reconstruido desde un registro guardado, listo para diagnosticoResultadoHtml. */
export function estadoDeRegistro(registro) {
  const reg = normalizarRegistro(registro);
  if (!reg) return null;
  const resultado = {
    aciertos: reg.aciertos, errores: reg.errores, blancos: reg.blancos, total: reg.total, porcentaje: reg.porcentaje,
    porBloque: Object.fromEntries(reg.bloques.map(b => [b.bloque, { ...b }])), porTema: {}, detalle: [],
  };
  return { preguntas: [], respuestas: {}, indice: 0, semilla: reg.semilla, faltantes: reg.faltantes, huecos: {},
    fase: "resultado", fin: { resultado, prioridades: reg.prioridades },
    guardado: { fecha: reg.fecha, ts: reg.ts, intento: reg.intento }, repaso: reg.repaso };
}

/** Resumen compacto «Último diagnóstico: X/20 · fecha» con acceso a prioridades y a repetir. */
export function diagnosticoUltimoHtml(registro, h = {}) {
  const reg = normalizarRegistro(registro);
  if (!reg) return "";
  const { esc, bloque } = ayudas(h);
  const fecha = h.fecha ?? (d => d);
  const primero = reg.prioridades.bloques[0];
  const siguiente = primero ? `Empieza por ${esc(bloque(primero.bloque))} (${esc(primero.motivo)}).` : esc(reg.prioridades.mensaje);
  return `<div class="panel tight home-diagnostico diag-ultimo" id="diag-ultimo" role="group" aria-label="Último diagnóstico">
    <p class="diag-ultimo-resumen"><strong>Último diagnóstico: ${reg.aciertos}/${reg.total}</strong> · ${esc(fecha(reg.fecha))}</p>
    ${siguiente ? `<p class="sub">${siguiente}</p>` : ""}
    <div class="actions"><button type="button" class="button primary" id="diag-ultimo-ver" data-diag-ultimo="ver">Ver prioridades</button>
      <button type="button" class="button" id="diag-ultimo-repetir" data-diag-ultimo="repetir">Repetir diagnóstico</button></div>
  </div>`;
}

/**
 * Adónde lleva «Estudiar <tema>» de las prioridades. Un tema con lectura guiada abre
 * directamente su lectura (o el índice si ya está terminado) con su `#tema/<id>`;
 * si no existe o no tiene lectura guiada, el catálogo de Temas (`#temas`) con un aviso.
 * El `?programa=` de la URL no se toca: urlDeRuta lo conserva.
 */
export function destinoEstudioTema(tema, temas) {
  const clave = String(tema ?? "");
  const lista = Array.isArray(temas) ? temas : [];
  const encontrado = clave ? lista.find(t => esObjeto(t) && (t.id === clave || t.studyTopic === clave)) : undefined;
  if (encontrado?.guided && typeof encontrado.id === "string") {
    const hash = hashDeTema(encontrado.id);
    if (hash.startsWith("tema/")) return { tipo: "lectura", id: encontrado.id, hash, programa: encontrado.program ?? "" };
  }
  return { tipo: "temas", hash: RUTAS.guided, programa: encontrado?.program ?? "",
    aviso: encontrado ? "Ese tema aún no tiene lectura guiada. Te mostramos todos los temas." : "No encontramos ese tema. Te mostramos todos los temas." };
}
