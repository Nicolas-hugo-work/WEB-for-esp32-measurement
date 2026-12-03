// Pruebas de las funciones puras del ensayo «reposo vs. jugando» (`node --test scripts/`).
import { test } from "node:test";
import assert from "node:assert/strict";
import { generarEnsayoTs, resumir } from "./ensayo.mjs";

test("resumir calcula promedio, extremos y desvío estándar", () => {
  const r = resumir("Reposo", [1, 2, 3, 4]);
  assert.equal(r.etapa, "Reposo");
  assert.equal(r.muestras, 4);
  assert.equal(r.promedioA, 2.5);
  assert.equal(r.minimoA, 1);
  assert.equal(r.maximoA, 4);
  assert.equal(r.desvioA, 1.118); // desvío poblacional, redondeado a 3 decimales
});

test("resumir sin lecturas falla con un mensaje claro", () => {
  assert.throws(() => resumir("Jugando", []), /sin lecturas/i);
});

test("generarEnsayoTs escribe un módulo con los datos", () => {
  const ts = generarEnsayoTs([resumir("Sin carga", [0, 0])], "2026-12-02T12:00:00.000Z", 7);
  assert.match(ts, /export const ENSAYO: Ensayo = \{/);
  assert.match(ts, /"fecha": "2026-12-02T12:00:00.000Z"/);
  assert.match(ts, /"vueltas": 7/);
  assert.match(ts, /"etapa": "Sin carga"/);
});
