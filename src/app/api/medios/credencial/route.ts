import { z } from "zod";
import { config } from "@/lib/config";
import { issueMediaToken, type MediaRole } from "@/lib/media/grants";
import { requestDb } from "@/lib/server/session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const Body = z.object({ publicId: z.string().regex(/^[a-f0-9]{16}$/) });

// Límite simple por IP para la demo (en producción: límite compartido, p. ej. en la base o un KV).
const hits = new Map<string, { n: number; resetAt: number }>();
function rateLimited(key: string, max = 30, windowMs = 60_000): boolean {
  const now = Date.now();
  const h = hits.get(key);
  if (!h || h.resetAt < now) {
    hits.set(key, { n: 1, resetAt: now + windowMs });
    return false;
  }
  h.n += 1;
  return h.n > max;
}

/**
 * Emite una credencial corta de LiveKit. La función (competidor o espectador)
 * la decide la base de datos (media_request_access), no el cliente.
 */
export async function POST(req: Request): Promise<Response> {
  const ip = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "local";
  if (rateLimited(ip)) return Response.json({ error: "demasiados_pedidos" }, { status: 429 });

  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "pedido_invalido" }, { status: 400 });

  const { db, user } = await requestDb();
  const access = await db.rpc<{ allowed: boolean; error?: string; role?: MediaRole; identity?: string; room?: string; slot?: number | null }>(
    "media_request_access",
    { p_public_id: parsed.data.publicId },
  );
  if (!access.allowed || !access.role || !access.identity || !access.room) {
    const status = access.error === "no_encontrada" ? 404 : 403;
    return Response.json({ error: access.error ?? "sin_acceso" }, { status });
  }

  let displayName = "Público";
  if (user && access.role === "competidor") {
    const me = await db.rpc<{ alias: string } | null>("my_profile");
    displayName = me?.alias ?? "Competidor";
  }

  const token = await issueMediaToken({
    apiKey: config.livekit.apiKey,
    apiSecret: config.livekit.apiSecret,
    room: access.room,
    identity: access.identity,
    role: access.role,
    displayName,
    ttlSeconds: config.livekit.ttlSeconds,
  });

  return Response.json(
    { token, url: config.livekit.url, role: access.role, slot: access.slot ?? null, identity: access.identity },
    { headers: { "Cache-Control": "no-store" } },
  );
}
