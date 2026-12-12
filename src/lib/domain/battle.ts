import { defineMachine } from "./state-machine";

/**
 * Estados de una batalla (§14). La conexión de cada persona se modela aparte
 * (ConnectionState): una caída de red no cambia el estado de la batalla.
 */
export const BATTLE_STATES = [
  "rival_confirmado",
  "programacion_pendiente",
  "preparacion_inmediata",
  "programada",
  "check_in",
  "preparacion",
  "cuenta_regresiva",
  "en_curso",
  "evaluacion",
  "finalizada",
  "cancelada",
  "suspendida",
  "sin_resultado",
] as const;
export type BattleState = (typeof BATTLE_STATES)[number];

export type BattleEvent =
  | "elegir_ahora"
  | "elegir_programar"
  | "confirmar_horario"
  | "abrir_check_in"
  | "reprogramar_confirmado"
  | "ambos_presentes"
  | "ambos_listos"
  | "cuenta_regresiva_terminada"
  | "ultimo_turno_terminado"
  | "resultado_definitivo"
  | "cancelar"
  | "suspender"
  | "reanudar"
  | "ausencia_un_participante"
  | "ausencia_ambos"
  | "evaluacion_incompleta";

export const battleMachine = defineMachine<BattleState, BattleEvent>("batalla", {
  rival_confirmado: {
    elegir_ahora: "preparacion_inmediata",
    elegir_programar: "programacion_pendiente",
    cancelar: "cancelada",
  },
  programacion_pendiente: {
    confirmar_horario: "programada",
    cancelar: "cancelada",
  },
  // "Batallar ahora": se salta la agenda, pero no la comprobación técnica.
  preparacion_inmediata: {
    ambos_listos: "cuenta_regresiva",
    ausencia_un_participante: "sin_resultado",
    ausencia_ambos: "sin_resultado",
    cancelar: "cancelada",
  },
  programada: {
    abrir_check_in: "check_in",
    // Una reprogramación confirmada por ambos vuelve a "programada" (misma URL).
    reprogramar_confirmado: "programada",
    cancelar: "cancelada",
  },
  check_in: {
    ambos_presentes: "preparacion",
    reprogramar_confirmado: "programada",
    ausencia_un_participante: "sin_resultado",
    ausencia_ambos: "sin_resultado",
    cancelar: "cancelada",
  },
  preparacion: {
    ambos_listos: "cuenta_regresiva",
    ausencia_un_participante: "sin_resultado",
    ausencia_ambos: "sin_resultado",
    suspender: "suspendida",
  },
  cuenta_regresiva: {
    cuenta_regresiva_terminada: "en_curso",
    suspender: "suspendida",
  },
  en_curso: {
    ultimo_turno_terminado: "evaluacion",
    suspender: "suspendida",
  },
  evaluacion: {
    resultado_definitivo: "finalizada",
    evaluacion_incompleta: "sin_resultado",
    suspender: "suspendida",
  },
  suspendida: {
    reanudar: "preparacion",
    reprogramar_confirmado: "programada",
    cancelar: "cancelada",
    evaluacion_incompleta: "sin_resultado",
  },
  finalizada: {},
  cancelada: {},
  sin_resultado: {},
});

/** Estado de conexión por persona, separado del estado de la batalla. */
export type ConnectionState = "desconectado" | "conectando" | "conectado" | "reconectando";

export interface BattleFormat {
  rounds: number;
  secondsPerTurn: number;
  competitors: 2;
}

/** Formato inicial configurable (§9): 2 rondas × 30 s por competidor = 4 turnos. */
export const DEFAULT_FORMAT: BattleFormat = { rounds: 2, secondsPerTurn: 30, competitors: 2 };

export type TurnClock =
  | { phase: "antes"; startsInMs: number }
  | {
      phase: "turno";
      turnIndex: number; // 0..(rounds*2 - 1)
      round: number; // 1-based
      activeSlot: 1 | 2;
      remainingMs: number;
    }
  | { phase: "terminado" };

/**
 * Reloj de turnos autoritativo: es una función pura del instante de inicio
 * persistido por el servidor y la hora del servidor. Recargar la página o
 * reconectarse recalcula lo mismo; nunca reinicia el reloj.
 * `firstSlot` sale del procedimiento publicado para decidir quién empieza.
 */
export function turnClock(
  startedAtMs: number,
  serverNowMs: number,
  format: BattleFormat = DEFAULT_FORMAT,
  firstSlot: 1 | 2 = 1,
): TurnClock {
  const elapsed = serverNowMs - startedAtMs;
  if (elapsed < 0) return { phase: "antes", startsInMs: -elapsed };
  const turnMs = format.secondsPerTurn * 1000;
  const totalTurns = format.rounds * format.competitors;
  const turnIndex = Math.floor(elapsed / turnMs);
  if (turnIndex >= totalTurns) return { phase: "terminado" };
  const second: 1 | 2 = firstSlot === 1 ? 2 : 1;
  return {
    phase: "turno",
    turnIndex,
    round: Math.floor(turnIndex / format.competitors) + 1,
    activeSlot: turnIndex % 2 === 0 ? firstSlot : second,
    remainingMs: turnMs - (elapsed % turnMs),
  };
}
