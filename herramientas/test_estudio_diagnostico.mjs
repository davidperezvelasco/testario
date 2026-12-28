import assert from "node:assert/strict";
import test from "node:test";
import {
  DIAGNOSTICO_BLOQUES_MAX,
  DIAGNOSTICO_POR_BLOQUE,
  corregirDiagnostico,
  esClaveValida,
  prioridadesDiagnostico,
  seleccionarDiagnostico,
} from "../app/estudio-diagnostico.mjs";

function crearBancoCompleto() {
  const filas = [];
  for (let b = 1; b <= 4; b += 1) {
    for (let i = 1; i <= 8; i += 1) {
      filas.push({
        id: `b${b}-q${i}`,
        b,
        t: `b${b}-t0${((i - 1) % 3) + 1}`,
        o: ["A", "B", "C", "D"],
        c: (i - 1) % 4,
        x: i <= 6 ? `Explicación de b${b}-q${i}` : "",
        proof: i <= 4 ? "oficial" : "fuente",
        keyState: i <= 4 ? "definitiva" : "cotejada_fuente",
      });
    }
  }
  return filas;
}

test("esClaveValida: excluye claves propuestas, provisionales, anuladas, sin verificar y fuera de rango", () => {
  assert.equal(esClaveValida({ id: "ok1", b: 1, c: 2, o: ["a", "b", "c", "d"], keyState: "definitiva" }), true);
  assert.equal(esClaveValida({ id: "ok2", b: 1, c: 0, o: ["a", "b", "c", "d"], proof: "fuente", keyState: "cotejada_fuente" }), true);
  assert.equal(esClaveValida({ id: "ok3", b: 1, c: 1 }), true);

  for (const bad of [
    null,
    { id: "", b: 1, c: 0 },
    { id: "x1", b: 1, c: -1 },
    { id: "x2", b: 1, c: 4, o: ["a", "b", "c", "d"] },
    { id: "x3", b: 1, c: null },
    { id: "x4", b: 1, c: 1, keyState: "sin_verificar" },
    { id: "x5", b: 1, c: 1, keyState: "sin verificar" },
    { id: "x6", b: 1, c: 1, keyState: "propuesta" },
    { id: "x7", b: 1, c: 1, keyState: "provisional" },
    { id: "x8", b: 1, c: 1, keyState: "anulada" },
    { id: "x9", b: 1, c: 1, proof: "propuesta" },
    { id: "x10", b: 1, c: 1, outsideProgram: true },
    { id: "x11", b: 1, c: 1, anulada: true },
  ]) {
    assert.equal(esClaveValida(bad), false, JSON.stringify(bad));
  }
});

test("seleccionarDiagnostico: elige 20 preguntas distintas, 5 por bloque, con prioridad por explicación y semilla determinista", () => {
  const banco = crearBancoCompleto();
  const s1 = seleccionarDiagnostico(banco, { bloques: [1, 2, 3, 4], porBloque: 5, semilla: "semilla-a" });
  const s2 = seleccionarDiagnostico(banco, { bloques: [1, 2, 3, 4], porBloque: 5, semilla: "semilla-a" });
  const s3 = seleccionarDiagnostico(banco, { bloques: [1, 2, 3, 4], porBloque: 5, semilla: "semilla-b" });

  assert.equal(DIAGNOSTICO_POR_BLOQUE, 5);
  assert.equal(s1.seleccion.length, 20);
  assert.equal(new Set(s1.ids).size, 20);
  assert.equal(s1.faltantes, 0);
  assert.deepEqual(s1.porBloque, { 1: 5, 2: 5, 3: 5, 4: 5 });
  assert.deepEqual(s1.huecos, {});
  assert.deepEqual(s1.ids, s2.ids, "misma semilla debe dar exactamente el mismo orden e ids");

  // Con explicación y clave oficial/cotejada deben entrar antes que las que no tienen explicación (q7, q8).
  for (const q of s1.seleccion) {
    assert.ok(q.x.trim().length > 0, `no debería entrar sin explicación: ${q.id}`);
  }
  assert.notDeepEqual(s1.ids, s3.ids, "semillas distintas deben variar el desempate");
});

test("seleccionarDiagnostico: excluye claves inválidas, evita duplicados y documenta huecos sin inventar", () => {
  const filas = [
    { id: "b1-ok1", b: 1, t: "b1-t01", c: 0, o: ["A", "B", "C", "D"], x: "ok", keyState: "definitiva" },
    { id: "b1-ok1", b: 1, t: "b1-t01", c: 0, o: ["A", "B", "C", "D"], x: "dup", keyState: "definitiva" },
    { id: "b1-ok2", b: 1, t: "b1-t02", c: 1, o: ["A", "B", "C", "D"], x: "", keyState: "cotejada_fuente" },
    { id: "b1-bad1", b: 1, t: "b1-t01", c: 2, o: ["A", "B", "C", "D"], x: "sin verif", keyState: "sin_verificar" },
    { id: "b1-bad2", b: 1, t: "b1-t01", c: 2, o: ["A", "B", "C", "D"], x: "prop", keyState: "propuesta" },
    { id: "b2-ok1", b: 2, t: "b2-t01", c: 3, o: ["A", "B", "C", "D"], x: "ok", keyState: "definitiva" },
  ];
  const res = seleccionarDiagnostico(filas, { bloques: [1, 2, 3, 4], porBloque: 5, semilla: "huecos" });

  assert.equal(res.seleccion.length, 3);
  assert.equal(res.objetivo, 20);
  assert.equal(res.faltantes, 17);
  assert.deepEqual(res.porBloque, { 1: 2, 2: 1, 3: 0, 4: 0 });
  assert.deepEqual(res.huecos, { 1: 3, 2: 4, 3: 5, 4: 5 });
  assert.equal(res.excluidas, 3);
  assert.ok(!res.ids.includes("b1-bad1"));
  assert.ok(!res.ids.includes("b1-bad2"));
});

