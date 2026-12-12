BTC TERMINAL | FIVE RELEASES | 12 December 2026

P0 | R21 | VISUAL ORDER PLANNING AND AUTOMATIC RISK SIZING | PARTIAL

First trading priority within Release A. Carry the same draft model into Release B chart tools and Release E journal. Keep the five grouped releases. Apply to simulated long and short market, limit and stop entries, including stop-limit where supported. No live brokerage or automatic submission.

Required workflow
1. Selecting Long or Short opens an editable chart draft. Show entry, protective stop, target, quantity, notional, margin, risk amount and percentage, estimated costs, potential net reward and reward/risk. Distinguish draft, pending and filled states. Cancel removes the draft without placing an order.
2. Use the saved risk percentage automatically. Ask once if missing. Persist per account and show the active balance or equity basis. A suggested initial stop is editable. The trader selects structural invalidation. Never move the protective stop to force a predetermined quantity.
3. Market entry follows the executable side of the quote. Limit entry uses the editable limit price. Stop entry has a separate editable trigger and estimated fill, distinct from the protective stop. For stop-limit show both trigger and limit, size conservatively and explain non-fill risk.
4. Recalculate immediately during every drag of entry, trigger or protective stop, and on quote, risk, account or cost changes. No Calculate button or repeated lot entry. Preserve the draft across timeframe changes. Offer locked reward/risk or independent TP, optional snapping and risk presets.
5. Only an explicit Place Long or Place Short submits the reviewed draft. Market orders simulate execution then. Limit and stop orders remain pending until their conditions are met. Revalidate at submission. Require renewed review if terms materially change. Prevent duplicate submissions.

Sizing and limits
Risk budget = selected account basis × saved risk percentage / 100. Apply remaining daily, overall and aggregate exposure limits including open and pending risk. Show requested and effective budgets and any binding limit.
For linear contracts, choose the largest permitted quantity whose estimated loss at the protective stop fits the effective budget. Include contract multiplier, entry and exit fees, spread and adverse slippage without double counting. Round quantity down to venue increments and recompute actual risk. Use instrument-specific calculations for inverse contracts or block unsupported instruments. Leverage changes required margin, not the loss budget.
Block invalid stop direction, zero distance, missing or stale required inputs, invalid triggers, insufficient margin, exhausted limits and below-minimum quantities. Explain remediation. Never silently round up. Display gap and stop slippage risk. Planned loss is an estimate.
After submission never silently increase quantity. Recheck pending risk at trigger and reconcile actual fills, partial fills and costs. Specify simulator handling for gaps and breached limits. Flag excess exposure. Protect filled quantity. Require explicit confirmation for pending amendments and post-fill SL/TP changes, showing old and new financial risk. Keep filled size fixed unless separately authorized.

Acceptance and ownership
Antigravity owns ticket, chart draft, simulator integration and tests. ChatGPT/Codex independently verifies math, interactions, risk limits and release evidence. Journal planned versus realized risk, order type, trigger, fills and adjustments.
Test both directions across all three entry types, drag updates, cancellation, rapid clicks, timeframe changes, stale data, margin, rounding, gaps and partial fills. Verify no order exists before placement. With $25,000 basis, 1% risk, zero costs and sufficient margin, BTC TERMINAL | FIVE RELEASES | 10 December 2026
00/$250/$500/BTC TERMINAL | FIVE RELEASES | 10 December 2026
,000 stop distances must yield 2.50/1.00/0.50/0.25 BTC respectively. Repeat with costs and constraints. Verify saved risk works on the next draft without manual sizing.


ACTIVE PLAN · This release order replaces the individual queue order below.

R01–R21 remain engineering acceptance criteria. One user review per release.

All five releases have open acceptance items. Release B is deployed. Estimates are planning ranges in active working days, assuming two available coding sessions, working credentials and existing infrastructure. Re-estimate after release A. Historical observation takes additional calendar time.



A · ACCOUNTS AND DATA CAPTURE | R02 + R01 | 5–10 days

Antigravity owns account UI, authentication, isolated cloud layouts, local migration, offline recovery and conflict handling. Agree on stable object IDs with B before creating tables.

