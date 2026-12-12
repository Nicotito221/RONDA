import Link from "next/link";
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
  return (
    <>
      <h1>{confirmed ? "Pago confirmado" : "Confirmando tu pago"}</h1>
      {!confirmed && (
        <div className="notice" role="status">
          Estamos esperando la confirmación del proveedor de pagos. Esta pantalla se actualiza sola; también podés volver más tarde.
          <AutoRefresh seconds={4} />
        </div>
      )}
      <BillingSummaryView summary={summary} />
      <Link className="btn secondary" href="/suscripcion">Volver a la membresía</Link>
    </>
  );
}
