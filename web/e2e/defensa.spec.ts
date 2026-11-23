import { expect, test } from "@playwright/test";
import { createClient } from "@supabase/supabase-js";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { API, funcion, macAleatoria } from "./util";

// Modo «defensa»: un servidor de la web arrancado con VITE_DEMO_EMAIL / VITE_DEMO_PASSWORD
// (ver README). Sin E2E_DEMO_URL estas pruebas se saltan.
const URL_DEMO = process.env.E2E_DEMO_URL;
const EMAIL = process.env.E2E_DEMO_EMAIL ?? "";
const CLAVE = process.env.E2E_DEMO_PASSWORD ?? "";
test.skip(!URL_DEMO || !EMAIL || !CLAVE, "Define E2E_DEMO_URL, E2E_DEMO_EMAIL y E2E_DEMO_PASSWORD");

let token = "";
const lote = (a: number, desde = 0, n = 15) => Array.from({ length: n }, (_, i) => ({ dt: desde + n - 1 - i, a }));

test.beforeAll(async () => {
  // La cuenta demo local (sin confirmación de correo en local); si ya existe, sigue.
  const anon = createClient(API, process.env.E2E_PUBLISHABLE_KEY ?? "", { auth: { persistSession: false } });
  await anon.auth.signUp({ email: EMAIL, password: CLAVE }).catch(() => {});

  // Vincula un ESP32 "virtual" con el script de la defensa, sin portal, en una carpeta temporal.
  const dir = mkdtempSync(join(tmpdir(), "demo-"));
  const salida = join(dir, "config.h");
  execFileSync(
    "node",
    ["scripts/preparar-demo.mjs", "--local", "--email", EMAIL, "--clave", CLAVE, "--mac", macAleatoria(),
      "--wifi", "Prueba:clave", "--aparato", "Refrigerador", "--nombre", "Refri defensa",
      "--umbral", "0.8", "--segundos", "10", "--salida", salida],
    { cwd: "..", stdio: "pipe" },
  );
  token = readFileSync(salida, "utf8").match(/DEVICE_TOKEN\[\] = "([0-9a-f]{64})"/)![1];
  rmSync(dir, { recursive: true, force: true });
});

test("abre directo el dashboard (sin login), muestra lecturas y la alerta en pantalla", async ({ page }) => {
  await page.goto(URL_DEMO!);
  await expect(page.getByRole("heading", { name: "Refri defensa" })).toBeVisible({ timeout: 20_000 });
  await expect(page.getByLabel("Correo")).toHaveCount(0); // nunca pasa por el login
  await expect(page.getByRole("link", { name: "Proyecto" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Agregar" })).toHaveCount(0);

  // Lecturas normales → corriente en vivo.
  expect((await funcion("ingest", { fw: "3.0.0", lecturas: lote(0.5, 30) }, token)).status).toBe(200);
  await expect(page.getByText("0,50 A").first()).toBeVisible({ timeout: 15_000 });

  // Sobreconsumo (2 A durante 15 s, límite 0,8 A en 10 s) → banner rojo arriba.
  expect((await funcion("ingest", { fw: "3.0.0", lecturas: lote(2) }, token)).status).toBe(200);
  const banner = page.getByRole("alert").filter({ hasText: "Sobreconsumo" });
  await expect(banner).toBeVisible({ timeout: 20_000 });
  await page.screenshot({ path: "test-results/defensa-01-alerta.png", fullPage: true });
  await banner.getByRole("button", { name: "Entendido" }).click();
  await expect(banner).toHaveCount(0, { timeout: 10_000 });

  // Desvincular y eliminar no existen en la defensa.
  await expect(page.getByRole("button", { name: "Eliminar" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Desvincular" })).toHaveCount(0);
});

async function pedirRecalibracion(page: import("@playwright/test").Page) {
  await page.goto(URL_DEMO!);
  await page.getByRole("button", { name: "Recalibrar cero" }).click();
  await page.getByRole("button", { name: "Recalibrar", exact: true }).click();
  await expect(page.getByText("Recalibrando…")).toBeVisible({ timeout: 10_000 });
  // El "ESP32" recoge el pedido en su próximo envío.
  const r = await funcion("ingest", { fw: "3.0.0", lecturas: lote(0.1, 60) }, token);
  expect(r.json?.recalibrar).toBe(true);
  await expect(page.getByText("Calibrando…")).toBeVisible({ timeout: 10_000 });
}

test("Recalibrar cero: el ESP32 lo recibe e informa el éxito; la web lo muestra", async ({ page }) => {
  await pedirRecalibracion(page);
  await funcion("ingest", { fw: "3.0.0", lecturas: [], calibracion: { ok: true, ruido_a: 0.1057 } }, token);
  await expect(page.getByText("Recalibración exitosa")).toBeVisible({ timeout: 10_000 });
  await expect(page.getByText("Ruido medido: 0,106 A").first()).toBeVisible();
  await page.screenshot({ path: "test-results/defensa-03-recalibrar-ok.png" });
});

test("Recalibrar cero: si falla, la web muestra el motivo", async ({ page }) => {
  await pedirRecalibracion(page);
  await funcion("ingest", { fw: "3.0.0", lecturas: [], calibracion: { ok: false, motivo: "ruido_alto", ruido_a: 0.9 } }, token);
  await expect(page.getByText("Recalibración fallida")).toBeVisible({ timeout: 10_000 });
  await expect(page.getByText(/¿el aparato estaba encendido\?/).first()).toBeVisible();
});

test("la página Proyecto explica el sistema con datos en vivo", async ({ page }) => {
  await page.goto(`${URL_DEMO}/proyecto`);
  await expect(page.getByRole("heading", { name: "Recorrido de la señal" })).toBeVisible({ timeout: 20_000 });
  await expect(page.getByText("I_rms = √(σ²_medida − σ²_ruido) × 50 / N")).toBeVisible();
  await expect(page.getByRole("heading", { name: "El sistema ahora" })).toBeVisible();
  await page.screenshot({ path: "test-results/defensa-02-proyecto.png", fullPage: true });

  // Las rutas comerciales redirigen al dashboard.
  await page.goto(`${URL_DEMO}/ingresar`);
  await expect(page).toHaveURL(`${URL_DEMO}/`);
});
