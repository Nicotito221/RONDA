import type { PaymentState, SubscriptionState } from "@/lib/domain/billing";
import type { ProviderCharge, ProviderSubscription } from "../types";
import type { MpAuthorizedPayment, MpPreapproval } from "./api";

/**
 * Traducción de estados de Mercado Pago a estados internos. Un estado
 * desconocido nunca otorga beneficios: cae en el estado más conservador.
 */
export function mapPreapprovalStatus(status: string): SubscriptionState {
  switch (status) {
    case "authorized":
      return "autorizada";
    case "paused":
      return "pausada";
    case "cancelled":
      // Se cancela la recurrencia; la cobertura ya pagada se conserva (§8).
      return "cancelacion_programada";
    case "pending":
    default:
      return "pendiente";
  }
}

/** Estado de un cobro de suscripción: manda el estado del pago asociado si existe. */
export function mapAuthorizedPaymentStatus(ap: Pick<MpAuthorizedPayment, "status" | "payment">): PaymentState {
  const p = ap.payment?.status;
  switch (p) {
    case "approved":
      return "aprobado";
    case "refunded":
      return "reembolsado";
    case "charged_back":
      return "contracargo";
    case "rejected":
      return ap.status === "recycling" ? "pendiente" : "rechazado"; // en reintento: aún pendiente
    case "cancelled":
      return "cancelado";
    case "pending":
    case "in_process":
    case "authorized":
      return "pendiente";
  }
  switch (ap.status) {
    case "cancelled":
      return "cancelado";
    default:
      return "pendiente"; // scheduled | processed sin pago | recycling
  }
}

const str = (v: unknown): string | null => (v === null || v === undefined || v === "" ? null : String(v));

export function toProviderSubscription(p: MpPreapproval): ProviderSubscription {
  return {
    providerSubscriptionId: p.id,
    externalReference: str(p.external_reference),
    status: mapPreapprovalStatus(p.status),
    providerStatus: p.status,
    payerId: str(p.payer_id),
    collectorId: str(p.collector_id),
    amount: p.auto_recurring?.transaction_amount ?? null,
    currency: p.auto_recurring?.currency_id ?? null,
    updatedAt: p.last_modified ?? p.date_created ?? new Date(0).toISOString(),
  };
}

export function toProviderCharge(ap: MpAuthorizedPayment): ProviderCharge {
  const status = mapAuthorizedPaymentStatus(ap);
  return {
    providerChargeId: String(ap.id),
    providerSubscriptionId: ap.preapproval_id,
    status,
    providerStatus: ap.payment?.status ? `${ap.status}/${ap.payment.status}` : ap.status,
    amount: Number(ap.transaction_amount),
    currency: ap.currency_id,
    paidAt: status === "aprobado" ? (ap.debit_date ?? ap.last_modified ?? null) : null,
    updatedAt: ap.last_modified ?? ap.date_created ?? new Date(0).toISOString(),
  };
}
