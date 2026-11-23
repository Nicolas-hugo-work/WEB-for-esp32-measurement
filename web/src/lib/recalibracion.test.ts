import { describe, expect, it } from "vitest";
import { estadoRecalibracion, mensajeRecalibracion, SEGUNDOS_SIN_RESPUESTA } from "./recalibracion";

describe("mensajeRecalibracion", () => {
  it("éxito: muestra el ruido medido", () => {
    expect(mensajeRecalibracion("ok", null, 0.1057)).toMatch(/0,106 A/);
  });
  it("fallo: explica cada motivo", () => {
    expect(mensajeRecalibracion("fallo", "ruido_alto", 0.9)).toMatch(/encendido/);
    expect(mensajeRecalibracion("fallo", "cableado", null)).toMatch(/cableado/);
    expect(mensajeRecalibracion("fallo", "desconocido", null)).toMatch(/falló/i);
  });
  it("sin respuesta: dice qué revisar", () => {
    expect(mensajeRecalibracion("sin_respuesta", null, null)).toMatch(/En línea/);
  });
  it("en curso: pide no encender el aparato", () => {
    expect(mensajeRecalibracion("calibrando", null, null)).toMatch(/No enciendas/);
  });
});

const t0 = Date.parse("2026-11-23T12:00:00Z");
const base = {
  solicitadoEn: t0,
  ahora: t0 + 5_000,
  pendiente: true,
  calibracionAntes: "2026-11-23T11:00:00Z",
  calibracionAhora: "2026-11-23T11:00:00Z",
  calibracionOk: true,
};

describe("estadoRecalibracion", () => {
  it("enviando: el ESP32 todavía no recogió el pedido", () => {
    expect(estadoRecalibracion(base)).toBe("enviando");
  });
  it("calibrando: el pedido se entregó y aún no llega el resultado", () => {
    expect(estadoRecalibracion({ ...base, pendiente: false })).toBe("calibrando");
  });
  it("ok: llegó un resultado nuevo exitoso (aunque el pedido siga marcado)", () => {
    expect(estadoRecalibracion({ ...base, pendiente: false, calibracionAhora: "2026-11-23T12:00:08Z" })).toBe("ok");
  });
  it("fallo: llegó un resultado nuevo fallido", () => {
    expect(
      estadoRecalibracion({ ...base, pendiente: false, calibracionAhora: "2026-11-23T12:00:08Z", calibracionOk: false }),
    ).toBe("fallo");
  });
  it("la primera calibración (sin resultado previo) también cuenta", () => {
    expect(estadoRecalibracion({ ...base, pendiente: false, calibracionAntes: null, calibracionAhora: "2026-11-23T12:00:08Z" })).toBe("ok");
  });
  it("sin_respuesta: pasa el tiempo límite sin resultado", () => {
    const tarde = t0 + SEGUNDOS_SIN_RESPUESTA * 1000 + 1;
    expect(estadoRecalibracion({ ...base, ahora: tarde })).toBe("sin_respuesta");
    expect(estadoRecalibracion({ ...base, pendiente: false, ahora: tarde })).toBe("sin_respuesta");
  });
  it("un resultado que llega justo al límite gana sobre sin_respuesta", () => {
    const tarde = t0 + SEGUNDOS_SIN_RESPUESTA * 1000 + 1;
    expect(estadoRecalibracion({ ...base, ahora: tarde, pendiente: false, calibracionAhora: "2026-11-23T12:00:44Z" })).toBe("ok");
  });
});
