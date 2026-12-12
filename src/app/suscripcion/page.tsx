import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { config } from "@/lib/config";
import { RpcError } from "@/lib/db/types";
import { requestDb, serviceDb } from "@/lib/server/session";
import { deliverWebhook, demoSimulator, isDemoPayments, paymentProvider, webhookSecret } from "@/lib/server/payments";
import Link from "next/link";
import { BillingSummaryView, type BillingSummary } from "./summary";

export const dynamic = "force-dynamic";
export const metadata = { title: "Membresía" };

async function startCheckout(formData: FormData) {
  "use server";
  const { db, user } = await requestDb();
  if (!user) redirect("/ingresar?next=/suscripcion");
  // Solo navegación: recuerda a qué campeonato volver después del pago. No otorga nada.
  const para = String(formData.get("para") ?? "");
  if (/^[a-z0-9-]{3,60}$/.test(para)) {
    (await cookies()).set("ronda_para", para, { httpOnly: true, sameSite: "lax", maxAge: 3600, path: "/" });
  }
  // Registra la versión vigente (o el borrador del piloto) de las políticas que se aceptan.
  if (formData.get("acepto") === "on") await db.rpc("policies_accept", { p_codes: ["terminos", "reembolsos"] });
  let begin: { subscription_id: string; checkout_url: string | null; plan: { name: string; price_amount: number; currency: string; interval_months: number } };
  try {
    begin = await db.rpc("billing_begin_checkout", { p_plan_code: "competidor", p_provider: "mercadopago" });
  } catch (e) {
    redirect(`/suscripcion?error=${e instanceof RpcError ? encodeURIComponent(e.code) : "checkout"}`);
  }
  if (begin.checkout_url) redirect(begin.checkout_url);
  const provider = paymentProvider();
  const created = await provider.createSubscription({
    subscriptionId: begin.subscription_id,
    reason: begin.plan.name,
    amount: Number(begin.plan.price_amount),
    currency: begin.plan.currency,
    intervalMonths: begin.plan.interval_months,
    // En modo prueba de Mercado Pago el pagador debe ser una cuenta de prueba.
    payerEmail: isDemoPayments() ? "comprador@demo.ronda.test" : config.payments.mpTestPayerEmail,
    backUrl: `${config.siteUrl}/suscripcion/retorno`,
  });
  await serviceDb().rpc("billing_attach_provider_subscription", {
    p_subscription_id: begin.subscription_id,
    p_provider_subscription_id: created.providerSubscriptionId,
    p_checkout_url: created.checkoutUrl,
  });
  redirect(created.checkoutUrl);
}

async function cancelRenewal() {
  "use server";
  const { db, user } = await requestDb();
  if (!user) redirect("/ingresar?next=/suscripcion");
  let req: { provider_subscription_id: string | null };
  try {
    req = await db.rpc("billing_request_cancel");
  } catch (e) {
    redirect(`/suscripcion?error=${e instanceof RpcError ? encodeURIComponent(e.code) : "cancelar"}`);
  }
  if (req.provider_subscription_id) await paymentProvider().cancelSubscription(req.provider_subscription_id);
  // En la demo, el simulador entrega ya la notificación que Mercado Pago enviaría al webhook.
  if (isDemoPayments()) await demoSimulator().deliverPending(deliverWebhook, webhookSecret());
  redirect("/suscripcion?cancelacion=solicitada");
}

async function toggleWaitlist() {
  "use server";
  const { db, user } = await requestDb();
  if (!user) redirect("/ingresar?next=/suscripcion");
  await db.rpc("launch_waitlist_toggle");
  redirect("/suscripcion");
}

interface Offer { plan_active: boolean; real_charges: boolean; waitlisted: boolean; checkout_policies_ok: boolean }

const ERRORS: Record<string, string> = {
  aceptar_politicas: "Para suscribirte tenés que aceptar los términos y la política de reembolsos.",
  ya_suscripto: "Ya tenés una membresía activa.",
  plan_no_disponible: "No hay un plan disponible en este momento.",
  sin_suscripcion_activa: "No tenés una membresía activa para cancelar.",
};

