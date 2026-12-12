/**
 * Utilidades de fecha y hora con zonas IANA (sin desplazamientos fijos).
 */

/** Desplazamiento (ms) de una zona en un instante: hora local − UTC. */
function offsetMs(instantMs: number, timeZone: string): number {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  }).formatToParts(new Date(instantMs));
  const get = (t: string) => Number(parts.find((p) => p.type === t)?.value);
  const asUtc = Date.UTC(get("year"), get("month") - 1, get("day"), get("hour"), get("minute"), get("second"));
  return asUtc - Math.floor(instantMs / 1000) * 1000;
}

/**
 * Convierte una hora de reloj ("2026-12-20T20:00") en una zona IANA al
 * instante UTC correspondiente. En un salto de horario de verano, una hora
 * inexistente se corre hacia adelante; una ambigua toma la primera.
 */
export function zonedWallTimeToUtc(wall: string, timeZone: string): Date {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(wall);
  if (!m) throw new Error("Fecha y hora inválidas");
  const [, y, mo, d, h, mi] = m.map(Number) as [number, number, number, number, number, number];
  const naive = Date.UTC(y, mo - 1, d, h, mi);
  let guess = naive - offsetMs(naive, timeZone);
  const second = naive - offsetMs(guess, timeZone);
  if (second !== guess) guess = Math.min(guess, second);
  return new Date(guess);
}

/** "2026-12-20T20:00" para un input datetime-local, en la zona indicada. */
export function toWallTime(instant: Date, timeZone: string): string {
  const p = new Intl.DateTimeFormat("sv-SE", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).format(instant);
  return p.replace(" ", "T");
}

export function formatInZone(iso: string | Date, timeZone: string, opts: Intl.DateTimeFormatOptions = {}): string {
  return new Intl.DateTimeFormat("es-AR", {
    timeZone,
    weekday: "long",
    day: "numeric",
    month: "long",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
    ...opts,
  }).format(new Date(iso));
}

/** Nombre corto de la zona ("GMT-3", "CET"…) para acompañar una hora. */
export function zoneLabel(iso: string | Date, timeZone: string): string {
  const p = new Intl.DateTimeFormat("es-AR", { timeZone, timeZoneName: "short" }).formatToParts(new Date(iso));
  return p.find((x) => x.type === "timeZoneName")?.value ?? timeZone;
}

export const COMMON_TIME_ZONES = [
  "America/Argentina/Buenos_Aires",
  "America/Montevideo",
  "America/Santiago",
  "America/Asuncion",
  "America/La_Paz",
  "America/Lima",
  "America/Bogota",
  "America/Caracas",
  "America/Mexico_City",
  "America/Sao_Paulo",
  "Europe/Madrid",
];
