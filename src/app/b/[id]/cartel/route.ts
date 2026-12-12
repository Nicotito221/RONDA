import { loadEvent } from "../data";
import { posterImage } from "@/lib/poster";

export const dynamic = "force-dynamic";

/** Cartel vertical para historias (1080×1920), descargable. */
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const v = await loadEvent(id);
  if (!v) return new Response("No encontrada", { status: 404 });
  const [a, b] = v.participants;
  const img = posterImage(
    {
      a: a?.alias ?? "?", b: b?.alias ?? "?", levelA: a?.level, levelB: b?.level, status: v.status,
      startAt: v.scheduled_start_at, timeZone: v.reference_time_zone ?? "America/Argentina/Buenos_Aires", isTest: v.is_test_data,
    },
    { width: 1080, height: 1920 },
  );
  const headers = new Headers(img.headers);
  headers.set("Content-Disposition", `attachment; filename="ronda-${id}.png"`);
  headers.set("Cache-Control", "no-store");
  return new Response(img.body, { headers });
}
