import { config } from "@/lib/config";

export const dynamic = "force-dynamic";

/** Estado de configuración (sin secretos) para diagnosticar la demo. */
export function GET(): Response {
  return Response.json({
    ok: true,
    entorno: config.env,
    base: config.backend === "demo" ? "pglite (demo local)" : "supabase",
    pagos: config.payments.provider === "demo" ? "simulador" : `mercadopago (${config.payments.mpMode})`,
    medios: { url: config.livekit.url, credencialesDeDesarrollo: config.livekit.apiKey === "devkey" },
  });
}
