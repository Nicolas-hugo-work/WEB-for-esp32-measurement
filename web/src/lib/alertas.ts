/** Una alerta sin leer se destaca en pantalla durante este tiempo. */
export const MINUTOS_ALERTA_RECIENTE = 30;

/** ¿La alerta ocurrió hace menos de MINUTOS_ALERTA_RECIENTE? (Una fecha futura cuenta como reciente.) */
export function alertaReciente(fecha: string, ahora: number = Date.now()): boolean {
  return ahora - new Date(fecha).getTime() <= MINUTOS_ALERTA_RECIENTE * 60_000;
}
