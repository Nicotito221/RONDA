import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { requestDb } from "@/lib/server/session";
import { errorCode, errorMessage } from "@/lib/errors";
import { formatInZone, zoneLabel } from "@/lib/time";
import { T_STATUS, type TournamentCard } from "@/lib/tournament-ui";
import { roundName, type BracketView } from "@/lib/bracket-ui";
import { Bracket } from "@/components/tournament/Bracket";

export const dynamic = "force-dynamic";

interface Detail extends TournamentCard {
  description: string;
  min_participants: number;
  registration_opens_at: string;
  ends_at: string;
  round_windows: { round: number; name: string; opens_at: string; closes_at: string }[];
  battle_format: { rounds: number; seconds_per_turn: number };
  rules_version: string;
  rules_text: string;
  tiebreak: string;
  absence_policy: string;
  seeding_method: string;
  judges_required: number;
  waitlist_count: number;
  my_waitlist_position: number | null;
  eligibility: string;
  participants: { alias: string; level: number }[];
}

async function register(formData: FormData) {
  "use server";
  const slug = String(formData.get("slug"));
  const { db, user } = await requestDb();
  if (!user) redirect(`/ingresar?next=/campeonatos/${slug}`);
  let r: { status: string };
  try {
    r = await db.rpc("tournament_register", { p_slug: slug });
  } catch (e) {
    redirect(`/campeonatos/${slug}?error=${errorCode(e)}`);
  }
  redirect(`/campeonatos/${slug}?ok=${r.status}`);
}

async function withdraw(formData: FormData) {
  "use server";
  const slug = String(formData.get("slug"));
  const { db } = await requestDb();
  try {
    await db.rpc("tournament_withdraw", { p_slug: slug });
  } catch (e) {
    redirect(`/campeonatos/${slug}?error=${errorCode(e)}`);
  }
  redirect(`/campeonatos/${slug}?ok=retirado`);
}

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const { db } = await requestDb();
  const t = await db.rpc<Detail | null>("tournament_detail", { p_slug: slug });
  return { title: t?.name ?? "Campeonato" };
}

const OK: Record<string, string> = {
  confirmada: "¡Listo! Tu plaza está confirmada. La conservás hasta el final de este campeonato aunque después canceles la membresía.",
  lista_espera: "El cupo está completo: quedaste en lista de espera. No es una plaza confirmada; si se libera un lugar, te avisamos.",
  retirado: "Te retiraste del campeonato.",
};

