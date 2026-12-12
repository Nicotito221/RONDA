import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { requireProfile } from "@/lib/server/guards";
import { requestDb } from "@/lib/server/session";
import { errorCode, errorMessage } from "@/lib/errors";

export const dynamic = "force-dynamic";
export const metadata = { title: "Planes" };

interface Plan {
  id: string; code: string; version: number; name: string; description: string; price_amount: number; currency: string;
  max_active_tournaments: number; max_registrations_per_period: number; is_test: boolean; active: boolean; subscribers: number;
}

async function create(fd: FormData) {
  "use server";
  const { db } = await requestDb();
  try {
    await db.rpc("admin_plan_create_version", {
      p_code: "competidor", p_name: String(fd.get("name")), p_description: String(fd.get("description")),
      p_price: Number(fd.get("price")), p_currency: String(fd.get("currency")),
      p_max_active: Number(fd.get("max_active")), p_max_registrations: Number(fd.get("max_regs")),
      p_is_test: fd.get("kind") !== "real",
    });
  } catch (e) {
    redirect(`/admin/planes?error=${errorCode(e)}`);
  }
  redirect("/admin/planes?ok=creada");
}

async function activate(fd: FormData) {
  "use server";
  const { db } = await requestDb();
  try {
    await db.rpc("admin_plan_activate", { p_id: String(fd.get("id")), p_reason: String(fd.get("reason") ?? "") });
  } catch (e) {
    redirect(`/admin/planes?error=${errorCode(e)}`);
  }
  redirect("/admin/planes?ok=activada");
}

const OK: Record<string, string> = { creada: "Versión creada. Está inactiva hasta que la actives.", activada: "Versión activada. Las suscripciones existentes conservan su versión." };

export default async function Planes({ searchParams }: { searchParams: Promise<{ ok?: string; error?: string }> }) {
  const sp = await searchParams;
  const { db, me } = await requireProfile("/admin/planes");
  if (!me.roles.includes("administrador")) notFound();
  const plans = await db.rpc<Plan[]>("admin_plans");
  const err = errorMessage(sp.error);

  return (
    <>
      <p className="eyebrow">Administración</p>
      <h1>Planes</h1>
      {err && <div className="notice error" role="alert">{err}</div>}
      {sp.ok && OK[sp.ok] && <div className="notice ok" role="status">{OK[sp.ok]}</div>}

      <section className="card">
        <h2>Versiones de RONDA Competidor</h2>
        <ul className="list-plain">
          {plans.map((p) => (
            <li key={p.id} className="plan-row">
              <div className="row">
                <span className="pill">v{p.version}</span>
                {p.active && <span className="pill lime">Activa</span>}
                <span className={`pill ${p.is_test ? "warn" : "pink"}`}>{p.is_test ? "Importe de prueba" : "Importe real"}</span>
              </div>
              <h3>{p.name}</h3>
              <p className="small muted" style={{ margin: 0 }}>
                {p.currency} {Number(p.price_amount).toLocaleString("es-AR")} por mes · {p.max_active_tournaments} torneos simultáneos ·{" "}
                {p.max_registrations_per_period} inscripciones por período · {p.subscribers} {p.subscribers === 1 ? "suscripción" : "suscripciones"}
              </p>
              {!p.active && (
                <form action={activate} className="link-row" style={{ marginTop: "0.6rem" }}>
                  <input type="hidden" name="id" value={p.id} />
                  <input name="reason" type="text" required minLength={5} placeholder="Motivo del cambio" aria-label={`Motivo para activar v${p.version}`} />
                  <button className="btn secondary" type="submit">Activar</button>
                </form>
              )}
            </li>
          ))}
        </ul>
        <p className="small muted">Activar una versión no cambia el precio de quienes ya pagaron: cada suscripción queda en su versión.</p>
      </section>

      <form action={create} className="card stack">
        <h2>Nueva versión</h2>
        <div className="field"><label htmlFor="name">Nombre</label><input id="name" name="name" required minLength={3} defaultValue="RONDA Competidor" /></div>
        <div className="field"><label htmlFor="description">Descripción</label><input id="description" name="description" required minLength={10} defaultValue="Inscripción a campeonatos elegibles según nivel y cupo." /></div>
        <div className="grid two">
          <div className="field"><label htmlFor="price">Precio mensual</label><input id="price" name="price" type="number" min={1} step="0.01" required /></div>
          <div className="field"><label htmlFor="currency">Moneda</label><select id="currency" name="currency" defaultValue="ARS"><option>ARS</option><option>USD</option></select></div>
          <div className="field"><label htmlFor="max_active">Torneos simultáneos</label><input id="max_active" name="max_active" type="number" min={1} max={20} defaultValue={2} /></div>
          <div className="field"><label htmlFor="max_regs">Inscripciones por período</label><input id="max_regs" name="max_regs" type="number" min={1} max={50} defaultValue={4} /></div>
        </div>
        <fieldset className="stack">
          <legend>Tipo de importe</legend>
          <label className="check"><input type="radio" name="kind" value="prueba" defaultChecked /> De prueba (no es una oferta real)</label>
          <label className="check"><input type="radio" name="kind" value="real" /> Real: solo se puede activar con los cobros reales autorizados</label>
        </fieldset>
        <button className="btn" type="submit">Crear versión</button>
        <p className="small muted" style={{ margin: 0 }}>Ver la <Link href="/admin/lanzamiento">lista de lanzamiento</Link>.</p>
      </form>
    </>
  );
}
