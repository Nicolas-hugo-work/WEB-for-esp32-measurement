import { describe, expect, it } from "vitest";
import { alertaReciente, MINUTOS_ALERTA_RECIENTE } from "./alertas";

describe("alertaReciente", () => {
  const ahora = Date.parse("2026-11-22T12:00:00Z");
  it("es reciente dentro de la ventana", () => {
    expect(alertaReciente("2026-11-22T11:59:00Z", ahora)).toBe(true);
    expect(alertaReciente(new Date(ahora - MINUTOS_ALERTA_RECIENTE * 60_000 + 1000).toISOString(), ahora)).toBe(true);
  });
  it("deja de serlo pasada la ventana", () => {
    expect(alertaReciente(new Date(ahora - MINUTOS_ALERTA_RECIENTE * 60_000 - 1000).toISOString(), ahora)).toBe(false);
  });
  it("tolera relojes un poco adelantados (fecha futura)", () => {
    expect(alertaReciente("2026-11-22T12:00:30Z", ahora)).toBe(true);
  });
});
