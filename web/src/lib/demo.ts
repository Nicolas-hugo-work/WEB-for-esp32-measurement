/** Credenciales de la cuenta de demostración (modo «defensa de proyecto»). */
export interface CredencialesDemo {
  email: string;
  password: string;
}

/**
 * Modo defensa: si el build trae VITE_DEMO_EMAIL y VITE_DEMO_PASSWORD, la web inicia
 * sesión sola con esa cuenta y abre directo el dashboard. Sin ambas, es la web normal.
 */
export function credencialesDemo(vars: Record<string, string | undefined>): CredencialesDemo | null {
  const email = vars.VITE_DEMO_EMAIL?.trim();
  const password = vars.VITE_DEMO_PASSWORD;
  return email && password ? { email, password } : null;
}

/** En modo demo solo cuenta la sesión de la cuenta demo: nunca una de otro usuario guardada en el navegador. */
export function esSesionDeLaDemo(emailSesion: string | undefined, demo: CredencialesDemo | null): boolean {
  return demo === null || emailSesion === demo.email;
}

const instante = (fecha: string | null) => (fecha ? new Date(fecha).getTime() : -Infinity);

/** El medidor que muestra la defensa: el de conexión más reciente (los que nunca se conectaron, al final). */
export function medidorDeLaDemo<T extends { ultima_conexion: string | null }>(medidores: readonly T[]): T | null {
  return [...medidores].sort((a, b) => instante(b.ultima_conexion) - instante(a.ultima_conexion))[0] ?? null;
}
