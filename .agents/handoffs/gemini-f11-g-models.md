# Handoff — Run 6 (`F.11`, `G.01`–`G.09`)

- **Branch**: `agent/gemini-f11-g-models`
- **Base SHA (`origin/main`)**: `35291bd` (PR #32 Release F merged & deployed)
- **Progress**: `55/66` `LOOP.md` tasks checked (`F.11` and `G.01`–`G.09` completed in Run 6)
- **Next task**: **`G.10`** (`SVI smile & term structure` -> `G.11` -> `H.01`–`H.05` -> `I.01`–`I.04`)

## Changed Files

- `src/lib/jev/strategy-alerts.ts` + `strategy-alerts.test.ts` (`F.11`, `11/11` tests)
- `src/components/terminal/JevStrategyFPanel.tsx` (`F.11` alerts section persisted under `btc-jev-strategy-alerts-v1`)
- `tests/ui/f11-alerts.pw.ts` (`F.11` Playwright UI verification)
- `src/lib/models/ofi-resilience.ts` + `.test.ts` (`G.01`, `6/6` tests)
- `src/lib/models/regime-hmm.ts` + `.test.ts` (`G.02`, `5/5` tests)
- `src/lib/models/multinomial-logistic.ts` + `.test.ts` (`G.03`, `5/5` tests)
- `src/lib/models/gamma-incremental.ts` + `.test.ts` (`G.04`, `6/6` tests)
- `src/lib/models/vwap-mean-reversion.ts` + `.test.ts` (`G.05`, `6/6` tests)
- `src/lib/models/online-changepoint.ts` + `.test.ts` (`G.06`, `5/5` tests)
- `src/lib/models/har-rv.ts` + `.test.ts` (`G.07`, `6/6` tests)
- `src/lib/models/tree-vs-logistic.ts` + `.test.ts` (`G.08`, `5/5` tests)
- `src/lib/models/hawkes-intensity.ts` + `.test.ts` (`G.09`, `5/5` tests)
- `docs/ai-coordination/G-EXPERIMENTS.md` (decision register; all `deployToLiveTerminal: false`)
- `LOOP.md`, `PROGRESS.md`

## Protected Files Preserved

- `src/lib/quant/engine.ts` — untouched
- `src/lib/deribit/` — untouched
- `src/app/api/deribit/` — untouched
- `STATE.md` — untouched
- `src/components/terminal/JevAssistantInspector.tsx` — untouched (ChatGPT-merged Setup Card intact)

## Verification Results

- `npx tsc --noEmit`: exit `0` (`0` errors)
- `npx vitest run --maxWorkers=2`: exit `0` — `161 passed (161)` files, `888 passed (888)` tests
- `npm run build`: exit `0` — `21/21` routes compiled & generated
- Playwright (`msedge`, `--project=desktop-16x9 --timeout=120000` vs `127.0.0.1:3010`): `27/27` passed, `0` page errors (`f-jev-engine`, `f11-alerts`, `jev-level-watch`, `d2-options`, `e-evidence`, `options-lab`, `release-b`, `release-d`, `d1-workspace`)

## Decisions & Open Risks

- Every `G.01`–`G.09` model stays `deployToLiveTerminal: false` until validated on multi-month real recorded BTC tick/L2/options history under `E06-v1`/`E07-v1`/`E08-v1`.
- `G.08` explicitly returned `REJECTED_COMPLEXITY_NOT_JUSTIFIED` (Occam prefers L2 logistic).
- `G.09` enforces `liquidationStatus: 'UNAVAILABLE'` when no liquidation feed is present.
- `G.04` sign symmetry and `G.05` short-window AR(1) bias documented in `docs/ai-coordination/G-EXPERIMENTS.md`.
- Execution stays `100% PAPER / SIMULATED ONLY`, JEV auto-paper locked off, Supabase deferred.
