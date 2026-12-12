import Link from "next/link";
import { notFound } from "next/navigation";
import { requestDb } from "@/lib/server/session";
import { formatInZone } from "@/lib/time";
import { errorMessage } from "@/lib/errors";
import { ReportForm } from "@/components/moderation/ReportForm";

export const dynamic = "force-dynamic";

interface Profile {
  alias: string; country: string; bio: string | null; interests: string[]; experience: string | null; is_test_data: boolean;
  level: number; rating: number; provisional: boolean; games: number;
  official: { wins: number; losses: number };
  public_favorite: number;
  titles: { name: string; slug: string }[];
  rating_history: { before: number; after: number; at: string; public_id: string }[];
  recent: { public_id: string; kind: string; status: string; at: string; rival: string | null; won: boolean | null; outcome: string | null; official: boolean | null }[];
}

export async function generateMetadata({ params }: { params: Promise<{ alias: string }> }) {
  const { alias } = await params;
  return { title: decodeURIComponent(alias) };
}

const initial = (s: string) => s.replace(/[^A-Za-z0-9]/g, "").slice(0, 1).toUpperCase() || "?";

export default async function Artista({ params, searchParams }: { params: Promise<{ alias: string }>; searchParams: Promise<{ reporte?: string; error?: string }> }) {
  const { alias } = await params;
  const sp = await searchParams;
  const { db, user } = await requestDb();
  const p = await db.rpc<Profile | null>("artist_profile", { p_alias: decodeURIComponent(alias) });
  if (!p) notFound();
  const tz = "America/Argentina/Buenos_Aires";
  return (
    <>
      <p className="eyebrow"><Link href="/ranking">← Ranking</Link></p>
      {sp.reporte === "enviado" && <div className="notice ok" role="status">Reporte enviado. Lo revisa el equipo de moderación.</div>}
      {errorMessage(sp.error) && <div className="notice error" role="alert">{errorMessage(sp.error)}</div>}
      <section className="hero stack" style={{ textAlign: "center" }}>
        <span className="avatar big" aria-hidden="true" style={{ margin: "0 auto" }}>{initial(p.alias)}</span>
        <h1 style={{ margin: 0 }}>{p.alias}</h1>
        <p className="muted" style={{ margin: 0 }}>
          {p.country} · nivel {p.level}{p.provisional ? " provisional" : ""}{p.experience ? ` · ${p.experience}` : ""}{p.is_test_data ? " · cuenta de prueba" : ""}
        </p>
        {p.interests.length > 0 && <div className="row" style={{ justifyContent: "center" }}>{p.interests.map((i) => <span key={i} className="pill">{i}</span>)}</div>}
      </section>

      <section className="card stack" aria-labelledby="competitivo">
        <h2 id="competitivo" style={{ margin: 0 }}>Competitivo</h2>
        <div className="stat-grid">
          <div className="stat"><strong className="tabular">{p.rating}</strong><span>puntuación</span></div>
          <div className="stat"><strong>{p.official.wins}</strong><span>victorias oficiales</span></div>
          <div className="stat"><strong>{p.official.losses}</strong><span>derrotas oficiales</span></div>
        </div>
        {p.titles.length > 0 && (
          <p style={{ margin: 0 }}>🏆 Campeón de {p.titles.map((t, i) => <span key={t.slug}>{i > 0 && ", "}<Link href={`/campeonatos/${t.slug}`}>{t.name}</Link></span>)}</p>
        )}
        {p.rating_history.length > 0 && (
          <details>
            <summary className="small">Historial de puntuación</summary>
            <ul className="list-plain small">
              {p.rating_history.map((h, i) => (
                <li key={i}>
                  {formatInZone(h.at, tz, { weekday: undefined })} · {h.before} → <span className={h.after >= h.before ? "delta-up" : "delta-down"}>{h.after}</span>
                  {" "}<Link href={`/b/${h.public_id}`}>ver cruce</Link>
                </li>
              ))}
            </ul>
          </details>
        )}
      </section>

      <section className="card stack" aria-labelledby="popularidad">
        <h2 id="popularidad" style={{ margin: 0 }}>Popularidad</h2>
        <p style={{ margin: 0 }}><strong>{p.public_favorite}</strong> {p.public_favorite === 1 ? "vez elegido" : "veces elegido"} favorito del público en batallas casuales.</p>
        <p className="small muted" style={{ margin: 0 }}>Se muestra aparte: el voto del público no cambia la puntuación competitiva.</p>
      </section>

      <section className="card">
        <h2>Batallas recientes</h2>
        {p.recent.length === 0 ? <p className="muted">Todavía no hay batallas públicas.</p> : (
          <ul className="list-plain">
            {p.recent.map((b) => (
              <li key={b.public_id}>
                <Link className="link-row" href={`/b/${b.public_id}`}>
                  <span>
                    <strong>vs {b.rival ?? "?"}</strong>
                    <span className="small muted"> · {b.kind === "campeonato" ? "campeonato" : "casual"} · {formatInZone(b.at, tz, { weekday: undefined })}</span>
                  </span>
                  <span className={`pill ${b.won ? "lime" : ""}`}>
                    {b.outcome === null ? "Sin resultado aún" : b.outcome === "ganador" ? (b.won ? (b.official ? "Ganó" : "Favorito") : (b.official ? "Perdió" : "No favorito")) : b.outcome === "ausencia" ? "Ausencia" : b.outcome === "empate" ? "Empate" : "Sin resultado"}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>
      {user && <ReportForm alias={p.alias} back={`/artistas/${encodeURIComponent(p.alias)}`} label={`Reportar a ${p.alias}`} />}
    </>
  );
}
