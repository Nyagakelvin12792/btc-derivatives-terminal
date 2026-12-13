# BTC terminal implementation loop

## 1. Goal

Build a clean BTC chart and a decision-support system where JEV combines price, anchored studies, options, order flow and validated quantitative models to identify important zones, explain reactions across timeframes, alert on developing setups and prepare risk-sized paper trades for manual review.

## 2. Definition of done

- [ ] Every task below has a matching PASS entry in PROGRESS.md with reproducible evidence. Every required review has a recorded decision. No unresolved blockers, regressions or missing acceptance results remain.
- [ ] D.1 passes desktop and mobile layout, accessibility, interaction and saved-workspace checks. Controls never obscure prices, candles or regime information when panels are closed.
- [ ] D.2 reproduces independently checked strike rankings, exposures, migration explanations and original wall positions for every supported scope.
- [ ] E replays recorded inputs without future information, reconciles simulated trades after costs and reports coverage and uncertainty.
- [ ] F produces the expected market context, state, missing evidence, invalidation and next action for all recorded and controlled scenarios.
- [ ] G evaluates every listed model against simpler alternatives on unseen data. Document rejected models. Only validated models reach the terminal.
- [ ] H demonstrates calibrated outcomes and a complete manual paper workflow. No unsupported probabilities, live orders or automatic submissions.
- [ ] I verifies ongoing performance checks, deterioration detection, safe fallback and rollback. Required field observations and final review are recorded.

A stopped run is not completion. Leave failed or unevaluated gates unchecked.

## 3. Task list

Work top to bottom. Each task depends on the preceding task unless a narrower dependency is stated. Each release depends on the preceding release. Each line includes its own acceptance check. Use the task ID in tests, evidence and commits.

### Starting assessment

The original subjective ratings were analytical tools 8/10, chart cleanliness 5/10, information hierarchy 4/10, options analytics 7/10, order flow 6/10, strategy integration 4/10, quantitative intelligence 3/10, historical validation 3/10 and overall trading experience 5/10. These are design concerns, not measured outcomes. Prioritize integration over another standalone indicator.

### D.1 | Workspace redesign

