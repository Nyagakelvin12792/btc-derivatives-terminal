# PROJECT STATE LEDGER (`main`)

## Authoritative Implementation Queue & Responsibilities
- **Authoritative Task Register**: [`docs/ai-coordination/MASTER_TASKS.txt`](./docs/ai-coordination/MASTER_TASKS.txt) (single source of truth for Tasks 01–20; do not maintain duplicate task lists elsewhere)
- **Verification & Handoff Logs**: [`docs/ai-coordination/VERIFICATION_LOG.md`](./docs/ai-coordination/VERIFICATION_LOG.md), [`docs/ai-coordination/ANTIGRAVITY_HANDOFF.md`](./docs/ai-coordination/ANTIGRAVITY_HANDOFF.md), and [`.agents/handoffs/gemini.md`](./.agents/handoffs/gemini.md)
- **Agent Roles**:
  - **Antigravity (Gemini)**: Primary implementation engineer across Tasks 01–20 (implementation, wiring, automated tests, browser/build verification, draft PRs)
  - **ChatGPT**: Independent technical auditor, quantitative verifier, and UI/UX lead (commit review, math/browser checks, UI polish on 05/14/17 and affected panes, release sign-off)
  - **Codex MCP**: Supplementary read-only code reviewer
- **Current `origin/main` Baseline**: `43b6341da231936bc6ff3a34a1a5bf1e1365e732` (reconciled merged PRs: PR #3 JEV level watch `795ee5f854b637091e35b0c0b5f27308465f1578`, PR #4 Binance stream migration `8ef04af42996c6ba937c90928633140d1bcc01b3`, PR #5 Net Drift bounded history/change `43b6341da231936bc6ff3a34a1a5bf1e1365e732`)
- **Active Pending Reviews (Unmerged Draft PRs)**:
  - **Task 01 (Net Drift Chart Sync)**: **`READY FOR REVIEW`** — branch `agent/gemini-task-01-net-drift-sync`, commit `ff4cee8264b54f764fa091735da4446a41bf5168`, Draft PR #6 (`https://github.com/Nyagakelvin12792/btc-derivatives-terminal/pull/6`). Not merged or deployed; Task 02 not started.
- **Authorized Spend**: `$0.00` incremental external spend
- **Execution Mode**: `100% PAPER / SIMULATED ONLY` (`NO LIVE EXECUTION`)
- **Jev Auto-Paper Policy**: `LOCKED OFF` (Analysis & Watch-Zone Assistant only)

## Historical Baseline: `UX21 — BEATCOIN INSTITUTIONAL TERMINAL OVERHAUL` (`MERGED TO main`)

- **Integration Branch**: `main`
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
