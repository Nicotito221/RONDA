import "server-only";
import { cache } from "react";
import { requestDb } from "@/lib/server/session";
import type { LiveView } from "@/components/battle/ArenaClock";

export interface EventView {
  public_id: string;
  kind: string;
  status: string;
  visibility: "publica" | "privada";
  is_test_data: boolean;
  scheduled_start_at: string | null;
  reference_time_zone: string | null;
  duration_minutes: number;
  format: { rounds: number; seconds_per_turn: number };
  cancelled_reason: string | null;
  version: number;
  server_now: string;
  checkin_open_minutes: number;
  my_slot: number | null;
  participants: { slot: number; alias: string; country: string; level: number; provisional: boolean; choice: "ahora" | "programar" | null; is_me: boolean }[];
  attendance_count: number;
  i_attend: boolean;
  pending_proposal: {
    version: number;
    start_at: string;
    duration_minutes: number;
    reference_time_zone: string;
    expires_at: string;
    proposed_by_me: boolean;
    proposed_by_alias: string;
    expired: boolean;
  } | null;
  history: { version: number; start_at: string; state: string; by: string }[];
}

/** Vista del encuentro con la identidad de quien mira (respeta privacidad). */
export const loadEvent = cache(async (id: string): Promise<EventView | null> => {
  if (!/^[a-f0-9]{16}$/.test(id)) return null;
  const { db } = await requestDb();
  // Avanza los plazos persistidos (check-in, cuenta regresiva, turnos, voto) antes de mostrar.
  await db.rpc("battle_tick", { p_public_id: id });
  return db.rpc<EventView | null>("battle_event_view", { p_public_id: id });
});

/** Estado en vivo (reloj, preparación, voto y resultado). */
export const loadLive = cache(async (id: string): Promise<LiveView | null> => {
  const { db } = await requestDb();
  return db.rpc<LiveView | null>("battle_live_view", { p_public_id: id });
});

export const LIVE_STATUSES = ["preparacion_inmediata", "check_in", "preparacion", "cuenta_regresiva", "en_curso", "evaluacion"];

export function roomOpen(v: EventView, nowMs = Date.now()): boolean {
  if (LIVE_STATUSES.includes(v.status)) return true;
  if (v.status !== "programada" || !v.scheduled_start_at) return false;
  const start = new Date(v.scheduled_start_at).getTime();
  return nowMs >= start - v.checkin_open_minutes * 60_000 && nowMs <= start + (v.duration_minutes + 30) * 60_000;
}
