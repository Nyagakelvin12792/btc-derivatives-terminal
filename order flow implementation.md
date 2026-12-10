# Order Flow Implementation

Planning baseline · 10 December 2026 · BTC terminal · Dedicated implementation track

**Status: proposed. No collector, feed certification or feature completion is implied.** Resume from the first unchecked milestone. Keep this track separate from the main five-release queue. Coordinate interfaces with R01, R07, R10–R16, R18–R21. Keep trading simulated and manual.

## Objective

Build a trustworthy BTC execution and liquidity workspace inspired by DeepCharts, ATAS and Bookmap. The central question is what buyers and sellers did when price reached a level, how displayed liquidity changed and whether price gained ground. Preserve the evidence available at the time.

Design original components. Use public documentation for interaction references. Do not assume access to proprietary algorithms, historical feeds or redistribution rights.

| Reference | Capability to study | Terminal deliverable |
|---|---|---|
| DeepCharts | Deep Print, Deep Trades, tape speed, profiles | Inspect a price row from aggregate volume down to contributing observed trades |
| ATAS | Bid/ask clusters, diagonal and stacked imbalance | Configurable footprint with reproducible thresholds and zone lifecycle |
| Bookmap | Historical depth and execution bubbles | Reconstructed book, time-price heatmap and synchronized tape |
| Existing BTC terminal | Anchors, walls, CVD, TDI, JEV and replay | Record level visits and compare outcomes without hindsight |

## Scope and constraints

Start with Binance BTCUSDT USD-M perpetuals. Add Binance BTCUSDT spot as a separate instrument. Never silently combine contracts, indexes, venues or aggressor conventions. Keep Deribit options as timestamped context. Label any basis difference between an options index and the traded market.

Target zero additional subscription spend. Verify current exchange terms, geographic availability, retention, display rights, rate limits and hosting quotas before deployment. If a source is unavailable, report the limitation. Keep paid feeds disabled. Do not promise uninterrupted capture until an always-on machine, storage, monitoring and recovery have been tested.

Prior inspection found exchange klines, aggregate trades, partial depth and a separate incremental-depth worker. Recheck current main before editing. Inspect src/lib/binance/client.server.ts, use-market-feed.ts, direct-browser-fallback.ts and liquidity-worker-protocol.ts under the same directory. Trace src/lib/amt, src/lib/indicators, src/lib/replay and src/components/terminal/MarketStructureChart.tsx. Identify every candle approximation, buffering cap, reset and demo fallback. Reuse verified components.

## Data contract and architecture

Exchange adapters → append-only capture → normalization and coverage checks → deterministic reducers → historical partitions and live subscriptions → chart, replay, JEV and research.

Use one calculation engine for live and replay. Keep connection handling outside reducers. Run continuous capture outside request-scoped web functions. Suggested starting stack: persistent collector on existing hardware, compressed Parquet partitions, DuckDB for historical queries, authenticated HTTP snapshots and resumable WebSocket deltas. Use existing TypeScript workers for display aggregation. Reserve Supabase for accounts, settings, bookmarks, compact summaries and manifests within verified quotas. Benchmark before committing to infrastructure.

| Record | Minimum fields |
|---|---|
| Envelope | schema version, venue, instrument, contract, exchange event time, receipt time, sequence or ID, source, precision, capture session |
| Execution | trade ID or aggregate ID, first/last IDs if provided, price ticks, quantity units, aggressor, maker flag, aggregation method |
| Depth snapshot | snapshot update ID, covered depth, sorted levels, tick size, timestamp |
| Depth change | first, last and previous update IDs where available, side, price, absolute displayed size |
| Derived bar or row | interval, start/end, price bin, buy/sell volume, quote turnover, count type, source coverage, revision |
| Level visit | immutable visit ID, frozen level and tolerance, first observed time, evidence timeline, invalidation, outcome |
| Manifest | partition, time bounds, ID bounds, counts, checksum, gaps, repair history, calculation version |

