import type { BinanceMarketBar, MarketVenue } from '../binance/types';
import type { ClassifiedTradeV1 } from '../orderflow/contracts';
import type { ReplayPrecisionMode } from '../replay/historical-replay-engine';
import type { SimulatorExecutionMode } from './prop-firm-engine';

export type ValuationSourceKind =
    | 'BINANCE_PERP_TRADE'
    | 'BINANCE_SPOT_TRADE'
    | 'REPLAY_TRADE'
    | 'REPLAY_1M_BAR'
    | 'DEMO'
    | 'OVERRIDE';

export interface SimulatorValuationQuote {
    price: number;
    timestampMs: number;
    source: ValuationSourceKind;
    sourceLabel: string;
    venue: MarketVenue;
    executionMode: SimulatorExecutionMode;
    sessionId: string;
    stale: boolean;
    eventId?: string;
}

export interface ReplayValuationInput {
    replayTrades: readonly ClassifiedTradeV1[];
    replayBase1mBars: readonly BinanceMarketBar[];
    replayCursorMs: number;
    replayPrecisionMode: ReplayPrecisionMode;
    venue: MarketVenue;
    sessionId: string;
    previousValid?: SimulatorValuationQuote | null;
}

export interface LiveValuationInput {
    lastTradePrice: number | null;
    lastTradeTimeMs: number | null;
    lastTradeId?: string | null;
    tickerLastPrice: number | null;
    tickerTimeMs: number | null;
    venue: MarketVenue;
    feedState: 'CONNECTING' | 'LIVE' | 'STALE' | 'OFFLINE';
    streamStale: boolean;
    previousValid?: SimulatorValuationQuote | null;
    fallbackDemoPrice?: number;
    isDemo?: boolean;
}

export function formatValuationSourceBadge(quote: SimulatorValuationQuote): string {
    switch (quote.source) {
        case 'BINANCE_PERP_TRADE':
            return 'Perp Last Trade';
        case 'BINANCE_SPOT_TRADE':
            return 'Spot Last Trade';
        case 'REPLAY_TRADE':
            return 'Replay Trade';
        case 'REPLAY_1M_BAR':
            return 'Replay 1m Base';
        case 'OVERRIDE':
            return 'Injected Quote';
        case 'DEMO':
        default:
            return 'Snapshot Quote';
    }
}

/**
 * Resolves a single canonical replay valuation quote anchored strictly to the
 * replay cursor using raw historical trades (in TRADE mode) or base 1m bars
 * (never aggregated chart timeframe bars).
 */
export function resolveReplayValuationQuote({
    replayTrades,
    replayBase1mBars,
    replayCursorMs,
    replayPrecisionMode,
    venue,
    sessionId,
    previousValid,
}: ReplayValuationInput): SimulatorValuationQuote {
    if (replayPrecisionMode === 'TRADE' && replayTrades.length > 0) {
        // Binary search latest trade <= replayCursorMs
        let lo = 0;
        let hi = replayTrades.length - 1;
        let best = -1;
        while (lo <= hi) {
            const mid = (lo + hi) >> 1;
            if (replayTrades[mid].tradeTime <= replayCursorMs) {
                best = mid;
                lo = mid + 1;
            } else {
                hi = mid - 1;
            }
        }
        if (best >= 0 && Number.isFinite(replayTrades[best].price) && replayTrades[best].price > 0) {
            const trade = replayTrades[best];
            return {
                price: trade.price,
                timestampMs: trade.tradeTime,
                source: 'REPLAY_TRADE',
                sourceLabel: `Replay Trade (${venue === 'BINANCE_SPOT' ? 'Spot' : 'Perp'})`,
                venue,
                executionMode: 'REPLAY',
                sessionId,
                stale: false,
                eventId: `rtrd-${trade.aggregateTradeId}-${trade.tradeTime}`,
            };
        }
    }

    if (replayBase1mBars.length > 0) {
        // Prefer latest 1m bar that opened on or before the replay cursor
        let lo = 0;
        let hi = replayBase1mBars.length - 1;
        let best = -1;
        while (lo <= hi) {
            const mid = (lo + hi) >> 1;
            const barTimeMs = replayBase1mBars[mid].time * 1000;
            if (barTimeMs <= replayCursorMs) {
                best = mid;
                lo = mid + 1;
            } else {
                hi = mid - 1;
            }
        }
        if (best >= 0) {
            const bar = replayBase1mBars[best];
            const barTs = bar.closeTime <= replayCursorMs ? bar.closeTime : bar.time * 1000;
            if (Number.isFinite(bar.close) && bar.close > 0) {
                return {
                    price: bar.close,
                    timestampMs: barTs,
                    source: 'REPLAY_1M_BAR',
                    sourceLabel: `Replay 1m Base (${venue === 'BINANCE_SPOT' ? 'Spot' : 'Perp'})`,
                    venue,
                    executionMode: 'REPLAY',
                    sessionId,
                    stale: false,
                    eventId: `rbar-${bar.time}-${replayCursorMs}`,
                };
            }
        }
    }

    if (
        previousValid &&
        previousValid.executionMode === 'REPLAY' &&
        previousValid.sessionId === sessionId &&
        previousValid.price > 0
    ) {
        return {
            ...previousValid,
            stale: true,
        };
    }

    return {
        price: 0,
        timestampMs: replayCursorMs,
        source: 'REPLAY_1M_BAR',
        sourceLabel: 'Replay Awaiting Base Bar',
        venue,
        executionMode: 'REPLAY',
        sessionId,
        stale: true,
    };
}

