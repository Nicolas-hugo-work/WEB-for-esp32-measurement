/** Voltaje de la red supuesto (no se mide) para estimar la potencia aparente (decisión P15). */
export const VOLTAJE_RED = 220;
/** Si no llega nada en este tiempo, el medidor está "sin conexión" (envía cada 3 s). */
export const SEGUNDOS_EN_LINEA = 60;
/** Tarifa orientativa si el usuario no configuró la suya (Bs por kWh). */
export const TARIFA_POR_DEFECTO = 0.8;

/** Potencia aparente estimada (VA). */
export const va = (corrienteA: number) => corrienteA * VOLTAJE_RED;

/** Misma fórmula que evaluar_sobreconsumo() en la base de datos. */
export function umbralEfectivo(
  umbralCorrienteA: number | null,
  corrienteNominalA: number | null,
  margenPct: number,
): number | null {
  if (umbralCorrienteA != null) return Number(umbralCorrienteA);
  if (corrienteNominalA == null) return null;
  return Math.round(Number(corrienteNominalA) * (1 + margenPct / 100) * 1000) / 1000;
}

export type EstadoConexion = "en_linea" | "sin_conexion" | "nunca" | "desvinculado";

export const ETIQUETA_ESTADO = {
  en_linea: "En línea",
  sin_conexion: "Sin conexión",
  nunca: "Esperando primera conexión",
  desvinculado: "Desvinculado",
} satisfies Record<EstadoConexion, string>;

export function estadoConexion(
  ultimaConexion: string | null,
  activo: boolean,
  ahora: number = Date.now(),
): EstadoConexion {
  if (!activo) return "desvinculado";
  if (!ultimaConexion) return "nunca";
  return ahora - new Date(ultimaConexion).getTime() <= SEGUNDOS_EN_LINEA * 1000 ? "en_linea" : "sin_conexion";
}

/**
 * Factor de potencia supuesto. El medidor solo mide corriente: la potencia real P = V·I·FP no se mide.
 * 0,95 corresponde a un cargador con PFC como el Acer A17-230P1A de la demo (una plancha es FP 1).
 */
export const FP_ESTIMADO = 0.95;

/** Potencia real estimada (W) = VA × FP supuesto. */
export const w = (corrienteA: number) => va(corrienteA) * FP_ESTIMADO;

/**
 * Energía aparente (kVAh) de un tramo agregado: cada muestra es 1 segundo de corriente promedio × 220 V.
 * Es lo que realmente se deduce de la medición.
 */
export const kvah = (corrientePromA: number, muestras: number) =>
  (Number(corrientePromA) * VOLTAJE_RED * muestras) / 3600 / 1000;

/** Energía real estimada (kWh) = kVAh × FP supuesto; es la que cobra la factura. */
export const kwh = (corrientePromA: number, muestras: number) => kvah(corrientePromA, muestras) * FP_ESTIMADO;

export const costoBs = (kwhTotal: number, tarifa: number) => kwhTotal * tarifa;

const nf = (d: number) => new Intl.NumberFormat("es-BO", { minimumFractionDigits: d, maximumFractionDigits: d });
export const fmtA = (a: number) => `${nf(a < 10 ? 2 : 1).format(a)} A`;
export const fmtVA = (a: number) => `${nf(0).format(va(a))} VA`;
export const fmtW = (a: number) => `${nf(0).format(w(a))} W`;
/** Por debajo de 0,1 kWh se muestra en Wh para que no parezca "cero". */
export const fmtKwh = (k: number) =>
  k > 0 && k < 0.1 ? `${nf(k * 1000 < 10 ? 1 : 0).format(k * 1000)} Wh` : `${nf(k < 10 ? 2 : 1).format(k)} kWh`;
export const fmtBs = (b: number) => (b > 0 && b < 0.005 ? "< Bs 0,01" : `Bs ${nf(2).format(b)}`);
export const fmtNum = (n: number, d = 2) => nf(d).format(n);
