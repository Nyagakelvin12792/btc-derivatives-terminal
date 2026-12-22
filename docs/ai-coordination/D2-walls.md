# D2.01 Read-Only Code Audit: Options Positioning & Wall Migration

- **Branch:** `agent/gemini-d2-options`
- **Base SHA:** `a0671ed`
- **Task:** `D2.01` (read-only code audit only)
- **Scope:** Zero modifications to any protected or source files (`src/lib/options/options-lab.ts`, `src/lib/quant/engine.ts`, `src/lib/options/wall-history.ts`, `src/components/terminal/OptionsLab.tsx`, `src/components/terminal/OptionsHistory.tsx`, `src/lib/amt/jev-options-context.ts`, `STATE.md`, `LOOP.md`, `PROGRESS.md`). Only this document was written.
- **Files audited in full:**
  - `src/lib/options/options-lab.ts` (198 lines)
  - `src/lib/quant/engine.ts` (136 lines)
  - `src/lib/options/wall-history.ts` (118 lines)
  - `src/components/terminal/OptionsLab.tsx` (481 lines)
  - `src/components/terminal/OptionsHistory.tsx` (382 lines)
  - `src/lib/amt/jev-options-context.ts` (89 lines)
- **Supporting files inspected read-only for caller/formula verification:**
  - `src/lib/deribit/types.ts` (51 lines)
  - `src/lib/options/observations.ts` (56 lines)
  - `src/lib/options/mark-check.ts` (45 lines)
  - `src/lib/options/portfolio-check.ts` (66 lines)
  - `src/app/api/options/vol-history/route.ts` (9 lines)
  - `src/lib/terrain/engine.ts` (lines 80–125, 230–415)
  - `src/components/terminal/MarketStructureChart.tsx` (lines 3718–3745)
  - `src/lib/options/options-lab.test.ts` (lines 1–80)
  - `LOOP.md` (167 lines)

---

## 1. Existing Strike Ranking Logic (`rank()` in `src/lib/options/options-lab.ts:42-68`)

### Input & aggregation
`optionsLab(rows, spot, asOf)` (`options-lab.ts:69-118`) aggregates `Exposure[]` (`{ option, rawDelta, gexExposure }`) into a `Map<number, Strike>` where:

```ts
export type Strike = { strike: number; call: number; put: number; callGex: number; putGex: number };
```

Rows with `o.tte <= 0 || o.ivDecimal <= 0` are excluded from `byExpiry`, `strikes` (`ladder`), `factors`, and `interest` (`options-lab.ts:74`). Each eligible option adds `o.openInterest` to `entry[o.type]` and `r.gexExposure` to `entry[o.type === 'call' ? 'callGex' : 'putGex']` (`options-lab.ts:78-79`).

### Fallback loop & selection order
`rank(rows: Strike[], side: OptionType, spot: number)` (`options-lab.ts:42-68`) sets `sign = side === 'call' ? 1 : -1` and executes a nested **net-first, directional-first** fallback loop:

```ts
for (const gross of [false, true])
    for (const directional of [true, false]) {
        const candidates = pool(gross, directional);
        if (!candidates.length) continue;
        const [leader, runner] = candidates;
        return {
            leader,
            runner: runner ?? null,
            third: candidates[2] ?? null,
            gross,
            directional,
            margin: runner ? ((leader.score - runner.score) / leader.score) * 100 : null,
        };
    }
return null;
```

Exact 4-step precedence order:
1. `gross = false, directional = true` — **Net strike GEX** (`callGex + putGex`), eligible only if `sign * (strike - spot) >= 0` (calls `>= spot`, puts `<= spot`) and `score > 0`.
2. `gross = false, directional = false` — **Net strike GEX** across **all strikes** with `score > 0`.
3. `gross = true, directional = true` — **Gross side GEX** (`callGex` for calls, `putGex` for puts, multiplied by `sign` so both sides yield positive magnitude), eligible only on the corresponding side of spot (`sign * (strike - spot) >= 0`) with `score > 0`.
4. `gross = true, directional = false` — **Gross side GEX** across **all strikes** with `score > 0`.
5. Returns `null` if no candidate has `score > 0`.

### Scoring, ranking slots, margin, and ties
- **Score formula:** `sign * (gross ? r[side === 'call' ? 'callGex' : 'putGex'] : r.callGex + r.putGex)` (`options-lab.ts:49`).
  - Because `callGex >= 0` and `putGex <= 0` under the assumed sign convention, `sign * callGex` and `sign * putGex` are both positive magnitudes when `gross = true`.
  - When `gross = false`, calls require `callGex + putGex > 0` and puts require `callGex + putGex < 0`.
- **Sorting:** `.sort((a, b) => b.score - a.score)` (`options-lab.ts:52`). There is **no explicit tie-breaker**; equal scores preserve `Map` insertion order from `rows` (ECMAScript stable sort).
- **Leader / runner / third:**
  - `leader`: `candidates[0]` (`{ strike, oi: r[side], score }`)
  - `runner`: `candidates[1] ?? null`
  - `third`: `candidates[2] ?? null`
