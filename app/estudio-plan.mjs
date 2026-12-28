/* Plan de estudio (MVP): ajustes locales, días hasta el examen, progreso de hoy
   y un plan semanal breve y explicable. Módulo puro: sin DOM ni red; el
   almacenamiento se recibe por parámetro y puede estar bloqueado.
   Nada se inventa: sin datos, solo indicaciones genéricas. */

export const PLAN_KEY = "opofuente-plan-v1";
export const DAILY_GOALS = Object.freeze([10, 15, 25, 40]);
export const DEFAULT_GOAL = 15;
// Clave de la fecha cuando no se indica programa.
const GLOBAL = "*";
const DAY_MS = 86_400_000;

/* ---------- Fechas ---------- */

function parseDay(value) {
  if (typeof value !== "string") return null;
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return null;
  const [year, month, day] = [Number(match[1]), Number(match[2]), Number(match[3])];
  if (year < 2000 || year > 2100) return null;
  const time = Date.UTC(year, month - 1, day);
  const date = new Date(time);
  // Rechaza 2026-02-30: la fecha debe sobrevivir al viaje de ida y vuelta.
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day ? time : null;
}

export const validIsoDate = value => parseDay(value) !== null;

/** Días de calendario desde `today` hasta `examDate` (negativo si ya pasó); null si falta alguna. */
export function daysUntil(examDate, today) {
  const a = parseDay(today), b = parseDay(examDate);
  return a === null || b === null ? null : Math.round((b - a) / DAY_MS);
}

/** Estado del examen: none (sin fecha), future, today o past. */
export function examStatus(examDate, today) {
  const days = daysUntil(examDate, today);
  if (days === null) return { kind: "none", days: null, texto: "Sin fecha de examen" };
  if (days > 1) return { kind: "future", days, texto: `Faltan ${days} días para el examen` };
  if (days === 1) return { kind: "future", days, texto: "Falta 1 día para el examen" };
  if (days === 0) return { kind: "today", days, texto: "Hoy es el examen" };
  const ago = -days;
  return { kind: "past", days, texto: ago === 1 ? "El examen fue ayer" : `El examen fue hace ${ago} días` };
}

/* ---------- Ajustes ---------- */

const plain = value => value && typeof value === "object" && !Array.isArray(value);
const goalOf = value => {
  const number = typeof value === "number" || typeof value === "string" ? Number(value) : NaN;
  return DAILY_GOALS.includes(number) ? number : null;
};
const programKey = program => (typeof program === "string" && /^[a-z0-9-]{1,40}$/.test(program) ? program : GLOBAL);

/** Lo guardado, reparado: objetivo válido y fechas válidas por programa; lo demás se descarta. */
export function normalizeStored(raw) {
  let data = raw;
  if (typeof raw === "string") { try { data = JSON.parse(raw); } catch { data = null; } }
  if (!plain(data)) data = {};
  const exams = {};
  if (plain(data.exams)) {
    for (const [key, value] of Object.entries(data.exams)) {
      if (/^(?:[a-z0-9-]{1,40}|\*)$/.test(key) && validIsoDate(value)) exams[key] = value;
    }
  }
  // Forma plana (examDate global), por si algo la escribió así.
  if (!exams[GLOBAL] && validIsoDate(data.examDate)) exams[GLOBAL] = data.examDate;
  return { dailyGoal: goalOf(data.dailyGoal) ?? DEFAULT_GOAL, exams };
}

/** Ajustes de un programa: { examDate ("" si no hay), dailyGoal }. */
export function settingsFor(stored, program = "") {
  const data = normalizeStored(stored);
  return { examDate: data.exams[programKey(program)] ?? "", dailyGoal: data.dailyGoal };
}

/** Ajustes sueltos saneados (para planSemanal): fecha válida o "" y objetivo permitido. */
export function normalizeSettings(raw) {
  const data = plain(raw) ? raw : {};
  return { examDate: validIsoDate(data.examDate) ? data.examDate : "", dailyGoal: goalOf(data.dailyGoal) ?? DEFAULT_GOAL };
}