- [x] D1.01 Capture the current workspace and inventory all controls, keyboard shortcuts, chart layers and saved settings. Check desktop and phone screenshots in both themes. Reproduce the gamma collision, OHLC clutter, Studies clutter and confusing amber depth display. Record evidence in docs/ai-coordination/D1-workspace.md.
- [x] D1.02 Compare TradingView legends and object management, DeepCharts contextual flow, absorption and footprint, Bookmap historical liquidity versus executions, ATAS clusters, imbalances and volume statistics, and Sierra Chart study configuration and precise inspection. Check the design document includes primary source URLs, observed behavior, proposed changes and a distinct terminal design for each.
- [x] D1.03 Move Objects to the left vertical toolbar. Check saved objects open, select, hide, edit and restore from the new control. Remove the old floating trigger.
- [ ] D1.04 Move Net Drift and Order Flow into the right analytical sidebar. Check both open, close and resize. Preserve Net Drift docking, floating, time and price scales, call, put, net and price toggles, linked crosshairs and all five Order Flow tabs.
- [ ] D1.05 Move OHLC next to BTC price in the top toolbar. Keep New York time and group chart settings at top right. Check OHLC follows the hovered candle, returns to the latest candle on exit and remains readable at narrow widths.
- [ ] D1.06 Replace permanent positive and negative gamma captions with one compact header badge for the active modeled regime. Preserve flip and local pin context on inspection. Check both signs, unknown data, offscreen flip and label collisions.
- [ ] D1.07 Remove Liquidity Live from the plot. Put feed status in the bottom bar. Check venue, stale, unavailable, resync and recovery states without covering the chart or hiding missing evidence.
- [ ] D1.08 Make JEV collapsible on the right. Add a compact contextual Setup Card with expandable evidence. Check dismissal, keyboard focus and small-screen behavior. Keep the default canvas for candles, drawings, profiles, VWAP, meaningful levels and event markers.
- [ ] D1.09 Replace the expanded Studies legend with a collapsible icon and active count. Check distinct swing-high and swing-low AVWAPs, fixed range VP, Options Walls, IV Expected Move and previous session levels display correctly. Show controls on hover, focus or touch selection. Remember collapse state on reload.
- [ ] D1.10 Support visibility, independent settings, rename, duplicate, lock, reorder, timeframe visibility, removal and templates for each supported study. Check duplicate settings match the original at creation, then change independently. Verify undo, reload and legacy layouts.
- [ ] D1.11 Add Analysis, Execution and Research presets plus a customizable workspace. Analysis shows VWAP, profiles, walls and structure. Execution shows candles, CVD, footprint and active setup. Research shows options, heatmap, tape, history and statistics. Check switching and reloading preserve drawings, anchors, settings and custom layouts.
- [ ] D1.12 Default depth heatmap off for new layouts. Respect explicit saved choices. Identify existing amber marks as relative concentrations of visible resting orders. Check toggling removes every heatmap mark without hiding other studies. No depth means no invented liquidity.
- [ ] D1.13 Add minimum USD size, minimum persistence, transparency, distinct bid and ask colors and a dollar legend. Check a $48,000 fixture with asks of $12M at $48,500, $2M at $48,300 and $500K at $48,100, plus bids of $6M at $47,800 and $24M at $47,500. Verify consistent scaling, side and filter ordering after pan and zoom.
- [ ] D1.14 Show exact sampled time, price, venue, displayed USD, observed net additions or withdrawals, executions and possible replenishment on hover or tap. Show history coverage inside settings. Test partial depth, cancellations versus fills, sequence gaps and recovery. Never infer intent from disappearance.
- [ ] D1.15 Align heatmap samples to chart time without stretching isolated observations. Show detail on 1m and 5m, simplify to persistent zones on 1H and 4H. Check the same recorded book at all four scales, including gaps, fast dragging and crosshair alignment.
- [ ] D1.16 Run the full workspace regression matrix. Check screenshots and bounding boxes for collisions across themes, expanded and collapsed panels, zoom, reload, startup under cursor, comparison charts and slow feeds. Record before and after results in the design document.

### D.2 | Options positioning and wall migration

