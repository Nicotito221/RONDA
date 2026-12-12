# Arquitectura (etapa 1)

## Decisiones

| Decisión | Motivo |
|---|---|
| Next.js 16 + React 19 + TypeScript 5.9, versiones fijadas en `package.json` | Web adaptable y PWA con un solo código; rutas de servidor para lógica sensible. |
| Supabase (Auth + Postgres + RLS) como destino; **PGlite** para la demo local | La demo corre sin Docker ni cuentas. PGlite ejecuta *las mismas* migraciones y la RLS se prueba con los mismos roles (`anon`, `authenticated`, `service_role`) y claims que usa Supabase. |
| Lógica sensible en **funciones SQL** (`security definer`, `search_path = ''`) | Reservas, accesos a medios y cobros son transaccionales y no dependen del cliente. La app solo llama RPCs. |
| LiveKit para audio/video, credenciales cortas con permisos explícitos | Ver [medios.md](medios.md). |
| Mercado Pago Suscripciones detrás de un adaptador | El dominio usa estados propios; ver [pagos.md](pagos.md). |
| Sin cachés ni colas extra | Se agregan cuando un requisito concreto lo pida (p. ej. vencimientos en la etapa 2). |

## Componentes

```
src/lib/domain/      Reglas puras y máquinas de estados (sin I/O, 100 % probadas)
  battle.ts          Estados de batalla + reloj de turnos autoritativo
  schedule.ts        Propuestas versionadas, vencimientos, solapes, zonas IANA
  matchmaking.ts     Compatibilidad y elección aleatoria (sin entrada de suscripción)
  tournament.ts      Estados, sorteo con semilla publicada, avance único en la llave
  billing.ts         Suscripción, pagos, cobertura y regla de inscripción
src/lib/db/          Acceso a datos: Db.rpc() sobre PGlite (demo) o Supabase
src/lib/payments/    Adaptador de pagos, procesador idempotente y simulador
src/lib/media/       Permisos y firma de credenciales LiveKit
src/lib/server/      Sesión (demo o Supabase), selección de proveedores
src/app/             Pantallas y rutas (webhook, credencial de medios, salud)
supabase/migrations  Esquema, RLS, privilegios y funciones
db/demo/             Compatibilidad Supabase para PGlite + cuentas y simulador de la demo
```

## Estados

Cada dominio tiene su propia máquina (`src/lib/domain/*`); ningún campo mezcla significados.

- **Batalla:** `rival_confirmado → (preparacion_inmediata | programacion_pendiente → programada → check_in → preparacion) → cuenta_regresiva → en_curso → evaluacion → finalizada`, con `cancelada`, `suspendida` y `sin_resultado`. La conexión de cada persona es otro estado (`desconectado | conectando | conectado | reconectando`).
- **Propuesta de horario:** `pendiente → aceptada | rechazada | reemplazada | vencida | retirada`. Confirma solo cuando ambos aceptan la misma versión; vence a las 24 h o al inicio, lo que ocurra primero.
- **Búsqueda:** `buscando → reservada → confirmada`, con `vencida`, `cancelada` y `liberar` (vuelve a buscar).
- **Campeonato:** `borrador → publicado → inscripcion_abierta → inscripcion_cerrada → en_curso → finalizado`, o `cancelado`.
- **Suscripción:** `pendiente → autorizada → (pausada) → cancelacion_programada → finalizada`. **Pago:** `pendiente → rechazado | cancelado | aprobado → reembolsado → contracargo` (rangos: un evento tardío no retrocede).

El reloj de turnos es una función pura del inicio persistido y la hora del servidor (`turnClock`): recargar o reconectar recalcula lo mismo.

## Modelo de datos (etapa 1)

| Tabla | Uso | Cliente puede |
|---|---|---|
| `profiles` | Perfil público | leer todos; editar `alias, country, time_zone, bio` propios |
| `profile_private` | Contacto, nacimiento | leer/editar solo el propio |
| `user_roles` | jurado, scout, moderador, administrador | leer los propios; nunca escribir |
| `competitive_ratings` | Puntos y nivel | leer; nunca escribir |
| `battles`, `battle_participants` | Batallas (en esta etapa, salas de prueba) | leer públicas o propias |
| `battle_transitions` | Auditoría de estados | leer si participa |
| `media_access_grants` | Credenciales de medios emitidas | nada |
| `plans` | Plan versionado (`is_test`) | leer el activo |
| `subscriptions`, `payments` | Facturación | leer las propias; nunca escribir |
| `payment_provider_events` | Eventos crudos del proveedor | nada |
| `billing_audit` | Cambios de suscripción y pagos | nada |

Restricciones clave: `unique (provider, provider_payment_id)`, `unique (provider, event_key)`, una suscripción abierta por persona (índice parcial), `primary key (battle_id, slot)` y `unique (battle_id, user_id)`, zona horaria validada contra `pg_timezone_names`.
Las tablas de votos, jurados, inscripciones, llaves y agenda se agregan en las etapas que las usan (sin tablas decorativas).

## Contratos de comandos (etapa 1)

| Comando (RPC) | Quién | Precondiciones | Idempotencia | Errores |
|---|---|---|---|---|
| `lab_create_media_test(p_visibility)` | autenticado | — | crea una sala nueva por llamada | `no_autenticado` |
| `lab_join_media_test(p_public_id)` | autenticado | sala de prueba abierta, lugar 2 libre | repetir devuelve `ya_estaba` | `sala_no_encontrada`, `sala_cerrada`, `sala_completa` |
| `media_request_access(p_public_id)` | anónimo o autenticado | sala abierta; competidor si participa; público si es pública | registra cada emisión | `no_encontrada`, `sala_cerrada`, `privada` |
| `billing_begin_checkout(p_plan_code, p_provider)` | autenticado | plan activo, sin suscripción autorizada | reutiliza la pendiente | `plan_no_disponible`, `ya_suscripto` |
| `billing_request_cancel()` | autenticado | suscripción autorizada o pausada | conserva la primera fecha | `sin_suscripcion_activa` |
| `billing_record_event(...)` | servicio | — | una fila por `(provider, event_key)`; repetidos suman `attempts` | — |
| `billing_apply_subscription_snapshot(...)` | servicio | referencia y pagador coinciden | ignora eventos más viejos y transiciones inválidas | `referencia_no_coincide`, `pagador_no_coincide`, `evento_desactualizado`, `transicion_invalida` |
| `billing_apply_payment_snapshot(...)` | servicio | importe y moneda iguales al plan | un pago por id del proveedor; el estado solo avanza | `importe_o_moneda_no_coincide`, `estado_no_avanza`, `pago_de_otra_suscripcion` |

Los comandos de búsqueda, agenda, check-in, voto, evaluación e inscripción se definen con el mismo formato en las etapas 2 a 4; sus reglas ya están implementadas y probadas en `src/lib/domain`.