- **Margin formula (`options-lab.ts:64`):**
  $$\text{margin} = \frac{\text{leader.score} - \text{runner.score}}{\text{leader.score}} \times 100$$
  Returns `null` if there is no `runner`.
  - Relationship to `D2.08` competition ratio $R = \frac{|\text{runner}|}{|\text{leader}|}$: $\text{margin} = 100 \times (1 - R)$.
  - Existing UI/log competition flag (`options-lab.ts:159`, `options-lab.ts:189`, `OptionsLab.tsx:81`): `wall.margin !== null && wall.margin <= 10`, equivalent to $R \ge 0.90$.
- **Parity with `terrain/engine.ts`:** `calculateCallWall()` (`src/lib/terrain/engine.ts:345-362`) and `calculatePutWall()` (`src/lib/terrain/engine.ts:368-385`) mirror the exact same 4-step net-first/directional-first fallback, except:
  - `terrain/engine.ts` picks the max/min via `reduce` with strict `>` / `<`, and on empty positive/negative net+gross sets falls back to `pickMaxCall(strikes)` / `pickMinPut(strikes)` returning `{ strike: best.strike, exposure: 0 }` instead of `null`.
  - `terrain/engine.ts` does **not** return `runner`, `third`, `gross`, `directional`, `margin`, or `oi`.

---

## 2. OI Extraction, Expiry Scope, Timestamps, Units, and Sign Assumptions

### OI extraction
- **Per-side largest OI (`options-lab.ts:92-95`):**
  ```ts
  function side(k: OptionType) {
      const top = ladder.filter((r) => r[k] > 0).sort((a, b) => b[k] - a[k])[0];
      return { ranking: rank(ladder, k, spot), oiWall: top?.strike ?? null, oi: top?.[k] ?? null };
  }
  ```
  - `lab.call.oiWall` / `lab.put.oiWall`: strike with the largest eligible side OI (`> 0`).
  - `lab.call.oi` / `lab.put.oi`: that strike's eligible OI in BTC (no runner-up, third, share, or tie-breaker).
  - Note: Only contracts passing `o.tte > 0 && o.ivDecimal > 0` are included in `ladder` (`options-lab.ts:74`, disclosed in `OptionsLab.tsx:288`).
- **`interest` tuples (`options-lab.ts:114`):**
  - `[strike, round(callOI), round(putOI)]` where `round(x) = Math.round(x * 1e6) / 1e6` (`options-lab.ts:6`).
  - `inspectWall()` looks up OI deltas by matching `v[0] === strike` and selecting index `1` (`call`) or `2` (`put`) (`options-lab.ts:144-145`).
  - `compact()` (`wall-history.ts:110-118`) strips `interest` down to at most the 4 strikes in `{ call.leader, call.runner, put.leader, put.runner }`.
- **`factors` tuples (`options-lab.ts:103-113`):**
  - `[strike, Number(o.type === 'put'), +o.expiryDate, o.openInterest, o.ivDecimal, (o.underlyingPrice ?? spot) / spot, o.tte]`
  - Commented in `wall-history.ts:5` as: `K, put flag, maturity UTC, OI BTC, sigma, F/S, normalized year fraction`.

### Expiry scope
- **`optionsLab.terms` (`options-lab.ts:83`):** Groups filtered `rows` by `o.expiryStr` into `byExpiry: Map<string, Exposure[]>`, computes `tenor(group, spot)` (`options-lab.ts:17-40`) per expiry, and sorts ascending by `days` (`o.tte * 365`).
  - Each `tenor` entry contains `{ expiry, days, forward, atm, smile: [p10, p25, p, c, c25, c10], rr25, rr10, move }`.
  - `smile` uses `interpolate()` (`options-lab.ts:7-16`), returning `null` if the target delta (`0.1`, `0.25`) or strike (`f`) is unbracketed.
  - `forward` uses `rows[0].option.underlyingPrice ?? spot` (only inspects the first option in the expiry group, assuming uniform forward per expiry).
- **Front expiry in `observe()` (`options-lab.ts:121-134`):** `lab.terms[0].expiry` is recorded in `Observation` alongside `atm`, `move`, and `forward`. Note that `lab.call.ranking`, `lab.put.ranking`, and `lab.interest` aggregate **all** expiries passed into `optionsLab()` (already filtered upstream by the selected scope/DTE filter).
- **`scope` in `OptionsLab.tsx` / `Archive` (`OptionsLab.tsx:39`, `CalmMarketTerminal.tsx:1489`):**
  - `scope` is `${dteFilter} · ${exactFlow}` (when `exactFlow` is set) or `dteFilter`.
  - Storage key is `btc-wall-c1:${scope}` in IndexedDB (`btc-wall-observations-v2`), and pin key is `btc-wall-pin:${scope}` in `localStorage`.
  - Remote shared archive (`OptionsHistory.tsx:140`) is only offered for `['ALL', '0D', '7D', '14D', '30D']` via `/api/options/wall-archive?month=${month}&dte=${scope}`.