- [ ] D2.01 Audit src/lib/options/options-lab.ts, src/lib/quant/engine.ts, OptionsLab, OptionsHistory and JEV level inputs. Check docs/ai-coordination/D2-walls.md maps existing leader, runner and third strike, net-first fallback, OI, expiry scope, timestamps, units and sign assumptions. Preserve existing history.
- [ ] D2.02 Specify three independent rankings. OI uses outstanding underlying-equivalent quantity. Gross side GEX uses absolute gamma exposure by option side. Net GEX uses the selected signed model by strike. Check a fixture where the largest OI differs from the largest gamma. Never silently switch metrics or scope.
- [ ] D2.03 Independently recompute dollar exposure per 1% move as gamma × underlying-normalized OI × spot² × 0.01 where units match. Reconcile contract multiplier, underlying versus forward, IV units, expiry and currency before applying. Check individual calls, puts, near-ATM short expiries, expired contracts and aggregates against an independent reference using approved tolerances.
- [ ] D2.04 Keep gross exposure derived from market inputs separate from estimated dealer inventory, model uncertainty and historical reaction frequency. Both long calls and long puts have positive gamma. Label call-positive and put-negative as an assumption. Check sign sensitivity, missing inventory and missing versus zero exposure. No automatic support or resistance claim.
- [ ] D2.05 Aggregate selected expiries by strike and side. Compute concentration = 100 × absolute strike GEX / sum of absolute same-side GEX across eligible strikes. Check the full distribution sums to 100% within rounding, zero denominator yields unavailable and ties resolve consistently.
- [ ] D2.06 Default to two calls and two puts, with independently selectable counts and optional third. Default gross side GEX. Show rank, strike, USD per 1%, concentration and persistence. Show OI change, age and expiry contribution on inspection. Keep original wall visible and migration history optional. Check fewer than three strikes, dense labels, chart toggles, reload and expiry changes.
- [ ] D2.07 Verify the illustrative ranking with calls at $55k/$54k/$56k worth $184M/$126M/$68M and puts at $50k/$52k/$48k worth $210M/$172M/$81M. Check C1–C3 and P1–P3. Add smaller strikes for whole-side totals of $575M calls and $550M puts. Rounded shares should be 32/22/12% and 38/31/15%. Never ship fixture values as market data.
- [ ] D2.08 Track previous, original, current and competing strikes per venue, expiry and ranking. Calculate the wall competition ratio as second magnitude divided by first. Check below 0.50 dominant, 0.50 to below 0.75 meaningful, 0.75 to 0.90 increasing, above 0.90 closely competing. Handle ties, missing or zero leader. These are unvalidated monitoring bands.
- [ ] D2.09 Replay $50k versus $52k at $220M/$110M, $205M/$190M and $185M/$245M. Check one competition warning at the second observation, a migration only on actual rank reversal and no rewritten visit. Verify no duplicates or false moves after reload, filter change or stale data.
- [ ] D2.10 Attribute changes to spot, IV, time decay, OI, expiring contracts and expiry selection. Check frozen-input counterfactuals, interactions and residuals reconcile to total change. Separate mechanical repricing from observed OI change. Flag delayed OI and unidentifiable causes. Check a spot-only move with constant OI.

### E | Evidence, replay, journal and validation

- [ ] E.01 Map R01, R02, R18–R21 and existing release handoffs to remaining dependencies. Keep quant and order-flow research branches separate. Check docs/ai-coordination/E-evidence.md lists actual branch locations, owners, deferred accounts, coverage, sources and unresolved dependencies.
- [ ] E.02 Record immutable timestamped observations with exchange and receipt times, venue, expiry, timeframe, settings, original walls, feature versions, missing intervals and feed quality. Include candles, trades, book changes, options, skew, drift and setup transitions. Check duplicate ingestion, reconnect, out-of-order data, scope changes and archive round trips.
- [ ] E.03 Use Python, DuckDB and Parquet for historical research and compressed local archives. Measure free storage, retention and read costs for tick and depth data. Evaluate extending the 4,000-print repair limit with bounded ID pagination and reconciliation. Check a busy hour, shared timestamps and a truncated sample. Keep incomplete bars unconfirmed. Defer Supabase until configured and approved.
- [ ] E.04 Implement one replay clock with pause, step, speed, event jump and bookmarks across panes. Check replay against frozen live samples. Hide future prices, later revisions, unconfirmed pivots and unrecorded options or depth. A missing interval must stay unknown.
- [ ] E.05 Capture before and after charts, setup evidence, manual decisions, proposed and actual simulated fills, fees, funding, slippage, risk, violations, MAE, MFE and R results. Check journal totals against an independent ledger including partial fills, cancelled orders and losing trades.
- [ ] E.06 Define reversal, breakout with continuation, consolidation and unresolved timeout before labeling. Freeze approach side, level, barriers, horizon, retest criteria, ambiguous same-bar handling and costs. Check hand-labeled examples of each, failed breaks, overlapping visits and missing data. Keep unresolved samples distinct.
- [ ] E.07 Freeze the experiment protocol before fitting. Use chronological walk-forward splits, purging overlapping labels, a gap where needed, separate training, calibration and untouched final tests. Check future-data mutation never changes earlier features, splits or predictions. Fit transforms only on training folds.
- [ ] E.08 Establish simple price-only and existing deterministic rule baselines. Include costs, liquidity constraints, sample sizes, uncertainty and results by regime, venue and timeframe. Check reruns reproduce the same results. Reject comparisons with insufficient evidence.
- [ ] E.09 Audit performance, recording loss, chart responsiveness and release regressions under long sessions, reloads and outages. Check R20 evidence and remaining field observations against agreed limits. Document rollback and preserve all earlier records.

