import { createEmptyCard, fsrs, Rating } from "./vendor/ts-fsrs.mjs";
import { answerGuided, guidedSummary, projectGuidedStudy, reservedName, validGuidedStudy } from "./estudio-tema.mjs";
import { exportPlan, restorePlan, validatePlan } from "./estudio-plan.mjs";
import { MAX_SESIONES_MICRO, MICRO_KEY, ordenarSesionesMicro, proyectarMicroParaCopia } from "./estudio-parati.mjs";
import { DIAGNOSTICO_STORAGE_KEY, proyectarDiagnosticoParaCopia } from "./estudio-diagnostico.mjs";

export { Rating };
// Sin pasos de minutos: un acierto no vuelve a Repaso el mismo día.
const scheduler = fsrs({ enable_fuzz: false, enable_short_term: false });
export let temporary = false;
export const temporaryNotice = "El navegador no permite guardar el historial de estudio. El progreso de esta sesión se perderá al cerrar la pestaña.";
export const temporaryBackupNotice = "La exportación y la importación requieren que el navegador permita guardar el progreso.";

const database = new Promise((resolve, reject) => {
  if (!globalThis.indexedDB) return resolve(null);
  const request = globalThis.indexedDB.open("opofuente-estudio", 1);
  let blocked = false;
  request.onupgradeneeded = () => {
    request.result.createObjectStore("cards", { keyPath: "id" });
    request.result.createObjectStore("exams", { keyPath: "id" });
    request.result.createObjectStore("settings");
  };
  request.onerror = () => reject(request.error);
  request.onsuccess = () => {
    if (blocked) request.result.close();
    else resolve(request.result);
  };
  request.onblocked = () => {
    blocked = true;
    resolve(null);
  };
}).catch(() => null).then(db => {
  temporary = !db;
  return db;
});

const memory = { cards: new Map(), exams: new Map(), settings: new Map() };

// Se procesan las peticiones en orden y solo se aplican las escrituras
// cuando termina toda la transacción.
function memoryTransaction(run) {
  const requests = [];
  const writes = new Map();
  const deleted = Symbol("deleted");
  let result;
  const enqueue = operation => {
    const request = {};
    requests.push(() => {
      request.result = operation();
      request.onsuccess?.();
    });
    return request;
  };
  const tx = {
    abort() { throw Error("No se pudo guardar el progreso."); },
    objectStore(name) {
      const rows = memory[name];
      if (!writes.has(rows)) writes.set(rows, new Map());
      const pending = writes.get(rows);
      return {
        get: key => enqueue(() => {
          const value = pending.has(key) ? pending.get(key) : rows.get(key);
          return value === deleted ? undefined : structuredClone(value);
        }),
        getAll: prefix => enqueue(() => [...rows.keys()].sort()
          .filter(key => prefix === undefined || key.startsWith(prefix))
          .map(key => structuredClone(rows.get(key)))),
        put: (value, key = value.id) => {
          const copy = structuredClone(value);
          return enqueue(() => pending.set(key, copy));
        },
        delete: key => enqueue(() => pending.set(key, deleted)),
      };
    },
  };
  run(tx, data => { result = data; });
  for (const apply of requests) apply();
  for (const [rows, pending] of writes) {
    for (const [key, value] of pending) {
      if (value === deleted) rows.delete(key);
      else rows.set(key, value);
    }
  }
  return result;
}

function transaction(names, mode, run, persistent = false) {
  return database.then(db => {
    if (!db) {
      if (persistent) throw Error(temporaryBackupNotice);
      return memoryTransaction(run);
    }
    return new Promise((resolve, reject) => {
      const tx = db.transaction(names, mode);
      let result;
      tx.oncomplete = () => resolve(result);
      tx.onabort = () => reject(tx.error ?? Error("No se pudo guardar el progreso."));
      try {
        run(tx, data => { result = data; });
      } catch (error) {
        tx.abort();
        reject(error);
      }
    });
  });
}

function read(store, method, key, prefix) {
  return transaction(store, "readonly", (tx, set) => {
    const query = prefix === undefined ? key : temporary ? prefix : IDBKeyRange.bound(prefix, prefix + "\uffff");
    const request = tx.objectStore(store)[method](...(query === undefined ? [] : [query]));
    request.onsuccess = () => set(request.result);
  });
}

// Días de estudio: una clave por día en settings, así unir copias es unir conjuntos.
const madridDay = new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Madrid", dateStyle: "short" });
export function studyDay(time = Date.now()) {
  const date = new Date(time);
  return Number.isFinite(+date) ? madridDay.format(date) : null;
}
const putDay = (tx, day) => tx.objectStore("settings").put(day, `day:${day}`);
export const allStudyDays = () => read("settings", "getAll", undefined, "day:");

// Días deducibles de las fechas guardadas: cada registro solo conserva la última.
function knownDays(cards, exams, guided) {
  const times = [...cards.map(card => card.updated), ...exams.map(exam => exam.date),
    ...guided.flatMap(row => [row.updated, ...(row.history ?? []).map(run => run.date)])];
  return [...new Set(times.filter(time => time > 0).map(studyDay).filter(Boolean))];
}

export async function seedStudyDays() {
  if (await read("settings", "get", "daysSeeded")) return;
  const days = knownDays(...await Promise.all([allCards(), allExams(), allGuidedStudies()]));
  await transaction("settings", "readwrite", tx => {
    for (const day of days) putDay(tx, day);
    tx.objectStore("settings").put(true, "daysSeeded");
  });
}

export const allCards = () => read("cards", "getAll");
export const allExams = () => read("exams", "getAll");
export const activeExam = () => read("settings", "get", "activeExam");
export const caseDraft = id => read("settings", "get", `case:${id}`);
export const allCaseCompletions = async () => (await read("settings", "get", "completedCases")) ?? {};

const guidedKey = id => `guided:${id}`;
export const allGuidedStudies = () => read("settings", "getAll", undefined, "guided:");
export const guidedStudy = id => read("settings", "get", guidedKey(id));

function editGuided(id, stores, change) {
  return transaction(["settings", ...stores], "readwrite", (tx, set) => {
    const settings = tx.objectStore("settings");
    const key = guidedKey(id);
    const lookup = settings.get(key);
    lookup.onsuccess = () => {
      try {
        const previous = lookup.result ?? { id, section: null, positions: {}, read: [], active: {}, history: [] };
        const next = change(previous, tx);
        if (!next) return set(previous);
        next.updated = Date.now();
        settings.put(next, key);
        set(next);
      } catch {
        tx.abort();
      }
    };
  });
}

