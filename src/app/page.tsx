import Link from "next/link";
import { requestDb } from "@/lib/server/session";
import { formatInZone } from "@/lib/time";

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
        <p className="eyebrow">Freestyle · batallas de rap</p>
        <h1>
          Rivales de tu nivel. <em>Público real.</em>
        </h1>
        <p className="muted">
          {profile
            ? `Hola, ${profile.alias}. Nivel ${profile.level}${profile.provisional ? " (provisional)" : ""}.`
            : "Entrá con una cuenta de prueba para usar la demo."}
        </p>
        {profile && !profile.onboarded && (
          <div className="notice warn">Te falta completar tu perfil. <Link href="/bienvenida">Completarlo ahora</Link></div>
        )}
        {todo > 0 && (
          <div className="notice ok"><span className="badge-dot" aria-hidden="true" />Tenés {todo} {todo === 1 ? "batalla que necesita" : "batallas que necesitan"} tu respuesta. <Link href="/agenda">Ir a la agenda</Link></div>
        )}
        <div className="row">
          {profile ? <Link className="btn" href="/rivales">Desafiar a un rival</Link> : <Link className="btn" href="/ingresar">Ingresar</Link>}
          <Link className="btn secondary" href="/campeonatos">Ver campeonatos</Link>
        </div>
      </section>

      <div className="grid two">
        <section className="card" aria-labelledby="en-vivo">
          <h2 id="en-vivo">En vivo</h2>
          {feed.live.length === 0 ? (
            <p className="muted">No hay batallas en vivo ahora. RONDA nunca muestra batallas ni espectadores de relleno.</p>
          ) : (
            <ul className="list-plain">
              {feed.live.map((c) => (
                <li key={c.public_id} className="artist">
                  <Link href={`/b/${c.public_id}`}><strong>{c.aliases.join(" vs ")}</strong></Link>
                  <span className="pill pink">En vivo</span>
                </li>
              ))}
            </ul>
          )}
        </section>
        <section className="card" aria-labelledby="proximas">
          <h2 id="proximas">Próximas batallas</h2>
          {feed.upcoming.length === 0 ? (
            <p className="muted">No hay batallas públicas programadas.</p>
          ) : (
            <ul className="list-plain">
              {feed.upcoming.map((c) => (
                <li key={c.public_id}>
                  <Link href={`/b/${c.public_id}`}><strong>{c.aliases.join(" vs ")}</strong></Link>
                  <div className="small muted">
                    {c.scheduled_start_at && formatInZone(c.scheduled_start_at, tz)} · {c.attendance_count} van a estar
                    {c.is_test_data && " · prueba"}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>
        <section className="card" aria-labelledby="abiertos">
          <h2 id="abiertos">Campeonatos abiertos</h2>
          {open.length === 0 ? (
            <p className="muted">No hay inscripciones abiertas ahora.</p>
          ) : (
            <ul className="list-plain">
              {open.slice(0, 3).map((t) => (
                <li key={t.slug}>
                  <Link href={`/campeonatos/${t.slug}`}><strong>{t.name}</strong></Link>
                  <div className="small muted">{t.seats_taken}/{t.size} plazas · empieza {formatInZone(t.starts_at, tz, { weekday: undefined })}</div>
                </li>
              ))}
            </ul>
          )}
        </section>
        <section className="card" aria-labelledby="buscar">
          <h2 id="buscar">Buscar rival por nivel</h2>
          <p className="muted">La búsqueda aleatoria entre personas de tu nivel llega en la etapa 3. Mientras tanto, desafiá a alguien desde Rivales.</p>
          <Link className="btn secondary" href="/medios">Probar sala de audio y video</Link>
        </section>
      </div>
    </>
  );
}
