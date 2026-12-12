import Link from "next/link";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { requestDb } from "@/lib/server/session";
import { BillingSummaryView, type BillingSummary } from "../summary";
import { AutoRefresh } from "@/components/AutoRefresh";

export const dynamic = "force-dynamic";
export const metadata = { title: "Confirmando pago" };

/**
 * Página de retorno del checkout. Por diseño NO habilita nada: solo muestra el
 * estado que el servidor confirmó a partir de las notificaciones del proveedor.
 */
export default async function Retorno() {
  const { db, user } = await requestDb();
  if (!user) redirect("/ingresar?next=/suscripcion");
  const summary = await db.rpc<BillingSummary>("my_billing_summary");
  const confirmed = Boolean(summary.coverage_until);
  const para = (await cookies()).get("ronda_para")?.value;
  const tournament = para && /^[a-z0-9-]{3,60}$/.test(para)
    ? await db.rpc<{ name: string; slug: string } | null>("tournament_detail", { p_slug: para })
    : null;
  return (
    <>
      <h1>{confirmed ? "Pago confirmado" : "Confirmando tu pago"}</h1>
      {!confirmed && (
        <div className="notice" role="status">
          Estamos esperando la confirmación del proveedor de pagos. Esta pantalla se actualiza sola; también podés volver más tarde.
          <AutoRefresh seconds={4} />
        </div>
      )}
      {confirmed && tournament && (
        <section className="card accent">
          <h2>Seguí con tu inscripción</h2>
          <p className="muted">Tu membresía ya cubre el inicio. Volvé a {tournament.name} para confirmar tu plaza.</p>
          <Link className="btn block" href={`/campeonatos/${tournament.slug}`}>Ir a {tournament.name}</Link>
        </section>
      )}
      <BillingSummaryView summary={summary} />
      <Link className="btn secondary" href="/suscripcion">Volver a la membresía</Link>
    </>
  );
}
