import { CommunitySlots } from "@/components/community/CommunitySlots";
import Link from "next/link";
import { Icon } from "@/components/Icon";
import { redirect } from "next/navigation";
import { requireProfile } from "@/lib/server/guards";
import { requestDb } from "@/lib/server/session";
import { errorCode, errorMessage } from "@/lib/errors";
import { AutoRefresh } from "@/components/AutoRefresh";
import { SearchPulse, SecondsLeft } from "@/components/battle/SearchPulse";

export const dynamic = "force-dynamic";
export const metadata = { title: "Buscar rival" };

interface MatchStatus {
  status: "sin_busqueda" | "buscando" | "reservada" | "confirmada" | "vencida" | "cancelada";
  availability?: "ahora" | "acordar_horario";
  level?: number;
  accepts_wider?: boolean;
  expires_at?: string;
  reserved_until?: string | null;
  i_confirmed?: boolean;
  rival?: { alias: string; country: string; level: number; provisional: boolean; confirmed: boolean } | null;
  ended_reason?: string | null;
  battle_public_id?: string | null;
  created_at?: string;
  updated_at?: string;
  server_now?: string;
  searching_same_level?: number;
}

async function act(fn: string, args: Record<string, unknown> = {}) {
  const { db } = await requestDb();
  try {
    return await db.rpc<MatchStatus>(fn, args);
  } catch (e) {
    redirect(`/buscar?error=${errorCode(e)}`);
  }
}

async function start(formData: FormData) {
  "use server";
  await act("match_search_start", { p_availability: String(formData.get("availability")), p_accepts_wider: formData.get("wider") === "1" });
  redirect("/buscar");
}
async function cancel() {
  "use server";
  await act("match_search_cancel");
  redirect("/buscar");
}
async function widen() {
  "use server";
  await act("match_search_widen");
  redirect("/buscar");
}
async function confirm(formData: FormData) {
  "use server";
  const s = await act("match_confirm", { p_accept: formData.get("accept") === "1" });
  if (s?.battle_public_id) redirect(`/b/${s.battle_public_id}`);
  redirect("/buscar");
}

const REASONS: Record<string, string> = {
  sin_rival: "No apareció nadie compatible en 10 minutos.",
  sin_confirmacion: "La reserva venció porque no se confirmó a tiempo.",
  cancelada_por_usuario: "Cancelaste la búsqueda.",
  rival_rechazado: "Rechazaste el rival propuesto.",
};
const initial = (s: string) => s.replace(/[^A-Za-z0-9]/g, "").slice(0, 1).toUpperCase() || "?";

