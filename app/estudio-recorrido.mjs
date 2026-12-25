export const questionKey = question => question.studyKey || question.id;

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

// «Oficiales recientes»: primero las oficiales sin responder, por año y sorteadas
// dentro de cada uno; agotadas, las que hace más que se contestaron. Las no
// oficiales solo completan una selección que no llega con las oficiales.
export function officialSample(rows, bank, cards, count, random = Math.random) {
  const answered = new Map();
  for (const question of bank) {
    const card = cards.get(question.id), key = questionKey(question);
    if (card?.attempts > 0) answered.set(key, Math.max(answered.get(key) ?? 0, card.updated ?? 0));
  }
  const ranked = rows.map(question => ({ question, key: questionKey(question), draw: random(),
    unofficial: Number(question.proof !== "oficial"), seen: Number(answered.has(questionKey(question))) }));
  ranked.sort((a, b) => a.unofficial - b.unofficial || a.seen - b.seen ||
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
