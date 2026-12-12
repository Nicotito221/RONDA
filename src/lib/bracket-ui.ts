export interface BracketMatch {
  id: string;
  round: number;
  position: number;
  a: { alias: string; level: number } | null;
  b: { alias: string; level: number } | null;
  winner: "a" | "b" | null;
  decided_by: "jurado" | "ausencia" | "bye" | "administrativo" | null;
  window_opens_at: string | null;
  window_closes_at: string | null;
  battle: { public_id: string; status: string; scheduled_start_at: string | null; judges: number } | null;
  mine: boolean;
}

export interface Rubric {
  scale: [number, number];
  criteria: { key: string; name: string; weight: number }[];
  tiebreak_criterion: string;
}

export interface BracketView {
  rubric: Rubric;
  rubric_frozen_at: string | null;
  judges_required: number;
  champion: string | null;
  draw: { seed: string; method: string; drawn_at: string; participant_ids: string[] } | null;
  matches: BracketMatch[];
  audit: { action: string; detail: string | null; reason: string | null; at: string }[];
}

export function roundName(round: number, totalRounds: number): string {
  const fromEnd = totalRounds - round;
  return fromEnd === 0 ? "Final" : fromEnd === 1 ? "Semifinal" : fromEnd === 2 ? "Cuartos" : "Octavos";
}

export const DECIDED: Record<string, string> = {
  jurado: "por jurado",
  ausencia: "por ausencia (sin puntos)",
  bye: "pase directo",
  administrativo: "decisión administrativa (sin puntos)",
};

export const BATTLE_STATUS_SHORT: Record<string, string> = {
  rival_confirmado: "Falta elegir cuándo",
  programacion_pendiente: "Acordando horario",
  programada: "Programada",
  preparacion_inmediata: "Preparándose",
  check_in: "Check-in",
  preparacion: "Preparándose",
  cuenta_regresiva: "Por empezar",
  en_curso: "En vivo",
  evaluacion: "Evaluando",
  finalizada: "Finalizada",
  cancelada: "Cancelada",
  sin_resultado: "Sin resultado",
  suspendida: "Suspendida",
};