### F | JEV strategy engine

- [ ] F.01 Keep React and TypeScript for the terminal, Web Workers for real-time calculations and deterministic TypeScript for JEV decisions. Route price, structure, profiles, VWAP, options and gamma into context. Route order flow, depth, CVD and Net Drift into execution evidence. Check identical timestamped inputs give identical outputs without blocking chart interaction.
- [ ] F.02 Maintain independent clocks for weekly structure and positioning, daily direction and liquidity, 4H regime and auction, 1H location and anchors, 15m confirmation, 5m retest and refinement, 1m aggression and absorption. Check changing the viewed chart leaves all clocks and confirmed states unchanged. Only completed higher-timeframe bars confirm.
- [ ] F.03 Select two or three significant nearby zones when supported. Include VAH, VAL, POC, VWAP bands, prior extremes, user zones, gamma concentrations and expected moves. Check coincident levels form one explainable zone without counting correlated indicators as independent votes.
- [ ] F.04 Calculate distance, direction, DTE, wall competition, migration, gamma regime, ATM IV, RV, skew, IV changes and expected-move consumption. Include signed premium drift and its changes. Check skew sign, matched maturities, stale evidence and contradictory flow. Do not equate option premium with underlying delta.
- [ ] F.05 Measure executed delta, CVD, divergence, order book imbalance, tape speed, price impact, depth persistence and replenishment. Include swings, sweeps, failed breaks, retests, TDI divergence, momentum changes, session, expiry proximity and time at level. Check each input against recorded raw observations with timestamp and availability.
- [ ] F.06 Separate possible buy or sell absorption, exhaustion, rejection, acceptance and consolidation. Retain existing fixed thresholds as the baseline. Check mirrored bullish and bearish examples, ordinary aggression with progress, stalled aggression, fading activity, missing depth and opposing higher-timeframe evidence.
- [ ] F.07 Implement Monitoring → Approaching → Watching → Developing → Confirmed reaction → Awaiting retest → Entry candidate. Support Invalidated, Expired and No Trade. Check each transition, invalidation and timeout against the frozen rules. Do not backdate signals or create entries with missing required evidence.
- [ ] F.08 Explain reversal, breakout, consolidation or insufficient evidence. Check a bearish daily structure, weakening 4H decline, 1H VAL plus P2, 15m low sweep and reclaim, 5m positive CVD divergence and 1m possible absorption produces a countertrend watch awaiting retest. Preserve the bearish contradiction. Explain that upside continuation remains unconfirmed. Suppress confirmation when a required feed fails.
- [ ] F.09 Populate the compact card with regime, location, directional and local bias, reaction, supporting and opposing evidence, missing confirmation, next condition and invalidation. Expand for source times, GEX, concentration, competition, OI change, skew, IV versus RV, drift, TDI and depth. Check each field links to evidence and stale values never imply certainty.
- [ ] F.10 Test a hypothetical $51,950–$52,150 zone with previous low $51,950, P2 $52,000, VAL $52,050 and VWAP −1 SD $52,150. Set estimated negative gamma, P2 $172M per 1%, 31% share, competition 0.92, rising OI, easing downside skew and elevated IV versus RV. With heavy selling, low impact, possible replenishment, improving drift, confirmed CVD and TDI divergence, sweep and reclaim, expect a pending retest and invalidation on acceptance below. Check probabilities stay hidden.
- [ ] F.11 Connect alerts to developing zones, competition and state changes. Check deduplication, cooldown, expiry, navigation, unavailable feed and restart history. Explain open-chart delivery limitations. Check the workflow from opening the terminal through zone review, alert, evidence inspection, confirmation or invalidation and journal entry.

