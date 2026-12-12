import { processNotification, type ProcessorConfig } from "./processor";
import type { BillingStore } from "./store";
import type { PaymentProvider } from "./types";

const MAX_BODY_BYTES = 64 * 1024;

/**
 * Manejo del webhook, independiente de Next.js para poder probarlo:
 * firma inválida → 401 (no se persiste nada); evento válido → 200;
 * falla transitoria → 500 para que el proveedor reintente.
 */
export async function handleProviderWebhook(
  req: Request,
  deps: { provider: PaymentProvider; store: BillingStore; config: ProcessorConfig },
): Promise<Response> {
  const text = await req.text();
  if (text.length > MAX_BODY_BYTES) return json({ error: "cuerpo_demasiado_grande" }, 413);
  let body: unknown = {};
  if (text) {
    try {
      body = JSON.parse(text);
    } catch {
      return json({ error: "json_invalido" }, 400);
    }
  }
  const url = new URL(req.url);
  const verified = deps.provider.verifyNotification({ headers: req.headers, query: url.searchParams, body });
  if (!verified.ok) return json({ error: verified.error }, 401);
  try {
    const result = await processNotification(verified.notification, deps);
    return json(result, 200);
  } catch {
    return json({ error: "procesamiento_fallido" }, 500);
  }
}

function json(data: unknown, status: number): Response {
  return new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json" } });
}
