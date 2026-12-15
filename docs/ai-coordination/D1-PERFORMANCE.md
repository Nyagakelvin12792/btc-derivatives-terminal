# Release D.1 — Frontend Performance Engineering Report (`D1-PERFORMANCE.md`)

**Branch**: `agent/gemini-d1-workspace`
**Baseline Commit**: `49c85ee8d77f30d097fea7c772992e9bd9e40e29`
**Environment**: Production Next.js 16.4.6 build (`next start -p 3098`), Microsoft Edge (`msedge`), `1440x900` dark theme, deterministic LIVE fixture (`240` candles + options chain).

---

## 1. Baseline Measurements (Before D1 Refactoring)

Captured via Playwright + Chromium DevTools Protocol (`Performance.getMetrics` & `requestAnimationFrame` sampling in [`d1-baseline-metrics.json`](./d1-baseline-metrics.json)):

| Metric | Baseline Measured Value | Target / Budget | Notes |
| :--- | :--- | :--- | :--- |
| Idle frame rate (`idleFps`, 45 rAF frames) | **35.7 FPS** (`28.03 ms` avg, `116.6 ms` max) | ~60 FPS (`<= 16.7 ms` avg) | Below target in baseline headless session; max frame spike `116.6 ms` |
| Chart pan / drag (`15` steps + release) | **73** `LayoutCount` deltas, **`7545.39 ms`** script/test wall window | Minimize layout thrashing | Frequent DOM layout recalculations on pointer pan due to overlay/banner React updates |
| Crosshair sweep (`8` pointer moves + rAF settle) | **1541.25 ms** | Near-1-frame response | Slow pointer sweep due to synchronous hover work + banner style recalc |
| Toolbar trigger interaction (`Indicators` open) | **1504.33 ms** | `< 100 ms` | Delayed Radix popover mount / parent tree contention |
| JS Heap Used (`JSHeapUsedSize`) | **57.98 MB** | Bounded / no leak | Baseline post-drag heap |

---

## 2. Identified Architectural Hotspots (From Baseline Code Audit)

1. **Permanent Plot DOM Overlays & Style Writes during Pan/Zoom (`MarketStructureChart.tsx`)**: Multiple absolute DOM banners (`MODEL · POSITIVE/NEGATIVE GAMMA`, `CALL GEX`, `PUT GEX`, `Secondary walls`, `Max Pain`, floating `OHLC`, expanded `Studies`) live inside the chart surface alongside imperative canvas overlays.
2. **Chart-Canvas Floating Controls & Cluttered Subtrees**: Unnecessary permanent floating subtrees (`Objects` `<details>` with full object list DOM rendered even when collapsed inside chart layer, floating `Net Drift ▾`, floating `Order flow` research panel) inflate chart wrapper layout invalidations.
3. **Top-Bar / Clock / OHLC Re-Render Coupling Concerns (`CalmMarketTerminal.tsx`, `D1.05`)**: Moving OHLC into the top toolbar must remain completely isolated in a `React.memo` leaf (`hover-bus` / imperative DOM ref) alongside isolated 1-second clocks (`NewYorkClock`, `UtcClock`) so cursor motion never triggers shell re-renders.
4. **Heavy Overlay Layer Defaults (`D1.09`, `D1.12`)**: Expanded `Studies` legend (`8` active rows with live state) and plot badges add DOM/backdrop-blur overhead during compositing.

---

## 3. Post-Run-1 Measurements (`D1.09` Checkpoint)

Measured via Playwright + Chromium DevTools Protocol (`Performance.getMetrics` & `requestAnimationFrame` sampling in [`d1-after-run1-metrics.json`](./d1-after-run1-metrics.json)) on `http://127.0.0.1:3010` (`next start`, Microsoft Edge `msedge`, `1440x900` dark theme, populated `240`-candle LIVE fixture + options chain):

| Metric | Baseline (Before, `D1.01`) | Post-Run-1 (After `D1.09`) | Delta | Target Status |
| :--- | :--- | :--- | :--- | :--- |
| Idle FPS / Avg Frame ms (`45` rAF frames) | `35.7 FPS` / `28.03 ms` (`116.6 ms` max) | `57.4 FPS` / `17.42 ms` (`33.4 ms` max) | **+60.8% FPS** / **-71.4% max frame spike** | Near 60 FPS target (`17.42 ms` vs `<= 16.7 ms` budget) |
| Chart pan / drag (`15` steps + release) | `73` `LayoutCount` deltas / `7545.39 ms` window | `32` `LayoutCount` deltas / `2228.39 ms` window | **-56.2% layouts** / **-70.5% wall ms** | Materially reduced layout thrashing; further work queued in Run 2 |
| Crosshair Sweep latency (`8` moves + rAF) | `1541.25 ms` | `462.25 ms` | **-70.0%** | Major reduction from `hover-bus` leaf isolation |
| Toolbar Click latency (`Indicators` open) | `1504.33 ms` | `492.13 ms` | **-67.3%** | Improved, still above `< 100 ms` target in headless Edge |
| JS Heap Used (`JSHeapUsedSize`) | `57.98 MB` | `34.32 MB` | **-40.8%** | Within memory budget |

