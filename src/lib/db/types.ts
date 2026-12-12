/** Quién ejecuta la operación. La autorización la decide la base de datos (RLS + funciones). */
export type Actor = { kind: "anon" } | { kind: "user"; userId: string } | { kind: "service" };

export interface Db {
  /** Llama una función SQL de `public` con argumentos con nombre. */
  rpc<T = unknown>(fn: string, args?: Record<string, unknown>): Promise<T>;
}

export class RpcError extends Error {
  constructor(
    /** Código de negocio (p. ej. "sala_completa") o mensaje de Postgres. */
    public readonly code: string,
    public readonly sqlState?: string,
  ) {
    super(code);
    this.name = "RpcError";
  }
}

const FN_NAME = /^[a-z_][a-z0-9_]*$/;
const ARG_NAME = /^p_[a-z0-9_]+$/;

export function assertSafeIdentifiers(fn: string, args: Record<string, unknown>): void {
  if (!FN_NAME.test(fn)) throw new Error(`Nombre de función inválido: ${fn}`);
  for (const k of Object.keys(args)) if (!ARG_NAME.test(k)) throw new Error(`Argumento inválido: ${k}`);
}
