# Componentes tomados de librerías gratuitas

Todos adaptados a mano a la paleta y al sistema «Pista» (CSS propio, sin Tailwind ni dependencias nuevas).
Solo se usó material con licencia que permite usarlo en proyectos comerciales.

| Dónde | Componente de origen | Licencia | Qué se cambió |
|---|---|---|---|
| Barra superior, Ctrl/⌘ K (`src/components/shell/CommandMenu.tsx`) | shadcn/ui «Command» (github.com/shadcn-ui/ui) | MIT | `<dialog>` nativo en vez de Radix + cmdk; búsqueda sin acentos; atajo a buscar artistas |
| Tarjetas con enlace (`src/components/fx/Spotlight.tsx`, CSS §22) | Magic UI «Magic Card», modo gradient (github.com/magicuidesign/magicui) | MIT | un solo oyente para todas las tarjetas; luz lima; solo con mouse |
| Cifras de «Hoy en RONDA» (`src/components/fx/NumberTicker.tsx`) | Magic UI «Number Ticker» | MIT | sin `motion`; curva de salida en vez de resorte; quieto con movimiento reducido |
| Batalla destacada del inicio (`.beam`) | Magic UI «Border Beam» | MIT | CSS puro con `offset-path`; lima → rosa; 8 s |
| Pie del sitio (`src/app/layout.tsx`) | HyperUI «Footers» (github.com/markmead/hyperui) | MIT | columnas Competir / Tu espacio / Ayuda; franja inferior |
| Fechas del campeonato | Flowbite «Timeline» (github.com/themesberg/flowbite) | MIT | punto lima en la primera etapa; horarios arriba del nombre |
| Inscriptos del campeonato (`.avatar-group`) | Preline «Avatar group» (github.com/htmlstreamofficial/preline) | MIT (licencia dual MIT / Fair Use) | iniciales en rosa, azul y lima |
| Buscando rival (`src/components/battle/SearchPulse.tsx`) | Uiverse.io, loader de adamgiebl «thin-lionfish-5» (github.com/uiverse-io/galaxy) | MIT | colores de la marca; sin sombra |

## Qué quedó afuera y por qué

- **Tailwind Plus (ex Tailwind UI)**: su licencia exige comprarla incluso para usar los ejemplos que se ven gratis.
- **21st.dev**: reúne componentes de muchos autores, cada uno con su propia licencia; no se tomó nada sin verificar al autor.
- **Aceternity UI**: no publica su código en un repositorio con licencia abierta. Su efecto de luz que sigue al mouse se cubrió con «Magic Card» de Magic UI, que sí es MIT.
