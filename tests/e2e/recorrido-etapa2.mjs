#!/usr/bin/env node
/**
 * Recorrido de la etapa 2 (perfil, rivales, encuentro /b/<id>, agenda,
 * campeonatos y admin) con sesiones independientes. Requiere la app corriendo
 * con una base de demo NUEVA (RONDA_DEMO_DATA_DIR vacío). No usa medios.
 *
 *   node tests/e2e/recorrido-etapa2.mjs [http://localhost:3000] [carpeta-capturas]
 */
import { chromium } from "playwright";
import { mkdirSync } from "node:fs";
import assert from "node:assert/strict";

const BASE = process.argv[2] ?? "http://localhost:3000";
const SHOTS = process.argv[3] ?? null;
if (SHOTS) mkdirSync(SHOTS, { recursive: true });

const browser = await chromium.launch();
const phone = { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, timezoneId: "America/Argentina/Buenos_Aires" };
const ok = (name) => console.log(`✓ ${name}`);
const shot = async (page, name) => { if (SHOTS) { await page.waitForTimeout(1200); await page.screenshot({ path: `${SHOTS}/${name}.png`, fullPage: true, animations: "disabled", style: ".bottom-nav,.topbar{position:static!important}" }); } };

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
  const ctxSol = await browser.newContext(phone);
  const ctxLuna = await browser.newContext(phone);
  const ctxTano = await browser.newContext(phone);
  const ctxPub = await browser.newContext(phone);
  const ctxAdmin = await browser.newContext(phone);

  // ── Perfil inicial (Sol_Rimas no completó su perfil) ──
  const sol = await login(ctxSol, "Sol_Rimas");
  await sol.goto(`${BASE}/campeonatos/copa-prueba-nivel-1-2`);
  await sol.waitForLoadState("networkidle");
  await shot(sol, "01-campeonato-sin-perfil");
  await sol.goto(`${BASE}/bienvenida`);
  await shot(sol, "02-bienvenida");
  await sol.getByLabel("Improvisación").check().catch(() => {});
  await sol.getByLabel("Tengo 18 años o más").check();
  await sol.getByLabel("Acepto las reglas de la comunidad").check();
  await sol.getByRole("button", { name: "Listo, a competir" }).click();
  // La redirección llega después de la acción del servidor (y de la transición de pantalla).
  await sol.waitForURL((u) => !u.pathname.startsWith("/bienvenida"), { timeout: 15000 }).catch(() => {});
  assert.ok(!sol.url().includes("/bienvenida"), "el perfil quedó completo");
  ok("Perfil inicial completo (Sol_Rimas)");

  // ── Desafío entre MC_Luna y Tano_Flow ──
  const luna = await login(ctxLuna, "MC_Luna");
  await shot(luna, "03-inicio");
  await luna.goto(`${BASE}/rivales?q=Tano`);
  await shot(luna, "04-rivales-busqueda");
  await luna.getByRole("button", { name: "Desafiar a Tano_Flow" }).click();
  await luna.waitForURL(/ok=enviado/);
  await shot(luna, "05-desafio-enviado");
  ok("Desafío enviado");

  const tano = await login(ctxTano, "Tano_Flow");
  await tano.goto(`${BASE}/rivales`);
  await shot(tano, "06-desafio-recibido");
  await tano.getByRole("button", { name: "Aceptar" }).first().click();
  await tano.waitForURL(/\/b\/[A-Za-z0-9_-]+$/);
  const battleUrl = tano.url();
  await shot(tano, "07-encuentro-elegir-modo");
  ok("Desafío aceptado: se crea /b/<id> con «Batallar ahora» / «Programar batalla»");

  // Ambos eligen programar
  await tano.getByRole("button", { name: "Programar batalla" }).click();
  await tano.waitForLoadState("networkidle");
  await luna.goto(battleUrl);
  await luna.getByRole("button", { name: "Programar batalla" }).click();
  await luna.waitForLoadState("networkidle");
  await shot(luna, "08-proponer-horario");

  // Luna propone mañana 21:00 hora de Buenos Aires
  const d = new Date(Date.now() + 24 * 3600e3);
  const day = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Argentina/Buenos_Aires" }).format(d);
  await luna.getByLabel("Fecha y hora").fill(`${day}T21:00`);
  await luna.getByRole("button", { name: "Enviar propuesta" }).click();
  await luna.waitForLoadState("networkidle");
  await shot(luna, "09-propuesta-enviada");

  await tano.goto(battleUrl);
  await shot(tano, "10-propuesta-recibida");
  await tano.getByRole("button", { name: /^Aceptar v/ }).click();
  await tano.waitForLoadState("networkidle");
  await tano.getByText(/Programada|programada/).first().waitFor();
  await shot(tano, "11-batalla-programada");
  ok("Horario acordado: batalla programada");

  // Público sin cuenta
  const pub = await ctxPub.newPage();
  await pub.goto(battleUrl);
  await shot(pub, "12-publico-sin-cuenta");
  const ics = await pub.request.get(`${battleUrl}/calendario.ics`);
  assert.equal(ics.status(), 200);
  assert.match(await ics.text(), /BEGIN:VEVENT/);
  const og = await pub.request.get(`${battleUrl}/opengraph-image`);
  assert.equal(og.status(), 200);
  if (SHOTS) await import("node:fs").then((fs) => og.body().then((b) => fs.writeFileSync(`${SHOTS}/13-vista-previa-link.png`, b)));
  const cartel = await pub.request.get(`${battleUrl}/cartel`);
  assert.equal(cartel.status(), 200);
  if (SHOTS) await import("node:fs").then((fs) => cartel.body().then((b) => fs.writeFileSync(`${SHOTS}/14-cartel-historia.png`, b)));
  ok("Enlace público, calendario .ics, vista previa y cartel");

  // Sol marca asistencia
  await sol.goto(battleUrl);
  await sol.getByRole("button", { name: "Voy a estar" }).click();
  await sol.waitForLoadState("networkidle");
  await shot(sol, "15-asistencia");

  await luna.goto(`${BASE}/agenda`);
  await shot(luna, "16-agenda");
  await pub.goto(`${BASE}/`);
  await shot(pub, "17-inicio-publico");

  // ── Campeonatos ──
  await luna.goto(`${BASE}/campeonatos`);
  await shot(luna, "18-campeonatos");
  await luna.goto(`${BASE}/campeonatos/copa-prueba-nivel-1-2`);
  await shot(luna, "19-campeonato-sin-membresia");

  // Membresía simulada
  await luna.goto(`${BASE}/suscripcion`);
  await luna.getByLabel(/Acepto los términos/).check();
  await luna.getByRole("button", { name: /Suscribirme|Continuar al pago/ }).click();
  await luna.waitForURL(/\/demo\/checkout\//);
  await luna.getByRole("button", { name: "Pagar (aprobado)" }).click();
  await luna.getByRole("heading", { name: "Pago confirmado" }).waitFor({ timeout: 15000 });
  await luna.goto(`${BASE}/campeonatos/copa-prueba-nivel-1-2`);
  await luna.getByRole("button", { name: /Inscribirme/ }).click();
  await luna.waitForLoadState("networkidle");
  await shot(luna, "20-inscripta");
  ok("Inscripción con membresía simulada");

  // Desde la etapa 4, MC_Luna también está en la Copa Relámpago: con el plan de prueba
  // (2 torneos simultáneos) ya no puede sumar otro, y la página lo dice antes de intentar.
  await luna.goto(`${BASE}/campeonatos/torneo-prueba-completo`);
  await luna.getByText("Llegaste al límite de torneos simultáneos").waitFor();
  await shot(luna, "21-limite-de-torneos");
  ok("Campeonato completo con el límite del plan alcanzado: se avisa sin cobrar ni anotar");

  // ── Admin ──
  const admin = await login(ctxAdmin, "Admin_Demo");
  await admin.goto(`${BASE}/admin/campeonatos`);
  await shot(admin, "22-admin-campeonatos");
  const notAdmin = await luna.goto(`${BASE}/admin/campeonatos`);
  assert.equal(notAdmin.status(), 404);
  ok("Admin visible solo para administradores");

  console.log("\nRecorrido etapa 2 OK");
} catch (e) {
  console.error("✗", e);
  process.exitCode = 1;
} finally {
  await browser.close();
}