test("corregirDiagnostico: aciertos, errores, blancos, dobles y desglose por bloque y tema", () => {
  const banco = crearBancoCompleto();
  const { seleccion } = seleccionarDiagnostico(banco, { bloques: [1, 2, 3, 4], porBloque: 5, semilla: "corr" });
  const seleccionConDuplicado = [...seleccion, seleccion[0]];

  const respuestas = {};
  for (let i = 0; i < seleccion.length; i += 1) {
    const q = seleccion[i];
    if (q.b === 1) respuestas[q.id] = q.c; // 5 aciertos
    else if (q.b === 2) respuestas[q.id] = (q.c + 1) % 4; // 5 errores
    else if (q.b === 3) respuestas[q.id] = i % 2 === 0 ? null : undefined; // 5 blancos
    else respuestas[q.id] = i % 2 === 0 ? q.c : ""; // mezcla aciertos y blancos
  }

  const r = corregirDiagnostico(seleccionConDuplicado, respuestas);
  assert.equal(r.total, 20);
  assert.equal(r.duplicadosIgnorados, 1);
  assert.equal(r.aciertos + r.errores + r.blancos, 20);
  assert.deepEqual(r.porBloque["1"], { bloque: "1", aciertos: 5, errores: 0, blancos: 0, total: 5 });
  assert.deepEqual(r.porBloque["2"], { bloque: "2", aciertos: 0, errores: 5, blancos: 0, total: 5 });
  assert.deepEqual(r.porBloque["3"], { bloque: "3", aciertos: 0, errores: 0, blancos: 5, total: 5 });
  assert.equal(r.porBloque["4"].total, 5);
  assert.equal(r.penalizacion, 0);
  assert.equal(r.notaOrientativa, Math.round((r.aciertos / 20) * 1000) / 100);
  assert.equal(Object.values(r.porTema).reduce((sum, item) => sum + item.total, 0), 20);

  // Con respuestas como array posicional y penalización opcional.
  const arr = seleccion.map(q => q.c);
  const rArr = corregirDiagnostico(seleccion, arr, { penalizacion: 1 / 3 });
  assert.equal(rArr.aciertos, 20);
  assert.equal(rArr.notaOrientativa, 10);
});

test("prioridadesDiagnostico: ordena por errores+blancos desc, desempata por número de bloque y limita a 3", () => {
  const seleccion = [];
  for (let b = 1; b <= 4; b += 1) {
    for (let i = 1; i <= 5; i += 1) {
      seleccion.push({ id: `b${b}-${i}`, b, t: `b${b}-t0${i}`, c: 0, o: ["A", "B", "C", "D"], keyState: "definitiva" });
    }
  }
  const filasPorId = new Map(seleccion.map(q => [q.id, q]));

  // Bloque 1: 2 errores + 1 blanco = 3 lagunas
  // Bloque 2: 1 error = 1 laguna
  // Bloque 3: 3 blancos = 3 lagunas (empata con bloque 1 -> gana bloque 1 por número)
  // Bloque 4: 4 errores = 4 lagunas (1º)
  const respuestas = {};
  for (const q of seleccion) respuestas[q.id] = q.c;
  respuestas["b1-1"] = 1;
  respuestas["b1-2"] = 2;
  respuestas["b1-3"] = null;
  respuestas["b2-1"] = 1;
  respuestas["b3-1"] = null;
  respuestas["b3-2"] = null;
  respuestas["b3-3"] = null;
  respuestas["b4-1"] = 1;
  respuestas["b4-2"] = 1;
  respuestas["b4-3"] = 1;
  respuestas["b4-4"] = 1;

  const resultado = corregirDiagnostico(seleccion, respuestas);
  const prio = prioridadesDiagnostico(resultado, filasPorId);

  assert.equal(prio.modo, "refuerzo");
  assert.equal(prio.sinLagunas, false);
  assert.equal(prio.totalLagunas, 11);
  assert.equal(prio.bloques.length, DIAGNOSTICO_BLOQUES_MAX);
  assert.deepEqual(prio.bloques.map(b => b.bloque), ["4", "1", "3"]);
  assert.deepEqual(prio.bloques[0].temas, ["b4-t01", "b4-t02", "b4-t03", "b4-t04"]);
  assert.match(prio.bloques[0].motivo, /4 errores/);
  assert.match(prio.bloques[2].motivo, /3 blancos/);
});

test("prioridadesDiagnostico: con 20 aciertos devuelve ampliación y ningún bloque crítico", () => {
  const seleccion = [];
  for (let b = 1; b <= 4; b += 1) {
    for (let i = 1; i <= 5; i += 1) {
      seleccion.push({ id: `b${b}-${i}`, b, t: `b${b}-t0${i}`, c: 0, o: ["A", "B", "C", "D"], keyState: "definitiva" });
    }
  }
  const respuestas = Object.fromEntries(seleccion.map(q => [q.id, q.c]));
  const resultado = corregirDiagnostico(seleccion, respuestas);
  const prio = prioridadesDiagnostico(resultado);

  assert.equal(resultado.aciertos, 20);
  assert.equal(prio.modo, "ampliacion");
  assert.equal(prio.sinLagunas, true);
  assert.equal(prio.totalLagunas, 0);
  assert.deepEqual(prio.bloques, []);
  assert.match(prio.mensaje, /ampliaci[oó]n/i);
});
