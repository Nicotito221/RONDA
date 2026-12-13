# Sistema visual «Cartel nocturno»

Paleta original de RONDA con superficies en capas y brillos de luz de escenario. Los tokens viven
en `src/app/globals.css`.

## Color

| Token | Hex | Uso |
|---|---|---|
| `--carbon` | `#0d0d0f` | Fondo (con brillos radiales rosa y lima arriba) |
| `--panel` / `--panel-2` / `--panel-3` | `#17171b` / `#212127` / `#2a2a31` | Superficies, campos, botones secundarios |
| `--line` | `#2e2e36` | Bordes |
| `--text` | `#f6f1e7` | Texto |
| `--muted` | `#a9a4ac` | Texto secundario |
| `--lime` | `#c6f432` | Acción principal, ítem activo, confirmado, el «VS» |
| `--pink` | `#ff4fa3` | En vivo, esquina A, lo que pide respuesta |
| `--blue` | `#4fa8ff` | Esquina B |
| `--warn` / `--danger` | `#ffc24b` / `#ff6b6b` | Prueba / avisos, errores |

Cada color tiene su versión translúcida (`--lime-a`, `--pink-a`…) para fondos de etiquetas y avisos.

## Tipografía

- **Big Shoulders** (800–900): títulos, nombres del cartel, cuenta regresiva, logotipo.
- **Instrument Sans** (400–700): texto e interfaz.
- Los carteles generados (`src/lib/poster.tsx`) usan las mismas fuentes desde `src/lib/fonts/`.

## Componentes

- Tarjetas (`.card`): gradiente `#1a1a1f → #151519`, borde blanco 6 %, radio 20 px, sombra suave. `.accent` = borde lima.
- Portada (`.hero`) y cartel del encuentro (`.poster`): radio 26 px con brillos radiales; en el cartel, rosa a la izquierda y azul a la derecha.
- Botones: píldora lima con resplandor; secundario en `--panel-2`; peligro con contorno rojo.
- Navegación: barra flotante redondeada en celular; riel lateral de íconos desde 768 px; desde 1100 px panel lateral completo con marca, «Buscar rival», enlaces secundarios (Ranking, Sala de prueba, Reglas) y la marca de demo. Activo en lima translúcido con barra lima al borde.
- Listas navegables (`.link-row`): ícono en caja, título, detalle y flecha. Estados vacíos (`.empty-state`) con ícono.
- Pestañas: segmentadas en píldora, activa en lima.

Accesibilidad: foco visible en lima, objetivos táctiles de 44 px o más, `prefers-reduced-motion` respetado.

## Alineado con Figma

Archivo: https://www.figma.com/design/DoIBz4wHNi43ScP9llwrMt (Fundamentos, Componentes, Pantallas).
Titulares en Big Shoulders Black en mayúsculas, marca «RONDA» con punto lima, estados: en vivo rosa,
programada azul, abierto lima. Avatares oscuros con anillo del color de su esquina.

## Escritorio (desde 1100 px)

- Contenido hasta 1240 px de ancho, centrado a la derecha del panel lateral.
- Inicio: portada en dos columnas (titular a la izquierda, tarjeta «Hoy en RONDA» con conteos reales y los tres pasos a la derecha); «En vivo» y «Próximas» lado a lado; campeonatos en grilla (`.card-grid`); `.pair` para dos tarjetas parejas.
- Encuentro `/b/<id>`: el cartel queda fijo a la izquierda (`.encounter-stage`) y las acciones a la derecha (`.encounter-body`).
- Detalle en dos columnas con `.detail`, `.detail-main` y `.detail-aside` (campeonato, ranking; `.detail.left` pone el panel a la izquierda, como los filtros de Rivales). En celular los envoltorios no existen (`display: contents`) y el orden lo marcan las clases `.o-1` a `.o-5`.

## Movimiento

- Al entrar a cada pantalla: el titular se revela y los bloques suben en cascada (una sola vez). En el inicio el titular sube línea por línea desde una máscara (700 ms, 80 ms entre líneas) y después llegan el texto y los botones.
- Nada se mueve por hacer scroll (salvo la barra superior que se vuelve sólida) y nada rebota: curvas `--ease` y `--ease-enter`, sin pasarse de la marca.
- Botones: suben 1 px al pasar el puntero y se hunden 1 px (escala 0,985) al apretar. Tarjetas con enlace: suben 2 px. Solo con mouse (`hover: hover`).
- Cambio de pantalla con transición suave (View Transitions de React/Next; si el navegador no la soporta, no pasa nada).
- Cartel del encuentro: los MCs entran desde sus esquinas, el «VS» aparece y late; los brillos se mueven lento; cada dígito de la cuenta regresiva entra al cambiar.
- «En vivo» late; las barras de cupo se llenan; botones y tarjetas responden al tocar o pasar el mouse.
- La barra superior se vuelve sólida al hacer scroll (scroll-driven animations).
- Todo se desactiva con `prefers-reduced-motion`.

