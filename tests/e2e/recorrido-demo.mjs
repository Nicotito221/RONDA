#!/usr/bin/env node
/**
 * Recorrido de punta a punta de la demo con sesiones independientes.
 * Requiere la app (`npm run dev` o `npm start`) y el servidor de medios
 * (`npm run medios`) corriendo. Usa cámara y micrófono FALSOS de Chromium:
 * valida conexión, permisos y flujo, no la calidad acústica real.
 *
 *   node tests/e2e/recorrido-demo.mjs [http://localhost:3000] [carpeta-capturas]
 */
import { chromium } from "playwright";
import { RoomServiceClient } from "livekit-server-sdk";
import { mkdirSync } from "node:fs";
import assert from "node:assert/strict";

const BASE = process.argv[2] ?? "http://localhost:3000";
const SHOTS = process.argv[3] ?? null;
const LK_HTTP = (process.env.NEXT_PUBLIC_LIVEKIT_URL ?? "ws://localhost:7880").replace(/^ws/, "http");
if (SHOTS) mkdirSync(SHOTS, { recursive: true });

const browser = await chromium.launch({
  args: ["--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream", "--autoplay-policy=no-user-gesture-required"],
});
const phone = { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, permissions: ["camera", "microphone"] };
const results = [];
const ok = (name) => { results.push(`✓ ${name}`); console.log(`✓ ${name}`); };
const shot = async (page, name) => { if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}.png`, fullPage: true }); };

async function login(ctx, alias) {
  const page = await ctx.newPage();
  await page.goto(`${BASE}/ingresar`);
  await page.getByRole("button", { name: new RegExp(alias) }).click();
  await page.waitForURL(`${BASE}/`);
  return page;
}

try {
  // ── Sesiones independientes ──
  const ctxA = await browser.newContext(phone);
  const ctxB = await browser.newContext(phone);
  const ctxC = await browser.newContext(phone); // público sin cuenta

  const a = await login(ctxA, "MC_Luna");
  await shot(a, "01-inicio");
  ok("Ingreso con cuenta de prueba (MC_Luna)");

  // ── Sala de medios ──
  await a.goto(`${BASE}/medios`);
  await a.getByRole("button", { name: "Crear sala de prueba" }).click();
  await a.waitForURL(/\/medios\/[a-f0-9]{16}$/);
  const roomUrl = a.url();
  await a.getByRole("button", { name: "Entrar con cámara y micrófono" }).click();
  await a.getByRole("status").filter({ hasText: "Conectado" }).first().waitFor({ timeout: 20000 });
  ok("Competidor 1 conectado y publicando (mezcla voz+beat y cámara)");

  const b = await login(ctxB, "Tano_Flow");
  await b.goto(roomUrl);
  await b.getByRole("button", { name: "Unirme como rival" }).click();
  await b.waitForLoadState("networkidle");
  await b.getByRole("button", { name: "Entrar con cámara y micrófono" }).click();
  await b.getByRole("status").filter({ hasText: "Conectado" }).first().waitFor({ timeout: 20000 });
  await b.getByRole("button", { name: "Tirar beat" }).click();
  ok("Competidor 2 ocupa el segundo lugar y se conecta");

  await a.locator(".tile .label", { hasText: "Tano_Flow" }).waitFor({ timeout: 20000 });
  await b.locator(".tile .label", { hasText: "MC_Luna" }).waitFor({ timeout: 20000 });
  ok("Cada competidor ve y escucha al otro");

  const c = await ctxC.newPage();
  await c.goto(roomUrl);
  assert.equal(await c.getByRole("button", { name: "Unirme como rival" }).count(), 0, "la sala llena no ofrece unirse");
  await c.getByRole("button", { name: "Mirar" }).click();
  await c.getByRole("status").filter({ hasText: "Conectado" }).first().waitFor({ timeout: 20000 });
  await c.locator(".tile .label", { hasText: "MC_Luna" }).waitFor({ timeout: 20000 });
  await c.locator(".tile .label", { hasText: "Tano_Flow" }).waitFor({ timeout: 20000 });
  assert.equal(await c.getByRole("button", { name: "Silenciar micrófono" }).count(), 0);
  await c.waitForTimeout(2500);
  await shot(c, "05-publico");
  await shot(a, "04-sala-competidor");
  ok("Público sin cuenta mira gratis a ambos competidores");

  // Permisos efectivos según el propio servidor de medios.
  const svc = new RoomServiceClient(LK_HTTP, process.env.LIVEKIT_API_KEY ?? "devkey", process.env.LIVEKIT_API_SECRET ?? "secret");
  let room = null;
  let parts = [];
  for (const r of await svc.listRooms()) {
    const ps = await svc.listParticipants(r.name);
    if (ps.length > parts.length) { room = r; parts = ps; }
  }
  assert.ok(room, "hay una sala activa en LiveKit");
  const viewers = parts.filter((p) => p.identity.startsWith("espectador-"));
  const comps = parts.filter((p) => !p.identity.startsWith("espectador-"));
  assert.ok(viewers.length >= 1, "hay un espectador");
  for (const v of viewers) {
    assert.equal(v.permission?.canPublish, false, "espectador no publica");
    assert.equal(v.permission?.canPublishData, false, "espectador no publica datos");
    assert.equal(v.tracks.length, 0, "espectador sin pistas");
  }
  for (const p of comps) {
    assert.equal(p.permission?.canPublish, true);
    assert.ok(p.tracks.some((t) => t.name === "mezcla-voz-beat"), "competidor publica una sola mezcla de audio");
  }
  ok(`LiveKit confirma permisos: ${comps.length} competidores publican, ${viewers.length} espectador(es) solo reciben`);

  // ── Recargar conserva la misma sala ──
  await a.reload();
  await a.getByRole("button", { name: "Entrar con cámara y micrófono" }).click();
  await a.getByRole("status").filter({ hasText: "Conectado" }).first().waitFor({ timeout: 20000 });
  assert.equal(a.url(), roomUrl);
  await a.locator(".tile .label", { hasText: "Tano_Flow" }).waitFor({ timeout: 20000 });
  const roomsAfter = await svc.listRooms();
  assert.ok(roomsAfter.some((r) => r.name === room.name), "misma sala tras recargar");
  ok("Recargar vuelve a la misma sala (no crea otra batalla)");

  await a.getByRole("button", { name: "Salir de la sala" }).click();
  await a.getByRole("status").filter({ hasText: "Sin conectar" }).first().waitFor();
  ok("Salir libera la sala");

  // ── Membresía con pagos simulados ──
  await a.goto(`${BASE}/suscripcion`);
  await a.getByRole("heading", { name: "Sin cobertura paga" }).waitFor();
  await shot(a, "06-membresia");
  await a.getByLabel(/Acepto los términos/).check();
  await a.getByRole("button", { name: /Suscribirme|Continuar al pago/ }).click();
  await a.waitForURL(/\/demo\/checkout\//);
  await shot(a, "07-checkout-simulado");
  // Volver a la página de retorno ANTES de pagar no habilita nada.
  const retorno = await ctxA.newPage();
  await retorno.goto(`${BASE}/suscripcion/retorno`);
  await retorno.getByRole("heading", { name: "Confirmando tu pago" }).waitFor();
  await retorno.close();
  ok("La URL de retorno del checkout no habilita beneficios");
  await a.getByRole("button", { name: "Pagar (aprobado)" }).click();
  await a.waitForURL(/\/suscripcion\/retorno/);
  await a.getByRole("heading", { name: "Pago confirmado" }).waitFor({ timeout: 15000 });
  await shot(a, "08-pago-confirmado");
  ok("Pago aprobado y confirmado por webhook habilita la cobertura");

  await a.goto(`${BASE}/suscripcion`);
  await a.getByRole("button", { name: "Cancelar renovación" }).click();
  await a.getByText("Pediste cancelar la renovación").waitFor();
  await a.getByText("Renovación cancelada").waitFor();
  await a.getByRole("heading", { name: "Podés inscribirte en campeonatos" }).waitFor();
  await shot(a, "09-cancelada-con-periodo");
  ok("Cancelar la renovación conserva el período pagado");

  console.log(`\n${results.length} verificaciones OK`);
} catch (e) {
  console.error("\n✗ Falló el recorrido:", e);
  process.exitCode = 1;
} finally {
  await browser.close();
}
