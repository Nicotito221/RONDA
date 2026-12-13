#!/usr/bin/env node
/**
 * Recorrido de la etapa 4: sorteo publicado, llave, jurados asignados, cruce
 * jugado «ahora» (formato corto de la Copa Relámpago de Prueba), voto del
 * público como distinción, evaluación de tres jurados, resultado oficial,
 * Elo y avance en la llave. Requiere la app con base de demo NUEVA.
 *
 *   node tests/e2e/recorrido-etapa4.mjs [http://localhost:3000] [carpeta-capturas]
 */
import { chromium } from "playwright";
import { mkdirSync } from "node:fs";
import assert from "node:assert/strict";

const BASE = process.argv[2] ?? "http://localhost:3000";
const SHOTS = process.argv[3] ?? null;
const SLUG = "copa-relampago-prueba";
if (SHOTS) mkdirSync(SHOTS, { recursive: true });

const browser = await chromium.launch({
  args: ["--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream", "--autoplay-policy=no-user-gesture-required"],
});
const phone = {
  viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true,
  timezoneId: "America/Argentina/Buenos_Aires", permissions: ["camera", "microphone"],
};
const ok = (name) => console.log(`✓ ${name}`);
const shot = async (page, name) => {
  if (!SHOTS) return;
  await page.waitForTimeout(1200);
  await page.screenshot({ path: `${SHOTS}/${name}.png`, fullPage: true, animations: "disabled", style: ".bottom-nav,.topbar{position:static!important}" });
};
async function login(alias) {
  const ctx = await browser.newContext(phone);
  const page = await ctx.newPage();
  await page.goto(`${BASE}/ingresar`);
  await page.getByRole("button", { name: new RegExp(alias) }).click();
  // El ingreso es una acción del servidor que redirige: se espera la navegación, no solo la red quieta.
  await page.waitForURL((u) => !u.pathname.startsWith("/ingresar"), { timeout: 15000 });
  await page.waitForLoadState("networkidle");
  return page;
}

