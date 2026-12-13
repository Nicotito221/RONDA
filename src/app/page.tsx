import Link from "next/link";
import { ViewTransition } from "react";
import { requestDb } from "@/lib/server/session";
import { formatInZone } from "@/lib/time";
import { Icon } from "@/components/Icon";
import { LiquidType } from "@/components/LiquidType";
import { NumberTicker } from "@/components/fx/NumberTicker";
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
  const featured = feed.live[0] ?? feed.upcoming[0] ?? null;
  const featuredIsLive = !!feed.live[0];
  const rest = feed.upcoming.filter((c) => c.public_id !== featured?.public_id);

  return (
    <>
      <section className="home-hero">
        <div className="hero-copy">
          <p className="kicker"><span className="dot" aria-hidden="true" />Freestyle en vivo · Argentina</p>
          <h1>
            <span className="line"><span>Rivales de tu nivel.</span></span>
            <span className="line"><span className="hl">Público real.</span></span>
          </h1>
          <p className="hero-lead">
            {profile
              ? `Hola, ${profile.alias}. Estás en nivel ${profile.level}${profile.provisional ? " (provisional)" : ""}: te cruzamos con rivales parejos y te mostramos batallas para ver.`
              : "Batallas uno contra uno con gente de tu nivel, un enlace público para convocar y campeonatos con llave. Entrá con una cuenta de prueba para usar la demo."}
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
            {profile ? <Link className="btn lg" href="/buscar">Buscar rival</Link> : <Link className="btn lg" href="/ingresar">Ingresar</Link>}
            <Link className="btn lg secondary" href="/campeonatos">Ver campeonatos</Link>
          </div>
        </div>

        <aside aria-label={featured ? "Batalla destacada" : "Cómo funciona"}>
          {featured ? (
            <Link className="tile-card feature-battle" href={`/b/${featured.public_id}`}>
              <span className="beam" aria-hidden="true" />
              <ViewTransition name={`battle-${featured.public_id}`} share="morph" default="none">
                <div className="fb-poster">
                  <span className="fb-name fb-a">{featured.aliases[0]}<small>Esquina A</small></span>
                  <span className="vs-disc" aria-hidden="true">VS</span>
                  <span className="fb-name fb-b">{featured.aliases[1] ?? "…"}<small>Esquina B</small></span>
                </div>
              </ViewTransition>
              <div className="fb-meta">
                {featuredIsLive ? <span className="pill pink">En vivo</span> : <span className="pill blue">Programada</span>}
                <span>
                  {featured.scheduled_start_at && !featuredIsLive && <strong>{formatInZone(featured.scheduled_start_at, tz, { weekday: "short", month: "short", year: undefined })}</strong>}
                  {featuredIsLive ? <strong>Mirar gratis</strong> : <> · {featured.attendance_count} {featured.attendance_count === 1 ? "va" : "van"}</>}
                </span>
              </div>
            </Link>
          ) : (
            <div className="tile-card">
              <p className="tile-label">Cómo funciona</p>
              <ol className="steps">
                <li><span>1</span><div><strong>Buscá rival</strong><p>Te cruzamos al azar con alguien de tu nivel.</p></div></li>
                <li><span>2</span><div><strong>Batallá ahora o programá</strong><p>Cada encuentro tiene su enlace público para convocar.</p></div></li>
                <li><span>3</span><div><strong>Subí en el ranking</strong><p>Ganá cruces y avanzá en la llave de los campeonatos.</p></div></li>
              </ol>
            </div>
          )}
        </aside>
      </section>

      <section className="statement" aria-label="Cómo es una ronda">
        <LiquidType>Rimá en vivo. <span className="hl">Ganá la ronda.</span></LiquidType>
        <p>Dos MCs del mismo nivel, un enlace público para convocar y un público que vota. Nada de espectadores de relleno.</p>
      </section>

      <div className="bento">
        <section className="tile-card span-2" aria-labelledby="hoy">
          <header><h2 id="hoy">Hoy en RONDA</h2></header>
          <dl className="stats">
            <div className={feed.live.length > 0 ? "on" : undefined}><dt>En vivo</dt><dd><NumberTicker value={feed.live.length} /></dd></div>
            <div><dt>Programadas</dt><dd><NumberTicker value={feed.upcoming.length} /></dd></div>
            <div><dt>Torneos</dt><dd><NumberTicker value={open.length} /></dd></div>
          </dl>
        </section>

        <section className="tile-card span-4" aria-labelledby="en-vivo">
          <header><h2 id="en-vivo">En vivo ahora</h2></header>
          {feed.live.length === 0 ? (
            <div className="empty-state">
              <span className="ico"><Icon name="live" /></span>
              <div>
                <p>No hay batallas en vivo ahora. RONDA nunca muestra batallas ni espectadores de relleno.</p>
                {profile && <Link className="btn secondary sm" href="/buscar">Batallar ahora</Link>}
              </div>
            </div>
          ) : (
            <div className="card-grid">
              {feed.live.map((c) => (
                <Link key={c.public_id} className="card battle-card" href={`/b/${c.public_id}`}>
                  <div className="top"><span className="pill pink">En vivo</span></div>
                  {vs(c.aliases)}
                </Link>
              ))}
            </div>
          )}
        </section>

        <section className="tile-card span-6" aria-labelledby="proximas">
          <header><h2 id="proximas">Próximas batallas</h2>{profile && <Link href="/agenda">Ver agenda</Link>}</header>
          {feed.upcoming.length === 0 ? (
            <div className="empty-state">
              <span className="ico"><Icon name="calendar" /></span>
              <div><p style={{ margin: 0 }}>No hay batallas públicas programadas. Las que se acuerden van a aparecer acá.</p><Link className="btn secondary sm" href={profile ? "/rivales" : "/ingresar"}>{profile ? "Desafiar a alguien" : "Ingresar"}</Link></div>
            </div>
          ) : rest.length === 0 ? (
            <div className="empty-state">
              <span className="ico"><Icon name="calendar" /></span>
              <div><p style={{ margin: 0 }}>La única batalla programada es la destacada de arriba. Las próximas que se acuerden van a aparecer acá.</p><Link className="btn secondary sm" href={profile ? "/rivales" : "/ingresar"}>{profile ? "Desafiar a alguien" : "Ingresar"}</Link></div>
            </div>
          ) : (
            <div className="card-grid">
              {rest.map((c) => (
                <Link key={c.public_id} className="card battle-card" href={`/b/${c.public_id}`}>
                  <div className="top">
                    <span className="pill blue">Programada</span>
                    <span className="small">{c.scheduled_start_at && formatInZone(c.scheduled_start_at, tz, { weekday: "short", month: "short", year: undefined })}</span>
                  </div>
                  {vs(c.aliases)}
                  <p className="meta">{c.attendance_count} {c.attendance_count === 1 ? "persona va" : "personas van"} a estar{c.is_test_data && " · prueba"}</p>
                </Link>
              ))}
            </div>
          )}
        </section>

        <section className="tile-card span-6" aria-labelledby="abiertos">
          <header><h2 id="abiertos">Campeonatos abiertos</h2><Link href="/campeonatos">Ver todos</Link></header>
          {open.length === 0 ? (
            <div className="empty-state">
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

        <section className="tile-card span-3" aria-labelledby="buscar">
          <header><h2 id="buscar">Buscar rival por nivel</h2></header>
          <p className="muted">RONDA elige al azar entre personas de tu nivel que buscan lo mismo que vos: batallar ahora o acordar un horario.</p>
          {featured && (
            <ol className="steps">
              <li><span>1</span><div><strong>Buscá rival</strong><p>Te cruzamos con alguien de tu nivel.</p></div></li>
              <li><span>2</span><div><strong>Batallá ahora o programá</strong><p>Cada encuentro tiene su enlace público.</p></div></li>
            </ol>
          )}
          <div className="hero-actions" style={{ marginTop: "1.1rem" }}><Link className="btn secondary" href="/buscar">Buscar rival</Link></div>
        </section>

        <section className="tile-card span-3" aria-labelledby="franjas">
          <header><h2 id="franjas">Franjas de comunidad</h2></header>
          <CommunitySlots db={db} timeZone={tz} />
        </section>
      </div>
    </>
  );
}
