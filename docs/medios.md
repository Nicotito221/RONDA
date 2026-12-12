# Audio y video

## Diseño

- **Servicio:** LiveKit (SFU WebRTC). En la demo, `livekit-server --dev` local; luego LiveKit Cloud o servidor propio.
- **Credenciales:** el navegador pide `/api/medios/credencial`. La base de datos (`media_request_access`) decide la función:
  competidor si participa, espectador si la sala es pública. El servidor firma un token de **10 minutos** (máximo 1 hora) para **una sala**,
  con permisos **explícitos** (`src/lib/media/grants.ts`):
  - competidor: publica solo `microphone` y `camera`, se suscribe, sin datos ni administración;
  - espectador: `canPublish: false`, `canPublishData: false`, solo recibe.
- **Mezcla voz + beat** (`src/components/media/audio-mix.ts`): el MC escucha el beat en su dispositivo (sin latencia de red) y **no** su propia voz.
  Se publica **una sola pista** con voz + beat, así rival y público no reciben el beat duplicado. Sin DTX (cortaría el beat), con redundancia (RED) y preset de música.
- **Beat:** sintético, generado en el navegador. No usa grabaciones de terceros.
- **Reconexión:** LiveKit reconecta solo a la misma sala; si se corta, «Reconectar» pide otra credencial para **la misma** sala. Recargar no crea otra batalla.
- **Salida:** «Salir» y cambiar de página detienen cámara y micrófono.
- **Grabación:** no hay. Ningún token tiene permiso de grabación.

## Verificado en esta etapa (navegadores Chromium con dispositivos falsos)

Recorrido `tests/e2e/recorrido-demo.mjs`, con tres sesiones independientes contra LiveKit 1.14.0 local:
dos competidores se ven y se reciben, el público sin cuenta recibe a ambos, LiveKit reporta que el espectador
no tiene permiso de publicar ni pistas, cada competidor publica exactamente una pista `mezcla-voz-beat`,
recargar vuelve a la misma sala y salir la libera.

Esto **no** prueba calidad acústica, eco ni latencia reales.

## Protocolo de prueba real (pendiente: criterio de aceptación 6)

Requiere publicar la app con HTTPS (los celulares solo dan cámara y micrófono en HTTPS) y un LiveKit accesible
desde internet (LiveKit Cloud de prueba, o un túnel). Con eso:

1. Dos celulares en **redes distintas** (Wi-Fi y datos móviles), con auriculares.
2. Crear una sala pública, unir al rival y abrir el enlace en una tercera pantalla como público.
3. Cada MC tira el beat y rapea 30 s por turno, cuatro turnos.
4. Anotar en cada turno: inteligibilidad de voz (1-5), beat audible sin duplicar (sí/no), retorno de la propia voz (sí/no),
   RTT, jitter y pérdida que muestra la sala, cortes.
5. Cortar la red de un celular 10 s y verificar que vuelve a la misma sala.
6. Repetir sin auriculares para documentar el eco.

Límites esperados: la sincronía acústica entre redes no está garantizada; el reloj del servidor ordena turnos pero no elimina el retraso de red.
