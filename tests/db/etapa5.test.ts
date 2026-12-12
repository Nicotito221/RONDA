import { beforeEach, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { as, freshDb, sqlAs, ADMIN, U1, U2 } from "./helpers";

const PRODUCTORA = "00000000-0000-4000-8000-00000000000e";
const SCOUT = "00000000-0000-4000-8000-00000000000f";
const MOD = "00000000-0000-4000-8000-000000000010";

interface Proposal { id: string; status: string; shared_contact: string | null; scout: { alias: string; type: string } }
const proposals = (db: PGlite, u: string) => as.user(db, u).rpc<{ received: Proposal[]; sent: Proposal[] }>("my_proposals");
const draft = (db: PGlite, artist = U1) => as.user(db, SCOUT).rpc<{ id: string }>("proposal_save_draft", {
  p_artist: artist, p_kind: "evento", p_objective: "Fecha de verano en Rosario",
  p_message: "Hola, te vimos en la copa y queremos invitarte a una fecha. ¿Te interesa?",
});

describe("verificación profesional", () => {
  let db: PGlite;
  beforeEach(async () => { db = await freshDb(); });

  it("sin verificación aprobada no hay funciones de profesional, aunque haya una solicitud", async () => {
    await expect(as.user(db, PRODUCTORA).rpc("talent_search")).resolves.toBeTruthy(); // buscar es público
    await expect(as.user(db, PRODUCTORA).rpc("scout_save_artist", { p_artist: U1 })).rejects.toThrow(/solo_profesionales_verificados/);
    await expect(as.user(db, PRODUCTORA).rpc("proposal_save_draft", { p_artist: U1, p_kind: "evento", p_objective: "xxxxxxxxxxxx", p_message: "x".repeat(30) }))
      .rejects.toThrow(/solo_profesionales_verificados/);
    // Nadie puede darse el rol a sí mismo escribiendo en la tabla.
    await expect(sqlAs(db, { userId: PRODUCTORA, role: "authenticated" }, `insert into public.user_roles (user_id, role) values ('${PRODUCTORA}', 'scout')`))
      .rejects.toThrow();
  });

  it("solo moderación revisa, con motivo; la aprobación otorga el rol y queda auditada", async () => {
    const queue = await as.user(db, MOD).rpc<{ verifications: { id: string }[] }>("staff_queue");
    const id = queue.verifications[0]!.id;
    await expect(as.user(db, U1).rpc("staff_verification_review", { p_id: id, p_approve: true, p_note: "ok ok" })).rejects.toThrow(/permiso_insuficiente/);
    await expect(as.user(db, MOD).rpc("staff_verification_review", { p_id: id, p_approve: true, p_note: "" })).rejects.toThrow(/motivo_requerido/);
    await as.user(db, MOD).rpc("staff_verification_review", { p_id: id, p_approve: true, p_note: "Revisamos el sitio y las redes de la productora" });
    await expect(as.user(db, PRODUCTORA).rpc("scout_save_artist", { p_artist: U1 })).resolves.toBeTruthy();
    const audit = await db.query<{ n: number }>(`select count(*)::int n from public.moderation_actions where action = 'verificacion_aprobada'`);
    expect(audit.rows[0]!.n).toBe(1);
  });
});

describe("propuestas", () => {
  let db: PGlite;
  beforeEach(async () => { db = await freshDb(); });

  it("un borrador no aparece como enviado; enviar es explícito; el artista decide si comparte su contacto", async () => {
    const d = await draft(db);
    expect((await proposals(db, U1)).received).toHaveLength(0);
    const rows = await sqlAs<{ id: string }>(db, { userId: U1, role: "authenticated" }, `select id from public.talent_proposals`);
    expect(rows).toHaveLength(0); // ni siquiera leyendo la tabla
    await as.user(db, SCOUT).rpc("proposal_send", { p_id: d.id });
    const rec = (await proposals(db, U1)).received;
    expect(rec).toHaveLength(1);
    expect(rec[0]!.scout).toMatchObject({ alias: "Scout_Norte", type: "productor" });
    await as.user(db, U1).rpc("proposal_respond", { p_id: d.id, p_accept: true, p_share_contact: false });
    expect((await proposals(db, SCOUT)).sent[0]).toMatchObject({ status: "aceptada", shared_contact: null });
  });

  it("el profesional no ve contactos privados ni en la búsqueda ni leyendo tablas", async () => {
    const found = await as.user(db, SCOUT).rpc<Record<string, unknown>[]>("talent_search", { p_style: null });
    expect(found.length).toBeGreaterThan(0);
    expect(JSON.stringify(found)).not.toMatch(/@demo\.ronda\.test/);
    const priv = await sqlAs(db, { userId: SCOUT, role: "authenticated" }, `select contact_email from public.profile_private where user_id <> '${SCOUT}'`);
    expect(priv).toHaveLength(0);
  });

  it("compartir contacto solo si el artista lo elige al aceptar", async () => {
    const d = await draft(db, U2);
    await as.user(db, SCOUT).rpc("proposal_send", { p_id: d.id });
    await as.user(db, U2).rpc("proposal_respond", { p_id: d.id, p_accept: true, p_share_contact: true });
    expect((await proposals(db, SCOUT)).sent[0]!.shared_contact).toBe("tano@demo.ronda.test");
  });

  it("límites: una propuesta abierta por artista, 5 envíos por día y bloqueos", async () => {
    await draft(db);
    await expect(draft(db)).rejects.toThrow(/propuesta_ya_abierta/);
    await as.user(db, U2).rpc("block_user", { p_user_id: SCOUT, p_block: true });
    await expect(draft(db, U2)).rejects.toThrow(/rival_no_disponible/);
    const ids = ["05", "06", "07", "08", "09", "0a"].map((x) => `00000000-0000-4000-8000-0000000000${x}`);
    const sent: string[] = [];
    for (const a of ids) {
      const p = await draft(db, a);
      sent.push(p.id);
    }
    for (const id of sent.slice(0, 5)) await as.user(db, SCOUT).rpc("proposal_send", { p_id: id });
    await expect(as.user(db, SCOUT).rpc("proposal_send", { p_id: sent[5] })).rejects.toThrow(/limite_de_contacto/);
  });
});

describe("reportes y moderación", () => {
  let db: PGlite;
  beforeEach(async () => { db = await freshDb(); });

  it("reportar, suspender con motivo y bloquear nuevas acciones de la cuenta suspendida", async () => {
    await as.user(db, U1).rpc("report_create", { p_target_alias: "Tano_Flow", p_battle_public_id: null, p_category: "acoso", p_detail: "Insultos en el chat de la batalla" });
    const q = await as.user(db, MOD).rpc<{ reports: { id: string; target: string }[] }>("staff_queue");
    expect(q.reports[0]!.target).toBe("Tano_Flow");
    await expect(as.user(db, U1).rpc("staff_queue")).rejects.toThrow(/permiso_insuficiente/);
    await as.user(db, MOD).rpc("staff_report_resolve", { p_id: q.reports[0]!.id, p_action: "suspension", p_reason: "Acoso verificado en el registro", p_days: 3 });
    await expect(as.user(db, U2).rpc("match_search_start", { p_availability: "ahora", p_accepts_wider: false })).rejects.toThrow(/cuenta_suspendida/);
    await expect(as.user(db, U2).rpc("challenge_create", { p_rival_id: U1, p_visibility: "publica" })).rejects.toThrow(/cuenta_suspendida/);
    // El reportante no ve datos de otros reportes ni sanciones ajenas.
    const s = await sqlAs(db, { userId: U1, role: "authenticated" }, `select * from public.sanctions`);
    expect(s).toHaveLength(0);
  });

  it("el tablero de operación es solo para administración y no inventa datos", async () => {
    await expect(as.user(db, MOD).rpc("admin_ops_dashboard", { p_days: 30 })).rejects.toThrow(/permiso_insuficiente/);
    const d = await as.user(db, ADMIN).rpc<{ funnel: Record<string, number>; costs: Record<string, number | null>; business: Record<string, number> }>("admin_ops_dashboard", { p_days: 30 });
    expect(d.funnel.cuentas).toBeGreaterThan(0);
    expect(d.costs.minutos_publicados).toBe(0);
    expect(d.costs.costo_por_batalla_medios).toBeNull();
    expect(d.business.planes_de_prueba_activos).toBe(1);
  });
});
