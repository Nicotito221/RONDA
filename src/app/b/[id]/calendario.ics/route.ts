import { headers } from "next/headers";
import { loadEvent } from "../data";
import { buildIcs } from "@/lib/ics";

export const dynamic = "force-dynamic";

/** Archivo de calendario. Su SEQUENCE sube con cada reprogramación o cancelación. */
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const v = await loadEvent(id);
  if (!v || !v.scheduled_start_at) return new Response("La batalla todavía no tiene horario confirmado", { status: 404 });
  const h = await headers();
  const url = `${h.get("x-forwarded-proto") ?? "http"}://${h.get("host") ?? "localhost:3000"}/b/${id}`;
  const [a, b] = v.participants;
  const body = buildIcs({
    uid: `${v.public_id}@ronda`,
    start: new Date(v.scheduled_start_at),
    durationMinutes: v.duration_minutes,
    title: `RONDA: ${a?.alias} vs ${b?.alias}${v.is_test_data ? " (prueba)" : ""}`,
    description: `Batalla de freestyle en RONDA. Enlace: ${url}`,
    url,
    sequence: v.version,
    cancelled: v.status === "cancelada",
  });
  return new Response(body, {
    headers: {
      "Content-Type": "text/calendar; charset=utf-8",
      "Content-Disposition": `attachment; filename="ronda-${id}.ics"`,
      "Cache-Control": "no-store",
    },
  });
}
