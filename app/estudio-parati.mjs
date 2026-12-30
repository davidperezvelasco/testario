/* «Para ti»: micro-sesión de estudio explicable (3 / 6 / 10 min), finita y sin scroll infinito.
   Módulo puro y determinista: sin DOM, red ni almacenamiento propio (el almacén se inyecta).
   Mismas entradas (incluidos `ahora` y `semilla`) ⇒ misma sesión. Solo ordena: quien decide
   cuándo vence una tarjeta sigue siendo FSRS (estudio-progreso.mjs).

   Prioridad (de mayor a menor):
     1. repaso: dudas marcadas, fallos del diagnóstico, fallos recientes y repasos FSRS vencidos;
     2. refuerzo: preguntas nuevas de los bloques/temas flojos del diagnóstico y de los bloques
        con peor acierto;
     3. avance: tema en curso y preguntas nuevas repartidas por el peso de cada bloque en el examen.
   El reparto 1/2/3 depende de la fase del examen (más repaso y menos novedad cuanto más cerca). */

import { CYL_QUOTA, GSI_QUOTA, TAI_QUOTA, cylGroup, questionKey, quotaSample } from "./estudio-recorrido.mjs";
import { esClaveValida } from "./estudio-diagnostico.mjs";

export const DURACIONES = Object.freeze([3, 6, 10]);
export const DURACION_PREDETERMINADA = 6;
// ~30 s por pregunta con corrección: «exprés» 6, «diaria» 11 (10–12), «a fondo» 16 (15–18).
export const ITEMS_POR_DURACION = Object.freeze({ 3: 6, 6: 11, 10: 16 });
export const MICRO_KEY = "opofuente-micro-v1";

const DIA_MS = 86_400_000;
const TIPOS = ["duda", "diagnostico", "fallo", "repaso", "refuerzo", "debil", "en_curso", "nuevo"];
const ETIQUETAS = {
  duda: "Duda marcada", diagnostico: "Tu diagnóstico", fallo: "Fallo reciente", repaso: "Repaso vencido",
  refuerzo: "Refuerzo del diagnóstico", debil: "Bloque flojo", en_curso: "Tema en curso", nuevo: "Pregunta nueva",
};
// Reparto por fase: repaso / refuerzo / avance. Las tres suman 1.
const REPARTO = {
  sin_historial: { r: 0, d: 0, n: 1 },
  base: { r: .3, d: .25, n: .45 },
  consolidacion: { r: .4, d: .3, n: .3 },
  sprint: { r: .5, d: .3, n: .2 },
  ultima_semana: { r: .65, d: .35, n: 0 },
  hoy: { r: 1, d: 0, n: 0 },
};
const FASE_TEXTO = {
  sin_historial: "Aún no hay historial: empiezas con una muestra repartida por los bloques del examen.",
  base: "Hay margen hasta el examen: mezcla repaso con temario nuevo.",
  consolidacion: "Quedan entre 15 y 45 días: sube el peso del repaso y baja el de lo nuevo.",
  sprint: "Quedan dos semanas o menos: manda el repaso y lo que más fallas.",
  ultima_semana: "Última semana: solo repaso y refuerzo, sin abrir temas nuevos.",
  hoy: "Hoy es el examen: solo repaso corto de lo que ya conoces. Después, descansa.",
};

/* ---------- Utilidades puras ---------- */

const esObjeto = valor => Boolean(valor) && typeof valor === "object" && !Array.isArray(valor);
const plural = (n, uno, varios) => `${n} ${n === 1 ? uno : varios}`;
const minimo = (a, b) => (a < b ? a : b);

