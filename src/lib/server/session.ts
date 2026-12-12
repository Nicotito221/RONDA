import "server-only";
import { cookies } from "next/headers";
import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { createServerClient } from "@supabase/ssr";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { config } from "@/lib/config";
import { demoDb } from "@/lib/db/pglite";
import { RpcError, type Db } from "@/lib/db/types";

export interface SessionUser {
  id: string;
}

const DEMO_COOKIE = "ronda_demo_session";

// ───────── Sesión de la demo (cuentas de prueba, solo backend "demo") ─────────
function demoSecret(): string {
  if (config.demoSessionSecret) return config.demoSessionSecret;
  const dir = process.env.RONDA_DEMO_DATA_DIR ? path.dirname(process.env.RONDA_DEMO_DATA_DIR) : ".ronda-demo";
  const file = path.join(dir, "session-secret");
  if (!existsSync(file)) {
    mkdirSync(dir, { recursive: true });
    writeFileSync(file, randomBytes(32).toString("hex"), { mode: 0o600 });
  }
  return readFileSync(file, "utf8").trim();
}

function sign(userId: string): string {
  return createHmac("sha256", demoSecret()).update(`demo-session:${userId}`).digest("hex");
}

export function demoSessionValue(userId: string): string {
  return `${userId}.${sign(userId)}`;
}

function readDemoSession(value: string | undefined): SessionUser | null {
  if (!value) return null;
  const [id, mac] = value.split(".");
  if (!id || !mac || !/^[0-9a-f-]{36}$/.test(id)) return null;
  const a = Buffer.from(sign(id), "hex");
  const b = Buffer.from(mac, "hex");
  return a.length === b.length && timingSafeEqual(a, b) ? { id } : null;
}

export async function setDemoSession(userId: string): Promise<void> {
  (await cookies()).set(DEMO_COOKIE, demoSessionValue(userId), {
    httpOnly: true,
    sameSite: "lax",
    secure: config.siteUrl.startsWith("https://"),
    path: "/",
    maxAge: 60 * 60 * 24 * 7,
  });
}

// ───────── Supabase (backend real) ─────────
async function supabaseForRequest(): Promise<SupabaseClient> {
  const store = await cookies();
  return createServerClient(config.supabase.url, config.supabase.anonKey, {
    cookies: {
      getAll: () => store.getAll(),
      setAll: (list) => {
        try {
          for (const c of list) store.set(c.name, c.value, c.options);
        } catch {
          // En Server Components no se pueden escribir cookies; el refresco lo hace una acción o ruta.
        }
      },
    },
  });
}

export async function supabaseAuthClient(): Promise<SupabaseClient> {
  return supabaseForRequest();
}

function supabaseDb(client: SupabaseClient): Db {
  return {
    async rpc<T>(fn: string, args: Record<string, unknown> = {}) {
      const { data, error } = await client.rpc(fn, args);
      if (error) throw new RpcError(error.message, error.code);
      return data as T;
    },
  };
}

// ───────── API pública del módulo ─────────
export async function currentUser(): Promise<SessionUser | null> {
  if (config.backend === "demo") return readDemoSession((await cookies()).get(DEMO_COOKIE)?.value);
  const { data } = await (await supabaseForRequest()).auth.getUser();
  return data.user ? { id: data.user.id } : null;
}

/** Base de datos con la identidad de quien hace la petición (anónimo si no hay sesión). */
export async function requestDb(): Promise<{ db: Db; user: SessionUser | null }> {
  if (config.backend === "demo") {
    const user = await currentUser();
    return { db: demoDb(user ? { kind: "user", userId: user.id } : { kind: "anon" }), user };
  }
  const client = await supabaseForRequest();
  const { data } = await client.auth.getUser();
  return { db: supabaseDb(client), user: data.user ? { id: data.user.id } : null };
}

/** Rol de servicio: solo para procesos del servidor (webhooks, simulador). Nunca con datos del cliente sin validar. */
export function serviceDb(): Db {
  if (config.backend === "demo") return demoDb({ kind: "service" });
  if (!config.supabase.serviceRoleKey) throw new Error("SUPABASE_SERVICE_ROLE_KEY no configurada");
  return supabaseDb(createClient(config.supabase.url, config.supabase.serviceRoleKey, { auth: { persistSession: false } }));
}

export async function signOut(): Promise<void> {
  if (config.backend === "demo") {
    (await cookies()).delete(DEMO_COOKIE);
    return;
  }
  await (await supabaseForRequest()).auth.signOut();
}
