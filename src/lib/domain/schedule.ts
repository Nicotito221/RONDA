import { defineMachine } from "./state-machine";

/**
 * Agenda (§6). Una propuesta de horario tiene versión, vencimiento, duración y
 * márgenes. La cita queda confirmada únicamente cuando ambos aceptan la MISMA
 * versión. Una contrapropuesta reemplaza a la propuesta, pero no a la cita vigente.
 */
export type ProposalState = "pendiente" | "aceptada" | "rechazada" | "reemplazada" | "vencida" | "retirada";
export type ProposalEvent = "aceptar" | "rechazar" | "contraproponer" | "vencer" | "retirar";

export const proposalMachine = defineMachine<ProposalState, ProposalEvent>("propuesta", {
  pendiente: {
    aceptar: "aceptada",
    rechazar: "rechazada",
    contraproponer: "reemplazada",
    vencer: "vencida",
    retirar: "retirada",
  },
  aceptada: {},
  rechazada: {},
  reemplazada: {},
  vencida: {},
  retirada: {},
});

/** Configuración inicial de prueba (§6). Editable. */
export const SCHEDULE_DEFAULTS = {
  proposalValidityMs: 24 * 60 * 60 * 1000,
  checkInOpensBeforeMs: 10 * 60 * 1000,
  noShowToleranceMs: 5 * 60 * 1000,
  prepMarginMs: 10 * 60 * 1000,
  postMarginMs: 10 * 60 * 1000,
  defaultDurationMs: 15 * 60 * 1000,
} as const;

/** ¿Es una zona horaria IANA válida? Rechaza desplazamientos fijos como "-03:00". */
export function isValidIanaTimeZone(tz: string): boolean {
  if (!tz || /^[+-]\d{1,2}(:?\d{2})?$/.test(tz) || /^(UTC|GMT)[+-]/i.test(tz)) return false;
  try {
    new Intl.DateTimeFormat("es-AR", { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

/**
 * Vencimiento de una propuesta: 24 h desde su creación, pero nunca después del
 * inicio propuesto (una propuesta no puede seguir válida pasado su horario).
 */
export function proposalExpiresAt(createdAtMs: number, startAtMs: number, validityMs: number = SCHEDULE_DEFAULTS.proposalValidityMs): number {
  return Math.min(createdAtMs + validityMs, startAtMs);
}

export interface Interval {
  startMs: number;
  endMs: number; // exclusivo
}

/** Intervalo reservado: preparación + duración + margen posterior. */
export function reservedInterval(
  startAtMs: number,
  durationMs: number = SCHEDULE_DEFAULTS.defaultDurationMs,
  prepMs: number = SCHEDULE_DEFAULTS.prepMarginMs,
  postMs: number = SCHEDULE_DEFAULTS.postMarginMs,
): Interval {
  return { startMs: startAtMs - prepMs, endMs: startAtMs + durationMs + postMs };
}

export function overlaps(a: Interval, b: Interval): boolean {
  return a.startMs < b.endMs && b.startMs < a.endMs;
}

export interface ProposalSnapshot {
  version: number;
  state: ProposalState;
  startAtMs: number;
  expiresAtMs: number;
  acceptedBy: ReadonlySet<string>;
}

export type AcceptResult =
  | { ok: true; confirmed: boolean; acceptedBy: Set<string> }
  | { ok: false; error: "version_desactualizada" | "propuesta_vencida" | "propuesta_no_pendiente" | "no_participa" };

/**
 * Aceptación con versión esperada. Devuelve `confirmed: true` solo cuando las
 * dos personas aceptaron la misma versión. Una sola aceptación nunca confirma.
 */
export function acceptProposal(
  p: ProposalSnapshot,
  participants: readonly [string, string],
  userId: string,
  expectedVersion: number,
  nowMs: number,
): AcceptResult {
  if (!participants.includes(userId)) return { ok: false, error: "no_participa" };
  if (p.state !== "pendiente") return { ok: false, error: "propuesta_no_pendiente" };
  if (expectedVersion !== p.version) return { ok: false, error: "version_desactualizada" };
  if (nowMs >= p.expiresAtMs || nowMs >= p.startAtMs) return { ok: false, error: "propuesta_vencida" };
  const acceptedBy = new Set(p.acceptedBy);
  acceptedBy.add(userId);
  const confirmed = participants.every((u) => acceptedBy.has(u));
  return { ok: true, confirmed, acceptedBy };
}

/**
 * Durante una contrapropuesta, la cita confirmada vigente se conserva hasta que
 * ambos acepten la nueva versión.
 */
export function effectiveAppointment<T extends { version: number }>(
  current: T | null,
  newlyConfirmed: T | null,
): T | null {
  return newlyConfirmed ?? current;
}

/** Hora local legible para una zona IANA concreta, con la zona como referencia. */
export function formatLocal(instantMs: number, timeZone: string, locale = "es-AR"): string {
  const s = new Intl.DateTimeFormat(locale, {
    timeZone,
    weekday: "short",
    day: "2-digit",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(new Date(instantMs));
  return `${s} (${timeZone})`;
}
