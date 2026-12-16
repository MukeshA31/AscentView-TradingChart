# AscentView Design System (`DESIGN.md`)

AscentView is built on a **dark-first, tactile frosted-glass & depth-layered** design language engineered for high-frequency financial charting. Floating workstation chrome, capsule pill clusters, subtle specular rim highlights, and restrained lime/semantic accents frame an unobstructed, crisp HTML5 Canvas 2D price viewport.

Source tokens and utility primitives live in:
- [`apps/web/src/styles/design-tokens.scss`](apps/web/src/styles/design-tokens.scss)
- [`apps/web/src/styles/tactile-glass.scss`](apps/web/src/styles/tactile-glass.scss)
- [`apps/web/src/styles.scss`](apps/web/src/styles.scss)

---

## 1. Visual Philosophy & Depth Architecture

1. **Layered Obsidian & Frosted Glass**: Panels never sit as flat neon cards; instead they layer over `--bg-workspace` (`#0b0d13`) using translucent fills (`--glass-surface-base`, `--glass-surface-panel`, `--glass-surface-elevated`) paired with `backdrop-filter: var(--blur-panel)` (`blur(14px)`).
2. **Specular Top-Edge Rim Highlights**: Surfaces catch overhead ambient light via 1px top inset borders (`--rim-highlight: inset 0 1px 0 0 rgba(255, 255, 255, 0.14)`), producing tactile physical separation without heavy drop-shadow clutter.
3. **Unobstructed Chart Canvas**: The primary HTML5 Canvas viewport renders crisp 1:1 gridlines, price bars, volume histograms, and overlays (`#131722` canvas backdrop, `--border-subtle` pane edge) with zero frosted blur over price data.
4. **Root-Level Overlay Mounting**: Fixed overlays and modals (`PlanModalComponent`, `UserProfileModalComponent`) mount at the root `.workstation-shell` (`app.component.ts`), never inside elements with `backdrop-filter` or CSS transforms (avoiding containing-block clipping).

---

## 2. Color System & Tokens

### Dark Theme (Default)

| Category | Token | Value | Usage |
| --- | --- | --- | --- |
| **Workspace** | `--bg-workspace` | `#0b0d13` | Deepest shell backdrop |
| **Primary Surface** | `--bg-primary` | `#0f121a` | Workstation frame & chart wrapper |
| **Secondary / Tertiary** | `--bg-secondary` / `--bg-tertiary` | `#141824` / `#1b2130` | Solid fallback panels & raised inputs |
| **Active Fill** | `--bg-active` | `#242c40` | Selected row baseline |
| **Glass Base / Panel** | `--glass-surface-base` / `--glass-surface-panel` | `rgba(15, 18, 26, 0.75)` / `rgba(20, 24, 36, 0.82)` | Headers, docks, status bar |
| **Glass Elevated** | `--glass-surface-elevated` | `rgba(27, 33, 48, 0.86)` | Popovers, modals, drawers |
| **Glass Pill States** | `--glass-surface-pill` / `-hover` / `-active` | `rgba(255,255,255,0.05)` / `0.09` / `0.15` | Segmented timeframe & console pills |
| **Borders** | `--border-subtle` / `-primary` / `-elevated` | `rgba(255,255,255,0.06)` / `0.10` / `0.16` | Structural dividers & card rims |
| **Text Hierarchy** | `--text-primary` / `-secondary` / `-muted` | `#f1f5f9` / `#94a3b8` / `#64748b` | Titles, labels, metadata |

### Light Theme (`[data-theme="light"]`)

- Surfaces shift to cool slate glass: `--bg-workspace: #eef2f6`, `--bg-primary: #f8fafc`, `--glass-surface-panel: rgba(255, 255, 255, 0.85)`, `--border-primary: rgba(0, 0, 0, 0.10)`.
- Text shifts to crisp ink: `--text-primary: #0f172a`, `--text-secondary: #64748b`, `--text-muted: #94a3b8`, `--text-accent: #0284c7`.

### Semantic & Market Accents

