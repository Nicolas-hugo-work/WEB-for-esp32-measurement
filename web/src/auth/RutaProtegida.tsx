import { Navigate, Outlet, useLocation } from "react-router";
import { Spinner } from "../components/ui";
import { EstadoError } from "../components/Estados";
import { modoDemo } from "../lib/env";
import { useAuth } from "./contexto";

/** Solo mejora la experiencia: la seguridad real la pone RLS en la base de datos. */
export function RutaProtegida() {
  const { sesion, cargando, errorDemo, reintentarDemo } = useAuth();
  const ubicacion = useLocation();
  if (modoDemo && errorDemo && !sesion) {
    return (
      <div className="mx-auto grid min-h-dvh max-w-sm place-items-center px-4">
        <EstadoError error={errorDemo} onReintentar={reintentarDemo} />
      </div>
    );
  }
  if (cargando || (modoDemo && !sesion)) {
    return (
      <div className="grid min-h-dvh place-items-center text-amber-500" aria-label="Conectando">
        <div className="flex flex-col items-center gap-3">
          <Spinner className="size-8" />
          {modoDemo && <p className="text-sm text-slate-500 dark:text-slate-400">Conectando…</p>}
        </div>
      </div>
    );
  }
  if (!sesion) return <Navigate to="/ingresar" replace state={{ desde: ubicacion.pathname + ubicacion.search }} />;
  return <Outlet />;
}
