# ANTIGRAVITY HANDOFF — BTC DERIVATIVES TERMINAL

- **Authoritative Task Register**: [`docs/ai-coordination/MASTER_TASKS.txt`](./MASTER_TASKS.txt)
- **Primary Implementation Engineer**: Antigravity (Gemini)
- **Independent Technical Auditor & UI/UX Lead**: ChatGPT
- **Supplementary Read-Only Reviewer**: Codex MCP

## Reconciled `origin/main` Baseline (`43b6341da231936bc6ff3a34a1a5bf1e1365e732`)
- **PR #3** (`agent/codex-jev-level-watch` -> `795ee5f854b637091e35b0c0b5f27308465f1578`): Merged — Unified JEV level watch & prior-range confluence.
- **PR #4** (`agent/codex-binance-stream-migration` -> `8ef04af42996c6ba937c90928633140d1bcc01b3`): Merged — Binance futures stream migration recovery.
- **PR #5** (`agent/codex-net-drift-fix` -> `43b6341da231936bc6ff3a34a1a5bf1e1365e732`): Merged — Net Drift 15m/60m change readings & bounded 24h history.
- **Production smoke check on `43b6341`**: `https://beatcoin-terminal.vercel.app/` HTTP `200`, `/api/options/net-drift?dte=ALL` HTTP `200`.

## Task 01 — Net Drift Chart Sync (`READY FOR REVIEW`)
- **Branch**: `agent/gemini-task-01-net-drift-sync`
- **Base Commit**: `43b6341da231936bc6ff3a34a1a5bf1e1365e732`
- **Head Commit**: `ff4cee8264b54f764fa091735da4446a41bf5168`
- **Draft PR #1**: https://github.com/Nyagakelvin12792/btc-derivatives-terminal/pull/6 (do NOT merge or deploy to production yet)
- **Next Queue Item**: Pending ChatGPT independent verification & UI polish on Task 01; **Task 02 not started**.

### Changed Files (`ff4cee8264b54f764fa091735da4446a41bf5168`)
- `src/components/terminal/NetDriftPanel.tsx`
- `src/components/terminal/MarketStructureChart.tsx`
- `src/components/terminal/LowerStudyPane.tsx`
- `src/components/terminal/__tests__/net-drift-sync.test.ts`
- `src/components/terminal/__tests__/NetDriftPanel.sync.test.tsx`
- `.agents/handoffs/gemini.md`

### Root Cause & Functional Changes
1. **Cold-load `900x160` canvas bug (`NetDriftPanel.tsx`)**: On cold load when `!data && loading`, `NetDriftPanel` returned early before rendering `canvasHostRef`, so `useEffect(..., [])` observed `null`, never attached `ResizeObserver`, and left initial state `{ w: 900, h: 160 }` active until tab switching remounted it. Replaced with callback ref `setHostNode`, `{ w: 0, h: 0 }` initial state, `ResizeObserver` + `window.resize` + RAF measurement + hidden-to-visible RAF fallback, and `matchMedia` DPR tracking (`Math.round(w * activeDpr)` backing canvas).
2. **Plot width & gutter alignment (`MarketStructureChart.tsx`, `LowerStudyPane.tsx`, `NetDriftPanel.tsx`)**: Added `readChartPlotWidth` using `chart.paneSize().width` (because `chart.timeScale().width()` returns `0` when the main chart hides its time axis under `studyPaneOpen`), paired `committedBarTimesRef` + `committedTimeframeRef` atomically with `candles.setData`/`setVisibleLogicalRange`, and bumped `chartViewportVersion` synchronously on `barWindowChanged` so timeframe changes and live bar updates never tear coordinates between frames.
3. **Crosshair race guard, right-gutter clamping, gap blanking & controls**: Added `lowerPaneHoverActiveRef` + RAF cancellation across chart/lower-pane hover paths and study/collapse teardown; clamped `onPointerMove` outside `[0, activePlotW]` to `onHoverTimeSec(null)`; exported `NET_DRIFT_MAX_CONTINUOUS_GAP_MS = 5 * 60_000` and `buildGapAwareSegments` (with adaptive `priceGapThresholdMs` for higher-timeframe BTC overlays); moved mode/telemetry controls into `net-drift-controls-bar` (`Aligned to price`, `Flow only`, `Zoom both`) outside `net-drift-canvas-host`; kept mobile/desktop legend single-row without overlap.
4. **Protected scope**: Zero edits to `src/lib/options/net-drift.ts`, `src/lib/options/drift-change.ts`, `src/app/api/options/net-drift/route.ts`, `src/lib/deribit/*`, gamma/IV math, approved indicators, simulator, or JEV logic.

### Remaining Limitations & Rollback
- **Limitations**: `jsdom` is not installed (`package.json` `$0` constraint preserved), so Vitest component tests use `renderToStaticMarkup` (`react-dom/server`) while live DOM `ResizeObserver`, DPR=2, and pointer clamping are verified in headless Chromium via Playwright. Live `/api/options/net-drift` covers recent Deribit session flow, so Jan 2025 Replay intentionally shows `0` prints.
- **Spend**: `$0.00`.
- **Rollback**: `git revert ff4cee8264b54f764fa091735da4446a41bf5168` (or close Draft PR #6 and delete `agent/gemini-task-01-net-drift-sync`).