Use integer ticks and quantity steps or exact decimals. Preserve original timestamp precision and normalize explicitly. Use UTC and half-open intervals. Keep event time separate from the earliest time information became available. Never count overlapping raw and aggregate feeds twice. Keep provisional live and reconciled historical revisions distinguishable.

Coverage states: live verified, partial, stale, recovering, unavailable and simulated. Distinguish a verified empty interval from missing coverage. Every study exposes venue, units, source type, coverage bounds, last update and reason for degradation. Never substitute synthetic flow into a measured series.

## Delivery plan

Five review milestones. Work through the internal steps without requiring separate user approvals for routine engineering decisions. Each milestone ends with one integrated demonstration, test evidence, outstanding limitations and a rollback path.

### [ ] OF1 — Certify candles and establish durable capture

1. Inventory endpoints and write a capability matrix for spot and perpetuals. Separate individual prints, aggregate events, exchange candles, partial depth and incremental depth. Verify current stream routing and symbol filters.
2. Establish a baseline on quiet, busy and UTC rollover periods. Download archived execution files, verify published checksums, normalize timestamp units and compare archive, REST, live capture and terminal output.
3. Build independent exchange adapters with heartbeat, reconnect backoff, bounded queues, duplicate rejection, restart checkpoints and rate-limit handling. Store raw payloads before transformation where permitted. Preserve late events and revision history.
4. For Binance buyer-maker trades, classify the aggressor as seller. Otherwise classify buyer when the flag is valid. Keep unknown side separate. Verify conventions per adapter. Do not interpret aggregate messages as individual participants or individual fills.
5. Build closed 1m, 5m, 15m, 1H, 4H and daily candles from ordered executions. Compare open, high, low, close, base volume, quote turnover, taker buy volume and comparable counts to native candles. Separate last trade from index and mark prices. Investigate every discrepancy.
6. Start depth recording immediately alongside trades. Buffer updates, acquire the matching snapshot, discard covered updates and bridge following the venue-specific sequence rules. Apply absolute sizes and delete zero levels. On continuity failure invalidate the book, resnapshot and mark the gap. Keep periodic checkpoints. Never reconstruct missing depth from candles.
7. Partition by venue, instrument, stream and UTC date/hour. Write atomically, compact completed files and verify checksums. Measure bytes/day, query latency and disk growth over at least 72 hours. Set retention by measured cost. Prioritize trades, compact depth checkpoints, gap manifests and visit evidence. Never claim full replay after removing necessary deltas.
8. Test crashes, reconnects, duplicate delivery, clock skew, out-of-order messages, full disk and backup restoration. Expose service health and alert on gaps. Never log credentials.

**Exit:** Publish a candle reconciliation report with sample dates, counts, tolerances justified by exchange precision, discrepancies and coverage. Demonstrate restart without double counting and depth recovery without bridging unknown intervals. Classify unverified periods explicitly.

### [ ] OF2 — Build the execution-based study engine and footprint

1. Produce time, trade-count, base-volume and quote-value bars. Define boundary handling for oversized prints. Keep whole prints or explicitly label splits as synthetic. Disable exact tick-count bars when only aggregate counts are known.
2. Maintain price rows aligned to a fixed tick grid. Aggregate aggressive sells at bid on the left and aggressive buys at ask on the right. Retain unknown-side volume. Expose configurable ticks per row, automatic zoom density and manual locking.
3. Compute signed delta = aggressive buys minus aggressive sells. CVD is the running sum from a defined anchor. Track intrabar extrema in execution order. Mark extrema approximate where message aggregation loses ordering.
4. Compute VWAP = sum(price × base quantity) / sum(base quantity). Calculate weighted dispersion from the same trades. Define anchor inclusion, zero-volume handling and session resets. Do not distribute candle volume across prices when claiming measured profiles.
5. Build anchored volume, delta and composite profiles. Document POC tie-breaking, value area target and expansion rules, HVN/LVN thresholds and Delta POC convention. Preserve developing history. Support common anchors, independent copies and exact start/end times.
6. Add footprint modes for bid × ask, delta, volume, profile and imbalance only. Include totals, POC, extremes, delta percentage, session separators and optional unfinished-auction candidates. Hide text gracefully at low zoom.
7. Implement diagonal buy imbalance as ask volume at price p divided by bid volume one row below. Sell imbalance uses bid at p divided by ask one row above. Also offer horizontal comparison. Specify minimum numerator, denominator policy, ratio and consecutive rows. Start research with 3:1 and three adjacent rows. Treat missing denominators as unavailable. Make genuine zeros an explicit configurable case. Track active, touched, invalidated and expired zones.
8. Separate spot and perpetual CVD. For optional composites disclose weighting, conversion, venue coverage and clock alignment. Keep chart timeframe independent of the underlying anchor and bin definitions.

