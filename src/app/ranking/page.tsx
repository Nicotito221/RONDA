import Link from "next/link";
import { Icon } from "@/components/Icon";
import { requestDb } from "@/lib/server/session";

export const dynamic = "force-dynamic";
export const metadata = { title: "Ranking" };

interface Row { alias: string; country: string; level: number; rating: number; provisional: boolean; games: number; is_test_data: boolean }

const BANDS = [
  { level: 1, range: "menos de 1250" },
  { level: 2, range: "1250 a 1399" },
  { level: 3, range: "1400 a 1549" },
  { level: 4, range: "1550 a 1699" },
  { level: 5, range: "1700 o más" },
];

export default async function Ranking({ searchParams }: { searchParams: Promise<{ nivel?: string }> }) {
  const { nivel } = await searchParams;
  const level = nivel && /^[1-5]$/.test(nivel) ? Number(nivel) : null;
  const { db } = await requestDb();
  const rows = await db.rpc<Row[]>("ranking", { p_level: level });
  return (
    <>
      <p className="eyebrow">Competencia</p>
      <h1>Ranking</h1>
      <p className="muted">Puntuación competitiva (Elo, versión elo-v1). Solo la mueven los resultados oficiales de campeonato; las batallas casuales y los votos del público no la cambian.</p>
      <nav className="tabs" aria-label="Filtrar por nivel">
        <Link href="/ranking" aria-current={level === null ? "page" : undefined}>Todos</Link>
        {BANDS.map((b) => <Link key={b.level} href={`/ranking?nivel=${b.level}`} aria-current={level === b.level ? "page" : undefined}>Nivel {b.level}</Link>)}
      </nav>
      <div className="detail">
      <div className="detail-main">
      <section className="card o-1">
        {rows.length === 0 ? <div className="empty-state"><span className="ico"><Icon name="search" /></span><div><p style={{ margin: 0 }}>No hay artistas en este nivel todavía.</p><Link className="btn secondary sm" href="/ranking">Ver todos los niveles</Link></div></div> : (
          <ol className="list-plain">
            {rows.map((r, i) => (
              <li key={r.alias}>
                <Link className="rank-row" href={`/artistas/${encodeURIComponent(r.alias)}`}>
                  <span className="pos">{i + 1}</span>
                  <span className="who">
                    <strong>{r.alias}</strong>
                    <span className="small muted">{r.country} · nivel {r.level}{r.provisional ? " provisional" : ""}{r.is_test_data ? " · prueba" : ""}</span>
                  </span>
                  <strong className="tabular">{r.rating}</strong>
                </Link>
              </li>
            ))}
          </ol>
        )}
      </section>
      </div>
      <aside className="detail-aside">
      <section className="card o-2">
        <h2>Niveles publicados</h2>
        <table className="rubric-table small">
          <thead><tr><th scope="col">Nivel</th><th scope="col">Puntuación</th></tr></thead>
          <tbody>{BANDS.map((b) => <tr key={b.level}><td>{b.level}</td><td>{b.range}</td></tr>)}</tbody>
        </table>
        <p className="small muted">Cuentas nuevas: nivel provisional hasta 5 resultados oficiales (K = 48; después K = 32). Cada cambio queda registrado con el valor anterior y el nuevo.</p>
      </section>
      </aside>
      </div>
    </>
  );
}