Codex owns the independent capture pipeline, retention budget and audit. Start compact timestamped options snapshots immediately after verifying storage and permissions. Document gaps, coverage, restart behavior and collection cost. Use separate database migrations and agree on table ownership.

Done when two devices restore one private layout, another account is denied, local backups survive migration, and a collector restart preserves history without duplicates. Record actual uptime and bytes/day. Never promise uninterrupted capture without an always-on host.



B · PROFESSIONAL CHART WORKSPACE | R03–R06 + R10 | 10–20 days

Antigravity owns the chart engine, independent studies, duplication, linked anchors, Object Manager, synchronized grids, stacked panels and developing profiles. Codex owns browser regression tests and independent interaction review. Transfer UI file ownership before Codex polish.

Done when the user duplicates and moves a linked AVWAP/profile group, edits one copy, undoes, changes timeframe, reloads on another device and retains correct coordinates. Test performance with four charts and multiple studies.



C · OPTIONS AND NET DRIFT | R07–R09 + R17 | 7–15 days

Codex owns independent quantitative fixtures, model assumptions and review. Antigravity implements calculations, wall history, volatility views and Drift changes against agreed fixtures. Begin independent math verification during B. Serialize shared chart edits.

Done when a historical wall move is reproducible from saved snapshots, prior candles stay unchanged, drift reconciles to trades, and estimated positioning, gaps and uncertainty are visible.



D · ORDER FLOW, LEVEL VISITS AND ALERTS | R11–R16 | 12–25 days

Antigravity owns footprint, tape, bubbles, depth, visit inspector, JEV and alert integration. Codex owns event validation, false-positive tests and final visual simplification. Gate depth features on recorded coverage. Keep unverified modules disabled and explicitly deferred.

Done when a recorded sweep plays through approach, touch, possible absorption and reclaim or failure, with timestamps, evidence and one deduplicated alert. Missing feeds must suppress unsupported conclusions. No automated trading.



E · REPLAY, JOURNAL AND VALIDATION | R18–R20 | 10–20 days

Antigravity owns synchronized replay, journaling and research UI. Codex owns leakage checks, out-of-sample evaluation, performance audit and release verification. Apply R20 quality checks throughout.

Done when replay reproduces recorded observations, journal results reconcile after costs and strategy comparisons disclose sample size, gaps and uncertainty. Insufficient evidence remains explicitly open.



HOW TO RUN EACH RELEASE

Use the repository copy at docs/ai-coordination/MASTER_PLAN.md as the shared execution plan after merging the documentation PR. ChatGPT Library is a planning copy. Update the repository first. Existing repository rules and handoffs still apply. Check latest main, AGENTS.md, STATE.md and .agents/handoffs before editing.

Use one release branch per owner, isolated worktrees and a single integration preview. Allow small internal commits and tests. Do not ask the user to manage individual R items. Never edit the same file concurrently. Agree on data contracts first. Preserve existing work. Never share secrets in prompts or commits.

Antigravity implements the bulk of each release. ChatGPT/Codex verifies independently, fixes defects after handoff, polishes UI and checks deployment. Separate sessions exchange branch names, commit IDs and evidence via GitHub. No automatic agent scheduling is assumed.

At release end provide one report with working demo, test evidence, limitations, migration/rollback steps and next release. Escalate immediately for spending, missing credentials, destructive changes or material scope decisions. Keep incomplete acceptance criteria visible. No paid services without approval.



ANTIGRAVITY START PROMPT

Read the shared plan and repository rules. Execute all Antigravity-owned work for Release A as one assignment. Inspect existing code first. Publish your proposed schema, file ownership and dependencies in your branch handoff. Coordinate through GitHub. Preserve local data and support rollback. Test account isolation, migration, conflicts and two-device restore. Open a review PR with reproducible evidence. Continue through routine implementation decisions independently. Report genuine blockers and complete unaffected work. Leave Codex-owned files untouched.



CHATGPT/CODEX START PROMPT

Supervise Release A using the shared plan. Verify current main and Antigravity handoffs. Own the independent capture work and storage budget. Review the actual diff, security policies, migrations, tests and preview. Reproduce failures, coordinate corrections, polish after ownership transfer and verify the authorized release. Give one consolidated report with outstanding evidence. Never claim unseen work is complete.