**Exit:** Hand-computed fixtures match every row and total. A 2 BTC buy at 100 and 1 BTC sell at 101 produce volume 3, delta +1 and VWAP 100⅓. Changing display timeframe preserves the same anchored results at common endpoints. Verify no extra candle slots from finer study timestamps. Test sparse periods, partial anchors and replay cutoffs.

### [ ] OF3 — DOM, historical heatmap and transaction tape

1. Build a collapsible DOM with price ladder, bids, asks, spread, recent executions, cumulative depth, imbalance and optional session profile. Add center, freeze, recenter and tick grouping. Keep simulation controls separate.
2. Render depth history by time and price. Preserve additions, reductions and executions separately. Use adjustable intensity, percentile normalization, persistence and minimum size. Show uncovered depth and disconnected periods distinctly. Never paint today's liquidity backward.
3. Add Time and Sales with exchange time, side, price, size, venue, ID and source precision. Support pause, filtering and inspection while capture continues.
4. Add execution bubbles with size thresholds in BTC, quote value or historical percentile. Offer separate individual and grouped modes. Scale area consistently, limit overlap and expose underlying IDs, time span and constituent count when known.
5. Add tape speed in messages/sec, verified trades/sec, BTC/sec and quote turnover/sec. Compare with rolling historical baselines by session. Avoid future observations in thresholds. Separate activity bursts from directional progress.
6. Use tiled rendering, bounded buffers, background workers, incremental updates and viewport queries. Reuse chart timestamps, crosshair and price projection. Keep numerical aggregation independent of rendering resolution.

**Exit:** Replay a recorded depth segment from a checkpoint. Match the reconstructed book at selected times and validate sequence continuity. Bubble totals reconcile to tape. Demonstrate zoom, pan, disconnect and recovery. Capture frame-time percentiles, memory and latency under busy-market load.

### [ ] OF4 — Reaction analysis, alerts and JEV

1. Freeze each visit's original level, source, tolerance, timeframe and known-at timestamp. Support PDH/PDL, weekly/monthly extremes, VP, AVWAP, user zones and observed options walls. Preserve later migration as a separate event.
2. Measure aggressive volume, visit delta, price progress in ticks, volatility-adjusted movement, repeated tests, dwell time and post-touch behavior. Use minimum effort and liquidity filters. Compare like sessions. Separate approach, touch, sweep, reclaim, acceptance and invalidation.
3. Flag possible buy absorption when aggressive selling persists with limited downward progress. Mirror for sell absorption. Exhaustion requires declining effort. Require reliable executed trade coverage. Add depth corroboration separately. Do not infer passive identity from CVD alone.
4. Replenishment candidates compare displayed quantity, executions, observed refills and price response. Report competing explanations. Never label exact hidden size or a confirmed iceberg from aggregated depth.
5. Flag unusual liquidity withdrawals using persistence, approach distance, removed size, observed executions and repeated relocation. Separate ambiguous reductions. Never attribute identity, manipulation or spoofing intent.
6. Add sweep candidates, stacked imbalance retests and failed auctions. Distinguish observed facts, provisional interpretations and later confirmations. Record confirmation time. Never repaint earlier signals.
7. Use compact chart labels and an expandable Level Visit Inspector. Show source, units, evidence for and against, missing inputs and invalidation. Include changes since touch in drift, skew and wall rank only when point-in-time coverage exists. Preserve the removed AMT sidebar.
8. Route evidence into JEV and configurable alerts. Support independent conditions, cooldowns, deduplication and recovery. Prevent stale or approximate inputs from qualifying as measured confirmation. No automated order placement.

