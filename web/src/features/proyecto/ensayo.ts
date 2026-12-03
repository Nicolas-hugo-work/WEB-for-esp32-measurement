// Archivo generado por scripts/ensayo-carga.mjs (npm run ensayo). No editar a mano.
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

export const ENSAYO: Ensayo = {
  "fecha": "2026-12-03T03:37:00.000Z",
  "vueltas": 7,
  "filas": [
    {
      "etapa": "Sin carga",
      "promedioA": 0,
      "minimoA": 0,
      "maximoA": 0,
      "desvioA": 0,
      "muestras": 60
    },
    {
      "etapa": "Plancha (alerta)",
      "promedioA": 5.76,
      "minimoA": 5.612,
      "maximoA": 5.784,
      "desvioA": 0.038,
      "muestras": 21
    }
  ]
};
