#!/usr/bin/env node
// Prepara el medidor para la defensa SIN portal WiFi: vincula la MAC del ESP32 con la
// cuenta de la demo (mismo backend que la web) y escribe firmware/medidor_v2/config.h.
//
//   npm run preparar-demo -- --mac A4:CF:12:9B:00:7E --wifi "Casa:clave" --wifi "Hotspot:clave" \
//        --aparato Plancha --nombre "Plancha" [--umbral 1,5 --segundos 10] [--local] [--salida ruta/config.h]
//
// Correo y contraseña de la cuenta: --email/--clave, DEMO_EMAIL/DEMO_PASSWORD o, por defecto,
// la cuenta de web/.env.defensa.local (la misma con la que entra `npm run defensa`). Volver a ejecutarlo con la misma MAC conserva el historial.
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { execSync } from "node:child_process";
import { createInterface } from "node:readline/promises";
import { generarConfigH, leerNumeroPositivo, leerRedWifi, leerVariablesEnv, macValida, normalizarMac } from "./demo-config.mjs";

const RAIZ = new URL("..", import.meta.url);
const CONFIG_H = new URL("firmware/medidor_v2/config.h", RAIZ);
const VERSION_FIRMWARE = "3.1.1"; // la del firmware de la defensa (FIRMWARE_VERSION en el .ino)

/** Variables de un archivo .env del proyecto web ({} si no existe). */
function variablesWeb(archivo) {
  const ruta = new URL(`web/${archivo}`, RAIZ);
  return existsSync(ruta) ? leerVariablesEnv(readFileSync(ruta, "utf8")) : {};
}

// ---------------------------------------------------------------- línea de comandos
function leerOpciones(argv) {
  const opciones = { wifi: [] };
  for (let i = 0; i < argv.length; i++) {
    if (!argv[i].startsWith("--")) continue;
    const nombre = argv[i].slice(2);
    if (nombre === "local") {
      opciones.local = true;
      continue;
    }
    const valor = argv[++i];
    if (valor === undefined || valor.startsWith("--")) throw new Error(`--${nombre} necesita un valor`);
    if (nombre === "wifi") opciones.wifi.push(valor);
    else opciones[nombre] = valor;
  }
  return opciones;
}

async function preguntar(rl, texto, valor) {
  if (valor) return valor;
  const respuesta = (await rl.question(texto)).trim();
  if (!respuesta) throw new Error(`Falta: ${texto}`);
  return respuesta;
}

/** Todo lo que hace falta, validado antes de tocar la nube. */
async function pedirDatos(opciones) {
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  try {
    const cuenta = variablesWeb(".env.defensa.local");
    const email = await preguntar(rl, "Correo de la cuenta: ", opciones.email ?? process.env.DEMO_EMAIL ?? cuenta.VITE_DEMO_EMAIL);
    const clave = await preguntar(rl, "Contraseña de la cuenta: ", opciones.clave ?? process.env.DEMO_PASSWORD ?? cuenta.VITE_DEMO_PASSWORD);
    const mac = normalizarMac(await preguntar(rl, "MAC del ESP32 (la muestra la OLED o el Monitor Serie): ", opciones.mac));
    if (!macValida(mac)) throw new Error(`MAC inválida: ${mac}`);
    const textosWifi = opciones.wifi.length ? opciones.wifi : [await preguntar(rl, "Red WiFi (SSID:clave): ")];
    const tipo = await preguntar(rl, "Aparato del catálogo (ej. Plancha): ", opciones.aparato);
    return {
      email,
      clave,
      mac,
      redes: textosWifi.map(leerRedWifi),
      tipo,
      nombre: opciones.nombre ?? tipo,
      umbral: leerNumeroPositivo(opciones.umbral, "--umbral"),
      segundos: leerNumeroPositivo(opciones.segundos, "--segundos"),
      salida: opciones.salida ?? CONFIG_H,
    };
  } finally {
    rl.close();
  }
}

// ---------------------------------------------------------------- destino (nube o local)
/** La nube: los mismos valores públicos que usa la web del modo defensa (web/.env.defensa). */
function destinoNube() {
  const env = variablesWeb(".env.defensa");
  return validarDestino({ url: env.VITE_SUPABASE_URL, key: env.VITE_SUPABASE_PUBLISHABLE_KEY }, "web/.env.defensa");
}

/** Supabase local (npm run db:start). */
function destinoLocal() {
  const st = execSync("npx supabase status -o env", { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] });
  const v = Object.fromEntries([...st.matchAll(/^(\w+)="?(.*?)"?$/gm)].map((m) => [m[1], m[2]]));
  return validarDestino({ url: v.API_URL, key: v.PUBLISHABLE_KEY ?? v.ANON_KEY }, "npx supabase status (¿está corriendo?)");
}

function validarDestino(destino, origen) {
  if (!destino.url || !destino.key) throw new Error(`No encontré la URL o la publishable key de Supabase en ${origen}`);
  return destino;
}

