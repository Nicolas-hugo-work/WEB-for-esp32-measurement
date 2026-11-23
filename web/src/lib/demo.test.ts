import { describe, expect, it } from "vitest";
import { credencialesDemo, esSesionDeLaDemo, medidorDeLaDemo } from "./demo";

describe("credencialesDemo (modo defensa)", () => {
  it("activa el modo demo solo con correo y contraseña", () => {
    expect(credencialesDemo({ VITE_DEMO_EMAIL: "demo@x.com", VITE_DEMO_PASSWORD: "clave-123" })).toEqual({
      email: "demo@x.com",
      password: "clave-123",
    });
  });
  it("sin variables, o incompletas, no hay modo demo", () => {
    expect(credencialesDemo({})).toBeNull();
    expect(credencialesDemo({ VITE_DEMO_EMAIL: "demo@x.com" })).toBeNull();
    expect(credencialesDemo({ VITE_DEMO_EMAIL: "  ", VITE_DEMO_PASSWORD: "x" })).toBeNull();
  });
  it("recorta espacios del correo", () => {
    expect(credencialesDemo({ VITE_DEMO_EMAIL: " demo@x.com ", VITE_DEMO_PASSWORD: "p" })?.email).toBe("demo@x.com");
  });
});

describe("esSesionDeLaDemo", () => {
  const demo = { email: "demo@x.com", password: "p" };
  it("fuera del modo demo cualquier sesión vale", () => {
    expect(esSesionDeLaDemo("otra@x.com", null)).toBe(true);
  });
  it("en modo demo solo vale la sesión de la cuenta demo (nunca una ajena guardada)", () => {
    expect(esSesionDeLaDemo("demo@x.com", demo)).toBe(true);
    expect(esSesionDeLaDemo("otra@x.com", demo)).toBe(false);
    expect(esSesionDeLaDemo(undefined, demo)).toBe(false);
  });
});

describe("medidorDeLaDemo", () => {
  const m = (id: number, ultima_conexion: string | null) => ({ id, ultima_conexion });
  it("elige el que se conectó más recientemente", () => {
    expect(medidorDeLaDemo([m(1, "2026-11-22T10:00:00Z"), m(2, "2026-11-22T11:00:00Z")])?.id).toBe(2);
  });
  it("los que nunca se conectaron van al final", () => {
    expect(medidorDeLaDemo([m(1, null), m(2, "2026-11-20T00:00:00Z")])?.id).toBe(2);
    expect(medidorDeLaDemo([m(7, null)])?.id).toBe(7);
  });
  it("sin medidores devuelve null y no altera la lista", () => {
    expect(medidorDeLaDemo([])).toBeNull();
    const lista = [m(1, "2026-11-22T10:00:00Z"), m(2, "2026-11-22T11:00:00Z")];
    medidorDeLaDemo(lista);
    expect(lista.map((x) => x.id)).toEqual([1, 2]);
  });
});
