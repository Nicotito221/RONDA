import Link from "next/link";
import { requestDb } from "@/lib/server/session";
import { formatInZone } from "@/lib/time";
import { Icon } from "@/components/Icon";
import { CommunitySlots } from "@/components/community/CommunitySlots";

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
interface NextMatch {
  tournament: string;
  slug: string;
  rival: string | null;
  battle: { public_id: string; status: string } | null;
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
  const [feed, open, agenda, next] = await Promise.all([
    db.rpc<{ live: Card[]; upcoming: Card[] }>("public_battles_feed"),
    db.rpc<TCard[]>("tournaments_catalog", { p_status: "inscripcion_abierta" }),
    profile?.onboarded ? db.rpc<AgendaItem[]>("my_agenda") : Promise.resolve([] as AgendaItem[]),
    profile ? db.rpc<NextMatch[]>("my_next_matches") : Promise.resolve([] as NextMatch[]),
  ]);
  const tz = profile?.time_zone ?? "America/Argentina/Buenos_Aires";
  const todo = agenda.filter((a) => a.awaiting_me || a.my_choice_needed || a.status === "preparacion_inmediata").length;

  const vs = (aliases: string[]) => (
    <span className="vsline">
      <span className="a">{aliases[0]}</span>
      <span className="x">vs</span>
      <span className="b">{aliases[1] ?? "…"}</span>
    </span>
  );

