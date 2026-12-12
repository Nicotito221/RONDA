import type { PaymentState, SubscriptionState } from "@/lib/domain/billing";
import type { Db } from "@/lib/db/types";

export type EventStatus = "recibido" | "procesado" | "ignorado" | "rechazado" | "error";

export interface ApplyResult {
  applied: boolean;
  reason?: string;
  [k: string]: unknown;
}

/** Persistencia de facturación. Todas las operaciones son transaccionales en la base. */
export interface BillingStore {
  recordEvent(e: { provider: string; eventKey: string; topic: string; resourceId: string; payload: unknown }): Promise<{
    eventId: number;
    duplicate: boolean;
    status: EventStatus;
  }>;
  finishEvent(eventId: number, status: EventStatus, error?: string | null): Promise<void>;
  applySubscription(s: {
    subscriptionId: string;
    providerSubscriptionId: string;
    status: SubscriptionState;
    providerStatus: string;
    payerId: string | null;
    providerUpdatedAt: string;
    eventId: number;
  }): Promise<ApplyResult>;
  applyPayment(p: {
    subscriptionId: string;
    providerPaymentId: string;
    status: PaymentState;
    providerStatus: string;
    amount: number;
    currency: string;
    paidAt: string | null;
    providerUpdatedAt: string;
    eventId: number;
  }): Promise<ApplyResult>;
}

/** Implementación sobre las funciones SQL (requiere un Db con rol de servicio). */
export function dbBillingStore(db: Db): BillingStore {
  return {
    async recordEvent(e) {
      const r = await db.rpc<{ event_id: number; duplicate: boolean; status: EventStatus }>("billing_record_event", {
        p_provider: e.provider,
        p_event_key: e.eventKey,
        p_topic: e.topic,
        p_resource_id: e.resourceId,
        p_payload: e.payload ?? {},
      });
      return { eventId: Number(r.event_id), duplicate: r.duplicate, status: r.status };
    },
    async finishEvent(eventId, status, error = null) {
      await db.rpc("billing_finish_event", { p_event_id: eventId, p_status: status, p_error: error });
    },
    applySubscription(s) {
      return db.rpc<ApplyResult>("billing_apply_subscription_snapshot", {
        p_subscription_id: s.subscriptionId,
        p_provider_subscription_id: s.providerSubscriptionId,
        p_status: s.status,
        p_provider_status: s.providerStatus,
        p_payer_id: s.payerId,
        p_provider_updated_at: s.providerUpdatedAt,
        p_event_id: s.eventId,
      });
    },
    applyPayment(p) {
      return db.rpc<ApplyResult>("billing_apply_payment_snapshot", {
        p_subscription_id: p.subscriptionId,
        p_provider_payment_id: p.providerPaymentId,
        p_status: p.status,
        p_provider_status: p.providerStatus,
        p_amount: p.amount,
        p_currency: p.currency,
        p_paid_at: p.paidAt,
        p_provider_updated_at: p.providerUpdatedAt,
        p_event_id: p.eventId,
      });
    },
  };
}
