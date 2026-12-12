import { loadEvent } from "./data";
import { posterImage } from "@/lib/poster";

export const alt = "Cartel de la batalla en RONDA";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

export default async function Image({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const v = await loadEvent(id);
  const [a, b] = v?.participants ?? [];
  return posterImage(
    {
      a: a?.alias ?? "RONDA",
      b: b?.alias ?? "…",
      levelA: a?.level,
      levelB: b?.level,
      status: v?.status ?? "no_disponible",
      startAt: v?.scheduled_start_at ?? null,
      timeZone: v?.reference_time_zone ?? "America/Argentina/Buenos_Aires",
      isTest: v?.is_test_data ?? false,
    },
    size,
  );
}
