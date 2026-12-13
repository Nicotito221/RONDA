#!/usr/bin/env node
/**
 * Recorrido de la etapa 6: franjas de comunidad, políticas en borrador,
 * aceptación de políticas en el checkout, versiones de plan (un plan real no
 * se activa sin autorización), evidencias, publicación de una política tras la
 * revisión legal y cobros reales bloqueados en la demo.
 * Requiere la app con base de demo NUEVA.
 *
 *   node tests/e2e/recorrido-etapa6.mjs [http://localhost:3000] [carpeta-capturas]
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
  const luna = await login("MC_Luna");
  await luna.goto(`${BASE}/buscar`);
  await luna.getByText("En estas franjas hay más gente").waitFor();
  await shot(luna, "01-buscar-franjas");
  ok("Franjas de comunidad en la búsqueda");

  await luna.goto(`${BASE}/legal`);
  await shot(luna, "02-politicas");
  await luna.getByRole("link", { name: /Términos y condiciones/ }).click();
  await luna.getByText("Borrador pendiente de revisión legal").waitFor();
  await shot(luna, "03-terminos-borrador");
  ok("Políticas visibles y marcadas como borrador");

  await luna.goto(`${BASE}/suscripcion`);
  const accept = luna.getByLabel(/Acepto los términos/);
  await accept.waitFor();
  assert.equal(await accept.isChecked(), false);
  await shot(luna, "04-suscripcion-politicas");
  ok("El checkout pide aceptar términos y reembolsos");

  const admin = await login("Admin_Demo");
  await admin.goto(`${BASE}/admin/planes`);
  await admin.getByLabel("Precio mensual").fill("4500");
  await admin.getByLabel(/Real: solo se puede activar/).check();
  await admin.getByRole("button", { name: "Crear versión" }).click();
  await admin.getByText("Versión creada").waitFor();
  await admin.getByLabel("Motivo para activar v2").fill("Lanzamiento del piloto");
  await admin.locator("form", { has: admin.getByLabel("Motivo para activar v2") }).getByRole("button", { name: "Activar" }).click();
  await admin.getByText("solo se activa con los cobros reales").waitFor();
  await shot(admin, "05-planes-real-bloqueado");
  ok("Un plan con importe real no se activa sin autorización");

  await admin.goto(`${BASE}/admin/lanzamiento`);
  await admin.getByLabel("Revisión de Términos y condiciones").fill("Revisión legal pendiente");
  await admin.locator("form", { has: admin.getByLabel("Revisión de Términos y condiciones") }).getByRole("button", { name: "Publicar" }).click();
  await admin.getByText("Primero verificá la evidencia de revisión legal").waitFor();
  await admin.getByLabel("Evidencia: Revisión legal de las políticas").fill("Acta de revisión de prueba en docs/ (demo)");
  await admin.locator("form", { has: admin.getByLabel("Evidencia: Revisión legal de las políticas") }).getByRole("button", { name: "Verificar" }).click();
  await admin.getByText("Evidencia actualizada.").waitFor();
  await admin.getByLabel("Revisión de Términos y condiciones").fill("Estudio jurídico de prueba");
  await admin.locator("form", { has: admin.getByLabel("Revisión de Términos y condiciones") }).getByRole("button", { name: "Publicar" }).click();
  await admin.getByText("Política publicada.").waitFor();
  ok("Publicar una política exige la revisión legal verificada");

  assert.equal(await admin.getByRole("button", { name: "Activar cobros reales" }).isDisabled(), true);
  await admin.goto(`${BASE}/admin/lanzamiento`);
  await shot(admin, "06-lanzamiento");
  ok("Cobros reales bloqueados en la demo, con la lista de lo que falta");

  await luna.goto(`${BASE}/legal/terminos`);
  await luna.getByText(/vigente desde/).waitFor();
  ok("La política publicada se muestra como vigente");
} finally {
  await browser.close();
}