### G | Quantitative models in priority order

For G.01–G.10 create a reproducible experiment, baseline, versioned feature definition, out-of-sample report and accept or reject decision per model. Record training dates, features, data gaps, costs, assumptions and uncertainty. Evaluate one change at a time. A supported rejection completes the experiment, never the deployment of a failed model. Insufficient data leaves the task open.

- [ ] G.01 Fit price change = intercept + beta × order flow imbalance + residual. Measure OFI from bid and ask changes including additions, removals and executions. Account for depth and regime. Check predicted −$180 and observed −$25 yield +$155 resilience. Compare adaptive absorption detection near VAL, a put wall, lower VWAP and replenishing bids against the fixed baseline. Mirror for selling. Validate the equity-market research independently on BTC.
- [ ] G.02 Build a transparent regime classifier for balanced rotation, bullish expansion, bearish expansion, compression and disorderly trading. Compare with a Hidden Markov Model using filtered states known at decision time. Check identical lower-band touches receive different context in balance and bearish expansion without future smoothing.
- [ ] G.03 Fit interpretable multinomial logistic regression using E labels and F features. Check normalized outcome probabilities, class imbalance, unresolved treatment, probability calibration and leakage against held-out frequencies. Keep invalid or unsupported probabilities hidden.
- [ ] G.04 Evaluate gamma concentration, migration and competition as incremental predictors. Check matched visits with and without gamma features. Separate rank from historical hold frequency and measure sensitivity to dealer sign assumptions.
- [ ] G.05 Fit a VWAP deviation mean-reversion model. Estimate reversion speed and half-life where justified. Check known reverting, trending and unstable series. Suppress unsupported half-lives and compare outcomes across regimes.
- [ ] G.06 Detect changes in market behavior with an online change-point model. Check synthetic breaks, quiet intervals, detection delay, false alarms and no retrospective use of future observations.
- [ ] G.07 Fit HAR realized-volatility forecasts using historical daily, weekly and monthly information. Check matching horizons, missing intervals and performance against persistence. Compare forecasts with matched IV.
- [ ] G.08 Compare LightGBM and logistic regression on the same prior setup candidates. Check feature ablations, calibration, complexity, net results after costs and stability across folds. Keep the simpler approach unless the evidence supports added complexity.
- [ ] G.09 Evaluate Hawkes processes for accelerating trades and observed liquidation clusters. Check simulated bursts, quiet periods, stability and false alarms against tape speed. Missing liquidation data must never produce inferred liquidation facts.
- [ ] G.10 Fit SVI smiles and term structure to valid option observations. Check held-out IV, skew, sparse expiries, calendar and butterfly consistency and fallback to observed quotes. Do not present fitted prices as transactions.
- [ ] G.11 Export accepted models as coefficients or ONNX where suitable. Check Python and TypeScript or worker output parity, units, model and feature versions, latency and fallback on missing, stale or incompatible inputs.

### H | Intelligent execution assistant

- [ ] H.01 Gate probabilities on untouched tests, reliability diagrams, Brier score, sample size, uncertainty and comparison with baselines. Check predictions around 70% against observed frequency and confidence intervals. A confluence score of 8/10 must never become 80% probability.
- [ ] H.02 Add the outcome panel to the F card. Show horizon, calibration period, count and uncertainty. Use 62% reversal, 23% continuation and 15% consolidation only in a labeled UI fixture with defined unresolved handling. Check sparse evidence renders unavailable, not sample percentages.
- [ ] H.03 Propose direction, entry area, structural invalidation, stop, nearby targets, reward to risk, risk-sized quantity, estimated fees, slippage and evidence only for qualified entries. Check No Trade, failed retest, expiry, conflicting inputs and loss limits suppress proposals.
- [ ] H.04 Integrate R21 manual paper drafts for market, limit and stop orders, long and short. Check dragging the stop recalculates quantity from the configured risk percentage, costs and instrument constraints. Verify zero distance and breached limits block placement. Require explicit confirmation before any simulated order or protection change.
- [ ] H.05 Run forward paper observation before considering any separate future execution project. Check proposals, manual acceptance or rejection, execution costs and journal results reconcile. Live execution and JEV auto-paper remain locked off.