- **`dteBucket` in `JevOptionsContext` (`src/lib/amt/jev-options-context.ts:28,42,54`):**
  - Passed as `dteFilter` from `MarketStructureChart.tsx:3726`.
  - Strictly gates both `ivObserved` (`iv.dteBucket === dteBucket`) and `driftAvailable` (`drift.dteBucket === dteBucket`).
  - Explicitly notes `"Reported bucket ${dteBucket}; trade expiry filtering is not verified."` (`jev-options-context.ts:71`).

### Timestamps
| Field | Source | Type / Units | Semantics |
|---|---|---|---|
| `lab.asOf` | `options-lab.ts:69,97` | epoch ms | Snapshot observation time (`params.now.getTime()` from `terrain/engine.ts:251`). |
| `obs.at` | `options-lab.ts:124` | epoch ms | Copied from `lab.asOf` on `observe()`. |
| `since` | `options-lab.ts:141-143,155` | epoch ms | Earliest contiguous observation in the current leader run, broken whenever `rows[i].at - rows[i - 1].at > 120000` (2 min). |
| `o.expiryDate` | `options-lab.ts:108`, `mark-check.ts:23` | `Date` (`+o.expiryDate` ms) | Maturity timestamp in UTC ms. |
| `o.markTime` | `mark-check.ts:33` | epoch ms \| `null` | Exchange book/mark timestamp used in `markCheck` diagnostics. |
| `explain.from` | `wall-history.ts:65` | epoch ms | `a.asOf` of the prior frame used for attribution. |
| `dailyRank.at` | `wall-history.ts:83,102` | epoch ms | Midnight UTC `cutoff = Math.floor(now / 86400000) * 86400000`. |
| `observedAt` | `jev-options-context.ts:29,34` | epoch ms | `Date.parse(data.timestamp)`. |
| `drift.fetchedAt` | `jev-options-context.ts:55,57`, `OptionsLab.tsx:448,454` | ISO string (parsed ms) | Time Net Drift snapshot was fetched. |
| `sampleStartMs` / `sampleEndMs` | `jev-options-context.ts:51-53` | epoch ms \| `null` | First series bucket timestamp and latest `recentPrints` timestamp. |
| `clock` | `OptionsLab.tsx:45-48` | epoch ms | Local UI timer ticking every `15_000` ms for staleness checks (`validFlow` and `90_000` ms capture/tape gates). |

### Units & formula reconciliation
| Quantity | Exact Location | Formula / Units | Notes / Discrepancies |
|---|---|---|---|
| Open interest (`openInterest`) | `deribit/types.ts:12,38`, `options-lab.ts:78` | BTC (`BtcOpenInterest`) | Underlying-equivalent BTC. Rounded to 6 decimals in `interest` tuples. |
| IV (`ivDecimal` vs `ivPercent`) | `deribit/types.ts:10-11,39-40` | Decimal (`0.65`) in Black-76 & `factors`; Percent (`65`) in `tenor.smile`, `atm`, `rr25`, `rr10`, `realized()` | `tenor.move = ((f * atm) / 100) * Math.sqrt(o.tte)` converts percent back to decimal (`options-lab.ts:38`). `realized()` multiplies annualized log-return vol by `100` (`options-lab.ts:174`). |
| Time to expiry (`tte`) | `deribit/types.ts:9,37`, `options-lab.ts:32,86` | Year fraction, ACT/365 (`days = tte * 365`) | `OptionsLab.tsx:435-436` documents a 15-minute minimum tenor floor and 5–300% IV clip bounds applied upstream; `mark-check.ts:23-24` skips contracts with `+expiryDate - asOf < 900000` or `o.clipped`. |
| Black-76 Greeks | `quant/engine.ts:77-115` | `rate = 0` (`DERIBIT_BLACK76_RATE = 0`), `disc = exp(-rT)` | Uses `forward` (`F`). `gamma = disc * N'(d1) / (F * iv * sqrt(T))`. `delta` in option units, `vanna` per unit decimal IV, `charm = -d(Delta)/d(T)` per year. |
| BSM Greeks (legacy) | `quant/engine.ts:35-70` | Uses `spot` (`S`) and `rate` | Exported as `calculateGreeks`; not used in `optionsLab`, `wall-history`, or `portfolio-check`. |
| **GEX per 1% move (`calculateNetGEX`)** | `quant/engine.ts:117-136` | `sign * gamma * OI * (spot * spot) * 0.01` (USD / 1%) | **Formula mismatch vs terrain/lab!** Uses `spot²`. |
| **GEX per 1% move (terrain / lab / history / portfolio)** | `terrain/engine.ts:101`, `options-lab.ts:90`, `wall-history.ts:34-38`, `portfolio-check.ts:39` | `sign * gamma * OI * forward * spot * 0.01` (USD / 1%) | Uses `F * S * 0.01` (consistent with Black-76 gamma w.r.t. forward `F`: 1% move in `F` changes BTC delta by `gamma * 0.01 * F`, valued at spot `S`). Reconciling `spot²` vs `F * S` is mandatory in `D2.03`. |
| Forward vs Spot | `options-lab.ts:19,88,111,116`, `wall-history.ts:31` | `forward = o.underlyingPrice ?? spot`, basis ratio `F / S` | When `underlyingPrice` is missing/falsy, silently falls back to `spot` (counted in `lab.spotFallback`). |
| Vanna / Charm exposure | `terrain/engine.ts:104-122`, `OptionsLab.tsx:392-393` | Vanna: `sign * vanna * OI * spot * 0.01` (USD / IV pt). Charm: `sign * charm * OI * spot / 365` (USD / day). | Displayed on `Gamma` tab. |
| Mark check | `mark-check.ts:4-45` | Inverse BTC premium `premium(F, K, T, iv, isPut).price / F` vs `o.markBtc`, tol `0.0001` BTC | Checks pricing consistency only; does not measure dealer inventory. |
| Realized volatility (`realized`) | `options-lab.ts:165-175` | `sqrt(sum(ln(c_i/c_{i-1})²) * 365 * 86400 / (n * step)) * 100` (%) | Strict contiguous-bar check (`diff === step`), rejects future bars (`time + step <= at / 1000`), requires `n >= 2`, `end >= n`, and staleness `< 2 * step`. |

