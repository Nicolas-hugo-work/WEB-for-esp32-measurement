import { lazy, Suspense, type ReactNode } from "react";
import { createBrowserRouter, Link, Navigate, type RouteObject } from "react-router";
import { RutaProtegida } from "./auth/RutaProtegida";
import { Ingresar, Recuperar, Registro, Restablecer } from "./auth/PaginasCuenta";
import { Layout } from "./components/Layout";
import { Cargando } from "./components/Estados";
import { modoDemo } from "./lib/env";
import { Panel } from "./features/medidores/Panel";
import { CentroAlertas } from "./features/alertas/CentroAlertas";
import { Asistente } from "./features/vinculacion/Asistente";
import { Mas } from "./features/ajustes/Mas";
import { Ajustes } from "./features/ajustes/Ajustes";
import { Catalogo } from "./features/catalogo/Catalogo";
import { Ubicaciones } from "./features/ubicaciones/Ubicaciones";
import { ConfigAlertas } from "./features/alertas/ConfigAlertas";

// El detalle y la página del proyecto cargan uPlot / SVG grandes: se bajan solo al abrirlas.
const Detalle = lazy(() => import("./features/medidores/Detalle"));
const Proyecto = lazy(() => import("./features/proyecto/Proyecto"));
const InicioDemo = lazy(() => import("./features/medidores/InicioDemo").then((m) => ({ default: m.InicioDemo })));
const conCarga = (n: ReactNode) => <Suspense fallback={<Cargando filas={2} alto="h-48" />}>{n}</Suspense>;
const alInicio = <Navigate to="/" replace />;

function NoEncontrado() {
  return (
    <div className="py-16 text-center">
      <p className="text-lg font-semibold">Esta página no existe</p>
      <Link to="/" className="mt-4 inline-block font-medium text-amber-700 underline dark:text-amber-400">
        Ir al inicio
      </Link>
    </div>
  );
}

/** Pantallas comunes a la web normal y al modo defensa. */
const comunes: RouteObject[] = [
  { path: "medidor/:id", element: conCarga(<Detalle />) },
  { path: "medidor/:id/alertas", element: <ConfigAlertas /> },
  { path: "alertas", element: <CentroAlertas /> },
  { path: "ajustes", element: <Ajustes /> },
  { path: "proyecto", element: conCarga(<Proyecto />) },
  { path: "*", element: <NoEncontrado /> },
];

/** Modo defensa: sin cuentas ni vinculación; "/" abre el dashboard del medidor. */
const rutasDemo: RouteObject[] = [
  ...["/ingresar", "/registro", "/recuperar", "/restablecer"].map((path) => ({ path, element: alInicio })),
  {
    element: <RutaProtegida />,
    children: [
      {
        element: <Layout />,
        children: [
          { index: true, element: conCarga(<InicioDemo />) },
          ...["agregar", "mas", "catalogo", "ubicaciones"].map((path) => ({ path, element: alInicio })),
          ...comunes,
        ],
      },
    ],
  },
];

const rutasNormales: RouteObject[] = [
  { path: "/ingresar", element: <Ingresar /> },
  { path: "/registro", element: <Registro /> },
  { path: "/recuperar", element: <Recuperar /> },
  { path: "/restablecer", element: <Restablecer /> },
  {
    element: <RutaProtegida />,
    children: [
      {
        element: <Layout />,
        children: [
          { index: true, element: <Panel /> },
          { path: "agregar", element: <Asistente /> },
          { path: "mas", element: <Mas /> },
          { path: "catalogo", element: <Catalogo /> },
          { path: "ubicaciones", element: <Ubicaciones /> },
          ...comunes,
        ],
      },
    ],
  },
];

export const router = createBrowserRouter(modoDemo ? rutasDemo : rutasNormales);
