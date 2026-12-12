import "server-only";
import type { PGlite } from "@electric-sql/pglite";
import { createPglite, pgliteDb } from "./pglite-core";
import type { Actor, Db } from "./types";

/**
 * Base de datos de la demo local: Postgres embebido (PGlite) dentro del proceso
 * de Node, sin Docker. Aplica las mismas migraciones y políticas RLS que Supabase.
 * Los datos se guardan en .ronda-demo/pgdata (borrá esa carpeta para reiniciar).
 */
const g = globalThis as unknown as { __rondaPglite?: Promise<PGlite> };

function instance(): Promise<PGlite> {
  g.__rondaPglite ??= createPglite(process.env.RONDA_DEMO_DATA_DIR ?? ".ronda-demo/pgdata");
  return g.__rondaPglite;
}

export function demoDb(actor: Actor): Db {
  return {
    async rpc<T>(fn: string, args: Record<string, unknown> = {}) {
      return pgliteDb(await instance(), actor).rpc<T>(fn, args);
    },
  };
}

/** Acceso directo como superusuario: solo para el simulador de pagos de la demo. */
export async function demoRawQuery<T>(sql: string, params: unknown[] = []): Promise<T[]> {
  return (await (await instance()).query<T>(sql, params)).rows;
}
