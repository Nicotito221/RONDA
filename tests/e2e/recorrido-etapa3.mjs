#!/usr/bin/env node
/**
 * Recorrido de la etapa 3: búsqueda por nivel, confirmación bilateral,
 * preparación con cámara y micrófono FALSOS de Chromium, cuenta regresiva,
 * turnos del servidor, voto del público y resultado. Dura unos 4 minutos
 * porque usa los plazos reales (10 s + 4 turnos de 30 s + 60 s de voto).
 * Requiere la app con base de demo NUEVA; el servidor de medios es opcional.
 *
 *   node tests/e2e/recorrido-etapa3.mjs [http://localhost:3000] [carpeta-capturas]
 */
import { chromium } from "playwright";
import { mkdirSync } from "node:fs";
import assert from "node:assert/strict";

const BASE = process.argv[2] ?? "http://localhost:3000";
const SHOTS = process.argv[3] ?? null;
if (SHOTS) mkdirSync(SHOTS, { recursive: true });

const browser = await chromium.launch({
  args: ["--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream", "--autoplay-policy=no-user-gesture-required"],
});
const phone = {
  viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true,
  timezoneId: "America/Argentina/Buenos_Aires", permissions: ["camera", "microphone"],
};
const ok = (name) => console.log(`✓ ${name}`);
const shot = async (page, name, full = true) => {
  if (SHOTS) { await page.waitForTimeout(1200); await page.screenshot({ path: `${SHOTS}/${name}.png`, fullPage: full, animations: "disabled", style: ".bottom-nav,.topbar{position:static!important}" }); }
};

async function login(ctx, alias) {
  const page = await ctx.newPage();
  await page.goto(`${BASE}/ingresar`);
  await page.getByRole("button", { name: new RegExp(alias) }).click();
  // El ingreso es una acción del servidor que redirige: se espera la navegación, no solo la red quieta.
  await page.waitForURL((u) => !u.pathname.startsWith("/ingresar"), { timeout: 15000 });
  await page.waitForLoadState("networkidle");
  return page;
}

try {
  const [ctxA, ctxB, ctxV1, ctxV2, ctxPub] = await Promise.all([1, 2, 3, 4, 5].map(() => browser.newContext(phone)));
  const luna = await login(ctxA, "MC_Luna");
  const tano = await login(ctxB, "Tano_Flow");

  // ── Búsqueda ──
  await luna.goto(`${BASE}/buscar`);
  await shot(luna, "01-buscar-rival");
  await luna.getByRole("button", { name: "Buscar rival" }).click();
  await luna.getByText("Buscando rival de nivel 2").waitFor();
  await shot(luna, "02-buscando");
  ok("Búsqueda real sin rival: muestra la situación verdadera");

  await tano.goto(`${BASE}/buscar`);
  await tano.getByRole("button", { name: "Buscar rival" }).click();
  await tano.getByText("Rival encontrado").waitFor();
  await shot(tano, "03-rival-encontrado");
  await tano.getByRole("button", { name: "Aceptar rival" }).click();
  await tano.getByText(/Esperando que MC_Luna acepte/).waitFor();
  ok("Rival reservado: una sola confirmación no crea la batalla");

  await luna.getByText("Rival encontrado").waitFor({ timeout: 10000 });
  await luna.getByRole("button", { name: "Aceptar rival" }).click();
  await luna.waitForURL(/\/b\/[a-f0-9]{16}$/);
  const battleUrl = luna.url();
  await tano.waitForURL(battleUrl, { timeout: 10000 });
  ok("Confirmación bilateral: los dos llegan a la misma batalla");

  // ── Preparación ──
  for (const p of [luna, tano]) {
    await p.getByRole("button", { name: "Probar cámara y micrófono" }).click();
    await p.getByText("Funciona").waitFor();
    await p.getByLabel(/Tengo auriculares puestos/).check();
    await p.getByLabel(/Escuché el beat/).check();
  }
  await shot(luna, "04-preparacion");
  await luna.getByRole("button", { name: "Estoy listo" }).click();
  await luna.waitForLoadState("networkidle");
  ok("Comprobación técnica con cámara y micrófono");

  // Público: dos cuentas que miran y una persona sin cuenta.
  const v1 = await login(ctxV1, "Beto_Bars");
  const v2 = await login(ctxV2, "La_Kalle");
  const pub = await ctxPub.newPage();
  for (const p of [v1, v2, pub]) await p.goto(`${battleUrl}/sala`);

  await tano.getByRole("button", { name: "Estoy listo" }).click();
  await luna.goto(`${battleUrl}/sala`);
  await luna.getByText("Arranca en").waitFor({ timeout: 10000 });
  await shot(luna, "05-cuenta-regresiva");
  ok("Con los dos listos: cuenta regresiva del servidor, quién empieza y temática");

  await v1.getByText(/Turno de|¡Tu turno!/).waitFor({ timeout: 20000 });
  await luna.getByText(/Turno de|¡Tu turno!/).waitFor({ timeout: 20000 });
  await shot(v1, "06-arena-publico");
  await shot(luna, "07-arena-competidora");
  const turnBefore = await luna.locator(".arena-clock .who").textContent();
  await luna.reload();
  await luna.getByText(/Turno de|¡Tu turno!/).waitFor();
  assert.equal(await luna.locator(".arena-clock .who").textContent(), turnBefore, "recargar no reinicia el turno");
  ok("Turnos del servidor; recargar conserva el mismo turno");

  // ── Voto ──
  await v1.getByText("Votación del público").waitFor({ timeout: 150000 });
  await v2.getByText("Votación del público").waitFor({ timeout: 10000 });
  await pub.getByText("Votación del público").waitFor({ timeout: 10000 });
  await shot(v1, "08-votacion");
  await shot(pub, "09-votacion-sin-cuenta");
  const slot2 = v1.locator(".vote-grid .btn.slot2");
  const votedFor = (await slot2.textContent()).trim();
  await slot2.click();
  await v1.getByText(`Votaste por ${votedFor}`).waitFor();
  await v2.locator(".vote-grid .btn.slot2").click();
  await v2.getByText(`Votaste por ${votedFor}`).waitFor();
  await shot(v1, "10-voto-registrado");
  ok("Voto del público con visualización mínima de ambos lados");

  // ── Resultado ──
  await v1.getByText("Favorito del público").waitFor({ timeout: 90000 });
  await luna.goto(battleUrl);
  await luna.getByText("Favorito del público").waitFor();
  await shot(luna, "11-resultado");
  assert.ok((await luna.locator(".result-banner .winner").textContent()).includes(votedFor));
  ok("Resultado persistido: favorito del público, sin cambiar la clasificación");

  console.log("\nRecorrido etapa 3 OK");
} catch (e) {
  console.error("✗", e);
  process.exitCode = 1;
} finally {
  await browser.close();
}
