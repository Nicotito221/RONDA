# Reporte de la etapa 1

Fecha: 12 de diciembre de 2026. Entorno: **demo local** (Node 22, PGlite, LiveKit 1.14.0 `--dev`, pagos simulados).
No hay entorno de pruebas ni de producción configurado. **No está listo para producción.**

## Supuestos

- Demo local sin Docker ni cuentas externas, por pedido del responsable del producto.
- Argentina, español, mayores de 18, un plan mensual «RONDA Competidor» con importe de prueba (100 ARS, `is_test`).
- Límites del plan sembrado: 2 torneos simultáneos y 4 inscripciones por período (a definir antes de vender).
- Formato inicial: 2 rondas × 30 s por competidor.

## Implementado y verificado

| Qué | Evidencia |
|---|---|
| Máquinas de estados de batalla, agenda, búsqueda, campeonato y facturación; reloj de turnos | `npm test` (43 pruebas) |
| Una sola aceptación no confirma; versiones viejas y propuestas vencidas se rechazan; solapes con márgenes; zonas IANA (criterios 2 y 3, regla) | `tests/unit/domain.test.ts` |
| Elección de rival aleatoria entre compatibles, sin ampliar nivel sin aceptación, sin repetir (regla del criterio 1) | idem |
| Sorteo reproducible con semilla; cada resultado avanza una sola vez (criterio 12, regla) | idem |
| Cobertura y regla de inscripción con cupo y límites (criterios 10 y 11, regla) | idem |
| RLS y privilegios: perfil, datos privados, roles, puntos, pagos y eventos protegidos entre cuentas (criterio 16) | `npm run test:db` (23 pruebas) |
| Pago aprobado y confirmado por webhook habilita; retorno del checkout no (criterio 8) | `tests/db/billing.test.ts` y recorrido E2E |
| Notificaciones duplicadas o desordenadas no duplican pagos ni cobertura (criterio 9, pagos) | `tests/db/billing.test.ts` |
| Cancelar conserva el período pagado (criterio 10, cobertura) | idem y recorrido E2E |
| Firma inválida, importe distinto o cuenta receptora distinta se rechazan | idem |
| Espectador gratis sin cuenta, sin permiso de publicar (criterio 5, medios) | `tests/unit/adapters.test.ts`, `tests/db/security.test.ts` y recorrido E2E consultando a LiveKit |
| Dos competidores se conectan y reciben en una sala real de LiveKit local; recargar vuelve a la misma sala (criterio 7, sin reloj aún) | `tests/e2e/recorrido-demo.mjs` (11 verificaciones) |
| Segundo lugar de la sala asignado a una sola persona | `tests/db/security.test.ts` |
| PWA: manifest, íconos, service worker que no cachea API ni medios, página sin conexión | código; no auditado con Lighthouse |

## Limitaciones de la evidencia

- PGlite ejecuta las transacciones en serie: las pruebas de «dos pedidos a la vez» validan las restricciones únicas y la lógica, no la contención real de Postgres con conexiones paralelas. Repetir en Supabase.
- El recorrido E2E usa cámara y micrófono **falsos** de Chromium en una sola máquina: no acredita calidad de audio, eco ni latencia.
- El simulador imita la API de Mercado Pago según su documentación; no reemplaza una prueba con credenciales de prueba reales.
- El backend Supabase (sesión, RPC) está implementado pero **no se ejecutó** contra un proyecto real.

## Pendiente

| Qué | Etapa / bloqueo |
|---|---|
| Prueba con dos celulares en redes distintas (criterio 6) | Necesita HTTPS público y LiveKit accesible; protocolo en [medios.md](medios.md) |
| Mercado Pago con credenciales de prueba reales | Cuenta de Mercado Pago Developers y URL HTTPS para el webhook |
| Supabase real (Auth con email, migraciones aplicadas, pruebas de RLS repetidas) | Proyecto Supabase |
| Búsqueda de rival, agenda, página `/b/<id>`, recordatorios | Etapas 2 y 3 (reglas ya implementadas) |
| Catálogo e inscripción a campeonatos, llaves, jurados, votos | Etapas 2 y 4 |
| Trabajos durables (vencimientos, reintentos, reconciliación programada) | Etapa 2 |
| Límite de uso compartido para credenciales de medios (hoy en memoria) | Antes de exponer públicamente |
| Auditoría de accesibilidad con lector de pantalla y teclado completa | Se aplicaron foco visible, etiquetas, `aria-live`, movimiento reducido y tamaños táctiles; falta verificación manual |
| Costos por minuto publicado/visto y alertas | Etapa 5, con mediciones reales |
| GembAI Engineering Standard | No disponible en este entorno; no se verificó |
