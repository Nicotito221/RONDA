import { defineMachine } from "./state-machine";

/**
 * Facturación (§8). Se separan: plan comercial, suscripción, pago confirmado y
 * derecho de inscripción. Estos estados son INTERNOS; los nombres del proveedor
 * se traducen en el adaptador (src/lib/payments/*), nunca se usan aquí.
 */
export type SubscriptionState =
  | "pendiente" // checkout iniciado, sin autorización del proveedor
  | "autorizada" // el proveedor autorizó la recurrencia; puede no haber cobro aún
  | "cancelacion_programada" // renovación cancelada: conserva el período pagado
  | "pausada"
  | "finalizada";

export type SubscriptionEvent = "autorizar" | "cancelar_renovacion" | "pausar" | "reactivar" | "finalizar";

export const subscriptionMachine = defineMachine<SubscriptionState, SubscriptionEvent>("suscripcion", {
  pendiente: { autorizar: "autorizada", finalizar: "finalizada", cancelar_renovacion: "finalizada" },
  autorizada: { cancelar_renovacion: "cancelacion_programada", pausar: "pausada", finalizar: "finalizada" },
  pausada: { reactivar: "autorizada", cancelar_renovacion: "cancelacion_programada", finalizar: "finalizada" },
  cancelacion_programada: { finalizar: "finalizada" },
  finalizada: {},
});

export type PaymentState = "pendiente" | "aprobado" | "rechazado" | "reembolsado" | "contracargo" | "cancelado";

/**
 * Precedencia de estados de pago para eventos desordenados: un evento con un
 * estado de menor rango nunca pisa uno de mayor rango (p. ej. un "pendiente"
 * tardío no deshace un "aprobado", y un "aprobado" tardío no deshace un reembolso).
 */
export const PAYMENT_RANK: Record<PaymentState, number> = {
  pendiente: 0,
  rechazado: 1,
  cancelado: 1,
  aprobado: 2,
  reembolsado: 3,
  contracargo: 4,
};

export function shouldApplyPaymentUpdate(current: PaymentState | null, incoming: PaymentState): boolean {
  if (current === null) return true;
  return PAYMENT_RANK[incoming] > PAYMENT_RANK[current];
}

/** Solo un pago aprobado (y no revertido) da cobertura. */
export function paymentGrantsCoverage(state: PaymentState): boolean {
  return state === "aprobado";
}

export interface CoveredPayment {
  state: PaymentState;
  coversFromMs: number;
  coversUntilMs: number; // exclusivo
}

/** Fin de la cobertura vigente en `atMs`, o null si no hay cobertura en ese instante. */
export function coverageUntil(payments: readonly CoveredPayment[], atMs: number): number | null {
  const valid = payments
    .filter((p) => paymentGrantsCoverage(p.state))
    .sort((a, b) => a.coversFromMs - b.coversFromMs);
  let until: number | null = null;
  for (const p of valid) {
    const startsInTime = until === null ? p.coversFromMs <= atMs : p.coversFromMs <= until;
    if (startsInTime && p.coversUntilMs > atMs) until = Math.max(until ?? 0, p.coversUntilMs);
  }
  return until;
}

export function hasCoverage(payments: readonly CoveredPayment[], atMs: number): boolean {
  return coverageUntil(payments, atMs) !== null;
}

/** Período que cubre un cobro aprobado: continúa la cobertura vigente sin solaparse. */
export function coveragePeriodForNewPayment(
  existing: readonly CoveredPayment[],
  paidAtMs: number,
  months: number,
): { coversFromMs: number; coversUntilMs: number } {
  const current = coverageUntil(existing, paidAtMs);
  const from = current ?? paidAtMs;
  const d = new Date(from);
  d.setUTCMonth(d.getUTCMonth() + months);
  return { coversFromMs: from, coversUntilMs: d.getTime() };
}

export type RegistrationDecision =
  | { ok: true }
  | { ok: false; error: "sin_cobertura_para_el_inicio" | "sin_cupo" | "no_elegible" | "limite_de_torneos" | "ya_inscripto" };

/**
 * Regla de inscripción (§8): la cobertura se comprueba al confirmar, contra la
 * fecha de inicio vigente del campeonato en ese momento. Una vez confirmada, la
 * plaza es un derecho específico de ese campeonato y no se revoca si la
 * membresía vence o se cancela después.
 */
export function canConfirmRegistration(input: {
  payments: readonly CoveredPayment[];
  nowMs: number;
  tournamentStartMs: number;
  seatsTaken: number;
  maxSeats: number;
  eligible: boolean;
  activeRegistrations: number;
  maxActiveRegistrations: number;
  alreadyRegistered: boolean;
}): RegistrationDecision {
  if (input.alreadyRegistered) return { ok: false, error: "ya_inscripto" };
  if (!input.eligible) return { ok: false, error: "no_elegible" };
  const until = coverageUntil(input.payments, input.nowMs);
  if (until === null || until <= input.tournamentStartMs) return { ok: false, error: "sin_cobertura_para_el_inicio" };
  if (input.activeRegistrations >= input.maxActiveRegistrations) return { ok: false, error: "limite_de_torneos" };
  if (input.seatsTaken >= input.maxSeats) return { ok: false, error: "sin_cupo" };
  return { ok: true };
}
