// Funciones puras de `preparar-demo`: leer los datos y generar firmware/medidor_v2/config.h.

/** "SSID:clave" → { ssid, clave }. Se separa en el primer «:» porque la clave puede contenerlo. */
export function leerRedWifi(texto) {
  const i = texto.indexOf(":");
  if (i < 0) throw new Error(`Red WiFi «${texto}»: usa el formato SSID:clave`);
  const ssid = texto.slice(0, i).trim();
  if (!ssid) throw new Error(`Red WiFi «${texto}»: falta el SSID`);
  return { ssid, clave: texto.slice(i + 1) };
}

/** Variables de un archivo .env (CLAVE=valor; ignora comentarios y quita comillas que envuelven el valor). */
export function leerVariablesEnv(texto) {
  const variables = {};
  for (const linea of texto.split(/\r?\n/)) {
    const m = linea.match(/^\s*([A-Za-z_]\w*)\s*=\s*(.*?)\s*$/);
    if (m) variables[m[1]] = m[2].replace(/^"(.*)"$|^'(.*)'$/, "$1$2");
  }
  return variables;
}

/** Número > 0 de la línea de comandos (acepta coma decimal: "1,5"). Sin valor → undefined. */
export function leerNumeroPositivo(texto, opcion) {
  if (texto === undefined) return undefined;
  const n = Number(String(texto).replace(",", "."));
  if (!Number.isFinite(n)) throw new Error(`${opcion} «${texto}» no es un número`);
  if (n <= 0) throw new Error(`${opcion} debe ser un número positivo`);
  return n;
}

/** El ESP32 imprime la MAC en mayúsculas con «:»; la nube la guarda en minúsculas. */
export const normalizarMac = (mac) => mac.trim().toLowerCase().replace(/-/g, ":");
export const macValida = (mac) => /^([0-9a-f]{2}:){5}[0-9a-f]{2}$/.test(mac);

/** Literal de cadena de C++ con comillas y barras escapadas. */
export const cadenaC = (s) => `"${s.replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`;

/** Contenido de config.h (mismo formato que firmware/medidor_v2/config.example.h). */
export function generarConfigH(redes, token) {
  if (!redes.length) throw new Error("Hace falta al menos una red WiFi");
  if (!/^[0-9a-f]{64}$/.test(token)) throw new Error("La clave del medidor debe tener 64 caracteres hex");
  const lineas = redes.map((r) => `    {${cadenaC(r.ssid)}, ${cadenaC(r.clave)}},`).join("\n");
  return `// Generado por \`npm run preparar-demo\` el ${new Date().toISOString()}.
// NO se sube a git: contiene las claves del WiFi y del medidor.
#pragma once

struct RedWifi {
  const char *ssid;
  const char *clave;
};

constexpr RedWifi WIFI_REDES[] = {
${lineas}
};

constexpr char DEVICE_TOKEN[] = "${token}";
`;
}
