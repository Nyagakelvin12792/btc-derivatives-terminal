# Forward testing BTC call and put walls

Open **Major Walls** in the terminal header, then **Validation**. The **This browser** scanner runs while the live terminal receives fresh data, even with the dialog closed. Browser suspension, closed tabs, offline sessions, demo and replay cannot supply new forecasts. IndexedDB keeps the latest 24 hours of minute samples and up to 5,000 touched events per venue, expiry selection and wall-count pair. Export the filtered tests as JSON before clearing browser data. A reload needs new matching snapshots before changes are available.

## Cloud collection

**Cloud** has one fixed scope, BTCUSDT Binance perpetual with the two largest call and two largest put walls by gross side GEX across all Deribit maturities. This is independent of browser settings. The default scope opens the cloud report when available. Other selections open the local report. Both sources remain selectable, and exports identify the source. Cloud tests never import local samples or count a local test twice.

Supabase Cron calls the production worker once per UTC minute, five seconds after the minute starts. Only the database can issue a ticket. It expires at the minute boundary and can be claimed and committed once. The worker reads closed price bars and live options data. Only pending touches request aggressor prints. The database stores the latest 24 hours of minute observations, a rolling 5,000 wall tests, the prediction queue, cooldowns and the daily fit. The public report contains derived market tests and coverage. No user data, orders or account settings enter it.

The last sample is the UTC minute boundary. The panel flags delays beyond 150 seconds and reports samples, verified 15-minute flow windows and missed completed minutes since startup within the trailing day. A missing flow window suppresses scoring. A failed minute never produces a forecast retroactively. The next successful run can settle earlier forecasts from up to 180 recent closed bars. Missing bars censor outcomes. Exposure changes warm up after interruptions, expiry rollover or a newly ranked strike without matching stored levels.

### Activation and recovery

1. Verify the existing Supabase project matches the terminal configuration. Apply `supabase/migrations/20261224_wall_validation.sql` once as database owner. Confirm that the private schema is excluded from PostgREST and the public RPC functions are available.
2. Deploy the terminal and confirm a ticketless POST to `/api/cron/wall-validation` returns 401. Check the production origin in `wall_private.dispatch()` before enabling the job. The endpoint uses the project's publishable key. It needs no service-role key.
3. Run `scripts/activate-wall-validation.sql` on that same project. This is separate from the daily Vercel snapshot. Budget for 1,440 attempts per day and check remaining project quotas before enabling it.
4. With no terminal open, verify two successive minute advances via `select public.wall_report_v1()->>'last';` and confirm the public report mirrors them. Verify the flow count increases separately. Check the last 15 minutes after warm-up. A successful cron dispatch alone cannot confirm the market data was saved.
5. For missed samples inspect the job's run history, pg_net responses and the Vercel route logs. Never include request credentials in diagnostics. Pause using `select cron.unschedule('btc-wall-validation-v1');` and resume with the activation script. A pause preserves the research history.

## What counts

The Major Walls panel and its journal use gross gamma exposure ranked separately for calls and puts, with the configured counts. The independent chart markers respect the chart's selected ranking. JEV observes current options call and put concentrations only. Other price references can still serve as chart context and targets. Neither chart markers nor historical seven-day summaries supply labels or features to the forward test.

1. At each refresh record the current chain, 5- and 15-minute delta changes, paired OI, gross exposures, exact-strike premium, estimated delta flow and 15 closed one-minute bars of selected-venue volume delta. Estimates use Black-76, with signed delta weighted by OI on each side. Expiry changes, gaps and zero denominators suppress invalid comparisons.
2. Freeze the last available forecast before the next minute starts. Require the last available close and the immediately preceding completed candle close to be outside the 0.10% band but within 0.30%, below calls or above puts. The intervening bar must not touch. Score only when the designated next candle intersects the band. Count one test per strike, then wait at least 60 minutes and for a move beyond 0.30% before rearming.
3. Measure a possible absorption only from aggressor trades inside the band during the touch minute, bracketed by a continuous sequence on the same venue. Require at least 20% imbalance into the wall and a close on the approach side or at the strike. Missing coverage is unknown. This diagnostic is excluded from prediction features.
4. Starting after the touch minute, the first pair of consecutive closes outside the same edge determines hold or break. A penetration through the far edge followed by a hold is a sweep reclaim. Report 15, 30 and 60 minutes separately. Incomplete windows remain pending, missing bars or expiry censor undecided outcomes, and no confirmation by the horizon is unresolved.

## Comparing forecasts

A preserves the direction of the pre-touch Net Drift, estimated Delta Flow and CVD rule. Positive pressure implies a call break or a put hold. No directional agreement means abstention. B adds both delta levels and changes. C adds both OI levels, imbalance and changes. D combines B and C. E also adds GEX and DEX changes. All use the same cases with complete features. The primary comparison is D versus A over 15 minutes. Longer windows rescore those frozen probabilities as sensitivity checks.

Train once per UTC day on prior resolved 15-minute tests with a 76-minute embargo. At least 40 complete cases including ten of each outcome are required to begin fitting. The baseline uses a smoothed historical accuracy by predicted class, floored just above one half to preserve its direction. Added features adjust its log odds using regularized logistic regression. Inputs are bounded and no normalization uses future data. The interface reports paired accuracy, precision by outcome, Brier score, calibration and paired accuracy lift with a deterministic 1,000-replicate whole-day bootstrap after ten UTC days. Adjacent days may still be dependent.

The paper return illustration assumes entry at the next one-minute open only if still inside the band and exit at the horizon close. Unresolved tests with both prices count. Subtract the selected round-trip cost in basis points, initially 14 as an illustrative assumption. No fill, fee schedule or performance is guaranteed.

Review D after 500 paired tests, at least five points of accuracy lift with a positive lower confidence bound, lower Brier score, positive mean return after assumed costs and positive lift across calls, puts, near/far nearest maturity and low/high realized volatility with 30 tests per group. The volatility split is 0.5% root sum of squared log returns across the last 15 closes. Sparse subgroups stay inconclusive. These are research thresholds. No model automatically changes the bias, places an order or enables auto-paper.

## Net Drift

The cumulative chart uses the complete selected premium stream. Exact-strike filtering applies to wall readings only. The archive reconciles overlapping increments once and preserves observed balances across unavailable periods. Verified quiet intervals stay flat. Unknown intervals carry the last balance for display only and remain flagged. Change calculations, crosshair readings, absorption and validation must never treat held points as observations. A failed refresh can display a cached chart with an offline label, while downstream live consumers receive no cached signal.