DETAILED SPECIFICATIONS FOLLOW

BTC TERMINAL | MASTER PRIORITIES | 10 December 2026

ACTIVE QUEUE · Read this section first



This queue supersedes the earlier work order. The original 20 specifications remain in the planning copy for acceptance details. R numbers define the new order. Legacy numbers refer to original tasks. All R entries are open, including extensions of shipped features. Check existing code before building. No paid feeds or subscriptions without approval.



PROGRESS BASELINE | 12 December 2026

Production verified on main 28021c6236e171027954b7f78bfae5b9f6dd3f44, merged PR #14. Vercel reports READY. The production alias is https://beatcoin-terminal.vercel.app/. The pre-merge draft status in KIMI_HANDOFF.md is historical.

A | Partial. R01 capture and R02 workspace transfer have scaffolding. Hosted Supabase setup and two-device account isolation remain deferred. R21 simulated order planning shipped in part. Full fill, risk and journal acceptance remains open.

B | Deployed with outstanding acceptance work. R03–R06 and R10 shipped multiple anchored studies, duplication and linked groups, object controls, comparison grids, stacked panes, profile trails and session tools. Comparison tiles share the main timeframe. Verify remaining per-instance controls, linked indicator transfer, timeframe filters, pane dragging, historical alignment and suggested swing anchors. Keep these follow-ups in B.
Evidence from PR #14 and deployment checks includes a passing production build, 644 unit tests across 119 files, isolated browser checks for copies, reload, cursor timestamps and fixture replay. Seven complete 4H candles matched hourly OHLCV. This sample does not establish continuous feed accuracy.

C | OPTIONS AND NET DRIFT | Existing release, partial foundations, acceptance open
R07 | Partial. Production 24h check at 02:55 UTC on 12 December returned 7,988 trades, 1,098 minutes and historyComplete=false. The 18h18m span leaves 5h42m outside the observed span. Coverage varies with activity. The fetch loop permits eight pages of 1,000 with a 12-second soft budget. First reconcile trade IDs and signed premiums, backfill missing intervals, check expiry rollover and label gaps. Incremental collection and local caching remain proposed. Never fill missing trades with synthetic values.
R08 | Audit pending. Existing Greeks and exposure calculations require independent fixtures, finite differences, sign scenarios, unit checks and multiple or absent flip cases. Disclose venue coverage and inferred dealer positioning.
R09 | Partial. Existing snapshot comparison detects observed changes in leading strikes. Verify original and runner-up rankings, OI changes, competition alerts and attribution. Replay 50,000 to 52,000 without backdating touches.
R17 | Partial foundations. Vanna and Charm calculations exist. Verify ATM IV, signed 10/25 delta reversals, smiles, matched RV, term structure, percentiles, expiry scenarios and frozen versus recalculated expected moves.
C exit evidence must include trade reconciliation, reproducible wall migration from saved snapshots, unchanged past candles and visible uncertainty. No complete Release C deployment verified.

D and E | Acceptance open. Keep order flow, alerts, replay, journal and release QA in their original groups. No completion percentage assigned.

DEEPCHARTS COMPARISON

DeepChart and DeepDOM document distinct features. Treat them as design references. No assumption of common subscriptions, identical data or proprietary formula access.

• Deep Profile and profile values → extend existing FRVP and Delta Profile with linked ranges, developing levels and inspectable values. R04, R10.

• Deep Print → repair footprint data first, then add zoom-sensitive detail and imbalance filters. R11.

• Volume Bubbles and Speed of Tape → show where executions accelerate and how far price moves. R12.

• Deep Trades and historical heatmaps → distinguish aggressive trades from nearby displayed liquidity, executed size, withdrawals and possible replenishment. R13. Public aggregated depth cannot prove order identity or hidden size.

• Replay and tick playback → one historical clock for price, flow, depth and options, with explicit gaps. R18.

Our distinctive priorities are synchronized anchors, point-in-time options walls and a Level Visit Inspector connecting all three markets. Keep advanced overlays optional.