/** Valida lo que llega de un formulario. `today` (ISO) activa el rechazo de fechas pasadas. */
export function validateSettings(input, today) {
  const data = plain(input) ? input : {};
  const errors = {};
  const dailyGoal = goalOf(data.dailyGoal);
  if (dailyGoal === null) errors.dailyGoal = `Elige un objetivo de ${DAILY_GOALS.slice(0, -1).join(", ")} o ${DAILY_GOALS.at(-1)} preguntas al día.`;
  let examDate = "";
  const raw = typeof data.examDate === "string" ? data.examDate.trim() : data.examDate ?? "";
  if (raw !== "") {
    if (!validIsoDate(raw)) errors.examDate = "Escribe una fecha válida con día, mes y año.";
    else if (validIsoDate(today) && daysUntil(raw, today) < 0) errors.examDate = "Esa fecha ya ha pasado. Elige una posterior o deja el campo vacío.";
    else examDate = raw;
  }
  const ok = Object.keys(errors).length === 0;
  return { ok, errors, settings: ok ? { examDate, dailyGoal } : null };
}

/** localStorage si se puede tocar; null si el navegador lo bloquea. */
export function defaultStorage() {
  try { return globalThis.localStorage ?? null; } catch { return null; }
}

/** Almacén con copia en memoria: si localStorage falla, la sesión conserva lo guardado. */
export function resilientStorage(getReal = defaultStorage) {
  const memory = new Map();
  let dirty = false;
  const real = () => { try { return getReal() ?? null; } catch { return null; } };
  return {
    getItem(key) {
      if (!dirty) { try { const store = real(); if (store) return store.getItem(key); } catch { /* Se lee la copia en memoria. */ } }
      return memory.has(key) ? memory.get(key) : null;
    },
    setItem(key, value) {
      memory.set(key, String(value));
      try { const store = real(); if (!store) throw new Error("bloqueado"); store.setItem(key, value); dirty = false; return true; }
      catch { dirty = true; return false; }
    },
  };
}

/* ---------- Copia de seguridad ---------- */

/** Lee los ajustes del plan desde localStorage para exportarlos; undefined si no hay o falla. */
export function exportPlan(storage = defaultStorage()) {
  try {
    const raw = storage?.getItem(PLAN_KEY);
    if (!raw) return undefined;
    const parsed = JSON.parse(raw);
    if (!plain(parsed)) return undefined;
    return normalizeStored(parsed);
  } catch {
    return undefined;
  }
}

/** Valida estrictamente el bloque `plan` de una copia de seguridad. */
export function validatePlan(plan) {
  if (plan === undefined) return undefined;
  if (!plain(plan)) throw Error("El archivo contiene un plan de estudio inválido.");
  if (Object.keys(plan).some(key => key !== "dailyGoal" && key !== "exams")) {
    throw Error("El archivo contiene un plan de estudio inválido.");
  }
  if (!Number.isInteger(plan.dailyGoal) || !DAILY_GOALS.includes(plan.dailyGoal)) {
    throw Error("El archivo contiene un plan de estudio inválido.");
  }
  if (!plain(plan.exams)) throw Error("El archivo contiene un plan de estudio inválido.");
  const exams = {};
  for (const [key, value] of Object.entries(plan.exams)) {
    if (!/^(?:[a-z0-9-]{1,40}|\*)$/.test(key) || !validIsoDate(value)) {
      throw Error("El archivo contiene un plan de estudio inválido.");
    }
    exams[key] = value;
  }
  return { dailyGoal: plan.dailyGoal, exams };
}

/** Restaura los ajustes del plan validados en localStorage. */
export function restorePlan(plan, storage = defaultStorage()) {
  if (plan === undefined) return;
  if (!storage) throw Error("Almacenamiento bloqueado.");
  storage.setItem(PLAN_KEY, JSON.stringify(plan));
}

const open = storage => (storage === undefined ? defaultStorage() : storage);

/** Lee los ajustes del programa. `available` es false con el almacenamiento bloqueado. */
export function loadSettings(storage, program = "") {
  const store = open(storage);
  let raw = null, available = false;
  try {
    if (store) { raw = store.getItem(PLAN_KEY); available = true; }
  } catch { raw = null; }
  return { ...settingsFor(raw, program), available };
}

