import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { requestDb } from "@/lib/server/session";
import { errorCode, errorMessage } from "@/lib/errors";
import { formatInZone, zoneLabel } from "@/lib/time";
import { T_STATUS, type TournamentCard } from "@/lib/tournament-ui";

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
            <Link className="btn block" href="/suscripcion">Ver membresía</Link>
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

      <section className="card accent">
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
      </section>

      <section className="card">
        <h2>Fechas</h2>
        <table>
          <tbody>
            <tr><th scope="row">Inscripción</th><td>{formatInZone(t.registration_opens_at, tz, { weekday: undefined })} → {formatInZone(t.registration_closes_at, tz, { weekday: undefined })}</td></tr>
            <tr><th scope="row">Inicio</th><td>{formatInZone(t.starts_at, tz)}</td></tr>
            <tr><th scope="row">Final previsto</th><td>{formatInZone(t.ends_at, tz)}</td></tr>
            {t.round_windows.map((w) => (
              <tr key={w.round}><th scope="row">{w.name}</th><td>{formatInZone(w.opens_at, tz)} – {formatInZone(w.closes_at, tz, { weekday: undefined, day: undefined, month: undefined })}</td></tr>
            ))}
          </tbody>
        </table>
        <p className="small muted" style={{ marginTop: "0.5rem" }}>Horarios en {tz.replace(/_/g, " ")} ({zoneLabel(t.starts_at, tz)}).</p>
      </section>

      <section className="card">
        <h2>Formato y reglas</h2>
        {t.description && <p>{t.description}</p>}
        <ul>
          <li>{t.battle_format.rounds} rondas de {t.battle_format.seconds_per_turn} s por competidor.</li>
          <li>{t.judges_required} jurados asignados con rúbrica publicada.</li>
          <li>Siembra: {t.seeding_method}.</li>
          <li>Desempate: {t.tiebreak}</li>
          <li>Ausencias: {t.absence_policy}</li>
        </ul>
        <details>
          <summary>Reglamento (versión {t.rules_version})</summary>
          <p style={{ whiteSpace: "pre-line" }} className="small">{t.rules_text}</p>
        </details>
        <p className="small muted">Organiza: {t.organizer_name}</p>
      </section>

      <section className="card">
        <h2>Inscriptos</h2>
        {t.participants.length === 0 ? <p className="muted">Todavía no hay inscriptos.</p> : (
          <ul className="list-plain">
            {t.participants.map((p, i) => <li key={i}>{p.alias} <span className="small muted">· nivel {p.level}</span></li>)}
          </ul>
        )}
      </section>
    </>
  );
}