P0 · START TWO TRACKS IN PARALLEL

[~] R01 Data capture and integrity. Legacy 02–04,18. Start with a feed inventory, licensing, venue coverage, free quotas, retention and projected storage. Record event and receipt times, trade IDs, expiry, strike OI, IV, Greeks, wall rankings and calculation version. Deduplicate, recover reconnects, flag gaps, monitor stale feeds. Prioritize compact snapshots over full depth. Pass a restart, duplicate replay, expiry rollover and coverage reconciliation. Never label bounded history complete without evidence.

[~] R02 Private accounts and cloud layouts. Assess existing Supabase configuration, free limits and authentication. Email first, optional Google. Design a versioned object schema with R03 before migration. Enforce account isolation in database policies. Keep service keys server-side. Import local layouts with preview, backup and rollback. Autosave changes, queue offline edits, detect conflicts, restore versions, support export and account deletion. Separate simulated records from chart state. Verify two users cannot read or overwrite each other. Verify laptop to phone restore, logout isolation and concurrent edits. Keep file fallback.



P1 · DAILY WORKSPACE

[~] R03 Independent indicator instances. Stable IDs, source, anchors, style, pane, visibility and settings per instance. Migrate singletons without losing positions. Start AVWAP and FRVP, then Delta Profile, TPO, anchored CVD, VWAP and remaining studies. Test five anchors and three profiles across reload, replay and timeframe changes.

[~] R04 Duplicate and link tools. Ctrl/Command drag creates an independent copy. Support keyboard duplicate, context menu, paste across charts, grouped duplication and cancel. Optional shared timestamp for VWAP, FRVP, Delta Profile and CVD. Preserve end rules. Unlink without moving. Undo each operation once. Explicitly select which instance feeds JEV.

[~] R05 Object Manager. Rename, search, group, reorder, hide, lock, delete, restore and select by timeframe. Add favorites, presets, style defaults, exact coordinates, magnet targets, constrained dragging, multi-select, keyboard shortcuts, zone extension and invalidation. Verify a locked original survives edits to copies.

[~] R06 Linked chart grids and stacked studies. One, two and four charts. Optional sync by time, cursor, drawings, levels and replay. Independent zoom and vertical scales. Stack, drag, resize, maximize and collapse CVD, Delta, TDI and Drift. Save templates. Verify Daily/4H/15m/5m alignment without future exposure.

[~] R07 Drift accounting and display. Legacy 01–05. Reconcile signed premiums against raw trades, filter expiry consistently, document combo ambiguity and distinguish change from cumulative level. Match approved mockup, independent price scale, coverage strip, cursor and clearly labeled gaps. Test sparse DTE, midnight, stale sources, cross-device zoom and full-window recovery.



P1 · OPTIONS RESEARCH, BEGIN AS SOON AS CAPTURE RUNS

[ ] R08 Definitions and quantitative audit. Legacy 06,10–12. Separate expected moves, OI walls and gamma concentrations. Document units, multipliers, forwards, rates, expiries, signs and venue scope. Independently reproduce Greeks and finite-difference checks. Stress alternative dealer signs, spot, volatility and time. Show multiple flips or no flip. Distinguish exchange totals from inferred inventory. Verify ETF data rights before inclusion.

[~] R09 Wall history and competition. Legacy 07–09. Preserve original, current and runner-up strikes, rank margin, OI changes, duration and first observation. Explain movements from spot, IV, time, expiry, filters and OI with residual uncertainty. Replay the 50k to 52k example. A later wall must never generate an earlier touch. Alert on competition before migration when observed.



P2 · AUCTION AND ORDER FLOW

[~] R10 Developing auction tools. Legacy 13. Trace developing POC, VAH, VAL, Delta POC and VWAP. Track naked and tested levels. Merge and split composite profiles. Add session profiles, opening ranges, initial balance and extensions with DST handling. Classify acceptance, exploration, balance and failed auctions using explicit rules. Preserve old anchors when suggesting a new swing origin.

[ ] R11 Footprint repair. Reconcile trade totals to candles. Add bid/ask cells, diagonal and stacked imbalances, intrabar delta extremes, candle POC, unfinished auctions and size filters. Collapse detail at low zoom. Suppress confirmation on missing tape.

