/**
 * Formas crudas de la API de Mercado Pago Suscripciones que usa RONDA.
 * Solo los campos que leemos; todo lo demás se ignora.
 * Endpoints: POST/GET/PUT /preapproval, GET /authorized_payments/{id}.
 */
export interface MpPreapproval {
  id: string;
  status: string; // pending | authorized | paused | cancelled
  external_reference?: string | null;
  payer_id?: number | string | null;
  collector_id?: number | string | null;
  init_point?: string;
  date_created?: string;
  last_modified?: string;
  auto_recurring?: { transaction_amount?: number; currency_id?: string; frequency?: number; frequency_type?: string };
}

export interface MpAuthorizedPayment {
  id: number | string;
  preapproval_id: string;
  status: string; // scheduled | processed | recycling | cancelled
  transaction_amount: number;
  currency_id: string;
  date_created?: string;
  last_modified?: string;
  debit_date?: string;
  payment?: { id?: number | string; status?: string; status_detail?: string } | null;
}

export interface MpCreatePreapprovalBody {
  reason: string;
  external_reference: string;
  payer_email: string;
  back_url: string;
  status: "pending";
  auto_recurring: { frequency: number; frequency_type: "months"; transaction_amount: number; currency_id: string };
}

export interface MercadoPagoApi {
  createPreapproval(body: MpCreatePreapprovalBody, idempotencyKey: string): Promise<MpPreapproval>;
  getPreapproval(id: string): Promise<MpPreapproval>;
  cancelPreapproval(id: string): Promise<MpPreapproval>;
  getAuthorizedPayment(id: string): Promise<MpAuthorizedPayment>;
}

export class MercadoPagoHttpError extends Error {
  constructor(public readonly status: number, message: string) {
    super(message);
    this.name = "MercadoPagoHttpError";
  }
}

/** Cliente HTTP real (solo servidor). Requiere access token; en pruebas, uno TEST-. */
export class HttpMercadoPagoApi implements MercadoPagoApi {
  constructor(
    private readonly accessToken: string,
    private readonly baseUrl = "https://api.mercadopago.com",
    private readonly fetchImpl: typeof fetch = fetch,
  ) {
    if (!accessToken) throw new Error("MERCADOPAGO_ACCESS_TOKEN no configurado");
  }

  private async call<T>(method: string, path: string, body?: unknown, idempotencyKey?: string): Promise<T> {
    const res = await this.fetchImpl(`${this.baseUrl}${path}`, {
      method,
      headers: {
        Authorization: `Bearer ${this.accessToken}`,
        "Content-Type": "application/json",
        ...(idempotencyKey ? { "X-Idempotency-Key": idempotencyKey } : {}),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
      cache: "no-store",
    });
    if (!res.ok) {
      // No se registra el cuerpo completo: puede contener datos personales.
      throw new MercadoPagoHttpError(res.status, `Mercado Pago respondió ${res.status} en ${method} ${path.split("/")[1]}`);
    }
    return (await res.json()) as T;
  }

  createPreapproval(body: MpCreatePreapprovalBody, idempotencyKey: string) {
    return this.call<MpPreapproval>("POST", "/preapproval", body, idempotencyKey);
  }
  getPreapproval(id: string) {
    return this.call<MpPreapproval>("GET", `/preapproval/${encodeURIComponent(id)}`);
  }
  cancelPreapproval(id: string) {
    return this.call<MpPreapproval>("PUT", `/preapproval/${encodeURIComponent(id)}`, { status: "cancelled" });
  }
  getAuthorizedPayment(id: string) {
    return this.call<MpAuthorizedPayment>("GET", `/authorized_payments/${encodeURIComponent(id)}`);
  }
}
