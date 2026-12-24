# Forward testing BTC call and put walls

Open **Major Walls** in the terminal header, then **Validation**. The scanner runs while the live terminal receives fresh data, even with the dialog closed. Browser suspension, closed tabs, offline sessions, demo and replay cannot supply new forecasts. No central service is provisioned. IndexedDB keeps the latest 24 hours of minute samples and up to 5,000 touched events per venue, expiry selection and wall-count pair. Export the filtered tests as JSON before clearing browser data. A reload needs new matching snapshots before changes are available.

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
