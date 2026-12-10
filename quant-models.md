# Quant models implementation

Planning only | agent/quant-models | 10 December 2026

## Mandate

Study BTC level reactions using free data, reproducible calculations and manual simulated execution. Preserve the current terminal when quant is disabled. No model has earned a live performance claim. All boxes below remain open.

Start from main. Coordinate schemas with [Order Flow](https://github.com/Nyagakelvin12792/btc-derivatives-terminal/tree/agent/order-flow-implementation). Merge shared contracts through reviewed changes to main before consuming them across branches. Keep one collector and one replay clock. Never fork the book reconstruction logic.

## First experiment

At the first observed visit to an existing anchored VAL or previous day low, does unusually weak downside impact improve the net result of the existing reclaim rule? Mirror for resistance as a separate prespecified comparison. Record all visits including missed fills, failures and abstentions. Compare the same eligible opportunities with and without the filter. Test wall proximity and regime individually next. Leave TDI and Net Drift as optional incremental tests.

A put wall first reported at $52,000 after a low there never counts as prior confluence. Preserve the earlier $50,000 wall and the timestamp of the change. Track whether the original limit would fill under conservative assumptions. Never move an order automatically.

## JEV architecture

The repository contains the TypeScript chart integration in src/components/terminal/CalmMarketTerminal.tsx, the deterministic evaluateJevLevelCard in src/lib/amt/jev-level-watch.ts and options context in src/lib/amt/jev-options-context.ts. Read docs/strategy/JEV_LEVEL_WATCH_REVIEW.md and recheck call sites at implementation. The review distinguishes the legacy explanatory endpoint. Verify any separate personal script against the same replay before assuming equivalence.

1. Keep TypeScript responsible for chart selection, visit eligibility, freshness, rule explanations and manual tickets. Preserve the independent observation timeframe. The plain rules are the permanent benchmark. A personal strategy script should supply versioned candidate events through an adapter if needed.
2. Run expensive fits offline in Python on existing hardware. Start with versioned Parquet and DuckDB, a scheduled batch job and exported JSON results. No paid API, GPU, language model or permanent inference service required for the first experiment. Local uptime limits coverage. Measure disk, licensing, network and retention before scaling.
3. Compute simple rolling features once beside the collector. For small fitted models export frozen coefficients and transforms with Python versus TypeScript parity fixtures. For heavier models publish timestamped predictions from a separate worker. Avoid training in React or duplicating model logic in scripts.
4. Join results by venue, instrument, visit ID, anchor revision, as-of time and model version. Include input cutoff, available time, expiry, horizon, coverage, units, uncertainty, sample count and reason codes. Validate schemas. Reject future, mismatched, stale or incomplete records. Missing means unavailable. Preserve valid base rules. Never use a model to override a failed feed check.
5. Display one optional evidence row in JEV. Hover reveals observed facts, estimates, contradictory evidence and invalidation. No composite score or extra permanent panel. Feature flag each release. No automatic order placement or order edits.

## Six grouped releases

Estimates are focused engineer-days for one experienced developer with AI assistance, tests and review. Exclude waiting for observations, production infrastructure surprises and optional research. Re-estimate after Q1.

### Q1. Evidence and replay | 5 to 10 days | start alongside capture

- [ ] Inventory existing replay, causal tests, snapshots, bootstrap and backtest utilities. Reuse verified components. Define immutable events with exchange time, receipt time, first availability, sequence, source, revision, coverage and quality. Store raw inputs separately from outcomes.
- [ ] Record approach, first touch, repeated visit, reclaim, acceptance, rejection, timeout and invalidation. Freeze zone tolerance, reset distance, dwell and observation windows before testing. Group repeated touches into episodes.
- [ ] Snapshot manually selected anchors when created or edited, developing profiles, VWAP bands, previous completed extremes, CVD, drift windows, wall rankings and expiries. Record confirmed swing discovery time. Do not reconstruct discretionary choices from future charts.
- [ ] Triple barriers use actual simulated fill, structural stop, target and time exit. Freeze settings before entry. Resolve same-bar collisions with ordered prints or report ambiguous cases and pessimistic bounds. Record unfilled and censored outcomes separately. Store excursions, elapsed time, costs and net R.
- [ ] Gate on deterministic replay, gap fixtures and an identical baseline when quant is disabled. Start forward capture even while DOM rendering is unfinished.

### Q2. Market context | 5 to 10 days

- [ ] Benchmark balance versus directional movement with value overlap, developing POC drift, VWAP slope and directional efficiency. Track volatility separately. Compare HMM or Markov switching using filtered state probabilities. Align state names by training characteristics. Suppress unstable states.
- [ ] Test online change detection against a simple cumulative shift rule. Suggest a second anchor at the last eligible swing. Preserve the original. Score detection delay and false alarms.
- [ ] Fit OU to an explicitly defined anchored log-price deviation. For AR(1) coefficient between zero and one, half-life equals minus sample interval times log(2) divided by log(coefficient). Report uncertainty, stability and separate price movement from anchor movement. Reset on anchor revision. Suppress nonstationary fits.
- [ ] HAR forecasts realized variance from completed daily, weekly and monthly windows. Compare persistence and EWMA using QLIKE and forecast coverage. Align annualization and horizon with IV. The spread includes risk premia.
- [ ] Gate on reproducible frozen forecasts and gains against each simple benchmark. Keep descriptive measures if predictions fail.

### Q3. Order flow and auction response | 6 to 12 days after reliable capture

- [ ] Separate signed executed volume from L2 order flow imbalance. Fit changes in midpoint against OFI conditional on depth, spread and volatility. Estimate slopes using prior observations. Measure unusually small price responses. Test subsequent returns separately from contemporaneous fit.
- [ ] Measure refill latency, recovery fraction, queue imbalance, microprice and spot versus perpetual lead-lag. Align receipt clocks. Distinguish displayed liquidity from executions. Aggregated depth leaves hidden orders and trader intent uncertain.
- [ ] Model approach, test, possible absorption, reclaim, acceptance and continuation. Require observed price evidence for transitions. Preserve competing explanations including exhaustion and withdrawn liquidity.
- [ ] Optional Kalman basis residuals versus rolling spreads. Optional Hawkes trade and liquidation intensities versus simple decayed counts. Check stability, feed sampling and residual diagnostics. Disable during gaps.
- [ ] Gate on sequence recovery tests, depth replay and incremental forward evidence. Candles alone never qualify as book history.

### Q4. Options and wall migration | 5 to 10 days

- [ ] Separate OI leaders, gamma concentrations and IV expected-move bands. Store original, current and competing strikes by expiry, rank gap, spot, forward, IV, OI, expiry clock and model assumptions. Preserve provisional crossings and confirmed migrations with separate timestamps.
- [ ] Reprice under alternate dealer signs. Verify multipliers, currency and exposure per 1% move against finite differences. Attribute migration to OI, spot, IV, time and expiry using frozen-input comparisons. Report interactions and missing inputs. Public OI leaves dealer sign uncertain.
- [ ] Estimate competing outcomes for original touch, migration and reversal. Define mutually exclusive first events, ties, expiry and censoring. Begin with empirical cumulative incidence before survival regression. Keep limit-fill analysis distinct from touches.
- [ ] Standardize skew as put minus call IV at matched absolute delta and tenor. Optional constrained SVI fits total variance against log forward moneyness. Screen stale and wide quotes, sparse wings, calendar and butterfly violations. Compare against interpolation and executable spreads.
- [ ] Gate on a replay where the wall moves after the low. Earlier cards must remain unchanged. Show venue coverage and sign sensitivity.

### Q5. Setup evaluation | 6 to 12 days

- [ ] Begin with base rates, hierarchical Bayesian partial pooling and regularized logistic regression. Update only on newly observed evidence. Avoid multiplying correlated signals as independent likelihoods.
- [ ] Test regularized generalized additive models for nonlinear effects. Consider LightGBM meta-labeling only after simpler models plateau. Existing rules choose direction. Estimate conditional outcome and net expectancy including time exits. Report abstentions and coverage.
- [ ] Compare calibrated probabilities using reliability plots, Brier score and log loss. Optional adaptive conformal intervals require monitored forward coverage and width.
- [ ] Gate on stable incremental improvement, intelligible reasons and withdrawal of unsupported probabilities.

### Q6. Risk and execution research | 4 to 8 days

- [ ] Estimate conditional adverse and favorable excursion quantiles including losses and time exits. Show uncertainty while dragging a stop. Never silently replace structural invalidation.
- [ ] For linear BTC contracts divide the allowed cash loss by adverse entry-to-stop distance plus estimated per-unit costs and slippage, then round down to venue increments. Use instrument-specific payoff for inverse contracts. Reject invalid stops, insufficient margin and minimum sizes exceeding budget. Refresh market, limit and stop-entry estimates before manual confirmation. Stress gaps and partial fills.
- [ ] Compare fixed risk against HAR volatility reductions and expected shortfall (CVaR) caps. Simulate clustered losses with block bootstrap Monte Carlo including daily reset rules and drawdown limits. Optional extreme value tails require adequate exceedances and threshold sensitivity tests.
- [ ] Fractional Kelly remains offline sensitivity research. Never raise configured risk. A stop cannot guarantee a maximum realized loss.
- [ ] Gate on sizing fixtures across directions and order types, timeframe independence and explicit manual confirmation.

## Preventing overfitting

1. Register the hypothesis, decision instant, eligible population, baseline, horizon, costs, metric, minimum useful improvement and rejection conditions before viewing test outcomes. Log every attempted variant including discarded runs.
2. Separate touch-time and reclaim-time predictions. Start outcome measurement after each decision. Use only data available then. Delay labels until resolved. Replay late corrections, outages and edited anchors. Mutating future inputs must leave earlier predictions identical.
3. Reserve the newest contiguous period as a sealed final test. Within earlier history use expanding or rolling chronological folds. Tune in inner training folds only. Example with adequate history, train six months, validate one month and roll one month. Adapt windows to event density before inspecting outcomes.
4. Purge training events whose outcome windows overlap evaluation. Keep related visits together. Set a boundary gap from horizon, publication delay and dependence. Embargo adjacent observations where later training could reuse evaluation information. Never shuffle individual ticks. Fit transforms, state mapping, imputation and calibration within training boundaries.
5. Limit parameter searches. Add one feature family at a time and remove each in turn. Compare against unchanged JEV, simple prevalence and cheap statistical baselines. Account for repeated trials using prespecified multiplicity controls. Audit existing deflated Sharpe and probability-of-backtest-overfitting utilities before reuse.
6. Include fees, funding, latency, spread, queue uncertainty, partial fills and missed opportunities. Stress doubled costs and delayed signals. Report net R per eligible opportunity as well as per fill, drawdown, participation and tail losses.
7. Estimate paired uncertainty by resampling days or episodes in blocks. Report independent clusters, regime coverage and concentration by month. Choose sample requirements from desired precision and dependence. Thousands of ticks in one visit remain one visit. Withhold claims when intervals are too wide.
8. Freeze the winning specification and evaluate the sealed period once. Require the prespecified economic gain with uncertainty, acceptable risk and robustness across nearby settings. If inconclusive, retain baseline. Retuning consumes the holdout. Collect a fresh one.
9. Shadow prospective decisions without affecting tickets. Review calibration, missingness, feature shifts and realized costs on a fixed schedule. Disable stale or degraded outputs and restore the previous version. Keep model, data hash, split manifest, fixtures and rollback instructions together.

## Delivery and relative effort

Order flow carries more continuous engineering work in capture, recovery, DOM rendering, footprint alignment and replay. Quant carries more elapsed validation risk. A rough independent planning allowance for that complete order flow scope is 25 to 50 engineer-days pending code audit. First quant baseline takes 5 to 10 days with usable inputs. Six core quant packages total 31 to 62 days excluding optional models. Shared capture is counted once under order flow. Rare wall events might require months of forward records. No calendar guarantees.

Fast path. Begin the shared recorder and Q1 in parallel. Run Q2 on verified candles while depth accumulates. Begin Q4 snapshots immediately. Defer Q3 inference until clean depth exists. Start deterministic risk tests early. Train Q5 last.

Antigravity owns scoped implementation and fixtures. Codex independently checks leakage, units, parity, UI and regressions. Each package needs a reviewable diff, replay evidence, limitations and rollback. A rejected model with documented evidence counts as completed research.

## Reading

- [Order book events and price impact](https://arxiv.org/abs/1011.6402)
- [Bitcoin market fragmentation](https://arxiv.org/abs/2108.09750)
- [HAR realized volatility](https://doi.org/10.1093/jjfinec/nbp001)
- [Arbitrage-free SVI](https://arxiv.org/abs/1204.0646)
- [Hawkes processes in finance](https://arxiv.org/abs/1502.04592)
- [Backtest overfitting](https://doi.org/10.21314/jcf.2016.322)

These references motivate experiments. BTC setup performance remains unverified.
