# Release D.1 — Feature Preservation Matrix (`D1-FEATURE-PARITY.md`)

**Branch**: `agent/gemini-d1-workspace`
**Baseline SHA**: `49c85ee8d77f30d097fea7c772992e9bd9e40e29`
**Scope**: Release D.1 (Workspace Redesign & Frontend Performance) — Zero removal or silent math alteration of working terminal features.

---

## 1. Charting & Navigation

| Feature | Baseline Source / Component | Current Baseline Status | D1 Preservation Requirement | Verification Target |
| :--- | :--- | :--- | :--- | :--- |
| Candle OHLCV & live updates | `src/lib/binance/use-market-feed.ts`, `src/lib/binance/candle-continuity.ts`, `MarketStructureChart.tsx` | Working (`LIVE` & `DEMO` modes; continuity checks) | Preserve exact candle data & live merge behavior | `release-d.pw.ts`, `candle-continuity.test.ts` |
| Timeframes (`1m`, `5m`, `15m`, `1H`, `4H`, `1D`) | `CalmMarketTerminal.tsx`, `types.ts` (`TIMEFRAME_SECONDS`) | Working | Keep all 6 timeframes in top chart bar with prefetching | `release-b.pw.ts`, `d1-workspace.pw.ts` |
| Spot & Perpetual market selection | `CalmMarketTerminal.tsx` (`BINANCE_PERP`, `BINANCE_SPOT`), `useTerminalStore.marketVenue` | Working | Keep venue toggle accessible in header bar | `release-d.pw.ts` |
| Price & Time scales + pan/zoom | `MarketStructureChart.tsx`, `src/lib/chart-coordination/chart-scale-persistence.ts` | Working | Preserve drag, wheel zoom, fit-scale, scale save/restore | `chart-scale-persistence.test.ts` |
| Crosshair synchronization | `src/lib/chart-coordination/sync-crosshair.ts`, `ComparisonChart.tsx`, `LowerStudyPane.tsx` | Working (with #27 startup guard) | Preserve single-frame UTC crosshair sync across panes | `sync-crosshair.test.ts`, `d1-workspace.pw.ts` |
| Candle close countdown | `BarCloseCountdownBadge.tsx`, `src/lib/binance/candle-countdown.ts` | Working | Preserve price-scale toggle (`Countdown to bar close`) & replay clock sync | `candle-countdown.test.ts` |
| Multi-chart grid & linked studies/cursors | `MarketStructureChart.tsx`, `ComparisonChart.tsx`, `workspace-grid.ts` | Working (1, 2, 4 charts) | Preserve grid layouts, comparison charts, time/cursor/drawing/level/replay links | `workspace-grid.test.ts`, `release-b.pw.ts` |
| Historical Replay clock & bar/trade precision | `ReplayControlBar.tsx`, `src/lib/replay/historical-replay-engine.ts`, `use-replay-store.ts` | Working (`0.5x–10x`, step, TF preserve) | Preserve Replay button, speed controls, causal slicing | `historical-replay-engine.test.ts` |
| Keyboard shortcuts (`Ctrl+K`, `R`, `Esc`, `Del/Backspace`, `Ctrl+D`, `Ctrl+Z/Y`, Arrow nudge, `Shift` axis lock) | `CalmMarketTerminal.tsx`, `MarketStructureChart.tsx` | Working | Preserve every shortcut; avoid browser/OS conflicts for any new Focus shortcut | `d1-workspace.pw.ts` |

---

## 2. Drawings & Studies

| Feature | Baseline Source / Component | Current Baseline Status | D1 Preservation Requirement | Verification Target |
| :--- | :--- | :--- | :--- | :--- |
| Standard & Anchored VWAP (`±1σ/2σ/3σ`) | `src/lib/indicators/avwap-prefix-sums.ts`, `avwap-settings.ts`, `avwap-state-machine.ts` | Working | Preserve math, bands, manual/swing/session anchors & settings | `avwap-prefix-sums.test.ts`, `avwap-settings.test.ts` |
| Multiple independent study copies + `Ctrl/Cmd` drag/dup + links | `MarketStructureChart.tsx` (`btc-extra-anchors-v1`), `Objects` panel | Working | Preserve independent per-copy settings, grouping, copy/paste (`D1.03`, `D1.10`) | `release-b.pw.ts`, `d1-workspace.pw.ts` |
| Fixed Range Volume Profile (FRVP) | `FixedRangeVolumeProfileCanvas.tsx`, `src/lib/indicators/volume-profile.ts`, `volume-profile-settings.ts` | Working | Preserve rows, VAH/VAL/POC, developing trail, single Settings & visibility toggle | `volume-profile.test.ts` |
| Delta Profile & TPO / Market Profile | `DeltaProfileCanvas.tsx`, `TpoAndDeltaProfileCanvas.tsx`, `src/lib/indicators/tpo-profile.ts` | Working | Preserve calculations, settings modals, fit actions | `tpo-profile.test.ts` |
| Lower studies (`CVD`, `DELTA`, `NET_DRIFT`, `TDI`, `BOOK`) | `LowerStudyDock.tsx`, `LowerStudyPane.tsx`, `TrueCvdPane.tsx`, `NetDriftPanel.tsx`, `DriftWindow.tsx`, `Momentum.tsx` | Working (`D1` keeps lower dock + floating/sidebar Net Drift) | Preserve CVD/Delta/Net Drift/TDI math, scales, call/put/net/price toggles | `net-drift-sync.test.ts`, `true-cvd-chart-data.test.ts`, `Momentum.test.ts` |
| Drawing primitives & Position tool | `ChartDrawingLayer.tsx`, `drawing-model.ts`, `drawing-invalidation.ts` | Working | Keep trendline, horiz/ray, vert, parallel channel, price/time range, rectangle, fib, long/short pos, text + persistence | `ux15-drawing-risk.test.ts`, `drawing-invalidation.test.ts` |
| Timeframe visibility & study settings | `IndicatorSettingsModal.tsx`, `MarketStructureChart.tsx` (`onlyTf`) | Partial on primary overlays; supported on extra studies | Extend uniform visibility, rename, duplicate, lock, reorder, timeframe filter, templates (`D1.10`) | `d1-workspace.pw.ts` |

---

## 3. Options Analytics

| Feature | Baseline Source / Component | Current Baseline Status | D1 Preservation Requirement | Verification Target |
| :--- | :--- | :--- | :--- | :--- |
| Call/Put walls, IV walls, Gamma Flip, Max Pain, Secondary walls | `src/lib/options/options-lab.ts`, `iv-walls.ts`, `CalmMarketTerminal.tsx` | Working (plus PR #23/#24/#25 verification) | Preserve all math, 8h OI delay / modeled disclosure, DTE/expiry filters | `options-lab.test.ts`, `options-lab.pw.ts` |
| Gamma regime & net/gross GEX | `src/lib/quant/engine.ts`, `MarketStructureChart.tsx`, `CalmMarketTerminal.tsx` | Working math; plot captions collide with UI | Relocate plot caption to compact header badge + flip inspection (`D1.06`) without altering math | `engine.test.ts`, `d1-workspace.pw.ts` |
| 3D Options Terrain Surface & Matrix | `IntegratedDealerTerrain.tsx`, `OptionsStrikeExpiryMatrix.tsx` | Working (`OPTIONS_3D` tab) | Preserve 3D WebGL terrain, slice chart, IV/RV/Skew/Vanna/Vega/Charm inspection | `options-surface-verification.test.ts`, `OptionsStrikeExpiryMatrix.test.tsx` |
| Wall history, migration, Net Drift & DriftWindow | `OptionsHistory.tsx`, `WallPlans.tsx`, `src/lib/options/net-drift.ts`, `wall-history.ts` | Working | Move Net Drift primary launcher to right analytical sidebar while preserving docked & floating controls (`D1.04`) | `options-lab.pw.ts`, `net-drift.test.ts` |

---

## 4. Order Flow & Level Visits

| Feature | Baseline Source / Component | Current Baseline Status | D1 Preservation Requirement | Verification Target |
| :--- | :--- | :--- | :--- | :--- |
| Order Flow Research (`Footprint`, `Tape`, `Depth`, `Visits`, `Alerts`) | `FlowResearch.tsx`, `CandleFootprintCanvasOverlay.tsx`, `src/lib/orderflow/*` | Working (`release-d.md`) | Move primary trigger into right analytical sidebar (`D1.04`), keep all 5 tabs, actions, and missing-data safeguards intact | `release-d.pw.ts`, `release-d.test.ts` |
| Liquidity Heatmap overlay | `LiquidityHeatmapOverlay.tsx`, `src/lib/binance/use-liquidity-heatmap.ts`, `liquidity-surface-contracts.ts` | Working frames; confusing monochrome amber display + plot `LIQUIDITY LIVE` badge | Default off for new layouts (`D1.12`), remove plot badge (`D1.07`), enhance bid/ask/threshold/persistence/legend/alignment in `D1.12–D1.15` (Run 2) | `liquidity-heatmap-overlay.test.ts`, `liquidity-surface-v2.test.ts` |
| Conditional Alerts & Level Visits | `FlowResearch.tsx`, `src/lib/orderflow/level-desk.ts` | Working | Preserve rule creation, persistence, deduplication, and alert history filter | `release-d.pw.ts` |
| TDI Divergence & Absorption / Exhaustion | `Momentum.tsx`, `src/lib/amt/exhaustion.ts`, `AmtAnalyzerLane.tsx` | Working | Preserve exact calculations, thresholds, and non-fabrication guards | `exhaustion.test.ts`, `Momentum.test.ts` |

---

## 5. Risk Management, Simulator & Supporting Workspace

| Feature | Baseline Source / Component | Current Baseline Status | D1 Preservation Requirement | Verification Target |
| :--- | :--- | :--- | :--- | :--- |
| Risk Calculator & Auto Position Sizing | `RiskTerminal.tsx`, `src/lib/quant/position-risk.ts` | Working | Preserve risk %, SL/TP distance, BTC sizing, drawer resize & toggle | `position-risk.test.ts`, `r21-draft.pw.ts` |
| Prop-Firm Simulator (`$10k` rules, Market/Limit/Stop, Draggable TP/SL, Journal) | `SimulatorOrderTicket.tsx`, `TradingBottomDrawer.tsx`, `BracketConfirmDialog.tsx`, `SimulatorPerformanceView.tsx`, `src/lib/simulator/*` | Working | Preserve canonical quote valuation, TP/SL confirm modal, orders/fills/journal/fees, `$10k` breach/target limits | `valuation-and-causal-execution.test.ts`, `draft-risk.test.ts` |
| JEV Assistant & Setup Card | `JevAssistantInspector.tsx`, `src/lib/amt/jev-level-watch.ts`, `jev-options-context.ts` | Working; static verbose card inside drawer | Make collapsible on right sidebar with compact Setup Card & expandable evidence (`D1.08`), preserving all rules & data disclosures | `jev-level-watch.test.ts`, `jev-level-watch.pw.ts` |
| Session References (`PDH/PDL/PWH/PWL`) & NY Clock | `src/lib/amt/previous-extremes.ts`, `TradingSessionsOverlay.tsx`, `NewYorkClock` | Working | Keep NY Clock visible in top bar (`D1.05`) and historical confluence intact | `d1-workspace.pw.ts` |
| Macro SVAF, Tips, Diagnostics, Layout Export/Import, Workspace Account (`/project-control`) | `MacroSvafWorkspace.tsx`, `TipsEducationDrawer.tsx`, `CandleDiagnosticsModal.tsx`, `LayoutFile.tsx`, `WorkspaceAccount.tsx` | Working (Supabase sync intentionally deferred) | Keep all routes/dialogs reachable via header Workspace/Tools menu & status bar without erasing storage keys | `workspace-transfer.test.ts`, `ux16-workspace-shell.test.ts` |

---

## 6. Post-D1.16 Release D.1 Parity Verification Summary

- All Release D.1 tasks (`D1.01`–`D1.16`) passed with **zero feature removals**, untouched protected analytical/quant/Deribit pipelines (`src/lib/quant/`, `src/lib/deribit/`, `src/app/api/deribit/`, `STATE.md`), and preserved `useTerminalStore.workspaceMode` (`CONTEXT | FLOW | SETUP`) + backward-compatible `localStorage` migrations (`btc-terminal-ui-v1`, `btc-terminal-ux21-v1`, `btc-extra-anchors-v1`, `btc-terminal-drawings-v1`, `btc-study-templates-v1`).
- Final verification gate: `npx tsc --noEmit` (`0` errors), `npx vitest run --maxWorkers=2` (`137` files / `721` tests passed), `npm run build` (`21` routes, `0` errors), and Playwright (`msedge`, `23/23` passed across `d1-workspace.pw.ts`, `jev-level-watch.pw.ts`, `options-lab.pw.ts`, `release-b.pw.ts`, `release-d.pw.ts`).