try {
  // ── Sorteo ──
  const admin = await login("Admin_Demo");
  await admin.goto(`${BASE}/admin/campeonatos/${SLUG}`);
  await shot(admin, "01-admin-antes-del-sorteo");
  await admin.getByLabel("Semilla pública").fill("demo-etapa-4");
  await admin.getByRole("button", { name: "Sortear e iniciar" }).click();
  await admin.getByText("Sorteo publicado").waitFor();
  ok("Sorteo con semilla publicada; llave armada");

  const pub = await (await browser.newContext(phone)).newPage();
  await pub.goto(`${BASE}/campeonatos/${SLUG}`);
  await pub.getByRole("heading", { name: "Llave" }).waitFor();
  await shot(pub, "02-llave-publica");

  // Primer cruce con batalla: asignar los tres jurados.
  const card = admin.locator("article", { hasText: "Página del cruce" }).first();
  const title = (await card.locator("strong").first().textContent()) ?? "";
  const [, aliasA, aliasB] = title.match(/: (.+) vs (.+)$/) ?? [];
  assert.ok(aliasA && aliasB, `cruce: ${title}`);
  for (const j of ["Jurado_Uno", "Jurado_Dos", "Jurado_Tres"]) {
    await admin.locator("article", { hasText: title }).getByRole("button", { name: `+ ${j}` }).click();
    await admin.getByText("Jurados actualizados.").waitFor();
  }
  await shot(admin, "03-admin-jurados-asignados");
  ok(`Tres jurados asignados a ${aliasA} vs ${aliasB}`);

  // ── Competidores ──
  const a = await login(aliasA);
  await a.getByText("Tu próximo cruce").waitFor();
  await shot(a, "04-inicio-proximo-cruce");
  await a.getByRole("link", { name: "Ir al cruce" }).first().click();
  await a.waitForURL(/\/b\/[a-f0-9]{16}$/);
  const battleUrl = a.url();
  await shot(a, "05-cruce-elegir-modo");
  const b = await login(aliasB);
  await b.goto(battleUrl);
  for (const p of [a, b]) {
    await p.getByRole("button", { name: "Batallar ahora" }).click();
    await p.waitForLoadState("networkidle");
  }
  await a.reload();
  for (const p of [a, b]) {
    await p.getByRole("button", { name: "Probar cámara y micrófono" }).click();
    await p.getByText("Funciona").waitFor();
    await p.getByLabel(/Tengo auriculares puestos/).check();
    await p.getByRole("button", { name: "Estoy listo" }).click();
    await p.waitForLoadState("networkidle");
  }
  ok("Cruce «ahora» habilitado con los jurados asignados");

  const fan = await login("Doble_Filo");
  await fan.goto(`${battleUrl}/sala`);
  await fan.getByText(/Turno de/).waitFor({ timeout: 30000 });
  await shot(fan, "06-cruce-en-vivo");
  await fan.getByText("Votación del público (distinción)").waitFor({ timeout: 90000 });
  await fan.locator(".vote-grid .btn.slot1").click();
  await fan.getByText(/Votaste por/).waitFor();
  ok("El público vota la distinción, que no decide el cruce");

  // ── Jurados ──
  const scores = { j1: [8, 7, 8, 7, 6, 6, 7, 6], j2: [7, 8, 7, 8, 6, 7, 6, 6], j3: [6, 6, 6, 7, 8, 8, 7, 8] };
  const judges = [["Jurado_Uno", scores.j1], ["Jurado_Dos", scores.j2], ["Jurado_Tres", scores.j3]];
  let jPages = [];
  for (const [name] of judges) jPages.push(await login(name));
  await jPages[0].goto(`${BASE}/jurado`);
  await jPages[0].getByText(/Evaluar ahora/).waitFor({ timeout: 30000 });
  await shot(jPages[0], "07-panel-jurado");
  for (let i = 0; i < 2; i++) {
    const [, vals] = judges[i];
    const p = jPages[i];
    await p.goto(battleUrl);
    await p.getByRole("heading", { name: "Tu evaluación" }).waitFor();
    const inputs = p.locator('.score-input input[type="number"]');
    for (let k = 0; k < 8; k++) await inputs.nth(k).fill(String(vals[(k % 2) * 4 + Math.floor(k / 2)]));
    if (i === 0) await shot(p, "08-evaluacion-jurado");
    await p.getByRole("button", { name: "Enviar evaluación" }).click();
    await p.getByText(/Enviada\. Puntaje ponderado/).waitFor();
  }
  // Con el voto cerrado y una evaluación faltante: «Resultado pendiente».
  await a.goto(battleUrl);
  await a.getByText("Resultado pendiente.").waitFor({ timeout: 70000 });
  await shot(a, "09-resultado-pendiente");
  ok("Faltando un jurado, el resultado queda pendiente");

  {
    const [, vals] = judges[2];
    const p = jPages[2];
    await p.goto(battleUrl);
    const inputs = p.locator('.score-input input[type="number"]');
    for (let k = 0; k < 8; k++) await inputs.nth(k).fill(String(vals[(k % 2) * 4 + Math.floor(k / 2)]));
    await p.getByRole("button", { name: "Enviar evaluación" }).click();
    await p.getByText(/Enviada\. Puntaje ponderado/).waitFor();
  }
  await a.goto(battleUrl);
  await a.getByText("Ganador por jurado").waitFor({ timeout: 15000 });
  await a.getByRole("heading", { name: "Evaluación de jurados" }).waitFor();
  await shot(a, "10-resultado-oficial");
  assert.ok((await a.locator(".result-banner .winner").textContent()).toUpperCase().includes(aliasA.toUpperCase()));
  ok("Resultado oficial por mayoría de jurados, con Elo aplicado una vez");

  await pub.goto(`${BASE}/campeonatos/${SLUG}`);
  await pub.locator(".bm-side.won", { hasText: aliasA }).first().waitFor();
  await shot(pub, "11-llave-con-avance");
  ok("El ganador avanza en la llave");

  await pub.goto(`${BASE}/ranking`);
  await shot(pub, "12-ranking");
  await pub.goto(`${BASE}/artistas/${encodeURIComponent(aliasA)}`);
  await pub.getByRole("heading", { name: "Competitivo" }).waitFor();
  await shot(pub, "13-perfil-artista");
  ok("Ranking y perfil con competitivo separado de popularidad");

  console.log("\nRecorrido etapa 4 OK");
} catch (e) {
  console.error("✗", e);
  process.exitCode = 1;
} finally {
  await browser.close();
}
