>>> COMPLETED BY: Codex
>>> STATUS: REVIEW REQUIRED
>>> BRANCH: agent/release-d
>>> COMMIT: fde9aaf3bbe21532fd56ba8542705b1ef0e72409
>>> TESTS: Production build, TypeScript, 698 Vitest tests across 129 files, 8 Chromium scenarios
>>> NEXT AGENT: Architect
>>> ACTION REQUIRED: Verify production, monitor live coverage and notification permissions. Keep unattended delivery disabled.
>>> TARGET: Release D, R11 through R16

## 12 December 2026

Open Chart > Order flow next to Net Drift. Live observations only. Replay and demo do not borrow current tape. No orders, new credentials or paid services.

- Footprint. Pick a candle. Compare observed BTC and taker buys with Binance. Rows show aggressive USD. The default diagonal test requires 3x a nonzero neighbor, at least $50k on the larger side and a $25k difference. A stack spans three consecutive bins. Extreme bins with both sides traded are unfinished at the selected resolution. Separate live overlay cells are captured trades, with closed-bar imbalance highlights gated on totals. Historical requests use aggregate IDs after the first page, up to four pages of 1,000 for a candle up to one hour. Incomplete data stays flagged. Removed anatomy-based synthetic cells and substitution of volume for missing book data.
- Tape. Change venue on the chart. Bubbles group same-side Binance aggregate prints by time and venue. Inspect the member IDs. Filters change displayed groups only. Session baseline uses 30 to 300 earlier seconds excluding the last ten. Impact uses the observed change in price per million gross USD, with a minimum of 20 prints and $100k. Anchored signed USD CVD shows partial coverage when the anchor falls outside contiguous memory. Venues remain separate.
- Depth. The sequenced feed supplies the most recent 120 observed book frames per open scope. At most 50 prices per side. Visible addition and removal are net changes and executed USD is separate. Quotes leaving the observable range lack a comparable change. Three depleted levels with matching executions suggest a sweep. Refill is an inference. No cancellation attribution, hidden order claims, spoofing diagnosis or durable full-depth archive.
- Visits. Live observations use the current venue, chart interval, DTE and expiry. The previous observation supplies known levels. Freeze the zone on approach. Require a print inside before a sweep. Closed candles confirm a hold or reclaim on the approach side. Two through closes indicate acceptance. A later adverse close after a hold or reclaim invalidates the reaction. Continuity breaks close active visits. New point zones default to two basis points per side. A completed visit has a one-minute quiet period. Select a marker for frozen evidence. Live JEV opens current context. Profile, skew and premium changes are contextual. Front skew changes require matching expiry. No scoring or orders.
- JEV. Possible absorption requires at least ten prints, $10k, adverse signed flow above 45% of gross and participation over 1.5x baseline with stalled progress. Possible exhaustion compares completed five-second windows. These are uncalibrated research rules. Optional TDI divergence uses pivots with two closed bars on either side. Both pivot and confirmation times are visible.
- Alerts. Right-click chart price or level. Choose Sweep then Reclaim, optional evidence, cooldown and expiry. Watch interval follows the chart. Events retain their close or intrabar semantics. The proximity setting applies to all new point visits in scope. Rules and 400 recent events persist per scope in browser storage. Sound and browser notifications require opt-in. Evaluation requires the matching chart to remain open and active. Desktop and mobile notification permission, background suspension and multi-tab behavior need field checks. Telegram and email need credentials and a delivery service. Closed-browser push needs shared monitoring and subscriptions. Leave all three disabled pending a verified no-cost service and user configuration.

## Acceptance evidence

The 14 sampled closed Binance BTCUSDT minutes from 20:32 through 20:38 UTC included seven spot and seven perpetual observations. All spot and five perpetual candles matched both BTC totals. At 20:35 perpetual tape exceeded the candle by 0.002 BTC, at 20:36 the shortfall was 0.002 BTC. Keep both unconfirmed. This sample does not establish long-term reliability.

A second-by-second local playback of observed spot aggregates against a retrospective test price of $47,800 with ±1 bp logged approach and touch at 20:38:01 UTC, sweep at 20:38:28 and reclaim at 20:39:00. One alert. Mixed or supportive tape. This is a functional check, not a strategy backtest. Deterministic fixtures cover possible absorption in both directions, false breaks, simultaneous sequences, missing evidence, migration, expiry and duplicate suppression. Chromium scenarios use controlled feeds. No unattended notification or physical-device claim.

For rollback revert the D merge as a unit. Retain browser keys beginning btc-flow-d1 and any earlier saved layouts. Release E is next. Independent field acceptance and earlier A to C follow-ups remain open.
