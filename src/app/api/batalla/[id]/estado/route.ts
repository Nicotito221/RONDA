import { requestDb } from "@/lib/server/session";
import { errorCode } from "@/lib/errors";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Estado en vivo de una batalla. Avanza los plazos persistidos (tick) y, si
 * quien mira es público con cuenta, registra la señal de visualización.
 * POST porque modifica estado (no se cachea ni se precarga).
 */
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }): Promise<Response> {
  const { id } = await params;
  if (!/^[a-f0-9]{16}$/.test(id)) return Response.json({ error: "batalla_no_encontrada" }, { status: 404 });
  const body = (await req.json().catch(() => ({}))) as { watching?: boolean };
  const { db, user } = await requestDb();
  try {
    await db.rpc("battle_tick", { p_public_id: id });
    if (user && body.watching) await db.rpc("battle_watch_ping", { p_public_id: id });
    const v = await db.rpc("battle_live_view", { p_public_id: id });
    if (!v) return Response.json({ error: "batalla_no_encontrada" }, { status: 404 });
    return Response.json(v, { headers: { "cache-control": "no-store" } });
  } catch (e) {
    return Response.json({ error: errorCode(e) }, { status: 400 });
  }
}