/**
 * Resolves live paper valuation quote exclusively from the venue's last-traded
 * stream or ticker — completely decoupled from the selected chart timeframe.
 */
export function resolveLiveValuationQuote({
    lastTradePrice,
    lastTradeTimeMs,
    lastTradeId,
    tickerLastPrice,
    tickerTimeMs,
    venue,
    feedState,
    streamStale,
    previousValid,
    fallbackDemoPrice = 0,
    isDemo = false,
}: LiveValuationInput): SimulatorValuationQuote {
    const source: ValuationSourceKind = venue === 'BINANCE_SPOT' ? 'BINANCE_SPOT_TRADE' : 'BINANCE_PERP_TRADE';
    const venueName = venue === 'BINANCE_SPOT' ? 'Binance Spot' : 'Binance USDT-M Perp';

    if (isDemo) {
        const price =
            previousValid && previousValid.price > 0
                ? previousValid.price
                : fallbackDemoPrice > 0
                  ? fallbackDemoPrice
                  : 0;
        return {
            price,
            timestampMs: Date.now(),
            source: 'DEMO',
            sourceLabel: 'Demo Snapshot',
            venue,
            executionMode: 'LIVE_PAPER',
            sessionId: 'live-paper',
            stale: false,
        };
    }

    if (lastTradePrice !== null && Number.isFinite(lastTradePrice) && lastTradePrice > 0) {
        return {
            price: lastTradePrice,
            timestampMs: lastTradeTimeMs ?? Date.now(),
            source,
            sourceLabel: `${venueName} Last Trade`,
            venue,
            executionMode: 'LIVE_PAPER',
            sessionId: 'live-paper',
            stale: streamStale || feedState === 'OFFLINE',
            eventId: lastTradeId ?? undefined,
        };
    }

    if (tickerLastPrice !== null && Number.isFinite(tickerLastPrice) && tickerLastPrice > 0) {
        return {
            price: tickerLastPrice,
            timestampMs: tickerTimeMs ?? Date.now(),
            source,
            sourceLabel: `${venueName} Ticker Last`,
            venue,
            executionMode: 'LIVE_PAPER',
            sessionId: 'live-paper',
            stale: feedState === 'OFFLINE' || feedState === 'STALE',
        };
    }

    if (previousValid && previousValid.venue === venue && previousValid.executionMode === 'LIVE_PAPER' && previousValid.price > 0) {
        return {
            ...previousValid,
            stale: true,
        };
    }

    return {
        price: fallbackDemoPrice > 0 ? fallbackDemoPrice : 0,
        timestampMs: Date.now(),
        source,
        sourceLabel: `${venueName} Connecting`,
        venue,
        executionMode: 'LIVE_PAPER',
        sessionId: 'live-paper',
        stale: true,
    };
}
