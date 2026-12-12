import { beforeEach, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { as, freshDb, U1, U2 } from "./helpers";

const RIMA = "00000000-0000-4000-8000-000000000005"; // nivel 1
const BETO = "00000000-0000-4000-8000-000000000006"; // nivel 2
const KALLE = "00000000-0000-4000-8000-000000000007"; // nivel 2
const FILO = "00000000-0000-4000-8000-000000000009"; // nivel 4
const VERSO = "00000000-0000-4000-8000-00000000000a"; // nivel 2

interface MatchStatus {
  status: string;
  rival: { alias: string; confirmed: boolean } | null;
  battle_public_id: string | null;
  searching_same_level: number;
}
interface LiveView {
  status: string;
  first_slot: number | null;
  theme: string | null;
  turn: { phase: string; active_slot?: number; round?: number };
  readiness: { slot: number; checked_in: boolean; ready: boolean }[];
  my_watch: number[];
  my_vote: number | null;
  result: { outcome: string; winner_slot: number | null; official: boolean; public_votes: Record<string, number> } | null;
}

const search = (db: PGlite, u: string, availability = "ahora", wider = false) =>
  as.user(db, u).rpc<MatchStatus>("match_search_start", { p_availability: availability, p_accepts_wider: wider });
const status = (db: PGlite, u: string) => as.user(db, u).rpc<MatchStatus>("match_status");
const live = (db: PGlite, u: string | null, id: string) => (u ? as.user(db, u) : as.anon(db)).rpc<LiveView>("battle_live_view", { p_public_id: id });
const OK_CHECKS = { camara: true, microfono: true, auriculares: true, conexion: true, beat: true };

/** Mueve en el tiempo los plazos de una batalla (simula que pasaron `secs` segundos). */
async function advance(db: PGlite, id: string, secs: number) {
  await db.query(
    `update public.battles set countdown_ends_at = countdown_ends_at - make_interval(secs => $2),
       started_at = started_at - make_interval(secs => $2), vote_closes_at = vote_closes_at - make_interval(secs => $2),
       scheduled_start_at = scheduled_start_at - make_interval(secs => $2) where public_id = $1`, [id, secs]);
  await db.query(`update public.battle_watch set last_ping_at = last_ping_at - make_interval(secs => least($2, 20))
    where battle_id = (select id from public.battles where public_id = $1)`, [id, secs]);
  await db.query(`update public.battle_transitions set at = at - make_interval(secs => $2)
    where battle_id = (select id from public.battles where public_id = $1)`, [id, secs]);
}

async function pairNow(db: PGlite, a = U1, b = U2): Promise<string> {
  await search(db, a);
  await search(db, b);
  await as.user(db, a).rpc("match_confirm", { p_accept: true });
  const s = await as.user(db, b).rpc<MatchStatus>("match_confirm", { p_accept: true });
  return s.battle_public_id!;
}

describe("búsqueda aleatoria por nivel", () => {
  let db: PGlite;
  beforeEach(async () => { db = await freshDb(); });

  it("sin rival muestra la situación real; una sola búsqueda activa; cancelar es idempotente", async () => {
    const s = await search(db, U1);
    expect(s).toMatchObject({ status: "buscando", rival: null, searching_same_level: 0 });
    const again = await search(db, U1, "acordar_horario");
    expect(again.status).toBe("buscando");
    await as.user(db, U1).rpc("match_search_cancel");
    await as.user(db, U1).rpc("match_search_cancel");
    expect((await status(db, U1)).status).toBe("cancelada");
  });

  it("solo empareja mismo nivel y misma disponibilidad; ampliar requiere aceptación de ambos", async () => {
    await search(db, U1); // nivel 2, ahora
    expect((await search(db, RIMA)).status).toBe("buscando"); // nivel 1
    expect((await search(db, BETO, "acordar_horario")).status).toBe("buscando"); // otra disponibilidad
    expect((await status(db, U1)).status).toBe("buscando");
    await as.user(db, U1).rpc("match_search_widen");
    expect((await status(db, U1)).status).toBe("buscando"); // Rima todavía no aceptó ampliar
    await as.user(db, RIMA).rpc("match_search_widen");
    const s = await status(db, RIMA);
    expect(s.status).toBe("reservada");
    expect(s.rival?.alias).toBe("MC_Luna");
  });

  it("dos personas que buscan a la vez nunca reservan al mismo rival", async () => {
    await search(db, U1);
    const [a, b] = await Promise.all([search(db, U2), search(db, BETO)]);
    const reserved = [a, b].filter((x) => x.status === "reservada");
    expect(reserved).toHaveLength(1);
    const n = await db.query<{ n: number }>(`select count(*)::int n from public.match_searches where status = 'reservada'`);
    expect(n.rows[0]!.n).toBe(2);
  });

  it("una sola confirmación no crea batalla; rechazar libera al rival, que sigue buscando", async () => {
    await search(db, U1);
    await search(db, U2);
    const one = await as.user(db, U1).rpc<MatchStatus>("match_confirm", { p_accept: true });
    expect(one).toMatchObject({ status: "reservada", battle_public_id: null });
    await as.user(db, U2).rpc("match_confirm", { p_accept: false });
    expect((await status(db, U1)).status).toBe("buscando");
    expect((await status(db, U2)).status).toBe("cancelada");
  });

  it("la reserva sin confirmación vence: quien confirmó sigue buscando", async () => {
    await search(db, U1);
    await search(db, U2);
    await as.user(db, U1).rpc("match_confirm", { p_accept: true });
    await db.query(`update public.match_searches set reserved_until = now() - interval '1 second'`);
    expect((await status(db, U1)).status).toBe("buscando");
    expect((await status(db, U2)).status).toBe("vencida");
  });

  it("confirmación bilateral «ahora» crea la batalla en preparación inmediata", async () => {
    const id = await pairNow(db);
    const v = await live(db, U1, id);
    expect(v.status).toBe("preparacion_inmediata");
    expect((await status(db, U2)).status).toBe("confirmada");
  });

  it("«acordar horario» crea la batalla con la agenda abierta", async () => {
    await search(db, U1, "acordar_horario");
    await search(db, U2, "acordar_horario");
    await as.user(db, U1).rpc("match_confirm", { p_accept: true });
    const s = await as.user(db, U2).rpc<MatchStatus>("match_confirm", { p_accept: true });
    expect((await live(db, U1, s.battle_public_id!)).status).toBe("programacion_pendiente");
  });

  it("no empareja a quien bloqueó al otro ni a quien ya está en vivo", async () => {
    await as.user(db, U1).rpc("block_user", { p_user_id: U2, p_block: true });
    await search(db, U1);
    expect((await search(db, U2)).status).toBe("buscando");
    await as.user(db, U1).rpc("match_search_cancel");
    await as.user(db, U2).rpc("match_search_cancel");
    await pairNow(db, KALLE, VERSO);
    await expect(search(db, KALLE)).rejects.toThrow(/alguien_ya_esta_en_vivo/);
  });
});

describe("batalla en vivo: preparación, turnos, voto y resultado", () => {
  let db: PGlite;
  let id: string;
  beforeEach(async () => {
    db = await freshDb();
    id = await pairNow(db);
  });

  it("«Estoy listo» exige la comprobación técnica; con ambos listos arranca la cuenta regresiva", async () => {
    await expect(as.user(db, U1).rpc("battle_set_ready", { p_public_id: id, p_ready: true, p_checks: { camara: true } }))
      .rejects.toThrow(/comprobacion_incompleta/);
    await as.user(db, U1).rpc("battle_set_ready", { p_public_id: id, p_ready: true, p_checks: OK_CHECKS });
    expect((await live(db, null, id)).status).toBe("preparacion_inmediata");
    await expect(as.user(db, BETO).rpc("battle_set_ready", { p_public_id: id, p_ready: true, p_checks: OK_CHECKS }))
      .rejects.toThrow(/batalla_no_encontrada/);
    await as.user(db, U2).rpc("battle_set_ready", { p_public_id: id, p_ready: true, p_checks: OK_CHECKS });
    const v = await live(db, null, id);
    expect(v.status).toBe("cuenta_regresiva");
    expect([1, 2]).toContain(v.first_slot);
    expect(v.theme).toBeTruthy();
  });

  it("el reloj del servidor ordena los turnos; recargar no lo reinicia; el voto exige ver ambos lados", async () => {
    for (const u of [U1, U2]) await as.user(db, u).rpc("battle_set_ready", { p_public_id: id, p_ready: true, p_checks: OK_CHECKS });
    await advance(db, id, 11);
    await as.anon(db).rpc("battle_tick", { p_public_id: id });
    let v = await live(db, BETO, id);
    expect(v.status).toBe("en_curso");
    expect(v.turn).toMatchObject({ phase: "turno", round: 1 });
    const first = v.turn.active_slot;
    // Beto mira el primer turno entero.
    await as.user(db, BETO).rpc("battle_watch_ping", { p_public_id: id });
    await advance(db, id, 30);
    await as.user(db, BETO).rpc("battle_watch_ping", { p_public_id: id });
    v = await live(db, BETO, id);
    expect(v.turn.active_slot).not.toBe(first); // la recarga calcula el mismo reloj
    // Los competidores no votan ni modifican turnos.
    await expect(as.user(db, U1).rpc("battle_watch_ping", { p_public_id: id })).resolves.toMatchObject({ counted: false });
    // Termina la batalla sin que Beto vea el segundo lado.
    await advance(db, id, 120);
    await as.anon(db).rpc("battle_tick", { p_public_id: id });
    expect((await live(db, null, id)).status).toBe("evaluacion");
    await expect(as.user(db, BETO).rpc("battle_vote", { p_public_id: id, p_slot: 1 })).rejects.toThrow(/visualizacion_insuficiente/);
    await expect(as.user(db, U1).rpc("battle_vote", { p_public_id: id, p_slot: 1 })).rejects.toThrow(/competidor_no_vota/);
  });

  it("un voto por persona; los parciales no se muestran; el resultado casual no es oficial y se aplica una vez", async () => {
    for (const u of [U1, U2]) await as.user(db, u).rpc("battle_set_ready", { p_public_id: id, p_ready: true, p_checks: OK_CHECKS });
    await advance(db, id, 11);
    for (const u of [BETO, KALLE]) await as.user(db, u).rpc("battle_watch_ping", { p_public_id: id });
    for (let t = 0; t < 4; t++) {
      await advance(db, id, 20);
      for (const u of [BETO, KALLE]) await as.user(db, u).rpc("battle_watch_ping", { p_public_id: id });
      await advance(db, id, 10);
    }
    await as.anon(db).rpc("battle_tick", { p_public_id: id });
    await as.user(db, BETO).rpc("battle_vote", { p_public_id: id, p_slot: 2 });
    await expect(as.user(db, BETO).rpc("battle_vote", { p_public_id: id, p_slot: 1 })).rejects.toThrow(/voto_duplicado/);
    await as.user(db, KALLE).rpc("battle_vote", { p_public_id: id, p_slot: 2 });
    const mid = await live(db, BETO, id);
    expect(mid).toMatchObject({ status: "evaluacion", my_vote: 2, result: null });
    const before = await db.query<{ rating: number }>(`select rating from public.competitive_ratings where user_id = $1`, [U2]);
    await advance(db, id, 61);
    await Promise.all([as.anon(db).rpc("battle_tick", { p_public_id: id }), as.anon(db).rpc("battle_tick", { p_public_id: id })]);
    const v = await live(db, null, id);
    expect(v.status).toBe("finalizada");
    expect(v.result).toMatchObject({ outcome: "ganador", winner_slot: 2, official: false, public_votes: { "1": 0, "2": 2 } });
    const after = await db.query<{ rating: number }>(`select rating from public.competitive_ratings where user_id = $1`, [U2]);
    expect(after.rows[0]!.rating).toBe(before.rows[0]!.rating);
    const n = await db.query<{ n: number }>(`select count(*)::int n from public.battle_transitions t join public.battles b on b.id = t.battle_id
      where b.public_id = $1 and t.to_status = 'finalizada'`, [id]);
    expect(n.rows[0]!.n).toBe(1);
    await expect(as.user(db, FILO).rpc("battle_vote", { p_public_id: id, p_slot: 1 })).rejects.toThrow(/votacion_cerrada/);
  });

  it("si no están listos a tiempo, la reserva inmediata vence sin resultado inventado", async () => {
    await as.user(db, U1).rpc("battle_set_ready", { p_public_id: id, p_ready: true, p_checks: OK_CHECKS });
    await advance(db, id, 11 * 60);
    expect(await as.anon(db).rpc("battle_tick", { p_public_id: id })).toBe("cancelada");
    const v = await live(db, null, id);
    expect(v.result).toBeNull();
    expect((await search(db, U1)).status).toBe("buscando"); // queda libre
  });
});

describe("batalla programada: check-in y ausencias", () => {
  let db: PGlite;
  let id: string;
  beforeEach(async () => {
    db = await freshDb();
    await search(db, U1, "acordar_horario");
    await search(db, U2, "acordar_horario");
    await as.user(db, U1).rpc("match_confirm", { p_accept: true });
    id = (await as.user(db, U2).rpc<MatchStatus>("match_confirm", { p_accept: true })).battle_public_id!;
    const start = new Date(Date.now() + 2 * 3600_000).toISOString();
    await as.user(db, U1).rpc("propose_schedule", { p_public_id: id, p_start_at: start, p_time_zone: "America/Argentina/Buenos_Aires", p_duration_minutes: 15 });
    await as.user(db, U2).rpc("respond_schedule", { p_public_id: id, p_version: 1, p_accept: true });
  });

  it("el check-in abre 10 minutos antes; con ambos presentes pasa a preparación", async () => {
    await expect(as.user(db, U1).rpc("battle_check_in", { p_public_id: id })).rejects.toThrow(/check_in_no_disponible/);
    await advance(db, id, 2 * 3600 - 5 * 60);
    await as.user(db, U1).rpc("battle_check_in", { p_public_id: id });
    expect((await live(db, null, id)).status).toBe("check_in");
    await as.user(db, U2).rpc("battle_check_in", { p_public_id: id });
    expect((await live(db, null, id)).status).toBe("preparacion");
  });

  it("si un competidor falta, queda «sin resultado» por ausencia, sin evaluación artística", async () => {
    await advance(db, id, 2 * 3600 - 5 * 60);
    await as.user(db, U1).rpc("battle_check_in", { p_public_id: id });
    await advance(db, id, 11 * 60);
    expect(await as.anon(db).rpc("battle_tick", { p_public_id: id })).toBe("sin_resultado");
    const v = await live(db, null, id);
    expect(v.result).toMatchObject({ outcome: "ausencia", winner_slot: null, official: false });
  });
});