  return (
    <>
      <section className="hero home-hero">
        <div className="hero-copy">
          <p className="kicker">Freestyle en vivo · Argentina</p>
          <h1>
            <span className="line"><span>Rivales de tu nivel.</span></span>
            <span className="line"><span>Público real.</span></span>
          </h1>
          <p className="hero-lead">
            {profile
              ? `Hola, ${profile.alias}. Estás en nivel ${profile.level}${profile.provisional ? " (provisional)" : ""}: te mostramos rivales parejos y batallas para ver.`
              : "Entrá con una cuenta de prueba para usar la demo."}
          </p>
          {profile && !profile.onboarded && (
            <div className="notice warn">Te falta completar tu perfil. <Link href="/bienvenida">Completarlo ahora</Link></div>
          )}
          {todo > 0 && (
            <div className="notice ok"><span className="badge-dot" aria-hidden="true" />Tenés {todo} {todo === 1 ? "batalla que necesita" : "batallas que necesitan"} tu respuesta. <Link href="/agenda">Ir a la agenda</Link></div>
          )}
          {next.filter((n) => n.battle).map((n) => (
            <div key={n.battle!.public_id} className="notice ok">
              <strong>Tu próximo cruce:</strong> vs {n.rival} en {n.tournament}. <Link href={`/b/${n.battle!.public_id}`}>Ir al cruce</Link>
            </div>
          ))}
          <div className="hero-actions">
            {profile ? <Link className="btn" href="/buscar">Buscar rival</Link> : <Link className="btn" href="/ingresar">Ingresar</Link>}
            <Link className="btn secondary" href="/campeonatos">Ver campeonatos</Link>
          </div>
        </div>
        <aside className="hero-side" aria-label="Hoy en RONDA">
          <p className="side-title">Hoy en RONDA</p>
          <dl className="tally">
            <div className={feed.live.length > 0 ? "on" : undefined}><dt>En vivo</dt><dd>{feed.live.length}</dd></div>
            <div><dt>Programadas</dt><dd>{feed.upcoming.length}</dd></div>
            <div><dt>Torneos</dt><dd>{open.length}</dd></div>
          </dl>
          <ol className="steps">
            <li><span>1</span><div><strong>Buscá rival</strong><p>Te cruzamos al azar con alguien de tu nivel.</p></div></li>
            <li><span>2</span><div><strong>Batallá ahora o programá</strong><p>Cada encuentro tiene su enlace público para convocar.</p></div></li>
            <li><span>3</span><div><strong>Subí en el ranking</strong><p>Ganá cruces y avanzá en la llave de los campeonatos.</p></div></li>
          </ol>
        </aside>
      </section>

      <div className="home-grid">
      <section className="page-section" aria-labelledby="en-vivo">
        <div className="section-head"><h2 id="en-vivo">En vivo ahora</h2></div>
        {feed.live.length === 0 ? (
          <div className="card empty-state">
            <span className="ico"><Icon name="live" /></span>
            <div>
              <p>No hay batallas en vivo ahora. RONDA nunca muestra batallas ni espectadores de relleno.</p>
              {profile && <Link className="btn secondary" href="/buscar">Batallar ahora</Link>}
            </div>
          </div>
        ) : (
          feed.live.map((c) => (
            <Link key={c.public_id} className="card battle-card" href={`/b/${c.public_id}`}>
              <div className="top"><span className="pill pink">En vivo</span></div>
              {vs(c.aliases)}
            </Link>
          ))
        )}
      </section>

      <section className="page-section" aria-labelledby="proximas">
        <div className="section-head"><h2 id="proximas">Próximas batallas</h2>{profile && <Link href="/agenda">Ver agenda</Link>}</div>
        {feed.upcoming.length === 0 ? (
          <div className="card empty-state">
            <span className="ico"><Icon name="calendar" /></span>
            <p>No hay batallas públicas programadas. Las que se acuerden van a aparecer acá.</p>
          </div>
        ) : (
          feed.upcoming.map((c) => (
            <Link key={c.public_id} className="card battle-card" href={`/b/${c.public_id}`}>
              <div className="top">
                <span className="pill blue">Programada</span>
                <span className="small">{c.scheduled_start_at && formatInZone(c.scheduled_start_at, tz, { weekday: "short", month: "short", year: undefined })}</span>
              </div>
              {vs(c.aliases)}
              <p className="meta">{c.attendance_count} {c.attendance_count === 1 ? "persona va" : "personas van"} a estar{c.is_test_data && " · prueba"}</p>
            </Link>
          ))
        )}
      </section>

      <section className="page-section span-all" aria-labelledby="abiertos">
        <div className="section-head"><h2 id="abiertos">Campeonatos abiertos</h2><Link href="/campeonatos">Ver todos</Link></div>
        {open.length === 0 ? (
          <div className="card empty-state">
            <span className="ico"><Icon name="trophy" /></span>
            <p>No hay inscripciones abiertas ahora.</p>
          </div>
        ) : (
          <div className="card-grid">{open.slice(0, 3).map((t) => {
            const full = t.seats_taken >= t.size;
            return (
              <article key={t.slug} className="card t-card">
                <div className="row">{full ? <span className="pill">Cupo completo</span> : <span className="pill lime">Abierto</span>}{t.is_test_data && <span className="pill warn">prueba</span>}</div>
                <h3><Link href={`/campeonatos/${t.slug}`}>{t.name}</Link></h3>
                <p className="muted small" style={{ margin: 0 }}>Empieza {formatInZone(t.starts_at, tz, { weekday: undefined })}</p>
                <div className="plazas"><span>Plazas</span><strong>{t.seats_taken} de {t.size}</strong></div>
                <div className="seats" aria-hidden="true"><span style={{ width: `${Math.min(100, (t.seats_taken / t.size) * 100)}%` }} /></div>
                <div className="foot">
                  <span>Eliminación directa, {t.size} MCs</span>
                  <Link className={`btn ${full ? "secondary" : ""}`} href={`/campeonatos/${t.slug}`}>{full ? "Lista de espera" : "Ver e inscribirme"}</Link>
                </div>
              </article>
            );
          })}</div>
        )}
      </section>

      <section className="page-section span-all" aria-labelledby="buscar">
        <div className="section-head"><h2 id="buscar">Buscar rival por nivel</h2></div>
        <div className="pair">
        <div className="card empty-state">
          <span className="ico"><Icon name="search" /></span>
          <div>
            <p>RONDA elige al azar entre personas de tu nivel que buscan lo mismo que vos: batallar ahora o acordar un horario.</p>
            <Link className="btn secondary" href="/buscar">Buscar rival</Link>
          </div>
        </div>
        <div className="card"><h3 style={{ marginTop: 0 }}>Franjas de comunidad</h3><CommunitySlots db={db} timeZone={tz} /></div>
        </div>
      </section>
      </div>
    </>
  );
}