export default async function Buscar({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const { error } = await searchParams;
  const { db, me } = await requireProfile("/buscar");
  const s = await db.rpc<MatchStatus>("match_status");
  const msg = errorMessage(error);
  // Quien confirmó primero llega acá por recarga: si la batalla se creó recién, va directo.
  if (s.status === "confirmada" && s.battle_public_id && s.updated_at && s.server_now
      && new Date(s.server_now).getTime() - new Date(s.updated_at).getTime() < 60_000) {
    redirect(`/b/${s.battle_public_id}`);
  }
  const active = s.status === "buscando" || s.status === "reservada";
  const waitedMs = s.created_at && s.server_now ? new Date(s.server_now).getTime() - new Date(s.created_at).getTime() : 0;

  return (
    <>
      <header className="page-head">
        <div>
          <p className="eyebrow"><Link href="/rivales">← Rivales</Link></p>
          <h1>Buscar rival</h1>
          <p className="lead">Te cruzamos con alguien de tu nivel. Vos elegís si es ya o en otro momento.</p>
        </div>
      </header>
      {msg && <div className="notice error" role="alert">{msg}</div>}

      {!active && (
        <form action={start} className="card stack search-form">
          <p className="muted" style={{ margin: 0 }}>
            RONDA elige al azar entre personas de <strong>tu nivel ({me.level}{me.provisional ? ", provisional" : ""})</strong> que
            buscan lo mismo que vos. La membresía no cambia a quién te toca.
          </p>
          <fieldset>
            <legend>¿Cuándo querés batallar?</legend>
            <div className="choices">
              <label className="choice">
                <input type="radio" name="availability" value="ahora" defaultChecked />
                <span className="choice-ico"><Icon name="live" /></span>
                <span><strong>Puedo competir ahora</strong><span className="small muted">Sala en vivo apenas los dos acepten.</span></span>
              </label>
              <label className="choice">
                <input type="radio" name="availability" value="acordar_horario" />
                <span className="choice-ico"><Icon name="calendar" /></span>
                <span><strong>Quiero acordar un horario</strong><span className="small muted">Proponen horarios y queda en la agenda.</span></span>
              </label>
            </div>
          </fieldset>
          <label className="check"><input type="checkbox" name="wider" value="1" /> Acepto rivales de un nivel más o menos</label>
          <p className="small muted" style={{ margin: 0 }}>Modalidad casual: el público elige su favorito y no cambia tu clasificación.</p>
          <button className="btn block lg" type="submit">Buscar rival</button>
          <CommunitySlots db={db} timeZone={me.time_zone} compact />
        </form>
      )}

      {s.status === "buscando" && (
        <section className="card accent stack" aria-live="polite">
          <SearchPulse />
          <p style={{ textAlign: "center", margin: 0 }}>
            <strong>Buscando rival de nivel {s.level}</strong>{s.accepts_wider ? " (±1)" : ""} · {s.availability === "ahora" ? "para ahora" : "para acordar horario"}
          </p>
          <p className="small muted" style={{ textAlign: "center", margin: 0 }}>
            {s.searching_same_level === 0
              ? "Ahora no hay otras personas buscando en tu nivel. Te avisamos acá si aparece alguien."
              : `${s.searching_same_level} ${s.searching_same_level === 1 ? "persona busca" : "personas buscan"} en tu nivel ahora mismo.`}
            {s.expires_at && <> La búsqueda vence en <SecondsLeft until={s.expires_at} serverNow={s.server_now!} />.</>}
          </p>
          {!s.accepts_wider && waitedMs > 60_000 && (
            <form action={widen} className="notice">
              <p style={{ marginTop: 0 }}>¿Ampliamos la búsqueda a un nivel más o menos? El rival también tiene que aceptarlo.</p>
              <button className="btn secondary" type="submit">Ampliar a ±1 nivel</button>
            </form>
          )}
          <form action={cancel}><button className="btn secondary block" type="submit">Cancelar búsqueda</button></form>
          <p className="small muted" style={{ margin: 0 }}>
            Mientras tanto: <Link href="/medios">probá tu audio y video</Link> o <Link href="/campeonatos">mirá los campeonatos</Link>.
          </p>
        </section>
      )}

      {s.status === "reservada" && s.rival && (
        <section className="card accent stack" aria-live="assertive">
          <p className="eyebrow" style={{ margin: 0 }}>Rival encontrado</p>
          <div className="row" style={{ alignItems: "center" }}>
            <span className="avatar big" aria-hidden="true">{initial(s.rival.alias)}</span>
            <div>
              <h2 style={{ margin: 0 }}>{s.rival.alias}</h2>
              <p className="small muted" style={{ margin: 0 }}>
                Nivel {s.rival.level}{s.rival.provisional ? " provisional" : ""} · {s.rival.country} · formato 2 rondas × 30 s
              </p>
            </div>
          </div>
          <ul className="list-plain small">
            <li>Vos: {s.i_confirmed ? "aceptaste" : "falta que aceptes"}</li>
            <li>{s.rival.alias}: {s.rival.confirmed ? "aceptó" : "todavía no respondió"}</li>
          </ul>
          {s.reserved_until && <p className="small muted" style={{ margin: 0 }}>La reserva vence en <SecondsLeft until={s.reserved_until} serverNow={s.server_now!} />.</p>}
          {!s.i_confirmed ? (
            <div className="share-grid two">
              <form action={confirm}><input type="hidden" name="accept" value="1" /><button className="btn block" type="submit">Aceptar rival</button></form>
              <form action={confirm}><input type="hidden" name="accept" value="0" /><button className="btn secondary block" type="submit">Rechazar</button></form>
            </div>
          ) : (
            <p className="notice" style={{ margin: 0 }}>Esperando que {s.rival.alias} acepte…</p>
          )}
        </section>
      )}

      {s.status === "confirmada" && s.battle_public_id && (
        <section className="card stack">
          <h2 style={{ margin: 0 }}>Tu última búsqueda terminó en batalla</h2>
          <Link className="btn block" href={`/b/${s.battle_public_id}`}>Ir a la batalla</Link>
        </section>
      )}
      {(s.status === "vencida" || s.status === "cancelada") && s.ended_reason && (
        <div className="notice" role="status">{REASONS[s.ended_reason] ?? "La búsqueda terminó."} Podés volver a buscar cuando quieras.</div>
      )}

      {active && <AutoRefresh seconds={2} />}
    </>
  );
}
