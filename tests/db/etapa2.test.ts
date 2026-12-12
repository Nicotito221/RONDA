import { beforeEach, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { as, freshDb, sqlAs, U1, U2, U3, ADMIN } from "./helpers";

const RIMA = "00000000-0000-4000-8000-000000000005";
const FILO = "00000000-0000-4000-8000-000000000009";
const H = 3600_000;
const iso = (ms: number) => new Date(ms).toISOString();

async function pay(db: PGlite, userId: string) {
  const b = await as.user(db, userId).rpc<{ subscription_id: string }>("billing_begin_checkout", { p_plan_code: "competidor", p_provider: "mercadopago" });
  await as.service(db).rpc("billing_attach_provider_subscription", { p_subscription_id: b.subscription_id, p_provider_subscription_id: `pre-${userId}`, p_checkout_url: "x" });
  await as.service(db).rpc("billing_apply_payment_snapshot", {
    p_subscription_id: b.subscription_id, p_provider_payment_id: `pay-${userId}`, p_status: "aprobado", p_provider_status: "approved",
    p_amount: 100, p_currency: "ARS", p_paid_at: iso(Date.now()), p_provider_updated_at: iso(Date.now()),
  });
}

async function challengeAccepted(db: PGlite, from: string, to: string, visibility = "publica"): Promise<string> {
  const c = await as.user(db, from).rpc<{ challenge_id: string }>("challenge_create", { p_rival_id: to, p_visibility: visibility });
  const r = await as.user(db, to).rpc<{ public_id: string }>("challenge_respond", { p_challenge_id: c.challenge_id, p_accept: true });
  return r.public_id;
}

interface EventView {
  status: string;
  scheduled_start_at: string | null;
  attendance_count: number;
  participants: { alias: string; choice: string | null }[];
  pending_proposal: { version: number } | null;
}
const view = (db: PGlite, userId: string | null, id: string) =>
  (userId ? as.user(db, userId) : as.anon(db)).rpc<EventView | null>("battle_event_view", { p_public_id: id });

describe("onboarding", () => {
  let db: PGlite;
  beforeEach(async () => { db = await freshDb(); });

  it("exige mayoría de edad, reglas vigentes, zona IANA y alias libre", async () => {
    const base = { p_alias: "Sol_Nueva", p_country: "uy", p_time_zone: "America/Montevideo", p_interests: ["trap"], p_experience: "nuevo", p_adult: true, p_rules_version: "2026-12" };
    const me = as.user(db, U3);
    await expect(me.rpc("complete_onboarding", { ...base, p_adult: false })).rejects.toThrow(/debe_ser_mayor/);
    await expect(me.rpc("complete_onboarding", { ...base, p_rules_version: "vieja" })).rejects.toThrow(/reglas_no_aceptadas/);
    await expect(me.rpc("complete_onboarding", { ...base, p_time_zone: "-03:00" })).rejects.toThrow(/zona_horaria_invalida/);
    await expect(me.rpc("complete_onboarding", { ...base, p_alias: "mc_luna" })).rejects.toThrow(/alias_en_uso/);
    const p = await me.rpc<{ onboarded: boolean; country: string; alias: string }>("complete_onboarding", base);
    expect(p).toMatchObject({ onboarded: true, country: "UY", alias: "Sol_Nueva" });
  });

  it("no se puede desafiar sin completar el perfil", async () => {
    await expect(as.user(db, U3).rpc("challenge_create", { p_rival_id: U1 })).rejects.toThrow(/completa_tu_perfil/);
    await expect(as.user(db, U1).rpc("challenge_create", { p_rival_id: U3 })).rejects.toThrow(/rival_no_disponible/);
  });
});

describe("desafíos y elección ahora / programar", () => {
  let db: PGlite;
  beforeEach(async () => { db = await freshDb(); });

  it("un desafío pendiente por par; bloqueos impiden desafiar", async () => {
    await as.user(db, U1).rpc("challenge_create", { p_rival_id: U2 });
    await expect(as.user(db, U2).rpc("challenge_create", { p_rival_id: U1 })).rejects.toThrow(/desafio_ya_pendiente/);
    await as.user(db, RIMA).rpc("block_user", { p_user_id: U1, p_block: true });
    await expect(as.user(db, U1).rpc("challenge_create", { p_rival_id: RIMA })).rejects.toThrow(/rival_no_disponible/);
  });

  it("solo quien recibe puede aceptar; aceptar crea la batalla con rival confirmado", async () => {
    const c = await as.user(db, U1).rpc<{ challenge_id: string }>("challenge_create", { p_rival_id: U2 });
    await expect(as.user(db, U1).rpc("challenge_respond", { p_challenge_id: c.challenge_id, p_accept: true })).rejects.toThrow(/desafio_no_encontrado/);
    const r = await as.user(db, U2).rpc<{ public_id: string }>("challenge_respond", { p_challenge_id: c.challenge_id, p_accept: true });
    expect((await view(db, U1, r.public_id))!.status).toBe("rival_confirmado");
  });

  it("muestra qué eligió cada uno y solo avanza cuando coinciden", async () => {
    const id = await challengeAccepted(db, U1, U2);
    await as.user(db, U1).rpc("battle_choose_mode", { p_public_id: id, p_choice: "ahora" });
    let v = await view(db, U2, id);
    expect(v!.status).toBe("rival_confirmado");
    expect(v!.participants.map((p) => p.choice)).toEqual(["ahora", null]);
    await as.user(db, U2).rpc("battle_choose_mode", { p_public_id: id, p_choice: "programar" });
    expect((await view(db, U2, id))!.status).toBe("rival_confirmado");
    await as.user(db, U2).rpc("battle_choose_mode", { p_public_id: id, p_choice: "ahora" });
    v = await view(db, U2, id);
    expect(v!.status).toBe("preparacion_inmediata");
    const access = await as.user(db, U1).rpc<{ allowed: boolean; role: string }>("media_request_access", { p_public_id: id });
    expect(access).toMatchObject({ allowed: true, role: "competidor" });
  });

  it("nadie queda en dos batallas en vivo a la vez", async () => {
    const a = await challengeAccepted(db, U1, U2);
    for (const u of [U1, U2]) await as.user(db, u).rpc("battle_choose_mode", { p_public_id: a, p_choice: "ahora" });
    const b = await challengeAccepted(db, U1, RIMA);
    await as.user(db, U1).rpc("battle_choose_mode", { p_public_id: b, p_choice: "ahora" });
    await expect(as.user(db, RIMA).rpc("battle_choose_mode", { p_public_id: b, p_choice: "ahora" })).rejects.toThrow(/alguien_ya_esta_en_vivo/);
  });
});

describe("agenda", () => {
  let db: PGlite;
  let id: string;
  beforeEach(async () => {
    db = await freshDb();
    id = await challengeAccepted(db, U1, U2);
    for (const u of [U1, U2]) await as.user(db, u).rpc("battle_choose_mode", { p_public_id: id, p_choice: "programar" });
  });
  const propose = (userId: string, startMs: number, battle = id) =>
    as.user(db, userId).rpc<{ version: number }>("propose_schedule", { p_public_id: battle, p_start_at: iso(startMs), p_time_zone: "America/Argentina/Buenos_Aires", p_duration_minutes: 15 });

  it("una sola aceptación no confirma; la segunda sobre la misma versión sí", async () => {
    const start = Date.now() + 48 * H;
    const p = await propose(U1, start);
    expect((await view(db, U1, id))!.status).toBe("programacion_pendiente");
    await expect(as.user(db, U1).rpc("respond_schedule", { p_public_id: id, p_version: p.version, p_accept: true })).rejects.toThrow(/esperando_al_rival/);
    await as.user(db, U2).rpc("respond_schedule", { p_public_id: id, p_version: p.version, p_accept: true });
    const v = await view(db, U1, id);
    expect(v!.status).toBe("programada");
    expect(new Date(v!.scheduled_start_at!).getTime()).toBe(start);
  });

  it("aceptar una versión reemplazada falla (contrapropuesta)", async () => {
    const p1 = await propose(U1, Date.now() + 48 * H);
    const p2 = await propose(U2, Date.now() + 50 * H);
    expect(p2.version).toBe(p1.version + 1);
    await expect(as.user(db, U2).rpc("respond_schedule", { p_public_id: id, p_version: p1.version, p_accept: true })).rejects.toThrow(/version_desactualizada/);
    await as.user(db, U1).rpc("respond_schedule", { p_public_id: id, p_version: p2.version, p_accept: true });
    expect((await view(db, U1, id))!.status).toBe("programada");
  });

  it("una reprogramación conserva la cita vigente hasta que ambos aceptan la nueva", async () => {
    const first = Date.now() + 48 * H;
    const p = await propose(U1, first);
    await as.user(db, U2).rpc("respond_schedule", { p_public_id: id, p_version: p.version, p_accept: true });
    const re = await propose(U2, Date.now() + 72 * H);
    let v = await view(db, U1, id);
    expect(v!.status).toBe("programada");
    expect(new Date(v!.scheduled_start_at!).getTime()).toBe(first);
    expect(v!.pending_proposal?.version).toBe(re.version);
    await as.user(db, U1).rpc("respond_schedule", { p_public_id: id, p_version: re.version, p_accept: false });
    v = await view(db, U1, id);
    expect(new Date(v!.scheduled_start_at!).getTime()).toBe(first);
  });

  it("una propuesta vencida no se puede aceptar", async () => {
    const p = await propose(U1, Date.now() + 48 * H);
    await db.query("update public.battle_proposals set expires_at = now() - interval '1 minute', created_at = now() - interval '25 hours'");
    await expect(as.user(db, U2).rpc("respond_schedule", { p_public_id: id, p_version: p.version, p_accept: true })).rejects.toThrow(/propuesta_vencida/);
  });

  it("impide solapes con la agenda de cualquiera de los dos, incluidos los márgenes", async () => {
    const start = Date.now() + 48 * H;
    const p = await propose(U1, start);
    await as.user(db, U2).rpc("respond_schedule", { p_public_id: id, p_version: p.version, p_accept: true });
    // Otra batalla de Tano con Rima, 25 minutos después: pisa preparación/margen.
    const other = await challengeAccepted(db, RIMA, U2);
    for (const u of [RIMA, U2]) await as.user(db, u).rpc("battle_choose_mode", { p_public_id: other, p_choice: "programar" });
    const q = await propose(RIMA, start + 25 * 60_000, other);
    await expect(as.user(db, U2).rpc("respond_schedule", { p_public_id: other, p_version: q.version, p_accept: true }))
      .rejects.toThrow(/solapa_con_la_agenda_de_un_participante/);
    await expect(propose(U2, start + 25 * 60_000, other)).rejects.toThrow(/solapa_con_tu_agenda/);
    const ok = await propose(RIMA, start + 60 * 60_000, other);
    await as.user(db, U2).rpc("respond_schedule", { p_public_id: other, p_version: ok.version, p_accept: true });
  });

  it("rechaza horarios demasiado cercanos", async () => {
    await expect(propose(U1, Date.now() + 5 * 60_000)).rejects.toThrow(/horario_muy_cercano/);
  });

  it("la sala de una batalla programada abre recién con el check-in", async () => {
    const p = await propose(U1, Date.now() + 48 * H);
    await as.user(db, U2).rpc("respond_schedule", { p_public_id: id, p_version: p.version, p_accept: true });
    const r = await as.user(db, U1).rpc<{ allowed: boolean; error: string }>("media_request_access", { p_public_id: id });
    expect(r).toMatchObject({ allowed: false, error: "sala_no_abierta" });
  });
});

describe("página del encuentro y asistencia", () => {
  let db: PGlite;
  beforeEach(async () => { db = await freshDb(); });

  it("una batalla pública se ve sin cuenta; confirmar asistencia exige cuenta y es un conteo aparte", async () => {
    const id = await challengeAccepted(db, U1, U2);
    expect((await view(db, null, id))!.participants).toHaveLength(2);
    await expect(as.anon(db).rpc("toggle_attendance", { p_public_id: id })).rejects.toThrow(/permission denied/);
    const r = await as.user(db, RIMA).rpc<{ going: boolean; count: number }>("toggle_attendance", { p_public_id: id });
    expect(r).toEqual({ going: true, count: 1 });
    expect((await view(db, null, id))!.attendance_count).toBe(1);
    expect(await as.user(db, RIMA).rpc("toggle_attendance", { p_public_id: id })).toEqual({ going: false, count: 0 });
  });

  it("una batalla privada no se ve aunque se conozca el enlace, y las propuestas solo las ven los participantes", async () => {
    const id = await challengeAccepted(db, U1, U2, "privada");
    expect(await view(db, RIMA, id)).toBeNull();
    expect(await view(db, null, id)).toBeNull();
    const rows = await sqlAs(db, { role: "authenticated", userId: RIMA }, "select * from public.battle_proposals");
    expect(rows).toHaveLength(0);
  });

  it("la cancelación se refleja en el enlace", async () => {
    const id = await challengeAccepted(db, U1, U2);
    await as.user(db, U2).rpc("cancel_battle", { p_public_id: id, p_reason: "Me surgió algo" });
    expect((await view(db, null, id))!.status).toBe("cancelada");
    await expect(as.user(db, RIMA).rpc("cancel_battle", { p_public_id: id, p_reason: "x" })).rejects.toThrow(/batalla_no_encontrada/);
  });
});

describe("campeonatos", () => {
  let db: PGlite;
  beforeEach(async () => { db = await freshDb(); });
  const register = (u: string, slug = "copa-prueba-nivel-1-2") => as.user(db, u).rpc<{ status: string; position?: number }>("tournament_register", { p_slug: slug });

  it("sin cobertura paga no hay inscripción; con cobertura sí, una sola vez", async () => {
    await expect(register(U1)).rejects.toThrow(/sin_cobertura_para_el_inicio/);
    await pay(db, U1);
    expect(await register(U1)).toEqual({ status: "confirmada" });
    await expect(register(U1)).rejects.toThrow(/ya_inscripto/);
  });

  it("la cobertura debe alcanzar la fecha de inicio del campeonato", async () => {
    await pay(db, U1);
    await db.query("update public.tournaments set starts_at = now() + interval '40 days', ends_at = now() + interval '41 days' where slug = 'copa-prueba-nivel-1-2'");
    await expect(register(U1)).rejects.toThrow(/sin_cobertura_para_el_inicio/);
  });

  it("respeta el nivel permitido", async () => {
    await pay(db, FILO); // nivel 4
    await expect(register(FILO)).rejects.toThrow(/no_elegible_nivel/);
  });

  it("con el cupo completo va a lista de espera, y retirarse promueve al siguiente con cobertura", async () => {
    await pay(db, U1);
    expect(await register(U1, "torneo-prueba-completo")).toEqual({ status: "lista_espera", position: 1 });
    await pay(db, RIMA);
    // Rima ya está confirmada en el torneo completo (sembrado): se retira y pasa Luna.
    const w = await as.user(db, RIMA).rpc<{ promoted: boolean }>("tournament_withdraw", { p_slug: "torneo-prueba-completo" });
    expect(w.promoted).toBe(true);
    const d = await as.user(db, U1).rpc<{ my_status: string; seats_taken: number }>("tournament_detail", { p_slug: "torneo-prueba-completo" });
    expect(d).toMatchObject({ my_status: "confirmada", seats_taken: 8 });
  });

  it("las últimas plazas no se asignan a más personas que el cupo", async () => {
    // Aislar del límite de torneos del plan: la copa relámpago sembrada (etapa 4) no cuenta acá.
    await db.query(`delete from public.tournament_registrations where tournament_id = (select id from public.tournaments where slug = 'copa-relampago-prueba')`);
    // Dejar 2 plazas libres: hay 3 sembradas de 8 → ocupar 3 más directamente.
    await db.query(`insert into public.tournament_registrations (tournament_id, user_id, status, confirmed_at)
      select t.id, u, 'confirmada', now() from public.tournaments t, unnest(array['${U1}','${ADMIN}','${FILO}']::uuid[]) u
      where t.slug = 'copa-prueba-nivel-1-2' on conflict do nothing`);
    const rest = [U2, "00000000-0000-4000-8000-000000000007", "00000000-0000-4000-8000-00000000000a"];
    for (const u of rest) await pay(db, u);
    const results = await Promise.allSettled(rest.map((u) => register(u)));
    const statuses = results.map((r) => (r.status === "fulfilled" ? r.value.status : "error"));
    expect(statuses.filter((s) => s === "confirmada")).toHaveLength(2);
    expect(statuses.filter((s) => s === "lista_espera")).toHaveLength(1);
    const c = await db.query<{ n: number }>("select count(*)::int n from public.tournament_registrations r join public.tournaments t on t.id = r.tournament_id where t.slug = 'copa-prueba-nivel-1-2' and r.status = 'confirmada'");
    expect(c.rows[0]!.n).toBe(8);
  });

  it("la plaza confirmada se conserva si después se cancela la membresía", async () => {
    await pay(db, U1);
    await register(U1);
    await db.query(`update public.payments set status = 'reembolsado' where user_id = '${U1}'`);
    const d = await as.user(db, U1).rpc<{ my_status: string }>("tournament_detail", { p_slug: "copa-prueba-nivel-1-2" });
    expect(d.my_status).toBe("confirmada");
    // …pero sin cobertura no puede tomar nuevas plazas.
    const other = await as.user(db, U1).rpc<{ eligibility: string }>("tournament_detail", { p_slug: "torneo-prueba-completo" });
    expect(other.eligibility).toBe("sin_cobertura_para_el_inicio");
  });

  it("solo administradores crean y cambian campeonatos; iniciar exige el mínimo", async () => {
    const args = {
      p_slug: "nuevo-torneo", p_name: "Nuevo torneo de prueba", p_description: "", p_level_min: 1, p_level_max: 3, p_size: 8,
      p_min_participants: 4, p_registration_opens_at: iso(Date.now()), p_registration_closes_at: iso(Date.now() + 24 * H),
      p_starts_at: iso(Date.now() + 48 * H), p_ends_at: iso(Date.now() + 72 * H), p_rules_text: "Reglas", p_is_test_data: true,
    };
    await expect(as.user(db, U1).rpc("admin_tournament_create", args)).rejects.toThrow(/permiso_insuficiente/);
    await as.user(db, ADMIN).rpc("admin_tournament_create", args);
    // Un borrador no aparece en el catálogo público.
    const cat = await as.anon(db).rpc<{ slug: string }[]>("tournaments_catalog", {});
    expect(cat.map((t) => t.slug)).not.toContain("nuevo-torneo");
    const a = as.user(db, ADMIN);
    await a.rpc("admin_tournament_transition", { p_slug: "nuevo-torneo", p_event: "publicar" });
    await a.rpc("admin_tournament_transition", { p_slug: "nuevo-torneo", p_event: "abrir_inscripcion" });
    await a.rpc("admin_tournament_transition", { p_slug: "nuevo-torneo", p_event: "cerrar_inscripcion" });
    await expect(a.rpc("admin_tournament_transition", { p_slug: "nuevo-torneo", p_event: "iniciar" })).rejects.toThrow(/cupo_minimo_no_alcanzado/);
    await expect(a.rpc("admin_tournament_transition", { p_slug: "nuevo-torneo", p_event: "finalizar" })).rejects.toThrow(/transicion_invalida/);
    await expect(a.rpc("admin_tournament_transition", { p_slug: "nuevo-torneo", p_event: "cancelar" })).rejects.toThrow(/motivo_requerido/);
  });

  it("nadie escribe inscripciones directamente", async () => {
    await expect(sqlAs(db, { role: "authenticated", userId: U1 },
      "insert into public.tournament_registrations (tournament_id, user_id, status) select id, $1, 'confirmada' from public.tournaments limit 1", [U1]))
      .rejects.toThrow(/permission denied/);
  });
});
