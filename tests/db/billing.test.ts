import { beforeEach, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { as, freshDb, sqlAs, U1, U2 } from "./helpers";
import { DemoMercadoPagoApi, memoryStorage, DEMO_COLLECTOR_ID, buildRequest } from "@/lib/payments/demo/simulator";
import { MercadoPagoProvider } from "@/lib/payments/mercadopago/provider";
import { dbBillingStore } from "@/lib/payments/store";
import { handleProviderWebhook } from "@/lib/payments/webhook";
import { signedHeaders } from "@/lib/payments/mercadopago/signature";

const SECRET = "secreto-de-prueba";

interface Summary {
  subscription: { id: string; status: string } | null;
  coverage_until: string | null;
  payments: { status: string; covers_from: string | null; covers_until: string | null }[];
}

describe("facturación de punta a punta (simulador → webhook firmado → base)", () => {
  let db: PGlite;
  let api: DemoMercadoPagoApi;
  let provider: MercadoPagoProvider;
  let deliver: (req: Request) => Promise<Response>;

  beforeEach(async () => {
    db = await freshDb();
    api = new DemoMercadoPagoApi(memoryStorage(), { checkoutBaseUrl: "http://demo.local" });
    provider = new MercadoPagoProvider(api, SECRET, "demo");
    const store = dbBillingStore(as.service(db));
    deliver = (req) => handleProviderWebhook(req, { provider, store, config: { expectedCollectorId: DEMO_COLLECTOR_ID } });
  });

  async function checkout(userId: string): Promise<{ subscriptionId: string; preapprovalId: string }> {
    const begin = await as.user(db, userId).rpc<{ subscription_id: string; plan: { price_amount: number; currency: string } }>(
      "billing_begin_checkout",
      { p_plan_code: "competidor", p_provider: "mercadopago" },
    );
    const created = await provider.createSubscription({
      subscriptionId: begin.subscription_id,
      reason: "RONDA Competidor (PRUEBA)",
      amount: Number(begin.plan.price_amount),
      currency: begin.plan.currency,
      intervalMonths: 1,
      payerEmail: "comprador@demo.ronda.test",
      backUrl: "http://demo.local/suscripcion/retorno",
    });
    await as.service(db).rpc("billing_attach_provider_subscription", {
      p_subscription_id: begin.subscription_id,
      p_provider_subscription_id: created.providerSubscriptionId,
      p_checkout_url: created.checkoutUrl,
    });
    return { subscriptionId: begin.subscription_id, preapprovalId: created.providerSubscriptionId };
  }

  const summary = (userId: string) => as.user(db, userId).rpc<Summary>("my_billing_summary");

  it("iniciar el checkout no otorga cobertura (la URL de retorno no habilita nada)", async () => {
    await checkout(U1);
    const s = await summary(U1);
    expect(s.subscription?.status).toBe("pendiente");
    expect(s.coverage_until).toBeNull();
  });

  it("pago aprobado y confirmado por webhook habilita la cobertura", async () => {
    const { preapprovalId } = await checkout(U1);
    await api.authorize(preapprovalId);
    const results = await api.deliverPending(deliver, SECRET);
    expect(results.every((r) => r.status === 200)).toBe(true);
    const s = await summary(U1);
    expect(s.subscription?.status).toBe("autorizada");
    expect(s.payments).toHaveLength(1);
    expect(s.payments[0]!.status).toBe("aprobado");
    expect(s.coverage_until).not.toBeNull();
  });

  it("autorización sin cobro aprobado no da cobertura", async () => {
    const { preapprovalId } = await checkout(U1);
    await api.authorize(preapprovalId, "rechazado");
    await api.deliverPending(deliver, SECRET);
    const s = await summary(U1);
    expect(s.subscription?.status).toBe("autorizada");
    expect(s.payments[0]!.status).toBe("rechazado");
    expect(s.coverage_until).toBeNull();
  });

  it("notificaciones duplicadas no duplican pagos ni cobertura", async () => {
    const { preapprovalId } = await checkout(U1);
    await api.authorize(preapprovalId);
    await api.deliverPending(deliver, SECRET);
    const before = await summary(U1);
    for (let i = 0; i < 3; i++) {
      const r = await api.redeliverLast(deliver, SECRET);
      expect(r?.status).toBe(200);
    }
    const after = await summary(U1);
    expect(after.payments).toHaveLength(1);
    expect(after.coverage_until).toBe(before.coverage_until);
    const events = await sqlAs<{ attempts: number }>(db, { role: "service_role" },
      "select attempts from public.payment_provider_events order by id desc limit 1");
    expect(events[0]!.attempts).toBe(4);
  });

  it("notificaciones desordenadas convergen al mismo estado", async () => {
    const { preapprovalId } = await checkout(U1);
    await api.authorize(preapprovalId);
    const res = await api.deliverPending(deliver, SECRET, "invertido"); // cobro antes que autorización
    expect(res.every((r) => r.status === 200)).toBe(true);
    const s = await summary(U1);
    expect(s.subscription?.status).toBe("autorizada");
    expect(s.payments.map((p) => p.status)).toEqual(["aprobado"]);
    expect(s.coverage_until).not.toBeNull();
  });

  it("una renovación encadena la cobertura sin solaparse; una renovación fallida no la extiende", async () => {
    const { preapprovalId } = await checkout(U1);
    await api.authorize(preapprovalId);
    await api.deliverPending(deliver, SECRET);
    const first = (await summary(U1)).coverage_until!;
    await api.charge(preapprovalId, "rechazado");
    await api.deliverPending(deliver, SECRET);
    expect((await summary(U1)).coverage_until).toBe(first);
    await api.charge(preapprovalId, "aprobado");
    await api.deliverPending(deliver, SECRET);
    const s = await summary(U1);
    const approved = s.payments.filter((p) => p.status === "aprobado");
    expect(approved).toHaveLength(2);
    const newer = approved.find((p) => p.covers_from === first);
    expect(newer, "la renovación empieza donde termina la cobertura anterior").toBeTruthy();
    expect(new Date(s.coverage_until!).getTime()).toBeGreaterThan(new Date(first).getTime());
  });

  it("cancelar la renovación conserva el período pagado", async () => {
    const { preapprovalId } = await checkout(U1);
    await api.authorize(preapprovalId);
    await api.deliverPending(deliver, SECRET);
    const paidUntil = (await summary(U1)).coverage_until;
    const req = await as.user(db, U1).rpc<{ provider_subscription_id: string }>("billing_request_cancel");
    await provider.cancelSubscription(req.provider_subscription_id);
    await api.deliverPending(deliver, SECRET);
    const s = await summary(U1);
    expect(s.subscription?.status).toBe("cancelacion_programada");
    expect(s.coverage_until).toBe(paidUntil);
  });

  it("un reembolso o contracargo revoca la cobertura de ese cobro, y un 'aprobado' tardío no la restaura", async () => {
    const { preapprovalId } = await checkout(U1);
    await api.authorize(preapprovalId);
    await api.deliverPending(deliver, SECRET);
    await api.reverseLastApproved(preapprovalId, "refunded");
    await api.deliverPending(deliver, SECRET);
    let s = await summary(U1);
    expect(s.payments[0]!.status).toBe("reembolsado");
    expect(s.coverage_until).toBeNull();
    // Reenvío viejo del primer aviso del cobro: el recurso actual sigue reembolsado.
    const all = await api.notifications();
    const firstCharge = all.find((n) => n.query.type === "subscription_authorized_payment")!;
    await deliver(buildRequest({ ...firstCharge, body: { ...firstCharge.body, id: "otro-id" } }, SECRET));
    s = await summary(U1);
    expect(s.payments[0]!.status).toBe("reembolsado");
    expect(s.coverage_until).toBeNull();
  });

  it("rechaza notificaciones con firma inválida sin persistirlas", async () => {
    const { preapprovalId } = await checkout(U1);
    const req = new Request(`http://demo.local/api/pagos/webhook/mercadopago?data.id=${preapprovalId}&type=subscription_preapproval`, {
      method: "POST",
      headers: signedHeaders(preapprovalId, "otro-secreto", "req-1"),
      body: JSON.stringify({ id: "x", type: "subscription_preapproval", data: { id: preapprovalId } }),
    });
    const res = await deliver(req);
    expect(res.status).toBe(401);
    const n = await sqlAs<{ c: number }>(db, { role: "service_role" }, "select count(*)::int c from public.payment_provider_events");
    expect(n[0]!.c).toBe(0);
  });

  it("rechaza cobros con importe distinto al del plan", async () => {
    const { subscriptionId } = await checkout(U1);
    const r = await as.service(db).rpc<{ applied: boolean; reason: string }>("billing_apply_payment_snapshot", {
      p_subscription_id: subscriptionId,
      p_provider_payment_id: "manipulado-1",
      p_status: "aprobado",
      p_provider_status: "approved",
      p_amount: 1,
      p_currency: "ARS",
      p_paid_at: new Date().toISOString(),
      p_provider_updated_at: new Date().toISOString(),
    });
    expect(r).toMatchObject({ applied: false, reason: "importe_o_moneda_no_coincide" });
  });

  it("rechaza una cuenta receptora distinta", async () => {
    const store = dbBillingStore(as.service(db));
    const strict = (req: Request) => handleProviderWebhook(req, { provider, store, config: { expectedCollectorId: "otra-cuenta" } });
    const { preapprovalId } = await checkout(U1);
    await api.authorize(preapprovalId);
    await api.deliverPending(strict, SECRET);
    const s = await summary(U1);
    expect(s.subscription?.status).toBe("pendiente");
    expect(s.coverage_until).toBeNull();
  });

  it("una persona no puede iniciar dos suscripciones abiertas ni leer la de otra", async () => {
    await checkout(U1);
    await checkout(U1); // reutiliza la pendiente
    const mine = await sqlAs<{ c: number }>(db, { role: "authenticated", userId: U1 }, "select count(*)::int c from public.subscriptions");
    expect(mine[0]!.c).toBe(1);
    const theirs = await sqlAs<{ c: number }>(db, { role: "authenticated", userId: U2 }, "select count(*)::int c from public.subscriptions");
    expect(theirs[0]!.c).toBe(0);
  });

  it("el cliente no puede escribir suscripciones, pagos ni llamar funciones de servicio", async () => {
    const { subscriptionId } = await checkout(U1);
    await expect(
      sqlAs(db, { role: "authenticated", userId: U1 }, "update public.subscriptions set status = 'autorizada' where id = $1", [subscriptionId]),
    ).rejects.toThrow(/permission denied/);
    await expect(
      sqlAs(db, { role: "authenticated", userId: U1 },
        "insert into public.payments (subscription_id, user_id, provider, provider_payment_id, status, amount, currency) values ($1, $2, 'x', 'y', 'aprobado', 100, 'ARS')",
        [subscriptionId, U1]),
    ).rejects.toThrow(/permission denied/);
    await expect(
      as.user(db, U1).rpc("billing_apply_payment_snapshot", {
        p_subscription_id: subscriptionId, p_provider_payment_id: "z", p_status: "aprobado", p_provider_status: "approved",
        p_amount: 100, p_currency: "ARS", p_paid_at: null, p_provider_updated_at: new Date().toISOString(),
      }),
    ).rejects.toThrow(/permission denied/);
    await expect(sqlAs(db, { role: "authenticated", userId: U1 }, "select * from public.payment_provider_events")).rejects.toThrow(/permission denied/);
  });
});