// anchor: bloque visible y fracción recorrida. null lo borra; sin él se conserva
// solo mientras los píxeles guardados no cambien.
export function storeGuidedPosition(id, section, offset, complete = false, current = true, anchor) {
  return editGuided(id, [], (row, tx) => {
    putDay(tx, studyDay());
    if (current) row.section = section;
    const pixels = Math.max(0, Math.round(offset));
    if (anchor) row.anchors = { ...row.anchors, [section]: anchor };
    else if (row.anchors && (anchor === null || row.positions[section] !== pixels)) delete row.anchors[section];
    row.positions[section] = pixels;
    if (complete && !row.read.includes(section)) row.read.push(section);
    return row;
  });
}

export function startGuidedAttempt(id, key, attempt, replace = false) {
  return editGuided(id, [], row => {
    if (row.active[key] && !replace) return null;
    row.active[key] = attempt;
    return row;
  });
}

export function storeGuidedAnswer(id, key, attempt, index, q, choice) {
  if (q.keyState === "sin_verificar" || attempt.items[index]?.id !== q.id || !Number.isInteger(choice) || choice < 0 || choice >= q.o.length) {
    throw Error("No se pudo registrar esa respuesta.");
  }
  return keepAfter(editGuided(id, ["cards"], (row, tx) => {
    const now = new Date();
    const correct = choice === q.c;
    const updated = answerGuided({ id: attempt.id, index, choice, correct, now: +now }, row.active[key]);
    if (!updated) return null;
    putDay(tx, studyDay(now));
    if (updated.answers.length === updated.items.length) {
      row.history.push(guidedSummary(updated, +now));
      delete row.active[key];
    } else {
      row.active[key] = updated;
    }
    const cards = tx.objectStore("cards");
    const lookup = cards.get(q.id);
    lookup.onsuccess = () => {
      try {
        const card = lookup.result ?? empty(q.id, q.b);
        card.block = q.b;
        cards.put(recordAnswer(card, correct, correct ? Rating.Good : Rating.Again, now));
      } catch {
        tx.abort();
      }
    };
    return row;
  }));
}

export function completeCase(id, completed = true) {
  return transaction("settings", "readwrite", tx => {
    const settings = tx.objectStore("settings");
    const previous = settings.get("completedCases");
    previous.onsuccess = () => settings.put({ ...previous.result, [id]: completed ? Date.now() : -Date.now() }, "completedCases");
  });
}

export function storeCaseDraft(id, text) {
  return transaction("settings", "readwrite", tx => {
    const settings = tx.objectStore("settings");
    if (text.trim()) settings.put(text, `case:${id}`);
    else settings.delete(`case:${id}`);
  });
}

export async function storeExam(exam, starting = false) {
  let answered = false;
  const saved = await transaction("settings", "readwrite", (tx, set) => {
    const settings = tx.objectStore("settings");
    const check = settings.get("activeExam");
    check.onsuccess = () => {
      const current = check.result;
      if (starting ? Boolean(current) : current?.id !== exam.id || current?.revision !== exam.revision) return;
      const next = { ...exam, revision: (exam.revision ?? 0) + 1 };
      settings.put(next, "activeExam");
      // Responder cuenta como estudiar ese día; navegar o pausar, no.
      answered = !starting && JSON.stringify(current.answers) !== JSON.stringify(exam.answers);
      if (answered) putDay(tx, studyDay());
      set(next);
    };
  });
  if (!saved) throw Error("Hay un cambio en otra pestaña. Recarga para abrir el simulacro guardado.");
  if (answered) keepProgress();
  return saved;
}

// Avisos de tiempo ya dados. No sube la revisión: así no choca con una
// respuesta que se esté guardando a la vez.
export function markExamWarnings(id, warned) {
  return transaction("settings", "readwrite", tx => {
    const settings = tx.objectStore("settings");
    const check = settings.get("activeExam");
    check.onsuccess = () => {
      if (check.result?.id === id) settings.put({ ...check.result, warned }, "activeExam");
    };
  });
}

// Tras la primera respuesta guardada se pide, una sola vez por sesión, que el
// navegador no desaloje el progreso. No se espera: estudiar no depende de ello.
let persistAsked = false;
function keepProgress() {
  if (temporary || persistAsked) return;
  persistAsked = true;
  (async () => {
    const storage = globalThis.navigator?.storage;
    if (storage?.persist && !await storage.persisted?.()) await storage.persist();
  })().catch(() => {});
}

const keepAfter = saving => saving.then(value => { keepProgress(); return value; });

function empty(id, block) {
  return { id, block, updated: 0, attempts: 0, hits: 0, last: null, doubt: false, errata: false };
}

// Las marcas llevan su propia fecha: «updated» es solo la del estudio. En fichas
// anteriores, una marca puesta toma la fecha de la ficha y una quitada no consta.
const MARKS = ["doubt", "errata"];
const markedAt = (card, field) => card[`${field}At`] ?? (card[field] ? card.updated : 0);
const keepMarkDates = card => {
  for (const field of MARKS) if (card[field]) card[`${field}At`] = markedAt(card, field);
};

function recordAnswer(card, correct, rating, now, clearDoubt = false, assisted = false) {
  keepMarkDates(card);
  card.card = scheduler.next(card.card ?? createEmptyCard(now), now, rating).card;
  if (assisted) {
    card.assisted = (card.assisted ?? 0) + 1;
    card.lastAssisted = true;
    card.card.due = new Date(Number(now) + 86_400_000);
  } else delete card.lastAssisted;
  card.attempts++;
  card.hits += Number(correct);
  if (!correct) card.missRecovery = 0;
  else if (card.last === false || card.missRecovery === 0) card.missRecovery = 1;
  else if (card.missRecovery === 1) delete card.missRecovery;
  card.last = correct;
  delete card.recovered;
  if (clearDoubt && !assisted && rating >= Rating.Good && correct && card.doubt) {
    card.doubt = false;
    card.doubtAt = Number(now);
  }
  card.updated = Number(now);
  return card;
}

export const needsRetry = card => card?.last === false || card?.missRecovery === 1;

function edit(p, change, studied = false) {
  return transaction(studied ? ["cards", "settings"] : "cards", "readwrite", (tx, set) => {
    const store = tx.objectStore("cards");
    const read = store.get(p.id);
    read.onsuccess = () => {
      try {
        const card = change(read.result ?? empty(p.id, p.b));
        card.block = p.b;
        store.put(card);
        if (studied) putDay(tx, studyDay(card.updated));
        set(card);
      } catch {
        tx.abort();
      }
    };
  });
}

export function answer(p, correct, rating = correct ? Rating.Good : Rating.Again, clearDoubt = false, assisted = false) {
  if (p.keyState === "sin_verificar") throw Error("Clave sin verificar.");
  // Solo valorar un repaso (clearDoubt) cierra la respuesta que se anotó aquí.
  const date = clearDoubt ? ownReviews.get(p.id) : undefined;
  return keepAfter(edit(p, card => date && card.recovered?.date === date ?
    rateRecovered(card, correct, rating, assisted) :
    recordAnswer(card, correct, rating, new Date(), clearDoubt, assisted), true));
}

