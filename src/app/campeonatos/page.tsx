import Link from "next/link";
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
      <h1>Campeonatos</h1>
      <p className="muted">Eliminación directa de 8 o 16, por nivel. Mirá cupos, fechas y reglas antes de pagar.</p>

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

      {list.length === 0 ? (
        <div className="card">
          <h2>No hay campeonatos con esos filtros</h2>
          <p className="muted">Cuando se publiquen, vas a verlos acá. No vendemos acceso a eventos que todavía no existen.</p>
        </div>
      ) : (
        <div className="grid two">
          {list.map((t) => {
            const st = T_STATUS[t.status] ?? { text: t.status, tone: "" };
            const pct = Math.min(100, Math.round((t.seats_taken / t.size) * 100));
            return (
              <article key={t.slug} className="card">
                <div className="row" style={{ justifyContent: "space-between" }}>
                  <span className={`pill ${st.tone}`}>{st.text}</span>
                  {t.is_test_data && <span className="pill warn">prueba</span>}
                </div>
                <h2 style={{ marginTop: "0.75rem" }}><Link href={`/campeonatos/${t.slug}`} style={{ color: "inherit" }}>{t.name}</Link></h2>
                <p className="small muted">
                  Niveles {t.level_min}{t.level_max !== t.level_min ? `–${t.level_max}` : ""} · llave de {t.size} · {t.organizer_name}
                </p>
                <p className="small">Empieza {formatInZone(t.starts_at, tz)}</p>
                <div className="seats" role="img" aria-label={`${t.seats_taken} de ${t.size} plazas ocupadas`}><span style={{ width: `${pct}%` }} /></div>
                <p className="small muted">{t.seats_taken} de {t.size} plazas{t.seats_taken >= t.size ? " · completo" : ""}</p>
                {t.my_status && <p><span className="pill lime">{t.my_status === "confirmada" ? "Estás inscripto" : "Estás en lista de espera"}</span></p>}
                <Link className="btn secondary block" href={`/campeonatos/${t.slug}`}>Ver detalle</Link>
              </article>
            );
          })}
        </div>
      )}
    </>
  );
}
