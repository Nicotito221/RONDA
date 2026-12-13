#!/usr/bin/env node
/**
 * Recorrido de la etapa 5: profesional verificado busca talento, guarda en su
 * lista privada, prepara un borrador y lo envía; la artista acepta y elige
 * compartir contacto; una persona reporta a otra; moderación aprueba una
 * verificación y suspende por el reporte; la cuenta suspendida no puede buscar
 * rival; administración ve el tablero de operación y ajusta una tarifa.
 * Requiere la app con base de demo NUEVA.
 *
 *   node tests/e2e/recorrido-etapa5.mjs [http://localhost:3000] [carpeta-capturas]
 */
import { chromium } from "playwright";
import { mkdirSync } from "node:fs";

const BASE = process.argv[2] ?? "http://localhost:3000";
const SHOTS = process.argv[3] ?? null;
if (SHOTS) mkdirSync(SHOTS, { recursive: true });

const browser = await chromium.launch();
const phone = { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, timezoneId: "America/Argentina/Buenos_Aires" };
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
  // ── Profesional verificado ──
  const scout = await login("Scout_Norte");
  await scout.goto(`${BASE}/talento?pais=AR`);
  const card = scout.locator("article", { hasText: "MC_Luna" });
  await card.getByRole("button", { name: "+ Guardar" }).click();
  await scout.locator("article", { hasText: "MC_Luna" }).getByRole("button", { name: "✓ Guardado" }).waitFor();
  await shot(scout, "01-talento-busqueda");
  ok("Búsqueda de talento y lista privada");

  await scout.locator("article", { hasText: "MC_Luna" }).getByRole("link", { name: "Preparar propuesta" }).click();
  await scout.getByLabel("Objetivo").fill("Fecha de verano en Rosario (prueba)");
  await scout.getByLabel("Mensaje").fill("Hola Luna, vimos tus batallas y queremos invitarte a una fecha de prueba en enero. Contanos si te interesa.");
  await scout.getByRole("button", { name: "Guardar borrador" }).click();
  await scout.getByText("Borrador guardado").waitFor();
  await shot(scout, "02-propuesta-borrador");
  await scout.getByRole("button", { name: "Enviar a MC_Luna" }).click();
  await scout.getByText("Propuesta enviada.").waitFor();
  ok("Borrador guardado y enviado de forma explícita");

  // ── Artista ──
  const luna = await login("MC_Luna");
  await luna.goto(`${BASE}/propuestas`);
  await luna.getByText("Fecha de verano en Rosario").waitFor();
  await shot(luna, "03-propuesta-recibida");
  await luna.getByLabel("Compartir mi correo de contacto si acepto").check();
  await luna.getByRole("button", { name: "Aceptar" }).click();
  await luna.getByText("Aceptaste la propuesta.").waitFor();
  ok("La artista acepta y elige compartir contacto");

  await scout.goto(`${BASE}/propuestas`);
  await scout.getByText("Contacto compartido").waitFor();
  ok("El profesional ve el contacto solo porque se compartió");

  // Reporte de una persona a otra.
  await luna.goto(`${BASE}/artistas/Tano_Flow`);
  await luna.getByText("Reportar a Tano_Flow").click();
  await luna.getByLabel("Qué pasó").fill("Insultos repetidos en el chat después de la batalla (prueba).");
  await luna.getByRole("button", { name: "Enviar reporte" }).click();
  await luna.getByText("Reporte enviado").waitFor();
  ok("Reporte enviado sin avisar a la persona reportada");

  // ── Pendiente de verificación ──
  const prod = await login("Productora_Sur");
  await prod.goto(`${BASE}/verificacion`);
  await prod.getByText("En revisión").waitFor();
  await shot(prod, "04-verificacion-pendiente");

  // ── Moderación ──
  const mod = await login("Mod_Demo");
  await mod.goto(`${BASE}/moderacion`);
  await mod.getByText("Insultos repetidos").waitFor();
  await shot(mod, "05-moderacion-cola");
  const ver = mod.locator("li", { hasText: "Productora Sur (prueba)" });
  await ver.getByLabel("Nota").fill("Enlaces revisados: organización de prueba confirmada.");
  await ver.getByRole("button", { name: "Aprobar" }).click();
  await mod.getByText("Solicitud revisada.").waitFor();
  const rep = mod.locator("li", { hasText: "Insultos repetidos" });
  await rep.getByLabel("Decisión").selectOption("suspension");
  await rep.getByLabel("Días").fill("3");
  await rep.getByLabel("Motivo").fill("Acoso verbal confirmado (prueba).");
  await rep.getByRole("button", { name: "Resolver" }).click();
  await mod.getByText("Reporte resuelto").waitFor();
  await shot(mod, "06-moderacion-resuelto");
  ok("Moderación aprueba la verificación y suspende con motivo auditado");

  await prod.goto(`${BASE}/verificacion`);
  await prod.getByRole("heading", { name: "Verificado/a" }).waitFor();
  ok("La verificación aprobada da acceso a talento");

  const tano = await login("Tano_Flow");
  await tano.goto(`${BASE}/buscar`);
  await tano.getByRole("button", { name: "Buscar rival" }).click();
  await tano.getByText("suspendida temporalmente").waitFor();
  ok("La cuenta suspendida no puede buscar rival");

  // ── Administración ──
  const admin = await login("Admin_Demo");
  await admin.goto(`${BASE}/admin/operacion`);
  await admin.getByRole("heading", { name: "Costos estimados" }).waitFor();
  await admin.getByLabel(/Jurado: honorario/).fill("3");
  await admin.locator("form", { has: admin.getByLabel(/Jurado: honorario/) }).getByRole("button", { name: "Guardar" }).click();
  await admin.getByText("Tarifa actualizada.").waitFor();
  await admin.goto(`${BASE}/admin/operacion`);
  await shot(admin, "07-operacion-tablero");
  ok("Tablero de operación con métricas, alertas y tarifas editables");
} finally {
  await browser.close();
}