### Sign assumptions & caveats
- **Hardcoded sign convention:**
  - `calculateNetGEX` (`quant/engine.ts:135`): `type === 'call' ? dollarGex : -dollarGex` (`call = +1`, `put = -1`).
  - `terrain/engine.ts:82-84`: `positionSign(type)` returns `1` for calls, `-1` for puts.
  - `options-lab.ts:43,90`: `sign = side === 'call' ? 1 : -1` and `(o.type === 'call' ? 1 : -1)`.
  - `wall-history.ts:29`: `(strike === k ? 1 : -1) * (side === 'call' ? 1 : -1) * (put ? -1 : 1)`.
  - `portfolio-check.ts:37,43`: `(put ? -1 : 1)`.
- **Dealer inventory caveat:** Real dealer inventory is **not** observed. Both long calls and long puts have positive gamma. The codebase treats `call = +1, put = -1` purely as an assumption (assuming customers are net long calls / dealers short? or dealers long calls / short puts — note `OptionsLab.tsx:385,437-438` displays `Reversed signs` `-summary.netGex` and explicitly states `"Calls positive, puts negative by assumption. Dealer positions are unknown."`).
- **8-hour Deribit OI delay:** Disclosed in `OptionsLab.tsx:134` (`"OI delayed 8h"`), `OptionsLab.tsx:288-289` (`"Public OI is delayed eight hours. A fresh mark does not establish fresh positioning."`), and `jev-options-context.ts:65` (`"OI has an 8-hour reporting delay, not live dealer inventory."`).

---

## 3. Existing `wall-history.ts`, `Observation` Logs, `OptionsHistory`, and `JevOptionsContext`

### `wall-history.ts` attribution & helpers (`src/lib/options/wall-history.ts`)
1. **`explain(a: Frame, b: Frame, side: Side)` (`wall-history.ts:7-79`):**
   - `Frame = Pick<Lab, 'spot' | 'asOf' | 'factors' | 'call' | 'put'>`.
   - Returns `null` if either ranking is null, either `factors` array is empty, `a.asOf >= b.asOf`, or no `rival` exists.
   - Chooses `k = current.leader.strike` and `rival = old.leader.strike === k ? current.runner?.strike : old.leader.strike`.
   - Filters each frame's `factors` to rows where strike is `k` or `rival`, and when `current.gross` is `true`, only the matching option side (`r[1] === Number(side === 'put')`). Keys rows by `${strike}/${putFlag}/${expiryMs}`.
   - Evaluates `score(s, r)` with `f = s * r[5]` using Black-76 gamma (`rate = 0`) and `sign = (strike === k ? 1 : -1) * (side === 'call' ? 1 : -1) * (put ? -1 : 1)`.
   - Decomposes the change `end - start` across matched contract IDs via **sequential repricing** in fixed order:
     1. `spot` (updates `s` from `a.spot` to `b.spot` while holding `F/S` constant)
     2. `basis` (updates `r[5]` `F/S`)
     3. `time` (updates `r[6]` `tte`)
     4. `iv` (updates `r[4]` `ivDecimal`)
     5. `oi` (updates `r[3]` `openInterest`)
   - Unmatched contract IDs:
     - If present in `a` only and `expiry <= b.asOf` → `parts.expired`
     - Otherwise (newly listed, disappeared before expiry, IV-filtered out, or expiry scope change) → `parts.composition`
   - Outputs `{ from: a.asOf, k, rival, start, end, parts, residual, changedRule, crossed }`, where:
     - `residual = end - start - sum(parts)`
     - `changedRule = old.directional !== current.directional || old.gross !== current.gross`
     - `crossed` is `true` if spot crossed either `k` or `rival` between `a.spot` and `b.spot`.
   - Exported type: `export type Evidence = Partial<Record<Side, ReturnType<typeof explain>>>;` (`wall-history.ts:80`).
