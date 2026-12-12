import type { ParsedNotification, PaymentProvider } from "./types";
import type { BillingStore } from "./store";

export interface ProcessorConfig {
  /** Cuenta receptora esperada. Si el proveedor informa otra, el evento se rechaza. */
  expectedCollectorId: string | null;
}

export type ProcessOutcome =
  | { outcome: "procesado"; detail: unknown }
  | { outcome: "ignorado"; reason: string }
  | { outcome: "rechazado"; reason: string }
  | { outcome: "duplicado"; previous: string };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Procesa una notificación ya verificada:
 * 1. La persiste (idempotente por clave). Un duplicado ya resuelto no se reprocesa.
 * 2. Nunca confía en el cuerpo: consulta el recurso al proveedor.
 * 3. Verifica cuenta receptora y referencia; la base verifica importe, moneda,
 *    pagador, orden temporal y precedencia de estados.
 * Si algo falla de forma transitoria, lanza: el webhook responde 500 y el
 * proveedor reintenta; el evento queda en "error" para reconciliación.
 */
export async function processNotification(
  n: ParsedNotification,
  deps: { provider: PaymentProvider; store: BillingStore; config: ProcessorConfig },
): Promise<ProcessOutcome> {
  const { provider, store, config } = deps;
  const rec = await store.recordEvent({ provider: n.provider, eventKey: n.eventKey, topic: n.rawTopic, resourceId: n.resourceId, payload: n.payload });
  if (rec.duplicate && rec.status !== "recibido" && rec.status !== "error") {
    return { outcome: "duplicado", previous: rec.status };
  }

  const finish = async (o: ProcessOutcome): Promise<ProcessOutcome> => {
    const status = o.outcome === "procesado" ? "procesado" : o.outcome === "rechazado" ? "rechazado" : "ignorado";
    await store.finishEvent(rec.eventId, status, "reason" in o ? o.reason : null);
    return o;
  };

  try {
    if (n.topic === "otro") return await finish({ outcome: "ignorado", reason: `tema_no_procesado:${n.rawTopic}` });

    const charge = n.topic === "cobro" ? await provider.getCharge(n.resourceId) : null;
    const sub = await provider.getSubscription(charge ? charge.providerSubscriptionId : n.resourceId);

    if (config.expectedCollectorId && sub.collectorId && sub.collectorId !== config.expectedCollectorId) {
      return await finish({ outcome: "rechazado", reason: "cuenta_receptora_no_coincide" });
    }
    if (!sub.externalReference || !UUID.test(sub.externalReference)) {
      return await finish({ outcome: "rechazado", reason: "referencia_externa_invalida" });
    }

    if (!charge) {
      const r = await store.applySubscription({
        subscriptionId: sub.externalReference,
        providerSubscriptionId: sub.providerSubscriptionId,
        status: sub.status,
        providerStatus: sub.providerStatus,
        payerId: sub.payerId,
        providerUpdatedAt: sub.updatedAt,
        eventId: rec.eventId,
      });
      return await finish(r.applied ? { outcome: "procesado", detail: r } : classify(r.reason));
    }

    const r = await store.applyPayment({
      subscriptionId: sub.externalReference,
      providerPaymentId: charge.providerChargeId,
      status: charge.status,
      providerStatus: charge.providerStatus,
      amount: charge.amount,
      currency: charge.currency,
      paidAt: charge.paidAt,
      providerUpdatedAt: charge.updatedAt,
      eventId: rec.eventId,
    });
    return await finish(r.applied ? { outcome: "procesado", detail: r } : classify(r.reason));
  } catch (e) {
    await store.finishEvent(rec.eventId, "error", e instanceof Error ? e.message.slice(0, 500) : "error_desconocido");
    throw e;
  }
}

/** Eventos viejos o repetidos se ignoran; inconsistencias de datos se rechazan. */
function classify(reason: string | undefined): ProcessOutcome {
  const benign = new Set(["evento_desactualizado", "estado_no_avanza"]);
  const r = reason ?? "sin_motivo";
  return benign.has(r) ? { outcome: "ignorado", reason: r } : { outcome: "rechazado", reason: r };
}
