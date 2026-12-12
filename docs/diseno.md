# Sistema visual «Esquinas»

Una batalla tiene dos esquinas: **rojo** (MC A) y **azul** (MC B). El resto de la interfaz es
asfalto y tiza, para que el color aparezca solo donde importa: quién batalla, qué está en vivo y qué
necesita tu respuesta. Los tokens viven en `src/app/globals.css`.

## Color

| Token | Hex | Uso |
|---|---|---|
| `--asfalto` | `#15161b` | Fondo |
| `--hormigon` / `--hormigon-2` | `#1e2027` / `#272a33` | Superficies, campos |
| `--linea` | `#343744` | Bordes y separadores |
| `--tiza` | `#eeebe4` | Texto y acción principal (botón lleno) |
| `--gris` | `#9c9eaa` | Texto secundario |
| `--rojo` | `#ff4a3d` | Esquina A, «En vivo», cosas que piden respuesta |
| `--azul` | `#4d7cff` | Esquina B, «Programar batalla» |
| `--ok` / `--aviso` / `--error` | `#46c98b` / `#f2b440` / `#ff6b5e` | Estados |

## Tipografía

- **Big Shoulders** (800–900, eje óptico): títulos, nombres en el cartel, cuenta regresiva. Tono de cartelería callejera.
- **Instrument Sans** (400–650): todo lo demás. Sentence case, sin mayúsculas forzadas.
- Escala: 15 · 16 · 20 · 28 · 44 · 64 px.
- Los carteles generados (`src/lib/poster.tsx`) usan las mismas fuentes desde `src/lib/fonts/`.

## Formas y estructura

- Radios: controles 10 px, contenedores 16 px, cartel del encuentro 22 px.
- Las secciones se separan con aire y una línea superior; solo lo que pide acción (`.card.accent`) se levanta como superficie.
- Botón principal = tiza sobre asfalto. Secundario = contorno. `.btn.pink` (nombre heredado) = azul de «programar».
- `.pill.pink` = en vivo / pide respuesta (rojo con punto). `.pill.lime` = confirmado (verde).
- Pieza protagonista: el cartel `/b/<id>` con las dos esquinas, los avatares con borde de color y la cuenta regresiva.

Accesibilidad: foco visible en tiza, objetivos táctiles de 44 px o más, contraste AA en texto, `prefers-reduced-motion` respetado.
