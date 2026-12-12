import { AccessToken, TrackSource, type VideoGrant } from "livekit-server-sdk";

export type MediaRole = "competidor" | "espectador";

/**
 * Permisos de medios EXPLÍCITOS por función (§10). No dependemos de los valores
 * por defecto del SDK (que habilitan publicar y suscribirse si no se indica nada).
 * - Competidor: publica solo micrófono (mezcla voz+beat) y cámara; se suscribe.
 * - Espectador: solo recibe. No publica medios ni datos.
 * Ninguna función puede administrar, grabar, listar ni crear salas.
 */
export function grantFor(role: MediaRole, room: string): VideoGrant {
  const base: VideoGrant = {
    room,
    roomJoin: true,
    roomCreate: false,
    roomList: false,
    roomAdmin: false,
    roomRecord: false,
    ingressAdmin: false,
    recorder: false,
    agent: false,
    hidden: false,
    canUpdateOwnMetadata: false,
    canSubscribe: true,
    canPublishData: false,
  };
  if (role === "competidor") {
    return { ...base, canPublish: true, canPublishSources: [TrackSource.MICROPHONE, TrackSource.CAMERA] };
  }
  return { ...base, canPublish: false, canPublishSources: [] };
}

export interface IssueTokenInput {
  apiKey: string;
  apiSecret: string;
  room: string;
  identity: string;
  role: MediaRole;
  displayName?: string;
  ttlSeconds: number;
}

/** Credencial corta, limitada a una sala y una función. Solo se firma en el servidor. */
export async function issueMediaToken(i: IssueTokenInput): Promise<string> {
  const ttl = Math.max(60, Math.min(i.ttlSeconds, 3600));
  const at = new AccessToken(i.apiKey, i.apiSecret, {
    identity: i.identity,
    name: i.displayName,
    ttl,
    metadata: JSON.stringify({ role: i.role }),
  });
  at.addGrant(grantFor(i.role, i.room));
  return at.toJwt();
}