// Sin navigator.locks otra pestaña pudo contar ya esta respuesta: se cambia la
// nota sobre la ficha de antes, sin sumar otro intento.
function rateRecovered(card, correct, rating, assisted) {
  const now = new Date();
  keepMarkDates(card);
  card.card = scheduler.next(card.recovered.card ?? createEmptyCard(now), now, rating).card;
  if (assisted) card.card.due = new Date(Number(now) + 86_400_000);
  else if (rating >= Rating.Good && correct && card.doubt && !(card.doubtAt > card.recovered.date)) {
    card.doubt = false;
    card.doubtAt = Number(now);
  }
  delete card.recovered;
  card.updated = Number(now);
  return card;
}

// Respuestas de Repaso aún sin valorar. Van a localStorage porque se escribe al
// instante; si la app se cierra antes de valorar, se aplican al volver a abrirla.
const reviewKey = "opofuente-repaso-pendiente-v1";
function heldReviews() {
  try {
    const rows = JSON.parse(localStorage.getItem(reviewKey));
    return rows && typeof rows === "object" && !Array.isArray(rows) ? rows : {};
  } catch {
    return {};
  }
}
function saveReviews(rows) {
  try {
    if (Object.keys(rows).length) localStorage.setItem(reviewKey, JSON.stringify(rows));
    else localStorage.removeItem(reviewKey);
  } catch { /* Sin almacenamiento: la respuesta se guarda al valorar, como antes. */ }
}

// Cada pestaña retiene un bloqueo mientras vive: así otra no recupera (y cuenta
// dos veces) lo que aquí aún se puede valorar. Al cerrarse, se libera solo.
const reviewLock = tab => `opofuente-repaso:${tab}`;
const tabId = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
const ownReviews = new Map();
let tabLocked = false;
function holdTab() {
  const locks = globalThis.navigator?.locks;
  if (tabLocked || !locks) return;
  tabLocked = true;
  locks.request(reviewLock(tabId), () => new Promise(() => {})).catch(() => { tabLocked = false; });
}

export function holdReviewAnswer(p, correct, assisted = false) {
  if (temporary || p.keyState === "sin_verificar") return;
  holdTab();
  const date = Date.now();
  ownReviews.set(p.id, date);
  saveReviews({ ...heldReviews(), [p.id]: { block: p.b, correct, date, tab: tabId, ...(assisted && { assisted: true }) } });
}

export function dropReviewAnswer(id) {
  if (temporary) return;
  ownReviews.delete(id);
  const rows = heldReviews();
  if (!Object.hasOwn(rows, id)) return;
  delete rows[id];
  saveReviews(rows);
}

// Cuenta como «Bien» o «Repetir» con su fecha. Si la ficha se estudió desde
// entonces (incluida esta misma respuesta, ya valorada), no suma otro intento.
function applyHeldReview(id, { block, correct, date, assisted, tab }) {
  return transaction(["cards", "settings"], "readwrite", tx => {
    const store = tx.objectStore("cards");
    const read = store.get(id);
    read.onsuccess = () => {
      try {
        const card = read.result ?? empty(id, block);
        if (card.updated >= date) return;
        // Si la pestaña puede seguir abierta, se guarda con qué rehacer la nota.
        const before = tab && !globalThis.navigator?.locks ? { date, card: card.card } : null;
        // Una duda marcada después de responder se respeta.
        recordAnswer(card, correct, correct ? Rating.Good : Rating.Again, new Date(date), !(card.doubtAt > date), assisted === true);
        card.block = block;
        if (before) card.recovered = before;
        store.put(card);
        putDay(tx, studyDay(date));
      } catch {
        tx.abort();
      }
    };
  });
}

export async function recoverReviewAnswers(check) {
  if (!await database) return;
  const rows = Object.entries(heldReviews());
  if (!rows.length) return;
  const eligible = check ? await check(rows.map(([id, row]) => ({ id, block: row?.block }))) : () => true;
  for (const [id, row] of rows) {
    const valid = id && typeof row?.block === "string" && typeof row.correct === "boolean" &&
      row.date > 0 && row.date < Date.now() + 86_400_000;
    try {
      const allowed = valid && eligible(id);
      if (allowed === undefined) continue; // Sin cobertura, se reintenta al arrancar.
      const apply = async () => {
        // Mientras se comprobaba, pudo valorarse o anotarse otra respuesta.
        if (heldReviews()[id]?.date !== row?.date) return;
        if (allowed) await applyHeldReview(id, row);
        dropReviewAnswer(id);
      };
      const locks = globalThis.navigator?.locks;
      if (locks && typeof row?.tab === "string") {
        await locks.request(reviewLock(row.tab), { ifAvailable: true }, lock => lock && apply());
      } else await apply();
    } catch { /* Se reintenta en el próximo arranque. */ }
  }
}

export function flag(p, field) {
  if (!MARKS.includes(field)) throw Error("Marca desconocida.");
  return edit(p, card => {
    keepMarkDates(card);
    return { ...card, [field]: !card[field], [`${field}At`]: Date.now() };
  });
}

// Marca como duda sin quitar ninguna ni contar intentos: lo ya marcado conserva
// su fecha.
export function markDoubts(questions) {
  return keepAfter(transaction("cards", "readwrite", tx => {
    const store = tx.objectStore("cards");
    for (const p of questions) {
      if (p.keyState === "sin_verificar") continue;
      const read = store.get(p.id);
      read.onsuccess = () => {
        try {
          const card = read.result ?? empty(p.id, p.b);
          if (card.doubt) return;
          keepMarkDates(card);
          store.put({ ...card, block: p.b, doubt: true, doubtAt: Date.now() });
        } catch {
          tx.abort();
        }
      };
    }
  }));
}

export async function discardExam(exam) {
  const saved = await transaction("settings", "readwrite", (tx, set) => {
    const settings = tx.objectStore("settings");
    const lookup = settings.get("activeExam");
    lookup.onsuccess = () => {
      if (lookup.result?.id !== exam.id || lookup.result.revision !== exam.revision) return;
      settings.delete("activeExam");
      set(true);
    };
  });
  if (!saved) throw Error("Hay un cambio en otra pestaña. Recarga para continuar.");
  return saved;
}

export async function finishExam(exam, summary) {
  const saved = await transaction(["settings", "cards", "exams"], "readwrite", (tx, set) => {
    const archive = tx.objectStore("exams");
    const cards = tx.objectStore("cards");
    const settings = tx.objectStore("settings");
    const lookup = settings.get("activeExam");
    lookup.onsuccess = () => {
      if (lookup.result?.id !== exam.id || lookup.result.revision !== exam.revision) return;
      archive.put(summary);
      settings.delete("activeExam");
      const now = new Date(summary.date);
      exam.questions.forEach((p, index) => {
        const choice = exam.answers[index];
        if (!Number.isInteger(choice) || p.keyState === "sin_verificar") return;
        const read = cards.get(p.id);
        read.onsuccess = () => {
          try {
            const card = read.result ?? empty(p.id, p.b);
            const correct = choice === p.c;
            if (card.updated <= summary.date) {
              recordAnswer(card, correct, correct ? Rating.Good : Rating.Again, now);
              cards.put(card);
            }
          } catch {
            tx.abort();
          }
        };
      });
      set(summary);
    };
  });
  if (!saved) throw Error("Hay un cambio en otra pestaña. Recarga para consultar el resultado.");
  return saved;
}

