import { useEffect, useRef } from "react";
import { Boton, Spinner, cx } from "../../components/ui";
import { IcoAviso, IcoCheck } from "../../components/Iconos";
import { useAviso } from "../../components/avisos";
import { useAhora } from "../../lib/hooks";
import { estadoRecalibracion, mensajeRecalibracion, type EstadoRecalibracion } from "../../lib/recalibracion";
import { useEstadoCalibracion } from "./api";

export interface PedidoRecalibracion {
  solicitadoEn: number;
  calibracionAntes: string | null;
}

const FINALES: EstadoRecalibracion[] = ["ok", "fallo", "sin_respuesta"];

/** Progreso de «Recalibrar cero»: enviando → calibrando → resultado (con aviso al terminar). */
export function ProgresoRecalibracion({ idMedidor, pedido, onCerrar }: {
  idMedidor: number;
  pedido: PedidoRecalibracion;
  onCerrar: () => void;
}) {
  const ahora = useAhora(1_000);
  const avisar = useAviso();
  const avisado = useRef(false);
  const datos = useEstadoCalibracion(idMedidor, true).data;
  const estado = estadoRecalibracion({
    solicitadoEn: pedido.solicitadoEn,
    ahora,
    pendiente: datos?.recalibrar_solicitado ?? true,
    calibracionAntes: pedido.calibracionAntes,
    calibracionAhora: datos?.calibracion_en ?? pedido.calibracionAntes,
    calibracionOk: datos?.calibracion_ok ?? null,
  });
  const ruido = datos?.calibracion_ruido_a != null ? Number(datos.calibracion_ruido_a) : null;
  const mensaje = mensajeRecalibracion(estado, datos?.calibracion_motivo ?? null, ruido);
  const terminado = FINALES.includes(estado);

  useEffect(() => {
    if (!terminado || avisado.current) return;
    avisado.current = true;
    avisar(mensaje, estado === "ok" ? "ok" : "error");
  }, [terminado, estado, mensaje, avisar]);

  return (
    <div
      role="status"
      aria-live="polite"
      className={cx(
        "flex items-start gap-3 rounded-2xl p-4 text-sm ring-1",
        estado === "ok" && "bg-emerald-50 text-emerald-900 ring-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-200 dark:ring-emerald-900",
        (estado === "fallo" || estado === "sin_respuesta") && "bg-red-50 text-red-900 ring-red-200 dark:bg-red-950/40 dark:text-red-200 dark:ring-red-900",
        !terminado && "bg-sky-50 text-sky-900 ring-sky-200 dark:bg-sky-950/40 dark:text-sky-200 dark:ring-sky-900",
      )}
    >
      <span className="mt-0.5 shrink-0">
        {estado === "ok" ? <IcoCheck className="size-5" /> : terminado ? <IcoAviso className="size-5" /> : <Spinner className="size-5" />}
      </span>
      <div className="min-w-0 flex-1">
        <p className="font-semibold">
          {{ enviando: "Recalibrando…", calibrando: "Calibrando…", ok: "Recalibración exitosa", fallo: "Recalibración fallida", sin_respuesta: "Sin respuesta" }[estado]}
        </p>
        <p>{mensaje}</p>
      </div>
      {terminado && (
        <Boton variante="fantasma" className="min-h-8 shrink-0 px-2 text-xs" onClick={onCerrar}>
          Cerrar
        </Boton>
      )}
    </div>
  );
}
