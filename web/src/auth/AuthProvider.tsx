import { useCallback, useEffect, useState, type ReactNode } from "react";
import type { Session } from "@supabase/supabase-js";
import { supabase } from "../lib/supabase";
import { env } from "../lib/env";
import { esSesionDeLaDemo } from "../lib/demo";
import { CtxAuth } from "./contexto";

/** Modo defensa: ¿hay que (re)iniciar sesión con la cuenta de demostración? */
const necesitaLoginDemo = (s: Session | null) => env.demo !== null && !esSesionDeLaDemo(s?.user.email, env.demo);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [sesion, setSesion] = useState<Session | null>(null);
  const [cargando, setCargando] = useState(true);
  const [recuperando, setRecuperando] = useState(false);
  const [errorDemo, setErrorDemo] = useState<unknown>(null);

  const loginDemo = useCallback(async () => {
    if (!env.demo) return;
    setErrorDemo(null);
    setCargando(true);
    const { error } = await supabase.auth.signInWithPassword(env.demo);
    if (error) {
      setErrorDemo(error);
      setCargando(false);
    }
    // Si sale bien, onAuthStateChange actualiza la sesión y apaga "cargando".
  }, []);

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => {
      setSesion(data.session);
      if (necesitaLoginDemo(data.session)) loginDemo();
      else setCargando(false);
    });
    const { data } = supabase.auth.onAuthStateChange((evento, s) => {
      setSesion(s);
      if (s) setCargando(false);
      if (evento === "PASSWORD_RECOVERY") setRecuperando(true);
      if (evento === "SIGNED_OUT") setRecuperando(false);
      // Modo defensa: si la sesión se pierde (p. ej. falla la renovación del token), se vuelve a entrar.
      // Fuera del callback: llamar a supabase dentro de él puede bloquearse.
      if (evento === "SIGNED_OUT" && necesitaLoginDemo(s)) setTimeout(loginDemo, 0);
    });
    return () => data.subscription.unsubscribe();
  }, [loginDemo]);

  // Una sesión de otro usuario guardada en el navegador nunca se usa en modo defensa.
  const sesionVisible = necesitaLoginDemo(sesion) ? null : sesion;
  return (
    <CtxAuth.Provider value={{ sesion: sesionVisible, cargando, recuperando, errorDemo, reintentarDemo: loginDemo }}>
      {children}
    </CtxAuth.Provider>
  );
}