// Las fichas en (re)aprendizaje vienen de los pasos de minutos: si el último
// intento fue un acierto, vencen a los 3 días. La ficha no se reescribe.
function dueTime(card) {
  const due = Number(card.card.due);
  if (card.last !== true || card.lastAssisted || ![1, 3].includes(card.card.state)) return due;
  return Math.max(due, Number(new Date(card.card.last_review ?? card.updated)) + 3 * 86_400_000);
}

// Límites del día de Madrid que contiene `now`. Se calculan una vez por día, no
// por ficha.
let today = { start: 0, end: 0 };
function madridToday(now) {
  if (now >= today.start && now < today.end) return today;
  const midnight = day => {
    // UTC+2 en verano y UTC+1 en invierno; el cambio nunca cae a medianoche.
    const summer = Date.parse(`${day}T00:00:00Z`) - 7_200_000;
    return studyDay(summer) === day ? summer : summer + 3_600_000;
  };
  const day = studyDay(now);
  const next = new Date(Date.parse(day) + 86_400_000).toISOString().slice(0, 10);
  today = { start: midnight(day), end: midnight(next) };
  return today;
}

// El repaso vence por días de Madrid, no por horas. Lo contestado hoy conserva
// su hora: el día que se atrasa el reloj, 24 horas pueden no salir del día.
export function isDue(card, now = Date.now()) {
  if (card.doubt || !card.card) return card.doubt || card.last === false;
  const due = dueTime(card);
  if (due <= now) return true;
  const { start, end } = madridToday(now);
  return due < end && Number(new Date(card.card.last_review ?? card.updated)) < start;
}

// Borradores de supuestos escritos (settings «case:<id>»): viajan en la copia.
const validCaseId = id => typeof id === "string" && id.length <= 200 && /^[a-z0-9._-]+$/i.test(id) && !reservedName(id);
const validDraft = text => typeof text === "string" && text.length <= 12000;

async function allCaseDrafts() {
  const rows = await transaction("settings", "readonly", (tx, set) => {
    const settings = tx.objectStore("settings");
    const range = IDBKeyRange.bound("case:", "case:\uffff");
    const keys = settings.getAllKeys(range);
    const values = settings.getAll(range);
    values.onsuccess = () => set(keys.result.map((key, i) => [key.slice("case:".length), values.result[i]]));
  });
  return Object.fromEntries(rows.filter(([id, text]) => validCaseId(id) && validDraft(text) && text.trim()));
}

// Tandas, supuestos a medias y rúbricas viven en localStorage, con las claves
// de estudio.mjs. El simulacro activo no viaja: su reloj sigue corriendo.
const practiceKey = "opofuente-practica-v1";
const packPracticeKey = "opofuente-practicas-descargables-v1";
const casePracticeKey = id => `opofuente-caso-${id}-v1`;
const rubricKey = id => `opofuente-rubrica-${id}`;
const finishedKey = "opofuente-tandas-terminadas-v1";
const MAX_FINISHED = 50;

// Límites de una copia importada. Cubren de sobra un uso real (el banco entero
// son 26.540 preguntas) y acotan la memoria que puede pedir un fichero hostil.
export const MAX_IMPORT_BYTES = 20 * 1024 * 1024;
const IMPORT_LIMITS = { cards: 100_000, exams: 10_000, cases: 10_000, guided: 5_000, drafts: 5_000, days: 40_000,
  practices: 10_000, packs: 1_000, finished: 10_000, text: 500, examIds: 50_000, examBlocks: 1_000 };
// Una marca de tiempo de otro dispositivo puede adelantarse un poco; más allá
// no es un reloj descuadrado, y ganaría todas las fusiones por «más reciente».
const FUTURE_TOLERANCE = 2 * 86_400_000;
// Un repaso programado puede quedar lejos (el intervalo máximo ronda un siglo).
const MAX_DUE_AHEAD = 200 * 365 * 86_400_000;

// Rechaza un fichero demasiado grande antes de leerlo y parsearlo.
export function checkImportSize(size) {
  if (Number.isFinite(size) && size > MAX_IMPORT_BYTES) {
    throw Error(`El archivo pesa ${(size / 1048576).toFixed(1)} MB y no parece una copia de Testario (máximo ${MAX_IMPORT_BYTES / 1048576} MB). No se ha cambiado nada.`);
  }
}

function checkCount(rows, max, what) {
  if (rows.length > max) throw Error(`El archivo contiene demasiados ${what} (máximo ${max.toLocaleString("es-ES")}).`);
}

const isObject = value => value !== null && typeof value === "object" && !Array.isArray(value);
const isText = value => typeof value === "string" && value.length > 0 && value.length <= 500;
const isCount = value => Number.isInteger(value) && value >= 0;
const isFlag = value => typeof value === "boolean";
// Holgado sobre el banco entero (26.540 preguntas): «Todas las disponibles» cabe.
const MAX_PRACTICE_IDS = 50000;
const byPosition = (map, total, valid) => isObject(map) && Object.entries(map).every(([index, value]) =>
  /^(0|[1-9]\d*)$/.test(index) && Number(index) < total && valid(value));
const validMarks = marks => Array.isArray(marks) && marks.length <= 1000 && marks.every(isCount);

// Solo viajan estos campos (IDs, posición, respuestas y ajustes), nunca textos
// de preguntas. Los primeros son obligatorios; `questionIds` va antes de usarse.
const requiredFields = {
  id: isText,
  mode: value => value === "study" || value === "cases",
  title: value => typeof value === "string" && value.length <= 500,
  questionIds: value => Array.isArray(value) && value.length > 0 && value.length <= MAX_PRACTICE_IDS && value.every(isText),
  index: (value, state) => isCount(value) && value < state.questionIds.length,
  answers: (value, state) => byPosition(value, state.questionIds.length, choice => isCount(choice) && choice < 10),
  savedAt: value => Number.isFinite(value) && value >= 0,
};
const optionalFields = {
  timed: isFlag, continuous: isFlag, compact: isFlag, recall: isFlag, recallShown: isFlag, mix: isFlag,
  newOnly: isFlag, rememberIds: isFlag, packShort: isFlag,
  completed: isCount,
  denom: value => [0, 2, 3, 4].includes(value),
  remaining: value => Number.isFinite(value) && value >= 0,
  consulted: (value, state) => byPosition(value, state.questionIds.length, isFlag),
  blocks: value => Array.isArray(value) && value.every(isText),
  prints: value => isObject(value) && Object.values(value).every(mark =>
    Array.isArray(mark) && mark.length === 2 && mark.every(isText)),
  sheetFilter: value => typeof value === "string" && /^[a-z-]{1,30}$/i.test(value),
  caseReturn: value => value === "cases" || value === "downloads",
  packId: isText, packFile: isText, caseId: isText,
  topicPractice: value => isObject(value) && isText(value.id) && isCount(value.size),
};

