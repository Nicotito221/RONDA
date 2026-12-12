import { randomUUID } from "node:crypto";
import type { MercadoPagoApi, MpAuthorizedPayment, MpCreatePreapprovalBody, MpPreapproval } from "../mercadopago/api";
import { signedHeaders } from "../mercadopago/signature";

/**
 * Simulador de Mercado Pago Suscripciones para la demo local. Imita la forma de
 * la API real (preapproval y authorized_payments) y envía notificaciones
 * firmadas igual que Mercado Pago, que recorren el MISMO webhook, la misma
 * validación de firma y el mismo procesador que usaría la integración real.
 * No mueve dinero ni contacta a ningún tercero.
 */
export const DEMO_COLLECTOR_ID = "999000111";

export type SimKind = "preapproval" | "authorized_payment" | "notification";

export interface SimStorage {
  get<T>(kind: SimKind, id: string): Promise<T | null>;
  put(kind: SimKind, id: string, data: unknown): Promise<void>;
  list<T>(kind: SimKind): Promise<T[]>;
}

export interface SimNotification {
  seq: number;
  requestId: string;
  query: { "data.id": string; type: string };
  body: { id: string; type: string; action: string; live_mode: false; date_created: string; data: { id: string } };
}

/** Entrega una notificación al webhook (en la demo, llamando al handler de la ruta). */
export type Deliver = (req: Request) => Promise<Response>;

export class DemoMercadoPagoApi implements MercadoPagoApi {
  constructor(
    private readonly storage: SimStorage,
    private readonly opts: { checkoutBaseUrl: string; now?: () => Date },
  ) {}

  private now(): string {
    return (this.opts.now?.() ?? new Date()).toISOString();
  }

  async createPreapproval(body: MpCreatePreapprovalBody, idempotencyKey: string): Promise<MpPreapproval> {
    const existing = (await this.storage.list<MpPreapproval & { _idem?: string }>("preapproval")).find((p) => p._idem === idempotencyKey);
    if (existing) return existing;
    const id = `demo-pre-${randomUUID().slice(0, 12)}`;
    const p: MpPreapproval & { _idem: string } = {
      id,
      status: "pending",
      external_reference: body.external_reference,
      payer_id: null,
      collector_id: DEMO_COLLECTOR_ID,
      init_point: `${this.opts.checkoutBaseUrl}/demo/checkout/${id}`,
      date_created: this.now(),
      last_modified: this.now(),
      auto_recurring: body.auto_recurring,
      _idem: idempotencyKey,
    };
    await this.storage.put("preapproval", id, p);
    return p;
  }

  async getPreapproval(id: string): Promise<MpPreapproval> {
    const p = await this.storage.get<MpPreapproval>("preapproval", id);
    if (!p) throw new Error(`preapproval ${id} inexistente en el simulador`);
    return p;
  }

  async cancelPreapproval(id: string): Promise<MpPreapproval> {
    const p = await this.getPreapproval(id);
    const next = { ...p, status: "cancelled", last_modified: this.now() };
    await this.storage.put("preapproval", id, next);
    await this.enqueue("subscription_preapproval", id, "updated");
    return next;
  }

  async getAuthorizedPayment(id: string): Promise<MpAuthorizedPayment> {
    const ap = await this.storage.get<MpAuthorizedPayment>("authorized_payment", id);
    if (!ap) throw new Error(`authorized_payment ${id} inexistente en el simulador`);
    return ap;
  }

  // ───────── Acciones del simulador (lo que haría la persona o el banco) ─────────

  /** La persona aprueba en el checkout: se autoriza la recurrencia y se cobra el primer período. */
  async authorize(preapprovalId: string, firstCharge: "aprobado" | "rechazado" = "aprobado"): Promise<void> {
    const p = await this.getPreapproval(preapprovalId);
    if (p.status !== "pending") throw new Error("La suscripción ya no está pendiente");
    await this.storage.put("preapproval", p.id, { ...p, status: "authorized", payer_id: "demo-payer-1", last_modified: this.now() });
    await this.enqueue("subscription_preapproval", p.id, "updated");
    await this.charge(p.id, firstCharge);
  }

