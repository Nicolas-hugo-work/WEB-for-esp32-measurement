import { Cargando, EstadoError, EstadoVacio } from "../../components/Estados";
import { medidorDeLaDemo } from "../../lib/demo";
import Detalle from "./Detalle";
import { useMedidores } from "./api";

/** Modo defensa: la portada es directamente el dashboard del medidor de la demostración. */
export function InicioDemo() {
  const medidores = useMedidores();
  if (medidores.isPending) return <Cargando filas={3} alto="h-40" />;
  if (medidores.isError) return <EstadoError error={medidores.error} onReintentar={() => medidores.refetch()} />;
  const medidor = medidorDeLaDemo(medidores.data);
  if (!medidor) {
    return (
      <EstadoVacio
        titulo="Todavía no hay un medidor de demostración"
        texto="En la PC del proyecto ejecuta «npm run preparar-demo» con la MAC del ESP32 y sube el firmware."
      />
    );
  }
  return <Detalle idMedidor={medidor.id_medidor} />;
}
