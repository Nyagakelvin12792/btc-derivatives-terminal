# JEV chart-level watch review

Branch: `agent/codex-jev-level-watch`. Base: `b38d854312c90d4be1553bc9c0e4f1c963dddf77`.

## Behaviour

The main JEV drawer now consumes the chart's selected level and AMT visit events. It no longer constructs unrelated 36-bar VWAP and 72-bar volume-profile anchors, estimates CVD from candle shape, grades trades with composite scores, or places orders from those scores. Existing simulator execution remains available through a manually opened ticket. The legacy `/api/orderflow/jev` explanatory endpoint and old DecisionDock are unchanged.

Live anchored VWAP uses a one-hour calculation feed, including its configured price source, manual timestamp or automatic anchor mode, and standard-deviation bands. The live profile preserves timestamp endpoints and requests finer bar data independently of display resolution. Previous-session inclusive end timestamps are normalized without including the next session. Profile price allocation remains explicitly bar approximated. Missing anchor coverage produces no fabricated VWAP.

POC, VAH, VAL, HVNs, VWAP, first/second deviation bands, and visible horizontal drawings are shared with the AMT engine. VWAP bands are separate watch levels rather than one oversized central absorption zone. A selected watch reads frozen visit boundaries. The selection menu and Tips explain the process.

A bounded, fixed-15m aggregate-trade observation worker is separate from the display footprint worker. This deliberately adds a stream so chart timeframe changes cannot restart JEV's visits. Feed gaps, disconnects, anchor edits, venue changes, and reloads restart observation instead of resurrecting old confirmations. The detector does not rebuild past visits using present-day levels.

Completed 15-minute candles supply confirmation, regardless of display timeframe. Developing candles, incorrect candle durations, pre-contact wicks, and future trades cannot confirm. Delayed closes receive observation timestamps. Confirmation timestamps are not refreshed by later bars. New trade batches are processed before delayed close deliveries to avoid discarding executions at the end of a candle.

Existing trade-based absorption candidates are retained. New exhaustion candidates compare equal 15-second windows of actual classified aggressive volume, require a complete 30-second observation period, minimum samples/effort and directional dominance, declining participation, and limited price progress near the frozen boundary. They remain provisional. CVD disagreement alone is never called confirmed absorption or exhaustion.

Only confirmed trade-backed rejections or pullback retests with sufficient executed participation reach manual review. Acceptance alone remains forming. The card references current price, the frozen event invalidation beyond observed excursions, and the next separate structural level. A 2R minimum uses an explicit illustrative cost assumption of 0.06% per side. This is neither empirical confidence nor a fill guarantee. Options and signed premium drift are context only.

## Verification and limits

- Run `npx tsc --noEmit`, `npx vitest run --maxWorkers=4`, and `npm run build`.
- Regression coverage includes future/developing candle exclusion, fixed confirmation duration, late delivery timestamps, pre-contact wick rejection, immutable confirmation time, frozen level references, trade-backed exhaustion integration, stale/wrong-context abstention, manual selection, costs/targets, and long/short symmetry.
- A Playwright acceptance test is provided in `tests/ui/jev-level-watch.pw.ts`. Run a local production server on port 3022, then `npx playwright test --config playwright.jev.config.ts`. Supply `PLAYWRIGHT_CHROMIUM_PATH` if using an existing Chromium installation.
- Browser execution in the authoring environment was blocked: the system Chromium launcher points to a missing binary, and Playwright's browser download was denied by the network proxy. Do not mark browser acceptance passed.
- Replay qualification is deliberately unavailable until fixed-timeframe historical study/confirmation inputs and causal level history are supplied. Replay chart rendering remains available.
- Observations are transient and require the chart to remain open. There is no durable event archive, closed-browser monitoring, automatic execution, or calibrated profitability claim.
- Existing historical IV-wall and legacy AOI marker reconstruction is outside this change. Those markers do not drive the new card.
- This branch requires visual review at 1H, 15m, 5m and 4H, a live feed continuity check, and paper observation before merging. In particular, inspect canonical one-hour line plotting on other display resolutions.
- Thresholds remain `SIMULATOR_HYPOTHESIS_UNCALIBRATED`. Production and the main state ledger are unchanged.

## Options and Net Drift extension

Call and put concentrations plus the upper/lower 1x and 2x IV expected-move boundaries are now selectable watch levels. Call/put sources use actual key-level fields, never `callIvWall`/`putIvWall` fallback aliases. The bands require positive observed IV inputs and a current matching live snapshot; missing surface data cannot silently activate the 55% fallback. The existing mixed-maturity IV estimator remains explicitly labelled.

Each options level carries its snapshot timestamp and expiry bucket into the frozen visit contributors. An expiry selector change resets observation. Wall movement updates current context and future visits without rewriting active frozen boundaries. A selected options level disappears from eligibility when the source becomes stale or unavailable.

The card describes nearby current options levels, delayed OI provenance, and the rolling Net Drift sample's actual timestamps. Premium-flow sign can support or oppose a candidate but never qualifies or vetoes an entry. Empty, stale, future-dated, malformed or wrong-bucket samples are unavailable. The UI explicitly states that trade expiry filtering in the existing drift endpoint is not verified and that premium flow does not establish delta exposure or positioning intent. Coincident options calculations are not counted as independent evidence.

Additional regression tests cover all six watch levels, default-IV exclusion, stale/synthetic/future inputs, frozen wall metadata after a shift, supporting/opposing flow explanations, stale actual trades despite a fresh fetch, and unchanged entry-state rules. The prior browser-validation limitation still applies.

## Quiet previous-day/week context

PDH/PDL and PWH/PWL are computed from complete contiguous one-hour candles on the selected venue. Days use UTC midnight and weeks begin Monday 00:00 UTC. A missing, malformed, duplicate, misaligned or developing candle prevents publishing the affected period. Current-day/week excursions never alter completed-period extremes.

These are metadata on existing watches, not new watches, entry gates, target candidates, stop adjustments, or score bonuses. A 0.10% proximity threshold annotates the current level, and this metadata freezes with each visit's contributing levels. The card relates existing absorption/rejection/acceptance observations to the overlapping historical boundary. This is uncalibrated structural context, not a proven probability advantage. Coincident daily and weekly labels are one related reference family.

The card shows at most two nearby chips and puts all four prices and coverage status in collapsed Prior ranges details. No price lines, chart series, marker overlays, or extra selector items are created for these references. Unavailable historical coverage is distinguished from absent confluence.

The study producer and JEV drawer now share a subscribed clock. This removes transient false future-frame rejection caused by independently phased timers. The fixed-timeframe observation and price/flow eligibility rules remain unchanged.

The authoring environment's local Chromium installation remains unusable, but the earlier deployed branch preview was opened successfully in the cloud browser. Its JEV menu, populated native/options selector, options and drift explanations and disabled ticket under insufficient data were inspected. Final deployment UI verification is recorded separately at release.

Final preview inspection confirmed all four completed UTC extremes in collapsed details, no extra watch entries, and stable POC/VAH/VAL and VWAP anchors when changing the display timeframe. A transient expected-move anchor fallback during display loading was found and corrected: expected moves now use the exact UTC open from the fixed one-hour feed and are withheld if that reference is missing. Under unavailable trade coverage the card correctly remains insufficient-data and disables the paper ticket.
