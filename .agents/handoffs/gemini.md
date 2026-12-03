# GEMINI HANDOFF — TASK 01 (NET DRIFT CHART SYNC)

>>> COMPLETED BY: Gemini
>>> STATUS: REVIEW REQUIRED
>>> BRANCH: agent/gemini-task-01-net-drift-sync
>>> BASELINE: 43b6341da231936bc6ff3a34a1a5bf1e1365e732 (origin/main)
>>> TESTS: npx tsc --noEmit (exit 0); npx vitest run (113 test files passed, 615 tests passed); npm run build (exit 0); live Playwright verification script (TASK01_VERIFICATION_PASS, 0 console/page errors); npx playwright test --config=playwright.jev.config.ts (1 passed)
>>> NEXT AGENT: ChatGPT / Codex
>>> ACTION REQUIRED: Independent verification and UI/UX audit of Task 01 (Net Drift Chart Sync); do not merge until verified
>>> TARGET: Task 01 — Full-width sizing, DPR scaling, plot/gutter alignment, crosshair synchronization, gap-aware segments, and explicit mode/zoom controls

## Summary of Changes

- `src/components/terminal/NetDriftPanel.tsx`:
  - Replaced initial `{ w: 900, h: 160 }` state and ref-gated `useEffect(..., [])` with callback ref `setHostNode`, `{ w: 0, h: 0 }` initial state, `ResizeObserver` + `window.resize` + RAF measurement + hidden-to-visible RAF fallback (`chartViewportVersion`, `data`, `loading`, `dataMode`), and `matchMedia` DPR tracking (`Math.round(w * activeDpr)` backing pixels).
  - Synced right gutter and plot width to `pricePlotWidthPx` (`chart.paneSize().width`) in `ALIGNED_TO_PRICE` mode, removed monotonic `Math.max(prevX, x)` coordinate clamping, and exported `NET_DRIFT_MAX_CONTINUOUS_GAP_MS = 5 * 60_000` and `buildGapAwareSegments` to break `> 5m` flow gaps while preserving single-point dots and adaptive median-step gap handling (`priceGapThresholdMs`) for higher-timeframe BTC price overlays.
  - Moved telemetry and mode/lesson/wall controls into a dedicated `net-drift-controls-bar` above `net-drift-canvas-host` (`Aligned to price`, `Flow only`, `Zoom both`), clamped pointer hover inside `[0, activePlotW]` so hovering the right gutter clears shared crosshair (`onHoverTimeSec(null)`), and exposed read-only `data-*` attributes and `window.__BTC_NET_DRIFT_SYNC_PROBES__`.
- `src/components/terminal/MarketStructureChart.tsx`:
  - Added `readChartPlotWidth` (`chart.paneSize().width` with timeScale/clientWidth fallback), `pricePlotWidthPx`, `chartViewportVersion`, and `syncChartPlotMetricsRef` updated on chart init, resize, visible range changes, bar-window commits, and lower-pane toggles.
  - Added `committedBarTimesRef` + `committedTimeframeRef` + `timeframeRef` so `sharedTimeToX`, `sharedXToTimeSec`, `handleVisibleRangeChange`, and `barTimeRange()` pair timestamps with their exact committed timeframe without render/commit tearing during live updates or timeframe switches.
  - Added `lowerPaneHoverActiveRef` ownership and RAF cancellation across `onHostPointerMove`, `handleCrosshairMove`, `syncMainCrosshair`, `handleHoverTimeFromLowerPane`, and study/pane teardown so hovering Net Drift reliably renders `synced-price-crosshair-line` clamped within plot bounds.
- `src/components/terminal/LowerStudyPane.tsx`:
  - Forwarded `pricePlotWidthPx` and `chartViewportVersion` to `NetDriftPanel` and constrained `study-pane-inner-legend` to a single non-wrapping row without scrollbar/mobile overlap.
- `src/components/terminal/__tests__/net-drift-sync.test.ts` & `src/components/terminal/__tests__/NetDriftPanel.sync.test.tsx`:
  - Added unit tests for `buildGapAwareSegments`, `timeToLogicalIndex` / `logicalIndexToTime` round-trips across `1m`/`5m`/`15m`/`1H`/`4H`, loading/live/replay/demo markup, controls outside canvas host, and mode/zoom buttons.

## Before vs After Measurements

- Before (`origin/main` `43b6341`, `task01-before-metrics.json`):
  - Cold delayed `/api/options/net-drift` load (`1440x900`): host `1396x191`, canvas CSS `900x160`, backing `900x160` (until switching tabs).
- After (`agent/gemini-task-01-net-drift-sync`, `task01-metrics.json`):
  - Cold delayed load (`1440x900`): host `1396x120.78`, canvas CSS `1396x121` (`sizeDiffCssW: 0`, `sizeDiffCssH: 0.22`), `0` controls inside canvas host, `0` legend overlaps, `plotWidthDeltaPx: 0` (`1328px` plot / `68px` gutter), `maxAbsOffsetPx: 0` (`239` visible compared points).
  - DPR=2 (`1440x900`, `deviceScaleFactor: 2`): CSS `1396x121`, backing `2792x242`.
  - Desktop (`1440x900`) `1m` (`184` pts), `5m`/`15m`/`1H`/`4H` (`239` pts): `maxAbsOffsetPx: 0`, `plotWidthDeltaPx: 0` on all 5 timeframes.
  - Mobile (`390x844`) `1m` (`178` pts), `5m`/`15m`/`1H`/`4H` (`240` pts): `maxAbsOffsetPx: 0`, `plotWidthDeltaPx: 0`, `overlaps: 0` on all 5 timeframes (`282px` plot / `68px` gutter).
  - Wheel zoom (`maxAbsOffsetPx: 0`), pan drag (`maxAbsOffsetPx: 0`), `Zoom both` (`maxAbsOffsetPx: 0`), `Flow only` (`FLOW_ONLY`), crosshair sync (`crosshairDeltaPx: 0.108`), right-gutter hover clear (`dataCrosshairTime: ""`, `linePresent: false`), Jan 2025 Replay (`replaySeriesCount: 0`), `consoleErrors: 0`, `pageErrors: 0`.

## Supplementary Codex MCP Review

- Round 1 (inline diff, `sandbox: "read-only"`): `CHANGES REQUESTED` — flagged pairing `committedBarTimesRef` with un-committed `timeframe` during transitions (Major) and clearing `lowerPaneHoverActiveRef` if lower pane unmounts/collapses mid-hover (Minor).
- Both findings were implemented in `MarketStructureChart.tsx`, all build/test/Playwright suites were re-run cleanly, and Round 2 (`sandbox: "read-only"` with `cwd` set to the workspace) returned `Verdict: PASS` with zero remaining defects.

## Protected Scope & Remaining Limitations

- Untouched: `src/lib/options/net-drift.ts`, `src/lib/options/drift-change.ts`, `src/app/api/options/net-drift/route.ts`, `src/lib/deribit/*`, gamma/IV wall calculations, approved indicators (VWAP, AVWAP, Fibonacci, CVD, Volume Profile), simulator engine, and JEV card logic.
- Limitation: Live options coverage from `/api/options/net-drift` reflects real Deribit recent prints (~3–4h window at verification time), so Replay in Jan 2025 intentionally shows `0` future points; Vitest component tests use `react-dom/server` `renderToStaticMarkup` because `jsdom` is not installed (`ResizeObserver`/DPR/pointer lifecycle verified directly in headless Chromium).

## Rollback

```bash
git checkout main
git branch -D agent/gemini-task-01-net-drift-sync
```
