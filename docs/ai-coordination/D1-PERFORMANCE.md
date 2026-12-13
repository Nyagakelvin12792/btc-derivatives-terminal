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

## 3. Post-Run-1 Measurements (`D1.10` Checkpoint)

*(To be measured after Round 10 using identical test conditions in `tests/ui/` / CDP benchmark script and recorded here honestly.)*

| Metric | Baseline (Before) | Post-Run-1 (After `D1.10`) | Delta | Target Status |
| :--- | :--- | :--- | :--- | :--- |
| Idle FPS / Avg Frame ms | `35.7 FPS` / `28.03 ms` | *Pending Round 10* | — | — |
| Drag `LayoutCount` deltas | `73` | *Pending Round 10* | — | — |
| Crosshair Sweep latency | `1541.25 ms` | *Pending Round 10* | — | — |
| Toolbar Click latency | `1504.33 ms` | *Pending Round 10* | — | — |
| JS Heap Used | `57.98 MB` | *Pending Round 10* | — | — |