### Layout & Visual Audit (`docs/ai-coordination/screenshots/d1-after-run1/`)

- **Captures verified**: `8/8` screenshots (`1920x1080`, `1440x900`, `1366x768`, `390x844` in both `dark` and `light`), `0` page errors (`errors: []`).
- **Plot clutter removed**: `gammaPlotCaptionPresent: false`, `floatingObjectsSummaryPresent: false`, `floatingLiquidityBadgePresent: false`, and `expandedStudiesPanelOnDefault: false` across all `8/8` captures.
- **Overflow & collisions**: `scrollOverflowX: 0` and `headerOverflowX: 0` across all `8/8` captures. Zero bounding-box overlaps across all `6` desktop captures and `dark/390x844`. On `light/390x844`, `leftRailObjects` is positioned inside the scrollable left drawing rail below the fold (`y: 822` inside `overflow-y-auto` container), creating a non-visual `getBoundingClientRect` intersection with `footerFeed` (`y: 823`), while `toolbarOverflowX: 286` on `390x844` reflects the horizontal-scrolling secondary chart toolbar (`overflow-x-auto`).

---

## 4. Final Post-D1.16 Measurements (`D1.01` vs `D1.09` vs `D1.16`)

Measured via Playwright + Chromium DevTools Protocol (`Performance.getMetrics` & `requestAnimationFrame` sampling in [`d1-final-metrics.json`](./d1-final-metrics.json)) on `http://127.0.0.1:3010` (`next start`, Microsoft Edge `msedge`, `1440x900` dark theme, populated `240`-candle LIVE fixture + options chain, default D1.12 calm settings with heatmap off until toggled):

| Metric | Baseline (`D1.01`) | Post-Run-1 (`D1.09`) | Final (`D1.16`) | Net Delta (`D1.01 -> D1.16`) | Target Status |
| :--- | :--- | :--- | :--- | :--- | :--- |
| Idle FPS / Avg Frame ms (`45` rAF frames) | `35.7 FPS` / `28.03 ms` (`116.6 ms` max) | `57.4 FPS` / `17.42 ms` (`33.4 ms` max) | **`60.0 FPS` / `16.67 ms` (`16.9 ms` max)** | **+68.1% FPS** / **-85.5% max frame spike** | **Meets `~60 FPS` (`<= 16.7 ms` avg)** |
| Chart pan / drag (`15` steps + release) | `73` `LayoutCount` deltas / `7545.39 ms` | `32` `LayoutCount` deltas / `2228.39 ms` | **`25` `LayoutCount` deltas / `1833.89 ms`** | **-65.8% layouts** / **-75.7% drag window** | Materially reduced layout thrashing |
| Crosshair Sweep latency (`8` moves + rAF) | `1541.25 ms` | `462.25 ms` | **`361.20 ms`** | **-76.6%** | Substantially faster leaf isolation (`hover-bus`) |
| Toolbar Click latency (`Indicators` open) | `1504.33 ms` | `492.13 ms` | **`364.39 ms`** | **-75.8%** | Improved, still above `< 100 ms` aspirational budget in headless Edge |
| JS Heap Used (`JSHeapUsedSize`) | `57.98 MB` | `34.32 MB` | **`23.08 MB`** | **-60.2%** | Bounded memory profile |

### Final 16-Viewport Layout & Visual Verification (`docs/ai-coordination/screenshots/d1-final/`)

- **Captures verified**: `16/16` screenshots across all `8` viewports (`1920x1080`, `1600x900`, `1440x900`, `1366x768`, `1280x720`, `1024x768`, `768x1024`, `390x844`) in both `dark` and `light` themes (`0` page errors).
- **Visible-area collision checks**: `0` visible bounding-box overlaps (`overlaps: []` after overflow-container visibility clipping) across all `16/16` captures; `scrollOverflowX: 0` and `headerOverflowX: 0` across all `16/16` captures.
- **Clutter & default hygiene**: `gammaPlotCaptionPresent: false`, `floatingObjectsSummaryPresent: false`, `floatingLiquidityBadgePresent: false`, `expandedStudiesPanelOnDefault: false`, and `heatmapDefaultedOff: true` across all `16/16` captures.
- **Honest remaining caveats**: `toolbarClickMs` measured `364.39 ms` (exceeds `< 100 ms` goal in headless Edge); `toolbarOverflowX` measures `105 px` (`768x1024`) and `286 px` (`390x844`) due to intentional horizontal scroll (`overflow-x-auto`) on the secondary timeframe/DTE toolbar on tablet/phone widths.
