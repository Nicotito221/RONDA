# Reporte etapas 3 y 4: batalla casual y campeonato completo

Demo local (PGlite, LiveKit `--dev` opcional, sin Docker). Capturas en `docs/capturas/etapa3/` y `docs/capturas/etapa4/`.

## Etapa 3: batalla casual
- **Búsqueda por nivel** (`/buscar`): emparejamiento al azar entre quienes buscan lo mismo (ahora / acordar horario), con bloqueo de concurrencia, opción de ampliar a ±1 nivel, vencimiento a los 10 min y confirmación bilateral en 90 s.
- **Preparación**: check-in, chequeo de cámara, micrófono y auriculares, orden de salida y temática sorteados con un hash publicado.
- **Arena**: reloj de turnos calculado en el servidor a partir de plazos guardados; recargar o reconectarse no lo reinicia.
- **Voto del público**: solo quien miró un mínimo de tiempo, sin competidores, sin duplicados; el resultado casual es «favorito del público» y no cambia la clasificación.
- Pruebas: `tests/db/etapa3.test.ts` (14) y recorrido `recorrido-etapa3.mjs` (8/8).

## Etapa 4: campeonato
- **Sorteo** con semilla pública, llave con byes y ventanas por ronda; la rúbrica se congela al iniciar.
- **Jurados**: asignación con control de conflicto de interés; evaluación por rúbrica (4 criterios, escala 1–10, desempate por técnica); los jurados no votan como público.
- **Resultado oficial** por mayoría de jurados, impugnaciones que frenan el resultado, avance en la llave exactamente una vez, ausencias con avance administrativo, Elo (K 48 provisional / 32) y ranking.
- **Operación**: avance manual con motivo, re-batalla, compensaciones al cancelar.
- Pruebas: `tests/db/etapa4.test.ts` (11) y recorrido `recorrido-etapa4.mjs` (8/8).

## Pendiente
- Batallas reales en dos celulares en redes distintas (criterio 6): requiere dispositivos y un LiveKit gestionado.
