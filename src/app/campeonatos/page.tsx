import Link from "next/link";
import { Icon } from "@/components/Icon";
import { requestDb } from "@/lib/server/session";
import { formatInZone } from "@/lib/time";
import { T_STATUS, type TournamentCard } from "@/lib/tournament-ui";

export const dynamic = "force-dynamic";
export const metadata = { title: "Campeonatos" };

const FILTERS = [
  ["", "Todos"],
  ["inscripcion_abierta", "Inscripción abierta"],
  ["publicado", "Próximamente"],
  ["en_curso", "En curso"],
  ["finalizado", "Finalizados"],
];

export default async function Campeonatos({ searchParams }: { searchParams: Promise<{ estado?: string; nivel?: string }> }) {
  const sp = await searchParams;
  const { db, user } = await requestDb();
  const me = user ? await db.rpc<{ level: number; time_zone: string } | null>("my_profile") : null;
  const level = sp.nivel === "mio" ? me?.level ?? null : sp.nivel ? Number(sp.nivel) : null;
  const list = await db.rpc<TournamentCard[]>("tournaments_catalog", { p_level: level, p_status: sp.estado ?? null });
  const tz = me?.time_zone ?? "America/Argentina/Buenos_Aires";
  const qs = (k: string, val: string) => {
    const p = new URLSearchParams({ ...(sp.estado ? { estado: sp.estado } : {}), ...(sp.nivel ? { nivel: sp.nivel } : {}) });
    if (val) p.set(k, val); else p.delete(k);
    const s = p.toString();
    return s ? `/campeonatos?${s}` : "/campeonatos";
  };

  return (
    <>
      <header className="page-head">
        <div>
          <p className="kicker"><span className="dot" />Torneos</p>
          <h1>Campeonatos</h1>
          <p className="lead">Eliminación directa de 8 o 16, por nivel. Mirá cupos, fechas y reglas antes de pagar.</p>
        </div>
      </header>
      <div className="filter-bar">

      <nav className="tabs" aria-label="Filtrar por estado">
        {FILTERS.map(([v, l]) => (
          <Link key={v} href={qs("estado", v!)} aria-current={(sp.estado ?? "") === v ? "page" : undefined}>{l}</Link>
        ))}
      </nav>
      {me && (
        <nav className="tabs" aria-label="Filtrar por nivel">
          <Link href={qs("nivel", "")} aria-current={!sp.nivel ? "page" : undefined}>Todos los niveles</Link>
          <Link href={qs("nivel", "mio")} aria-current={sp.nivel === "mio" ? "page" : undefined}>Mi nivel ({me.level})</Link>
        </nav>
      )}
      </div>

      {list.length === 0 ? (
        <div className="card empty-state">
          <span className="ico"><Icon name="trophy" /></span>
          <div>
            <h2>No hay campeonatos con esos filtros</h2>
            <p className="muted">Cuando se publiquen, vas a verlos acá. No vendemos acceso a eventos que todavía no existen.</p>
            <Link className="btn secondary sm" href="/campeonatos">Ver todos</Link>
          </div>
        </div>
      ) : (
        <div className="card-grid stagger">
          {list.map((t) => {
            const st = T_STATUS[t.status] ?? { text: t.status, tone: "" };
            const pct = Math.min(100, Math.round((t.seats_taken / t.size) * 100));
            const full = t.seats_taken >= t.size;
            return (
              <article key={t.slug} className="card t-card">
                <div className="row">
                  <span className={`pill ${st.tone}`}>{st.text}</span>
                  {t.my_status && <span className="pill lime">{t.my_status === "confirmada" ? "Estás inscripto" : "Estás en lista de espera"}</span>}
                  {t.is_test_data && <span className="pill warn">prueba</span>}
                </div>
                <h3><Link href={`/campeonatos/${t.slug}`}>{t.name}</Link></h3>
                <p className="small muted" style={{ margin: 0 }}>
                  Niveles {t.level_min}{t.level_max !== t.level_min ? `–${t.level_max}` : ""} · llave de {t.size} · {t.organizer_name}
                </p>
                <p className="small" style={{ margin: "0.35rem 0 0" }}>Empieza {formatInZone(t.starts_at, tz)}</p>
                <div className="plazas"><span>Plazas</span><strong>{t.seats_taken} de {t.size}{full ? " · completo" : ""}</strong></div>
                <div className="seats" role="img" aria-label={`${t.seats_taken} de ${t.size} plazas ocupadas`}><span style={{ width: `${pct}%` }} /></div>
                <div className="foot">
                  <span>Eliminación directa</span>
                  <Link className={`btn ${full || t.my_status ? "secondary" : ""}`} href={`/campeonatos/${t.slug}`}>Ver detalle</Link>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </>
  );
}
