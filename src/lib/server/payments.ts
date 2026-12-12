import "server-only";
import { config, DEMO_WEBHOOK_SECRET } from "@/lib/config";
import { demoRawQuery } from "@/lib/db/pglite";
import { HttpMercadoPagoApi } from "@/lib/payments/mercadopago/api";
import { MercadoPagoProvider } from "@/lib/payments/mercadopago/provider";
import { DEMO_COLLECTOR_ID, DemoMercadoPagoApi, type SimKind, type SimStorage } from "@/lib/payments/demo/simulator";
import { dbBillingStore } from "@/lib/payments/store";
import { handleProviderWebhook } from "@/lib/payments/webhook";
import { serviceDb } from "./session";

/** Estado del simulador guardado en la base embebida (tabla solo de servicio). */
const pgliteSimStorage: SimStorage = {
  async get<T>(kind: SimKind, id: string) {
    const rows = await demoRawQuery<{ data: T }>("select data from public.demo_payment_simulator where kind = $1 and id = $2", [kind, id]);
    return rows[0]?.data ?? null;
  },
  async put(kind, id, data) {
    await demoRawQuery(
      `insert into public.demo_payment_simulator (kind, id, data) values ($1, $2, $3)
       on conflict (kind, id) do update set data = excluded.data, updated_at = now()`,
      [kind, id, JSON.stringify(data)],
    );
  },
  async list<T>(kind: SimKind) {
    return (await demoRawQuery<{ data: T }>("select data from public.demo_payment_simulator where kind = $1", [kind])).map((r) => r.data);
  },
};

export function isDemoPayments(): boolean {
  return config.payments.provider === "demo";
}

export function demoSimulator(): DemoMercadoPagoApi {
  if (!isDemoPayments() || config.backend !== "demo") throw new Error("El simulador de pagos solo funciona en la demo local");
  return new DemoMercadoPagoApi(pgliteSimStorage, { checkoutBaseUrl: "" });
}

export function webhookSecret(): string {
  return isDemoPayments() ? config.payments.mpWebhookSecret || DEMO_WEBHOOK_SECRET : config.payments.mpWebhookSecret;
}

export function paymentProvider(): MercadoPagoProvider {
  if (isDemoPayments()) return new MercadoPagoProvider(demoSimulator(), webhookSecret(), "demo");
  return new MercadoPagoProvider(new HttpMercadoPagoApi(config.payments.mpAccessToken), webhookSecret(), config.payments.mpMode);
}

function expectedCollectorId(): string | null {
  return isDemoPayments() ? DEMO_COLLECTOR_ID : config.payments.mpCollectorId || null;
}

/** Handler único del webhook: lo usan la ruta HTTP y el simulador de la demo. */
export function deliverWebhook(req: Request): Promise<Response> {
  return handleProviderWebhook(req, {
    provider: paymentProvider(),
    store: dbBillingStore(serviceDb()),
    config: { expectedCollectorId: expectedCollectorId() },
  });
}
