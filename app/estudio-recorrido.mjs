// Las descargas anteriores podían compartir studyKey aunque cambiasen el
// código o la respuesta. Comprobar una vez por fila, también en los sorteos.
const checkedKeys = new WeakMap();
export function questionKey(q) {
  if (!q.studyKey || !q.o) return q.studyKey || q.id;
  if (!Number.isInteger(q.c) || !q.o[q.c]) return q.id;
  if (!checkedKeys.has(q)) {
    const model = /^tai-li-2024-modelo-[ab]$/.test(q.exam);
    const text = value => {
      let clean = value.trim().normalize();
      if (!model) return clean;
      // Igual que study_text: el modelo A perdió el punto inicial de .NET.
      if (q.e === "¿Qué es .NET MAUI?" && clean.startsWith("NET MAUI es un marco ")) clean = "." + clean;
      return clean.replace(/\s+/g, "").replace(/\.$/, "");
    };
    checkedKeys.set(q, JSON.stringify([q.studyKey, text(q.e), q.o.map(text).sort(),
      q.context || "", q.code || "", text(q.o[q.c])]));
  }
  return checkedKeys.get(q);
}

export function pendingQuestions(selection, bank, cards) {
  const seen = new Set(bank.filter(question => cards.get(question.id)?.attempts > 0).map(questionKey));
  return selection.filter(question => !seen.has(questionKey(question)));
}

export function questionCoverage(rows, topicFor, sectionFor) {
  const counts = { total: rows.length, pdf: 0, linked: 0, suggested: 0 };
  for (const question of rows) {
    const topic = topicFor(question);
    if (!topic) continue;
    counts.pdf++;
    const section = sectionFor(question, topic);
    if (!section) continue;
    if (question.pdfSection && section.heading === question.pdfSection) counts.linked++;
    else counts.suggested++;
  }
  return counts;
}

// Última respuesta a cada pregunta; las equivalentes (studyKey) cuentan juntas.
export function answeredAt(bank, cards) {
  const answered = new Map();
  for (const question of bank) {
    const card = cards.get(question.id), key = questionKey(question);
    if (card?.attempts > 0) answered.set(key, Math.max(answered.get(key) ?? 0, card.updated ?? 0));
  }
  return answered;
}

// «Oficiales recientes»: primero las oficiales sin responder, por año y sorteadas
// dentro de cada uno; agotadas, las que hace más que se contestaron. Las no
// oficiales no entran: la tanda sale más corta antes que rellenarse con ellas.
export function officialSample(rows, bank, cards, count, random = Math.random) {
  const answered = answeredAt(bank, cards);
  const ranked = rows.filter(question => question.proof === "oficial").map(question => ({ question,
    key: questionKey(question), draw: random(), seen: Number(answered.has(questionKey(question))) }));
  const old = row => Number(row.question.vigencia === "historica");
  ranked.sort((a, b) => old(a) - old(b) || a.seen - b.seen ||
    (a.seen ? answered.get(a.key) - answered.get(b.key) : (b.question.year || 0) - (a.question.year || 0)) ||
    a.draw - b.draw);
  const picked = new Map();
  for (const row of ranked) {
    if (picked.size >= count) break;
    if (!picked.has(row.key)) picked.set(row.key, row);
  }
  const chosen = [...picked.values()];
  return { rows: chosen.map(row => row.question), repeated: chosen.filter(row => row.seen).length };
}

// Hoja impresa: cada enunciado compartido sale una vez, antes de su primera
// pregunta (índices en intro). Si sus preguntas no van seguidas, cada una
// remite a él (refs).
export function printContexts(rows) {
  const groups = new Map();
  rows.forEach((question, i) => {
    const text = question.context?.trim();
    if (!text) return;
    if (!groups.has(text)) groups.set(text, []);
    groups.get(text).push(i);
  });
  const intro = new Map(), refs = new Map();
  let scattered = 0;
  for (const [text, at] of groups) {
    const numbers = at.map(i => i + 1);
    let title = at.length === 1 ? `Enunciado para la pregunta ${numbers[0]}` :
      `Enunciado para las preguntas ${numbers[0]} a ${numbers.at(-1)}`;
    if (at.at(-1) - at[0] !== at.length - 1) {
      const label = ++scattered;
      title = `Enunciado ${label}, para las preguntas ${numbers.slice(0, -1).join(", ")} y ${numbers.at(-1)}`;
      for (const i of at) refs.set(i, `Ver enunciado ${label}`);
    }
    intro.set(at[0], { title, text });
  }
  return { intro, refs };
}

