# Release D.1 — Unified Design System Specification (`D1-DESIGN-SYSTEM.md`)

**Branch**: `agent/gemini-d1-workspace`
**Scope**: Single coherent financial workstation visual language spanning Dark & Light themes across charting, lower indicators, toolbars, sidebars, Order Flow, Net Drift, Options, JEV, Risk, and Simulator panels.

---

## 1. Color & Semantic Tokens (`src/app/globals.css`, `src/components/terminal/terminal-theme.ts`)

| Semantic Token | Dark (`[data-theme="dark"]`) | Light (`[data-theme="light"]`) | Usage & WCAG AA Role |
| :--- | :--- | :--- | :--- |
| `--bg-canvas` | `#0B0E11` | `#FFFFFF` | Main viewport & chart plot ground (no `#000000`) |
| `--bg-surface` | `#181A20` | `#F5F7FA` | Header, rails, sidebars, bottom drawer |
| `--bg-elevated` | `#1E2329` | `#EDF0F5` | Active tabs, hover pills, popovers |
| `--bg-hover` | `#2B3139` | `#E2E8F0` | Interactive row/button hover fill |
| `--border-subtle` | `#2B3139` | `#E2E8F0` | 1px hairline dividers |
| `--border-strong` | `#363C47` | `#CBD5E1` | Interactive control frames & panel edges |
| `--text-primary` | `#EAECEF` | `#0F172A` | Primary values, prices, active labels (`> 14:1` AA/AAA) |
| `--text-secondary` | `#848E9C` | `#172337` | Secondary captions, timestamps (`>= 5.1:1` dark, `> 12:1` light) |
| `--text-muted` | `#8E98A6` | `#334155` | Axis hints, inactive icons, metadata (`>= 4.6:1` dark, `> 9:1` light) |
| `--text-disabled` | `#5E6673` | `#64748B` | Disabled controls (paired with `opacity-60` / `cursor-not-allowed`) |
| `--bull` / `--bull-soft` | `#0ECB81` / `14%` | `#006344` / `12%` | Longs, positive delta, call walls, `+Γ` (paired with icon/sign) |
| `--bear` / `--bear-soft` | `#F6465D` / `14%` | `#B0163D` / `12%` | Shorts, negative delta, put walls, `−Γ` (paired with icon/sign) |
| `--warning` / `--warning-soft` | `#F0B90B` / `14%` | `#884000` / `12%` | Stale/partial data, attention, POC emphasis (`>= 4.5:1` on light) |
| `--accent` / `--accent-soft` | `#38BDF8` / `14%` | `#114CB2` / `10%` | Active tool selection, Gamma Flip, interactive focus |
| `--focus-ring` | `rgba(56, 189, 248, 0.80)` | `rgba(17, 76, 178, 0.80)` | Keyboard `:focus-visible` 2px outline |

*Constraint*: Never rely on red/green alone. Directional or regime badges always combine color + explicit symbol/wording (`+`, `−`, `▲`, `▼`, `LIVE`, `STALE`, `UNAVAILABLE`).

---

## 2. Typography & Numerical Formatting

- **UI Font**: `Inter` (`--font-terminal-sans`, 14px body default, 13px primary controls, 12px secondary metadata, 11px chart price-axis labels; minimum readable chart micro-tag 10px only where strictly space-bounded).
- **Numerical Font**: `IBM Plex Mono` (`--font-terminal-mono`) + mandatory `.tabular-nums` (`font-variant-numeric: tabular-nums`) on all prices, USD flows, PnL, quantities, IV%, GEX, clocks, and countdowns to guarantee zero horizontal jitter during live updates.
- **Formatting Rules (`formatTerminalPrice`, `formatTerminalUsd`, `formatTerminalPct`, `formatTerminalDelta`)**:
  - BTC price `>= $1,000`: comma-grouped with 1 decimal for quote/entry/OHLC (`$96,912.8`) or 0 decimals on compact axis tags (`$95,050`).
  - USD notional / GEX / Net Drift: signed `+$` / `−$` with compact `K` / `M` / `B` suffix to 2 decimals (`+$183.00K`, `−$12.40M`).
  - Percentages (`IV`, `24h`, `concentration`): explicit sign on deltas (`+1.42%`), 1–2 decimals fixed.
  - Trade/BTC Delta: signed 2 decimals (`+0.45 BTC`).

