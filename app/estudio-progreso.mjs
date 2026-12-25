import { createEmptyCard, fsrs, Rating } from "./vendor/ts-fsrs.mjs";
import { answerGuided, guidedSummary, validGuidedStudy } from "./estudio-tema.mjs";

export { Rating };
// Sin pasos de minutos: un acierto no vuelve a Repaso el mismo día.
const scheduler = fsrs({ enable_fuzz: false, enable_short_term: false });
const database = new Promise((resolve, reject) => {
  const request = indexedDB.open("opofuente-estudio", 1);
  request.onupgradeneeded = () => {
    request.result.createObjectStore("cards", { keyPath: "id" });
    request.result.createObjectStore("exams", { keyPath: "id" });
    request.result.createObjectStore("settings");
  };
  request.onerror = () => reject(request.error);
  request.onsuccess = () => resolve(request.result);
  request.onblocked = () => reject(Error("Cierra otras pestañas de Testario y recarga."));
});

function transaction(names, mode, run) {
  return database.then(db => new Promise((resolve, reject) => {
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
  }));
}

function read(store, method, key) {
  return transaction(store, "readonly", (tx, set) => {
    const request = tx.objectStore(store)[method](...(key === undefined ? [] : [key]));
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
export const allStudyDays = () => read("settings", "getAll", IDBKeyRange.bound("day:", "day:\uffff"));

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
export const allGuidedStudies = () => read("settings", "getAll", IDBKeyRange.bound("guided:", "guided:\uffff"));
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
  if (persistAsked) return;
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
  if (p.keyState === "sin_verificar") return;
  holdTab();
  const date = Date.now();
  ownReviews.set(p.id, date);
  saveReviews({ ...heldReviews(), [p.id]: { block: p.b, correct, date, tab: tabId, ...(assisted && { assisted: true }) } });
}

export function dropReviewAnswer(id) {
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
const validCaseId = id => /^[a-z0-9._-]+$/i.test(id);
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

export async function exportProgress() {
  const [cards, exams, cases, guided, drafts, days] = await Promise.all(
    [allCards(), allExams(), allCaseCompletions(), allGuidedStudies(), allCaseDrafts(), allStudyDays()]);
  return { format: "opofuente", version: 1, cards, exams, cases, guided, drafts, days };
}

function validDate(value) {
  if (value instanceof Date) return Number.isFinite(+value);
  if (typeof value !== "string" || !Number.isFinite(Date.parse(value))) return false;
  // Date.parse normaliza el 30 de febrero al mes siguiente.
  return !/^\d{4}-\d{2}-\d{2}/.test(value) || validDay(value.slice(0, 10));
}

function checkTime(value, field, signed = false) {
  if (!Number.isFinite(value) || (!signed && value < 0) || !Number.isFinite(+new Date(value))) {
    throw Error(`El archivo contiene un registro de progreso inválido. Revisa la fecha de ${field}.`);
  }
  return true;
}

function validDay(day) {
  if (typeof day !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(day)) return false;
  const date = new Date(day);
  return Number.isFinite(+date) && date.toISOString().slice(0, 10) === day;
}

// La hoja de un simulacro es opcional (las copias antiguas no la traen), pero
// si viene, cada respuesta tiene que caer en una pregunta de la lista.
function validExamSheet({ ids, answers, blocks }) {
  if (ids === undefined && answers === undefined && blocks === undefined) return true;
  const text = value => typeof value === "string" && value.length > 0;
  return Array.isArray(ids) && ids.length > 0 && ids.every(text) &&
    Boolean(answers) && typeof answers === "object" && !Array.isArray(answers) &&
    Object.entries(answers).every(([index, choice]) => /^(0|[1-9]\d*)$/.test(index) && Number(index) < ids.length &&
      Number.isInteger(choice) && choice >= 0 && choice < 10) &&
    (blocks === undefined || (Array.isArray(blocks) && blocks.every(text)));
}

function validatedCard(row) {
  if (!row || typeof row.id !== "string" || !row.id || typeof row.block !== "string" ||
      !Number.isInteger(row.attempts) || !Number.isInteger(row.hits) || row.hits < 0 || row.hits > row.attempts ||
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
  if (row.card !== undefined) {
    const card = row.card;
    const fields = ["stability", "difficulty", "elapsed_days", "scheduled_days", "reps", "lapses", "learning_steps"];
    if (!card || ![0, 1, 2, 3].includes(card.state) || fields.some(key => !Number.isFinite(card[key]) || card[key] < 0)) {
      throw Error("El archivo contiene una ficha de repaso inválida.");
    }
    for (const key of ["due", "last_review"]) {
      if (key === "last_review" && card[key] == null) continue;
      if (!validDate(card[key])) throw Error(`La fecha de cards.card.${key} no es válida.`);
    }
    return { ...row, card: { ...card, due: new Date(card.due), last_review: card.last_review ? new Date(card.last_review) : undefined } };
  }
  return row;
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
  const active = {};
  for (const [key, run] of [...Object.entries(local.active), ...Object.entries(copy.active)]) {
    if (!history.has(run.id)) active[key] = Object.hasOwn(active, key) ? keptRun(active[key], run) : run;
  }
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
  if (data?.format !== "opofuente" || data.version !== 1 || !Array.isArray(data.cards) || !Array.isArray(data.exams)) {
    throw Error("Elige un archivo de progreso exportado por Testario.");
  }
  const cards = data.cards.map(validatedCard);
  const exams = data.exams.map(row => {
    if (!row || typeof row.id !== "string" || typeof row.title !== "string" ||
        ["correct", "wrong", "blank", "score", "denom"].some(key => !Number.isFinite(row[key])) ||
        ![0, 2, 3, 4].includes(row.denom) || !validExamSheet(row)) throw Error("El archivo contiene un simulacro inválido.");
    checkTime(row.date, "exams.date");
    return row;
  });
  const cases = Object.entries(data.cases ?? {});
  for (const [id, date] of cases) {
    if (!validCaseId(id)) throw Error("El archivo contiene un supuesto inválido.");
    checkTime(date, "cases", true); // Una fecha negativa desmarca el supuesto.
  }
  const guided = data.guided ?? [];
  if (!Array.isArray(guided) || !guided.every(row => validGuidedStudy(row, { time: checkTime }))) {
    throw Error("El archivo contiene un progreso de tema no válido.");
  }
  // Las copias antiguas no traen borradores.
  const drafts = data.drafts ?? {};
  if (typeof drafts !== "object" || Array.isArray(drafts) ||
      Object.entries(drafts).some(([id, text]) => !validCaseId(id) || !validDraft(text))) {
    throw Error("El archivo contiene un borrador de supuesto inválido.");
  }
  // Las copias antiguas no traen días: se deducen de sus fechas.
  const days = data.days ?? knownDays(cards, exams, guided);
  if (!Array.isArray(days) || !days.every(validDay)) {
    throw Error("El archivo contiene un día de estudio inválido en days.");
  }
  return transaction(["cards", "exams", "settings"], "readwrite", tx => {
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
    for (const item of guided) {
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
  });
}

export async function migrateLegacy() {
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
