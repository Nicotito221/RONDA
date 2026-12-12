import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { requireProfile } from "@/lib/server/guards";
import { requestDb } from "@/lib/server/session";
import { errorCode, errorMessage } from "@/lib/errors";
import { formatInZone } from "@/lib/time";

export const dynamic = "force-dynamic";
export const metadata = { title: "Moderación" };

interface Queue {
  reports: { id: string; category: string; detail: string; created_at: string; reporter: string; target: string | null; battle: string | null; target_reports: number; target_sanctions: number }[];
  verifications: { id: string; alias: string; type: string; organization: string; links: string; statement: string; created_at: string }[];
  live: { public_id: string; status: string; kind: string; aliases: string[] | null }[];
  recent_actions: { action: string; reason: string | null; at: string; actor: string | null; target: string | null }[];
}

const CATEGORY: Record<string, string> = { acoso: "Acoso", discriminacion: "Discriminación", contenido_sexual: "Contenido sexual", spam: "Spam", trampa: "Trampa", suplantacion: "Suplantación", otro: "Otro" };
const ACTION: Record<string, string> = {
  verificacion_aprobada: "Verificación aprobada", verificacion_rechazada: "Verificación rechazada", reporte_descartar: "Reporte descartado",
  reporte_advertencia: "Advertencia", reporte_suspension: "Suspensión", batalla_suspendida: "Batalla suspendida",
};

async function review(fd: FormData) {
  "use server";
  const { db } = await requestDb();
  try {
    await db.rpc("staff_verification_review", { p_id: String(fd.get("id")), p_approve: fd.get("op") === "aprobar", p_note: String(fd.get("note") ?? "") });
  } catch (e) {
    redirect(`/moderacion?error=${errorCode(e)}`);
  }
  redirect("/moderacion?ok=verificacion");
}

async function resolve(fd: FormData) {
  "use server";
  const { db } = await requestDb();
  const action = String(fd.get("action"));
  try {
    await db.rpc("staff_report_resolve", {
      p_id: String(fd.get("id")), p_action: action, p_reason: String(fd.get("reason") ?? ""),
      p_days: action === "suspension" ? Number(fd.get("days")) : null,
    });
  } catch (e) {
    redirect(`/moderacion?error=${errorCode(e)}`);
  }
  redirect("/moderacion?ok=reporte");
}

async function suspend(fd: FormData) {
  "use server";
  const { db } = await requestDb();
  try {
    await db.rpc("staff_battle_suspend", { p_public_id: String(fd.get("battle")), p_reason: String(fd.get("reason") ?? "") });
  } catch (e) {
    redirect(`/moderacion?error=${errorCode(e)}`);
  }
  redirect("/moderacion?ok=batalla");
}

const OK: Record<string, string> = { verificacion: "Solicitud revisada.", reporte: "Reporte resuelto y registrado.", batalla: "Batalla suspendida." };

