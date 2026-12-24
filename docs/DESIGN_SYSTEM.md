# Design System — Umami

Umami blends a quiet Japanese travel journal with a tactile modern food concierge.

## Palette & Tokens (`src/index.css`)
Implemented with `:root { color-scheme: light dark; }` and `light-dark()` tokens (with `@media (prefers-color-scheme: dark)` fallback and explicit `html[data-theme="light"|"dark"]` override support):

| Role | Light (Washi Ivory) | Dark (Sumi Moss) |
|------|---------------------|------------------|
| Canvas | `#F7F4EE` | `#121614` |
| Surface | `#FCFBF8` | `#1A201D` |
| Elevated Surface | `#FFFFFF` | `#222925` |
| Primary Ink | `#232724` (Charcoal) | `#F0ECE4` (Warm Paper) |
| Secondary Ink | `#555D57` | `#B2BBB3` |
| Border | `#D9D2C5` (hairline 1px) | `#323C36` |
| Strong Control Border | `#7E867E` (≥3:1) | `#6F7E74` (≥3:1) |
| Primary Accent (Forest) | `#284638` | `#7DA88F` |
| Soft Sage | `#DCE5DC` | `#25342B` |
| Secondary Accent (Terracotta) | `#B5583B` | `#DF8060` |
| Warning / Caution | `#9A5A1A` | `#E8A85A` |
| Hard Restriction Alert | `#9E2A2B` | `#EC7D7E` |

- Text maintains **≥ 4.5:1** contrast; form control borders, active indicators, and focus rings maintain **≥ 3:1** contrast.
- Color is never used alone to convey safety, allergens, or ratings — always paired with iconography and explicit labels.
- `@media (forced-colors: active)` restores system colors for borders, focus rings, and badges.

## Typography
- Display / Editorial headings: `Shippori Mincho`, `Noto Serif JP`, Georgia, serif.
- Body / UI: `Plus Jakarta Sans`, `Noto Sans JP`, system-ui, sans-serif.
- Minimum readable sizing with `tabular-nums` for prices, match scores, token usage, and ratings.

## Shapes, Elevation & Motion
- Radii: `12px` cards, `10px` inputs/buttons, `9999px` only for compact toggles/icon buttons.
- Shadows: minimal hairline borders over heavy drop shadows; soft elevation only on the centered `Scan` navigation button and modal dialogs.
- Layout: `min-h-dvh`, mobile-first single column centered gracefully on wider viewports (`max-w-lg` app shell with subtle framing on desktop).
- Overlays: native `<dialog>` via `showModal()` with `overscroll-behavior: contain`, `closedby="any"` (plus pointer fallback), and `dialog[open]`-scoped display styling.

## Anti-Patterns Avoided
- No purple/violet dark mode, no neon gradients, no cluttered bento dashboards, no decorative pulsing pills, no oversized card walls, no unnecessary animations.