## Rediseño 13-dic (ui-ux-pro-max + taste-skill)

Dirección elegida con ui-ux-pro-max para una app de entretenimiento en vivo: modo oscuro con bloques vibrantes, siempre con la paleta original (su paleta y fuentes sugeridas se descartaron).

- Fondo aurora fijo (`body::before`, lima arriba a la izquierda, rosa a la derecha, azul abajo) y una retícula muy tenue arriba. No se mueve.
- Titular de cada pantalla con barra lima debajo. «Ver todos» y similares con flecha que avanza al pasar el mouse.
- Tarjeta de batalla como bloque: borde rosa a la izquierda, azul a la derecha, nombres grandes y «vs» en círculo lima. Campeonatos con franja lima arriba.
- Carga: esqueletos (`PageSkeleton`) en Rivales, Agenda, Ranking, Cuenta y Buscar. No van en pantallas que usan `notFound()`, porque con esqueleto la respuesta sale antes y el 404 llegaría como 200.
- Envío de formularios: el botón que envía muestra un indicador (`aria-busy`) hasta que la pantalla cambia (`SubmitFeedback`).
- Contraste: el texto de ejemplo en campos pasó a `#8b8690` (4,5:1 sobre `--panel-2`).
- Movimiento: tokens `--dur-in` 220 ms, `--dur-out` 140 ms, `--dur-press` 90 ms; cascada de 45 ms entre bloques.

## Rediseño desde cero «Escenario» (13-dic)

Reemplaza a los sistemas anteriores; `globals.css` se reescribió entero (secciones numeradas 1–20).

- **Estructura**: barra superior de vidrio (`.appbar`) con menú en píldora e indicador que se desliza (`src/components/shell/Nav.tsx`, ≥900 px); en celular, menú inferior flotante (`.tabbar`) con el mismo indicador. Ya no existe `BottomNav`.
- **Fuentes**: Big Shoulders (titulares), Geist (texto), Geist Mono (etiquetas y datos).
- **Encabezado de pantalla**: `.page-head` con `.kicker` (punto lima), `h1` y `.lead`; acciones a la derecha en escritorio.
- **Inicio**: titular que sube línea por línea, batalla destacada (cartel), grilla en bloques `.bento` (span-2/3/4/6).
- **Encuentro**: el cartel de la tarjeta se transforma en el cartel de `/b/<id>` (`<ViewTransition name="battle-<id>" share="morph">`). Nombres con tamaño por contenedor (`cqi`).
- **Campeonatos**: `.t-card` en `.card-grid.stagger`; filtros en `.filter-bar`.
- **Agenda**: filas con `.date-chip` (día/mes, borde rosa si te toca responder, azul si está programada).
- **Buscar**: opciones grandes `.choice` (radio oculto, `:has(input:checked)`).
- **Ingresar** (demo): `.auth` en dos columnas en escritorio. **Cuenta**: `.profile-head` con avatar lima y accesos como filas.
- **Movimiento**: pantallas entran con View Transitions (salida 150 ms, entrada 320 ms); tarjetas en cascada de 45 ms (`.stagger`, `.detail-main/aside`); hover sube 2 px; sin rebotes; nada se mueve con el scroll; `prefers-reduced-motion` apaga todo.

## Rediseño 2 «Pista» (13-dic, reemplaza a «Escenario»)

Hecho con las skills, no a ojo. Paleta intacta.

- **taste-skill** (`start.mjs deal --page gaming --trade game`): tipografía Epilogue + JetBrains Mono, titulares 500 en minúscula de oración con tracking −3,5 %/−4,5 %; botones «pill» (primario lima con glifo ›, secundario tonal sin borde, nunca sombra); marca «arc»; radios soft 8/12/20; espacios 4…128. Barra superior opaca con filete y barra lima de 2 px bajo la página actual (sin vidrio ni píldora). Rótulos 13 px/500 sin mayúsculas espaciadas. Un solo botón lleno por vista (las acciones de fila son tonales). Momento repartido por `moments.mjs`: `liquid-type` en la frase del inicio (`src/components/LiquidType.tsx`, portado del kit, MIT). Movimiento solo en tres capas: entrada del encabezado (líneas 700 ms a 80 ms, luego bajada y botones 520 ms), el momento, y hover (botón 1 px, tarjeta 2 px, flecha 3 px, subrayado que se dibuja). Nada entra en cascada ni se mueve con el scroll.
- **ui-ux-pro-max** (`--design-system`, entretenimiento en vivo): estilo «Vibrant & Block-based»: el cartel y la batalla destacada son dos bloques sólidos rosa/azul con el VS lima en la unión; fechas de la agenda como bloques de color. Contraste 4,5:1, objetivos de 44 px, salida de pantalla más rápida que la entrada, continuidad tarjeta → cartel.
- Celular: barra inferior opaca a todo el ancho; `scroll-padding-bottom` para que nada quede tapado por ella.
