import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { requireProfile } from "@/lib/server/guards";
import { requestDb, serviceDb } from "@/lib/server/session";
import { errorCode, errorMessage } from "@/lib/errors";
import { config } from "@/lib/config";
import { formatInZone } from "@/lib/time";
import { POLICIES } from "@/lib/legal";

export const dynamic = "force-dynamic";
export const metadata = { title: "Lanzamiento" };

interface Check { key: string; label: string; ok: boolean; detail: string }
interface Status {
  settings: { real_charges_enabled: boolean; enabled_at: string | null; enabled_by: string | null; scope: string };
  checks: Check[];
  evidence: { key: string; label: string; detail: string; status: string; note: string | null; verified_at: string | null; verified_by: string | null }[];
  policies: { code: string; version: string; title: string; status: string; published_at: string | null }[];
  active_plan: { code: string; version: number; name: string; is_test: boolean; price_amount: number; currency: string } | null;
  waitlist: number;
}

/** Lo que solo se puede comprobar en el servidor: variables del entorno, sin mostrar ningún valor. */
function environmentChecks(): Check[] {
  const p = config.payments;
  const lk = config.livekit;
  return [
    { key: "backend", label: "Base de datos gestionada", ok: config.backend === "supabase", detail: config.backend === "supabase" ? "Supabase configurado" : "Demo local (PGlite)" },
    { key: "pagos", label: "Mercado Pago en producción", ok: p.provider === "mercadopago" && p.mpMode === "live" && !!p.mpAccessToken && !!p.mpWebhookSecret && !!p.mpCollectorId,
      detail: p.provider === "demo" ? "Simulador de pagos" : `Mercado Pago en modo ${p.mpMode}` },
    { key: "medios", label: "Medios con claves propias", ok: lk.apiKey !== "devkey" && !lk.url.startsWith("ws://localhost"), detail: lk.apiKey === "devkey" ? "LiveKit local en modo --dev" : "LiveKit configurado" },
    { key: "entorno", label: "Entorno de producción", ok: config.env === "production", detail: `Entorno: ${config.env}` },
  ];
}

async function mark(fd: FormData) {
  "use server";
  const { db } = await requestDb();
  try {
    await db.rpc("admin_evidence_mark", { p_key: String(fd.get("key")), p_verified: fd.get("op") === "verificar", p_note: String(fd.get("note") ?? "") });
  } catch (e) {
    redirect(`/admin/lanzamiento?error=${errorCode(e)}#evidencias`);
  }
  redirect("/admin/lanzamiento?ok=evidencia#evidencias");
}

async function publish(fd: FormData) {
  "use server";
  const { db } = await requestDb();
  try {
    await db.rpc("admin_policy_publish", { p_code: String(fd.get("code")), p_version: String(fd.get("version")), p_note: String(fd.get("note") ?? "") });
  } catch (e) {
    redirect(`/admin/lanzamiento?error=${errorCode(e)}#politicas`);
  }
  redirect("/admin/lanzamiento?ok=politica#politicas");
}

async function enableRealCharges(fd: FormData) {
  "use server";
  const { me } = await requireProfile("/admin/lanzamiento");
  if (!me.roles.includes("administrador")) notFound();
  // El entorno se comprueba en el servidor; la base vuelve a comprobar todo lo demás.
  if (environmentChecks().some((c) => !c.ok)) redirect("/admin/lanzamiento?error=entorno_no_listo");
  try {
    await serviceDb().rpc("launch_enable_real_charges", { p_admin: me.id, p_confirm: String(fd.get("confirm") ?? "") });
  } catch (e) {
    redirect(`/admin/lanzamiento?error=${errorCode(e)}`);
  }
  redirect("/admin/lanzamiento?ok=cobros");
}

const OK: Record<string, string> = { evidencia: "Evidencia actualizada.", politica: "Política publicada.", cobros: "Cobros reales activados." };