/** Guarda los ajustes del programa conservando el resto. persisted=false: solo vale esta sesión. */
export function saveSettings(storage, settings, program = "") {
  const store = open(storage);
  const clean = normalizeSettings(settings);
  let persisted = false;
  try {
    if (store) {
      let current = null;
      try { current = store.getItem(PLAN_KEY); } catch { current = null; }
      const data = normalizeStored(current);
      const key = programKey(program);
      if (clean.examDate) data.exams[key] = clean.examDate; else delete data.exams[key];
      // Un almacén resiliente avisa con false cuando solo pudo guardar en memoria.
      persisted = store.setItem(PLAN_KEY, JSON.stringify({ v: 1, dailyGoal: clean.dailyGoal, exams: data.exams })) !== false;
    }
  } catch { persisted = false; }
  return { settings: clean, persisted };
}

/* ---------- Progreso de hoy ---------- */

/** Objetivo diario frente a lo hecho hoy (valores raros cuentan como 0). */
export function dailyProgress(done, goal = DEFAULT_GOAL) {
  const count = Number.isFinite(Number(done)) && Number(done) > 0 ? Math.floor(Number(done)) : 0;
  const target = goalOf(goal) ?? DEFAULT_GOAL;
  return { done: count, goal: target, remaining: Math.max(0, target - count),
    percent: Math.min(100, Math.floor(count / target * 100)), reached: count >= target };
}

/** Preguntas con actividad hoy. `dayOf(ms)` devuelve el día ISO (Madrid) o null. */
export function answeredToday(cards, today, dayOf) {
  let total = 0;
  for (const card of cards ?? []) {
    const updated = Number(card?.updated);
    if (!(updated > 0)) continue;
    try { if (dayOf(updated) === today) total++; } catch { /* Fecha irrepresentable: no cuenta. */ }
  }
  return total;
}

/* ---------- Datos para el plan ---------- */

/** Cifras de las fichas: respuestas, repasos de hoy, fallos y dudas. Los criterios se inyectan. */
export function summarizeCards(cards, { isDue = () => false, needsRetry = () => false, excluded = new Set() } = {}) {
  const sum = { answers: 0, practiced: 0, due: 0, mistakes: 0, doubts: 0 };
  for (const card of cards ?? []) {
    if (!card || typeof card !== "object") continue;
    const attempts = Number(card.attempts);
    if (attempts > 0) { sum.answers += attempts; sum.practiced++; }
    if (card.doubt) sum.doubts++;
    try {
      if (needsRetry(card)) sum.mistakes++;
      if (!excluded.has(card.id) && isDue(card)) sum.due++;
    } catch { /* Una ficha dañada no impide el resumen. */ }
  }
  return sum;
}

/** Bloques con peor acierto (con respuestas suficientes). `names`: id → nombre. */
export function weakBlocks(cards, names = {}, { minAttempts = 5, maxAccuracy = .75, limit = 2 } = {}) {
  const byBlock = new Map();
  for (const card of cards ?? []) {
    const attempts = Number(card?.attempts), hits = Number(card?.hits);
    if (!card?.block || !(attempts > 0) || !(hits >= 0)) continue;
    const row = byBlock.get(card.block) ?? { attempts: 0, hits: 0 };
    row.attempts += attempts; row.hits += Math.min(hits, attempts);
    byBlock.set(card.block, row);
  }
  return [...byBlock].map(([id, row]) => ({ id, name: typeof names?.[id] === "string" ? names[id] : "",
      attempts: row.attempts, accuracy: row.hits / row.attempts }))
    .filter(row => row.name && row.attempts >= minAttempts && row.accuracy < maxAccuracy)
    .sort((a, b) => a.accuracy - b.accuracy || b.attempts - a.attempts).slice(0, limit);
}

/* ---------- Plan semanal ---------- */

const count = value => (Number.isFinite(Number(value)) && Number(value) > 0 ? Math.floor(Number(value)) : 0);
const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;

/**
 * Plan de la semana: como mucho tres acciones ordenadas por prioridad, cada una con su motivo.
 * input: { settings, today, todayCount, stats: {answers, due, mistakes, doubts},
 *          activeDays: [ISO], topic: {id, title, etiqueta, detalle}|null, weak: [{name, accuracy, attempts}] }
 */
