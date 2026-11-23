import { createContext, useContext } from "react";
import type { Session } from "@supabase/supabase-js";

export interface EstadoAuth {
  sesion: Session | null;
  cargando: boolean;
  /** true si se entró con el enlace de "recuperar contraseña". */
  recuperando: boolean;
  /** Modo defensa: error del inicio de sesión automático (null si no hubo). */
  errorDemo: unknown;
  /** Modo defensa: vuelve a intentar el inicio de sesión automático. */
  reintentarDemo: () => void;
}

export const CtxAuth = createContext<EstadoAuth>({
  sesion: null,
  cargando: true,
  recuperando: false,
  errorDemo: null,
  reintentarDemo: () => {},
});
export const useAuth = () => useContext(CtxAuth);

/** Usuario actual (solo dentro de rutas protegidas). */
export function useUsuario() {
  const { sesion } = useAuth();
  if (!sesion) throw new Error("useUsuario fuera de una ruta protegida");
  return sesion.user;
}