// Al exportar se omite un campo opcional dañado; al importar (strict) se rechaza.
function cleanPractice(state, strict = false) {
  if (!isObject(state)) return null;
  const clean = {};
  for (const [field, valid] of Object.entries(requiredFields)) {
    if (!valid(state[field], state)) return null;
    clean[field] = state[field];
  }
  for (const [field, valid] of Object.entries(optionalFields)) {
    const value = state[field];
    if (value == null) continue;
    if (valid(value, state)) clean[field] = value;
    else if (strict) return null;
  }
  return clean;
}

// Las tandas antiguas traen las preguntas enteras y la hora límite.
const portable = state => isObject(state) ? cleanPractice({ ...state,
  questionIds: state.questionIds ?? state.questions?.map?.(question => question?.id),
  savedAt: state.savedAt ?? 0,
  remaining: state.timed ? state.remaining ?? Math.max(0, state.deadline - state.savedAt || 0) : undefined }) : null;

const validPackKey = (key, state) => isText(state.packId) && /^[a-z0-9._-]+$/i.test(state.packId) &&
  !reservedName(state.packId) && key === (state.packShort ? `${state.packId}:15` : state.packId);

// Lectura solo de claves propias: una clave heredada («constructor») no existe.
const own = (map, key) => isObject(map) && Object.hasOwn(map, key) ? map[key] : undefined;

function readStored(key) {
  try { return JSON.parse(localStorage.getItem(key)); }
  catch { return null; }
}

// Tandas terminadas («id»: fecha), solo las más recientes.
const validFinished = ([id, date]) => isText(id) && Number.isFinite(date) && date >= 0;
const latestFinished = rows => Object.fromEntries(rows.sort((a, b) => b[1] - a[1]).slice(0, MAX_FINISHED));
const storedFinished = () => {
  const stored = readStored(finishedKey);
  return latestFinished(isObject(stored) ? Object.entries(stored).filter(validFinished) : []);
};

function storedKeys() {
  try { return Array.from({ length: localStorage.length }, (_, i) => localStorage.key(i)).sort(); }
  catch { return []; }
}

// `omitted` recoge las tandas guardadas que no caben en la copia (dañadas o
// fuera de límite), para avisar en lugar de perderlas en silencio.
function localPractices(omitted) {
  const exists = key => {
    try { return localStorage.getItem(key) !== null; }
    catch { return false; }
  };
  const omit = (state, fallback) => omitted.push(isText(state?.title) ? `«${state.title}»` : fallback);
  const general = readStored(practiceKey)?.state;
  const standard = portable(general);
  if (exists(practiceKey) && standard?.mode !== "study") omit(general, "la tanda de Tests");
  const stored = readStored(packPracticeKey);
  if (exists(packPracticeKey) && !isObject(stored)) omit(null, "las tandas de las descargas");
  const packs = [];
  for (const [key, raw] of Object.entries(isObject(stored) ? stored : {})) {
    const state = portable(raw);
    if (state && validPackKey(key, state)) packs.push([key, state]);
    else omit(raw, `la tanda de la descarga «${key}»`);
  }
  const cases = [], rubrics = [];
  for (const key of storedKeys()) {
    const caseId = /^opofuente-caso-(.+)-v1$/.exec(key)?.[1];
    if (caseId && validCaseId(caseId)) {
      const raw = readStored(key);
      const state = portable(raw);
      if (state?.mode === "cases") cases.push([caseId, state]);
      else omit(raw, `el supuesto «${caseId}»`);
    }
    const rubricId = /^opofuente-rubrica-(.+)$/.exec(key)?.[1];
    if (rubricId && validCaseId(rubricId)) {
      const marks = readStored(key);
      if (validMarks(marks) && marks.length) rubrics.push([rubricId, marks]);
    }
  }
  const practices = {};
  if (standard?.mode === "study") practices.standard = standard;
  for (const [name, rows] of Object.entries({ packs, cases, rubrics })) {
    if (rows.length) practices[name] = Object.fromEntries(rows);
  }
  const finished = storedFinished();
  if (Object.keys(finished).length) practices.finished = finished;
  return Object.keys(practices).length ? practices : undefined;
}

// Se valida todo antes de escribir nada.
function checkedPractices(data = {}) {
  const fail = () => { throw Error("El archivo contiene una tanda a medias inválida."); };
  const entries = (map, max = IMPORT_LIMITS.practices) => {
    if (map === undefined) return [];
    if (!isObject(map)) fail();
    const rows = Object.entries(map);
    if (rows.length > max) throw Error("El archivo contiene demasiadas tandas o supuestos a medias.");
    return rows;
  };
  const check = (state, mode) => {
    const clean = cleanPractice(state, true);
    return clean && (!mode || clean.mode === mode) && clean.savedAt <= Date.now() + FUTURE_TOLERANCE ? clean : fail();
  };
  if (!isObject(data)) fail();
  return {
    standard: data.standard === undefined ? undefined : check(data.standard, "study"),
    packs: entries(data.packs, IMPORT_LIMITS.packs).map(([key, raw]) => {
      const state = check(raw);
      return validPackKey(key, state) ? [key, state] : fail();
    }),
    cases: entries(data.cases).map(([id, raw]) =>
      validCaseId(id) ? [id, { ...check(raw, "cases"), caseId: id }] : fail()),
    rubrics: entries(data.rubrics).map(([id, marks]) => validCaseId(id) && validMarks(marks) ? [id, marks] : fail()),
    finished: entries(data.finished, IMPORT_LIMITS.finished).map(row => validFinished(row) && !reservedName(row[0]) &&
      row[1] <= Date.now() + FUTURE_TOLERANCE ? row : fail()),
  };
}

// La copia entra si aquí no hay avance o si es más reciente; una tanda sin
// respuestas no pisa una empezada.
const started = state => Number(Boolean(state.completed) || Object.keys(state.answers ?? {}).length > 0);
function replaces(copy, local) {
  if (!(local?.questionIds?.[local.index] || local?.questions?.[local.index])) return true;
  return (started(copy) - started(local) || copy.savedAt - (local.savedAt ?? 0)) > 0;
}

