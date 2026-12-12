# Pagos, suscripción y derechos

## Política de derechos (supuestos iniciales editables)

- Un solo plan: **RONDA Competidor**, mensual. Precio, moneda y límites son configuración (`plans`). El plan sembrado es `is_test = true` con importe simbólico: **no es una oferta real**.
- Se separan **plan**, **suscripción**, **pago confirmado** y **derecho de inscripción**.
- Solo un cobro **aprobado** y confirmado por el servidor da cobertura. La vuelta del checkout, una URL de éxito o un dato del navegador no habilitan nada.
- Cada cobro aprobado cubre un período que **se encadena** a la cobertura vigente (sin solaparse ni dejar huecos).
- Cancelar la renovación conserva la cobertura hasta el fin del período pagado.
- Un reembolso o contracargo revoca la cobertura de ese cobro. No borra resultados ni expulsa a nadie a mitad de una batalla: los casos de sanción se revisan (etapa 5).
- Inscripción (etapa 2/4, regla ya implementada en `canConfirmRegistration`): se verifica cobertura al confirmar contra la fecha de inicio vigente; una plaza confirmada es un derecho de **ese** campeonato hasta su final, aunque la membresía venza después.

## Flujo

1. `billing_begin_checkout` crea (o reutiliza) la suscripción `pendiente` del usuario.
2. El servidor crea el `preapproval` en Mercado Pago con `external_reference = id interno` y clave de idempotencia `ronda-sub-<id>`.
3. La persona paga en el checkout del proveedor (en la demo, el simulador).
4. Mercado Pago notifica al webhook `/api/pagos/webhook/mercadopago`:
   - se valida la firma `x-signature` (HMAC-SHA256 del manifest `id:…;request-id:…;ts:…;`); firma inválida → 401 y no se persiste nada;
   - se persiste el evento (uno por clave: el id de la notificación);
   - **se consulta el recurso al proveedor** (nunca se confía en el cuerpo);
   - se verifican cuenta receptora, referencia, pagador, importe y moneda;
   - se aplica en la base con guardas de orden temporal y de rango de estados.
5. La interfaz lee siempre `my_billing_summary()`.

Temas: `subscription_preapproval` → `GET /preapproval/{id}`; `subscription_authorized_payment` → `GET /authorized_payments/{id}`. El tema `payment` se registra y se marca `ignorado` (conciliación manual) hasta validar con credenciales de prueba cómo se vincula con la suscripción.

## Traducción de estados

| Mercado Pago | RONDA |
|---|---|
| preapproval `pending` / `authorized` / `paused` / `cancelled` | `pendiente` / `autorizada` / `pausada` / `cancelacion_programada` |
| pago `approved` | `aprobado` |
| pago `rejected` (con reintento `recycling`) | `pendiente` |
| pago `rejected` (sin reintento) / `cancelled` | `rechazado` / `cancelado` |
| pago `refunded` / `charged_back` | `reembolsado` / `contracargo` |
| desconocido | el estado más conservador (`pendiente`): nunca otorga beneficios |

## Reconciliación e incidentes

- Eventos en `error` (falla transitoria): el webhook respondió 500 y Mercado Pago reintenta; además se pueden reprocesar consultando el recurso, porque aplicar el mismo estado dos veces no tiene efecto.
- Eventos `rechazado` (cuenta, importe o referencia que no coinciden): revisar manualmente en `payment_provider_events.last_error`; **no** se otorgan beneficios.
- Consulta útil: `select status, count(*) from payment_provider_events group by 1;`
- Toda transición queda en `billing_audit` con el evento que la originó.

## Activar Mercado Pago (modo prueba)

1. Crear una aplicación en Mercado Pago Developers y copiar las **credenciales de prueba**.
2. Configurar el webhook con los temas de suscripciones y copiar la clave secreta.
3. Completar `MERCADOPAGO_*` y `PAYMENTS_PROVIDER=mercadopago` en `.env.local`. El webhook necesita una URL pública (HTTPS).
4. Los cobros reales requieren configuración comercial completa, precio definitivo y autorización expresa.

Pendiente de validar con credenciales reales de prueba: forma exacta de `collector_id` en el preapproval, si `ts` del header viene en segundos o milisegundos, y la vinculación de los temas `payment` con la suscripción.
