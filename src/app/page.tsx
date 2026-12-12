import Link from "next/link";
import { requestDb } from "@/lib/server/session";
import { formatInZone } from "@/lib/time";
import { Icon } from "@/components/Icon";

export const dynamic = "force-dynamic";

interface Profile {
  alias: string;
  level: number;
  provisional: boolean;
  onboarded: boolean;
  time_zone: string;
}
interface Card {
  public_id: string;
  status: string;
  scheduled_start_at: string | null;
  is_test_data: boolean;
  aliases: string[];
  attendance_count: number;
}
interface AgendaItem {
  awaiting_me: boolean;
  my_choice_needed: boolean;
  status: string;
}
interface TCard {
  slug: string;
  name: string;
  seats_taken: number;
  size: number;
  starts_at: string;
  is_test_data: boolean;
}

export default async function Home() {
  const { db, user } = await requestDb();
  const profile = user ? await db.rpc<Profile | null>("my_profile") : null;
  const [feed, open, agenda] = await Promise.all([
    db.rpc<{ live: Card[]; upcoming: Card[] }>("public_battles_feed"),
    db.rpc<TCard[]>("tournaments_catalog", { p_status: "inscripcion_abierta" }),
    profile?.onboarded ? db.rpc<AgendaItem[]>("my_agenda") : Promise.resolve([] as AgendaItem[]),
  ]);
  const tz = profile?.time_zone ?? "America/Argentina/Buenos_Aires";
  const todo = agenda.filter((a) => a.awaiting_me || a.my_choice_needed || a.status === "preparacion_inmediata").length;

  return (
    <>
      <section className="hero">
        {profile && (
          <div className="me-strip">
            <span className="avatar" aria-hidden="true">{profile.alias.replace(/[^A-Za-z0-9]/g, "").slice(0, 1).toUpperCase()}</span>
            <span>
              <strong>{profile.alias}</strong>
              <span className="small muted">Nivel {profile.level}{profile.provisional ? " (provisional)" : ""}</span>
            </span>
          </div>
        )}
        <h1 style={{ marginTop: profile ? "1.1rem" : 0 }}>
          Rivales de tu nivel. <em>Público real.</em>
        </h1>
        {!profile && <p className="muted">Entrá con una cuenta de prueba para usar la demo.</p>}
        {profile && !profile.onboarded && (
          <div className="notice warn">Te falta completar tu perfil. <Link href="/bienvenida">Completarlo ahora</Link></div>
        )}
        {todo > 0 && (
          <div className="notice ok"><span className="badge-dot" aria-hidden="true" />Tenés {todo} {todo === 1 ? "batalla que necesita" : "batallas que necesitan"} tu respuesta. <Link href="/agenda">Ir a la agenda</Link></div>
        )}
        <div className="hero-actions">
          {profile ? <Link className="btn" href="/rivales">Desafiar a un rival</Link> : <Link className="btn" href="/ingresar">Ingresar</Link>}
          <Link className="btn secondary" href="/campeonatos">Ver campeonatos</Link>
        </div>
      </section>

      <div className="grid two">
        <section className="card" aria-labelledby="en-vivo">
          <div className="section-head"><h2 id="en-vivo">En vivo</h2></div>
          {feed.live.length === 0 ? (
            <div className="empty-state">
              <span className="ico"><Icon name="live" /></span>
              <p>No hay batallas en vivo ahora. RONDA nunca muestra batallas ni espectadores de relleno.</p>
            </div>
          ) : (
            <ul className="list-plain">
              {feed.live.map((c) => (
                <li key={c.public_id}>
                  <Link className="link-row" href={`/b/${c.public_id}`}>
                    <span className="ico pink"><Icon name="live" /></span>
                    <span className="body"><strong>{c.aliases.join(" vs ")}</strong><span className="pill pink">En vivo</span></span>
                    <Icon name="chevron" className="chev" />
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </section>
        <section className="card" aria-labelledby="proximas">
          <div className="section-head"><h2 id="proximas">Próximas batallas</h2>{profile && <Link href="/agenda">Mi agenda</Link>}</div>
          {feed.upcoming.length === 0 ? (
            <div className="empty-state">
              <span className="ico"><Icon name="calendar" /></span>
              <p>No hay batallas públicas programadas. Las que se acuerden van a aparecer acá.</p>
            </div>
          ) : (
            <ul className="list-plain">
              {feed.upcoming.map((c) => (
                <li key={c.public_id}>
                  <Link className="link-row" href={`/b/${c.public_id}`}>
                    <span className="ico"><Icon name="calendar" /></span>
                    <span className="body">
                      <strong>{c.aliases.join(" vs ")}</strong>
                      <span className="small muted">
                        {c.scheduled_start_at && formatInZone(c.scheduled_start_at, tz)} · {c.attendance_count} van a estar
                        {c.is_test_data && " · prueba"}
                      </span>
                    </span>
                    <Icon name="chevron" className="chev" />
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      <section className="card" aria-labelledby="abiertos">
        <div className="section-head"><h2 id="abiertos">Campeonatos abiertos</h2><Link href="/campeonatos">Ver todos</Link></div>
        {open.length === 0 ? (
          <div className="empty-state">
            <span className="ico"><Icon name="trophy" /></span>
            <p>No hay inscripciones abiertas ahora.</p>
          </div>
        ) : (
          <ul className="list-plain">
            {open.slice(0, 3).map((t) => (
              <li key={t.slug}>
                <Link className="link-row" href={`/campeonatos/${t.slug}`}>
                  <span className="ico"><Icon name="trophy" /></span>
                  <span className="body">
                    <strong>{t.name}</strong>
                    <span className="small muted">{t.seats_taken}/{t.size} plazas · empieza {formatInZone(t.starts_at, tz, { weekday: undefined })}</span>
                    <span className="seats" aria-hidden="true"><span style={{ width: `${Math.min(100, (t.seats_taken / t.size) * 100)}%` }} /></span>
                  </span>
                  <Icon name="chevron" className="chev" />
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="card" aria-labelledby="buscar">
        <div className="section-head"><h2 id="buscar">Buscar rival por nivel</h2></div>
        <div className="empty-state">
          <span className="ico"><Icon name="search" /></span>
          <div>
            <p>La búsqueda aleatoria entre personas de tu nivel llega en la etapa 3. Mientras tanto, desafiá a alguien desde Rivales.</p>
            <Link className="btn secondary" href="/medios">Probar sala de audio y video</Link>
          </div>
        </div>
      </section>
    </>
  );
}