function restorePractices({ standard, packs, cases, rubrics, finished }, completions) {
  const put = (key, value) => localStorage.setItem(key, JSON.stringify(value));
  // Se unen las terminadas de aquí y de la copia: por cada una, la última fecha.
  const done = new Map(Object.entries(storedFinished()));
  for (const [id, date] of finished) done.set(id, Math.max(date, done.get(id) ?? 0));
  if (finished.length) put(finishedKey, latestFinished([...done]));
  // Una tanda terminada después de guardarse esa copia no vuelve a quedar a medias.
  const ended = copy => done.get(copy.id) >= copy.savedAt;
  if (standard && !ended(standard) && replaces(standard, readStored(practiceKey)?.state)) {
    put(practiceKey, { state: standard });
  }
  if (packs.length) {
    const stored = readStored(packPracticeKey) ?? {};
    const newer = packs.filter(([key, copy]) => !ended(copy) && replaces(copy, own(stored, key)));
    if (newer.length) put(packPracticeKey, { ...stored, ...Object.fromEntries(newer) });
  }
  for (const [id, copy] of cases) {
    // Un supuesto resuelto después de esa copia no vuelve a quedar a medias.
    if (ended(copy) || (own(completions, id) > 0 && own(completions, id) >= copy.savedAt)) continue;
    if (replaces(copy, readStored(casePracticeKey(id)))) put(casePracticeKey(id), copy);
  }
  // Las rúbricas no llevan fecha: como los borradores, solo se añaden.
  for (const [id, marks] of rubrics) {
    if (localStorage.getItem(rubricKey(id)) === null) put(rubricKey(id), marks);
  }
}

const backupLocal = {
  micro: { key: MICRO_KEY, field: "sesiones", date: "dia", max: MAX_SESIONES_MICRO,
    project: proyectarMicroParaCopia, order: ordenarSesionesMicro, label: "micro-sesiones" },
  diagnostico: { key: DIAGNOSTICO_STORAGE_KEY, field: "programas", date: "fecha", max: 32,
    project: proyectarDiagnosticoParaCopia, order: rows => rows.sort((a, b) =>
      b[1].ts - a[1].ts || b[1].fecha.localeCompare(a[1].fecha)), label: "diagnósticos" },
};
const MAX_LOCAL_BACKUP_LENGTH = 4 * 1024 * 1024;
const plainObject = value => isObject(value) &&
  [Object.prototype, null].includes(Object.getPrototypeOf(value));

// Las proyecciones de uso diario son tolerantes. Una copia debe contener el
// estado completo, sin campos extra ni valores que sea necesario corregir.
function matchesProjection(raw, projected) {
  if (projected === null || typeof projected !== "object") return raw === projected;
  if (Array.isArray(projected)) {
    return Array.isArray(raw) && raw.length === projected.length &&
      projected.every((value, i) => Object.hasOwn(raw, i) && matchesProjection(raw[i], value));
  }
  return plainObject(raw) && Object.keys(raw).length === Object.keys(projected).length &&
    Object.entries(projected).every(([key, value]) => Object.hasOwn(raw, key) && matchesProjection(raw[key], value));
}

function localBackupRows(data, spec, strict = false) {
  const fail = () => { throw Error(`El archivo contiene un bloque de ${spec.label} inválido (máximo ${spec.max} registros).`); };
  if (!plainObject(data) || data.v !== 1 || !Object.hasOwn(data, spec.field) ||
      Object.keys(data).length !== 2 || !plainObject(data[spec.field])) return strict ? fail() : [];
  const rows = Object.entries(data[spec.field]);
  if (strict && rows.length > spec.max) fail();
  const deadline = Date.now() + FUTURE_TOLERANCE;
  const lastDay = Date.parse(studyDay(deadline));
  const valid = [];
  for (const [key, raw] of rows) {
    const projected = plainObject(raw) && !reservedName(key) && validDay(raw[spec.date], lastDay) &&
      Number.isSafeInteger(raw.ts) && raw.ts >= 0 && raw.ts <= deadline && spec.project(raw, key);
    if (projected && matchesProjection(raw, projected)) valid.push([key, projected]);
    else if (strict) fail();
  }
  return spec.order(valid).slice(0, spec.max);
}

function readLocalBackup(storage, spec) {
  const raw = storage.getItem(spec.key);
  if (!raw || raw.length > MAX_LOCAL_BACKUP_LENGTH) return [];
  let data;
  try { data = JSON.parse(raw); } catch { return []; }
  return localBackupRows(data, spec);
}

const localBackupData = (spec, rows) => ({ v: 1, [spec.field]: Object.fromEntries(rows) });

function exportLocalBackup(spec) {
  try {
    const rows = readLocalBackup(globalThis.localStorage, spec);
    if (rows.length) return localBackupData(spec, rows);
  } catch { /* El progreso de IndexedDB sigue disponible. */ }
}

function restoreLocalBackup(spec, rows) {
  if (!rows.length) return;
  const storage = globalThis.localStorage;
  const merged = new Map(readLocalBackup(storage, spec));
  let changed = false;
  for (const [key, row] of rows) {
    const local = merged.get(key);
    if (!local || row.ts > local.ts || (row.ts === local.ts && row[spec.date] > local[spec.date])) {
      merged.set(key, row);
      changed = true;
    }
  }
  if (!changed) return;
  const saved = spec.order([...merged]).slice(0, spec.max);
  if (storage.setItem(spec.key, JSON.stringify(localBackupData(spec, saved))) === false) {
    throw Error("Almacenamiento bloqueado.");
  }
}

export async function exportProgress(omitted = []) {
  if (!await database) throw Error(temporaryBackupNotice);
  const [cards, exams, cases, guided, drafts, days] = await Promise.all(
    [allCards(), allExams(), allCaseCompletions(), allGuidedStudies(), allCaseDrafts(), allStudyDays()]);
  const practices = localPractices(omitted);
  const plan = exportPlan();
  const micro = exportLocalBackup(backupLocal.micro);
  const diagnostico = exportLocalBackup(backupLocal.diagnostico);
  return { format: "opofuente", version: 1, cards, exams, cases, guided, drafts, days,
    ...(practices && { practices }), ...(plan && { plan }), ...(micro && { micro }), ...(diagnostico && { diagnostico }) };
}

// Instante de una fecha de ficha (Date o texto) o NaN si no es una fecha real.
function dateTime(value) {
  if (value instanceof Date) return +value;
  if (typeof value !== "string" || !Number.isFinite(Date.parse(value))) return NaN;
  // Date.parse normaliza el 30 de febrero al mes siguiente.
  return !/^\d{4}-\d{2}-\d{2}/.test(value) || validDay(value.slice(0, 10)) ? Date.parse(value) : NaN;
}

// `ahead`: cuánto puede adelantarse respecto a ahora (un hecho pasado casi nada;
// un vencimiento, mucho). Una fecha del futuro lejano no es un reloj descuadrado.
function validDate(value, ahead = FUTURE_TOLERANCE) {
  const time = dateTime(value);
  return Number.isFinite(time) && time <= Date.now() + ahead;
}

