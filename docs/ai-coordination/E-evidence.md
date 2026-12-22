# Release E Evidence & Scope Inventory (`E.01`)

> **Branch:** `agent/gemini-e-evidence`
> **Base SHA:** `9ff2278` (`main` after merging PR #29 Release D.1 at `a0671ed` and PR #30 Release D.2 at `9ff2278`)
> **Scope:** `E.01` — Evidence baseline, branch/archive audit, R01/R02/R18–R21 status matrix, free-tier limits, and open Architect decisions
> **Constraints:** Documentation-only audit. No live execution, no paid feeds, no credentials added, hosted Supabase deferred.

---

## 1. Branch & Research-Track Inventory

The workspace keeps the five-release delivery queue on `main` strictly separated from independent planning tracks and automated public archive storage.

| Ref | HEAD SHA | Role / Contents | Relationship to `main` |
| :--- | :--- | :--- | :--- |
| `main` (local HEAD) | `9ff2278` | Production codebase through PR #29 (`a0671ed`, Release D.1 `D1.01–D1.16`) and PR #30 (`9ff2278`, Release D.2 `D2.01–D2.10`) | Active release base for Release E (`E.01`) |
| `origin/agent/quant-models` | `06ab46f` | Planning-only doc `quant-models.md` (`107` lines, dated 10 Dec 2026) — defines independent Q1–Q6 research roadmap, JEV Python/Parquet/DuckDB offline architecture, and overfitting controls | **Unmerged, kept strictly separate from `main`** (shared contracts must land on `main` before cross-branch consumption) |
| `origin/agent/order-flow-implementation` | `4dc3d13` | Planning-only doc `order flow implementation.md` (`131` lines, dated 10 Dec 2026) — defines standalone OF1–OF5 execution/DOM/heatmap/tape/replay track | **Unmerged, kept strictly separate from `main`** |
| `origin/data/options-archive` | `3b7c02d` | Remote orphan branch storing public derived Deribit BTC options rankings only (`archive/<SCOPE>/2026-12.jsonl`, zero user data/tokens/raw chains) | **Orphan data branch** written by `.github/workflows/options-history.yml` and read read-only by `src/lib/options/shared-history.server.ts` |

### `origin/data/options-archive` Measured Coverage (Read-Only Snapshot)

Workflow `.github/workflows/options-history.yml` runs `scripts/options-history.mjs` on cron `'8,23,38,53 * * * *'` (target: every 15 minutes, 96 runs/day, 480 API reads/day) against `https://beatcoin-terminal.vercel.app/api/deribit?strict=1&dte=<SCOPE>`.

| Scope | Path | Rows | Bytes | First Timestamp (UTC) | Last Timestamp (UTC) | Span | Inter-Sample Gap (min / avg / max) |
| :--- | :--- | ---: | ---: | :--- | :--- | ---: | :--- |
| `ALL` | `archive/ALL/2026-12.jsonl` | 33 | 22,533 | `2026-12-12 20:01:44Z` | `2026-12-22 01:47:42Z` | 9.24 d | `0.39 h` / `6.93 h` / `21.24 h` |
| `0D` | `archive/0D/2026-12.jsonl` | 33 | 21,303 | `2026-12-12 20:01:45Z` | `2026-12-22 01:47:43Z` | 9.24 d | `0.39 h` / `6.93 h` / `21.24 h` |
| `7D` | `archive/7D/2026-12.jsonl` | 33 | 22,181 | `2026-12-12 20:01:45Z` | `2026-12-22 01:47:43Z` | 9.24 d | `0.39 h` / `6.93 h` / `21.24 h` |
| `14D` | `archive/14D/2026-12.jsonl` | 33 | 22,283 | `2026-12-12 20:01:46Z` | `2026-12-22 01:47:43Z` | 9.24 d | `0.39 h` / `6.93 h` / `21.24 h` |
| `30D` | `archive/30D/2026-12.jsonl` | 33 | 22,414 | `2026-12-12 20:01:46Z` | `2026-12-22 01:47:43Z` | 9.24 d | `0.39 h` / `6.93 h` / `21.24 h` |

- **Total latest tree size:** `110,714` bytes (~`108.1 KiB`) across 5 scopes.
- **Effective capture rate:** `33` rows over `9.24` days vs. ~`887` expected slots at 15-minute cadence (`~3.7%` observed slot yield). Average interval is `6.93 h` with a maximum gap of `21.24 h` — confirming GitHub Actions scheduled cron is heavily throttled / best-effort and cannot be treated as continuous capture.
- **Row schema** (`at`, `spot`, `put`, `call`, `expiry`, `atm`, `move`, `forward`, `interest`): compact derived rankings only; `interest` is currently `[]`, and full raw option chains / Greeks / dealer books are **not** archived here.
- **Separate schema note:** `shared-history.server.ts` validates `third` as optional on `wall` rows, while `scripts/options-history.mjs` currently writes `lab.put.ranking` / `lab.call.ranking` directly from live API output (which must be checked against D.2 `GROSS_SIDE_GEX` vs. directional ranking conventions before mixing pre-D.2 and post-D.2 archive rows).

---

## 2. Status Matrix: R01, R02, R18–R21

Owners follow `docs/ai-coordination/MASTER_PLAN.md`. Hosted Supabase remains **deferred**; no live orders or paid feeds are enabled.

| ID | Release | Scope Summary | Owner | Current Status | Existing Code / Artifacts | Open Gaps & Acceptance Blockers |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **R01** | A | Independent timestamped data capture, retention budget, gap/restart audit | **Codex** (pipeline & audit); **Architect** (host/budget decision) | **PARTIAL** | `.github/workflows/options-history.yml`, `scripts/options-history.mjs`, `origin/data/options-archive`, `src/lib/options/shared-history.server.ts`, `src/lib/options/flow-archive.ts`, `supabase/migrations/20261210_workspace_capture.sql` (`public.btc_chain_history`) | No always-on collector host; GitHub Actions cron yielded only 33 rows / 9.24 d (`~3.7%`). `public.btc_chain_history` migration exists in repo but **hosted Supabase is deferred** (unprovisioned). No durable full-chain options, Binance L2 depth, or aggTrade archive exists. Actual uptime, bytes/day, and restart deduplication on a persistent host remain unverified. |
| **R02** | A | Account UI, auth, isolated cloud layouts, local migration, offline recovery & conflict handling | **Antigravity** (UI/migration/offline); **Architect** (Supabase provisioning) | **PARTIAL / DEFERRED** | `supabase/migrations/20261210_workspace_capture.sql` (`public.chart_workspaces` with RLS `own_workspace` policy, 2 MB JSONB payload cap, `revision` UUID) | **Hosted Supabase deferred.** No live auth, two-device private layout restore, cross-account denial test, or cloud-conflict resolution has been executed. Local browser persistence (`localStorage`) holds layouts, study templates, D.2 wall prefs, order pins, and D1 alert rules without cloud sync. |
| **R18** | E | Synchronized causal replay reproducing recorded observations (candles, tape, options, visits) | **Antigravity** (replay UI & controls); **Codex** (leakage & parity audit) | **PARTIAL** | `src/lib/replay/historical-replay-engine.ts` (`buildCausalCandlesAtCursor`, `buildReplayFeedCoverage`), `src/lib/replay/replay-clock.ts`, `src/lib/replay/use-replay-store.ts`, `src/lib/replay/__tests__/historical-replay-engine.test.ts`, `src/lib/orderflow/aggregate-trade-replay.ts`, `src/lib/orderflow/replay-calibration.ts` (`UX16.8` deterministic fixtures) | Replay enforces causal bar construction (`BAR_ONLY` or `TRADE` mode) and honest `depthAvailable: false` disclosure, plus deterministic `AggregateTradeTape` replay and fixture calibration. **Missing:** synchronized playback with archived options chain/GEX snapshots (`optionsAvailable: false` for past dates), recorded L2 depth playback, and unified multi-stream replay against captured real-market episodes (not just synthetic fixtures). Perp aggTrades REST history is limited to ~48 h. |
| **R19** | E | Trade journaling, cost-adjusted P&L reconciliation, strategy/research comparison | **Antigravity** (journal & research UI); **Codex** (evaluation & cost audit) | **PARTIAL** | `src/lib/journal/trade-journal-engine.ts` (`TradeJournalEngine`, CSV export with `sanitizeCsvCell`, `btc-terminal-trade-journal-v1`), `src/lib/options/wall-plans.ts` (UTC-day first-fresh/Save/LIVE_PAPER order pins, max 500 local), `src/lib/orderflow/paper-evaluation.ts`, `src/lib/orderflow/jev-graduation.ts` | `TradeJournalEngine` exists locally in `localStorage` with win rate, profit factor, avg R, fees, and CSV export. **Missing:** full linkage to replay-vs-live isolation, missed-fill/abstention/timeout episode logging, reconciled maker/taker + slippage + funding cost model, and cross-session / cross-device durable journal backup. Strategy comparisons lack frozen outcome labels, sample-size sufficiency gates, and uncertainty intervals. |
| **R20** | E | Leakage checks, out-of-sample evaluation, performance audit & release verification | **Codex** (OOS validation, perf audit, release gates); **Antigravity** (UI disclosure & fixes) | **OPEN** | `src/lib/orderflow/replay-calibration.ts` (zero-hindsight fixture runner), `src/lib/options/d2-positioning.test.ts` + `d2-migration.test.ts` (Black-76 / attribution parity), `docs/ai-coordination/D1-PERFORMANCE.md` (60.0 FPS idle, 23.08 MB heap, `toolbarClickMs` `364.39 ms` in headless Edge) | No Python / DuckDB / Parquet offline evaluation pipeline exists in the repo. No purged walk-forward / embargoed OOS split, frozen labeling spec, or multi-hypothesis correction (e.g., DSR/trial count) has been implemented. `toolbarClickMs` (`364.39 ms` in headless Edge) still exceeds `< 100 ms` target. Physical-device acceptance (desktop + mobile touch) remains open across B–D. |
| **R21** | Cross-release (PR #14 base) | Simulated execution ticket, risk sizing, margin, fills, amendments & replay exposure isolation | **Codex** (engine & audit); **Architect** (acceptance) | **PARTIAL** | `.agents/handoffs/core-r21.md` (`637` Vitest at PR #14 head, 26 simulator tests; linear BTC margin model defaulting to 5x leverage, maker target / taker+slippage stop estimates, confirmation-gated drag amendments) | Per `core-r21.md`: open items remain **executable bid/ask fills**, **instrument tick/lot increments**, **material quote-change handling during review**, **partial entry fills**, **audit history**, **cross-device preferences**, **isolation of replay exposure from live-paper state**, **physical touch-device checks**, and **full release verification**. Maintenance tiers, liquidation, funding, and exchange offsets are excluded from the linear margin approximation. |

---

## 3. Existing Relevant Modules (Grounded File Inventory)

- **Replay (`src/lib/replay/`):** `historical-replay-engine.ts`, `replay-clock.ts`, `use-replay-store.ts`, `__tests__/historical-replay-engine.test.ts`.
- **Journal (`src/lib/journal/`):** `trade-journal-engine.ts`, `trade-journal-engine.test.ts`.
- **Order Flow & Research Contracts (`src/lib/orderflow/`):**
  - Tape & replay: `aggregate-trade-tape.ts`, `aggregate-trade-replay.ts`, `aggregate-trade-replay-fixtures.ts`, `aggregate-trade-runtime.ts`, `aggregate-trade.worker.ts`, `aggregate-trade-feed-state.ts`, `use-aggregate-trade-capture.ts`.
  - Evidence & JEV: `evidence-contracts.ts`, `evidence-engine.ts`, `jev-contracts.ts`, `jev-adapter.ts`, `jev-framework.ts`, `jev-graduation.ts`, `paper-evaluation.ts`, `provenance.ts`, `setup-engine.ts`.
  - Calibration & true flow: `replay-calibration.ts`, `true-flow-contracts.ts`, `true-flow.ts`, `true-flow-session.ts`, `desk-metrics.ts`, `level-desk.ts`, `microstructure.ts`, `trade-classifier.ts`, `feature-flags.ts`, `release-d.test.ts`.
- **Options Archive & D.2 Positioning (`src/lib/options/`):** `flow-archive.ts` (non-overlapping minute integration, outage reset, 6-hour slice recovery), `shared-history.server.ts` (fetches `origin/data/options-archive` with `revalidate: 300`), `d2-positioning.ts`, `d2-migration.ts`, `wall-history.ts`, `wall-plans.ts`, `mark-check.ts`, `net-drift.ts`, `drift-change.ts`, `options-lab.ts`.
- **Database Migration (Deferred):** `supabase/migrations/20261210_workspace_capture.sql` — defines `public.chart_workspaces` (`owner`, `revision`, `payload` <= 2 MB, RLS) and `public.btc_chain_history` (`slot`, `received_at`, `spot`, `contracts`, `walls`, `version`, RLS `service_role` only).
- **Automated Sampler:** `.github/workflows/options-history.yml` + `scripts/options-history.mjs`.

---

## 4. Data Sources, Free-Tier Limits & Known Gaps

| Area | Source / Mechanism | Observed Limit / Ceiling | Impact & Current Mitigation |
| :--- | :--- | :--- | :--- |
| **Binance Historical Candles & aggTrades** | Public Binance REST / direct browser fallback | Perp (`BTCUSDT.P`) aggTrades REST limited to **last ~48 h** (`use-replay-store` / `historical-replay-engine.ts`); Spot retains older ticks | Replay older than ~48 h on Perp automatically degrades to `BAR_ONLY` with explicit disclosure summary. |
| **Release D Footprint Backfill** | Binance REST aggTrades paginated by `fromId` | **4,000-print ceiling** (up to 4 pages × 1,000 aggregate trades per candle, up to 1 h window; `.agents/handoffs/release-d.md`) | High-volatility candles exceeding 4,000 aggTrades remain explicitly flagged as incomplete; no synthetic anatomy substitution. |
| **Release D Live Observed L2 Depth** | Binance sequenced depth WebSocket (browser memory) | **120-frame in-memory ring buffer** per open scope, up to **50 price levels per side**; no durable storage | Zero historical L2 archive in Binance REST or repo; sequence gaps suppress delta claims (`GAP_UNAVAILABLE`); `liquidityHeatmap` defaults OFF for fresh workspaces (D1.12). |
| **Release D Alerts & Visit Monitoring** | Local browser storage (`btc-flow-d1*`) | Requires **matching chart tab open and active**; max **400 recent alert events** per scope | Browser background tab throttling, multi-tab sync, and mobile notification permissions require field checks. Telegram, email, and closed-browser push remain disabled pending zero-cost service & user config. |
| **Deribit Options Public Ranking Archive** | GitHub Actions cron → `origin/data/options-archive` | **Throttled cron** (`33` rows across `9.24 d`, avg gap `6.93 h`, max `21.24 h`); derived rankings only (no raw chain/Greeks/IV surface); Git history bloat if scaled | Best-effort snapshot archive only. Budget ~15 MB / 31 days at target 15-min rate, but actual reliability is `~3.7%`. Local pins (`wall-plans.ts`) cap at newest 500 per browser/scope. |
| **Deribit Options Open Interest & Marks** | Live Deribit public API | Exchange OI updates can lag (`>= 8h` delayed-OI warning in D.2 `attributeGexChange`); 12 Dec mark check passed `1,044` contracts (max err `0.00002537 BTC` vs. `0.0001 BTC` tol) | Delayed OI is disclosed rather than attributed to live positioning; dealer net GEX sign remains an explicit assumption (`inventoryObserved: false`). |
| **Binance Minute Reconciliation** | 14 sampled closed minutes (20:32–20:38 UTC, 12 Dec 2026) | 7/7 spot matched; 5/7 perp matched; 2/7 perp differed by `±0.002 BTC` (unconfirmed) | Small sample does not certify long-term reliability; continuous audit requires persistent capture. |
| **Live Feed / Cloud Hosting** | Vercel free/hobby tier + GitHub Actions + local browser | No always-on collector, no hosted Postgres/Supabase active, no background workers/cron push delivery | Continuous multi-stream capture (options chains, L2 depth, aggTrades) and multi-device sync cannot be promised under current zero-cost serverless setup. |
| **Browser Performance** | Headless Edge CDP (`D1-PERFORMANCE.md`, `1440×900`) | Idle `60.0 FPS` / `23.08 MB` heap PASS; `toolbarClickMs` = **`364.39 ms`** (above `< 100 ms` target) | Functional but warrants profiling during Release E performance audit (`R20`). |

---

## 5. Unresolved External & Architect Decisions Required Before Final Validation

1. **Hosted Supabase / Cloud Storage (R01, R02):** Decide whether to stay local-only indefinitely or provision free-tier Supabase (applying `supabase/migrations/20261210_workspace_capture.sql` for `chart_workspaces` and `btc_chain_history`) and define retention/byte-per-day limits.
2. **Continuous Capture Host & Storage Budget (R01, R18):** Choose an always-on capture host (if continuous options-chain, aggTrade, and L2 capture is required) or formally scope Release E replay/validation to **best-effort local captures + the sparse GitHub archive + Binance historical REST**. Decide whether to keep `origin/data/options-archive` on GitHub Actions despite `~3.7%` cron yield, and confirm schema compatibility across pre-D.2 vs. post-D.2 rows (`gross` / `directional` / `third`).
3. **Offline Research Stack (`E.03+`, `R20`):** Confirm whether Python/Parquet/DuckDB offline research tooling stays out-of-repo (or on the separate `origin/agent/quant-models` track) or enters this repository in later Release E tasks.
4. **Frozen Outcome-Labeling Specification (R18, R19, R20):** Lock exact pre-registered rules before evaluating any edge: episode grouping/quiet period, level-visit tolerance (`±bps`), reclaim/acceptance/failure/timeout horizons, and mandatory inclusion of missed fills, failures, and abstentions.
5. **Purged Walk-Forward Split & Cost Assumptions (R19, R20, R21):** Freeze train/validation/test cutoffs, purge/embargo gap duration, minimum sample-size thresholds, maker/taker fees, adverse stop slippage, funding assumptions, and multiple-testing disclosure format so insufficient evidence stays explicitly `OPEN`.
6. **External Alert Delivery Policy (Release D follow-up):** Keep Telegram, email, and closed-browser push disabled unless the Architect supplies a verified zero-cost service and credentials.
7. **Field & Physical-Device Acceptance (B, C, D, R21):** Schedule human verification on real desktop + mobile touch devices (including live `08:00 UTC` options expiry rollover, background-tab alert suspension, multi-tab behavior, and R21 ticket/amendment flows).

---

*Grounded directly in repo files and read-only git inspection on `9ff2278` (no code modified, no commits made).*