function hash(texto) {
  let h = 0x811c9dc5;
  for (let i = 0; i < texto.length; i += 1) {
    h ^= texto.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

// Generador con semilla (mulberry32): mismo texto ⇒ misma secuencia.
function aleatorio(semilla) {
  let a = hash(String(semilla)) || 1;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const marcaTiempo = valor => {
  if (valor instanceof Date) return valor.getTime();
  const n = typeof valor === "string" && /\D/.test(valor) ? Date.parse(valor) : Number(valor);
  return Number.isFinite(n) ? n : NaN;
};

const FORMATO_DIA = new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Madrid", dateStyle: "short" });
/** Día civil de Madrid (AAAA-MM-DD) de una marca de tiempo. */
export const diaMadrid = ms => FORMATO_DIA.format(new Date(ms));

export const normalizarDuracion = valor => {
  const n = Number(valor);
  return DURACIONES.includes(n) ? n : DURACION_PREDETERMINADA;
};

const SCOPE_DE_PROGRAMA = { "tai-2026": "tai", "gsi-2026": "gsi", "cyl-soporte-2026": "cyl", tai: "tai", gsi: "gsi", cyl: "cyl" };
const idPrograma = programa => (typeof programa === "string" ? programa : programa?.id ?? "");
/** Ámbito de un programa: «tai», «gsi», «cyl» (o el `scope` explícito); "" = sin restringir. */
export const ambitoDePrograma = programa =>
  (esObjeto(programa) && typeof programa.scope === "string" ? programa.scope : SCOPE_DE_PROGRAMA[idPrograma(programa)]) ?? "";

/** Misma regla que matchesStudyScope de estudio.mjs (Tests): ¿cae la pregunta en el programa? */
export function coincideAmbito(bloque, tema, scope) {
  if (scope === "tai") return /^b[1-4]$/.test(bloque) && !/^(?:gsi-2026-|g[1-4]-)/.test(tema ?? "");
  if (scope === "cyl") return Boolean(tema?.startsWith("cyl-soporte-2026-"));
  if (scope === "gsi") return /^(?:gsi-2026-|g[1-4]-)/.test(tema ?? "");
  if (scope === "technical") return bloque === "c1" && /^b[2-4]-/.test(tema ?? "");
  return true;
}

const aMapaFichas = cards => {
  if (cards instanceof Map) return cards;
  const mapa = new Map();
  const lista = Array.isArray(cards) ? cards : esObjeto(cards) ? Object.values(cards) : [];
  for (const ficha of lista) if (esObjeto(ficha) && typeof ficha.id === "string") mapa.set(ficha.id, ficha);
  return mapa;
};
const aConjunto = valor => new Set(valor instanceof Set || Array.isArray(valor) ? [...valor].map(String) : []);

const intentos = ficha => (Number(ficha?.attempts) > 0 ? Number(ficha.attempts) : 0);
const acierto = ficha => (intentos(ficha) ? Math.min(1, Math.max(0, Number(ficha.hits) / intentos(ficha))) : null);
const necesitaRepetir = ficha => ficha?.last === false || ficha?.missRecovery === 1;

/** ¿Vence hoy? Por defecto: duda, última respuesta fallada o fecha FSRS pasada. Se puede inyectar (progress.isDue). */
export function esVencida(ficha, ahora) {
  if (!esObjeto(ficha)) return false;
  if (ficha.doubt || ficha.last === false) return true;
  const due = marcaTiempo(ficha.card?.due);
  return Number.isFinite(due) && due <= ahora;
}
const diasDeAtraso = (ficha, ahora) => {
  const due = marcaTiempo(ficha?.card?.due);
  return Number.isFinite(due) && due < ahora ? Math.min(60, (ahora - due) / DIA_MS) : 0;
};

/** Fase de preparación a partir del plan ({ mode, daysLeft }) y de si hay historial. */
export function faseDePlan(plan, hayHistorial = true) {
  const bruto = plan?.daysLeft ?? plan?.diasRestantes;
  const dias = bruto === null || bruto === undefined || bruto === "" ? NaN : Number(bruto);
  const modo = plan?.mode ?? plan?.modo;
  if (modo === "today" || (modo === undefined && dias === 0)) return "hoy";
  if (!hayHistorial) return "sin_historial";
  if ((modo === "future" || (modo === undefined && dias > 0)) && Number.isFinite(dias)) {
    if (dias <= 7) return "ultima_semana";
    if (dias <= 14) return "sprint";
    if (dias <= 45) return "consolidacion";
  }
  return "base";
}

/* ---------- Selección ---------- */

const nombreBloque = (id, nombres) => nombres?.[id] ?? `Bloque ${String(id).replace(/^b/i, "")}`;
const norm = valor => String(valor ?? "").trim().toLowerCase();

function datosDiagnostico(diagnostico) {
  const reg = esObjeto(diagnostico) ? diagnostico : null;
  const fallos = new Set((Array.isArray(reg?.fallos) ? reg.fallos : []).map(String));
  const bloques = new Map(), temas = new Map();
  for (const b of Array.isArray(reg?.prioridades?.bloques) ? reg.prioridades.bloques : []) {
    if (!esObjeto(b) || !b.bloque) continue;
    bloques.set(norm(b.bloque), Number(b.lagunas) || 1);
    for (const t of Array.isArray(b.temas) ? b.temas : []) temas.set(norm(t), norm(b.bloque));
  }
  return { fallos, bloques, temas, activo: fallos.size > 0 || bloques.size > 0 };
}

// Bloques con acierto bajo (igual criterio que weakBlocks del plan: ≥5 respuestas y <75 %).
function bloquesDebiles(fichas, plan) {
  if (Array.isArray(plan?.bloquesDebiles)) {
    return new Map(plan.bloquesDebiles.filter(b => b?.id).map(b => [String(b.id), Number.isFinite(b.accuracy) ? b.accuracy : 0.5]));
  }
  const porBloque = new Map();
  for (const f of fichas.values()) {
    if (!f.block || !(intentos(f) > 0) || !(Number(f.hits) >= 0)) continue;
    const fila = porBloque.get(f.block) ?? { n: 0, h: 0 };
    fila.n += intentos(f); fila.h += Math.min(Number(f.hits), intentos(f));
    porBloque.set(f.block, fila);
  }
  return new Map([...porBloque].filter(([, fila]) => fila.n >= 5 && fila.h / fila.n < .75)
    .sort((a, b) => a[1].h / a[1].n - b[1].h / b[1].n || b[1].n - a[1].n || a[0].localeCompare(b[0]))
    .slice(0, 2).map(([id, fila]) => [id, fila.h / fila.n]));
}

/**
 * Construye la micro-sesión «Para ti».
 * entrada: { cards, preguntas, programa, ahora, plan, diagnostico, duracion, semilla,
 *            reservas, excluirIds, respondidasHoy, nombresBloque, vencida }
 *  - cards: fichas del progreso (Array | Map). preguntas: filas del banco ya cargadas.
 *  - programa: id o { id, scope }. ahora: ms o Date (reloj inyectado).
 *  - plan: { mode, daysLeft, temaEnCurso?: { titulo, coincide(q) }, bloquesDebiles? }.
 *  - diagnostico: registro de leerDiagnostico (fallos, prioridades).
 *  - reservas: ids/claves reservados (formularios A/B de simulacro sin entregar); excluirIds: ids apartados.
 *  - respondidasHoy: ids respondidos hoy (si no se da, se deduce de las fichas con `updated` de hoy).
 *  - vencida(ficha, ahora): criterio de vencimiento (por defecto esVencida).
 */
export function construirParaTi(entrada = {}) {
  const ahora = marcaTiempo(entrada.ahora ?? 0) || 0;
  const duracion = normalizarDuracion(entrada.duracion);
  const objetivo = ITEMS_POR_DURACION[duracion];
  const programa = idPrograma(entrada.programa);
  const scope = ambitoDePrograma(entrada.programa);
  const dia = diaMadrid(ahora);
  const semilla = String(entrada.semilla ?? `${dia}|${programa}|${duracion}`);
  const azar = aleatorio(semilla);
  const desempate = id => hash(`${semilla}|${id}`);
  const fichas = aMapaFichas(entrada.cards);
  const nombres = entrada.nombresBloque;
  const vencida = typeof entrada.vencida === "function" ? entrada.vencida : esVencida;
  const diag = datosDiagnostico(entrada.diagnostico);
  const debiles = bloquesDebiles(fichas, entrada.plan);
  const enCurso = entrada.plan?.temaEnCurso && typeof entrada.plan.temaEnCurso.coincide === "function" ? entrada.plan.temaEnCurso : null;
  const reservas = aConjunto(entrada.reservas), excluidos = aConjunto(entrada.excluirIds);
  const examenesReservados = aConjunto(entrada.examenesReservados);
  const preguntas = Array.isArray(entrada.preguntas) ? entrada.preguntas : [];

  // Respondidas hoy: no se repiten en otra micro-sesión del mismo día.
  const hoyIds = entrada.respondidasHoy ? aConjunto(entrada.respondidasHoy)
    : new Set([...fichas.values()].filter(f => intentos(f) && Number(f.updated) > 0 && diaMadrid(Number(f.updated)) === dia).map(f => f.id));

  const hayHistorial = [...fichas.values()].some(f => intentos(f) > 0) || Boolean(entrada.diagnostico);
  const fase = faseDePlan(entrada.plan, hayHistorial);
  const total = fase === "hoy" ? minimo(objetivo, 3) : objetivo;

  // Claves ya vistas (preguntas equivalentes cuentan como la misma).
  const claves = new Map();
  const claveDe = q => { if (!claves.has(q)) claves.set(q, questionKey(q)); return claves.get(q); };
  const vistas = new Set();
  for (const q of preguntas) if (esObjeto(q) && intentos(fichas.get(q.id))) vistas.add(claveDe(q));
  const hoyClaves = new Set();
  for (const q of preguntas) if (esObjeto(q) && hoyIds.has(q.id)) hoyClaves.add(claveDe(q));

  // Filtros duros: clave válida y verificada, programa, sin reservas, sin apartadas, sin repetir.
  const descartes = { clave: 0, programa: 0, reserva: 0, hoy: 0, duplicada: 0 };
  const candidatas = [];
  const vistoClave = new Set();
  for (const q of preguntas) {
    if (!esObjeto(q) || typeof q.id !== "string" || !q.id) continue;
    if (!esClaveValida(q) || q.keyState === "sin_verificar" || !Array.isArray(q.o) || q.o.length < 2) { descartes.clave++; continue; }
    if (!coincideAmbito(q.b, q.t, scope)) { descartes.programa++; continue; }
    const clave = claveDe(q);
    if (q.reserva === true || q.reservada === true || reservas.has(q.id) || reservas.has(clave) || examenesReservados.has(q.exam) || excluidos.has(q.id)) {
      descartes.reserva++; continue;
    }
    if (hoyIds.has(q.id) || hoyClaves.has(clave)) { descartes.hoy++; continue; }
    if (vistoClave.has(clave)) { descartes.duplicada++; continue; }
    vistoClave.add(clave);
    candidatas.push(q);
  }

  // Clasificación: cada pregunta entra, como mucho, en un tipo (el de mayor prioridad).
  const cubos = { repaso: [], refuerzo: [], avance: [] };
  const nuevas = [];
  for (const q of candidatas) {
    const f = fichas.get(q.id);
    const vista = vistas.has(claveDe(q));
    const base = { q, id: q.id, ficha: f, clave: claveDe(q), historica: q.vigencia === "historica",
      calidad: (q.x ? 1 : 0) + (q.w ? .5 : 0) + (q.proof === "oficial" ? .5 : 0), azar: desempate(q.id) };
    const venc = f ? vencida(f, ahora) : false;
    if (f && (f.doubt || necesitaRepetir(f) || venc)) {
      const enDiag = diag.fallos.has(q.id) && (f.doubt || necesitaRepetir(f));
      const tipo = enDiag ? "diagnostico" : f.doubt ? "duda" : necesitaRepetir(f) ? "fallo" : "repaso";
      const orden = { diagnostico: 4.2, duda: 4, fallo: 3.4, repaso: 3 }[tipo];
      const fallas = Math.min(3, Math.max(0, intentos(f) - Number(f.hits || 0)));
      cubos.repaso.push({ ...base, tipo, puntuacion: orden + diasDeAtraso(f, ahora) / 30 + (1 - (acierto(f) ?? .5)) + .3 * fallas });
      continue;
    }
    if (vista) continue; // Ya vista y no vence hoy: no toca.
    const tema = norm(q.t), bloque = norm(q.b);
    if (diag.activo && (diag.temas.has(tema) || diag.bloques.has(bloque))) {
      cubos.refuerzo.push({ ...base, tipo: "refuerzo", puntuacion: (diag.temas.has(tema) ? 2 : 1) + (diag.bloques.get(bloque) ?? 0) / 20 + base.calidad / 10 });
      continue;
    }
    if (debiles.has(q.b)) {
      cubos.refuerzo.push({ ...base, tipo: "debil", puntuacion: 1 + (1 - debiles.get(q.b)) + base.calidad / 10 });
      continue;
    }
    if (enCurso?.coincide(q)) { cubos.avance.push({ ...base, tipo: "en_curso", puntuacion: 2 + base.calidad / 10 }); continue; }
    nuevas.push({ ...base, tipo: "nuevo", puntuacion: base.calidad / 10 });
  }
  const orden = (a, b) => a.historica - b.historica || b.puntuacion - a.puntuacion || a.azar - b.azar || (a.id < b.id ? -1 : 1);
  for (const cubo of Object.values(cubos)) cubo.sort(orden);

  // Novedad repartida por el peso de cada bloque en el examen (cuotas oficiales), con azar sembrado.
  const pesos = scope === "gsi" ? GSI_QUOTA : scope === "cyl" ? CYL_QUOTA : TAI_QUOTA;
  const grupo = scope === "cyl" ? cylGroup : q => q.b;
  const porId = new Map(nuevas.map(c => [c.id, c]));
  const nuevasVigentes = nuevas.filter(c => !c.historica), nuevasHistoricas = nuevas.filter(c => c.historica);
  const ordenNuevas = lista => {
    const alcanzables = lista.filter(c => Object.hasOwn(pesos, grupo(c.q)));
    // Con material de sobra, se prefieren las que traen explicación.
    const explicadas = alcanzables.filter(c => c.q.x);
    const fuente = explicadas.length >= total * 3 ? explicadas : alcanzables;
    const muestra = fuente.length ? quotaSample(fuente.map(c => c.q), Math.min(fuente.length, total * 3), pesos, azar, new Map(), grupo).rows : [];
    const hechas = new Set(muestra.map(q => q.id));
    return [...muestra.map(q => porId.get(q.id)), ...lista.filter(c => !hechas.has(c.id)).sort(orden)];
  };
  // El tema en curso va antes que la novedad repartida; ambos son «avance».
  const avance = [...cubos.avance, ...ordenNuevas(nuevasVigentes)];
  const avanceHistorico = ordenNuevas(nuevasHistoricas);
  const repasoVigente = cubos.repaso.filter(c => !c.historica), repasoHistorico = cubos.repaso.filter(c => c.historica);
  const refuerzoVigente = cubos.refuerzo.filter(c => !c.historica), refuerzoHistorico = cubos.refuerzo.filter(c => c.historica);

  const reparto = REPARTO[fase];
  const cuotaR = Math.round(total * reparto.r), cuotaD = Math.round(total * reparto.d);
  const cuotaN = Math.max(0, total - cuotaR - cuotaD);
  const usados = new Set(), elegidas = [];
  const tomar = (lista, n) => {
    let cogidas = 0;
    for (const c of lista) {
      if (cogidas >= n || elegidas.length >= total) break;
      if (usados.has(c.clave)) continue;
      usados.add(c.clave); elegidas.push(c); cogidas++;
    }
  };
  // Cuotas por fase; lo que no cabe en un cubo lo ocupan los demás (primero repaso, luego refuerzo, luego avance).
  tomar(repasoVigente, cuotaR); tomar(refuerzoVigente, cuotaD); tomar(avance, cuotaN);
  const resto = total - elegidas.length;
  const permiteNuevo = reparto.n > 0;
  const permiteRefuerzo = reparto.d > 0;
  for (const [lista, vale] of [[repasoVigente, true], [refuerzoVigente, permiteRefuerzo], [avance, permiteNuevo]]) {
    if (vale) tomar(lista, resto);
  }
  // Normativa derogada solo si no queda otra cosa.
  for (const [lista, vale] of [[repasoHistorico, true], [refuerzoHistorico, permiteRefuerzo], [avanceHistorico, permiteNuevo]]) {
    if (vale) tomar(lista, total);
  }

  const items = ordenarSesion(elegidas, desempate).map((c, i) => ({
    id: c.id, fila: c.q, tipo: c.tipo, etiqueta: ETIQUETAS[c.tipo], posicion: i + 1,
    motivo: motivoDe(c, { ahora, nombres, enCurso, diag, debiles }),
  }));

  const conteo = Object.fromEntries(TIPOS.map(t => [t, items.filter(i => i.tipo === t).length]));
  const resumen = resumenDe({ items, conteo, fase, duracion, total, plan: entrada.plan });
  const vacio = items.length === 0;
  return {
    duracion, objetivo: total, fase, semilla, dia, programa, items, conteo, resumen, vacio,
    escaso: !vacio && items.length < total,
    minutos: Math.max(1, Math.round(items.length * duracion / ITEMS_POR_DURACION[duracion])),
    sugerirDiagnostico: scope === "tai" && !hayHistorial,
    motivoVacio: vacio ? motivoVacio({ preguntas, candidatas, fichas, hayHistorial, descartes, fase }) : "",
    descartes,
  };
}

// Apertura accesible, cierre de consolidación y entre medias, como mucho 2 seguidas del mismo tema
// y 3 del mismo bloque (interleaving). Determinista: el orden base sale del hash de la semilla.
function ordenarSesion(elegidas, desempate) {
  const lista = [...elegidas].sort((a, b) => desempate(a.id) - desempate(b.id));
  const acc = c => acierto(c.ficha) ?? -1;
  const solidas = lista.filter(c => acc(c) >= .6).sort((a, b) => acc(b) - acc(a) || desempate(a.id) - desempate(b.id));
  const apertura = solidas[0] ?? null;
  const cierre = solidas.find(c => c !== apertura && acc(c) >= .65) ?? null;
  const medio = lista.filter(c => c !== apertura && c !== cierre);
  const salida = apertura ? [apertura] : [];
  const mismoTema = (c, previos) => previos.length >= 2 && c.q.t && previos.at(-1).q.t === c.q.t && previos.at(-2).q.t === c.q.t;
  const mismoBloque = (c, previos) => previos.length >= 3 && c.q.b && previos.slice(-3).every(p => p.q.b === c.q.b);
  // Primero se cumplen las dos reglas; si no se puede (p. ej. todo es de un bloque), solo la del tema.
  // Entre las válidas sale la del tema con más pendientes, para no acabar con tres iguales juntas.
  const pendiente = [...medio];
  const quedan = tema => pendiente.filter(c => c.q.t === tema).length;
  while (pendiente.length) {
    let validas = pendiente.filter(c => !mismoTema(c, salida) && !mismoBloque(c, salida));
    if (!validas.length) validas = pendiente.filter(c => !mismoTema(c, salida));
    const elegida = (validas.length ? validas : pendiente).reduce((mejor, c) => (quedan(c.q.t) > quedan(mejor.q.t) ? c : mejor));
    salida.push(...pendiente.splice(pendiente.indexOf(elegida), 1));
  }
  if (cierre) salida.push(cierre);
  return salida;
}

function motivoDe(c, { ahora, nombres, enCurso, diag, debiles }) {
  const f = c.ficha, b = nombreBloque(c.q.b, nombres);
  switch (c.tipo) {
    case "duda": return "La marcaste como duda: toca despejarla.";
    case "diagnostico": return "Falló o se quedó en blanco en tu diagnóstico: conviene repasarla.";
    case "fallo": return f?.last === false ? "La fallaste la última vez: toca repetirla." : "Fallaste esta pregunta hace poco: confirma que ya la dominas.";
    case "repaso": {
      const dias = Math.floor(diasDeAtraso(f, ahora));
      return dias >= 1 ? `Repaso programado (FSRS) con ${plural(dias, "día", "días")} de retraso: ahora la recordarás mejor.`
        : "Repaso programado (FSRS) para hoy: es el momento de afianzarla.";
    }
    case "refuerzo": return diag.temas.has(norm(c.q.t)) ? `Nueva: refuerza un tema flojo de tu diagnóstico (${b}).`
      : `Nueva: refuerza ${b}, donde tu diagnóstico detectó lagunas.`;
    case "debil": return `Nueva de ${b}: es donde llevas peor acierto (${Math.round((debiles.get(c.q.b) ?? 0) * 100)} %).`;
    case "en_curso": return `Nueva del tema que tienes en curso${enCurso.titulo ? `: ${enCurso.titulo}` : ""}.`;
    default: return `Nueva de ${b}: aún no la has visto y este bloque pesa en el examen.`;
  }
}

function resumenDe({ items, conteo, fase, duracion, total, plan }) {
  const partes = [
    [conteo.duda + conteo.fallo, "de fallos y dudas"],
    [conteo.repaso, "de repaso vencido"],
    [conteo.diagnostico + conteo.refuerzo, "por tu diagnóstico"],
    [conteo.debil, "de bloques flojos"],
    [conteo.en_curso, "del tema en curso"],
    [conteo.nuevo, conteo.nuevo === 1 ? "nueva" : "nuevas"],
  ].filter(([n]) => n > 0).map(([n, texto]) => `${n} ${texto}`);
  const dias = Number(plan?.daysLeft);
  const examen = fase !== "sin_historial" && fase !== "base" && Number.isFinite(dias) && dias > 0 ? ` Quedan ${plural(dias, "día", "días")} para el examen.` : "";
  const porQue = [FASE_TEXTO[fase] ? FASE_TEXTO[fase] + examen : "", ...partes.length ? [`Reparto: ${partes.join(", ")}.`] : [],
    "Orden: empieza con una accesible, mezcla temas y termina afianzando.",
    "Solo entran preguntas con respuesta verificada, de tu programa, sin repetir y sin las reservadas para simulacros."].filter(Boolean);
  const texto = items.length
    ? `${duracion} min · ${plural(items.length, "pregunta", "preguntas")}${items.length < total ? ` (hoy no hay más material útil)` : ""}${partes.length ? `: ${partes.join(", ")}` : ""}.`
    : "No hay preguntas útiles para una micro-sesión ahora mismo.";
  return { titulo: `Para ti · ${duracion} min`, texto, porQue, fase };
}

function motivoVacio({ preguntas, candidatas, fichas, hayHistorial, descartes, fase }) {
  if (!preguntas.length) return "sin_banco";
  if (fase === "hoy") return "dia_examen";
  if (!candidatas.length) return descartes.hoy ? "todo_hoy" : "sin_candidatas";
  return hayHistorial || fichas.size ? "al_dia" : "sin_candidatas";
}

/* ---------- Estado local de la micro-sesión ---------- */

const PROGRAMA_VALIDO = /^[a-z0-9][a-z0-9-]{0,39}$/;
const DIA_VALIDO = /^\d{4}-\d{2}-\d{2}$/;
const ESTADOS = new Set(["en_curso", "terminada", "hecha"]);
export const MAX_SESIONES_MICRO = 21;
const MAX_IDS_MICRO = 40;

/** Clave del estado: `micro:<fecha>:<programa>`. */
export const claveMicro = (programa, dia) => `micro:${dia}:${programa}`;

/** Estado válido o null: nunca confía en lo que hay en el almacén. */
export function normalizarMicro(raw) {
  if (!esObjeto(raw) || !PROGRAMA_VALIDO.test(raw.programa ?? "") || !DIA_VALIDO.test(raw.dia ?? "")) return null;
  if (!ESTADOS.has(raw.estado)) return null;
  const ids = Array.isArray(raw.ids) ? [...new Set(raw.ids.filter(id => typeof id === "string" && id && id.length <= 200))].slice(0, MAX_IDS_MICRO) : [];
  const idPractica = typeof raw.practicaId === "string" && raw.practicaId.length <= 200 ? raw.practicaId : "";
  return { programa: raw.programa, dia: raw.dia, duracion: normalizarDuracion(raw.duracion), ids, practicaId: idPractica,
    estado: raw.estado, ts: Number.isFinite(raw.ts) && raw.ts >= 0 ? raw.ts : 0 };
}

export function proyectarMicroParaCopia(raw, clave) {
  if (typeof raw?.programa !== "string" || typeof raw.dia !== "string" ||
      clave !== claveMicro(raw.programa, raw.dia) || !DURACIONES.includes(raw.duracion) ||
      !Array.isArray(raw.ids) || raw.ids.length > MAX_IDS_MICRO) return null;
  return normalizarMicro(raw);
}

function leerTodo(almacen) {
  try {
    const datos = JSON.parse(almacen?.getItem(MICRO_KEY));
    return esObjeto(datos) && esObjeto(datos.sesiones) ? datos.sesiones : {};
  } catch { return {}; }
}

/** Estado guardado de hoy para un programa; null si no hay o está dañado. Nunca lanza. */
export function leerMicro(almacen, programa, dia) {
  const sesiones = leerTodo(almacen);
  const clave = claveMicro(programa, dia);
  return Object.hasOwn(sesiones, clave) ? normalizarMicro(sesiones[clave]) : null;
}

/** Guarda el estado (sustituye el del mismo día y programa; conserva los últimos días). true si se escribió. */
export function guardarMicro(almacen, estado) {
  try {
    const nuevo = normalizarMicro(estado);
    if (!nuevo || !almacen) return false;
    const sesiones = {};
    for (const [clave, valor] of Object.entries(leerTodo(almacen))) {
      const ok = normalizarMicro(valor);
      if (ok && clave === claveMicro(ok.programa, ok.dia)) sesiones[clave] = ok;
    }
    sesiones[claveMicro(nuevo.programa, nuevo.dia)] = nuevo;
    const guardadas = ordenarSesionesMicro(Object.entries(sesiones)).slice(0, MAX_SESIONES_MICRO);
    return almacen.setItem(MICRO_KEY, JSON.stringify({ v: 1, sesiones: Object.fromEntries(guardadas) })) !== false;
  } catch { return false; }
}

export const ordenarSesionesMicro = sesiones =>
  sesiones.sort((a, b) => b[1].dia.localeCompare(a[1].dia) || b[1].ts - a[1].ts);