### I | Continuous evaluation

- [ ] I.01 Track expectancy, profit factor, maximum drawdown, MAE, MFE, false positives, Brier score, sample size and prediction uncertainty. Check independent calculations on known wins, losses, zero-loss cases, unresolved events and missing data.
- [ ] I.02 Compare strategies and baselines by regime, period, direction, expiry and timeframe. Check costs, coverage, data drift and deterioration alerts against controlled degradation. Show insufficient evidence where applicable.
- [ ] I.03 Disable unreliable model outputs and fall back to deterministic evidence or No Trade. Check stale feeds, broken artifacts, calibration failure, rollback and recovery. Require fresh validation before reactivation. Never tune on the final holdout.
- [ ] I.04 Verify the complete daily workflow from regime and zone review to alerts, evidence, confirmation, risk preview, manual paper decision and recorded outcome. Check regression, long-session and real-device evidence, release documentation, known limitations and final review against every definition-of-done item.

## 4. Each cycle

1. Read PROGRESS.md first. Read LOOP.md, AGENTS.md, STATE.md, .agents/rules/triad.md, docs/ai-coordination/MASTER_PLAN.md and relevant handoffs. Follow repository instructions including the local Next.js guide for affected code. Inspect git status, active ownership, current branch and latest remote main. Preserve unfinished work.
2. Start or resume a named run. Keep the stored round count across interruptions. One attempt at one task equals one round. Check stop conditions first. Resume the active task or select the earliest unchecked task whose dependencies passed. Never bypass a blocked predecessor.
3. Confirm ownership and required inputs before edits. Record task ID, branch, starting commit, planned check and current attempt in In progress. Reserve the next round number. Reproduce the current behavior and inspect existing tests.
4. Implement only this task. Reuse working components. Add focused tests for normal, edge, failure and recovery behavior. Keep unrelated edits out of the commit.
5. Run the task check and section 5 checks. Inspect failures. Do not mark a task done on a skipped, failed or unavailable check.
6. On PASS check its box here, append evidence under Completed, clear the active task and reset its failure counter. On FAIL leave the box open, increment its consecutive failures, retain diagnostics and plan one focused retry. On BLOCKED follow section 7.
7. Append one round entry to PROGRESS.md with UTC date, run, round, task, attempt, result, changed paths, commands, actual results, evidence, open risks and next task or retry. Record the previous commit hash and this commit subject. Resolve the new hash with git log at the next checkpoint.
8. Inspect git diff and staged files. Commit only intended changes with a clear subject such as D1.03 Move Objects to the drawing toolbar. On failure commit only safe progress records, never broken application changes. Preserve unfinished edits separately. Never stage secrets or unrelated work.
9. Check section 6 again. If no stop applies, start the next round immediately. At a required handoff, write the structured repository handoff with exact tested commit and evidence. Treat a run as one bounded assignment. Respect earlier mandatory owner or review boundaries.

## 5. Verification