[ ] R12 Trade bubbles, tape speed and anchored CVD. Separate spot and perpetual feeds. Optional normalized aggregates with coverage. Filter by size percentile, side, venue and time. Compare trades/sec and USD/sec to rolling session baselines. Inspect underlying executions. Verify aggregated bubbles preserve volume. Measure price progress per aggressive dollar with minimum sample safeguards.

[ ] R13 Historical liquidity. Legacy 16. Sequence-check book snapshots and updates. Separate resting, added, removed and executed liquidity by price. Show persistence, sweep candidates and replenishment uncertainty. Test cancellations versus fills and disconnect recovery. Defer tick-depth retention if free storage is insufficient.



P2 · OBSERVATION AND ALERTS

[ ] R14 Level Visit Inspector. Legacy 14–17. Monitor prior highs/lows, anchored profiles, VWAP bands, user zones and options levels. Record approach, first touch, sweep, hold, reclaim, acceptance and invalidation. Freeze original level and context. Measure changes since touch in drift, skew, CVD, price response and liquidity. Use small markers, expandable evidence and searchable event timeline. Verify moving levels cannot rewrite visits.

[ ] R15 JEV and TDI. Add optional confirmed divergence, pivot confirmation time, opposing evidence and missing-feed explanations. Separate potential absorption from exhaustion and confirmed price reactions. Keep manual simulation. Avoid double-counting correlated indicators. No invented probability scores.

[ ] R16 Conditional alerts. Right-click any static or dynamic object. Combine conditions, sequence, timeframe, close versus intrabar, proximity, cooldown and expiry. Include migration and feed-health events. Start in-app, browser and sound. Evaluate opt-in Telegram, email and push. Verify server monitoring before promising closed-browser delivery. Test duplicate suppression and alert history navigation.

[~] R17 Volatility workspace. ATM IV, 10/25 delta risk reversals with sign convention, smiles, term structure, matched-horizon RV, spreads, percentiles, Vanna, Charm and expiry scenarios. Track original versus recalculated expected move consumption. Explain assumptions on hover.



P3 · REPLAY, VALIDATION AND RELEASE

[ ] R18 Unified replay. Pause, step, change speed, jump to event, bookmark and synchronize all panes. Reconstruct only recorded inputs available by replay time. Label unavailable depth and options. Compare replay against frozen live snapshots.

[ ] R19 Journal and research. Legacy 19. Automatically save before/after charts, setup evidence, fills, fees, slippage, risk, rule violations, MAE, MFE and R outcomes. Query historical visits and time to reaction. Compare baseline against each added feature using held-out periods, costs, sample counts and uncertainty. Include failed visits and overlapping-signal controls.

[ ] R20 Professional workflow and release gates. Legacy 20. Audit existing command palette, fullscreen, floating tools, themes, screenshots, privacy mode, ruler, go-to-date/live, cursor data window, session separators, countdowns, bookmarks, notifications, Tips and mobile/PWA. Add calculation inspector with inputs and provenance. Measure frame lag, memory, reconnect time and long-session stability. Test every release on desktop and mobile with rollback evidence. Apply these checks from R01 onward.



DELIVERY RULE

For each task record owner, branch, scope, dependencies, tests, screenshots, known limits, deployed commit and independent verification. Distinguish implemented, deployed and verified. Keep simulated execution manual. Defer paid feeds, cosmetic 3D expansion, automated execution and unvalidated confidence scores.



DEEPCHARTS PRIMARY REFERENCES

https://www.deepcharts.com/features/deepchart

https://www.deepcharts.com/helpcenter/article/deep-profile

https://www.deepcharts.com/helpcenter/article/deep-profile-values

https://www.deepcharts.com/helpcenter/article/deep-print

https://www.deepcharts.com/helpcenter/article/deep-trades-deepchart

https://www.deepcharts.com/helpcenter/article/speed-of-tape

https://www.deepcharts.com/helpcenter/deepdom/article/volume-bubbles

https://helpdesk.deepcharts.com/portal/en/kb/articles/heatmap

https://www.deepcharts.com/helpcenter/article/replay-data



