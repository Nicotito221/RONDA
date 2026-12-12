import "server-only";
import { redirect } from "next/navigation";
import type { Db } from "@/lib/db/types";
import { requestDb } from "./session";

export interface MyProfile {
  id: string;
  alias: string;
  country: string;
  time_zone: string;
  interests: string[];
  experience: string | null;
  onboarded: boolean;
  is_test_data: boolean;
  level: number;
  rating: number;
  provisional: boolean;
  roles: string[];
}

/** Exige sesión (y perfil completo, salvo que se indique lo contrario). */
export async function requireProfile(next: string, opts: { onboarded?: boolean } = {}): Promise<{ db: Db; me: MyProfile }> {
  const { db, user } = await requestDb();
  if (!user) redirect(`/ingresar?next=${encodeURIComponent(next)}`);
  const me = await db.rpc<MyProfile | null>("my_profile");
  if (!me) redirect(`/ingresar?next=${encodeURIComponent(next)}`);
  if ((opts.onboarded ?? true) && !me.onboarded) redirect(`/bienvenida?next=${encodeURIComponent(next)}`);
  return { db, me };
}

export function safeNext(next: unknown, fallback = "/"): string {
  return typeof next === "string" && next.startsWith("/") && !next.startsWith("//") ? next : fallback;
}
