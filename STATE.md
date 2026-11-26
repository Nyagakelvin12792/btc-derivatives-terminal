# PROJECT STATE LEDGER (`main`)

## Current Initiative: `UX21 — BEATCOIN INSTITUTIONAL TERMINAL OVERHAUL` (`COMPLETE & VERIFIED`)

- **Integration Branch**: `main`
- **Authorized Spend**: `$0.00` incremental external spend
- **Execution Mode**: `100% PAPER / SIMULATED ONLY` (`NO LIVE EXECUTION`)
- **Jev Auto-Paper Policy**: `LOCKED OFF` (Analysis & Watch-Zone Assistant only)
- **Active Documentation Map**: [`docs/README.md`](./docs/README.md) (Unified `architecture/`, `math-and-indicators/`, `strategy/`, `operations/` + [`docs/archive/ux15-ux20/`](./docs/archive/ux15-ux20/README.md))

### UX21 Delivered Scope
- **Phase 1 — Math & Orderflow Bugs (`M-1`–`M-8`, `P-1`–`P-5`)**: Hot-loop Zod parsing removed (`true-flow.ts`), shifted-origin AVWAP (`1σ/2σ/3σ`), inclusive 70% VP & Delta Profile, Steidlmayer/Dalton TPO, Deribit Black-76 & IV Walls history, causal next-bar backtester (`M-3`) + Politis-Romano block bootstrap + DSR/PBO, Jev directional split (`M-8`), `useShallow` + `hover-bus` + `ResizeObserver` 60 FPS optimizations.
- **Phase 2 — Supabase Persistence & Historical IV Walls**: Restored `tyqecjhsjjnhtghdgzeo`, created `iv_wall_snapshots` / `macro_observations` / `jev_decisions_and_paper_ledger`, `/api/options/iv-walls/history`, `/api/cron/snapshot-market`, and daily (`0 0 * * *`) Hobby-compliant `vercel.json` cron plus opportunistic hourly IV snapshot capture on live traffic.
- **Phase 3 — `BTC-macros` SVAF + Free Institutional Streams**: Merged Layer 0 circuit breakers, FOMC/CPI/NFP calendar, Coinbase Premium (`bps`), Binance Futures Basis, FRED/CoinMetrics/DefiLlama/CFTC CME COT streams, and `/api/macro/svaf`.
- **Phase 4 — Unified Strategy & Dual Pine/Python Engine**: Shared `CognitivePacketV1` -> `AMT-GEX-SVAF Unified v1`, Jev Watch Zones & Expected Reactions, native candle strategy markers (`createSeriesMarkers`), Pine v5 interpreter + Pyodide Python Web Worker.
- **Phase 5 — Apple × Binance Pro × TradingView UI/UX**: Dual Dark/Light themes, 4-workspace header (`Chart | Options & 3D | Macro | Footprint`), WebGL2 GLSL 3D surface (`glslSurfaceShader.ts`), 3-tab TV indicator modals, HiDPI TPO/Delta canvas, dense Footprint workspace, and unified documentation archive.

### Verification Metrics (`UX21`)
- `npx tsc --noEmit` -> `PASS (0 errors)`
- `npx vitest run --maxWorkers=4` -> `PASS (81 / 81 test files, 468 / 468 tests)`
- `npm run build` -> `PASS (16 / 16 routes compiled & generated)`
- Hardware Chrome CDP (`10,000 / 10,000` live bars) -> `idleFps: 59.8 FPS`, `dragDeltaLayouts: 3`, `dragScriptMs: 370.37 ms` (16-step pan + release), `0` console/page/API errors, Light Mode & WebGL2 GLSL verified

---

## Historical Initiatives Preserved
- **UX15–UX20**: Archived cleanly in [`docs/archive/ux15-ux20/README.md`](./docs/archive/ux15-ux20/README.md) (`UX20` baseline `7ab2f19d`, `76` test files / `446` tests).
- **Project Control Endpoints**: `/project-control`, `/project-control/ux20`, `.agents/project-control-state.json`.