  /** Un cobro del período (primer cobro o renovación). */
  async charge(preapprovalId: string, result: "aprobado" | "rechazado"): Promise<string> {
    const p = await this.getPreapproval(preapprovalId);
    if (p.status !== "authorized") throw new Error("Solo se cobra una suscripción autorizada");
    const id = String(Math.floor(Math.random() * 9e9) + 1e9);
    const ap: MpAuthorizedPayment = {
      id,
      preapproval_id: p.id,
      status: result === "aprobado" ? "processed" : "cancelled",
      transaction_amount: p.auto_recurring?.transaction_amount ?? 0,
      currency_id: p.auto_recurring?.currency_id ?? "ARS",
      date_created: this.now(),
      last_modified: this.now(),
      debit_date: this.now(),
      payment: { id: `pay-${id}`, status: result === "aprobado" ? "approved" : "rejected", status_detail: result === "aprobado" ? "accredited" : "cc_rejected_insufficient_amount" },
    };
    await this.storage.put("authorized_payment", id, ap);
    await this.enqueue("subscription_authorized_payment", id, "created");
    return id;
  }

  /** Reembolso o contracargo del último cobro aprobado. */
  async reverseLastApproved(preapprovalId: string, kind: "refunded" | "charged_back"): Promise<void> {
    const charges = (await this.storage.list<MpAuthorizedPayment>("authorized_payment"))
      .filter((a) => a.preapproval_id === preapprovalId && a.payment?.status === "approved")
      .sort((a, b) => String(b.date_created).localeCompare(String(a.date_created)));
    const last = charges[0];
    if (!last) throw new Error("No hay cobros aprobados para revertir");
    await this.storage.put("authorized_payment", String(last.id), {
      ...last,
      last_modified: this.now(),
      payment: { ...last.payment, status: kind },
    });
    await this.enqueue("subscription_authorized_payment", String(last.id), "updated");
  }

  async notifications(): Promise<SimNotification[]> {
    return (await this.storage.list<SimNotification>("notification")).sort((a, b) => a.seq - b.seq);
  }

  private async enqueue(type: string, dataId: string, action: string): Promise<void> {
    const all = await this.notifications();
    const seq = (all.at(-1)?.seq ?? 0) + 1;
    const n: SimNotification = {
      seq,
      requestId: randomUUID(),
      query: { "data.id": dataId, type },
      body: { id: `demo-notif-${seq}-${randomUUID().slice(0, 6)}`, type, action: `${type}.${action}`, live_mode: false, date_created: this.now(), data: { id: dataId } },
    };
    await this.storage.put("notification", String(seq), { ...n, delivered: false });
  }

  /** Entrega las notificaciones pendientes, en orden o invertidas (para probar desorden). */
  async deliverPending(deliver: Deliver, secret: string, order: "normal" | "invertido" = "normal"): Promise<{ seq: number; status: number }[]> {
    const pending = (await this.storage.list<SimNotification & { delivered: boolean }>("notification"))
      .filter((n) => !n.delivered)
      .sort((a, b) => (order === "normal" ? a.seq - b.seq : b.seq - a.seq));
    const results: { seq: number; status: number }[] = [];
    for (const n of pending) {
      const res = await deliver(buildRequest(n, secret));
      if (res.ok) await this.storage.put("notification", String(n.seq), { ...n, delivered: true });
      results.push({ seq: n.seq, status: res.status });
    }
    return results;
  }

  /** Reenvía la última notificación ya entregada (mismo id): debe procesarse una sola vez. */
  async redeliverLast(deliver: Deliver, secret: string): Promise<{ seq: number; status: number } | null> {
    const last = (await this.notifications()).at(-1);
    if (!last) return null;
    const res = await deliver(buildRequest(last, secret));
    return { seq: last.seq, status: res.status };
  }
}

export function buildRequest(n: SimNotification, secret: string, base = "http://demo.local"): Request {
  const qs = new URLSearchParams(n.query).toString();
  return new Request(`${base}/api/pagos/webhook/mercadopago?${qs}`, {
    method: "POST",
    headers: signedHeaders(n.query["data.id"], secret, n.requestId),
    body: JSON.stringify(n.body),
  });
}

/** Almacenamiento en memoria (pruebas). */
export function memoryStorage(): SimStorage {
  const m = new Map<string, unknown>();
  return {
    async get<T>(kind: SimKind, id: string) {
      return (m.get(`${kind}:${id}`) as T) ?? null;
    },
    async put(kind, id, data) {
      m.set(`${kind}:${id}`, structuredClone(data));
    },
    async list<T>(kind: SimKind) {
      return [...m.entries()].filter(([k]) => k.startsWith(`${kind}:`)).map(([, v]) => v as T);
    },
  };
}
