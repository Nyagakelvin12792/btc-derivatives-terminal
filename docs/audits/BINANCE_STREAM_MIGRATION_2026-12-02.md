# Binance stream migration audit, 2 December 2026

Scope: every WebSocket constructor and Binance REST consumer in this repository, plus downstream candles, studies, JEV, simulator price inputs, options context, replay and project-control routes. This is a migration audit, not a new UX20 strategy-graduation claim.

## Confirmed defects and corrections

1. Futures aggregate trades and candles used the legacy unpartitioned `/stream` route. Route market data to `/market`, and partial/diff depth to `/public`. Spot routing remains unchanged. Endpoint selection is centralized in `stream-endpoints.ts`.
2. Strict aggregate-trade validation rejected the documented migrated `st` field. Accept optional numeric `st: 1` for USD-M futures only. Reject CM, mistyped values, unexpected fields, other symbols and unsafe numbers. Continue using `q`, which includes RPI volume, in BTC units. Do not substitute `nq` or multiply by price twice.
3. Candle and partial-depth subscriptions shared a legacy socket. Depth packets and the WebSocket handshake marked candles LIVE even when no candle arrived. Use independent sockets and health states. Require a valid BTCUSDT candle for the requested interval, a current event timestamp, aligned current bucket and valid OHLC/volume before marking candles LIVE.
4. Partial-book normalization expected REST/Spot `bids/asks/lastUpdateId`. Migrated futures sends `b/a/u`, plus `st` and `ps`. Normalize both forms. Keep the independently reconstructed diff-depth book's sequence checks.
5. Silent connections could remain connected/buffering indefinitely. Add first-data/stall watchdogs and bounded reconnection to candle, partial depth, aggregate trade and diff-depth consumers. Invalid messages and handshakes do not reset the validated-stream watchdog. Disconnects retain visible tape gaps. Old socket callbacks and old snapshot promises cannot mutate replacement connections.
6. REST ticker last price could lag streamed candles, including JEV's price and simulator mark inputs. Prefer the validated streamed candle close and update the accompanying change calculation. REST still supplies 24-hour metadata and recovery history.
7. Candle/depth capture metadata hardcoded the Spot source even in Perp mode. Use the selected venue for both source and venue provenance.
8. JEV's generic missing-feed text hid which input failed. Supply separate tape and fixed 15-minute candle explanations. Distinguish a small live visit from a candle approximation. Keep all entry, continuity, freshness and evidence gates intact.

## Blast radius

| Area | Migration effect and verification |
| --- | --- |
| Main candles and 1H/15m study feeds | Live updates stalled or were falsely reported live. Fixed routing and independent validated health. Live probe decoded all six supported candle intervals. |
| Developing AVWAP, FRVP, bar delta/CVD, sessions, prior ranges | Historical REST data still populated, but developing updates depended on the affected candles. No changes to study formulas or anchors. |
| Executed trade delta/CVD, trade profile, order-flow evidence and JEV visits | Dead legacy tape plus strict rejection of `st`. Fixed parser/routing. Live runtime probe accepted 103 migrated trades, zero invalid events, with derived flow totals. |
| Public depth and heatmap | Legacy public data could still flow. Explicit public routing, futures partial-book normalization and silent-feed recovery added. Existing sequence/Perp `pu` tests retained. |
| Simulator display/mark inputs | Shared live-price consumers could fall back to older REST quotes. Prefer current streamed closes. Ledger, order sizing, risk limits and execution rules unchanged. |
| REST market/history/depth/profile/aggregate trades | Separate fapi routes. Production requests returned HTTP 200 and real BINANCE_PERP payloads. No migration-specific REST field/unit failure observed. |
| Deribit walls, IV, Net Drift | Separate provider. Production Deribit and Net Drift requests returned HTTP 200. Their integration into JEV remains subject to snapshot freshness, expiry and price/flow gates. |
| Replay and research | Stored candles remain available. Missing executed trade coverage is not reconstructed or relabeled as observed. Historical datasets and graduation requirements are unchanged. |
| Project control | Main page, UX20 page and API responded HTTP 200. No readiness gate relaxed. |

## Validation

- TypeScript `npx tsc --noEmit`: passed.
- Vitest: 107 files, 596 tests passed, including migrated payloads, unchanged Spot routes, first-message timeouts, invalid events, stale callbacks, snapshot races, reconnection gaps, candle/depth health separation and JEV explanations.
- `npm run build`: passed. Existing Next `preferredRegion` deprecation notice remains unrelated to this migration.
- Native live WebSocket probe through the revised parsers/runtime: 21 validated messages per interval (1m, 5m, 15m, 1h, 4h, 1d), 76 partial-depth messages, 103 accepted aggregate trades, zero invalid aggregate events over 12 seconds.
- Production REST smoke checks: market, history, depth, aggregate trades, volume profile, Deribit, Net Drift, project-control API and both project-control pages returned HTTP 200.
- A fresh browser session starts a new observation window. JEV still requires a newly observed visit and completed 15-minute confirmation. Existing missing tape history is not backfilled as live evidence.

Official contracts checked:

- https://developers.binance.com/en/docs/products/derivatives-trading-usds-futures/websocket-market-streams/Important-WebSocket-Change-Notice
- https://developers.binance.com/en/docs/catalog/core-trading-derivatives-trading-usd-s-m-futures/api/ws-streams/market

Preview browser verification: candles LIVE, growing tape (7,621 trades at inspection), L2 depth READY, selected anchored VWAP -1 SD JEV WATCHING. Built-in Binance REST candle check reported delta open/high/low/close all 0.00. The 4,000-bar 1H series had zero misaligned bars and zero gaps in the recent 300 bars. One older historical gap remained visible. The branch handoff records the preview deployment and release follow-up.