| Token | Value | Role |
| --- | --- | --- |
| `--accent-lime` | `#a3e635` | Primary tactile highlight, `Save` CTA, active tool/tab indicator, Plan modal badges |
| `--accent-lime-surface` | `rgba(163, 230, 53, 0.14)` | Active left/right dock tile wash |
| `--ascent-brand` | `#3b82f6` | Secondary brand & selection highlights |
| `--color-bull` / `--color-bear` | `#10b981` / `#f43f5e` | UI positive/negative pills & breadth indicators |
| Chart Canvas Bull / Bear (Light) | `#00A878` (border/wick `#007A57`) / `#E5303F` (border/wick `#B01E2B`) | High-contrast candlestick fill, 1px border & wick (`THEME_LIST` light) |
| Chart Canvas Bull / Bear (Dark) | `#1FD198` (border `#0FA374`) / `#FF5364` (border `#C93242`) | High-contrast candlestick fill, 1px border & wick (`THEME_LIST` dark) |
| `--accent-sage` / `--accent-sky` / `--accent-coral` / `--accent-amber` | `#86efac` / `#7dd3fc` / `#fb7185` / `#fde047` | Muted semantic card & badge surfaces (`55%` tinted glass backgrounds) |

---

## 3. Typography & Layout Geometry

- **UI Sans**: `--font-family`: `-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif` (default `13px`, `1.4` line-height, antialiased).
- **Financial Numerics / Monospace**: `--font-mono`: `'JetBrains Mono', 'SF Mono', Consolas, 'Liberation Mono', Menlo, monospace` — used on OHLC readouts, price tags, volume counters, plan prices, and the live IST status clock.
- **Workstation Shell Dimensions**:
  - `--header-height`: `46px` (`TopHeaderComponent`)
  - `--dock-left-width`: `50px` (`LeftDockComponent` vector tool rail)
  - `--dock-right-width`: `330px` (`RightDockComponent` drawer beside `44px` icon rail)
  - `--status-bar-height`: `30px` (`BottomPanelComponent` console pill bar)
- **Radii & Blurs**:
  - Radii: `--radius-xs: 4px`, `--radius-sm: 6px`, `--radius-md: 10px`, `--radius-lg: 14px`, `--radius-xl: 18px`, `--radius-pill: 9999px`.
  - Blurs: `--blur-sm: 6px`, `--blur-md: 12px`, `--blur-lg: 20px`, `--blur-panel: blur(14px)`, `--blur-overlay: blur(24px)`.

---

## 4. Core Component Patterns

1. **Floating Pill Clusters (`.pill-cluster` & `.pill-item`)**: Used for top-header timeframe switches, chart type selectors, bottom console tabs (`Market Screener`, `Strategy Tester`, `Trading Notes`, `Paper Trading Terminal`), and chart bottom navigation/scale bars (`Reg`, `%`, `log`, `Auto`, `🔒`).
2. **Vector Monochrome Tool Rails**: `LeftDockComponent` and `RightDockComponent` use unified stroke-based SVG icons (`16x16`) grouped inside subtle bordered clusters (`.tool-cluster`, `.action-cluster`), eliminating multi-colored OS emojis in chrome rails.
3. **Tinted Glass Summary Cards (`.tactile-card`)**: Used in `MarketOverviewDockComponent` with semantic glass washes (emerald wash for `Top Gainers`, coral wash for `Top Losers`, obsidian glass for `Benchmarks` and `Market Breadth`) and top rim light catches.
4. **Modals & Elevation (`.glass-panel-elevated`)**: Centered backdrops (`z-index: 9999`, `rgba(8, 11, 18, 0.75)` + `--blur-overlay`), fixed header alignment heights (`min-height: 110px` on tier headers), and pill primary CTAs.

---

## 5. Motion, Interaction & Accessibility

- **Responsive Breakpoints**: Header keeps `.right-controls` pinned (`flex-shrink: 0; margin-left: auto`) while collapsing secondary pills/labels cleanly below `1024px` without horizontal overflow.
- **Pointer & Canvas Cursors**: Overlay canvas adapts cursor feedback automatically (`crosshair`, `grab` / `grabbing` for Hand tool, `ns-resize` on price axis, `ew-resize` on time axis) with `touch-action: none` and `user-select: none`.
- **Reduced Transparency & Motion**: `design-tokens.scss` automatically falls back to solid surface variables (`--blur-panel: none; --blur-overlay: none`) under `@media (prefers-reduced-transparency: reduce)` and collapses transitions under `@media (prefers-reduced-motion: reduce)`.
