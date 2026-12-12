import { defineMachine } from "./state-machine";

/** Campeonatos de eliminación directa de 8 o 16 participantes (§7). */
export type TournamentState =
  | "borrador"
  | "publicado"
  | "inscripcion_abierta"
  | "inscripcion_cerrada"
  | "en_curso"
  | "finalizado"
  | "cancelado";
export type TournamentEvent = "publicar" | "abrir_inscripcion" | "cerrar_inscripcion" | "iniciar" | "finalizar" | "cancelar";

export const tournamentMachine = defineMachine<TournamentState, TournamentEvent>("campeonato", {
  borrador: { publicar: "publicado", cancelar: "cancelado" },
  publicado: { abrir_inscripcion: "inscripcion_abierta", cancelar: "cancelado" },
  inscripcion_abierta: { cerrar_inscripcion: "inscripcion_cerrada", cancelar: "cancelado" },
  inscripcion_cerrada: { iniciar: "en_curso", abrir_inscripcion: "inscripcion_abierta", cancelar: "cancelado" },
  en_curso: { finalizar: "finalizado", cancelar: "cancelado" },
  finalizado: {},
  cancelado: {},
});

export type BracketSize = 8 | 16;

export interface BracketMatch {
  round: number; // 1 = primera ronda
  position: number; // 0-based dentro de la ronda
  slotA: string | null;
  slotB: string | null;
  winner: string | null;
}

/** PRNG determinista (mulberry32): el sorteo se publica junto con su semilla. */
export function seededRandom(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Sorteo publicado: Fisher-Yates con semilla registrada. Cualquiera puede
 * reproducir la llave con la misma lista ordenada y la misma semilla.
 */
export function drawBracket(participantIds: readonly string[], size: BracketSize, seed: number): BracketMatch[] {
  if (participantIds.length !== size) throw new Error(`La llave requiere exactamente ${size} participantes`);
  if (new Set(participantIds).size !== size) throw new Error("Participantes duplicados");
  const order = [...participantIds].sort();
  const rnd = seededRandom(seed);
  for (let i = order.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [order[i], order[j]] = [order[j]!, order[i]!];
  }
  const matches: BracketMatch[] = [];
  const rounds = Math.log2(size);
  for (let r = 1; r <= rounds; r++) {
    const count = size / 2 ** r;
    for (let p = 0; p < count; p++) {
      matches.push({
        round: r,
        position: p,
        slotA: r === 1 ? order[p * 2]! : null,
        slotB: r === 1 ? order[p * 2 + 1]! : null,
        winner: null,
      });
    }
  }
  return matches;
}

export type AdvanceResult =
  | { ok: true; bracket: BracketMatch[]; champion: string | null }
  | { ok: false; error: "cruce_inexistente" | "ganador_no_participa" | "resultado_ya_aplicado" | "cruce_incompleto" };

/**
 * Avanza al ganador exactamente una vez. Un segundo intento (recarga, webhook o
 * reintento) devuelve "resultado_ya_aplicado" y no modifica la llave.
 */
export function advanceWinner(bracket: readonly BracketMatch[], round: number, position: number, winnerId: string): AdvanceResult {
  const next = bracket.map((m) => ({ ...m }));
  const match = next.find((m) => m.round === round && m.position === position);
  if (!match) return { ok: false, error: "cruce_inexistente" };
  if (match.winner !== null) return { ok: false, error: "resultado_ya_aplicado" };
  if (!match.slotA || !match.slotB) return { ok: false, error: "cruce_incompleto" };
  if (winnerId !== match.slotA && winnerId !== match.slotB) return { ok: false, error: "ganador_no_participa" };
  match.winner = winnerId;
  const parent = next.find((m) => m.round === round + 1 && m.position === Math.floor(position / 2));
  if (!parent) return { ok: true, bracket: next, champion: winnerId };
  if (position % 2 === 0) parent.slotA = winnerId;
  else parent.slotB = winnerId;
  return { ok: true, bracket: next, champion: null };
}