**Exit:** Demonstrate absorption versus continuation, exhaustion versus missing tape, refill versus withdrawal and a migrating wall. Verify a false-positive fixture for each detector. Confirm no alerts on stale feeds and no future leakage.

### [ ] OF5 — Replay, research and production qualification

1. Drive all panels from one replay clock. Support seek, step, speed, pause and bookmarks. Restore nearest checkpoint and replay deltas forward. Clearly separate as-observed and corrected historical modes.
2. Journal frozen inputs, chart state, planned versus filled risk, costs, slippage, excursion and outcomes. Respect the R21 manual placement gate.
3. Define reversal and continuation outcomes before running tests. Include failures, overlapping visits, sample counts, uncertainty, fees and adverse execution. Use chronological holdouts and compare each additional filter against the price/VP baseline.
4. Run a full-session soak test and repeated recovery drills. Test desktop and mobile, reconnects, daylight changes, UTC rollover, large history and multiple studies. Publish accuracy and performance reports. Keep incomplete features behind flags.
5. Release gradually. Preserve the current chart as fallback. Back up storage before migrations, test rollback and document collector restart, quota alerts and disaster recovery.

**Exit:** Reproduce a live visit from saved evidence, reconcile indicators and document any differences. Separate software correctness from trading effectiveness. Leave predictive claims open until supported by independent testing.

## Coordination and restart instructions

Antigravity owns most implementation, adapters and UI. ChatGPT/Codex owns independent reconciliation, fixtures, review and final UI polish after handoff. Agree on file ownership before coding. Follow repository coordination rules. Avoid concurrent edits to shared chart components.

When resuming, fetch current main, read AGENTS.md, STATE.md and this file. Start a fresh implementation branch from current main and bring this roadmap forward. Do not overwrite newer account, chart or simulator work. Start OF1 with a read-only audit and one BTC perpetual reference session. Establish capture before polishing visuals. Parallelize fixture preparation and UI prototypes against the agreed schema. Mark synthetic fixtures clearly.

Maintain one progress entry per milestone with owner, branch, commit, evidence paths, measured coverage, storage cost, blockers, rollback and next action. Distinguish planned, implemented, tested, deployed and independently verified. No spending, destructive migrations or exchange order permissions are authorized by this document.

## Primary references to recheck before implementation

- [Binance public archives and formats](https://github.com/binance/binance-public-data)
- [Historical downloads](https://data.binance.vision/)
- [Spot streams and local book rules](https://github.com/binance/binance-spot-api-docs/blob/master/web-socket-streams.md)
- [USD-M aggregate trades](https://developers.binance.com/docs/derivatives/usds-margined-futures/websocket-market-streams/Aggregate-Trade-Streams)
- [USD-M local order book](https://developers.binance.com/docs/derivatives/usds-margined-futures/websocket-market-streams/How-to-manage-a-local-order-book-correctly)
- [Deep Trades](https://www.deepcharts.com/helpcenter/article/deep-trades-deepchart)
- [Deep Print](https://www.deepcharts.com/helpcenter/article/deep-print)
- [Speed of Tape](https://www.deepcharts.com/helpcenter/article/speed-of-tape)
- [ATAS Stacked Imbalance](https://help.atas.net/en/support/home)
- [Bookmap heatmap](https://bookmap.com/knowledgebase/docs/KB-SettingUpAndOperating-HeatmapMainChart)
