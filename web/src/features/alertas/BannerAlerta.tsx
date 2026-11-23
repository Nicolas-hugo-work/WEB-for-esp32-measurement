import { Link } from "react-router";
import { Boton } from "../../components/ui";
import { IcoAviso } from "../../components/Iconos";
import { alertaReciente } from "../../lib/alertas";
import { fmtA } from "../../lib/electrica";
import { haceCuanto } from "../../lib/fechas";
import { useAhora } from "../../lib/hooks";
import { nombreDeAlerta, useAlertas, useMarcarLeida } from "./api";

/** Aviso fijo arriba de la pantalla mientras haya una alerta de sobreconsumo reciente sin leer. */
export function BannerAlerta() {
  const ahora = useAhora(10_000);
  const alertas = useAlertas(true);
  const marcar = useMarcarLeida();
  const alerta = alertas.data?.pages[0]?.find((a) => alertaReciente(a.fecha_hora, ahora));
  if (!alerta) return null;

  return (
    <div
      role="alert"
      className="mb-4 flex items-start gap-3 rounded-2xl bg-red-600 p-4 text-white shadow-lg ring-1 ring-red-700"
    >
      <IcoAviso className="mt-0.5 size-6 shrink-0" />
      <div className="min-w-0 flex-1">
        <p className="font-bold">Sobreconsumo en «{nombreDeAlerta(alerta)}»</p>
        <p className="text-sm text-red-50 tabular-nums">
          {fmtA(Number(alerta.corriente_a))} (límite {fmtA(Number(alerta.umbral_a))}) · {haceCuanto(alerta.fecha_hora, ahora)}
        </p>
        <Link to="/alertas" className="text-xs text-red-100 underline">Ver todas las alertas</Link>
      </div>
      <Boton
        variante="secundario"
        className="min-h-9 shrink-0 px-3"
        cargando={marcar.isPending}
        onClick={() => marcar.mutate(alerta.id_alerta)}
      >
        Entendido
      </Boton>
    </div>
  );
}
