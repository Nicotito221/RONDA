import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { requireProfile } from "@/lib/server/guards";
import { requestDb } from "@/lib/server/session";
import { errorCode, errorMessage } from "@/lib/errors";
import { BATTLE_STATUS_SHORT, DECIDED, roundName, type BracketMatch } from "@/lib/bracket-ui";
import { T_STATUS } from "@/lib/tournament-ui";

export const dynamic = "force-dynamic";
export const metadata = { title: "Operación del campeonato" };

interface OpsMatch extends BracketMatch { slot_a_id: string | null; slot_b_id: string | null; judge_ids: string[]; evaluations: number }
interface Ops {
  slug: string; name: string; status: string; judges_required: number;
  matches: OpsMatch[];
  judges: { id: string; alias: string }[];
  disputes: { id: string; public_id: string; reason: string; by: string; opened_at: string }[];
  compensations: { registration_id: string; alias: string; status: string; resolution: string | null }[];
}

async function run(slug: string, fn: string, args: Record<string, unknown>, ok: string) {
  const { db } = await requestDb();
  try {
    await db.rpc(fn, args);
  } catch (e) {
    redirect(`/admin/campeonatos/${slug}?error=${errorCode(e)}`);
  }
  redirect(`/admin/campeonatos/${slug}?ok=${ok}`);
}

async function start(fd: FormData) {
  "use server";
  const slug = String(fd.get("slug"));
  await run(slug, "admin_tournament_start", { p_slug: slug, p_seed: String(fd.get("seed") ?? "") }, "sorteo");
}
async function judge(fd: FormData) {
  "use server";
  const slug = String(fd.get("slug"));
  await run(slug, "admin_assign_judge", { p_public_id: String(fd.get("battle")), p_judge: String(fd.get("judge")), p_assign: fd.get("assign") === "1" }, "jurados");
}
async function advance(fd: FormData) {
  "use server";
  const slug = String(fd.get("slug"));
  await run(slug, "admin_match_advance", { p_match: String(fd.get("match")), p_winner: String(fd.get("winner")), p_reason: String(fd.get("reason") ?? "") }, "avance");
}
async function rebattle(fd: FormData) {
  "use server";
  const slug = String(fd.get("slug"));
  await run(slug, "admin_match_rebattle", { p_match: String(fd.get("match")), p_reason: String(fd.get("reason") ?? "") }, "reprogramado");
}
async function resolveDispute(fd: FormData) {
  "use server";
  const slug = String(fd.get("slug"));
  await run(slug, "admin_dispute_resolve", { p_id: String(fd.get("id")), p_resolution: String(fd.get("resolution") ?? "") }, "impugnacion");
}
async function resolveComp(fd: FormData) {
  "use server";
  const slug = String(fd.get("slug"));
  await run(slug, "admin_compensation_resolve", { p_registration: String(fd.get("id")), p_resolution: String(fd.get("resolution")), p_note: String(fd.get("note") ?? "") }, "compensacion");
}

const OK: Record<string, string> = {
  sorteo: "Sorteo publicado: la llave está armada y los cruces tienen su página.",
  jurados: "Jurados actualizados.",
  avance: "Avance administrativo registrado con su motivo.",
  reprogramado: "Se creó una batalla nueva para el cruce.",
  impugnacion: "Impugnación resuelta.",
  compensacion: "Compensación resuelta.",
};

