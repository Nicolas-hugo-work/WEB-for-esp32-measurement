#!/usr/bin/env node
// Ensayo sin instrumentos de referencia: mide el mismo cargador en tres etapas
// (sin carga, laptop en reposo, laptop jugando) con el ESP32 real enviando a la nube,
// y escribe la tabla en web/src/features/proyecto/ensayo.ts (se ve en la página Proyecto).
//
//   npm run ensayo [-- --segundos 60 --vueltas 7]
//
// Usa la cuenta de web/.env.defensa.local y la nube de web/.env.defensa (como `npm run defensa`).
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { createInterface } from "node:readline/promises";
import { leerVariablesEnv } from "./demo-config.mjs";
import { generarEnsayoTs, resumir } from "./ensayo.mjs";

const RAIZ = new URL("..", import.meta.url);
const SALIDA = new URL("web/src/features/proyecto/ensayo.ts", RAIZ);
/** Se descartan los primeros segundos de cada etapa: el filtro del ESP32 tarda en asentarse. */
const SEGUNDOS_TRANSICION = 8;
/** Máximo plausible según la etiqueta del Acer A17-230P1A: 230 W / ~0,9 de eficiencia / 220 V. */
const MAXIMO_ETIQUETA_A = 1.2;

const ETAPAS = [
  { nombre: "Sin carga", instruccion: "Saca el cargador del enchufe (la pinza sigue en el cable)." },
  { nombre: "Laptop en reposo", instruccion: "Enchufa el cargador con la laptop encendida y sin usar (batería llena si se puede)." },
  { nombre: "Laptop jugando", instruccion: "Abre un juego o una prueba de esfuerzo en esa laptop." },
];

function variablesWeb(archivo) {
  const ruta = new URL(`web/${archivo}`, RAIZ);
  return existsSync(ruta) ? leerVariablesEnv(readFileSync(ruta, "utf8")) : {};
}

function opcion(nombre, porDefecto) {
  const i = process.argv.indexOf(`--${nombre}`);
  const n = i >= 0 ? Number(process.argv[i + 1]) : porDefecto;
  if (!(n > 0)) throw new Error(`--${nombre} debe ser un número positivo`);
  return n;
}

async function conectar() {
  const nube = variablesWeb(".env.defensa");
  const cuenta = variablesWeb(".env.defensa.local");
  const url = nube.VITE_SUPABASE_URL;
  const key = nube.VITE_SUPABASE_PUBLISHABLE_KEY;
  if (!url || !key || !cuenta.VITE_DEMO_EMAIL) throw new Error("Faltan web/.env.defensa o web/.env.defensa.local");
  const pedir = async (ruta, opciones = {}, token) => {
    const r = await fetch(url + ruta, {
      ...opciones,
      headers: { apikey: key, "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    });
    const cuerpo = await r.json().catch(() => null);
    if (!r.ok) throw new Error(`${ruta.split("?")[0]} → ${r.status}: ${cuerpo?.message ?? cuerpo?.msg ?? r.statusText}`);
    return cuerpo;
  };
  const { access_token } = await pedir("/auth/v1/token?grant_type=password", {
    method: "POST",
    body: JSON.stringify({ email: cuenta.VITE_DEMO_EMAIL, password: cuenta.VITE_DEMO_PASSWORD }),
  });
  return (ruta) => pedir(ruta, {}, access_token);
}

const esperar = (ms) => new Promise((r) => setTimeout(r, ms));

async function main() {
  const segundos = opcion("segundos", 60);
  const vueltas = opcion("vueltas", 7);
  const leer = await conectar();
  const [medidor] = await leer("/rest/v1/medidores_esp32?select=id_medidor,ultima_conexion&activo=eq.true&order=id_medidor");
  if (!medidor) throw new Error("La cuenta no tiene un medidor activo");
  const atraso = (Date.now() - new Date(medidor.ultima_conexion).getTime()) / 1000;
  if (!(atraso < 60)) throw new Error(`El medidor ${medidor.id_medidor} no envía hace ${Math.round(atraso)} s: enciéndelo primero`);
  console.log(`Medidor ${medidor.id_medidor} en línea. ${segundos} s por etapa, ${vueltas} vueltas.\n`);

  const rl = createInterface({ input: process.stdin, output: process.stdout });
  const filas = [];
  try {
    for (const etapa of ETAPAS) {
      await rl.question(`▶ ${etapa.nombre}: ${etapa.instruccion}\n  Pulsa Enter cuando esté listo… `);
      const desde = new Date(Date.now() + SEGUNDOS_TRANSICION * 1000);
      await esperar((SEGUNDOS_TRANSICION + segundos) * 1000);
      await esperar(5000); // el último lote del ESP32 llega unos segundos después
      const hasta = new Date(desde.getTime() + segundos * 1000);
      const lecturas = await leer(
        `/rest/v1/lecturas_corriente?select=corriente_a&id_medidor=eq.${medidor.id_medidor}` +
          `&fecha_hora=gte.${desde.toISOString()}&fecha_hora=lt.${hasta.toISOString()}&limit=1000`,
      );
      const fila = resumir(etapa.nombre, lecturas.map((l) => Number(l.corriente_a)));
      filas.push(fila);
      console.log(`  ${fila.muestras} lecturas · promedio ${fila.promedioA} A (${fila.minimoA}–${fila.maximoA}) · desvío ${fila.desvioA}\n`);
    }
  } finally {
    rl.close();
  }

  const [sinCarga, reposo, jugando] = filas;
  const chequeos = [
    [sinCarga.promedioA === 0, "Sin carga marca 0"],
    [jugando.promedioA > reposo.promedioA, "Jugando consume más que en reposo"],
    [jugando.maximoA <= MAXIMO_ETIQUETA_A, `Jugando no supera el máximo de la etiqueta (≈ ${MAXIMO_ETIQUETA_A} A)`],
  ];
  for (const [ok, texto] of chequeos) console.log(`${ok ? "✓" : "✗"} ${texto}`);

  writeFileSync(SALIDA, generarEnsayoTs(filas, new Date().toISOString(), vueltas));
  console.log(`\n✓ Escrito ${SALIDA.pathname}: vuelve a ejecutar «npm run defensa» para verlo en /proyecto.`);
}

main().catch((e) => {
  console.error(`✗ ${e.message}`);
  process.exit(1);
});