// Respuestas, consultas y valoraciones van por posición: al insertar, mover o
// quitar preguntas tienen que seguir a la suya por ID. Si la actual se ha
// quitado, la posición pasa a la siguiente que quede.
export function realign({ ids, index, answers, consulted, ratings }, rows) {
  const places = new Map(rows.map((question, i) => [question.id, i]));
  const follow = values => Object.fromEntries(Object.entries(values ?? {})
    .filter(([i]) => places.has(ids[i])).map(([i, value]) => [places.get(ids[i]), value]));
  const earlier = ids.slice(0, index).filter(id => places.has(id)).length;
  return { questions: rows, index: places.get(ids[index]) ?? Math.max(0, Math.min(earlier, rows.length - 1)),
    answers: follow(answers), consulted: follow(consulted), ratings: follow(ratings) };
}

// Un supuesto se retoma en el orden de la edición actual. Solo las respuestas
// heredadas de otro ID necesitan traducir el número de opción.
export function realignCase(saved, questions) {
  const old = saved?.questionIds;
  if (!Array.isArray(old) || !old.length) return null;
  const current = new Set(questions.map(q => q.id));
  const aliases = new Map(questions.filter(q => q.previousId && !old.includes(q.id)).map(q => [q.previousId, q]));
  const answers = { ...saved.answers };
  const ids = old.map((id, i) => {
    const q = !current.has(id) && aliases.get(id);
    if (!q) return id;
    if (Number.isInteger(answers[i])) answers[i] = q.previousChoices?.[answers[i]] ?? answers[i];
    return q.id;
  });
  const kept = ids.filter(id => current.has(id));
  if (!kept.length) return null;
  // Si se retiró la actual, buscar la siguiente superviviente aun si cambió el orden.
  const next = ids.slice(saved.index).find(id => current.has(id)) ?? kept.at(-1);
  return { ...saved, ...realign({ ...saved, ids, index: ids.indexOf(next), answers }, questions),
    questionIds: questions.map(q => q.id) };
}

// El número de opción solo vale para la edición en que se respondió: junto a
// cada respuesta se guarda una huella (FNV-1a) del enunciado y del texto elegido.
function fingerprint(text) {
  let hash = 0x811c9dc5;
  for (const char of String(text ?? "").replace(/\s+/g, " ").trim()) {
    hash = Math.imul(hash ^ char.codePointAt(0), 0x01000193);
  }
  return (hash >>> 0).toString(36);
}

export function answerPrints(questions, answers) {
  const prints = {};
  questions.forEach((question, i) => {
    const option = question?.o?.[answers?.[i]];
    if (typeof option === "string") prints[question.id] = [fingerprint(question.e), fingerprint(option)];
  });
  return prints;
}

// Si las opciones solo cambian de orden, la respuesta sigue a su texto; si
// cambia el enunciado o el texto elegido, queda en blanco. Sin huella, como estaba.
export function reconcileAnswers({ questions, answers, prints }) {
  const next = { ...answers };
  let changed = 0;
  questions.forEach((question, i) => {
    const mark = prints?.[question.id];
    if (!mark || !Number.isInteger(next[i])) return;
    const chosen = option => fingerprint(option) === mark[1];
    const same = fingerprint(question.e) === mark[0];
    if (same && chosen(question.o?.[next[i]])) return;
    const moved = same ? (question.o ?? []).findIndex(chosen) : -1;
    if (moved >= 0) next[i] = moved;
    else {
      delete next[i];
      changed++;
    }
  });
  return { answers: next, changed };
}

// De un simulacro entregado solo se guardan IDs, respuestas y bloques: los
// textos salen del banco al abrir la corrección.
export function examSheet({ questions, answers }) {
  return { ids: questions.map(question => question.id), answers: { ...answers },
    blocks: [...new Set(questions.map(question => question.b).filter(Boolean))] };
}

export function examRecord({ ids, answers }, bank) {
  const byId = new Map(bank.map(question => [question.id, question]));
  const rows = ids.map(id => byId.get(id)).filter(Boolean);
  return { questions: rows, answers: realign({ ids, index: 0, answers }, rows).answers, missing: ids.length - rows.length };
}

// Media de las primeras partes TAI recientes (bloques I a IV, sobre 80).
export const TAI_QUOTA = { b1: 21, b2: 13, b3: 24, b4: 22 };
// GSI: reparto de sus primeros ejercicios libres recientes (sobre 100).
export const GSI_QUOTA = { b1: 19, b2: 34, b3: 25, b4: 22 };
// Soporte CyL: materias comunes y específicas (exámenes de 2022 y 2026, sobre 80).
export const CYL_QUOTA = { comun: 16, especifico: 64 };
export const cylGroup = question => question.t?.includes("-comun-") ? "comun" : "especifico";

