import Link from "next/link";
import { redirect } from "next/navigation";
import { requestDb } from "@/lib/server/session";
import { errorCode } from "@/lib/errors";
import { formatInZone } from "@/lib/time";
import type { Rubric } from "@/lib/bracket-ui";

export interface ChampionshipInfo {
  tournament: string;
  slug: string;
  round: number;
  round_name: string;
  window_opens_at: string | null;
  window_closes_at: string | null;
  judges_required: number;
  judges_assigned: number;
  evaluations: number;
  i_am_judge: boolean;
  my_evaluation: { scores: Record<string, Record<string, number>>; totals: Record<string, number>; winner_slot: number } | null;
  rubric: Rubric;
  allow_immediate: boolean;
  open_dispute: boolean;
  my_open_dispute: boolean;
  evaluations_detail: { judge: string; totals: Record<string, number>; winner_slot: number }[] | null;
  rating_changes: { alias: string; before: number; after: number; level_before: number; level_after: number }[];
  decided_by: string | null;
}

async function evaluate(formData: FormData) {
  "use server";
  const id = String(formData.get("id"));
  const keys = String(formData.get("keys")).split(",");
  const scores: Record<string, Record<string, number>> = { "1": {}, "2": {} };
  for (const k of keys) for (const s of ["1", "2"]) scores[s]![k] = Number(formData.get(`s${s}_${k}`));
  const tb = formData.get("tiebreak");
  const { db } = await requestDb();
  try {
    await db.rpc("judge_submit_evaluation", { p_public_id: id, p_scores: scores, p_tiebreak_slot: tb ? Number(tb) : null });
  } catch (e) {
    redirect(`/b/${id}?error=${errorCode(e)}`);
  }
  redirect(`/b/${id}`);
}

async function dispute(formData: FormData) {
  "use server";
  const id = String(formData.get("id"));
  const { db } = await requestDb();
  try {
    await db.rpc("battle_dispute_open", { p_public_id: id, p_reason: String(formData.get("reason") ?? "") });
  } catch (e) {
    redirect(`/b/${id}?error=${errorCode(e)}`);
  }
  redirect(`/b/${id}`);
}