export default async function Detalle({ params, searchParams }: { params: Promise<{ slug: string }>; searchParams: Promise<{ error?: string; ok?: string }> }) {
  const { slug } = await params;
  const sp = await searchParams;
  const { db, user } = await requestDb();
  const t = await db.rpc<Detail | null>("tournament_detail", { p_slug: slug });
  if (!t) notFound();
  const br = await db.rpc<BracketView | null>("tournament_bracket", { p_slug: slug });
  const totalRounds = br ? Math.max(1, ...br.matches.map((m) => m.round)) : 1;
  const myNext = br?.matches.find((m) => m.mine && !m.winner && m.battle);
  const me = user ? await db.rpc<{ time_zone: string; level: number } | null>("my_profile") : null;
  const tz = me?.time_zone ?? t.time_zone;
  const st = T_STATUS[t.status] ?? { text: t.status, tone: "" };
  const full = t.seats_taken >= t.size;
  const err = errorMessage(sp.error);
  const canWithdraw = t.my_status && !["en_curso", "finalizado", "cancelado"].includes(t.status);

  const cta = () => {
    if (t.my_status === "confirmada") return <span className="pill lime">Plaza confirmada</span>;
    if (t.my_status === "lista_espera") return <span className="pill warn">Lista de espera #{t.my_waitlist_position}</span>;
    switch (t.eligibility) {
      case "ok":
        return (
          <form action={register}>
            <input type="hidden" name="slug" value={t.slug} />
            <button className="btn block" type="submit">{full ? "Anotarme en lista de espera" : "Inscribirme"}</button>
            <p className="small muted">Incluido en tu membresía: no hay un cobro adicional por este campeonato.</p>
          </form>
        );
      case "no_autenticado":
        return <Link className="btn block" href={`/ingresar?next=/campeonatos/${t.slug}`}>Ingresá para inscribirte</Link>;
      case "completa_tu_perfil":
        return <Link className="btn block" href={`/bienvenida?next=/campeonatos/${t.slug}`}>Completá tu perfil</Link>;
      case "sin_cobertura_para_el_inicio":
        return (
          <>
            <p className="muted">Para inscribirte necesitás la membresía RONDA Competidor con cobertura paga hasta el inicio ({formatInZone(t.starts_at, tz)}).</p>
            <Link className="btn block" href={`/suscripcion?para=${t.slug}`}>Activar membresía e inscribirme</Link>
          </>
        );
      default:
        return <p className="muted">{errorMessage(t.eligibility)}</p>;
    }
  };

  return (
    <>
      <p className="eyebrow"><Link href="/campeonatos">← Campeonatos</Link></p>
      <h1>{t.name}</h1>
      <div className="row" style={{ marginBottom: "1rem" }}>
        <span className={`pill ${st.tone}`}>{st.text}</span>
        <span className="pill">Niveles {t.level_min}–{t.level_max}</span>
        <span className="pill">Llave de {t.size}</span>
        {t.is_test_data && <span className="pill warn">campeonato de prueba</span>}
      </div>
      {err && <div className="notice error" role="alert">{err}</div>}
      {sp.ok && OK[sp.ok] && <div className="notice ok" role="status">{OK[sp.ok]}</div>}

      {br?.champion && (
        <section className="card accent champion">
          <span className="eyebrow">Campeón</span>
          <span className="name">{br.champion}</span>
        </section>
      )}

      {myNext && myNext.battle && (
        <section className="card accent stack">
          <p className="eyebrow" style={{ margin: 0 }}>Tu próximo cruce · {roundName(myNext.round, totalRounds)}</p>
          <h2 style={{ margin: 0 }}>{myNext.a?.alias} vs {myNext.b?.alias}</h2>
          <p className="small muted" style={{ margin: 0 }}>
            Tu rival sale de la llave, no de la búsqueda aleatoria.
            {myNext.window_opens_at && myNext.window_closes_at && <> Ventana de la ronda: {formatInZone(myNext.window_opens_at, tz)} a {formatInZone(myNext.window_closes_at, tz, { weekday: undefined, day: undefined, month: undefined })}.</>}
          </p>
          <Link className="btn block" href={`/b/${myNext.battle.public_id}`}>Ir al cruce</Link>
        </section>
      )}

      {br?.draw && (
        <section className="card stack" aria-labelledby="llave">
          <h2 id="llave" style={{ margin: 0 }}>Llave</h2>
          <Bracket matches={br.matches} />
          <details>
            <summary className="small">Sorteo publicado</summary>
            <p className="small">
              Semilla <code>{br.draw.seed}</code> · {formatInZone(br.draw.drawn_at, tz)}. Método: {br.draw.method}.
              Cualquiera puede reproducir el orden con la semilla y la lista de inscriptos.
            </p>
          </details>
          <details>
            <summary className="small">Registro de la llave</summary>
            <ul className="small list-plain">
              {br.audit.map((a, i) => (
                <li key={i}>{formatInZone(a.at, tz, { weekday: undefined })} · {a.detail ?? a.action}{a.reason ? ` · Motivo: ${a.reason}` : ""}</li>
              ))}
            </ul>
          </details>
        </section>
      )}

      <div className="detail">
      <aside className="detail-aside">
      {!br?.draw && <section className="card accent o-1">
        <p className="eyebrow">Cupos</p>
        <p style={{ fontSize: "1.4rem", margin: 0 }}><strong>{t.seats_taken}</strong> de {t.size} plazas ocupadas</p>
        <div className="seats" role="img" aria-label={`${t.seats_taken} de ${t.size}`}><span style={{ width: `${Math.min(100, (t.seats_taken / t.size) * 100)}%` }} /></div>
        <p className="small muted">
          Mínimo para jugarse: {t.min_participants}. {t.waitlist_count > 0 ? `${t.waitlist_count} en lista de espera.` : ""}
          {" "}La membresía permite inscribirte, pero no garantiza plaza si el cupo está completo.
        </p>
        <div style={{ marginTop: "0.75rem" }}>{cta()}</div>
        {canWithdraw && (
          <form action={withdraw} style={{ marginTop: "0.5rem" }}>
            <input type="hidden" name="slug" value={t.slug} />
            <button className="btn danger" type="submit">Retirarme</button>
          </form>
        )}
      </section>}
      <section className="card o-4">
        <h2>Inscriptos</h2>
        {t.participants.length === 0 ? <p className="muted">Todavía no hay inscriptos.</p> : (
          <>
            {/* Avatares apilados, a partir de Preline «Avatar group» (MIT, github.com/htmlstreamofficial/preline) */}
            <div className="avatar-group" aria-hidden="true">
              {t.participants.slice(0, 6).map((p, i) => <span key={i} className="avatar">{p.alias.slice(0, 1).toUpperCase()}</span>)}
              {t.participants.length > 6 && <span className="avatar more">+{t.participants.length - 6}</span>}
            </div>
            <ul className="list-plain">
              {t.participants.map((p, i) => <li key={i}>{p.alias} <span className="small muted">· nivel {p.level}</span></li>)}
            </ul>
          </>
        )}
      </section>
      </aside>
      <div className="detail-main">
      <section className="card o-2">
        <h2>Fechas</h2>
        {/* Línea de tiempo vertical, a partir de Flowbite «Timeline» (MIT, github.com/themesberg/flowbite) */}
        <ol className="timeline">
          <li><time>{formatInZone(t.registration_opens_at, tz, { weekday: undefined })} → {formatInZone(t.registration_closes_at, tz, { weekday: undefined })}</time><h3>Inscripción</h3></li>
          <li><time>{formatInZone(t.starts_at, tz)}</time><h3>Inicio</h3></li>
          {t.round_windows.map((w) => (
            <li key={w.round}><time>{formatInZone(w.opens_at, tz)} – {formatInZone(w.closes_at, tz, { weekday: undefined, day: undefined, month: undefined })}</time><h3>{w.name}</h3></li>
          ))}
          <li><time>{formatInZone(t.ends_at, tz)}</time><h3>Final previsto</h3></li>
        </ol>
        <p className="small muted" style={{ marginTop: "0.5rem" }}>Horarios en {tz.replace(/_/g, " ")} ({zoneLabel(t.starts_at, tz)}).</p>
      </section>

      <section className="card o-3">
        <h2>Formato y reglas</h2>
        {t.description && <p>{t.description}</p>}
        <ul>
          <li>{t.battle_format.rounds} {t.battle_format.rounds === 1 ? "ronda" : "rondas"} de {t.battle_format.seconds_per_turn} s por competidor.</li>
          <li>{t.judges_required} jurados asignados con rúbrica publicada.</li>
          <li>Siembra: {t.seeding_method}.</li>
          <li>Desempate: {t.tiebreak}</li>
          <li>Ausencias: {t.absence_policy}</li>
        </ul>
        {br && (
          <>
            <h3>Rúbrica de jurado{br.rubric_frozen_at ? " (congelada para este campeonato)" : ""}</h3>
            <table className="rubric-table small">
              <thead><tr><th scope="col">Criterio</th><th scope="col">Peso</th></tr></thead>
              <tbody>{br.rubric.criteria.map((c) => <tr key={c.key}><td>{c.name}</td><td>{c.weight} %</td></tr>)}</tbody>
            </table>
            <p className="small muted">
              Escala {br.rubric.scale[0]} a {br.rubric.scale[1]}. Cada jurado elige un ganador por puntaje ponderado; si empata, decide
              {" "}{br.rubric.criteria.find((c) => c.key === br.rubric.tiebreak_criterion)?.name.toLowerCase()}. Gana quien tenga la mayoría de los {br.judges_required} jurados.
              El voto del público otorga una distinción aparte y no decide el cruce.
            </p>
          </>
        )}
        <details>
          <summary>Reglamento (versión {t.rules_version})</summary>
          <p style={{ whiteSpace: "pre-line" }} className="small">{t.rules_text}</p>
        </details>
        <p className="small muted">Organiza: {t.organizer_name}</p>
      </section>

      </div>
      </div>
    </>
  );
}
