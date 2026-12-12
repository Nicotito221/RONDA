# RONDA

Plataforma de batallas de freestyle: rivales de tu nivel, público real y campeonatos con membresía.
Este repositorio contiene las **etapas 1 a 6** del plan (base, cuentas y agenda, batalla casual, campeonato, talento y operación, activación comercial) como **demo local**. Los cobros reales están bloqueados hasta completar la lista de lanzamiento.

> Todo el contenido de la demo es de prueba: cuentas `*.demo.ronda.test`, importe simbólico marcado
> como «importe de prueba» y pagos simulados. Nada se cobra ni se envía a terceros.

## Levantar la demo (sin Docker, sin cuentas externas)

Requisitos: **Node 22 o superior**. Nada más.

```bash
npm install
npm run dev          # http://localhost:3000
```

La base de datos es Postgres embebido ([PGlite](https://pglite.dev)) dentro del propio proceso de Node:
se crea sola en `.ronda-demo/pgdata` con las mismas migraciones y políticas RLS que usará Supabase.
Para empezar de cero: `npm run demo:reset`.

Entrá en `/ingresar` y elegí una cuenta de prueba. Para simular a dos personas abrí una ventana
privada (u otro navegador) y elegí otra cuenta.

### Audio y video (opcional)

La sala de prueba necesita el servidor de medios LiveKit. En **otra terminal**:

```bash
npm run medios       # ws://localhost:7880, Ctrl+C para detenerlo
```

La primera vez descarga el ejecutable oficial de LiveKit desde GitHub (unos 20 MB), verifica su
SHA-256 y lo guarda en `.ronda-demo/bin`. No usa Docker ni queda corriendo en segundo plano.
En macOS instalalo con `brew install livekit`.

Probá así: con MC_Luna creá una sala en **Sala**, copiá el enlace, abrilo en la ventana privada con
Tano_Flow y tocá «Unirme como rival». Abrí el mismo enlace en una tercera ventana sin ingresar para verla
como público. Usá auriculares.

> Los celulares exigen HTTPS para usar cámara y micrófono (salvo en `localhost`). La prueba con
> dos celulares en redes distintas requiere publicar la app con HTTPS; ver [docs/medios.md](docs/medios.md).

### Membresía con pagos simulados

En **Cuenta → Ver estado de RONDA Competidor** tocá «Suscribirme». En lugar de Mercado Pago se abre un
**checkout simulado** que manda notificaciones firmadas al mismo webhook que usará la integración real.
Desde ahí podés probar renovaciones, renovaciones fallidas, reembolsos, contracargos y notificaciones duplicadas.

## Pruebas

```bash
npm test             # unitarias: reglas de dominio, firma de webhooks, permisos de LiveKit
npm run test:db      # integración sobre Postgres embebido: RLS, pagos, idempotencia, concurrencia
npm run typecheck
```

Recorrido de punta a punta con tres sesiones (dos competidores y público) y pagos simulados.
Necesita la app y `npm run medios` corriendo, y Playwright instalado aparte
(`npm i -D playwright && npx playwright install chromium`):

```bash
node tests/e2e/recorrido-demo.mjs http://localhost:3000 capturas/
```

Un recorrido por etapa (`tests/e2e/recorrido-etapa2.mjs` … `recorrido-etapa6.mjs`). Cada uno necesita una base de demo nueva:
`RONDA_DEMO_DATA_DIR=/tmp/ronda-N npm start` y luego `node tests/e2e/recorrido-etapaN.mjs http://localhost:3000 capturas/`.

## Pasar a servicios reales

Copiá `.env.example` a `.env.local` y completá las variables. Cada pieza se cambia por separado:

| Pieza | Demo (por defecto) | Real |
|---|---|---|
| Base y cuentas | `RONDA_BACKEND=demo` (PGlite) | `RONDA_BACKEND=supabase` + claves; aplicar `supabase/migrations` y `supabase/seed.sql` |
| Pagos | `PAYMENTS_PROVIDER=demo` (simulador) | `PAYMENTS_PROVIDER=mercadopago` + credenciales **de prueba** |
| Medios | `livekit-server --dev` local | URL y claves de LiveKit Cloud o servidor propio |

## Documentación

- [Arquitectura, estados y modelo de datos](docs/arquitectura.md)
- [Pagos, suscripción y derechos](docs/pagos.md)
- [Audio y video: diseño y protocolo de prueba real](docs/medios.md)
- [Reporte de la etapa 1: implementado, verificado y pendiente](docs/reporte-etapa-1.md)
- [Reporte de la etapa 2: perfil, rivales, /b/<id>, agenda y campeonatos](docs/reporte-etapa-2.md)
- [Reporte de las etapas 3 y 4: batalla casual y campeonato completo](docs/reporte-etapas-3-4.md)
- [Reporte de la etapa 5: talento y operación del piloto](docs/reporte-etapa-5.md)
- [Reporte de la etapa 6: activación comercial y estado general](docs/reporte-etapa-6.md)