// ---------------------------------------------------------------- API (como la web)
function cliente({ url, key }) {
  let token = null;
  const cabeceras = (extra = {}) => ({
    apikey: key,
    "Content-Type": "application/json",
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
    ...extra,
  });
  async function pedir(ruta, opciones = {}) {
    const r = await fetch(url + ruta, { ...opciones, headers: cabeceras(opciones.headers) });
    const cuerpo = await r.json().catch(() => null);
    if (!r.ok) {
      const msg = cuerpo?.msg ?? cuerpo?.message ?? cuerpo?.error_description ?? cuerpo?.error ?? r.statusText;
      throw new Error(`${ruta.split("?")[0]} → ${r.status}: ${msg}`);
    }
    return cuerpo;
  }
  return {
    async ingresar(email, password) {
      const r = await pedir("/auth/v1/token?grant_type=password", { method: "POST", body: JSON.stringify({ email, password }) });
      token = r.access_token;
    },
    catalogo: () => pedir("/rest/v1/catalogo_aparatos?select=id_catalogo,tipo,potencia_nominal_w&order=tipo"),
    generarCodigo: (idCatalogo, alias) =>
      pedir("/rest/v1/rpc/generar_codigo_vinculacion", {
        method: "POST",
        body: JSON.stringify({ p_id_catalogo: idCatalogo, p_alias: alias }),
      }),
    vincular: (codigo, mac) =>
      pedir("/functions/v1/vincular-dispositivo", {
        method: "POST",
        body: JSON.stringify({ codigo, mac, firmware: VERSION_FIRMWARE }),
      }),
    actualizarAparato: (idMedidor, cambios) =>
      pedir(`/rest/v1/aparatos_instalados?id_medidor=eq.${idMedidor}`, {
        method: "PATCH",
        headers: { Prefer: "return=representation" },
        body: JSON.stringify(cambios),
      }),
    /** Envío vacío con la clave del medidor, como lo haría el ESP32. */
    enviarLoteVacio: async (tokenMedidor) => {
      const r = await fetch(`${url}/functions/v1/ingest`, {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-device-token": tokenMedidor },
        body: JSON.stringify({ fw: VERSION_FIRMWARE, lecturas: [] }),
      });
      return { status: r.status, json: await r.json().catch(() => null) };
    },
  };
}

// ---------------------------------------------------------------- pasos
async function buscarAparato(api, tipo) {
  const catalogo = await api.catalogo();
  const aparato = catalogo.find((c) => c.tipo.toLowerCase() === tipo.toLowerCase());
  if (!aparato) throw new Error(`No hay «${tipo}» en el catálogo. Opciones: ${catalogo.map((c) => c.tipo).join(", ")}`);
  return aparato;
}

/** El mismo canje que haría el portal WiFi, pero desde la PC. */
async function vincularSinPortal(api, aparato, nombre, mac) {
  const [{ codigo_generado }] = await api.generarCodigo(aparato.id_catalogo, nombre);
  const vinculado = await api.vincular(codigo_generado, mac);
  console.log(`✓ Medidor ${vinculado.id_medidor} vinculado a «${nombre}» (${aparato.tipo}, ${aparato.potencia_nominal_w} W) sin portal`);
  return vinculado;
}

async function configurarAlerta(api, idMedidor, umbral, segundos) {
  if (umbral === undefined && segundos === undefined) return;
  const cambios = {};
  if (umbral !== undefined) cambios.umbral_corriente_a = umbral;
  if (segundos !== undefined) cambios.segundos_sostenido = segundos;
  await api.actualizarAparato(idMedidor, cambios);
  const limite = umbral === undefined ? "límite automático" : `límite ${umbral} A`;
  const sostenido = segundos === undefined ? "" : `, ${segundos} s seguidos`;
  console.log(`✓ Alerta: ${limite}${sostenido}`);
}

function escribirConfig(salida, redes, token) {
  writeFileSync(salida, generarConfigH(redes, token));
  console.log(`✓ Escrito ${salida} (${redes.length} red(es): ${redes.map((r) => r.ssid).join(", ")})`);
}

async function verificarClave(api, token) {
  const prueba = await api.enviarLoteVacio(token);
  if (prueba.status !== 200) throw new Error(`La nube rechazó la clave nueva (HTTP ${prueba.status})`);
  console.log("✓ La nube acepta la clave del medidor");
  if (!prueba.json || !("recalibrar" in prueba.json)) {
    console.log("⚠ La función «ingest» de la nube todavía no entrega «recalibrar»: actualízala para usar «Recalibrar cero».");
  }
}

// ---------------------------------------------------------------- principal
async function main() {
  const opciones = leerOpciones(process.argv.slice(2));
  const datos = await pedirDatos(opciones);
  const api = cliente(opciones.local ? destinoLocal() : destinoNube());

  await api.ingresar(datos.email, datos.clave);
  console.log(`✓ Sesión iniciada como ${datos.email}${opciones.local ? " (Supabase local)" : ""}`);
  const aparato = await buscarAparato(api, datos.tipo);
  const { token, id_medidor } = await vincularSinPortal(api, aparato, datos.nombre, datos.mac);
  await configurarAlerta(api, id_medidor, datos.umbral, datos.segundos);
  escribirConfig(datos.salida, datos.redes, token);
  await verificarClave(api, token);
  console.log("\nAhora sube el firmware (firmware/medidor_v2) al ESP32 con el aparato APAGADO.");
}

main().catch((e) => {
  console.error(`✗ ${e.message}`);
  process.exit(1);
});
