import { PGlite } from "@electric-sql/pglite";
import { readFileSync, readdirSync, mkdirSync } from "node:fs";
import path from "node:path";
import { assertSafeIdentifiers, RpcError, type Actor, type Db } from "./types";

export interface SqlFile {
  name: string;
  sql: string;
  demoOnly: boolean;
}

/**
 * Archivos SQL en el orden en que se aplican en la demo y en las pruebas:
 * compatibilidad Supabase → migraciones → seed → extras de la demo.
 */
export function demoSqlFiles(root = process.cwd()): SqlFile[] {
  const read = (p: string, demoOnly = false): SqlFile => ({
    name: path.relative(root, p).split(path.sep).join("/"),
    sql: readFileSync(p, "utf8"),
    demoOnly,
  });
  const migDir = path.join(root, "supabase", "migrations");
  const migrations = readdirSync(migDir).filter((f) => f.endsWith(".sql")).sort().map((f) => read(path.join(migDir, f)));
  const demoDir = path.join(root, "db", "demo");
  const demo = readdirSync(demoDir).filter((f) => f.endsWith(".sql")).sort();
  const compat = demo.filter((f) => f.startsWith("00_")).map((f) => read(path.join(demoDir, f)));
  const extras = demo.filter((f) => !f.startsWith("00_")).map((f) => read(path.join(demoDir, f), true));
  return [...compat, ...migrations, read(path.join(root, "supabase", "seed.sql")), ...extras];
}

/** Crea (o abre) una base PGlite y aplica los archivos SQL pendientes. `dataDir` null = en memoria. */
export async function createPglite(dataDir: string | null, options: { includeDemo?: boolean } = {}): Promise<PGlite> {
  if (dataDir) mkdirSync(dataDir, { recursive: true });
  const db = dataDir ? new PGlite(dataDir) : new PGlite();
  await db.waitReady;
  await db.exec(`create schema if not exists ronda_demo;
    create table if not exists ronda_demo.applied (name text primary key, applied_at timestamptz not null default now());`);
  const applied = new Set((await db.query<{ name: string }>("select name from ronda_demo.applied")).rows.map((r) => r.name));
  const includeDemo = options.includeDemo ?? true;
  for (const f of demoSqlFiles()) {
    if (applied.has(f.name) || (f.demoOnly && !includeDemo)) continue;
    await db.transaction(async (tx) => {
      await tx.exec(f.sql);
      await tx.query("insert into ronda_demo.applied (name) values ($1)", [f.name]);
    });
  }
  return db;
}

/**
 * Ejecuta una función SQL con la identidad del actor, igual que PostgREST en
 * Supabase: rol `anon`/`authenticated`/`service_role` + claims del JWT. Así la
 * RLS y los privilegios se aplican exactamente como en Supabase.
 */
export function pgliteDb(db: PGlite, actor: Actor): Db {
  return {
    async rpc<T>(fn: string, args: Record<string, unknown> = {}) {
      assertSafeIdentifiers(fn, args);
      const keys = Object.keys(args);
      const call = `select public.${fn}(${keys.map((k, i) => `${k} => $${i + 1}`).join(", ")}) as r`;
      const role = actor.kind === "service" ? "service_role" : actor.kind === "user" ? "authenticated" : "anon";
      const claims = JSON.stringify(actor.kind === "user" ? { sub: actor.userId, role } : { role });
      try {
        return await db.transaction(async (tx) => {
          await tx.query(`select set_config('request.jwt.claims', $1, true)`, [claims]);
          await tx.exec(`set local role ${role}`);
          const res = await tx.query<{ r: T }>(call, keys.map((k) => normalizeParam(args[k])));
          return (res.rows[0]?.r ?? null) as T;
        });
      } catch (e) {
        if (e instanceof Error && "code" in e) throw new RpcError(e.message, String((e as { code: unknown }).code));
        throw e;
      }
    },
  };
}

function normalizeParam(v: unknown): unknown {
  if (v instanceof Date) return v.toISOString();
  // Listas de texto/números → arreglo de Postgres; objetos → jsonb.
  if (Array.isArray(v) && v.every((x) => typeof x !== "object" || x === null)) return v;
  if (v !== null && typeof v === "object") return JSON.stringify(v);
  return v;
}
