import { beforeEach, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { as, freshDb, ADMIN, U1 } from "./helpers";

interface Check { key: string; ok: boolean }
interface Status { settings: { real_charges_enabled: boolean }; checks: Check[]; evidence: { key: string; status: string }[] }

const newRealPlan = (db: PGlite) => as.user(db, ADMIN).rpc<{ id: string; version: number }>("admin_plan_create_version", {
  p_code: "competidor", p_name: "RONDA Competidor", p_description: "Inscripción a campeonatos elegibles.",
  p_price: 4500, p_currency: "ARS", p_max_active: 2, p_max_registrations: 4, p_is_test: false,
});

describe("versiones de plan", () => {
  let db: PGlite;
  beforeEach(async () => { db = await freshDb(); });

  it("solo administración crea versiones; una versión nueva nace inactiva", async () => {
    await expect(as.user(db, U1).rpc("admin_plans")).rejects.toThrow(/permiso_insuficiente/);
    const v = await newRealPlan(db);
    expect(v.version).toBe(2);
    const plans = await as.user(db, ADMIN).rpc<{ version: number; active: boolean; is_test: boolean }[]>("admin_plans");
    expect(plans.find((p) => p.version === 2)!.active).toBe(false);
    expect(plans.find((p) => p.version === 1)!.active).toBe(true);
  });

  it("un plan con importe real no se activa sin cobros reales autorizados", async () => {
    const v = await newRealPlan(db);
    await expect(as.user(db, ADMIN).rpc("admin_plan_activate", { p_id: v.id, p_reason: "Lanzamiento" })).rejects.toThrow(/cobros_reales_no_autorizados/);
  });

  it("activar otra versión de prueba deja una sola activa y no toca suscripciones existentes", async () => {
    await as.user(db, U1).rpc("billing_begin_checkout", { p_plan_code: "competidor", p_provider: "mercadopago" });
    const v = await as.user(db, ADMIN).rpc<{ id: string }>("admin_plan_create_version", {
      p_code: "competidor", p_name: "RONDA Competidor (PRUEBA 2)", p_description: "Importe de prueba.",
      p_price: 150, p_currency: "ARS", p_max_active: 3, p_max_registrations: 6, p_is_test: true,
    });
    await as.user(db, ADMIN).rpc("admin_plan_activate", { p_id: v.id, p_reason: "Probar límites nuevos" });
    const active = await db.query<{ n: number }>(`select count(*)::int n from public.plans where active`);
    expect(active.rows[0]!.n).toBe(1);
    const sub = await db.query<{ version: number }>(`select p.version from public.subscriptions s join public.plans p on p.id = s.plan_id where s.user_id = $1`, [U1]);
    expect(sub.rows[0]!.version).toBe(1);
  });
});

describe("políticas y lanzamiento", () => {
  let db: PGlite;
  beforeEach(async () => { db = await freshDb(); });

  it("las políticas se publican solo con revisión legal verificada; la aceptación guarda la versión", async () => {
    await expect(as.user(db, ADMIN).rpc("admin_policy_publish", { p_code: "terminos", p_version: "2026-12", p_note: "Revisado" }))
      .rejects.toThrow(/falta_revision_legal/);
    await as.user(db, U1).rpc("policies_accept", { p_codes: ["terminos", "reembolsos"] });
    const offer = await as.user(db, U1).rpc<{ checkout_policies_ok: boolean }>("commercial_offer");
    expect(offer.checkout_policies_ok).toBe(true);
    await expect(as.user(db, ADMIN).rpc("admin_evidence_mark", { p_key: "revision_legal", p_verified: true, p_note: "corto" })).rejects.toThrow(/evidencia_requerida/);
    await as.user(db, ADMIN).rpc("admin_evidence_mark", { p_key: "revision_legal", p_verified: true, p_note: "Estudio jurídico revisó las cuatro políticas (prueba)" });
    await as.user(db, ADMIN).rpc("admin_policy_publish", { p_code: "terminos", p_version: "2026-12", p_note: "Versión revisada" });
    const pol = await as.anon(db).rpc<{ code: string; status: string }[]>("legal_policies_current");
    expect(pol.find((p) => p.code === "terminos")!.status).toBe("vigente");
  });

  it("los cobros reales no se activan con la lista incompleta, ni desde la sesión de un usuario", async () => {
    const st = await as.user(db, ADMIN).rpc<Status>("admin_launch_status");
    expect(st.settings.real_charges_enabled).toBe(false);
    expect(st.checks.find((c) => c.key === "evidencias")!.ok).toBe(false);
    await expect(as.user(db, ADMIN).rpc("launch_enable_real_charges", { p_admin: ADMIN, p_confirm: "ACTIVAR COBROS REALES" })).rejects.toThrow();
    await expect(as.service(db).rpc("launch_enable_real_charges", { p_admin: ADMIN, p_confirm: "ACTIVAR COBROS REALES" })).rejects.toThrow(/lanzamiento_incompleto/);
  });

  it("con todo verificado, el servidor puede activar los cobros reales y luego el plan real", async () => {
    const keys = (await as.user(db, ADMIN).rpc<Status>("admin_launch_status")).evidence.map((e) => e.key);
    for (const k of keys) await as.user(db, ADMIN).rpc("admin_evidence_mark", { p_key: k, p_verified: true, p_note: "Evidencia de prueba adjunta en el informe" });
    for (const c of ["terminos", "reembolsos", "privacidad", "reglas"]) await as.user(db, ADMIN).rpc("admin_policy_publish", { p_code: c, p_version: "2026-12", p_note: "Revisada" });
    await as.service(db).rpc("launch_enable_real_charges", { p_admin: ADMIN, p_confirm: "ACTIVAR COBROS REALES" });
    const v = await newRealPlan(db);
    await as.user(db, ADMIN).rpc("admin_plan_activate", { p_id: v.id, p_reason: "Lanzamiento del piloto" });
    // Con plan real, el checkout exige aceptar las políticas vigentes.
    await expect(as.user(db, U1).rpc("billing_begin_checkout", { p_plan_code: "competidor", p_provider: "mercadopago" })).rejects.toThrow(/aceptar_politicas/);
    await as.user(db, U1).rpc("policies_accept", { p_codes: ["terminos", "reembolsos"] });
    await expect(as.user(db, U1).rpc("billing_begin_checkout", { p_plan_code: "competidor", p_provider: "mercadopago" })).resolves.toBeTruthy();
  });

  it("aviso de lanzamiento y franjas de comunidad", async () => {
    expect((await as.user(db, U1).rpc<{ subscribed: boolean }>("launch_waitlist_toggle")).subscribed).toBe(true);
    expect((await as.user(db, U1).rpc<{ waitlisted: boolean }>("commercial_offer")).waitlisted).toBe(true);
    const slots = await as.anon(db).rpc<{ title: string; starts_at: string; ends_at: string }[]>("community_slots_upcoming", { p_count: 2 });
    expect(slots).toHaveLength(2);
    expect(new Date(slots[0]!.ends_at).getTime()).toBeGreaterThan(Date.now());
    expect(new Date(slots[1]!.starts_at).getTime()).toBeGreaterThanOrEqual(new Date(slots[0]!.starts_at).getTime());
  });
});