export default async function Ops({ params, searchParams }: { params: Promise<{ slug: string }>; searchParams: Promise<{ error?: string; ok?: string }> }) {
  const { slug } = await params;
  const sp = await searchParams;
  const { db, me } = await requireProfile(`/admin/campeonatos/${slug}`);
  if (!me.roles.includes("administrador")) notFound();
  const o = await db.rpc<Ops | null>("admin_tournament_ops", { p_slug: slug });
  if (!o) notFound();
  const rounds = Math.max(1, ...o.matches.map((m) => m.round));
  const seedSuggestion = `ronda-${new Date().toISOString().slice(0, 10)}-${Math.random().toString(36).slice(2, 6)}`;
  const err = errorMessage(sp.error);
  const judgeAlias = (id: string) => o.judges.find((j) => j.id === id)?.alias ?? "?";

  return (
    <>
      <p className="eyebrow"><Link href="/admin/campeonatos">← Administración</Link></p>
      <h1>{o.name}</h1>
      <div className="row" style={{ marginBottom: "1rem" }}>
        <span className={`pill ${T_STATUS[o.status]?.tone ?? ""}`}>{T_STATUS[o.status]?.text ?? o.status}</span>
        <Link className="pill" href={`/campeonatos/${o.slug}`}>Ver página pública</Link>
      </div>
      {err && <div className="notice error" role="alert">{err}</div>}
      {sp.ok && OK[sp.ok] && <div className="notice ok" role="status">{OK[sp.ok]}</div>}

      {o.status === "inscripcion_cerrada" && (
        <form action={start} className="card accent stack">
          <h2 style={{ margin: 0 }}>Sortear e iniciar</h2>
          <p className="small muted" style={{ margin: 0 }}>
            La semilla se publica. El orden sale de md5(semilla || id) de cada inscripto confirmado; si faltan participantes, hay pases directos.
            La rúbrica queda congelada.
          </p>
          <input type="hidden" name="slug" value={o.slug} />
          <div className="field">
            <label htmlFor="seed">Semilla pública</label>
            <input id="seed" name="seed" type="text" defaultValue={seedSuggestion} maxLength={64} required />
          </div>
          <button className="btn block" type="submit">Sortear e iniciar</button>
        </form>
      )}

      {o.disputes.length > 0 && (
        <section className="card accent stack">
          <h2 style={{ margin: 0 }}>Impugnaciones abiertas</h2>
          {o.disputes.map((d) => (
            <form key={d.id} action={resolveDispute} className="stack">
              <p style={{ margin: 0 }}><strong>{d.by}</strong> en <Link href={`/b/${d.public_id}`}>el cruce</Link>: {d.reason}</p>
              <input type="hidden" name="slug" value={o.slug} /><input type="hidden" name="id" value={d.id} />
              <label className="sr-only" htmlFor={`res-${d.id}`}>Resolución</label>
              <input id={`res-${d.id}`} name="resolution" type="text" placeholder="Resolución (queda registrada)" required minLength={5} />
              <button className="btn secondary" type="submit">Resolver</button>
            </form>
          ))}
        </section>
      )}

      {o.matches.length > 0 && (
        <section className="stack" aria-labelledby="cruces">
          <h2 id="cruces">Cruces</h2>
          {o.matches.map((m) => (
            <article key={m.id} className="card stack">
              <div className="row" style={{ justifyContent: "space-between" }}>
                <strong>{roundName(m.round, rounds)} {m.position + 1}: {m.a?.alias ?? "por definir"} vs {m.b?.alias ?? (m.decided_by === "bye" ? "pase directo" : "por definir")}</strong>
                <span className="pill">{m.winner ? `Avanza ${m.winner === "a" ? m.a?.alias : m.b?.alias} · ${DECIDED[m.decided_by ?? ""] ?? ""}` : m.battle ? BATTLE_STATUS_SHORT[m.battle.status] : "Esperando"}</span>
              </div>
              {m.battle && !m.winner && (
                <>
                  <p className="small muted" style={{ margin: 0 }}>
                    <Link href={`/b/${m.battle.public_id}`}>Página del cruce</Link> · jurados {m.judge_ids.length}/{o.judges_required}
                    {m.battle.status === "evaluacion" && ` · evaluaciones ${m.evaluations}/${o.judges_required}`}
                  </p>
                  <div className="row">
                    {o.judges.map((j) => {
                      const on = m.judge_ids.includes(j.id);
                      return (
                        <form key={j.id} action={judge}>
                          <input type="hidden" name="slug" value={o.slug} /><input type="hidden" name="battle" value={m.battle!.public_id} />
                          <input type="hidden" name="judge" value={j.id} /><input type="hidden" name="assign" value={on ? "0" : "1"} />
                          <button className={`chip ${on ? "on" : ""}`} type="submit" aria-pressed={on}>{on ? "✓ " : "+ "}{j.alias}</button>
                        </form>
                      );
                    })}
                  </div>
                  <details>
                    <summary className="small">Incidencia: avance administrativo o volver a jugar</summary>
                    <form action={advance} className="stack" style={{ marginTop: "0.5rem" }}>
                      <input type="hidden" name="slug" value={o.slug} /><input type="hidden" name="match" value={m.id} />
                      <div className="field">
                        <label htmlFor={`w-${m.id}`}>Avanza</label>
                        <select id={`w-${m.id}`} name="winner">
                          {m.slot_a_id && <option value={m.slot_a_id}>{m.a?.alias}</option>}
                          {m.slot_b_id && <option value={m.slot_b_id}>{m.b?.alias}</option>}
                        </select>
                      </div>
                      <input name="reason" type="text" placeholder="Motivo (obligatorio, queda auditado)" required minLength={5} aria-label="Motivo" />
                      <button className="btn danger" type="submit">Avance administrativo (sin puntos)</button>
                    </form>
                    {["sin_resultado", "cancelada", "suspendida"].includes(m.battle.status) && (
                      <form action={rebattle} className="stack" style={{ marginTop: "0.75rem" }}>
                        <input type="hidden" name="slug" value={o.slug} /><input type="hidden" name="match" value={m.id} />
                        <input name="reason" type="text" placeholder="Falla verificada (obligatorio)" required minLength={5} aria-label="Motivo" />
                        <button className="btn secondary" type="submit">Volver a jugar el cruce</button>
                      </form>
                    )}
                  </details>
                </>
              )}
              {m.judge_ids.length > 0 && m.winner && <p className="small muted" style={{ margin: 0 }}>Jurados: {m.judge_ids.map(judgeAlias).join(", ")}</p>}
            </article>
          ))}
        </section>
      )}

      {o.compensations.length > 0 && (
        <section className="card stack">
          <h2 style={{ margin: 0 }}>Compensaciones por cancelación</h2>
          {o.compensations.map((c) => (
            <form key={c.registration_id} action={resolveComp} className="row">
              <span style={{ minWidth: "8rem" }}>{c.alias}</span>
              {c.status === "resuelta" ? <span className="pill lime">{c.resolution}</span> : (
                <>
                  <input type="hidden" name="slug" value={o.slug} /><input type="hidden" name="id" value={c.registration_id} />
                  <select name="resolution" aria-label="Resolución">
                    <option value="restitucion_de_cupo">Restitución de cupo</option>
                    <option value="credito">Crédito</option>
                    <option value="reembolso">Reembolso</option>
                    <option value="sin_compensacion">Sin compensación</option>
                  </select>
                  <input name="note" type="text" placeholder="Nota" aria-label="Nota" />
                  <button className="btn secondary" type="submit">Resolver</button>
                </>
              )}
            </form>
          ))}
        </section>
      )}
    </>
  );
}