2. **`dailyRank(candles, now)` (`wall-history.ts:81-109`):**
   - Consumed by `/api/options/vol-history` (`src/app/api/options/vol-history/route.ts:2,5`) and rendered by `DvolHistory` (`OptionsHistory.tsx:52-102`).
   - Filters UTC midnight-aligned (`timestampMs % 86400000 === 0`) closed days in `[cutoff - 366d, cutoff)`, deduplicates via `Map`, checks latest close is strictly `cutoff - 1d`.
   - Returns `{ at: cutoff, value: latest[1], count: prior.length, missing: 365 - prior.length, percentile, points }`; `percentile` is `null` if `prior.length < 20`.
3. **`compact(row: Observation)` (`wall-history.ts:110-118`):**
   - Trims `row.interest` to strikes matching `{ call.leader, call.runner, put.leader, put.runner }`. Note: does **not** retain `third` strike OI.

### `Observation` lifecycle & persistence (`options-lab.ts:120-198`, `observations.ts:1-56`)
- `observe(lab, expiry)` produces `{ at, spot, call: lab.call.ranking, put: lab.put.ranking, expiry, atm, move, forward, interest }` with optional attached `evidence?: Evidence`.
- `appendObservation(rows, next)` (`options-lab.ts:177-198`):
  - Drops out-of-order/duplicate timestamps (`next.at <= last.at`).
  - Throttles unchanged observations to once per `60_000` ms; bypasses throttle if `expiry`, either side's `leader.strike`, `runner?.strike`, or `(margin <= 10)` flag changed.
  - Hard cap: `180` rows per scope. On overflow, preserves `rows[0]` (original first strike) and `anchor` (first observation with matching `expiry && move && forward`), then keeps the newest `179 - keep.length` rows plus `next`.
- `inspectWall(log, side, at)` (`options-lab.ts:135-163`):
  - Filters `log` to `r.at <= at` (no future leakage).
  - Walks backward while `leader.strike` matches and step gap `<= 120_000` ms to compute `since`.
  - Computes `leaderChange`, `runnerChange`, `priorChange` against the immediately preceding observation `rows.at(-2)`.
  - Flags `competing = wall.margin !== null && wall.margin <= 10` and `moved = !!prior && prior !== wall.leader.strike`.
- `capture(key, lab)` (`observations.ts:18-56`):
  - Single IndexedDB `readwrite` transaction per scope in DB `'btc-wall-observations-v2'`, store `'history'`.
  - Migrates legacy `localStorage.getItem(key)` if no IndexedDB record exists yet.
  - Stores `{ rows, last: lab, hours }`. Computes `next.evidence = { put: explain(saved.last, lab, 'put'), call: explain(saved.last, lab, 'call') }` whenever a new row is appended.
  - Appends `compact(next)` to `hours` once per new UTC hour (`Math.floor(at / 3600000)`), capped at `8,784` entries (~1 leap year).

### `OptionsLab.tsx` & `OptionsHistory.tsx` UI surface
- **`OptionsLab.tsx`:**
  - Modal dialog (`<dialog aria-label="Options evidence">`) with 5 tabs: `Walls`, `Volatility`, `Gamma`, `Drift`, `Archive`.
  - Capture gated by `!replay && data.dataMode !== 'DEGRADED' && live && !stale && lab.terms.length && Date.now() - lab.asOf <= 90000` (`OptionsLab.tsx:37,50-52`).
  - `Walls` tab displays `WallPlans` (live, non-stale, non-historical view), snapshot selector (`Latest` or any prior `row`), per-side cards (`inspectWall`), `Breakdown` (`evidence[side]`, falling back to `log.at(-1)?.evidence?.[side]` when viewing `now`), largest OI (`lab[side].oiWall`), `WallTrail`, and explicit caveats.
  - `Volatility` tab shows `DvolHistory`, term-structure table (`Expiry`, `ATM IV`, `10Δ RR`, `25Δ RR`, `RV`, `IV − RV`), frozen vs current expected move consumption, local ATM IV percentile (requires 20 observations), and 6-point smile.
  - `Gamma` tab shows modeled `netGex` and reversed signs, flip crossings (`±30%` scan), vanna/charm, 4 stress cards (`Spot -1%`, `Spot +1%`, `IV +5 pts`, `One day later`), `markCheck` summary, and `Scenarios` (`portfolio-check.ts`).
  - `Drift` tab shows `audit` reconciliation (`matched && verified`, unique/duplicate/rejected/combo counts), cumulative net, `15m Δ`, `60m Δ`, and 90s stale tape warning.