function checkTime(value, field, signed = false) {
  if (!Number.isFinite(value) || (!signed && value < 0) || !Number.isFinite(+new Date(value)) ||
      Math.abs(value) > Date.now() + FUTURE_TOLERANCE) {
    throw Error(`El archivo contiene un registro de progreso inválido. Revisa la fecha de ${field}.`);
  }
  return true;
}

function validDay(day, ahead = Infinity) {
  if (typeof day !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(day)) return false;
  const date = new Date(day);
  return Number.isFinite(+date) && date.toISOString().slice(0, 10) === day && +date <= ahead;
}

// La hoja de un simulacro es opcional (las copias antiguas no la traen), pero
// si viene, cada respuesta tiene que caer en una pregunta de la lista.
function validExamSheet({ ids, answers, blocks }) {
  if (ids === undefined && answers === undefined && blocks === undefined) return true;
  const text = value => typeof value === "string" && value.length > 0 && value.length <= IMPORT_LIMITS.text;
  return Array.isArray(ids) && ids.length > 0 && ids.length <= IMPORT_LIMITS.examIds && ids.every(text) &&
    Boolean(answers) && typeof answers === "object" && !Array.isArray(answers) &&
    Object.entries(answers).every(([index, choice]) => /^(0|[1-9]\d*)$/.test(index) && Number(index) < ids.length &&
      Number.isInteger(choice) && choice >= 0 && choice < 10) &&
    (blocks === undefined || (Array.isArray(blocks) && blocks.length <= IMPORT_LIMITS.examBlocks && blocks.every(text)));
}

const EXAM_FIELDS = ["id", "title", "date", "correct", "wrong", "blank", "score", "denom"];
// Solo viajan los campos que escribe la app; el resto de la copia se descarta.
function projectExam(row) {
  const exam = Object.fromEntries(EXAM_FIELDS.map(field => [field, row[field]]));
  if (row.ids !== undefined) Object.assign(exam, { ids: [...row.ids],
    answers: Object.fromEntries(Object.entries(row.answers)) });
  if (row.blocks !== undefined) exam.blocks = [...row.blocks];
  return exam;
}

const CARD_FIELDS = ["id", "block", "updated", "attempts", "hits", "last", "doubt", "errata", "doubtAt", "errataAt",
  "assisted", "missRecovery"];
const FSRS_FIELDS = ["stability", "difficulty", "elapsed_days", "scheduled_days", "reps", "lapses", "learning_steps", "state"];
const MAX_COUNT = 1e7;

function validatedCard(row) {
  const text = value => typeof value === "string" && value.length <= IMPORT_LIMITS.text;
  if (!row || typeof row.id !== "string" || !row.id || !text(row.id) || typeof row.block !== "string" || !text(row.block) ||
      !Number.isInteger(row.attempts) || !Number.isInteger(row.hits) || row.hits < 0 || row.hits > row.attempts ||
      row.attempts > MAX_COUNT ||
      ![true, false, null].includes(row.last) || ![undefined, 0, 1].includes(row.missRecovery) ||
      typeof row.doubt !== "boolean" || typeof row.errata !== "boolean" ||
      (row.assisted !== undefined && (!Number.isInteger(row.assisted) || row.assisted < 0 || row.assisted > row.attempts))) {
    throw Error("El archivo contiene un registro de progreso inválido.");
  }
  checkTime(row.updated, "cards.updated");
  for (const field of MARKS) {
    const key = `${field}At`;
    if (row[key] !== undefined) checkTime(row[key], `cards.${key}`);
  }
  const clean = {};
  for (const field of CARD_FIELDS) if (row[field] !== undefined) clean[field] = row[field];
  if (row.lastAssisted === true) clean.lastAssisted = true;
  if (row.card !== undefined) {
    const card = row.card;
    if (!card || ![0, 1, 2, 3].includes(card.state) ||
        FSRS_FIELDS.some(key => !Number.isFinite(card[key]) || card[key] < 0 || card[key] > 1e9)) {
      throw Error("El archivo contiene una ficha de repaso inválida.");
    }
    if (!validDate(card.due, MAX_DUE_AHEAD)) throw Error("La fecha de cards.card.due no es válida.");
    if (card.last_review != null && !validDate(card.last_review)) throw Error("La fecha de cards.card.last_review no es válida.");
    clean.card = Object.fromEntries(FSRS_FIELDS.map(key => [key, card[key]]));
    Object.assign(clean.card, { due: new Date(card.due), last_review: card.last_review ? new Date(card.last_review) : undefined });
  }
  return clean;
}

// Una ficha sin respuestas nunca sustituye a otra que las tenga; las migradas
// sin ficha de repaso ceden ante cualquier respuesta posterior.
const studiedAt = card => card.attempts > 0 ? Number(new Date(card.card?.last_review ?? 0)) : -1;

// Historial de la respuesta más reciente y, aparte, cada marca más reciente.
function mergeCard(local, copy) {
  const newer = studiedAt(copy) - studiedAt(local) || copy.attempts - local.attempts || copy.updated - local.updated;
  const merged = { ...(newer > 0 ? copy : local) };
  for (const field of MARKS) {
    const at = markedAt(local, field), other = markedAt(copy, field);
    // A igual fecha se conserva la marca: el orden de importación no influye.
    merged[field] = at === other ? local[field] || copy[field] : (other > at ? copy : local)[field];
    const date = Math.max(at, other);
    if (date || merged[field]) merged[`${field}At`] = date;
  }
  return merged;
}

// Dos tandas con la misma clave: si es la misma, gana la que lleve más
// respuestas; si no, la empezada gana a la intacta y después la tocada más tarde.
const lastTouch = run => run.answers.at(-1)?.date ?? run.date;
function keptRun(a, b) {
  const progressed = a.id === b.id ? a.answers.length - b.answers.length :
    Number(a.answers.length > 0) - Number(b.answers.length > 0);
  return (progressed || lastTouch(a) - lastTouch(b) || a.answers.length - b.answers.length ||
    a.id.localeCompare(b.id)) >= 0 ? a : b;
}

// La ficha más reciente manda en el apartado abierto; posiciones, tandas,
// apartados leídos e historial se unen para no perder trabajo.
function mergeGuided(local, copy) {
  const latest = copy.updated > local.updated ? copy : local;
  const older = latest === copy ? local : copy;
  const history = new Map([...local.history, ...copy.history].map(run => [run.id, run]));
  // Un Map: una clave como «__proto__» no puede tocar el prototipo del objeto.
  const running = new Map();
  for (const [key, run] of [...Object.entries(local.active), ...Object.entries(copy.active)]) {
    if (!history.has(run.id)) running.set(key, running.has(key) ? keptRun(running.get(key), run) : run);
  }
  const active = Object.fromEntries(running);
  const merged = { ...latest, section: latest.section ?? older.section,
    positions: { ...older.positions, ...latest.positions }, active,
    read: [...new Set([...local.read, ...copy.read])],
    history: [...history.values()].sort((a, b) => a.date - b.date) };
  // Cada ancla acompaña a la ficha de la que salen sus píxeles.
  const anchors = Object.keys(merged.positions).map(sid =>
    [sid, (Object.hasOwn(latest.positions, sid) ? latest : older).anchors?.[sid]]).filter(([, anchor]) => anchor);
  if (anchors.length) merged.anchors = Object.fromEntries(anchors);
  else delete merged.anchors;
  return merged;
}

