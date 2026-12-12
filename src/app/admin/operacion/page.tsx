import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { requireProfile } from "@/lib/server/guards";
import { requestDb } from "@/lib/server/session";
import { errorCode, errorMessage } from "@/lib/errors";

export const dynamic = "force-dynamic";
export const metadata = { title: "Operación del piloto" };

type Num = number | string | null;
interface Dashboard {
  days: number;
  funnel: Record<string, Num>;
  business: Record<string, Num>;
  community: Record<string, Num>;
  costs: Record<string, Num>;
  settings: { key: string; value: Num; unit: string; label: string }[];
  alerts: Record<string, Num>;
}

const LABELS: Record<string, string> = {
  cuentas: "Cuentas creadas", perfil_completo: "Perfil completo", primera_batalla: "Hicieron una batalla", primera_programacion: "Programaron una batalla",
  asistencias_confirmadas: "Asistencias confirmadas", checkouts_iniciados: "Checkouts iniciados", pagos_confirmados: "Pagos confirmados",
  inscripciones: "Inscripciones", inscriptos_que_compitieron: "Inscriptos que compitieron",
  suscriptores_pagos_activos: "Suscriptores activos", cancelaciones: "Cancelaciones", pagos_rechazados: "Pagos rechazados",
  reembolsos_y_contracargos: "Reembolsos y contracargos", cobrado: "Cobrado", planes_de_prueba_activos: "Planes de prueba activos",
  batallas_casuales: "Batallas casuales", batallas_finalizadas: "Batallas finalizadas", segundos_promedio_hasta_rival: "Segundos hasta rival (prom.)",
  busquedas_sin_rival: "Búsquedas sin rival", asistencia_promedio_programadas: "Asistencia prom. a programadas", votantes_unicos: "Votantes únicos",
  publico_que_regresa: "Público que regresa",
  minutos_publicados: "Minutos publicados", minutos_vistos: "Minutos vistos", medios_estimado: "Medios (USD est.)", evaluaciones: "Evaluaciones de jurado",
  jurados_estimado: "Jurados (USD est.)", procesamiento_pagos_estimado: "Procesamiento de pagos (est.)", costo_por_batalla_medios: "Medios por batalla (USD est.)",
};

async function updateSetting(fd: FormData) {
  "use server";
  const { db } = await requestDb();
  try {
    await db.rpc("admin_cost_setting_update", { p_key: String(fd.get("key")), p_value: Number(fd.get("value")) });
  } catch (e) {
    redirect(`/admin/operacion?error=${errorCode(e)}`);
  }
  redirect("/admin/operacion?ok=1#tarifas");
}

function Grid({ data, money }: { data: Record<string, Num>; money?: string | null }) {
  return (
    <div className="metric-grid">
      {Object.keys(LABELS).filter((k) => k in data).map((k) => [k, data[k]] as const).map(([k, v]) => (
        <div key={k} className="metric">
          <strong>{v === null ? "—" : k === "cobrado" && money ? `${money} ${v}` : String(v)}</strong>
          <span>{LABELS[k] ?? k}</span>
        </div>
      ))}
    </div>
  );
}

export default async function Operacion({ searchParams }: { searchParams: Promise<{ dias?: string; ok?: string; error?: string }> }) {
  const sp = await searchParams;
  const { db, me } = await requireProfile("/admin/operacion");
  if (!me.roles.includes("administrador")) notFound();
  const days = [7, 30, 90].includes(Number(sp.dias)) ? Number(sp.dias) : 30;
  const d = await db.rpc<Dashboard>("admin_ops_dashboard", { p_days: days });
  const err = errorMessage(sp.error);
  const a = d.alerts;
  const alerts: string[] = [];
  if (Number(a.batallas_en_vivo) >= Number(a.limite_batallas_en_vivo)) alerts.push(`Batallas en vivo: ${a.batallas_en_vivo} (límite ${a.limite_batallas_en_vivo}).`);
  if (Number(a.minutos_vistos_hoy) >= Number(a.limite_minutos_vistos_dia)) alerts.push(`Minutos vistos hoy: ${a.minutos_vistos_hoy}.`);
  if (Number(a.webhooks_con_error) > 0) alerts.push(`${a.webhooks_con_error} avisos de pago con error.`);
  if (Number(a.evaluaciones_atrasadas) > 0) alerts.push(`${a.evaluaciones_atrasadas} evaluaciones de jurado atrasadas.`);
  if (Number(a.reportes_abiertos) > 0) alerts.push(`${a.reportes_abiertos} reportes abiertos.`);
  if (Number(a.impugnaciones_abiertas) > 0) alerts.push(`${a.impugnaciones_abiertas} impugnaciones abiertas.`);

  return (
    <>
      <p className="eyebrow">Administración</p>
      <h1>Operación del piloto</h1>
      {err && <div className="notice error" role="alert">{err}</div>}
      {sp.ok && <div className="notice ok" role="status">Tarifa actualizada.</div>}
      <div className="row" role="group" aria-label="Período">
        {[7, 30, 90].map((n) => <Link key={n} className={`chip${n === days ? " on" : ""}`} href={`/admin/operacion?dias=${n}`}>{n} días</Link>)}
      </div>

      <section className={`card${alerts.length ? " alert-card" : ""}`}>
        <h2>Alertas</h2>
        {alerts.length === 0 ? <p className="muted">Todo en orden. {a.batallas_en_vivo} batallas en vivo ahora.</p> : (
          <ul className="list-plain">{alerts.map((t) => <li key={t}>{t}</li>)}</ul>
        )}
        <div className="link-row"><Link className="btn secondary" href="/moderacion">Ir a moderación</Link></div>
      </section>

      <section className="card"><h2>Embudo</h2><Grid data={d.funnel} /></section>
      <section className="card"><h2>Negocio</h2><Grid data={d.business} money={String(d.business.moneda ?? "")} /></section>
      <section className="card"><h2>Comunidad</h2><Grid data={d.community} /></section>
      <section className="card">
        <h2>Costos estimados</h2>
        <Grid data={d.costs} />
        <p className="small muted">Son estimaciones con las tarifas de abajo, no facturas. Ajustalas con los precios reales de cada proveedor.</p>
      </section>

      <section className="card" id="tarifas">
        <h2>Tarifas y umbrales</h2>
        <ul className="list-plain stack">
          {d.settings.map((s) => (
            <li key={s.key}>
              <form action={updateSetting} className="setting-row">
                <input type="hidden" name="key" value={s.key} />
                <label htmlFor={`s-${s.key}`} className="small">{s.label} <span className="muted">({s.unit})</span></label>
                <input id={`s-${s.key}`} name="value" type="number" step="any" min={0} defaultValue={String(s.value)} />
                <button className="btn secondary" type="submit">Guardar</button>
              </form>
            </li>
          ))}
        </ul>
      </section>
    </>
  );
}
