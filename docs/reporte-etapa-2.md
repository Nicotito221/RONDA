# Reporte de la etapa 2

Fecha: 12 de diciembre de 2026. Entorno: **demo local** (Node 22, PGlite, pagos simulados). Sin Docker ni cuentas externas.
**No está listo para producción.**

## Implementado y verificado

| Qué | Evidencia |
|---|---|
| Perfil inicial obligatorio para competir: alias, país, zona horaria, experiencia, intereses, +18 y reglas (versión `2026-12`) | `tests/db/etapa2.test.ts`, recorrido E2E |
| Rivales: búsqueda por alias, bloqueo, desafío (uno pendiente por par), aceptar, rechazar, retirar | idem |
| Encuentro `/b/<id>`: «Batallar ahora» / «Programar batalla»; arranca solo si los dos eligen lo mismo; no dos batallas en vivo a la vez | idem |
| Agenda: propuestas versionadas, contrapropuesta, vencen a las 24 h o al llegar el horario, se confirma solo con la misma versión aceptada por ambos, solapes con 10 min antes y después | idem |
| Cuenta regresiva con desfase de reloj del servidor; hora en la zona de cada persona; sala abre 10 min antes | idem, `tests/unit/time-ics.test.ts` |
| Compartir: enlace, WhatsApp, Web Share, calendario `.ics` (con SEQUENCE y cancelación), vista previa 1200×630 y cartel 1080×1920 | recorrido E2E (descarga y verifica las tres) |
| Asistencia «Voy a estar» (no cuenta como espectador conectado); cancelación con motivo visible | idem |
| Inicio: batallas públicas en vivo y próximas reales (nunca de relleno), campeonatos abiertos y pendientes | recorrido E2E |
| Campeonatos: catálogo con filtros, detalle con cupos, fechas, reglas e inscriptos; elegibilidad (perfil, nivel, cobertura hasta el inicio, límite del plan); inscripción atómica; lista de espera con promoción al retirarse alguien | `tests/db/etapa2.test.ts`, recorrido E2E |
| Admin de campeonatos (solo rol administrador; 404 para el resto): crear borrador y transiciones con cupo mínimo y motivo de cancelación | idem |

Pruebas: `npm test` + `npm run test:db` = 97 en verde. Recorrido: `node tests/e2e/recorrido-etapa2.mjs http://localhost:3000 capturas`
(con base de demo nueva) = 8/8. Capturas en `docs/capturas/etapa2/`.

## Pendiente (etapas siguientes)

- Búsqueda aleatoria por nivel y batalla completa con reloj de turnos y votación (etapa 3).
- Llaves, sorteo, jurados y resultados de campeonatos (etapa 4).
- Notificaciones (correo/push) de desafíos, propuestas y recordatorios: hoy solo se ven dentro de la app.
- Moderación y reportes más allá del bloqueo.
