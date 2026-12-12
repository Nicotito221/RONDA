import { createHmac, timingSafeEqual } from "node:crypto";

/**
 * Validación de firma de notificaciones de Mercado Pago.
 *
 * Header `x-signature`: "ts=<timestamp>,v1=<hmac>". Se firma con HMAC-SHA256 y
 * la clave secreta de webhooks el "manifest":
 *   id:<data.id>;request-id:<x-request-id>;ts:<ts>;
 * `data.id` sale del query string; si es alfanumérico va en minúsculas. Si un
 * valor no está presente, se omite su parte del manifest.
 * Fuente: https://www.mercadopago.com.ar/developers/es/docs/subscriptions/additional-content/your-integrations/notifications/webhooks
 */
export function parseSignatureHeader(header: string | null): { ts: string; v1: string } | null {
  if (!header) return null;
  let ts: string | undefined;
  let v1: string | undefined;
  for (const part of header.split(",")) {
    const [k, ...rest] = part.split("=");
    const key = k?.trim();
    const value = rest.join("=").trim();
    if (key === "ts") ts = value;
    else if (key === "v1") v1 = value;
  }
  return ts && v1 ? { ts, v1 } : null;
}

export function buildManifest(dataId: string | null, requestId: string | null, ts: string): string {
  let m = "";
  if (dataId) m += `id:${/^[a-z0-9]+$/i.test(dataId) ? dataId.toLowerCase() : dataId};`;
  if (requestId) m += `request-id:${requestId};`;
  m += `ts:${ts};`;
  return m;
}

export function signManifest(manifest: string, secret: string): string {
  return createHmac("sha256", secret).update(manifest).digest("hex");
}

export function verifySignature(input: {
  signatureHeader: string | null;
  requestId: string | null;
  dataId: string | null;
  secret: string;
}): { ok: true; ts: string } | { ok: false; error: "firma_ausente" | "firma_invalida" | "secreto_no_configurado" } {
  if (!input.secret) return { ok: false, error: "secreto_no_configurado" };
  const parsed = parseSignatureHeader(input.signatureHeader);
  if (!parsed) return { ok: false, error: "firma_ausente" };
  const expected = signManifest(buildManifest(input.dataId, input.requestId, parsed.ts), input.secret);
  const a = Buffer.from(expected, "hex");
  const b = Buffer.from(parsed.v1, "hex");
  if (a.length !== b.length || !timingSafeEqual(a, b)) return { ok: false, error: "firma_invalida" };
  return { ok: true, ts: parsed.ts };
}

/** Encabezados firmados como los envía Mercado Pago (usado por el simulador y las pruebas). */
export function signedHeaders(dataId: string, secret: string, requestId: string, ts: string = String(Date.now())): Record<string, string> {
  const v1 = signManifest(buildManifest(dataId, requestId, ts), secret);
  return { "x-signature": `ts=${ts},v1=${v1}`, "x-request-id": requestId, "content-type": "application/json" };
}