export function importProgress(data) {
  if (temporary) throw Error(temporaryBackupNotice);
  if (data?.format !== "opofuente" || data.version !== 1 || !Array.isArray(data.cards) || !Array.isArray(data.exams)) {
    throw Error("Elige un archivo de progreso exportado por Testario.");
  }
  checkCount(data.cards, IMPORT_LIMITS.cards, "registros de preguntas");
  checkCount(data.exams, IMPORT_LIMITS.exams, "simulacros");
  const cards = data.cards.map(validatedCard);
  const exams = data.exams.map(row => {
    if (!row || typeof row.id !== "string" || !row.id || row.id.length > IMPORT_LIMITS.text ||
        typeof row.title !== "string" || row.title.length > IMPORT_LIMITS.text ||
        ["correct", "wrong", "blank", "score", "denom"].some(key => !Number.isFinite(row[key]) || Math.abs(row[key]) > 1e6) ||
        ![0, 2, 3, 4].includes(row.denom) || !validExamSheet(row)) throw Error("El archivo contiene un simulacro inválido.");
    checkTime(row.date, "exams.date");
    return projectExam(row);
  });
  if (data.cases !== undefined && !isObject(data.cases)) throw Error("El archivo contiene un supuesto inválido.");
  const cases = Object.entries(data.cases ?? {});
  checkCount(cases, IMPORT_LIMITS.cases, "supuestos");
  for (const [id, date] of cases) {
    if (!validCaseId(id)) throw Error("El archivo contiene un supuesto inválido.");
    checkTime(date, "cases", true); // Una fecha negativa desmarca el supuesto.
  }
  const guided = data.guided ?? [];
  if (!Array.isArray(guided) || guided.length > IMPORT_LIMITS.guided ||
      !guided.every(row => validGuidedStudy(row, { time: checkTime }))) {
    throw Error("El archivo contiene un progreso de tema no válido.");
  }
  const topics = guided.map(projectGuidedStudy);
  // Las copias antiguas no traen borradores.
  const drafts = data.drafts ?? {};
  if (typeof drafts !== "object" || Array.isArray(drafts) ||
      Object.keys(drafts).length > IMPORT_LIMITS.drafts ||
      Object.entries(drafts).some(([id, text]) => !validCaseId(id) || !validDraft(text))) {
    throw Error("El archivo contiene un borrador de supuesto inválido.");
  }
  // Las copias antiguas no traen días: se deducen de sus fechas.
  const days = data.days ?? knownDays(cards, exams, topics);
  const lastDay = Date.parse(studyDay(Date.now() + FUTURE_TOLERANCE));
  if (!Array.isArray(days) || days.length > IMPORT_LIMITS.days || !days.every(day => validDay(day, lastDay))) {
    throw Error("El archivo contiene un día de estudio inválido en days.");
  }
  const practices = checkedPractices(data.practices);
  const plan = validatePlan(data.plan);
  const localRows = Object.entries(backupLocal).filter(([name]) => data[name] !== undefined)
    .map(([name, spec]) => ({ name, spec, rows: localBackupRows(data[name], spec, true) }));
  const stored = transaction(["cards", "exams", "settings"], "readwrite", tx => {
    const settings = tx.objectStore("settings");
    for (const day of days) putDay(tx, day);
    // Un borrador local nunca se sustituye: solo se añaden los que faltan.
    for (const [id, text] of Object.entries(drafts)) {
      if (!text.trim()) continue;
      const lookup = settings.get(`case:${id}`);
      lookup.onsuccess = () => {
        if (lookup.result === undefined) settings.put(text, `case:${id}`);
      };
    }
    for (const item of topics) {
      const key = guidedKey(item.id);
      const lookup = settings.get(key);
      lookup.onsuccess = () => {
        settings.put(lookup.result ? mergeGuided(lookup.result, item) : item, key);
      };
    }
    for (const [name, rows, merge] of [["cards", cards, mergeCard],
      ["exams", exams, (local, copy) => copy.date > local.date ? copy : local]]) {
      const store = tx.objectStore(name);
      for (const item of rows) {
        const read = store.get(item.id);
        read.onsuccess = () => {
          try {
            store.put(read.result ? merge(read.result, item) : item);
          } catch {
            tx.abort();
          }
        };
      }
    }
    if (cases.length) {
      const previous = settings.get("completedCases");
      previous.onsuccess = () => {
        const merged = { ...previous.result };
        const newer = cases.filter(([id, date]) => !Object.hasOwn(merged, id) || Math.abs(date) > Math.abs(merged[id]));
        settings.put({ ...merged, ...Object.fromEntries(newer) }, "completedCases");
      };
    }
  }, true);
  if (data.practices === undefined && data.plan === undefined && !localRows.length) return stored;
  // localStorage no entra en la transacción: si falla, se avisa y se puede reimportar.
  return stored.then(async () => {
    const result = {};
    if (data.practices !== undefined) {
      try {
        restorePractices(practices, await allCaseCompletions());
      } catch { result.practicesFailed = true; }
    }
    if (data.plan !== undefined) {
      try {
        restorePlan(plan);
      } catch { result.planFailed = true; }
    }
    for (const { name, spec, rows } of localRows) {
      try {
        restoreLocalBackup(spec, rows);
      } catch { result[`${name}Failed`] = true; }
    }
    return result;
  });
}

export async function migrateLegacy() {
  if (!await database) return 0;
  let doubts, old;
  try {
    doubts = JSON.parse(localStorage.getItem("dudas-b4") || "{}");
    old = JSON.parse(localStorage.getItem("academia.v2") || "{}");
  } catch {
    return 0;
  }
  return transaction(["cards", "settings"], "readwrite", (tx, set) => {
    const settings = tx.objectStore("settings");
    const done = settings.get("legacyMigrated");
    done.onsuccess = () => {
      if (done.result) return;
      const previous = old.resp ?? {};
      const ids = new Set([...Object.keys(doubts ?? {}).filter(id => doubts[id]), ...Object.keys(previous)]);
      const store = tx.objectStore("cards");
      for (const id of ids) {
        const read = store.get(id);
        read.onsuccess = () => {
          if (read.result) return;
          const attempts = Number([0, 1].includes(previous[id]));
          const hits = Number(previous[id] === 1);
          store.put({ ...empty(id, ""), attempts, hits, last: attempts ? Boolean(hits) : null, doubt: Boolean(doubts?.[id]) });
        };
      }
      settings.put(true, "legacyMigrated");
      set(ids.size);
    };
  });
}