export default async function Lanzamiento({ searchParams }: { searchParams: Promise<{ ok?: string; error?: string }> }) {
  const sp = await searchParams;
  const { db, me } = await requireProfile("/admin/lanzamiento");
  if (!me.roles.includes("administrador")) notFound();
  const st = await db.rpc<Status>("admin_launch_status");
  const env = environmentChecks();
  const all = [...st.checks, ...env];
  const ready = all.filter((c) => c.key !== "campeonato_real").every((c) => c.ok);
  const done = all.filter((c) => c.ok).length;
  const err = errorMessage(sp.error);
  const when = (iso: string) => formatInZone(iso, me.time_zone, { weekday: undefined, hour: undefined, minute: undefined });

  return (
    <>
      <p className="eyebrow">Administración</p>
      <h1>Lanzamiento</h1>
      <p className="muted">{st.settings.scope}</p>
      {err && <div className="notice error" role="alert">{err}</div>}
      {sp.ok && OK[sp.ok] && <div className="notice ok" role="status">{OK[sp.ok]}</div>}

      <div className="stat-grid" style={{ marginBottom: "1rem" }}>
        <div className="stat"><strong>{done}/{all.length}</strong><span>controles listos</span></div>
        <div className="stat"><strong>{st.waitlist}</strong><span>esperan el aviso</span></div>
        <div className="stat"><strong>{st.active_plan ? `v${st.active_plan.version}` : "—"}</strong><span>{st.active_plan?.is_test ? "plan de prueba" : "plan activo"}</span></div>
      </div>

      <section className="card">
        <h2>Controles</h2>
        {all.map((c) => (
          <div key={c.key} className={`check-item${c.ok ? " ok" : ""}`}>
            <span className="mark" aria-hidden="true">{c.ok ? "✓" : "·"}</span>
            <div><strong>{c.label}</strong><p className="small muted">{c.ok ? "Listo" : "Pendiente"} · {c.detail}</p></div>
          </div>
        ))}
      </section>

      <section className="card" id="evidencias">
        <h2>Evidencias</h2>
        <p className="small muted">Cada una se marca con una nota que diga dónde está la prueba (informe, captura, acta).</p>
        {st.evidence.map((e) => (
          <div key={e.key} className={`check-item${e.status === "verificada" ? " ok" : ""}`}>
            <span className="mark" aria-hidden="true">{e.status === "verificada" ? "✓" : "·"}</span>
            <div className="stack" style={{ gap: "0.4rem" }}>
              <div><strong>{e.label}</strong><p className="small muted">{e.detail}</p></div>
              {e.status === "verificada" ? (
                <form action={mark} className="link-row">
                  <input type="hidden" name="key" value={e.key} />
                  <span className="small">{e.note} · {e.verified_by}{e.verified_at ? `, ${when(e.verified_at)}` : ""}</span>
                  <button className="btn secondary" name="op" value="reabrir" type="submit">Reabrir</button>
                </form>
              ) : (
                <form action={mark} className="link-row">
                  <input type="hidden" name="key" value={e.key} />
                  <input name="note" type="text" required minLength={10} placeholder="Dónde está la prueba" aria-label={`Evidencia: ${e.label}`} />
                  <button className="btn secondary" name="op" value="verificar" type="submit">Verificar</button>
                </form>
              )}
            </div>
          </div>
        ))}
      </section>

      <section className="card" id="politicas">
        <h2>Políticas</h2>
        {st.policies.map((p) => (
          <div key={`${p.code}-${p.version}`} className="plan-row">
            <div className="row">
              <span className={`pill ${p.status === "vigente" ? "lime" : "warn"}`}>{p.status === "vigente" ? "Vigente" : p.status === "borrador" ? "Borrador" : "Reemplazada"}</span>
              <span className="small muted">v{p.version}</span>
            </div>
            <h3><Link href={`/legal/${p.code}`}>{POLICIES[p.code]?.title ?? p.title}</Link></h3>
            {p.status === "borrador" && (
              <form action={publish} className="link-row">
                <input type="hidden" name="code" value={p.code} /><input type="hidden" name="version" value={p.version} />
                <input name="note" type="text" required minLength={5} placeholder="Quién la revisó" aria-label={`Revisión de ${p.title}`} />
                <button className="btn secondary" type="submit">Publicar</button>
              </form>
            )}
          </div>
        ))}
        <p className="small muted">Publicar exige la evidencia de revisión legal verificada.</p>
      </section>

      <section className={`card${st.settings.real_charges_enabled ? "" : " lock-card"}`}>
        <h2>Cobros reales</h2>
        {st.settings.real_charges_enabled ? (
          <p>Activados por {st.settings.enabled_by}{st.settings.enabled_at ? ` el ${when(st.settings.enabled_at)}` : ""}. Ya podés activar un plan con importe real en <Link href="/admin/planes">Planes</Link>.</p>
        ) : (
          <form action={enableRealCharges} className="stack">
            <p className="muted" style={{ margin: 0 }}>
              {ready
                ? "Todo listo. Escribí la frase de confirmación para habilitar cobros reales."
                : "Bloqueado: faltan controles. En la demo local nunca se habilita, porque no hay proveedor de pagos real configurado."}
            </p>
            <div className="field">
              <label htmlFor="confirm">Escribí ACTIVAR COBROS REALES</label>
              <input id="confirm" name="confirm" type="text" required disabled={!ready} autoComplete="off" />
            </div>
            <button className="btn danger" type="submit" disabled={!ready}>Activar cobros reales</button>
          </form>
        )}
      </section>
    </>
  );
}
