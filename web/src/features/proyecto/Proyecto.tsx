import type { ReactNode } from "react";
import { Encabezado, Tarjeta } from "../../components/ui";
import { FALLAS, MINUTOS_FALLA_ACTIVA } from "../../lib/fallas";
import { estadoConexion, ETIQUETA_ESTADO, fmtA, fmtNum, fmtVA, FP_ESTIMADO, SEGUNDOS_EN_LINEA, umbralEfectivo, VOLTAJE_RED } from "../../lib/electrica";
import { ENSAYO } from "./ensayo";
import { medidorDeLaDemo } from "../../lib/demo";
import { haceCuanto } from "../../lib/fechas";
import { useAhora } from "../../lib/hooks";
import { nombreMedidor, useMedidores } from "../medidores/api";

/** Etapas de la señal, de la red eléctrica a la pantalla. */
const ETAPAS: { titulo: string; detalle: string }[] = [
  { titulo: "Aparato + sensor SCT-013", detalle: "Transformador de corriente no invasivo (50 A → 1 V). El cable pasa por la pinza sin cortarlo." },
  { titulo: "Acondicionamiento", detalle: "Divisor resistivo + capacitor: centra la señal alterna en ~1,65 V para que el ADC lea la onda completa." },
  { titulo: "ESP32 (ADC, GPIO34)", detalle: "1000 muestras en 0,5 s → valor eficaz (RMS) restando el ruido calibrado. Una lectura por segundo; la OLED la muestra." },
  { titulo: "WiFi + HTTPS", detalle: "Cada 3 s envía un lote de lecturas a la función «ingest» con su clave de dispositivo." },
  { titulo: "Supabase (PostgreSQL)", detalle: "Guarda las lecturas, resume por hora, evalúa el sobreconsumo y crea las alertas. Cada usuario solo ve lo suyo (RLS)." },
  { titulo: "Página web", detalle: "Dashboard en vivo, histórico, costo en Bs, alertas en pantalla y notificaciones push." },
];

const FORMULAS: { nombre: string; formula: string; explicacion: ReactNode }[] = [
  {
    nombre: "Corriente eficaz",
    formula: "I_rms = √(σ²_medida − σ²_ruido) × 50 / N",
    explicacion: "σ² es la varianza de las 1000 muestras en voltios. 50 A/V es la relación del sensor y N las vueltas del cable en la pinza (en el firmware, N = 7: rango de unos 7 A).",
  },
  {
    nombre: "Potencia aparente",
    formula: `S = I_rms × ${VOLTAJE_RED} V   [VA]`,
    explicacion: "Es lo que se deduce de la medición, con la tensión nominal de Bolivia (no se mide el voltaje).",
  },
  {
    nombre: "Potencia real estimada",
    formula: `P = S × FP = S × ${fmtNum(FP_ESTIMADO)}   [W]`,
    explicacion: `El factor de potencia no se mide: se supone ${fmtNum(FP_ESTIMADO)}, típico de un cargador con corrección (PFC). Una plancha es resistiva (FP 1).`,
  },
  {
    nombre: "Energía",
    formula: `E = Σ I_rms · ${VOLTAJE_RED} V · ${fmtNum(FP_ESTIMADO)} · 1 s / 3,6·10⁶   [kWh]`,
    explicacion: "Cada lectura vale un segundo. Se suma por hora en la base de datos y por día en la web.",
  },
  {
    nombre: "Costo estimado",
    formula: "Costo = E × tarifa   [Bs]",
    explicacion: "Tarifa plana orientativa en Bs/kWh (Ajustes). La factura real es escalonada y suma cargos fijos.",
  },
  {
    nombre: "Alerta de sobreconsumo",
    formula: "I_rms > I_nominal × (1 + margen)  durante  T segundos",
    explicacion: "I_nominal = P_nominal / V del catálogo. Margen y T se configuran por aparato; como máximo un aviso por minuto.",
  },
];

