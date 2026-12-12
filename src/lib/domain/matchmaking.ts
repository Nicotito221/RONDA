import { defineMachine } from "./state-machine";

/**
 * Emparejamiento casual (§5). El servidor decide el rival; la animación del
 * cliente solo representa una búsqueda real. La suscripción NO es una entrada
 * de este módulo: no puede favorecer a nadie.
 */
export type SearchState = "buscando" | "reservada" | "confirmada" | "vencida" | "cancelada";
export type SearchEvent = "reservar" | "confirmar_ambos" | "vencer" | "cancelar" | "liberar";

export const searchMachine = defineMachine<SearchState, SearchEvent>("busqueda", {
  buscando: { reservar: "reservada", vencer: "vencida", cancelar: "cancelada" },
  // "liberar": el rival no confirmó o abandonó; esta persona vuelve a buscar.
  reservada: { confirmar_ambos: "confirmada", vencer: "vencida", cancelar: "cancelada", liberar: "buscando" },
  confirmada: {},
  vencida: {},
  cancelada: {},
});

export type Availability = "ahora" | "acordar_horario";

export interface Seeker {
  userId: string;
  level: number; // banda de nivel (1..N)
  provisional: boolean;
  languages: readonly string[];
  mode: "casual";
  availability: Availability;
  blocked: ReadonlySet<string>; // personas que bloqueó
  lastOpponentId: string | null;
  acceptsWiderLevel: boolean; // aceptación explícita para ampliar ±1 nivel
}

export function levelCompatible(a: Seeker, b: Seeker): boolean {
  const diff = Math.abs(a.level - b.level);
  if (diff === 0) return true;
  // Ampliar a otro nivel requiere aceptación explícita de ambos.
  return diff === 1 && a.acceptsWiderLevel && b.acceptsWiderLevel;
}

export function compatible(a: Seeker, b: Seeker): boolean {
  if (a.userId === b.userId) return false;
  if (a.blocked.has(b.userId) || b.blocked.has(a.userId)) return false;
  if (a.mode !== b.mode) return false;
  if (a.availability !== b.availability) return false; // no reservar disponibilidades incompatibles
  if (!a.languages.some((l) => b.languages.includes(l))) return false;
  return levelCompatible(a, b);
}

/**
 * Elige aleatoriamente entre los candidatos compatibles. Reduce repeticiones:
 * excluye al último rival si hay alternativas. `random` se inyecta para pruebas.
 * Devuelve null si no hay rival: la UI muestra la situación real.
 */
export function pickOpponent(
  seeker: Seeker,
  pool: readonly Seeker[],
  random: () => number = Math.random,
): Seeker | null {
  const candidates = pool.filter((c) => compatible(seeker, c));
  if (candidates.length === 0) return null;
  const fresh = candidates.filter((c) => c.userId !== seeker.lastOpponentId && c.lastOpponentId !== seeker.userId);
  const options = fresh.length > 0 ? fresh : candidates;
  const idx = Math.min(options.length - 1, Math.floor(random() * options.length));
  return options[idx] ?? null;
}
