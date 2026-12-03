// Funciones puras del ensayo «reposo vs. jugando» (scripts/ensayo-carga.mjs).

const r3 = (n) => Math.round(n * 1000) / 1000;

/** Promedio, mínimo, máximo y desvío estándar (poblacional) de las corrientes de una etapa. */
export function resumir(etapa, corrientes) {
  if (corrientes.length === 0) throw new Error(`«${etapa}»: sin lecturas. ¿El ESP32 está en línea?`);
  const n = corrientes.length;
  const promedio = corrientes.reduce((s, a) => s + a, 0) / n;
  const varianza = corrientes.reduce((s, a) => s + (a - promedio) ** 2, 0) / n;
  return {
    etapa,
    promedioA: r3(promedio),
    minimoA: r3(Math.min(...corrientes)),
    maximoA: r3(Math.max(...corrientes)),
    desvioA: r3(Math.sqrt(varianza)),
    muestras: n,
  };
}

/** Contenido de web/src/features/proyecto/ensayo.ts con los resultados. */
export function generarEnsayoTs(filas, fecha, vueltas) {
  const datos = JSON.stringify({ fecha, vueltas, filas }, null, 2);
  return `// Archivo generado por scripts/ensayo-carga.mjs (npm run ensayo). No editar a mano.
// Ensayo sin instrumentos: el mismo cargador medido sin carga, en reposo y jugando.

export interface FilaEnsayo {
  etapa: string;
  promedioA: number;
  minimoA: number;
  maximoA: number;
  desvioA: number;
  muestras: number;
}

export interface Ensayo {
  fecha: string | null;
  vueltas: number;
  filas: FilaEnsayo[];
}

export const ENSAYO: Ensayo = ${datos};
`;
}