export function ChampionshipPanel({ info, publicId, status, aliases, isParticipant, voteClosed, tz }: {
  info: ChampionshipInfo; publicId: string; status: string; aliases: [string, string]; isParticipant: boolean; voteClosed: boolean; tz: string;
}) {
  const r = info.rubric;
  return (
    <>
      <section className="card stack" aria-labelledby="campeonato">
        <p className="eyebrow" style={{ margin: 0 }} id="campeonato">
          <Link href={`/campeonatos/${info.slug}`}>{info.tournament}</Link> · {info.round_name}
        </p>
        {info.window_opens_at && info.window_closes_at && (
          <p className="small muted" style={{ margin: 0 }}>
            Ventana de la ronda: {formatInZone(info.window_opens_at, tz)} a {formatInZone(info.window_closes_at, tz, { weekday: undefined, day: undefined, month: undefined })}. Los horarios propuestos tienen que caer dentro.
          </p>
        )}
        <ul className="checklist">
          <li><span>Jurados asignados</span><span className={`state ${info.judges_assigned >= info.judges_required ? "ok" : "wait"}`}>{info.judges_assigned} de {info.judges_required}</span></li>
          {["evaluacion", "finalizada"].includes(status) && (
            <li><span>Evaluaciones recibidas</span><span className={`state ${info.evaluations >= info.judges_required ? "ok" : "wait"}`}>{info.evaluations} de {info.judges_required}</span></li>
          )}
        </ul>
        {status === "rival_confirmado" && info.judges_assigned < info.judges_required && (
          <p className="small muted" style={{ margin: 0 }}>«Batallar ahora» se habilita cuando la organización asigne los jurados. Mientras tanto pueden programar.</p>
        )}
        {status === "evaluacion" && voteClosed && info.evaluations < info.judges_required && (
          <p className="notice warn" style={{ margin: 0 }}><strong>Resultado pendiente.</strong> Faltan evaluaciones de jurado. La llave no avanza hasta tenerlas todas.</p>
        )}
        {info.open_dispute && <p className="notice warn" style={{ margin: 0 }}><strong>Impugnación en revisión.</strong> El resultado se publica cuando la organización la resuelva.</p>}
        {info.decided_by === "ausencia" && <p className="notice" style={{ margin: 0 }}>Avance por ausencia del rival: sin puntuación artística ni puntos.</p>}
        {info.decided_by === "administrativo" && <p className="notice" style={{ margin: 0 }}>Decisión administrativa registrada con motivo: sin puntos.</p>}
      </section>

      {info.i_am_judge && status === "evaluacion" && !info.my_evaluation && (
        <form action={evaluate} className="card accent stack" aria-labelledby="evaluar">
          <h2 id="evaluar" style={{ margin: 0 }}>Tu evaluación</h2>
          <p className="small muted" style={{ margin: 0 }}>Escala {r.scale[0]} a {r.scale[1]}. Rúbrica congelada para este campeonato. No se puede cambiar después de enviarla.</p>
          <input type="hidden" name="id" value={publicId} />
          <input type="hidden" name="keys" value={r.criteria.map((c) => c.key).join(",")} />
          <div className="score-input score-head"><span>Criterio</span><span className="a">{aliases[0]}</span><span className="b">{aliases[1]}</span></div>
          {r.criteria.map((c) => (
            <div className="score-input" key={c.key}>
              <span>{c.name} <span className="small muted">({c.weight} %)</span></span>
              {["1", "2"].map((s) => (
                <input key={s} type="number" name={`s${s}_${c.key}`} min={r.scale[0]} max={r.scale[1]} step={1} required
                  aria-label={`${c.name} de ${aliases[Number(s) - 1]}`} inputMode="numeric" />
              ))}
            </div>
          ))}
          <div className="field">
            <label htmlFor="tiebreak">Si queda empatado incluso en {r.criteria.find((c) => c.key === r.tiebreak_criterion)?.name.toLowerCase()}, ¿a quién elegís?</label>
            <select id="tiebreak" name="tiebreak" defaultValue="">
              <option value="">No hace falta</option>
              <option value="1">{aliases[0]}</option>
              <option value="2">{aliases[1]}</option>
            </select>
          </div>
          <button className="btn block" type="submit">Enviar evaluación</button>
        </form>
      )}
      {info.my_evaluation && (
        <section className="card">
          <h2>Tu evaluación</h2>
          <p className="muted">Enviada. Puntaje ponderado: {aliases[0]} {info.my_evaluation.totals["1"]} · {aliases[1]} {info.my_evaluation.totals["2"]}. Elegiste a {aliases[info.my_evaluation.winner_slot - 1]}.</p>
        </section>
      )}

      {isParticipant && ["en_curso", "evaluacion"].includes(status) && !info.my_open_dispute && (
        <details className="card">
          <summary>Impugnar (falla técnica o de reglamento)</summary>
          <form action={dispute} className="stack" style={{ marginTop: "0.75rem" }}>
            <input type="hidden" name="id" value={publicId} />
            <label htmlFor="reason">Qué pasó (lo revisa la organización)</label>
            <textarea id="reason" name="reason" required minLength={5} maxLength={500} rows={3} />
            <button className="btn danger" type="submit">Enviar impugnación</button>
          </form>
        </details>
      )}

      {info.evaluations_detail && info.evaluations_detail.length > 0 && (
        <section className="card">
          <h2>Evaluación de jurados</h2>
          <table className="rubric-table">
            <thead><tr><th scope="col">Jurado</th><th scope="col">{aliases[0]}</th><th scope="col">{aliases[1]}</th><th scope="col">Elige</th></tr></thead>
            <tbody>
              {info.evaluations_detail.map((e) => (
                <tr key={e.judge}><td>{e.judge}</td><td>{e.totals["1"]}</td><td>{e.totals["2"]}</td><td>{aliases[e.winner_slot - 1]}</td></tr>
              ))}
            </tbody>
          </table>
          {info.rating_changes.length > 0 && (
            <>
              <h3>Puntuación competitiva (elo-v1)</h3>
              <ul className="list-plain">
                {info.rating_changes.map((c) => (
                  <li key={c.alias}>
                    {c.alias}: {c.before} → <strong className={c.after >= c.before ? "delta-up" : "delta-down"}>{c.after}</strong>
                    {c.level_after !== c.level_before && <> · nivel {c.level_before} → {c.level_after}</>}
                  </li>
                ))}
              </ul>
            </>
          )}
        </section>
      )}
    </>
  );
}