- **`OptionsHistory.tsx`:**
  - `Breakdown`: renders `parts` + `residual` + `crossed` + `changedRule` with explicit sequential-repricing disclaimer.
  - `DvolHistory`: fetches `/api/options/vol-history`, renders 366-day SVG sparkline and percentile summary.
  - `Archive`: `Device` (`hours`, 90-min gap threshold `5_400_000` ms) vs `Shared` (`/api/options/wall-archive`, 22.5-min gap threshold `1_350_000` ms), month picker, `Moves only` filter, JSON export.
  - `WallTrail`: SVG step chart per side, breaks lines on gaps `> 120_000` ms, persists pinned pair in `localStorage['btc-wall-pin:' + scope]`, click-to-pick observation.

### `JevOptionsContext` consumption & gating (`src/lib/amt/jev-options-context.ts`)
- **Freshness constants & helpers (`jev-options-context.ts:6-8`):**
  - `MAX_AGE_MS = 120_000` (2 minutes).
  - `fresh(timestamp, now)`: `Number.isFinite(timestamp) && timestamp <= now && now - timestamp <= MAX_AGE_MS` (rejects non-finite, future, and >120s-old timestamps).
  - `positive(n)`: `typeof n === 'number' && Number.isFinite(n) && n > 0`.
- **Wall consumption (`jev-options-context.ts:29-37`):**
  - `available = enabled && data.dataMode === 'LIVE' && fresh(Date.parse(data.timestamp), nowMs)`.
  - Consumes `data.keyLevels?.callWall?.strike` (`OPTIONS_CALL`) and `data.keyLevels?.putWall?.strike` (`OPTIONS_PUT`) — does **not** consume `data.lab` at all.
- **IV expected-move gating (`jev-options-context.ts:38-49`):**
  - `ivObserved` requires:
    - At least 1 observed cell with finite `iv` among the 10 nearest-to-spot cells of `data.surfaceGrid`, and **all** of those filtered cells strictly `> 0`.
    - `iv.source === 'DERIBIT_LIVE'`.
    - `iv.dteBucket === dteBucket`.
    - `fresh(iv.timestampMs, nowMs)`.
    - `positive(iv.atmIvPct) && positive(iv.expectedMove1SigmaUsd)`.
  - When true, emits `iv-em-upper-1`, `iv-em-lower-1`, `iv-em-upper-2`, `iv-em-lower-2` (`IV_EXPECTED_MOVE`).
- **Drift gating (`jev-options-context.ts:50-61`):**
  - `driftAvailable` requires: `enabled`, `drift != null`, `drift.dteBucket === dteBucket`, `fresh(Date.parse(drift.fetchedAt), nowMs)`, non-null `sampleStartMs` (`series[0]?.timestampMs`) and `sampleEndMs` (`max(recentPrints.timestampMs)`), `sampleStartMs <= sampleEndMs`, `fresh(sampleEndMs, nowMs)`, every print timestamp finite and `<= Date.parse(drift.fetchedAt)`, every series timestamp finite, `<= nowMs`, and monotonically non-decreasing, finite `drift.netDriftUsd`, and finite `drift.tradeCount > 0`.
  - Sets `bias` to `'UNAVAILABLE' | 'POSITIVE' | 'NEGATIVE' | 'BALANCED'`.
- **Narrative helper (`describeJevOptionsContext`, lines 78–89):**
  - Lists context levels within `0.10%` (`0.001`) of `reference`, notes signed premium-flow alignment (`supporting`/`opposing`/`balanced`) without treating premium flow as delta exposure or standalone entry/veto.
- **Caller (`MarketStructureChart.tsx:3725-3727`):**
  - Passes `enabled = dataMode === 'LIVE' && !replayActive && todayUtcOpen !== undefined` and `dteBucket = dteFilter`.

---

## 4. Non-Breaking Integration & Preservation Plan (`D2.02`–`D2.10`)

To satisfy `D2.02`–`D2.10` with **zero regression** to existing `wall-history`, `Observation` logs, `OptionsHistory`, `WallTrail`, `Archive`, `WallPlans`, or `JevOptionsContext`:

1. **Additive pure modules first (zero edits to existing protected contracts):**
   - Keep `options-lab.ts`, `wall-history.ts`, and `quant/engine.ts` function signatures and return shapes intact. Existing `lab.call.ranking`, `lab.put.ranking`, `lab.factors`, `lab.interest`, `Observation`, `Evidence`, `dailyRank`, `compact`, `calculateBlack76Greeks`, and `calculateNetGEX` stay backward compatible.
   - Add new D.2 ranking/exposure/concentration/competition/attribution modules alongside them (e.g., pure TypeScript helpers under `src/lib/options/`) consuming `NormalizedDeribitOption` and `calculateBlack76Greeks`.
