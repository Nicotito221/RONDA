import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { config } from "@/lib/config";
import { currentUser } from "@/lib/server/session";
import { deliverWebhook, demoSimulator, isDemoPayments, webhookSecret } from "@/lib/server/payments";
import type { MpAuthorizedPayment, MpPreapproval } from "@/lib/payments/mercadopago/api";

export const dynamic = "force-dynamic";
export const metadata = { title: "Simulador de pagos" };

/**
 * Checkout SIMULADO (solo demo local). Reemplaza la página de Mercado Pago:
 * cada botón cambia el estado del simulador y envía la notificación firmada
 * correspondiente al webhook real de la app.
 */
async function act(formData: FormData) {
  "use server";
  if (!isDemoPayments() || config.backend !== "demo") notFound();
  if (!(await currentUser())) redirect("/ingresar");
  const id = String(formData.get("id"));
  const action = String(formData.get("action"));
  const sim = demoSimulator();
  const secret = webhookSecret();
  let back = `/demo/checkout/${encodeURIComponent(id)}`;
  try {
    switch (action) {
      case "aprobar":
        await sim.authorize(id, "aprobado");
        back = "/suscripcion/retorno";
        break;
      case "rechazar":
        await sim.authorize(id, "rechazado");
        back = "/suscripcion/retorno";
        break;
      case "renovar":
        await sim.charge(id, "aprobado");
        break;
      case "renovacion_fallida":
        await sim.charge(id, "rechazado");
        break;
      case "reembolsar":
        await sim.reverseLastApproved(id, "refunded");
        break;
      case "contracargo":
        await sim.reverseLastApproved(id, "charged_back");
        break;
      case "duplicar":
        await sim.redeliverLast(deliverWebhook, secret);
        break;
      default:
        throw new Error("Acción desconocida");
    }
    await sim.deliverPending(deliverWebhook, secret);
  } catch (e) {
    redirect(`${back}?error=${encodeURIComponent(e instanceof Error ? e.message : "error")}`);
  }
  redirect(back);
}

export default async function DemoCheckout({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ error?: string }> }) {
  if (!isDemoPayments() || config.backend !== "demo") notFound();
  const { id } = await params;
  const { error } = await searchParams;
  if (!(await currentUser())) redirect(`/ingresar?next=/demo/checkout/${encodeURIComponent(id)}`);
  const sim = demoSimulator();
  let pre: MpPreapproval;
  try {
    pre = await sim.getPreapproval(id);
  } catch {
    notFound();
  }
  const notifications = await sim.notifications();
  const mine = notifications.filter((n) => n.query["data.id"] === id || n.query.type === "subscription_authorized_payment");
  const amount = pre.auto_recurring?.transaction_amount ?? 0;
  const currency = pre.auto_recurring?.currency_id ?? "ARS";
  const pending = (await Promise.all(
    mine.filter((n) => n.query.type === "subscription_authorized_payment").map((n) => sim.getAuthorizedPayment(n.query["data.id"]).catch(() => null)),
  )).filter((x): x is MpAuthorizedPayment => x !== null && x.preapproval_id === id);
  const uniqueCharges = [...new Map(pending.map((c) => [String(c.id), c])).values()];

  const Btn = ({ action, label, kind = "secondary" }: { action: string; label: string; kind?: string }) => (
    <form action={act}>
      <input type="hidden" name="id" value={id} />
      <input type="hidden" name="action" value={action} />
      <button className={`btn ${kind}`} type="submit">{label}</button>
    </form>
  );

  return (
    <>
      <p className="eyebrow">Simulador · no es Mercado Pago</p>
      <h1>Checkout de prueba</h1>
      <div className="notice warn">
        Esta pantalla reemplaza al checkout de Mercado Pago en la demo local. No se cobra nada ni se contacta a nadie.
        Cada acción manda una notificación firmada al webhook de RONDA, que consulta el estado al simulador antes de habilitar algo.
      </div>
      {error && <div className="notice error" role="alert">{error}</div>}

      <section className="card">
        <p className="eyebrow">Suscripción {pre.id}</p>
        <p>
          <strong>{new Intl.NumberFormat("es-AR", { style: "currency", currency }).format(amount)}</strong> por mes ·
          estado en el proveedor: <span className="pill">{pre.status}</span>
        </p>
        {pre.status === "pending" ? (
          <div className="row">
            <Btn action="aprobar" label="Pagar (aprobado)" kind="" />
            <Btn action="rechazar" label="Pagar (tarjeta rechazada)" kind="danger" />
          </div>
        ) : (
          <Link className="btn" href="/suscripcion">Ver mi membresía</Link>
        )}
      </section>

      {pre.status !== "pending" && (
        <section className="card">
          <h2>Escenarios para probar</h2>
          <p className="small muted">Simulan lo que haría el banco o el proveedor más adelante.</p>
          <div className="row">
            {pre.status === "authorized" && <Btn action="renovar" label="Renovación aprobada" />}
            {pre.status === "authorized" && <Btn action="renovacion_fallida" label="Renovación fallida" />}
            <Btn action="reembolsar" label="Reembolsar último cobro" />
            <Btn action="contracargo" label="Contracargo del último cobro" />
            <Btn action="duplicar" label="Reenviar última notificación (duplicado)" />
          </div>
        </section>
      )}

      <section className="card">
        <h2>Cobros en el simulador</h2>
        {uniqueCharges.length === 0 ? (
          <p className="muted">Todavía no hay cobros.</p>
        ) : (
          <table>
            <thead><tr><th scope="col">Cobro</th><th scope="col">Estado</th><th scope="col">Pago</th></tr></thead>
            <tbody>
              {uniqueCharges.map((c) => (
                <tr key={String(c.id)}><td>{String(c.id)}</td><td>{c.status}</td><td>{c.payment?.status ?? "—"}</td></tr>
              ))}
            </tbody>
          </table>
        )}
      </section>

      <section className="card">
        <h2>Notificaciones enviadas</h2>
        <p className="small muted">{notifications.length} en total. Las duplicadas se registran pero se procesan una sola vez.</p>
      </section>
    </>
  );
}
