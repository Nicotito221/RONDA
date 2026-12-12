import type { Db } from "@/lib/db/types";
import { formatInZone } from "@/lib/time";

interface Slot { title: string; starts_at: string; ends_at: string; time_zone: string; live: boolean }

/** Franjas fijas en las que la comunidad se junta a buscar rival: más chances de encontrar a alguien. */
export async function CommunitySlots({ db, timeZone, compact = false }: { db: Db; timeZone: string; compact?: boolean }) {
  const slots = await db.rpc<Slot[]>("community_slots_upcoming", { p_count: compact ? 1 : 2 });
  if (slots.length === 0) return null;
  const hm = (iso: string) => formatInZone(iso, timeZone, { weekday: undefined, day: undefined, month: undefined });
  return (
    <div className={`slots${compact ? " compact" : ""}`}>
      {slots.map((s) => (
        <div key={s.starts_at} className={`slot${s.live ? " live" : ""}`}>
          <span className={`pill ${s.live ? "lime" : "blue"}`}>{s.live ? "Ahora" : formatInZone(s.starts_at, timeZone, { weekday: "long", day: undefined, month: undefined, hour: undefined, minute: undefined })}</span>
          <div>
            <strong>{s.title}</strong>
            <span className="small muted"> · {hm(s.starts_at)} a {hm(s.ends_at)}</span>
          </div>
        </div>
      ))}
      <p className="small muted" style={{ margin: 0 }}>En estas franjas hay más gente buscando rival. Fuera de ellas también podés buscar.</p>
    </div>
  );
}