2. **Preserve `Observation` & IndexedDB schema (`btc-wall-observations-v2`):**
   - Never rename or wipe store keys `btc-wall-c1:${scope}` or `localStorage` pins `btc-wall-pin:${scope}`.
   - If new fields are persisted (e.g. venue, ranking metric, concentration %, competition ratio, ratio band, original anchor per metric), make them **optional** properties on `Observation` or write to a separate additive store/versioned field so every existing serialized `Observation` array (including `Device` hourly archives up to 8,784 rows and `Shared` monthly JSON payloads) continues to parse and render in `OptionsHistory` (`Archive`, `WallTrail`, `Breakdown`) unchanged.
   - Keep `appendObservation()`'s `rows[0]` + front-expiry `anchor` retention rule and `compact()` backward compatible; ensure historical `visit` records are immutable (no rewriting prior entries on rank reversal, reload, or filter change).
3. **Preserve `wall-history.ts` `explain()` & `dailyRank()`:**
   - Keep `explain(a, b, side)` untouched for legacy `Evidence` display in `Breakdown` (`OptionsHistory.tsx:13-51`).
   - Implement D2.10's expanded counterfactual attribution (spot, IV, time decay, OI, basis, expiring contracts, **and expiry selection**) as an additive function that reconciles strictly against total change and reports residual, interaction terms, delayed-OI flag, and unidentifiable causes.
   - Do not modify `dailyRank()` (used by `/api/options/vol-history`).
4. **Preserve `JevOptionsContext` & `keyLevels` gating:**
   - Keep `buildJevOptionsContext()`'s existing `MAX_AGE_MS = 120_000`, `fresh()`, `ivObserved`, `driftAvailable`, and `describeJevOptionsContext()` contracts intact.
   - Any future enrichment (passing ranking metric, concentration, competition ratio, or gross-side walls into JEV) should be additive optional fields while preserving `OPTIONS_CALL` / `OPTIONS_PUT` / `IV_EXPECTED_MOVE` gating and the 8h OI delay / unverified-inventory disclosures.
   - Avoid silently changing what `data.keyLevels.callWall` / `putWall` represent unless explicitly switched behind a documented metric/scope contract so existing chart overlays and JEV tests remain consistent.
5. **Reconcile GEX formula explicitly without breaking existing tests:**
   - Existing `quant/engine.test.ts` expects `calculateNetGEX` to use `spot * spot * 0.01`, while `terrain/engine.ts`, `options-lab.ts`, `wall-history.ts`, and `portfolio-check.ts` use `forward * spot * 0.01`.
   - Keep `calculateNetGEX` unchanged during D.2 and document/parameterize the basis-aware exposure formula (`F * S * 0.01` vs `S * S * 0.01`) in the new D2.03 module with explicit unit tests covering contract multiplier, forward vs spot, IV decimal vs percent, expiry, and currency.
6. **UI integration strategy:**
   - Default to two calls and two puts (`C1`, `C2`, `P1`, `P2`) with optional third (`C3`, `P3`) and explicit metric selector (defaulting to **gross side GEX** per `D2.06`), clearly labeled separate from existing legacy net-first fallback views until migrated.
   - Keep existing `OptionsLab` tabs (`Walls`, `Volatility`, `Gamma`, `Drift`, `Archive`) and `OptionsHistory` exports working throughout.

---

## 5. Known Gaps vs `LOOP.md` `D2.02`–`D2.10` Acceptance Criteria