function mixed(items, random) {
  const copy = [...items];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

// Sorteo con reparto por grupo (`groupOf`; por defecto, el bloque) en proporción
// a `weights` (restos mayores). Lo que no dé un grupo (nombrado en `short`) lo
// completan los demás. Primero salen las no respondidas y después las que hace más que se contestaron (`answered`,
// de answeredAt); `repeated` cuenta las ya respondidas. La normativa derogada
// solo entra cuando no queda otra.
export function quotaSample(rows, count, weights, random = Math.random, answered = new Map(),
  groupOf = question => question.b) {
  const blocks = Object.keys(weights);
  const total = blocks.reduce((sum, block) => sum + weights[block], 0);
  const exact = blocks.map(block => count * weights[block] / total);
  const quotas = exact.map(Math.floor);
  blocks.map((_, i) => i).sort((a, b) => (exact[b] - quotas[b]) - (exact[a] - quotas[a]) || a - b)
    .slice(0, count - quotas.reduce((sum, n) => sum + n, 0)).forEach(i => quotas[i]++);
  const last = question => answered.get(questionKey(question)) ?? -1;
  const old = question => Number(question.vigencia === "historica");
  const pool = mixed(rows, random).sort((a, b) => old(a) - old(b) || last(a) - last(b)), seen = new Set(), picked = [];
  const take = (matches, limit) => {
    let taken = 0;
    for (const question of pool) {
      if (taken >= limit) break;
      const key = questionKey(question);
      if (seen.has(key) || !matches(question)) continue;
      seen.add(key);
      picked.push(question);
      taken++;
    }
    return taken;
  };
  const short = blocks.filter((block, i) => take(question => groupOf(question) === block, quotas[i]) < quotas[i]);
  take(() => true, count - picked.length);
  return { rows: mixed(picked, random), short,
    repeated: picked.filter(question => answered.has(questionKey(question))).length };
}

// El índice publicado puede no traer `program` en la convocatoria: se deduce del id.
const eventPrograms = [[/^tai-/, "tai-2026"], [/^cyl-soporte-/, "cyl-soporte-2026"], [/^gsi-/, "gsi-2026"]];
const eventProgram = event => event.program ?? eventPrograms.find(([pattern]) => pattern.test(event.id))?.[1];

// GSI sale en la misma resolución que TAI (BOE-A-2026-24839, base 4.6 y anexo IX)
// y el índice publicado aún no la trae. En cuanto la traiga, manda el índice.
const GSI_EVENT = {
  id: "gsi-age-2026", title: "GSI AGE · Ingreso libre", places: 400,
  start: "2026-11-27", end: "2026-12-29", examDate: null,
  format: "Primer ejercicio: hasta 100 preguntas, 100 min, −⅓ por fallo.",
  notice: "https://www.boe.es/diario_boe/txt.php?id=BOE-A-2026-24839", noticeLabel: "Convocatoria en el BOE",
  apply: "https://ips.redsara.es/IPSC/secure/buscarConvocatorias", applyLabel: "Inscribirse en IPS",
};

// Detrás de TAI, con la que comparte plazo.
export function withGsiEvent(events = []) {
  if (events.some(event => eventProgram(event) === "gsi-2026")) return events;
  // Sin toSpliced: falta en navegadores que aún abren la web (Safari 15, Chrome < 110).
  const at = events.findIndex(event => eventProgram(event) === "tai-2026") + 1;
  return [...events.slice(0, at), GSI_EVENT, ...events.slice(at)];
}

// Inscripción abierta de la oposición activa que cierra en `days` días o menos.
// Las fechas son días civiles de Madrid («AAAA-MM-DD»).
export function closingSoon(events, program, today, days = 10) {
  for (const event of events ?? []) {
    const own = eventProgram(event);
    if (own !== program || !(today >= event.start)) continue;
    const left = Math.round((Date.parse(event.end) - Date.parse(today)) / 86_400_000);
    if (left >= 0 && left <= days) return { event, left };
  }
  return null;
}

// Días seguidos de estudio («AAAA-MM-DD»); si hoy aún no se ha estudiado, cuenta desde ayer.
export function studyStreak(days, today) {
  const done = new Set(days);
  const date = new Date(`${today}T12:00:00Z`);
  const key = () => date.toISOString().slice(0, 10);
  if (!done.has(key())) date.setUTCDate(date.getUTCDate() - 1);
  let streak = 0;
  for (; done.has(key()); date.setUTCDate(date.getUTCDate() - 1)) streak++;
  return streak;
}
