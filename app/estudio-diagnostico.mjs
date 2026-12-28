/* Diagnóstico MVP de 20 preguntas (5 por bloque): selección determinista,
   corrección sin penalización arbitraria y priorización de hasta 3 bloques con
   lagunas. Módulo puro: sin DOM, sin red ni persistencia. */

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