export function planSemanal(input = {}) {
  const settings = normalizeSettings(input.settings);
  const goal = settings.dailyGoal;
  const today = validIsoDate(input.today) ? input.today : null;
  const exam = examStatus(settings.examDate, today);
  const stats = { answers: count(input.stats?.answers), due: count(input.stats?.due),
    mistakes: count(input.stats?.mistakes), doubts: count(input.stats?.doubts) };
  const activeDays = [...new Set((Array.isArray(input.activeDays) ? input.activeDays : []).filter(validIsoDate))];
  const activeLast7 = today ? activeDays.filter(day => { const back = daysUntil(day, today); return back <= 0 && back >= -6; }).length : 0;
  const topic = input.topic && typeof input.topic === "object" && typeof input.topic.id === "string" && input.topic.id ? input.topic : null;
  const weak = (Array.isArray(input.weak) ? input.weak : []).filter(row => row && typeof row.name === "string" && row.name);
  const hasHistory = stats.answers > 0 || activeDays.length > 0 || Boolean(topic);
  const left = exam.kind === "future" ? exam.days : null;
  const plannedDays = exam.kind === "future" ? Math.min(7, Math.max(1, left)) : exam.kind === "today" ? 1 : 7;
  const weeklyTarget = goal * plannedDays;
  const pending = stats.due > 0 || stats.mistakes > 0 || stats.doubts > 0;
  const lastWeek = left !== null && left <= 7;

  const candidates = [];
  const add = (priority, item) => candidates.push({ priority, ...item });
  const dateAction = { view: "plan-date", label: "Poner fecha" };

  if (exam.kind === "past") {
    add(0, { id: "fecha-pasada", title: "Tu fecha de examen ya pasó",
      detail: "Pon la de la siguiente convocatoria o quítala para seguir con un plan sin fecha.",
      why: exam.texto + ".", action: { view: "plan-date", label: "Cambiar fecha" } });
  }
  if (exam.kind === "today") {
    add(0, { id: "examen-hoy", title: "Hoy es tu examen",
      detail: "No abras temas nuevos: repasa solo lo que ya conoces y descansa.",
      why: "El día del examen no compensa estudiar contenido nuevo." });
  }
  if (pending) {
    const parts = [stats.mistakes && plural(stats.mistakes, "fallo", "fallos"), stats.doubts && plural(stats.doubts, "duda", "dudas"),
      stats.due && `${stats.due} para repasar hoy`].filter(Boolean);
    add(1, { id: "repaso", title: stats.mistakes || stats.doubts ? "Repasa tus fallos y dudas" : "Repasa lo programado",
      detail: parts.join(" · ") + ".", why: "Son preguntas que ya has visto y se te escaparon o están a punto de olvidarse.",
      action: { view: "review", label: "Repasar" } });
  }

  if (!hasHistory && exam.kind !== "today") {
    // Onboarding: sin historial no hay datos que interpretar; tres primeros pasos.
    add(2, { id: "tema", title: "Empieza por un tema", detail: "Lee un apartado y responde su control de preguntas.",
      why: "Aún no hay historial: un tema guiado es la forma más clara de arrancar.",
      action: { view: "guided", label: "Elegir tema" } });
    add(3, { id: "test", title: `Haz tu primer test de ${goal} preguntas`,
      detail: "Te dice de dónde partes y deja marcado tu primer día de estudio.",
      why: `Es tu objetivo diario (${goal} preguntas).`, action: { view: "study", label: "Hacer un test" } });
    if (exam.kind === "none") add(4, { id: "fecha", title: "Pon la fecha de tu examen (opcional)",
      detail: "Con ella el plan cuenta los días que quedan y ajusta el ritmo.",
      why: "Sin fecha el plan es genérico.", action: dateAction });
    else add(4, { id: "simulacro", title: "Mira un simulacro oficial",
      detail: "Conocer el formato del examen desde el principio quita incertidumbre.",
      why: exam.texto + ".", action: { view: "exam", label: "Ver simulacros" } });
  } else if (exam.kind !== "today") {
    if (left !== null && left <= 14) add(2, { id: "simulacro", title: "Haz un simulacro completo",
      detail: `${exam.texto}: practica con tiempo real y revisa después cada fallo.`,
      why: "Cerca del examen pesa más medir el ritmo que abrir temas nuevos.", action: { view: "exam", label: "Ir a simulacros" } });
    else if (left !== null && left <= 45) add(4, { id: "simulacro", title: "Programa un simulacro",
      detail: "Haz uno esta semana para medir en qué punto estás.",
      why: `${exam.texto}.`, action: { view: "exam", label: "Ir a simulacros" } });
    if (weak.length) {
      const row = weak[0];
      const pct = Number.isFinite(row.accuracy) ? Math.round(row.accuracy * 100) : null;
      add(3, { id: "refuerzo", title: `Refuerza ${row.name}`,
        detail: pct === null ? "Es donde más fallas." : `${pct} % de acierto${row.attempts ? ` en ${plural(count(row.attempts), "respuesta", "respuestas")}` : ""}.`,
        why: "Es el bloque con peor acierto entre los que ya has practicado.", action: { view: "study", label: "Hacer un test" } });
    }
    if (topic) add(lastWeek ? 6 : 3.5, { id: "tema", title: `Sigue con ${topic.title || "tu tema"}`,
      detail: topic.detalle || "Retoma tu lectura guiada donde la dejaste.",
      why: lastWeek ? "Última semana: solo si te sobra tiempo tras repasar." : "Es el tema que tienes en curso.",
      action: { view: "guided", topicId: topic.id, label: topic.etiqueta || "Continuar" } });
    else add(lastWeek ? 6 : 5, { id: "tema", title: "Elige un tema nuevo",
      detail: "Tu lectura guiada no tiene un tema en curso.", why: "Avanzar temario mantiene el estudio en marcha.",
      action: { view: "guided", label: "Ver temas" } });
    const reached = dailyProgress(input.todayCount, goal).reached;
    add(5, { id: "objetivo", title: reached ? "Objetivo de hoy cumplido" : `Responde ${goal} preguntas al día`,
      detail: `Esta semana: ${weeklyTarget} preguntas${plannedDays < 7 ? ` (${plural(plannedDays, "día", "días")} hasta el examen)` : ""}.`,
      why: "Constancia diaria frente a sesiones largas y esporádicas.", action: { view: "study", label: "Hacer un test" } });
    if (exam.kind === "none") add(7, { id: "fecha", title: "Pon la fecha de tu examen (opcional)",
      detail: "Con ella el plan cuenta los días que quedan.", why: "Sin fecha el plan es genérico.", action: dateAction });
  }

  const items = candidates.sort((a, b) => a.priority - b.priority).slice(0, 3)
    .map(({ priority, ...item }) => item);

  const explicacion = [
    !hasHistory ? "Aún no hay historial: es un punto de partida genérico." : "",
    exam.kind === "none" ? "Sin fecha de examen, el plan sigue tu objetivo diario y lo pendiente."
      : exam.kind === "future" ? (left <= 7 ? "Última semana: pesan el repaso y los simulacros más que los temas nuevos."
        : left <= 14 ? "Quedan dos semanas o menos: sube el peso del repaso y los simulacros."
        : "Hay margen: combina temario nuevo con repaso.") : "",
    `Meta semanal: ${goal} preguntas al día × ${plural(plannedDays, "día", "días")} = ${weeklyTarget}.`,
  ].filter(Boolean).join(" ");

  return { mode: exam.kind, daysLeft: exam.days, weeklyTarget, plannedDays, activeLast7, hasHistory, items, explicacion };
}

/** Plan + textos listos para pintar: examen, hoy y semana. */
export function resumenPlan(input = {}) {
  const plan = planSemanal(input);
  const settings = normalizeSettings(input.settings);
  const today = validIsoDate(input.today) ? input.today : null;
  const exam = examStatus(settings.examDate, today);
  const hoy = dailyProgress(input.todayCount, settings.dailyGoal);
  return {
    ...plan,
    examen: { ...exam, fecha: settings.examDate },
    hoy: { ...hoy, texto: `${hoy.done} de ${hoy.goal} preguntas hoy${hoy.reached ? " · objetivo cumplido" : ""}` },
    semana: { activos: plan.activeLast7, texto: `${plan.activeLast7} de los últimos 7 días con estudio · meta semanal: ${plan.weeklyTarget} preguntas` },
  };
}
