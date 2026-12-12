import "server-only";

/**
 * Configuración del servidor. La demo local funciona sin ninguna variable:
 * base embebida (PGlite), login con cuentas de prueba y pagos simulados.
 */
export type Backend = "demo" | "supabase";

export const config = {
  backend: (process.env.RONDA_BACKEND === "supabase" ? "supabase" : "demo") as Backend,
  env: process.env.NEXT_PUBLIC_RONDA_ENV || "development",
  siteUrl: (process.env.NEXT_PUBLIC_SITE_URL || "http://localhost:3000").replace(/\/$/, ""),
  demoSessionSecret: process.env.RONDA_DEMO_SESSION_SECRET ?? "",
  supabase: {
    url: process.env.NEXT_PUBLIC_SUPABASE_URL ?? "",
    anonKey: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? "",
    serviceRoleKey: process.env.SUPABASE_SERVICE_ROLE_KEY ?? "",
  },
  livekit: {
    // Valores por defecto = `livekit-server --dev` local (claves públicas de desarrollo).
    url: process.env.NEXT_PUBLIC_LIVEKIT_URL || "ws://localhost:7880",
    apiKey: process.env.LIVEKIT_API_KEY || "devkey",
    apiSecret: process.env.LIVEKIT_API_SECRET || "secret",
    ttlSeconds: Number(process.env.LIVEKIT_TOKEN_TTL_SECONDS || 600),
  },
  payments: {
    provider: (process.env.PAYMENTS_PROVIDER === "mercadopago" ? "mercadopago" : "demo") as "demo" | "mercadopago",
    mpAccessToken: process.env.MERCADOPAGO_ACCESS_TOKEN ?? "",
    mpWebhookSecret: process.env.MERCADOPAGO_WEBHOOK_SECRET ?? "",
    mpCollectorId: process.env.MERCADOPAGO_COLLECTOR_ID ?? "",
    mpMode: (process.env.MERCADOPAGO_MODE === "live" ? "live" : "test") as "test" | "live",
    mpTestPayerEmail: process.env.MERCADOPAGO_TEST_PAYER_EMAIL ?? "",
  },
} as const;

export const DEMO_WEBHOOK_SECRET = "ronda-demo-webhook-secret";
