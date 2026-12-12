import { z } from "zod";
import { requestDb } from "@/lib/server/session";
import { errorCode } from "@/lib/errors";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const Body = z.object({ slot: z.union([z.literal(1), z.literal(2)]) });

/** Voto del público. Todas las reglas (cuenta, visualización, ventana, unicidad) las aplica la base. */
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }): Promise<Response> {
  const { id } = await params;
  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!/^[a-f0-9]{16}$/.test(id) || !parsed.success) return Response.json({ error: "pedido_invalido" }, { status: 400 });
  const { db, user } = await requestDb();
  if (!user) return Response.json({ error: "no_autenticado" }, { status: 401 });
  try {
    await db.rpc("battle_vote", { p_public_id: id, p_slot: parsed.data.slot });
    return Response.json({ voted: true });
  } catch (e) {
    return Response.json({ error: errorCode(e) }, { status: 409 });
  }
}
