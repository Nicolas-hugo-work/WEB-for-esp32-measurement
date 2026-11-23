import { fmtNum } from "./electrica";

/** Tiempo máximo para que el ESP32 recoja el pedido, calibre e informe el resultado. */
export const SEGUNDOS_SIN_RESPUESTA = 45;

export type EstadoRecalibracion = "enviando" | "calibrando" | "ok" | "fallo" | "sin_respuesta";

export interface DatosRecalibracion {
  /** Cuándo se tocó «Recalibrar» (reloj del navegador). */
  solicitadoEn: number;
  ahora: number;
  /** El pedido sigue esperando que el ESP32 lo recoja. */
  pendiente: boolean;
  /** calibracion_en del medidor al pedir y ahora: si cambió, llegó un resultado nuevo. */
  calibracionAntes: string | null;
  calibracionAhora: string | null;
  calibracionOk: boolean | null;
}

/**
 * Progreso de «Recalibrar cero». Se compara calibracion_en antes y después (hora del
 * servidor), así un reloj del navegador desfasado no confunde un resultado viejo con uno nuevo.
 */
export function estadoRecalibracion(d: DatosRecalibracion): EstadoRecalibracion {
  const llegoResultado = d.calibracionAhora !== null && d.calibracionAhora !== d.calibracionAntes;
  if (llegoResultado) return d.calibracionOk ? "ok" : "fallo";
  if (d.ahora - d.solicitadoEn > SEGUNDOS_SIN_RESPUESTA * 1000) return "sin_respuesta";
  return d.pendiente ? "enviando" : "calibrando";
}

const MOTIVOS_FALLO: Record<string, string> = {
  ruido_alto: "Había corriente en el cable: ¿el aparato estaba encendido? Apágalo y vuelve a intentar.",
  cableado: "La señal del sensor no es válida. Revisa el cableado del sensor y del divisor.",
};

/** Texto para el usuario según el estado de «Recalibrar cero». */
export function mensajeRecalibracion(estado: EstadoRecalibracion, motivo: string | null, ruidoA: number | null): string {
  switch (estado) {
    case "enviando":
      return "Enviando el pedido al medidor (lo recibe en su próximo envío)…";
    case "calibrando":
      return "El medidor está calibrando el cero. No enciendas el aparato.";
    case "ok":
      return `Cero calibrado.${ruidoA != null ? ` Ruido medido: ${fmtNum(ruidoA, 3)} A.` : ""}`;
    case "fallo":
      return `La calibración falló. ${(motivo && MOTIVOS_FALLO[motivo]) ?? "Vuelve a intentar con el aparato apagado."}`;
    case "sin_respuesta":
      return "El medidor no respondió a tiempo. Revisa que esté «En línea» y vuelve a intentar.";
  }
}