export default async function Moderacion({ searchParams }: { searchParams: Promise<{ ok?: string; error?: string }> }) {
  const sp = await searchParams;
  const { db, me } = await requireProfile("/moderacion");
  if (!me.roles.includes("moderador") && !me.roles.includes("administrador")) notFound();
  const q = await db.rpc<Queue>("staff_queue");
  const err = errorMessage(sp.error);
  const when = (iso: string) => formatInZone(iso, me.time_zone, { weekday: undefined, month: "short" });

  return (
    <>
      <p className="eyebrow">Equipo</p>
      <h1>Moderación</h1>
      {err && <div className="notice error" role="alert">{err}</div>}
      {sp.ok && OK[sp.ok] && <div className="notice ok" role="status">{OK[sp.ok]}</div>}

      <div className="stat-grid" style={{ marginBottom: "1rem" }}>
        <div className="stat"><strong>{q.reports.length}</strong><span>reportes abiertos</span></div>
        <div className="stat"><strong>{q.verifications.length}</strong><span>verificaciones</span></div>
        <div className="stat"><strong>{q.live.length}</strong><span>en vivo</span></div>
      </div>

      <section className="card">
        <h2>Reportes</h2>
        {q.reports.length === 0 && <p className="muted">No hay reportes abiertos.</p>}
        <ul className="list-plain stack">
          {q.reports.map((r) => (
            <li key={r.id} className="proposal">
              <div className="proposal-head">
                <span className="chip status-rechazada">{CATEGORY[r.category]}</span>
                <span className="small muted">{when(r.created_at)}</span>
              </div>
              <p className="small">
                {r.target && <>Sobre <Link href={`/artistas/${encodeURIComponent(r.target)}`}>{r.target}</Link> ({r.target_reports} {Number(r.target_reports) === 1 ? "reporte" : "reportes"}, {r.target_sanctions} {Number(r.target_sanctions) === 1 ? "sanción" : "sanciones"}) · </>}
                {r.battle && <>Batalla <Link href={`/b/${r.battle}`}>/b/{r.battle}</Link> · </>}
                reportó {r.reporter}
              </p>
              <p className="proposal-msg">{r.detail}</p>
              {r.target ? (
                <form action={resolve} className="stack">
                  <input type="hidden" name="id" value={r.id} />
                  <div className="grid two">
                    <div className="field">
                      <label htmlFor={`a-${r.id}`}>Decisión</label>
                      <select id={`a-${r.id}`} name="action" defaultValue="advertencia">
                        <option value="descartar">Descartar</option>
                        <option value="advertencia">Advertencia</option>
                        <option value="suspension">Suspensión</option>
                      </select>
                    </div>
                    <div className="field">
                      <label htmlFor={`d-${r.id}`}>Días (si suspende)</label>
                      <input id={`d-${r.id}`} name="days" type="number" min={1} max={365} defaultValue={7} />
                    </div>
                  </div>
                  <div className="field">
                    <label htmlFor={`r-${r.id}`}>Motivo (queda en la auditoría)</label>
                    <input id={`r-${r.id}`} name="reason" type="text" required minLength={5} maxLength={300} />
                  </div>
                  <button className="btn secondary" type="submit">Resolver</button>
                </form>
              ) : (
                <form action={resolve} className="link-row">
                  <input type="hidden" name="id" value={r.id} />
                  <input type="hidden" name="action" value="descartar" />
                  <input name="reason" type="text" required minLength={5} placeholder="Motivo" aria-label="Motivo" />
                  <button className="btn secondary" type="submit">Cerrar reporte</button>
                </form>
              )}
            </li>
          ))}
        </ul>
      </section>

      <section className="card">
        <h2>Verificaciones pendientes</h2>
        {q.verifications.length === 0 && <p className="muted">No hay solicitudes pendientes.</p>}
        <ul className="list-plain stack">
          {q.verifications.map((v) => (
            <li key={v.id} className="proposal">
              <h3>{v.alias} · {v.organization}</h3>
              <p className="small muted">{v.type} · {when(v.created_at)}</p>
              <p className="small">Enlaces: {v.links}</p>
              <p className="proposal-msg">{v.statement}</p>
              <form action={review} className="stack">
                <input type="hidden" name="id" value={v.id} />
                <div className="field">
                  <label htmlFor={`n-${v.id}`}>Nota (la ve quien pidió)</label>
                  <input id={`n-${v.id}`} name="note" type="text" required minLength={5} maxLength={300} />
                </div>
                <div className="link-row">
                  <button className="btn" name="op" value="aprobar" type="submit">Aprobar</button>
                  <button className="btn secondary" name="op" value="rechazar" type="submit">Rechazar</button>
                </div>
              </form>
            </li>
          ))}
        </ul>
      </section>

      <section className="card">
        <h2>Batallas en vivo</h2>
        {q.live.length === 0 && <p className="muted">Ninguna batalla en vivo ahora.</p>}
        <ul className="list-plain stack">
          {q.live.map((b) => (
            <li key={b.public_id}>
              <p><Link href={`/b/${b.public_id}`}>{(b.aliases ?? []).join(" vs ")}</Link> <span className="small muted">· {b.kind} · {b.status}</span></p>
              <form action={suspend} className="link-row">
                <input type="hidden" name="battle" value={b.public_id} />
                <input name="reason" type="text" required minLength={5} placeholder="Motivo" aria-label="Motivo de la suspensión" />
                <button className="btn danger" type="submit">Suspender</button>
              </form>
            </li>
          ))}
        </ul>
      </section>

      <section className="card">
        <h2>Últimas acciones</h2>
        {q.recent_actions.length === 0 && <p className="muted">Sin acciones todavía.</p>}
        <ul className="list-plain">
          {q.recent_actions.map((a, i) => (
            <li key={i} className="small">
              <strong>{ACTION[a.action] ?? a.action}</strong>{a.target ? ` · ${a.target}` : ""} · por {a.actor} · {when(a.at)}
              {a.reason && <span className="muted"> · {a.reason}</span>}
            </li>
          ))}
        </ul>
      </section>
    </>
  );
}