- Every task has a mandatory check in section 3. Record the exact command or inspection method, expected and observed results, fixture or dataset ID and evidence path. A checkbox alone proves nothing.
- Each implementation round runs focused tests, npx vitest run, npm run build and git diff --cached --check. Check package scripts and lockfile before installing dependencies. Never weaken tests to get a pass.
- UI tasks also run npx playwright test tests/ui/release-b.pw.ts tests/ui/release-d.pw.ts tests/ui/options-lab.pw.ts plus the new targeted scenario. Verify keyboard, pointer and touch, light and dark themes, 1920×1080, 1366×768 and 390×844. Inspect screenshots, browser errors, chart alignment and bounding boxes. Record the actual browser. The existing config targets Windows Edge. Use a documented equivalent local config when needed. Emulation does not prove physical-device behavior.
- Math tasks compare against an independent calculation with explicit units, signs, contract sizing, dates and approved tolerances. Check missing, stale, duplicated, delayed, future and out-of-order inputs. Preserve original observations.
- Research tasks require a frozen protocol, reproducible dataset manifest, source references, holdout results, rejected experiments and uncertainty. Never report a profitable edge from handpicked examples. Check estimates after fees, funding and slippage.
- Verify each release in a reviewed preview. Record commit, commands, screenshots, coverage, limitations and rollback. Production claims require a separately authorized deployment, matching SHA and public smoke check.

### Primary references to verify during implementation

- TradingView legend https://www.tradingview.com/support/solutions/43000473925-indicator-titles-parameters-values-disappeared-from-the-legend-top-left-corner-of-the-chart/
- TradingView visual order https://www.tradingview.com/support/solutions/43000474299-how-can-i-change-the-visual-order-layer-of-indicators-drawings-candles/
- DeepCharts absorption https://www.deepcharts.com/helpcenter/deepdom/article/absorption
- DeepCharts heatmap https://helpdesk.deepcharts.com/portal/en/kb/articles/heatmap
- Bookmap https://bookmap.com/knowledgebase/docs/KB-SettingUpAndOperating-HeatmapMainChart
- Cont, Kukanov and Stoikov https://www.sashastoikov.com/finance/2015/3/12/the-price-impact-of-order-book-events
- Deribit inventory estimation https://insights.deribit.com/industry/decoding-option-flows-q2-2023/
- Cboe positioning https://www.cboe.com/insights/posts/0-dt-es-decoded-positioning-trends-and-market-impact
- Calibration https://scikit-learn.org/stable/auto_examples/calibration/plot_calibration_curve.html

## 6. Stop conditions

- DONE only when every definition-of-done item and every task passes. Record final evidence and handoff.
- PAUSED after 10 rounds in one run, including failures. Record next task and handoff. Never reset the counter automatically. A new explicit run resumes at the first unfinished task.
- STOP after three consecutive failures of the same task. Preserve the count across runs. Record the three attempts and ask for a decision. Do not retry until resolved.
- Stop immediately for a required human input or repository handoff. Preserve unfinished status. Never label a pause as completion.

## 7. When blocked

If a required decision, credential, login, approval, input or ownership assignment is missing, stop. Under Needs human record the task, precise question, reason, evidence checked, smallest action required and resume check. Commit the safe record if possible. Wait for an answer. Never guess, request secrets in the log or treat silence as approval. Resume only after verifying the answer. Future questions below are not blockers until needed.

## 8. Rules

- Stay inside this plan. Do not delete existing work, rewrite history, reset unrelated edits or silently replace old settings. Keep commits small. Never repeat finished tasks. Regression checks still run.
- Keep one active writer per file. Antigravity owns visual work and browser verification. Respect Codex and Architect ownership of formulas, contracts and validation. No direct main pushes, unreviewed merges or unauthorized deployment. Keep STATE.md aligned with reviewed main only.
- Use existing free resources. No paid services, credentials in Git, private account data in fixtures or external notifications without authorization. Do not activate Supabase, live execution or automatic paper orders.
- Preserve the original plan, handoffs and research tracks. This queue extends Release D with D.1 and D.2 before E, then F through I. Existing completion records for A through D remain intact. Do not treat earlier shipped features as proof of new acceptance criteria.
- Keep observations, inferences and forecasts distinct. Prefer No Trade or unavailable over invented certainty. Do not invent settings, market evidence or model thresholds.
