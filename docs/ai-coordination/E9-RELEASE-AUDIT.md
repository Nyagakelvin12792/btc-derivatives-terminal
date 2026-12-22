# Release E.09 — Performance, Recording Loss, Outage Resilience & Rollback Audit

**Branch**: `agent/gemini-e-evidence`
**Base SHA**: `9ff2278` (PR #29 Release D.1 + PR #30 Release D.2 merged to `main`)
**Scope**: Release E (`E.01`–`E.09`) / R20 quality gates

---

## 1. Performance & Responsiveness Benchmarks

| Surface / Pipeline | Measured Value | Source Artifact | Status vs Target |
| :--- | :--- | :--- | :--- |
| Idle UI Frame Cadence (`1440x900` dark, `msedge`) | **`60.0 FPS` / `16.67 ms` avg (`16.9 ms` max)** | [`D1-PERFORMANCE.md`](./D1-PERFORMANCE.md) | Meets `~60 FPS` (`<= 16.7 ms` avg) |
| Chart Pan / Drag (`15` steps + release) | **`25` `LayoutCount` deltas / `1833.89 ms`** | [`d1-final-metrics.json`](./d1-final-metrics.json) | `-65.8%` vs baseline (`73` layouts) |
| Crosshair Sweep (`8` moves + rAF) | **`361.20 ms`** | [`d1-final-metrics.json`](./d1-final-metrics.json) | `-76.6%` vs baseline (`1541.25 ms`) |
| Toolbar `Indicators` Click | **`364.39 ms`** | [`d1-final-metrics.json`](./d1-final-metrics.json) | **Open caveat**: exceeds `< 100 ms` aspirational budget in headless Edge |
| JS Heap Used (post-drag) | **`23.08 MB`** | [`d1-final-metrics.json`](./d1-final-metrics.json) | `-60.2%` vs baseline (`57.98 MB`), bounded |
| Parquet ZSTD Write (`72,000` rows/hr) | **`403.74 ms`** (`14.65×` compression, `0.793 GiB`/30d) | [`E3-ARCHIVE-BENCHMARK.md`](./E3-ARCHIVE-BENCHMARK.md) | `~16×` faster than gzip JSONL (`6,478.65 ms`) |
| DuckDB `tick_summary` Query over ZSTD | **Cold `56.3 ms`, warm median `24.1 ms`** | [`E3-ARCHIVE-BENCHMARK.md`](./E3-ARCHIVE-BENCHMARK.md) | Sub-60 ms on 60k-tick busy hour |

---

## 2. Recording Loss, Gap Integrity & Outage Behavior

- **Remote Options Archive (`origin/data/options-archive`)**: `33` rows per scope (`ALL`, `0D`, `7D`, `14D`, `30D`) over `9.24` days (`2026-12-12 20:01:44Z`–`2026-12-22 01:47:43Z`), average gap `6.93h`, max gap `21.24h` (`~3.7%` yield vs 15-min GitHub Actions cron target). Documented honestly in [`E-evidence.md`](./E-evidence.md); continuous capture requires an always-on host (future work).
- **Order-Flow Backfill Ceiling (`E.03`)**: `repairCandlePrintsBounded` lifts the Release D `4,000`-print ceiling via bounded `fromId` pagination (`maxPages`, `maxPrints`), deduplicating shared millisecond timestamps and strictly setting `confirmed: false` when truncated, incomplete, or mismatched.
- **Immutable Recording & Out-of-Order Handling (`E.02`)**: `ObservationRecorder` quarantines out-of-order observations, deduplicates repeated IDs, records explicit `RECONNECT`/`GAP`/`UNAVAILABLE` intervals, and preserves `originalWalls` & `settingsSnapshot` immutably.
- **Causal Replay Unknown Handling (`E.04`)**: `slicePanesCausally` hides future candles/revisions/unconfirmed pivots and explicitly returns `{ status: 'UNKNOWN', data: null }` across missing options/depth intervals rather than fabricating or backfilling.
- **Outage Resilience (`tests/ui/e-evidence.pw.ts`)**: Verified simulated `/api/binance/market` `503` outage keeps the terminal booted without unhandled `pageerror`s and surfaces honest `Candles stale` / unavailable status in the footer; Replay bookmarks survive reload paused cleanly.

---

## 3. Open Physical-Device & Field Observations (Not Claimed Passed)

- Real iOS Safari & Android Chrome touch/scroll/gesture acceptance (Releases B, C, D, D.1, D.2, R21).
- Live `08:00 UTC` Deribit expiry rollover monitoring on an always-on session.
- Long-duration (`24h+`) live WebSocket reconnect & memory soak test.
- External push/Telegram alert delivery (disabled until zero-cost service configured).
- Hosted Supabase multi-device sync (`R02` — intentionally deferred).

---

## 4. Rollback Procedure (Zero Data Loss)

All changes ship via standard Git merge commits into `main` (Vercel auto-deploy), preserving every prior commit, localStorage key (`btc-terminal-ui-v1`, `btc-terminal-ux21-v1`, `btc-terminal-replay-v1`, `btc-terminal-drawings-v1`, `btc-extra-anchors-v1`, `btc-study-templates-v1`), and archive branch (`data/options-archive`):

1. **Instant Production Rollback (Vercel)**: Open Vercel project `btc-terminal-codex` → **Deployments** → select previous green commit (`9ff2278` for D.2 or `a0671ed` for D.1) → **Promote to Production** (`< 30 s`, zero rebuild).
2. **Git Revert on `main` (PR-reviewed)**:
   ```bash
   git checkout main && git pull --ff-only origin main
   git revert -m 1 <merge-commit-sha>
   git push origin main
   ```
3. **Never** force-push `main`, delete `data/options-archive`, or wipe user `localStorage` / IndexedDB keys.
