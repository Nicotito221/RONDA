import { describe, expect, it, vi } from "vitest";
import { TokenVerifier, TrackSource } from "livekit-server-sdk";
import { buildManifest, signedHeaders, verifySignature, parseSignatureHeader } from "@/lib/payments/mercadopago/signature";
import { mapAuthorizedPaymentStatus, mapPreapprovalStatus, toProviderCharge } from "@/lib/payments/mercadopago/mapping";
import { HttpMercadoPagoApi } from "@/lib/payments/mercadopago/api";
import { MercadoPagoProvider } from "@/lib/payments/mercadopago/provider";
import { DemoMercadoPagoApi, memoryStorage } from "@/lib/payments/demo/simulator";
import { grantFor, issueMediaToken } from "@/lib/media/grants";

describe("firma de webhooks de Mercado Pago", () => {
  const secret = "s3cr3t";
  it("arma el manifest según la documentación", () => {
    expect(buildManifest("ABC123", "req-9", "1704908010")).toBe("id:abc123;request-id:req-9;ts:1704908010;");
    expect(buildManifest(null, null, "1")).toBe("ts:1;");
  });
  it("acepta una firma válida y rechaza manipulaciones", () => {
    const h = signedHeaders("123", secret, "req-1", "1700000000");
    expect(verifySignature({ signatureHeader: h["x-signature"]!, requestId: "req-1", dataId: "123", secret })).toEqual({ ok: true, ts: "1700000000" });
    expect(verifySignature({ signatureHeader: h["x-signature"]!, requestId: "req-1", dataId: "124", secret }).ok).toBe(false);
    expect(verifySignature({ signatureHeader: h["x-signature"]!, requestId: "req-2", dataId: "123", secret }).ok).toBe(false);
    expect(verifySignature({ signatureHeader: h["x-signature"]!, requestId: "req-1", dataId: "123", secret: "otro" }).ok).toBe(false);
    expect(verifySignature({ signatureHeader: null, requestId: "req-1", dataId: "123", secret })).toEqual({ ok: false, error: "firma_ausente" });
    expect(verifySignature({ signatureHeader: h["x-signature"]!, requestId: "req-1", dataId: "123", secret: "" })).toEqual({ ok: false, error: "secreto_no_configurado" });
  });
  it("parsea el header con espacios", () => {
    expect(parseSignatureHeader("ts=1, v1=ab")).toEqual({ ts: "1", v1: "ab" });
  });
});

describe("traducción de estados de Mercado Pago", () => {
  it("suscripciones", () => {
    expect(mapPreapprovalStatus("authorized")).toBe("autorizada");
    expect(mapPreapprovalStatus("cancelled")).toBe("cancelacion_programada");
    expect(mapPreapprovalStatus("algo_nuevo")).toBe("pendiente"); // desconocido: nunca otorga beneficios
  });
  it("cobros", () => {
    expect(mapAuthorizedPaymentStatus({ status: "processed", payment: { status: "approved" } })).toBe("aprobado");
    expect(mapAuthorizedPaymentStatus({ status: "recycling", payment: { status: "rejected" } })).toBe("pendiente");
    expect(mapAuthorizedPaymentStatus({ status: "cancelled", payment: { status: "rejected" } })).toBe("rechazado");
    expect(mapAuthorizedPaymentStatus({ status: "processed", payment: { status: "refunded" } })).toBe("reembolsado");
    expect(mapAuthorizedPaymentStatus({ status: "processed", payment: { status: "charged_back" } })).toBe("contracargo");
    expect(mapAuthorizedPaymentStatus({ status: "scheduled", payment: null })).toBe("pendiente");
  });
  it("un cobro no aprobado no tiene fecha de pago", () => {
    const c = toProviderCharge({ id: 1, preapproval_id: "p", status: "scheduled", transaction_amount: 100, currency_id: "ARS", last_modified: "2026-12-12T00:00:00Z" });
    expect(c.paidAt).toBeNull();
  });
});

