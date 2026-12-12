# Reporte etapa 6: activación comercial (modo demo) y estado general

## Qué hay
- **Versiones de plan** (`/admin/planes`): cada cambio crea una versión nueva e inactiva; al activarla, quienes ya pagaron conservan su versión. Un plan con **importe real no se activa** sin los cobros reales autorizados.
- **Políticas** (`/legal`): términos, cancelaciones y reembolsos, privacidad y reglas. Hoy son **borradores pendientes de revisión legal** y se muestran así. Publicar una exige la evidencia de revisión legal verificada; cada aceptación guarda la versión.
- **Checkout**: pide aceptar términos y reembolsos; con un plan real, la base lo exige.
- **Aviso de lanzamiento**: si no hay plan a la venta, `/suscripcion` ofrece «Avisarme del lanzamiento» en lugar de vender acceso a eventos inexistentes.
- **Franjas de comunidad**: horarios fijos (miércoles 21 h, sábado 19 h) en el inicio y en la búsqueda.
- **Lista de lanzamiento** (`/admin/lanzamiento`): controles automáticos (políticas, jurados, moderación, campeonato real, franjas, evidencias) y de entorno (base gestionada, Mercado Pago en producción, medios con claves propias, entorno de producción), evidencias manuales con nota, y el interruptor de **cobros reales**, que solo puede ejecutar el servidor con todo verificado y la frase de confirmación. En la demo queda bloqueado.

## Pruebas
- `tests/db/etapa6.test.ts`: 7 pruebas. Suite completa: 137/137.
- Recorrido `recorrido-etapa6.mjs`: 7/7. Recorrido de etapa 2 actualizado (casilla de políticas y límite de torneos) y en verde.

## Estado general frente a los criterios de aceptación (sección 18)
| # | Criterio | Estado |
|---|---|---|
| 1–5, 7 | Emparejamiento, agenda, enlace, espectador, reconexión | Implementado y verificado en demo |
| 6 | Dos celulares en redes distintas | **Pendiente**: requiere dispositivos reales y medios gestionados |
| 8–10 | Pagos y derechos | Verificado con simulador firmado; **pendiente** con Mercado Pago de prueba real |
| 11–16 | Cupos, llave, votos, jurados, resultados, scouts, permisos | Implementado y verificado |
| 17 | Uso móvil y teclado | Verificado en emulación móvil; falta prueba en equipos reales |

**No está listo para producción.** Falta: validar medios y pagos reales, revisión legal de las políticas, datos fiscales, soporte y prueba de restauración. Todo eso figura en la lista de lanzamiento.
