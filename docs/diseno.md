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
- Navegación: barra flotante redondeada en celular, panel lateral en escritorio; activo en lima translúcido.
- Listas navegables (`.link-row`): ícono en caja, título, detalle y flecha. Estados vacíos (`.empty-state`) con ícono.
- Pestañas: segmentadas en píldora, activa en lima.

Accesibilidad: foco visible en lima, objetivos táctiles de 44 px o más, `prefers-reduced-motion` respetado.