const HARDWARE = [
  "ESP32 DevKit (WiFi, ADC de 12 bits)",
  "Sensor de corriente SCT-013-050 (50 A / 1 V)",
  "Divisor resistivo de 2 resistencias iguales + capacitor de desacople",
  "Pantalla OLED SSD1306 128×64 por I²C (SDA = GPIO21, SCL = GPIO22)",
  "Entrada analógica del sensor en GPIO34 (ADC1)",
];

const TECNOLOGIAS = [
  ["Firmware", "C++ / Arduino (ESP32), lotes por HTTPS, calibración guardada en NVS"],
  ["Backend", "Supabase: PostgreSQL, seguridad por filas (RLS), Edge Functions (Deno), pg_cron"],
  ["Web", "React + Vite + TypeScript, TanStack Query, gráficos uPlot, Tailwind; PWA con service worker"],
  ["Publicación", "Vercel (web) y Supabase (base de datos y funciones) en la nube"],
];

export default function Proyecto() {
  return (
    <>
      <Encabezado titulo="El proyecto" />
      <div className="space-y-6">
        <Tarjeta>
          <h2 className="text-lg font-bold">Medidor de consumo eléctrico con ESP32</h2>
          <p className="mt-2 text-sm leading-relaxed text-slate-600 dark:text-slate-300">
            Mide la corriente de un aparato sin intervenir la instalación, calcula su consumo y su costo, y avisa cuando consume
            más de lo normal. Los datos viajan a la nube y se consultan desde cualquier celular o computadora.
          </p>
        </Tarjeta>

        <EstadoSistema />

        <section aria-labelledby="flujo">
          <h2 id="flujo" className="mb-3 font-semibold">Recorrido de la señal</h2>
          <ol className="space-y-0">
            {ETAPAS.map((e, i) => (
              <li key={e.titulo} className="flex gap-3">
                <div className="flex flex-col items-center">
                  <span className="grid size-8 shrink-0 place-items-center rounded-full bg-amber-500 text-sm font-bold text-slate-950">
                    {i + 1}
                  </span>
                  {i < ETAPAS.length - 1 && <span aria-hidden className="w-0.5 flex-1 bg-slate-300 dark:bg-slate-700" />}
                </div>
                <div className="pb-5">
                  <p className="font-medium">{e.titulo}</p>
                  <p className="text-sm text-slate-600 dark:text-slate-300">{e.detalle}</p>
                </div>
              </li>
            ))}
          </ol>
        </section>

        <section aria-labelledby="formulas">
          <h2 id="formulas" className="mb-3 font-semibold">Cálculos</h2>
          <div className="space-y-3">
            {FORMULAS.map((f) => (
              <Tarjeta key={f.nombre}>
                <p className="text-sm font-medium text-slate-500 dark:text-slate-400">{f.nombre}</p>
                <p className="my-2 overflow-x-auto rounded-lg bg-slate-100 px-3 py-2 font-mono text-sm whitespace-nowrap dark:bg-slate-800">
                  {f.formula}
                </p>
                <p className="text-sm text-slate-600 dark:text-slate-300">{f.explicacion}</p>
              </Tarjeta>
            ))}
          </div>
        </section>

        <section aria-labelledby="calibracion">
          <h2 id="calibracion" className="mb-3 font-semibold">Calibración y diagnóstico</h2>
          <Tarjeta className="space-y-2 text-sm text-slate-600 dark:text-slate-300">
            <p>
              <strong>Cero:</strong> con el aparato apagado, el ESP32 mide el ruido propio del circuito (mediana de 8 ventanas, para que un
              pico no lo infle) y lo guarda. Después lo resta en cada lectura; el ruido puede subir hasta un 50 % sin contar como carga, y por
              debajo de 0,05 A se muestra 0. Se recalibra al preparar el medidor (clave nueva) o desde el botón «Recalibrar cero».
            </p>
            <p>
              <strong>Protección:</strong> si al recalibrar el ruido sale más de 1,5 veces el del último cero bueno, casi seguro había un
              aparato encendido. El ESP32 rechaza esa calibración, conserva la anterior y la web muestra «Recalibración fallida».
            </p>
            <p>
              <strong>Picos de ruido:</strong> la propia electrónica genera picos periódicos de 1 o 2 lecturas. Antes de calcular la
              corriente se toma la mediana de las últimas 5 ventanas: los picos desaparecen y una carga real (que dura más) pasa intacta.
            </p>
            <p>
              <strong>Fallas:</strong> el ESP32 revisa cada medición y, si algo está mal, deja de medir y envía el código de falla. Se considera
              activa durante {MINUTOS_FALLA_ACTIVA} min o hasta que vuelven a llegar lecturas.
            </p>
          </Tarjeta>
          <div className="mt-3 overflow-hidden rounded-2xl ring-1 ring-slate-200 dark:ring-slate-800">
            <table className="w-full text-left text-sm">
              <caption className="sr-only">Códigos de falla del sensor</caption>
              <thead className="bg-slate-100 text-xs text-slate-500 dark:bg-slate-800 dark:text-slate-400">
                <tr>
                  <th className="px-3 py-2 font-medium">Código</th>
                  <th className="px-3 py-2 font-medium">Qué significa</th>
                </tr>
              </thead>
              <tbody className="bg-white dark:bg-slate-900">
                {Object.entries(FALLAS).map(([codigo, info]) => (
                  <tr key={codigo} className="border-t border-slate-100 align-top dark:border-slate-800">
                    <td className="px-3 py-2 font-mono text-xs">{codigo}</td>
                    <td className="px-3 py-2 text-slate-600 dark:text-slate-300">{info.explicacion}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        <Ensayo />

        <section aria-labelledby="demo">
          <h2 id="demo" className="mb-3 font-semibold">Aparatos de la demostración</h2>
          <Tarjeta className="space-y-2 text-sm text-slate-600 dark:text-slate-300">
            <p>
              <strong>Cargador de laptop Acer (Chicony A17-230P1A):</strong> entrada 100–240 V ~ 3,5 A máx., salida 19,5 V ⎓ 11,8 A = 230 W.
              Con una eficiencia de ~90 % consume a lo sumo unos 255 W de la red: ≈ 1,2 A a {VOLTAJE_RED} V. Tiene PFC (FP ≈ 0,95).
            </p>
            <p>
              <strong>Plancha (para la alerta):</strong> 1000–1500 W típicos, ≈ 4,5–6,8 A a {VOLTAJE_RED} V, resistiva (FP 1). Su termostato
              la apaga y la prende para mantener la temperatura. Enchufada junto al cargador supera el límite de 2 A y dispara el
              sobreconsumo en unos 10 s; la laptop jugando sola nunca llega.
            </p>
          </Tarjeta>
        </section>

        <section aria-labelledby="hardware">
          <h2 id="hardware" className="mb-3 font-semibold">Hardware</h2>
          <Tarjeta>
            <ul className="list-disc space-y-1 pl-5 text-sm text-slate-600 dark:text-slate-300">
              {HARDWARE.map((h) => (
                <li key={h}>{h}</li>
              ))}
            </ul>
          </Tarjeta>
        </section>

        <section aria-labelledby="tecnologias">
          <h2 id="tecnologias" className="mb-3 font-semibold">Tecnologías</h2>
          <Tarjeta>
            <dl className="space-y-2 text-sm">
              {TECNOLOGIAS.map(([capa, detalle]) => (
                <div key={capa}>
                  <dt className="font-medium">{capa}</dt>
                  <dd className="text-slate-600 dark:text-slate-300">{detalle}</dd>
                </div>
              ))}
            </dl>
          </Tarjeta>
        </section>
      </div>
    </>
  );
}

/** Datos reales del medidor de la demostración, para mostrar que el sistema está vivo. */
function EstadoSistema() {
  const ahora = useAhora(5_000);
  const medidores = useMedidores();
  const m = medidorDeLaDemo(medidores.data ?? []);
  if (!m) return null;
  const ap = m.aparato;
  const umbral = ap ? umbralEfectivo(ap.umbral_corriente_a, ap.catalogo?.corriente_nominal_a ?? null, ap.margen_alerta_pct) : null;
  const estado = estadoConexion(m.ultima_conexion, m.activo, ahora);
  const filas: [string, string][] = [
    ["Medidor", nombreMedidor(m)],
    ["Estado", ETIQUETA_ESTADO[estado]],
    ["Último envío", m.ultima_conexion ? haceCuanto(m.ultima_conexion, ahora) : "—"],
    ["Firmware", m.firmware_version ?? "—"],
    ["Límite de alerta", umbral != null ? `${fmtA(umbral)} durante ${ap?.segundos_sostenido ?? "—"} s` : "—"],
    ["En línea si envió hace menos de", `${SEGUNDOS_EN_LINEA} s`],
  ];
  return (
    <Tarjeta>
      <h2 className="mb-2 font-semibold">El sistema ahora</h2>
      <dl className="grid grid-cols-2 gap-x-4 gap-y-2 text-sm">
        {filas.map(([k, v]) => (
          <div key={k}>
            <dt className="text-xs text-slate-500 dark:text-slate-400">{k}</dt>
            <dd className="font-medium tabular-nums">{v}</dd>
          </div>
        ))}
      </dl>
    </Tarjeta>
  );
}

/** Ensayo con cargas reales, sin instrumento de referencia (datos en ./ensayo.ts). */
function Ensayo() {
  return (
    <section aria-labelledby="ensayo">
      <h2 id="ensayo" className="mb-3 font-semibold">Ensayo con cargas reales</h2>
      {ENSAYO.filas.length === 0 ? (
        <Tarjeta className="text-sm text-slate-600 dark:text-slate-300">
          Ensayo pendiente: ejecuta <code>npm run ensayo</code> con el ESP32 midiendo el cargador.
        </Tarjeta>
      ) : (
        <>
          <div className="overflow-x-auto rounded-2xl ring-1 ring-slate-200 dark:ring-slate-800">
            <table className="w-full text-sm tabular-nums">
              <caption className="sr-only">Corriente medida en cada etapa del ensayo</caption>
              <thead className="bg-slate-100 text-xs text-slate-500 dark:bg-slate-800 dark:text-slate-400">
                <tr>
                  <th className="px-3 py-2 text-left font-medium">Etapa</th>
                  <th className="px-2 py-2 text-right font-medium">Promedio</th>
                  <th className="px-2 py-2 text-right font-medium">Mín – máx</th>
                  <th className="px-2 py-2 text-right font-medium">Desvío</th>
                  <th className="px-3 py-2 text-right font-medium">Potencia aparente</th>
                </tr>
              </thead>
              <tbody className="bg-white dark:bg-slate-900">
                {ENSAYO.filas.map((f) => (
                  <tr key={f.etapa} className="border-t border-slate-100 dark:border-slate-800">
                    <td className="px-3 py-2">{f.etapa}</td>
                    <td className="px-2 py-2 text-right font-medium">{fmtA(f.promedioA)}</td>
                    <td className="px-2 py-2 text-right">{fmtNum(f.minimoA)} – {fmtNum(f.maximoA)}</td>
                    <td className="px-2 py-2 text-right">±{fmtNum(f.desvioA, 3)}</td>
                    <td className="px-3 py-2 text-right">{fmtVA(f.promedioA)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">
            {ENSAYO.vueltas} vueltas, {ENSAYO.fecha ? new Date(ENSAYO.fecha).toLocaleString("es-BO") : ""}. Sin carga: 60 lecturas
            seguidas en 0. Plancha: tramo estable (sin la subida del filtro ni el desenchufe); ≈ 1270 W, dentro de lo típico (1000–1500 W),
            y disparó la alerta de 2 A en ~12 s. Sin instrumento de referencia se valida la coherencia, no la exactitud: precisión
            estimada ±10–15 % (sensor, ADC, 220 V y FP supuestos).
          </p>
        </>
      )}
    </section>
  );
}
