# Reporte etapa 5: talento y operación del piloto

Demo local (PGlite, sin Docker, sin cuentas externas).

## Qué hay
- **Verificación profesional** (`/verificacion`): solicitud con rol, organización, enlaces y motivo. Solo una revisión humana en `/moderacion` otorga el rol de profesional; nunca un selector o una insignia automática.
- **Búsqueda de talento** (`/talento`): filtros por estilo, país, nivel y victorias oficiales. Listas privadas. Nunca muestra datos de contacto. No lista personal ni profesionales.
- **Propuestas** (`/propuestas`): borrador → envío explícito (máx. 5 por 24 h) → aceptar o rechazar. El correo se comparte solo si la persona marca la casilla. Retirar y descartar.
- **Reportes**: desde el perfil público y desde la página de cada batalla. La persona reportada no ve quién reportó. Máx. 10 por día.
- **Moderación** (`/moderacion`): cola de reportes con historial de la persona, decisiones (descartar, advertencia, suspensión por días) con motivo obligatorio, suspensión de batallas en vivo y auditoría de acciones.
- **Suspensión efectiva**: una cuenta suspendida no puede buscar rival, desafiar, votar, inscribirse ni enviar propuestas (se controla en la base).
- **Operación** (`/admin/operacion`): embudo, negocio, comunidad, costos estimados con tarifas editables y alertas (batallas en vivo, minutos vistos, avisos de pago con error, evaluaciones atrasadas, reportes, impugnaciones).

## Pruebas
- `tests/db/etapa5.test.ts`: 8 pruebas de base (verificación, privacidad de contacto, límites, suspensión, permisos).
- Suite completa: 130/130.
- Recorrido `tests/e2e/recorrido-etapa5.mjs`: 9/9 en base nueva. Capturas en `docs/capturas/etapa5/`.

## Pendiente fuera de la demo
- Validación en teléfonos reales (Android y iPhone) con LiveKit real: no se puede hacer desde este entorno.
- Las tarifas de costos son estimaciones de ejemplo; hay que cargar precios reales de cada proveedor.
