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
