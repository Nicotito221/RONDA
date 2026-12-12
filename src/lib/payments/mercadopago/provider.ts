import type {
  CreateSubscriptionInput,
  CreatedSubscription,
  IncomingWebhook,
  NotificationTopic,
  PaymentProvider,
  ProviderCharge,
  ProviderSubscription,
  VerifyResult,
} from "../types";
import type { MercadoPagoApi } from "./api";
import { toProviderCharge, toProviderSubscription } from "./mapping";
import { verifySignature } from "./signature";

function topicOf(raw: string): NotificationTopic {
  if (raw === "subscription_preapproval") return "suscripcion";
  if (raw === "subscription_authorized_payment") return "cobro";
  return "otro"; // payment, subscription_preapproval_plan, etc.: se registran para conciliación
}

export class MercadoPagoProvider implements PaymentProvider {
  readonly name = "mercadopago";

  constructor(
    private readonly api: MercadoPagoApi,
    private readonly webhookSecret: string,
    readonly mode: "test" | "live" | "demo",
  ) {}

  async createSubscription(input: CreateSubscriptionInput): Promise<CreatedSubscription> {
    const p = await this.api.createPreapproval(
      {
        reason: input.reason,
        external_reference: input.subscriptionId,
        payer_email: input.payerEmail,
        back_url: input.backUrl,
        status: "pending",
        auto_recurring: {
          frequency: input.intervalMonths,
          frequency_type: "months",
          transaction_amount: input.amount,
          currency_id: input.currency,
        },
      },
      // Reintentar el checkout de la misma suscripción no crea otra en el proveedor.
      `ronda-sub-${input.subscriptionId}`,
    );
    if (!p.init_point) throw new Error("Mercado Pago no devolvió init_point");
    return { providerSubscriptionId: p.id, checkoutUrl: p.init_point };
  }

  async getSubscription(id: string): Promise<ProviderSubscription> {
    return toProviderSubscription(await this.api.getPreapproval(id));
  }

  async getCharge(id: string): Promise<ProviderCharge> {
    return toProviderCharge(await this.api.getAuthorizedPayment(id));
  }

  async cancelSubscription(id: string): Promise<void> {
    await this.api.cancelPreapproval(id);
  }

  verifyNotification(req: IncomingWebhook): VerifyResult {
    const body = (req.body ?? {}) as { id?: unknown; type?: unknown; topic?: unknown; data?: { id?: unknown } };
    const dataId = req.query.get("data.id") ?? req.query.get("id") ?? (body.data?.id != null ? String(body.data.id) : null);
    const rawTopic = req.query.get("type") ?? req.query.get("topic") ?? (typeof body.type === "string" ? body.type : typeof body.topic === "string" ? body.topic : "");
    if (!dataId || !rawTopic) return { ok: false, error: "notificacion_incompleta" };
    const requestId = req.headers.get("x-request-id");
    const sig = verifySignature({
      signatureHeader: req.headers.get("x-signature"),
      requestId,
      dataId,
      secret: this.webhookSecret,
    });
    if (!sig.ok) return { ok: false, error: sig.error };
    // Un mismo aviso reintentado conserva su id: se procesa una sola vez.
    const eventKey = body.id != null ? `notif:${String(body.id)}` : `${rawTopic}:${dataId}:${requestId ?? sig.ts}`;
    return {
      ok: true,
      notification: { provider: this.name, topic: topicOf(rawTopic), rawTopic, resourceId: dataId, eventKey, payload: body },
    };
  }
}