export default async function Suscripcion({ searchParams }: { searchParams: Promise<{ error?: string; cancelacion?: string; para?: string }> }) {
  const { error, cancelacion, para } = await searchParams;
  const { db, user } = await requestDb();
  if (!user) redirect("/ingresar?next=/suscripcion");
  const [summary, offer] = await Promise.all([db.rpc<BillingSummary>("my_billing_summary"), db.rpc<Offer>("commercial_offer")]);
  const sub = summary.subscription;
  const canCheckout = !sub || sub.status === "pendiente" || sub.status === "finalizada" || (sub.status === "cancelacion_programada" && !summary.coverage_until);
  const canCancel = sub && (sub.status === "autorizada" || sub.status === "pausada");

  return (
    <>
      <h1>RONDA Competidor</h1>
      {isDemoPayments() && (
        <div className="notice warn">
          <strong>Pagos simulados.</strong> En la demo no se cobra nada: un simulador imita a Mercado Pago y manda
          notificaciones firmadas al mismo webhook que usará la integración real.
        </div>
      )}
      {error && <div className="notice error" role="alert">{ERRORS[error] ?? "No pudimos completar la operación. Probá de nuevo."}</div>}
      {cancelacion && (
        <div className="notice ok" role="status">
          Pediste cancelar la renovación. Conservás los beneficios hasta el fin del período pagado. El estado se actualiza cuando
          el proveedor lo confirma.
        </div>
      )}

      {para && (
        <div className="notice" role="status">
          Después del pago volvés al campeonato para confirmar tu inscripción. La plaza se confirma recién al inscribirte, si
          queda cupo.
        </div>
      )}
      {!offer.plan_active && !sub && (
        <section className="card stack">
          <h2>Todavía no hay membresía a la venta</h2>
          <p className="muted" style={{ margin: 0 }}>
            Estamos preparando el lanzamiento de los campeonatos. No vendemos acceso a eventos que todavía no existen: dejá tu aviso y
            te contamos cuando abra.
          </p>
          <form action={toggleWaitlist}>
            <button className={`btn ${offer.waitlisted ? "secondary" : ""}`} type="submit">{offer.waitlisted ? "✓ Te avisamos. Quitar aviso" : "Avisarme del lanzamiento"}</button>
          </form>
        </section>
      )}
      <BillingSummaryView summary={summary} />

      <section className="card">
        <h2>Qué incluye</h2>
        <ul className="muted">
          <li>Inscripción a campeonatos elegibles según nivel, cupo y condiciones publicadas.</li>
          {summary.plan && (
            <li>
              Hasta {summary.plan.max_active_tournaments} torneos simultáneos y {summary.plan.max_registrations_per_period} inscripciones por período.
            </li>
          )}
          <li>No da puntos, votos, rivales más fáciles ni decisiones favorables.</li>
          <li>No garantiza plaza en un torneo completo.</li>
        </ul>
        <p className="small muted">Cancelás la renovación cuando quieras y conservás el período pagado. <Link href="/legal">Ver todas las políticas</Link></p>
        <div className="row">
          {canCheckout && summary.plan && (
            <form action={startCheckout} className="stack">
              {para && <input type="hidden" name="para" value={para} />}
              <label className="check">
                <input type="checkbox" name="acepto" required defaultChecked={offer.checkout_policies_ok} />
                <span>Acepto los <Link href="/legal/terminos">términos</Link> y la <Link href="/legal/reembolsos">política de cancelaciones y reembolsos</Link></span>
              </label>
              <button className="btn" type="submit">
                {sub?.status === "pendiente" ? "Continuar al pago" : "Suscribirme"}
              </button>
            </form>
          )}
          {canCancel && (
            <form action={cancelRenewal}>
              <button className="btn danger" type="submit">Cancelar renovación</button>
            </form>
          )}
        </div>
      </section>
    </>
  );
}
