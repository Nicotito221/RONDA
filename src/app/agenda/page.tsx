import Link from "next/link";
import { Icon } from "@/components/Icon";
import { requireProfile } from "@/lib/server/guards";
import { formatInZone, zoneLabel } from "@/lib/time";

export const dynamic = "force-dynamic";
export const metadata = { title: "Agenda" };

interface Item {
  public_id: string;
  status: string;
  visibility: string;
  scheduled_start_at: string | null;
  duration_minutes: number;
  rival_alias: string;
  awaiting_me: boolean;
  my_choice_needed: boolean;
}
interface Reg {
  slug: string;
  name: string;
  status: string;
  starts_at: string;
  my_status: string;
  waitlist_position: number | null;
}

const LABEL: Record<string, string> = {
  rival_confirmado: "Elegir cuándo",
  programacion_pendiente: "Acordando horario",
  preparacion_inmediata: "Sala abierta",
  programada: "Programada",
  cancelada: "Cancelada",
  finalizada: "Finalizada",
  sin_resultado: "Sin resultado",
};

export default async function Agenda() {
  const { db, me } = await requireProfile("/agenda");
  const [items, regs] = await Promise.all([db.rpc<Item[]>("my_agenda"), db.rpc<Reg[]>("my_registrations")]);
  const needsMe = items.filter((i) => i.awaiting_me || i.my_choice_needed || i.status === "preparacion_inmediata");
  const upcoming = items.filter((i) => i.status === "programada").sort((a, b) => a.scheduled_start_at!.localeCompare(b.scheduled_start_at!));
  const pending = items.filter((i) => i.status === "programacion_pendiente" && !i.awaiting_me);
  const closed = items.filter((i) => ["cancelada", "finalizada", "sin_resultado"].includes(i.status));

  const dateParts = (iso: string) => {
    const d = new Date(iso);
    const day = new Intl.DateTimeFormat("es-AR", { day: "numeric", timeZone: me.time_zone }).format(d);
    const mon = new Intl.DateTimeFormat("es-AR", { month: "short", timeZone: me.time_zone }).format(d).replace(".", "");
    return { day, mon };
  };

  const Row = ({ i }: { i: Item }) => {
    const tone = i.awaiting_me || i.my_choice_needed ? "pink" : i.status === "programada" ? "blue" : "";
    const dp = i.scheduled_start_at ? dateParts(i.scheduled_start_at) : null;
    return (
      <li>
        <Link className={`link-row agenda-row ${tone}`} href={`/b/${i.public_id}`}>
          <span className="date-chip" aria-hidden="true">
            {dp ? <><strong>{dp.day}</strong><span>{dp.mon}</span></> : <><strong>?</strong><span>fecha</span></>}
          </span>
          <span className="body">
            <strong>vs {i.rival_alias}</strong>
            <span className="small muted">
              {i.scheduled_start_at ? `${formatInZone(i.scheduled_start_at, me.time_zone)} (${zoneLabel(i.scheduled_start_at, me.time_zone)}) · ${i.duration_minutes} min` : "Sin horario confirmado"}
              {" · "}{i.visibility === "publica" ? "pública" : i.visibility === "privada" ? "privada" : i.visibility}
            </span>
          </span>
          <span className={`pill ${tone}`}>
            {i.awaiting_me ? "Te toca responder" : i.my_choice_needed ? "Te toca elegir" : LABEL[i.status] ?? i.status}
          </span>
        </Link>
      </li>
    );
  };

  return (
    <>
      <header className="page-head">
        <div>
          <p className="kicker"><span className="dot" />Tu semana</p>
          <h1>Agenda</h1>
          <p className="lead">Horarios en tu zona: {me.time_zone.replace(/_/g, " ")}.</p>
        </div>
      </header>
      <div className="detail">
      <div className="detail-main">

      {needsMe.length > 0 && (
        <section className="card accent" aria-labelledby="pendientes">
          <h2 id="pendientes"><span className="badge-dot" aria-hidden="true" />Necesitan tu respuesta</h2>
          <ul className="list-plain">{needsMe.map((i) => <Row key={i.public_id} i={i} />)}</ul>
        </section>
      )}

      <section className="card" aria-labelledby="proximas">
        <h2 id="proximas">Próximas batallas</h2>
        {upcoming.length === 0 ? (
          <div className="empty-state">
            <span className="ico"><Icon name="calendar" /></span>
            <div><p className="muted" style={{ margin: 0 }}>No tenés batallas programadas. <Link href="/rivales">Desafiá a alguien</Link>.</p></div>
          </div>
        ) : (
          <ul className="list-plain">{upcoming.map((i) => <Row key={i.public_id} i={i} />)}</ul>
        )}
      </section>

      {pending.length > 0 && (
        <section className="card" aria-labelledby="acordando">
          <h2 id="acordando">Esperando a tu rival</h2>
          <ul className="list-plain">{pending.map((i) => <Row key={i.public_id} i={i} />)}</ul>
        </section>
      )}

      {closed.length > 0 && (
        <details className="card">
          <summary>Recientes cerradas ({closed.length})</summary>
          <ul className="list-plain">{closed.map((i) => <Row key={i.public_id} i={i} />)}</ul>
        </details>
      )}
      </div>
      <aside className="detail-aside">
      <section className="card" aria-labelledby="torneos">
        <h2 id="torneos">Mis campeonatos</h2>
        {regs.length === 0 ? (
          <div className="empty-state"><span className="ico"><Icon name="trophy" /></span><div><p style={{ margin: 0 }}>No estás inscripto en ningún campeonato.</p><Link className="btn secondary sm" href="/campeonatos">Ver campeonatos</Link></div></div>
        ) : (
          <ul className="list-plain">
            {regs.map((r) => (
              <li key={r.slug} className="artist">
                <div>
                  <Link href={`/campeonatos/${r.slug}`}><strong>{r.name}</strong></Link>
                  <div className="small muted">Empieza {formatInZone(r.starts_at, me.time_zone)}</div>
                </div>
                <span className={`pill ${r.my_status === "confirmada" ? "lime" : "warn"}`}>
                  {r.my_status === "confirmada" ? "Plaza confirmada" : `Lista de espera #${r.waitlist_position}`}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>
      </aside>
      </div>
    </>
  );
}
