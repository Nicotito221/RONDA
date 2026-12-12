import { deliverWebhook } from "@/lib/server/payments";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Webhook de Mercado Pago (y del simulador de la demo, que usa el mismo formato y firma). */
export async function POST(req: Request): Promise<Response> {
  return deliverWebhook(req);
}
