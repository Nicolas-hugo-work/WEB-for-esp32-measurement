// Pruebas de las funciones puras de preparar-demo (runner nativo de Node: `node --test scripts/`).
import { test } from "node:test";
import assert from "node:assert/strict";
import { cadenaC, generarConfigH, leerNumeroPositivo, leerRedWifi, leerVariablesEnv, macValida, normalizarMac } from "./demo-config.mjs";

test("leerVariablesEnv lee un archivo .env (comentarios, espacios y comillas)", () => {
  const texto = '# comentario\nVITE_DEMO_EMAIL = yo@x.com\nVITE_DEMO_PASSWORD="a=b#c"\n\nVACIA=\n';
  assert.deepEqual(leerVariablesEnv(texto), { VITE_DEMO_EMAIL: "yo@x.com", VITE_DEMO_PASSWORD: "a=b#c", VACIA: "" });
});

test("leerNumeroPositivo acepta coma decimal y rechaza lo que no es un número positivo", () => {
  assert.equal(leerNumeroPositivo("1,5", "--umbral"), 1.5);
  assert.equal(leerNumeroPositivo("10", "--segundos"), 10);
  assert.equal(leerNumeroPositivo(undefined, "--umbral"), undefined);
  assert.throws(() => leerNumeroPositivo("abc", "--umbral"), /--umbral/);
  assert.throws(() => leerNumeroPositivo("-2", "--umbral"), /positivo/);
  assert.throws(() => leerNumeroPositivo("0", "--segundos"), /positivo/);
});

test("leerRedWifi separa en el primer «:» (la clave puede tener «:»)", () => {
  assert.deepEqual(leerRedWifi("MiCasa:abc:123"), { ssid: "MiCasa", clave: "abc:123" });
  assert.throws(() => leerRedWifi("SinClave"), /SSID:clave/);
  assert.throws(() => leerRedWifi(":clave"), /SSID/);
});

test("normalizarMac y macValida aceptan el formato que imprime el ESP32", () => {
  assert.equal(normalizarMac(" A4:CF:12:9B:00:7E "), "a4:cf:12:9b:00:7e");
  assert.equal(normalizarMac("a4-cf-12-9b-00-7e"), "a4:cf:12:9b:00:7e");
  assert.ok(macValida("a4:cf:12:9b:00:7e"));
  assert.ok(!macValida("a4:cf:12:9b:00"));
});

test("cadenaC escapa comillas y barras para un literal de C++", () => {
  assert.equal(cadenaC('mi "red"\\5G'), '"mi \\"red\\"\\\\5G"');
});

test("generarConfigH incluye todas las redes y la clave", () => {
  const h = generarConfigH([{ ssid: "Casa", clave: "x" }, { ssid: "Hotspot", clave: 'y"z' }], "a".repeat(64));
  assert.match(h, /#pragma once/);
  assert.match(h, /\{"Casa", "x"\}/);
  assert.match(h, /\{"Hotspot", "y\\"z"\}/);
  assert.match(h, new RegExp(`DEVICE_TOKEN\\[\\] = "${"a".repeat(64)}"`));
});

test("generarConfigH rechaza una clave de medidor inválida", () => {
  assert.throws(() => generarConfigH([{ ssid: "Casa", clave: "x" }], "corta"), /64/);
  assert.throws(() => generarConfigH([], "a".repeat(64)), /red/);
});
