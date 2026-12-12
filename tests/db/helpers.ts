import type { PGlite } from "@electric-sql/pglite";
import { createPglite, pgliteDb } from "@/lib/db/pglite-core";
import type { Db } from "@/lib/db/types";

export const U1 = "00000000-0000-4000-8000-000000000001"; // MC_Luna
export const U2 = "00000000-0000-4000-8000-000000000002"; // Tano_Flow
export const U3 = "00000000-0000-4000-8000-000000000003"; // Sol_Rimas
export const ADMIN = "00000000-0000-4000-8000-000000000004";

export async function freshDb(): Promise<PGlite> {
  return createPglite(null, { includeDemo: true });
}

export const as = {
  user: (db: PGlite, userId: string): Db => pgliteDb(db, { kind: "user", userId }),
  anon: (db: PGlite): Db => pgliteDb(db, { kind: "anon" }),
  service: (db: PGlite): Db => pgliteDb(db, { kind: "service" }),
};

/** Ejecuta SQL arbitrario con la identidad indicada (para probar RLS en tablas). */
export async function sqlAs<T>(db: PGlite, who: { userId?: string; role: "anon" | "authenticated" | "service_role" }, sql: string, params: unknown[] = []): Promise<T[]> {
  return db.transaction(async (tx) => {
    const claims = JSON.stringify(who.userId ? { sub: who.userId, role: who.role } : { role: who.role });
    await tx.query(`select set_config('request.jwt.claims', $1, true)`, [claims]);
    await tx.exec(`set local role ${who.role}`);
    return (await tx.query<T>(sql, params)).rows;
  });
}
