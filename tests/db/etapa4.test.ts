import { beforeEach, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { as, freshDb, ADMIN, U1, U3 } from "./helpers";

const J1 = "00000000-0000-4000-8000-00000000000b";
const J2 = "00000000-0000-4000-8000-00000000000c";
const J3 = "00000000-0000-4000-8000-00000000000d";
const BETO = "00000000-0000-4000-8000-000000000006";
const FILO = "00000000-0000-4000-8000-000000000009";
const SLUG = "copa-relampago-prueba";
const OK_CHECKS = { camara: true, microfono: true, auriculares: true };
const SCORES_A = { "1": { tecnica: 8, flow: 7, creatividad: 8, respuesta: 7 }, "2": { tecnica: 6, flow: 6, creatividad: 7, respuesta: 6 } };

interface Match {
  id: string;
  round: number;
  position: number;
  a: { alias: string } | null;
  b: { alias: string } | null;
  winner: "a" | "b" | null;
  decided_by: string | null;
  battle: { public_id: string; status: string; judges: number } | null;
}
interface Bracket { draw: { seed: string } | null; matches: Match[]; champion: string | null; rubric_frozen_at: string | null }

const bracket = (db: PGlite) => as.anon(db).rpc<Bracket>("tournament_bracket", { p_slug: SLUG });
const admin = (db: PGlite) => as.user(db, ADMIN);
const idOf = async (db: PGlite, alias: string) =>
  (await db.query<{ id: string }>(`select id from public.profiles where alias = $1`, [alias])).rows[0]!.id;

async function advance(db: PGlite, id: string, secs: number) {
  await db.query(
    `update public.battles set countdown_ends_at = countdown_ends_at - make_interval(secs => $2),
       started_at = started_at - make_interval(secs => $2), vote_closes_at = vote_closes_at - make_interval(secs => $2),
       scheduled_start_at = scheduled_start_at - make_interval(secs => $2) where public_id = $1`, [id, secs]);
  await db.query(`update public.battle_transitions set at = at - make_interval(secs => $2)
    where battle_id = (select id from public.battles where public_id = $1)`, [id, secs]);
}

/** Juega un cruce de punta a punta hasta la evaluación (formato corto de la copa relámpago). */
async function playToEvaluation(db: PGlite, m: Match): Promise<{ id: string; a: string; b: string }> {
  const id = m.battle!.public_id;
  for (const j of [J1, J2, J3]) await admin(db).rpc("admin_assign_judge", { p_public_id: id, p_judge: j });
  const a = await idOf(db, m.a!.alias);
  const b = await idOf(db, m.b!.alias);
  for (const u of [a, b]) await as.user(db, u).rpc("battle_choose_mode", { p_public_id: id, p_choice: "ahora" });
  for (const u of [a, b]) await as.user(db, u).rpc("battle_set_ready", { p_public_id: id, p_ready: true, p_checks: OK_CHECKS });
  await advance(db, id, 11);
  await as.anon(db).rpc("battle_tick", { p_public_id: id });
  await advance(db, id, 41);
  expect(await as.anon(db).rpc("battle_tick", { p_public_id: id })).toBe("evaluacion");
  return { id, a, b };
}

describe("sorteo y llave", () => {
  let db: PGlite;
  beforeEach(async () => { db = await freshDb(); });

  it("solo un administrador sortea; la semilla se publica y el orden es reproducible", async () => {
    await expect(as.user(db, U1).rpc("admin_tournament_start", { p_slug: SLUG, p_seed: "x" })).rejects.toThrow(/permiso_insuficiente/);
    await expect(admin(db).rpc("admin_tournament_transition", { p_slug: SLUG, p_event: "iniciar" })).rejects.toThrow(/usar_sorteo/);
    await admin(db).rpc("admin_tournament_start", { p_slug: SLUG, p_seed: "ronda-2026" });
    const br = await bracket(db);
    expect(br.draw?.seed).toBe("ronda-2026");
    expect(br.rubric_frozen_at).toBeTruthy();
    expect(br.matches).toHaveLength(7);
    // Reproducible: mismo orden con md5(semilla || id).
    const expected = await db.query<{ u: string }>(`select r.user_id u from public.tournament_registrations r join public.tournaments t on t.id = r.tournament_id
      where t.slug = $1 and r.status = 'confirmada' order by md5('ronda-2026' || r.user_id::text)`, [SLUG]);
    const drawn = await db.query<{ o: string[] }>(`select drawn_order o from public.tournament_draws d join public.tournaments t on t.id = d.tournament_id where t.slug = $1`, [SLUG]);
    expect(drawn.rows[0]!.o).toEqual(expected.rows.map((r) => r.u));
  });

  it("7 inscriptos en llave de 8: un pase directo sin batalla y tres cruces con página propia", async () => {
    await admin(db).rpc("admin_tournament_start", { p_slug: SLUG, p_seed: "s1" });
    const r1 = (await bracket(db)).matches.filter((m) => m.round === 1);
    const byes = r1.filter((m) => m.decided_by === "bye");
    expect(byes).toHaveLength(1);
    expect(byes[0]!.battle).toBeNull();
    expect(r1.filter((m) => m.battle?.status === "rival_confirmado")).toHaveLength(3);
    // El ganador del bye ya ocupa su lugar en la semifinal.
    const semis = (await bracket(db)).matches.filter((m) => m.round === 2);
    expect(semis.some((m) => m.a || m.b)).toBe(true);
  });

  it("«Batallar ahora» en un cruce exige los jurados asignados", async () => {
    await admin(db).rpc("admin_tournament_start", { p_slug: SLUG, p_seed: "s1" });
    const m = (await bracket(db)).matches.find((x) => x.round === 1 && x.battle)!;
    const a = await idOf(db, m.a!.alias);
    await expect(as.user(db, a).rpc("battle_choose_mode", { p_public_id: m.battle!.public_id, p_choice: "ahora" }))
      .rejects.toThrow(/jurados_no_disponibles/);
    await expect(admin(db).rpc("admin_assign_judge", { p_public_id: m.battle!.public_id, p_judge: BETO })).rejects.toThrow(/no_es_jurado/);
  });
});

describe("jurados, resultado oficial y avance", () => {
  let db: PGlite;
  let m: Match;
  beforeEach(async () => {
    db = await freshDb();
    await admin(db).rpc("admin_tournament_start", { p_slug: SLUG, p_seed: "s1" });
    m = (await bracket(db)).matches.find((x) => x.round === 1 && x.battle)!;
  });

  it("un jurado no asignado o una evaluación duplicada son rechazados; faltando evaluaciones el resultado queda pendiente", async () => {
    const { id } = await playToEvaluation(db, m);
    await expect(as.user(db, FILO).rpc("judge_submit_evaluation", { p_public_id: id, p_scores: SCORES_A })).rejects.toThrow(/jurado_no_asignado/);
    await expect(as.user(db, J1).rpc("judge_submit_evaluation", { p_public_id: id, p_scores: { "1": { tecnica: 11 } } })).rejects.toThrow(/puntaje_invalido/);
    await as.user(db, J1).rpc("judge_submit_evaluation", { p_public_id: id, p_scores: SCORES_A });
    await expect(as.user(db, J1).rpc("judge_submit_evaluation", { p_public_id: id, p_scores: SCORES_A })).rejects.toThrow(/evaluacion_duplicada/);
    await advance(db, id, 61);
    expect(await as.anon(db).rpc("battle_tick", { p_public_id: id })).toBe("evaluacion"); // «Resultado pendiente»
    const info = await as.anon(db).rpc<{ evaluations: number; evaluations_detail: unknown }>("championship_battle_info", { p_public_id: id });
    expect(info.evaluations).toBe(1);
    expect(info.evaluations_detail).toBeNull(); // no se muestran antes del resultado oficial
  });

  it("con las tres evaluaciones: resultado oficial, Elo una sola vez y el ganador avanza exactamente una vez", async () => {
    const { id, a } = await playToEvaluation(db, m);
    await advance(db, id, 61);
    const before = await db.query<{ rating: number }>(`select rating from public.competitive_ratings where user_id = $1`, [a]);
    await as.user(db, J1).rpc("judge_submit_evaluation", { p_public_id: id, p_scores: SCORES_A });
    await as.user(db, J2).rpc("judge_submit_evaluation", { p_public_id: id, p_scores: SCORES_A });
    // Tercer jurado vota por la esquina B: 2 a 1.
    await as.user(db, J3).rpc("judge_submit_evaluation", { p_public_id: id, p_scores: { "1": SCORES_A["2"], "2": SCORES_A["1"] } });
    for (let i = 0; i < 3; i++) await as.anon(db).rpc("battle_tick", { p_public_id: id });
    const br = await bracket(db);
    const done = br.matches.find((x) => x.id === m.id)!;
    expect(done).toMatchObject({ winner: "a", decided_by: "jurado" });
    const after = await db.query<{ rating: number }>(`select rating from public.competitive_ratings where user_id = $1`, [a]);
    expect(after.rows[0]!.rating).toBeGreaterThan(before.rows[0]!.rating);
    const n = await db.query<{ n: number }>(`select count(*)::int n from public.rating_changes rc join public.battles b on b.id = rc.battle_id where b.public_id = $1`, [id]);
    expect(n.rows[0]!.n).toBe(2);
    const adv = await db.query<{ n: number }>(`select count(*)::int n from public.bracket_audit where match_id = $1 and action = 'avance'`, [m.id]);
    expect(adv.rows[0]!.n).toBe(1);
    // El ganador ocupa su lugar en la ronda siguiente.
    const parent = br.matches.find((x) => x.round === 2 && x.position === Math.floor(m.position / 2))!;
    expect([parent.a?.alias, parent.b?.alias]).toContain(m.a!.alias);
    const info = await as.anon(db).rpc<{ evaluations_detail: unknown[] }>("championship_battle_info", { p_public_id: id });
    expect(info.evaluations_detail).toHaveLength(3);
  });

  it("una impugnación activa frena el avance hasta que un administrador la resuelve con motivo", async () => {
    const { id, b } = await playToEvaluation(db, m);
    await as.user(db, b).rpc("battle_dispute_open", { p_public_id: id, p_reason: "Se cortó mi audio en la segunda ronda" });
    await advance(db, id, 61);
    for (const j of [J1, J2, J3]) await as.user(db, j).rpc("judge_submit_evaluation", { p_public_id: id, p_scores: SCORES_A });
    expect(await as.anon(db).rpc("battle_tick", { p_public_id: id })).toBe("evaluacion");
    const ops = await admin(db).rpc<{ disputes: { id: string }[] }>("admin_tournament_ops", { p_slug: SLUG });
    await expect(admin(db).rpc("admin_dispute_resolve", { p_id: ops.disputes[0]!.id, p_resolution: "" })).rejects.toThrow(/motivo_requerido/);
    await admin(db).rpc("admin_dispute_resolve", { p_id: ops.disputes[0]!.id, p_resolution: "Revisado el registro: el corte fue de 2 s, se mantiene." });
    expect((await bracket(db)).matches.find((x) => x.id === m.id)!.winner).toBe("a");
  });

  it("ausencia de un competidor: avance administrativo sin puntos ni evaluación inventada", async () => {
    const id = m.battle!.public_id;
    const a = await idOf(db, m.a!.alias);
    const b = await idOf(db, m.b!.alias);
    const start = new Date(Date.now() + 2 * 3600_000).toISOString();
    for (const u of [a, b]) await as.user(db, u).rpc("battle_choose_mode", { p_public_id: id, p_choice: "programar" });
    await as.user(db, a).rpc("propose_schedule", { p_public_id: id, p_start_at: start, p_time_zone: "America/Argentina/Buenos_Aires", p_duration_minutes: 15 });
    await as.user(db, b).rpc("respond_schedule", { p_public_id: id, p_version: 1, p_accept: true });
    await advance(db, id, 2 * 3600 - 5 * 60);
    await as.user(db, b).rpc("battle_check_in", { p_public_id: id });
    await advance(db, id, 11 * 60);
    await as.anon(db).rpc("battle_tick", { p_public_id: id });
    const done = (await bracket(db)).matches.find((x) => x.id === m.id)!;
    expect(done).toMatchObject({ winner: "b", decided_by: "ausencia" });
    const rc = await db.query<{ n: number }>(`select count(*)::int n from public.rating_changes`);
    expect(rc.rows[0]!.n).toBe(0);
  });

  it("intervención administrativa exige motivo y queda auditada; el resultado no se aplica dos veces", async () => {
    const a = await idOf(db, m.a!.alias);
    await expect(admin(db).rpc("admin_match_advance", { p_match: m.id, p_winner: a, p_reason: "" })).rejects.toThrow(/motivo_requerido/);
    await admin(db).rpc("admin_match_advance", { p_match: m.id, p_winner: a, p_reason: "Rival se retiró por lesión" });
    await expect(admin(db).rpc("admin_match_advance", { p_match: m.id, p_winner: a, p_reason: "otra vez" })).rejects.toThrow(/resultado_ya_aplicado/);
    const audit = await db.query<{ reason: string }>(`select reason from public.bracket_audit where match_id = $1 and action = 'avance'`, [m.id]);
    expect(audit.rows.map((r) => r.reason)).toEqual(["Rival se retiró por lesión"]);
  });
});

describe("campeón, ranking y cancelación", () => {
  it("jugar todos los cruces corona un campeón y finaliza el campeonato", async () => {
    const db = await freshDb();
    await admin(db).rpc("admin_tournament_start", { p_slug: SLUG, p_seed: "final" });
    for (let guard = 0; guard < 10; guard++) {
      const open = (await bracket(db)).matches.filter((x) => x.battle && !x.winner && x.battle.status === "rival_confirmado");
      if (open.length === 0) break;
      for (const m of open) {
        await admin(db).rpc("admin_match_advance", { p_match: m.id, p_winner: await idOf(db, m.a!.alias), p_reason: "Prueba de llave completa" });
      }
    }
    const br = await bracket(db);
    expect(br.champion).toBeTruthy();
    const t = await as.anon(db).rpc<{ status: string }>("tournament_detail", { p_slug: SLUG });
    expect(t.status).toBe("finalizado");
    const prof = await as.anon(db).rpc<{ titles: { slug: string }[] }>("artist_profile", { p_alias: br.champion });
    expect(prof.titles.map((x) => x.slug)).toContain(SLUG);
  });

  it("cancelar un campeonato abre compensaciones para los inscriptos confirmados", async () => {
    const db = await freshDb();
    await admin(db).rpc("admin_tournament_transition", { p_slug: "copa-prueba-nivel-1-2", p_event: "cancelar", p_reason: "Sin sede técnica" });
    const c = await db.query<{ n: number }>(`select count(*)::int n from public.tournament_compensations c join public.tournaments t on t.id = c.tournament_id where t.slug = 'copa-prueba-nivel-1-2'`);
    expect(c.rows[0]!.n).toBe(3);
  });

  it("el ranking es público y no incluye jurados ni administradores", async () => {
    const db = await freshDb();
    const r = await as.anon(db).rpc<{ alias: string }[]>("ranking");
    const aliases = r.map((x) => x.alias);
    expect(aliases).toContain("Doble_Filo");
    expect(aliases).not.toContain("Jurado_Uno");
    expect(aliases).not.toContain("Admin_Demo");
    expect(aliases).not.toContain((await db.query<{ alias: string }>(`select alias from public.profiles where id = $1`, [U3])).rows[0]!.alias);
  });
});