| Task | `LOOP.md` Requirement Summary | Current Codebase Status / Gap |
|---|---|---|
| **D2.02** | Three **independent** rankings (OI, gross side GEX, net GEX); never silently switch metrics or scope; fixture where largest OI ≠ largest gamma. | **Gap:** `rank()` (`options-lab.ts:53-66`) silently falls back from net→gross and directional→all-strikes in one loop. OI only exposes a single `oiWall` (`options-lab.ts:93-94`) with no runner/third/share. No independent metric selector exists. |
| **D2.03** | Independently recompute dollar exposure `gamma × underlying-normalized OI × spot² × 0.01`; reconcile multiplier, underlying vs forward, IV units, expiry, currency; test individual calls/puts, near-ATM short expiries, expired contracts, aggregates. | **Partial / Discrepancy:** `calculateNetGEX` (`quant/engine.ts:134`) uses `spot * spot * 0.01`, whereas `terrain/engine.ts:101`, `options-lab.ts:90`, `wall-history.ts:34-38`, and `portfolio-check.ts:39` use `forward * spot * 0.01`. Also `optionsLab.stress()` (`options-lab.ts:85-91`) iterates unfiltered `rows` and does not guard `o.ivDecimal <= 0` — when `vol = +0.05`, a contract excluded from `ladder`/`factors` could leak into `stress(1, 0.05, 0)`. `lab.spotFallback` (`options-lab.ts:116`) similarly counts skipped rows. |
| **D2.04** | Separate gross exposure from estimated dealer inventory, model uncertainty, and historical reaction frequency; label call+/put− as assumption; check sign sensitivity, missing inventory, missing vs zero exposure; no auto S/R claim. | **Partial:** `OptionsLab.tsx:385,437-438` shows reversed signs and assumption caveats, and `options-lab.ts` labels dealer positions unknown. **Gap:** No structured data separation between market-derived gross exposure, dealer-inventory estimate (`missing`/`unavailable`), uncertainty, and reaction frequency. `rank()` drops zero exposure identically to missing exposure; `terrain/engine.ts:358,381` can emit `{ strike, exposure: 0 }` when no positive/negative strike exists. |
| **D2.05** | Aggregate selected expiries by strike & side; compute `concentration = 100 × |strike GEX| / sum(|same-side GEX|)`; sum to 100% within rounding; zero denom → unavailable; consistent tie resolution. | **Gap:** Not implemented. `rank()` only computes `margin = (leader - runner) / leader * 100`, not share of whole-side exposure. No zero-denominator unavailable state, and no explicit deterministic tie-breaker in `.sort()`. |
| **D2.06** | Default 2 calls + 2 puts (selectable counts, optional 3rd); default gross side GEX; show rank, strike, USD/1%, concentration, persistence; inspect OI change, age, expiry contribution; keep original wall visible; optional migration history. | **Gap:** Currently shows 1 leader (+ runner/third text) using net-first fallback. No selectable count, no concentration %, no per-expiry contribution breakdown per strike, and no toggleable default-gross-side view. Persistence (`since`) exists but resets on gaps >2 min. |
| **D2.07** | Verify illustrative fixture: calls `$55k/$54k/$56k` (`$184M/$126M/$68M`, total `$575M` → `32/22/12%`) and puts `$50k/$52k/$48k` (`$210M/$172M/$81M`, total `$550M` → `38/31/15%`). Never ship fixture values as market data. | **Gap:** Test fixture and concentration calculation do not exist yet. |
| **D2.08** | Track previous, original, current, competing strikes per **venue, expiry, and ranking**; competition ratio `R = |second| / |first|` with unvalidated monitoring bands (`<0.50` dominant, `0.50–<0.75` meaningful, `0.75–0.90` increasing, `>0.90` closely competing); handle ties, missing, zero leader. | **Gap:** `options-lab.ts` tracks `margin` (`100 * (1 - R)`) with only one binary threshold `margin <= 10` (`R >= 0.90`, inclusive vs `> 0.90`). Keyed by `scope` only — **no venue** or **ranking metric** dimension in keys or state. `compact()` drops `third` strike OI. |
| **D2.09** | Replay `$50k` vs `$52k` at `$220M/$110M`, `$205M/$190M`, `$185M/$245M`: one competition warning at 2nd observation, migration only on actual rank reversal, no rewritten visit, no duplicates/false moves after reload, filter change, or stale data. | **Partial:** `options-lab.test.ts:8-44` replays a similar 3-step put sequence (`100` vs `50`, `94`, `122`), confirming competition flag and non-mutated prior snapshot after JSON round-trip. **Gap:** Does not test exact `$220M/$110M` → `$205M/$190M` → `$185M/$245M` values, ratio bands, warning deduplication, or filter-change/stale-data replay isolation. |
| **D2.10** | Attribute changes to spot, IV, time decay, OI, expiring contracts, **and expiry selection**; frozen-input counterfactuals, interactions, residuals reconcile; separate mechanical repricing from observed OI change; flag delayed OI and unidentifiable causes; check spot-only move with constant OI. | **Partial:** `explain()` (`wall-history.ts:7-79`) performs sequential repricing (`spot`, `basis`, `time`, `iv`, `oi`, `expired`, `composition`) and computes `residual`. **Gaps:** (1) Only explains the **pair gap** (`leader - rival`), not single-strike exposure changes; (2) lumps expiry-selection changes, newly listed contracts, and IV-filtered dropouts together under `composition`; (3) uses `current.gross` for both frames rather than isolating rule-change impact; (4) does not separate order-dependent interaction terms from pure counterfactual effects; (5) does not emit structured delayed-OI / unidentifiable-cause flags on the return object; (6) `tenor()` (`options-lab.ts:19`) reads `rows[0].option.underlyingPrice` only. |

### Additional minor findings worth tracking
- `optionsLab.ts:74` vs `stress()` (`options-lab.ts:85-91`): `stress()` does not filter `o.ivDecimal > 0`; under `+0.05` IV shock, excluded zero/negative-IV rows could contribute to `stress[2]`.
- `optionsLab.ts:116`: `spotFallback` counts missing `underlyingPrice` across unfiltered `rows`, potentially overstating substitutes actually used in `ladder`/`factors`.
- `optionsLab.ts:19`: `tenor()` uses `rows[0].option.underlyingPrice ?? spot` assuming all options sharing `expiryStr` have the same forward price.
- `jev-options-context.ts:36-37`: `JevOptionsContext` reads `data.keyLevels.callWall/putWall`, never `data.lab`, so it cannot yet surface concentration %, competition ratios, runner/third strikes, OI deltas, or metric/fallback state.
- `OptionsLab.tsx:167-238`: when viewing `Latest` (`snapshot === now`) before `capture()` finishes persisting `now`, `Breakdown` falls back to `log.at(-1)?.evidence?.[side]` (labeled `Last sample <timestamp>`), which belongs to the prior observation rather than `now`.