---

## 3. Spacing, Radii, Controls, Z-Index Scale & Motion

- **Control Heights**: `--ctrl-h-sm: 24px` (chart pills/tabs), `--ctrl-h-md: 32px` (toolbar triggers/inputs), `--ctrl-h-lg: 40px` (mobile touch row / bottom tabs; mobile tap hit area `>= 44px`).
- **Icon Sizing**: `14px` (`size-3.5`) for compact toolbar icons; `16px` (`size-4`) for primary header/rail actions. Strictly Lucide / bespoke chart SVGs (zero emojis).
- **Border Radius**: `--radius-sm: 4px`, `--radius-md: 6px`, `--radius-lg: 8px` (avoid heavy rounded pill bloat and decorative blurs).
- **Z-Index Scale**:
  - `--z-chart: 1` (base Lightweight Charts canvases)
  - `--z-overlay: 10` (profile/heatmap canvases & price lines)
  - `--z-toolbar: 25` (left drawing rail, right analytical rail, status bar)
  - `--z-panel: 35` (docked sidebars & resizable bottom drawer)
  - `--z-floating: 45` (floating `DriftWindow`, object panels)
  - `--z-popover: 60` (Radix dropdowns, tooltips, quick settings)
  - `--z-modal: 80` (settings modals, diagnostics, command palette, mobile bottom sheets)
  - `--z-toast: 90` (`OrderReceiptToast`, confirmation dialogs)
- **Motion**: `--motion-fast: 120ms`, `--motion-ui: 160ms` (`cubic-bezier(0.16, 1, 0.3, 1)`), animating `opacity`/`transform`/color only — never animating layout geometry or infinite loops; honors `@media (prefers-reduced-motion: reduce)`.
- **Density Modes (`[data-density="compact"|"standard"|"detailed"]`)**: Presentation-only tokens scaling `--panel-pad`, `--row-gap`, and panel compactness cleanly without affecting any calculations or sampling.

---

## 4. Label Collision Management Contract (`src/lib/market-structure/label-layout.ts`)

1. Underlying financial reference lines NEVER move from their true price Y coordinate.
2. Priority hierarchy (highest wins anchor slot): `1. Current Market Price` > `2. Active Trade Entry / SL / TP` > `3. Selected Object` > `4. Primary Call/Put Walls & Gamma Flip` > `5. Structural Levels (VAH/VAL/POC/VWAP/PDH/PDL/PWH/PWL)`.
3. Coincident levels within confluence threshold merge into compact expandable confluence labels (e.g. `52,000–52,030 · P1 · VAL · −1σ · PDL`) or displace vertically with minimum `18px` separation and a crisp connector hairline back to true `anchorY`.

---

## 5. Contextual Education Specification (`MetricTooltip.tsx`)

Covers all 18 core metrics (`GEX`, `GAMMA_REGIME`, `IV_WALLS`, `IMPLIED_VOL`, `REALIZED_VOL`, `SKEW`, `OPEN_INTEREST`, `NET_DRIFT`, `CVD`, `DELTA`, `ABSORPTION`, `EXHAUSTION`, `ACCEPTANCE`, `REJECTION`, `LIQUIDITY_HEATMAP`, `TRADE_BUBBLES`, `TAPE_SPEED`, `FOOTPRINT_IMBALANCE`), always stating: **Metric & Units**, **Source**, **Interpretation**, **Key Limitation**, and **Missing-Data Semantics**.

---

## 6. Post-D1.16 Implementation & Visual Audit Sign-Off

- Verified across Dark & Light themes at `1920x1080`, `1600x900`, `1440x900`, `1366x768`, `1280x720`, `1024x768`, `768x1024`, and `390x844` (`docs/ai-coordination/screenshots/d1-final/`, `16/16` screenshots, `0` page errors, `0` visible bounding-box overlaps).
- Preserved WCAG AA dark & light contrast overrides (`globals.css`), tabular numerals, color + symbol/label redundancy (`+Γ Modeled`, Bid teal vs Ask amber heatmap ramps + `Resting L2` dollar legend), `120–160 ms` transitions honoring `prefers-reduced-motion`, and `60.0 FPS` / `16.67 ms` idle frame cadence (`d1-final-metrics.json`).
