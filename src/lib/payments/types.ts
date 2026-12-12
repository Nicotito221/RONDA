import type { PaymentState, SubscriptionState } from "@/lib/domain/billing";

/**
 * Contrato del adaptador de pagos. El dominio de RONDA solo conoce estos tipos
 * normalizados; los nombres y formatos del proveedor quedan dentro del adaptador.
 */
export interface CreateSubscriptionInput {
  subscriptionId: string; // id interno: viaja como external_reference
  reason: string;
  amount: number;
  currency: string;
  intervalMonths: number;
  payerEmail: string;
  backUrl: string;
}

export interface CreatedSubscription {
  providerSubscriptionId: string;
  checkoutUrl: string;
}

export interface ProviderSubscription {
  providerSubscriptionId: string;
  externalReference: string | null;
  status: SubscriptionState;
  providerStatus: string;
  payerId: string | null;
  collectorId: string | null;
  amount: number | null;
  currency: string | null;
  updatedAt: string; // ISO
}

export interface ProviderCharge {
  providerChargeId: string;
  providerSubscriptionId: string;
  status: PaymentState;
  providerStatus: string;
  amount: number;
  currency: string;
  paidAt: string | null;
  updatedAt: string;
}

export type NotificationTopic = "suscripcion" | "cobro" | "otro";

export interface ParsedNotification {
  provider: string;
  topic: NotificationTopic;
  rawTopic: string;
  resourceId: string;
  /** Clave de idempotencia del evento (un procesamiento por clave). */
  eventKey: string;
  payload: unknown;
}

export interface IncomingWebhook {
  headers: Headers;
  query: URLSearchParams;
  body: unknown;
}

export type VerifyResult = { ok: true; notification: ParsedNotification } | { ok: false; error: string };

export interface PaymentProvider {
  readonly name: string;
  /** "test" mientras no exista autorización para cobros reales. */
  readonly mode: "test" | "live" | "demo";
  createSubscription(input: CreateSubscriptionInput): Promise<CreatedSubscription>;
  getSubscription(providerSubscriptionId: string): Promise<ProviderSubscription>;
  getCharge(providerChargeId: string): Promise<ProviderCharge>;
  cancelSubscription(providerSubscriptionId: string): Promise<void>;
  /** Valida firma y forma de la notificación. No confía en su contenido: luego se consulta el recurso. */
  verifyNotification(req: IncomingWebhook): VerifyResult;
}
