/**
 * Máquina de estados mínima y explícita. Cada dominio (emparejamiento, propuesta,
 * batalla, campeonato, facturación) define su propia tabla: un único campo nunca
 * mezcla significados de dominios distintos.
 */
export type TransitionTable<S extends string, E extends string> = {
  readonly [K in S]: Partial<Readonly<Record<E, S>>>;
};

export type TransitionResult<S extends string> =
  | { ok: true; from: S; to: S }
  | { ok: false; from: S; error: "transicion_invalida"; message: string };

export interface Machine<S extends string, E extends string> {
  readonly table: TransitionTable<S, E>;
  transition(from: S, event: E): TransitionResult<S>;
  can(from: S, event: E): boolean;
  isTerminal(state: S): boolean;
  eventsFrom(state: S): E[];
}

export function defineMachine<S extends string, E extends string>(
  name: string,
  table: TransitionTable<S, E>,
): Machine<S, E> {
  return {
    table,
    transition(from, event) {
      const to = table[from]?.[event];
      if (to === undefined) {
        return {
          ok: false,
          from,
          error: "transicion_invalida",
          message: `${name}: el evento "${event}" no es válido desde "${from}"`,
        };
      }
      return { ok: true, from, to };
    },
    can(from, event) {
      return table[from]?.[event] !== undefined;
    },
    isTerminal(state) {
      return Object.keys(table[state] ?? {}).length === 0;
    },
    eventsFrom(state) {
      return Object.keys(table[state] ?? {}) as E[];
    },
  };
}

/** Registro auditable de una transición (actor, motivo, versión y fecha del servidor). */
export interface TransitionRecord<S extends string> {
  from: S;
  to: S;
  event: string;
  actorId: string | null;
  reason: string | null;
  version: number;
  at: string; // ISO 8601, fecha del servidor
}