describe("cliente HTTP de Mercado Pago", () => {
  it("envía token, idempotencia y no expone el cuerpo de errores", async () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ message: "dato sensible" }), { status: 400 }));
    const api = new HttpMercadoPagoApi("TEST-token", "https://api.example", fetchMock as unknown as typeof fetch);
    await expect(
      api.createPreapproval({ reason: "r", external_reference: "x", payer_email: "e@x.test", back_url: "https://b", status: "pending", auto_recurring: { frequency: 1, frequency_type: "months", transaction_amount: 1, currency_id: "ARS" } }, "idem-1"),
    ).rejects.toThrow(/respondió 400/);
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://api.example/preapproval");
    expect((init.headers as Record<string, string>)["Authorization"]).toBe("Bearer TEST-token");
    expect((init.headers as Record<string, string>)["X-Idempotency-Key"]).toBe("idem-1");
  });
  it("no arranca sin access token", () => {
    expect(() => new HttpMercadoPagoApi("")).toThrow();
  });
});

describe("adaptador Mercado Pago sobre el simulador", () => {
  it("crear el checkout dos veces para la misma suscripción no duplica en el proveedor", async () => {
    const api = new DemoMercadoPagoApi(memoryStorage(), { checkoutBaseUrl: "http://x" });
    const provider = new MercadoPagoProvider(api, "s", "demo");
    const input = { subscriptionId: "11111111-1111-4111-8111-111111111111", reason: "r", amount: 100, currency: "ARS", intervalMonths: 1, payerEmail: "a@b.test", backUrl: "http://x/r" };
    const a = await provider.createSubscription(input);
    const b = await provider.createSubscription(input);
    expect(a.providerSubscriptionId).toBe(b.providerSubscriptionId);
    expect(a.checkoutUrl).toContain("/demo/checkout/");
  });
  it("usa el id de la notificación como clave de idempotencia", () => {
    const provider = new MercadoPagoProvider(new DemoMercadoPagoApi(memoryStorage(), { checkoutBaseUrl: "" }), "s", "demo");
    const headers = new Headers(signedHeaders("pre-1", "s", "r1"));
    const v = provider.verifyNotification({ headers, query: new URLSearchParams({ "data.id": "pre-1", type: "subscription_preapproval" }), body: { id: "n-77" } });
    expect(v).toMatchObject({ ok: true, notification: { eventKey: "notif:n-77", topic: "suscripcion" } });
  });
});

describe("credenciales de LiveKit", () => {
  it("el espectador no puede publicar medios ni datos", () => {
    const g = grantFor("espectador", "ronda-1");
    expect(g).toMatchObject({ roomJoin: true, room: "ronda-1", canSubscribe: true, canPublish: false, canPublishData: false, canPublishSources: [] });
  });
  it("el competidor publica solo micrófono y cámara, sin permisos de administración", () => {
    const g = grantFor("competidor", "ronda-1");
    expect(g.canPublish).toBe(true);
    expect(g.canPublishSources).toEqual([TrackSource.MICROPHONE, TrackSource.CAMERA]);
    expect(g).toMatchObject({ roomAdmin: false, roomCreate: false, roomList: false, roomRecord: false, canUpdateOwnMetadata: false });
  });
  it("el token firmado contiene exactamente esos permisos, sala e identidad, y vence", async () => {
    const jwt = await issueMediaToken({ apiKey: "devkey", apiSecret: "secret-de-prueba-con-largo-suficiente", room: "ronda-9", identity: "espectador-1", role: "espectador", ttlSeconds: 600 });
    const claims = await new TokenVerifier("devkey", "secret-de-prueba-con-largo-suficiente").verify(jwt);
    expect(claims.sub).toBe("espectador-1");
    expect(claims.video).toMatchObject({ room: "ronda-9", roomJoin: true, canPublish: false, canPublishData: false });
    const ttl = (claims.exp as number) - (claims.nbf as number);
    expect(ttl).toBeLessThanOrEqual(600);
  });
  it("limita la duración de la credencial", async () => {
    const jwt = await issueMediaToken({ apiKey: "k", apiSecret: "secret-de-prueba-con-largo-suficiente", room: "r", identity: "i", role: "competidor", ttlSeconds: 999999 });
    const claims = await new TokenVerifier("k", "secret-de-prueba-con-largo-suficiente").verify(jwt);
    expect((claims.exp as number) - (claims.nbf as number)).toBeLessThanOrEqual(3600);
  });
});
