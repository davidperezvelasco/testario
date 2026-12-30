import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import {
  DIAGNOSTICO_BLOQUES,
  DIAGNOSTICO_MINIMO,
  DIAGNOSTICO_TOTAL,
  avanceDiagnostico,
  crearDiagnostico,
  dejarEnBlancoDiagnostico,
  diagnosticoIntroHtml,
  diagnosticoNoDisponibleHtml,
  diagnosticoPreguntaHtml,
  diagnosticoResultadoHtml,
  finalizarDiagnostico,
  moverDiagnostico,
  prepararDiagnostico,
  responderDiagnostico,
  semillaDiagnostico,
} from "../app/estudio-diagnostico.mjs";

const leer = async ruta => (await readFile(new URL(`../app/${ruta}`, import.meta.url), "utf8")).replaceAll("\r\n", "\n");
const esc = v => String(v ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const ayudas = { esc, inline: esc, bloque: b => `Bloque ${String(b).slice(1)}`, tema: t => `Tema ${t}` };

function banco(porBloque = 8) {
  const filas = [];
  for (const b of DIAGNOSTICO_BLOQUES) {
    for (let i = 1; i <= porBloque; i += 1) {
      filas.push({ id: `${b}-q${i}`, b, t: `${b}-t0${((i - 1) % 3) + 1}`, e: `Enunciado ${b}-${i} <&>`, o: ["A", "B", "C", "D"].map(x => `Opción ${x}`),
        c: (i - 1) % 4, x: `Explicación ${b}-${i}`, keyState: "definitiva", proof: "oficial" });
    }
  }
  return filas;
}
const nuevo = (opciones = {}) => crearDiagnostico(prepararDiagnostico(banco(opciones.porBloque ?? 8), { semilla: semillaDiagnostico("2026-12-29", opciones.intento ?? 1) }));

test("diagnóstico: 20 preguntas distintas, 5 por bloque y semilla estable por día e intento", () => {
  const a = nuevo(), b = nuevo(), c = nuevo({ intento: 2 });
  assert.equal(a.preguntas.length, DIAGNOSTICO_TOTAL);
  assert.equal(new Set(a.preguntas.map(q => q.id)).size, 20);
  for (const bloque of DIAGNOSTICO_BLOQUES) assert.equal(a.preguntas.filter(q => q.b === bloque).length, 5);
  assert.deepEqual(a.preguntas.map(q => q.id), b.preguntas.map(q => q.id), "misma semilla, misma selección");
  assert.notDeepEqual(a.preguntas.map(q => q.id), c.preguntas.map(q => q.id), "repetir cambia la semilla");
  assert.equal(semillaDiagnostico("2026-12-29", 3), "diagnostico-2026-12-29-3");
});

test("intro, pregunta y resultado tienen un solo encabezado principal", () => {
  const plan = prepararDiagnostico(banco());
  const d = crearDiagnostico(plan);
  const pregunta = diagnosticoPreguntaHtml(d, ayudas);
  assert.match(pregunta, /<h1 id="diag-q"[^>]*tabindex="-1">/);
  finalizarDiagnostico(d);
  for (const html of [diagnosticoIntroHtml(plan, ayudas), pregunta, diagnosticoResultadoHtml(d, ayudas)]) {
    assert.equal([...html.matchAll(/<h1\b/g)].length, 1);
  }
});

test("diagnóstico: material insuficiente avisa, desactiva «Empezar» y no rompe la intro", () => {
  const vacio = prepararDiagnostico([], {});
  assert.equal(vacio.disponible, false);
  const html = diagnosticoIntroHtml(vacio, ayudas);
  assert.match(html, /No hay preguntas suficientes/);
  assert.match(html, /id="diag-start" disabled/);
  // Pocas preguntas por bloque: reducido pero disponible, con el hueco por bloque.
  const poco = prepararDiagnostico(banco(3), {});
  assert.equal(poco.total, 12);
  assert.ok(poco.total >= DIAGNOSTICO_MINIMO && poco.disponible && poco.reducido);
  const reducido = diagnosticoIntroHtml(poco, ayudas);
  assert.match(reducido, /Diagnóstico reducido: hay 12 de 20/);
  assert.match(reducido, /Bloque 1: faltan 2/);
  assert.match(diagnosticoIntroHtml(poco, ayudas), /se guarda tu último resultado en este dispositivo y las falladas o en blanco pasan a Repaso como dudas, sin contar intentos/);
  assert.doesNotMatch(reducido, /id="diag-start" disabled/);
  assert.match(diagnosticoIntroHtml({ ...poco, parcial: true }, ayudas), /solo se usan las preguntas de tus descargas/);
  // Se asoma a menos del mínimo: no es un diagnóstico fiable.
  assert.equal(prepararDiagnostico(banco(1), {}).disponible, false);
});

test("diagnóstico: programa distinto de TAI se indica y no inventa preguntas", () => {
  const html = diagnosticoNoDisponibleHtml("Soporte informático · Castilla y León", ayudas);
  assert.match(html, /solo está disponible para TAI 2026/);
  assert.match(html, /Soporte informático · Castilla y León/);
  assert.match(html, /id="diag-use-tai"/);
  assert.doesNotMatch(html, /data-choice/);
});

test("pregunta: posición «n / 20», opciones accesibles y sin revelar la clave", () => {
  const d = nuevo();
  let html = diagnosticoPreguntaHtml(d, ayudas);
  assert.match(html, /id="diag-pos"[^>]*aria-live="polite">1 \/ 20</);
  assert.equal((html.match(/data-choice="/g) ?? []).length, 4);
  assert.match(html, /role="group" aria-labelledby="diag-q"/);
  assert.match(html, /<progress[^>]*max="20" value="0"/);
  assert.match(html, /id="diag-prev" disabled/);
  assert.match(html, /id="diag-next"/);
  assert.doesNotMatch(html, /id="diag-finish"[^-]/, "la primera pregunta no muestra «Finalizar»");
  assert.doesNotMatch(html, /correct|wrong|Explicación/i, "no hay corrección ni explicación durante la prueba");
  assert.match(html, /Enunciado [^<]*&lt;&amp;&gt;/, "el enunciado va escapado");
  // Responder marca la opción, sin decir si acierta.
  responderDiagnostico(d, 0, d.preguntas[0].c);
  html = diagnosticoPreguntaHtml(d, ayudas);
  assert.match(html, new RegExp(`class="option selected" data-choice="${d.preguntas[0].c}" aria-pressed="true"`));
  assert.doesNotMatch(html, /correct|wrong/);
  assert.match(html, /respondida/);
  assert.match(html, />Dejar en blanco</);
});

test("pregunta: elegir de nuevo la misma opción la deja en blanco; saltar y mover respetan los límites", () => {
  const d = nuevo();
  responderDiagnostico(d, 0, 1);
  responderDiagnostico(d, 0, 1);
  assert.equal(avanceDiagnostico(d).respondidas, 0);
  responderDiagnostico(d, 0, 2);
  responderDiagnostico(d, 0, 9);
  assert.equal(avanceDiagnostico(d).respondidas, 0, "una opción inexistente no cuenta");
  responderDiagnostico(d, 0, 2);
  dejarEnBlancoDiagnostico(d, 0);
  assert.equal(avanceDiagnostico(d).respondidas, 0);
  moverDiagnostico(d, -5);
  assert.equal(d.indice, 0);
  moverDiagnostico(d, 999);
  assert.equal(d.indice, 19);
  const ultima = diagnosticoPreguntaHtml(d, ayudas);
  assert.match(ultima, />20 \/ 20</);
  assert.match(ultima, /id="diag-finish">Finalizar</);
  assert.doesNotMatch(ultima, /id="diag-next"/);
  for (let i = 0; i < 20; i += 1) responderDiagnostico(d, i, 0);
  assert.equal(avanceDiagnostico(d).completo, true);
  assert.match(diagnosticoPreguntaHtml(d, ayudas), /id="diag-finish">Ver resultado</);
  moverDiagnostico(d, 3);
  assert.match(diagnosticoPreguntaHtml(d, ayudas), /id="diag-finish-early">Ver resultado</);
});

test("resultado: aciertos, errores y blancos, desglose por bloque y hasta 3 prioridades", () => {
  const d = nuevo();
  // b1: 5 aciertos; b2: 3 errores + 2 blancos; b3: 4 errores; b4: 2 aciertos y 3 blancos.
  const porBloque = Object.fromEntries(DIAGNOSTICO_BLOQUES.map(b => [b, d.preguntas.filter(q => q.b === b)]));
  porBloque.b1.forEach(q => responderDiagnostico(d, d.preguntas.indexOf(q), q.c));
  porBloque.b2.slice(0, 3).forEach(q => responderDiagnostico(d, d.preguntas.indexOf(q), (q.c + 1) % 4));
  porBloque.b3.slice(0, 4).forEach(q => responderDiagnostico(d, d.preguntas.indexOf(q), (q.c + 1) % 4));
  porBloque.b4.slice(0, 2).forEach(q => responderDiagnostico(d, d.preguntas.indexOf(q), q.c));
  const fin = finalizarDiagnostico(d);
  assert.equal(d.fase, "resultado");
  assert.equal(fin.resultado.aciertos, 7);
  assert.equal(fin.resultado.errores, 7);
  assert.equal(fin.resultado.blancos, 6);
  assert.equal(fin.prioridades.modo, "refuerzo");
  assert.ok(fin.prioridades.bloques.length <= 3);
  // Terminado, ya no se pueden cambiar respuestas.
  responderDiagnostico(d, 0, 3);
  assert.equal(finalizarDiagnostico(d).resultado.aciertos, 7);

  const html = diagnosticoResultadoHtml(d, ayudas);
  assert.match(html, /<strong>7 aciertos<\/strong> de 20 · 7 errores · 6 en blanco \(35 % de aciertos\)/);
  for (const n of [1, 2, 3, 4]) assert.match(html, new RegExp(`<th scope="row">Bloque ${n}</th>`));
  assert.match(html, /<th scope="row">Bloque 1<\/th><td>5<\/td><td>0<\/td><td>0<\/td><td>5<\/td>/);
  assert.match(html, /<th scope="row">Bloque 3<\/th><td>0<\/td><td>4<\/td><td>1<\/td><td>5<\/td>/);
  assert.equal((html.match(/data-diag-bloque="/g) ?? []).length, 3, "tres prioridades");
  assert.doesNotMatch(html, /data-diag-bloque="b1"/, "b1 no tiene lagunas");
  assert.match(html, /data-diag-tema="b\d-t0\d"/);
  assert.match(html, /id="diag-repeat"/);
  assert.match(html, /data-go="home"/);
  assert.doesNotMatch(html, /Resultado guardado el/, "recién terminado no se presenta como guardado");
  // La corrección completa solo está tras terminar y dentro de un desplegable.
  assert.match(html, /<details class="diag-detalle"><summary>Ver respuestas y correcciones/);
  assert.match(html, /Tu respuesta: [A-D—] · Correcta: [A-D]/);
  assert.match(html, /Explicación b\d-\d/);
});

test("resultado: sin lagunas propone ampliación y sin material reducido se avisa", () => {
  const d = nuevo();
  d.preguntas.forEach((q, i) => responderDiagnostico(d, i, q.c));
  finalizarDiagnostico(d);
  const html = diagnosticoResultadoHtml(d, ayudas);
  assert.match(html, /<strong>20 aciertos<\/strong> de 20/);
  assert.match(html, /Siguiente paso/);
  assert.match(html, /Sin lagunas detectadas/);
  assert.doesNotMatch(html, /data-diag-bloque/);
  const poco = crearDiagnostico(prepararDiagnostico(banco(3), {}));
  finalizarDiagnostico(poco);
  assert.match(diagnosticoResultadoHtml(poco, ayudas), /Diagnóstico reducido: faltaban 8 preguntas/);
});

test("resultado: todo en blanco cuenta 20 blancos y prioriza los tres primeros bloques", () => {
  const d = nuevo();
  const fin = finalizarDiagnostico(d);
  assert.deepEqual([fin.resultado.aciertos, fin.resultado.errores, fin.resultado.blancos], [0, 0, 20]);
  assert.equal(fin.prioridades.bloques.length, 3);
  assert.deepEqual(fin.prioridades.bloques.map(b => b.bloque), ["b1", "b2", "b3"]);
});

test("estudio.mjs: ruta, accesos en Inicio y Tests, sin tocar sesiones guardadas", async () => {
  const [app, sw] = await Promise.all([leer("estudio.mjs"), leer("estudio-sw.mjs")]);
  assert.match(app, /from "\.\/estudio-diagnostico\.mjs"/);
  assert.match(app, /diagnostico: "Diagnóstico inicial"/);
  assert.match(app, /downloads: downloadsView, diagnostico \};/);
  assert.match(app, /diagnostico: \["downloads", "pdfTopics"\]/);
  // CTA literal, en Inicio solo para TAI sin historial y siempre accesible desde Tests.
  assert.equal((app.match(/Hacer diagnóstico inicial \((?:20|\$\{DIAGNOSTICO_TOTAL\}) preguntas\)/g) ?? []).length, 2);
  assert.equal(DIAGNOSTICO_TOTAL, 20);
  assert.match(app, /libraryChoice\.program === "tai-2026" && sinHistorial && !planHasHistory/);
  assert.match(app, /\$\{feature\}\$\{diagCta\}\$\{accesosTiles\}/);
  assert.match(app, /id="study-diagnostico" data-go="diagnostico"/);
  // En curso se descarta al salir; no escribe prácticas, sesiones ni intentos. Solo al terminar guarda el
  // último resultado (módulo propio, no localStorage directo) y marca dudas en Repaso (markDoubts: sin intentos).
  assert.match(app, /if \(activeView === "diagnostico" && view !== "diagnostico"\) diag = null;/);
  const bloque = app.slice(app.indexOf("/* Diagnóstico inicial de TAI"), app.indexOf("const pages = { home"));
  assert.ok(bloque.length > 1500);
  assert.doesNotMatch(bloque, /savePractice|storeExam|progress\.(?!markDoubts)|localStorage|clearSavedPractice|rate\(/);
  // Sin hash propio: hashDeVista("diagnostico") no existe, la URL y ?programa= no cambian.
  assert.doesNotMatch(await leer("estudio-rutas.mjs"), /diagnostico/);
  assert.match(sw, /"estudio-diagnostico\.mjs"/);
  assert.match(sw, /opofuente-estudio-shell-v80/);
  const py = await readFile(new URL("./empaquetar_estudio.py", import.meta.url), "utf8");
  assert.match(py, /"estudio-diagnostico\.mjs"/);
  const css = await leer("estudio-practica.css");
  assert.match(css, /\.of \.diag-nav/);
});

test("importar copia: planFailed muestra un aviso claro y persistente en Mi progreso", async () => {
  const fuente = await leer("estudio.mjs");
  const desde = fuente.indexOf("const planFailedText"), hasta = fuente.indexOf("// Tandas importadas cuyo material");
  assert.ok(desde > 0 && hasta > desde);
  const insertados = [];
  const vista = { insertAdjacentHTML: (donde, html) => insertados.push([donde, html]) };
  const eliminado = [];
  const ctx = { activeView: "progress", main: { querySelector: s => (s === ".of-extras" ? vista : null) },
    get: id => ({ remove: () => eliminado.push(id) }), esc };
  const api = new Function(...Object.keys(ctx), `${fuente.slice(desde, hasta)}\nreturn { importMessage, showPlanFailed };`)(...Object.values(ctx));
  assert.equal(api.importMessage({}), "Progreso importado.");
  assert.equal(api.importMessage(undefined), "Progreso importado.");
  const plan = api.importMessage({ planFailed: true });
  assert.match(plan, /^Progreso importado\. Los ajustes del plan \(fecha de examen y objetivo diario\) no se pudieron restaurar/);
  assert.match(api.importMessage({ practicesFailed: true, planFailed: true }), /faltan tandas a medias.*ajustes del plan/);
  assert.doesNotMatch(api.importMessage({ practicesFailed: true }), /ajustes del plan/);
  assert.match(api.importMessage({ microFailed: true }), /micro-sesiones de «Para ti»/);
  assert.match(api.importMessage({ diagnosticoFailed: true }), /últimos diagnósticos/);
  assert.match(api.importMessage({ microFailed: true, diagnosticoFailed: true }), /micro-sesiones.*ni los últimos diagnósticos/);
  api.showPlanFailed();
  assert.equal(insertados.length, 1);
  assert.equal(insertados[0][0], "afterbegin");
  assert.match(insertados[0][1], /id="import-plan-failed" role="alert"/);
  assert.match(insertados[0][1], /se importó, pero los ajustes del plan/);
  assert.deepEqual(eliminado, ["import-plan-failed"]);
  // Fuera de Mi progreso solo queda el aviso flotante.
  const otra = new Function("activeView", "main", "get", "esc", `${fuente.slice(desde, hasta)}\nreturn showPlanFailed;`)("home", ctx.main, ctx.get, esc);
  assert.doesNotThrow(otra);
  assert.equal(insertados.length, 1);
  assert.match(fuente, /if \(outcome\?\.planFailed\) showPlanFailed\(\);/);
  assert.match(fuente, /notify\(message, outcome\?\.planFailed \|\| outcome\?\.microFailed \|\| outcome\?\.diagnosticoFailed \? 15000 : undefined\)/);
});
