import Link from "next/link";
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

  const Row = ({ i }: { i: Item }) => (
    <li className="artist">
      <div>
        <Link href={`/b/${i.public_id}`}><strong>vs {i.rival_alias}</strong></Link>
        <div className="small muted">
          {i.scheduled_start_at ? `${formatInZone(i.scheduled_start_at, me.time_zone)} (${zoneLabel(i.scheduled_start_at, me.time_zone)}) · ${i.duration_minutes} min` : "Sin horario confirmado"}
          {" · "}{i.visibility}
        </div>
      </div>
      <span className={`pill ${i.awaiting_me || i.my_choice_needed ? "pink" : i.status === "programada" ? "lime" : ""}`}>
        {i.awaiting_me ? "Te toca responder" : i.my_choice_needed ? "Te toca elegir" : LABEL[i.status] ?? i.status}
      </span>
    </li>
  );

  return (
    <>
      <h1>Agenda</h1>
      <p className="muted">Horarios en tu zona: {me.time_zone.replace(/_/g, " ")}.</p>

      {needsMe.length > 0 && (
        <section className="card accent" aria-labelledby="pendientes">
          <h2 id="pendientes"><span className="badge-dot" aria-hidden="true" />Necesitan tu respuesta</h2>
          <ul className="list-plain">{needsMe.map((i) => <Row key={i.public_id} i={i} />)}</ul>
        </section>
      )}

      <section className="card" aria-labelledby="proximas">
        <h2 id="proximas">Próximas batallas</h2>
        {upcoming.length === 0 ? (
          <p className="muted">No tenés batallas programadas. <Link href="/rivales">Desafiá a alguien</Link>.</p>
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

      <section className="card" aria-labelledby="torneos">
        <h2 id="torneos">Mis campeonatos</h2>
        {regs.length === 0 ? (
          <p className="muted">No estás inscripto en ningún campeonato. <Link href="/campeonatos">Ver campeonatos</Link>.</p>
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

      {closed.length > 0 && (
        <details className="card">
          <summary>Recientes cerradas ({closed.length})</summary>
          <ul className="list-plain">{closed.map((i) => <Row key={i.public_id} i={i} />)}</ul>
        </details>
      )}
    </>
  );
}
