import type { BinanceMarketBar, MarketVenue } from '../binance/types';
import type { ClassifiedTradeV1 } from '../orderflow/contracts';
import { TIMEFRAME_SECONDS, type ChartTimeframe } from '../../components/terminal/types';

export type ReplayPrecisionMode = 'TRADE' | 'BAR_ONLY';

export interface ReplayFeedCoverage {
    venue: MarketVenue;
    candlesAvailable: boolean;
    candleSourceLabel: string;
    tradesAvailable: boolean;
    tradeCount: number;
    tradeWindowStartMs: number | null;
    tradeWindowEndMs: number | null;
    depthAvailable: false;
    depthReason: string;
    optionsAvailable: boolean;
    optionsReason: string;
    precisionMode: ReplayPrecisionMode;
    disclosureSummary: string;
}

export interface BuildCausalCandlesParams {
    base1mBars: BinanceMarketBar[];
    baseTimeframeBars?: BinanceMarketBar[];
    trades?: ClassifiedTradeV1[];
    timeframe: ChartTimeframe;
    cursorTimeMs: number;
    precisionMode?: ReplayPrecisionMode;
}

export function buildReplayFeedCoverage(params: {
    venue: MarketVenue;
    base1mBars: BinanceMarketBar[];
    trades: ClassifiedTradeV1[];
    tradeWindowStartMs: number | null;
    tradeWindowEndMs: number | null;
    hasHistoricalOptions?: boolean;
    precisionMode: ReplayPrecisionMode;
}): ReplayFeedCoverage {
    const tradesAvailable = params.trades.length > 0 && params.precisionMode === 'TRADE';
    const hasOptions = Boolean(params.hasHistoricalOptions);
    const depthReason = 'Binance REST does not store historical L2 depth';
    const optionsReason = hasOptions
        ? 'Historical Deribit prints loaded for this window'
        : 'Historical options chain/GEX snapshots unavailable for past dates';

    const precisionLabel = tradesAvailable
        ? `Trade-level (${params.trades.length.toLocaleString()} aggTrades)`
        : params.venue === 'BINANCE_PERP' &&
            params.base1mBars.length > 0 &&
            params.base1mBars[params.base1mBars.length - 1].time * 1000 < Date.now() - 47 * 3_600_000
          ? 'Bar-only (1m OHLCV; Perp aggTrades limited to last 48h — Spot has older ticks)'
          : 'Bar-only (1m OHLCV)';

    return {
        venue: params.venue,
        candlesAvailable: params.base1mBars.length > 0,
        candleSourceLabel: `${params.venue} 1m klines`,
        tradesAvailable,
        tradeCount: params.trades.length,
        tradeWindowStartMs: params.tradeWindowStartMs,
        tradeWindowEndMs: params.tradeWindowEndMs,
        depthAvailable: false,
        depthReason,
        optionsAvailable: hasOptions,
        optionsReason,
        precisionMode: params.precisionMode,
        disclosureSummary: `${precisionLabel} · L2 Depth: N/A (${depthReason}) · Options/Gamma: N/A`,
    };
}

/**
 * Computes strictly causal bars up to `cursorTimeMs` across all chart timeframes.
 * - Any interval whose close time is <= cursorTimeMs uses complete historical OHLCV.
 * - The currently developing candle whose open <= cursorTimeMs < closeTime is built
 *   ONLY from completed sub-bars and trades with tradeTime <= cursorTimeMs.
 * - At exact open (no closed sub-bars and no trades yet at/after open), returns flat open
 *   with zero volume so future highs/lows/closes never leak backward.
 * - Pure function: identical (base1mBars, trades, cursorTimeMs) produces identical bars
 *   at 0.5x, 1x, 4x, or 10x playback speeds.
 */
export function buildCausalCandlesAtCursor({
    base1mBars,
    baseTimeframeBars = [],
    trades = [],
    timeframe,
    cursorTimeMs,
    precisionMode = 'TRADE',
}: BuildCausalCandlesParams): BinanceMarketBar[] {
    const tfSec = TIMEFRAME_SECONDS[timeframe];
    const tfMs = tfSec * 1000;
    const cursorSec = Math.floor(cursorTimeMs / 1000);

    const sorted1m = [...base1mBars]
        .filter((b) => b.time <= cursorSec)
        .sort((a, b) => a.time - b.time);

    const sortedTf = [...baseTimeframeBars]
        .filter((b) => b.time <= cursorSec)
        .sort((a, b) => a.time - b.time);

    // Filter strictly causal trades
    const causalTrades = trades.filter((t) => t.tradeTime <= cursorTimeMs);

    // Build causal 1m bars first
    const causal1m: BinanceMarketBar[] = [];
    for (const bar of sorted1m) {
        const barStartMs = bar.time * 1000;
        const barEndMs = barStartMs + 60_000;
        if (barEndMs <= cursorTimeMs) {
            causal1m.push(bar);
            continue;
        }
        // Currently forming 1m candle (barStartMs <= cursorTimeMs < barEndMs)
        const bucketTrades = precisionMode === 'TRADE'
            ? causalTrades.filter((t) => t.tradeTime >= barStartMs && t.tradeTime <= cursorTimeMs)
            : [];

        if (bucketTrades.length > 0) {
            let high = bar.open;
            let low = bar.open;
            let close = bar.open;
            let volume = 0;
            let quoteVolume = 0;
            let takerBuyVolume = 0;
            let takerSellVolume = 0;
            for (const trade of bucketTrades) {
                if (trade.price > high) high = trade.price;
                if (trade.price < low) low = trade.price;
                close = trade.price;
                volume += trade.quantityBtc;
                quoteVolume += trade.notionalUsd;
                if (trade.aggressor === 'BUY') {
                    takerBuyVolume += trade.quantityBtc;
                } else {
                    takerSellVolume += trade.quantityBtc;
                }
            }
            causal1m.push({
                time: bar.time,
                closeTime: cursorTimeMs,
                open: bar.open,
                high,
                low,
                close,
                volume,
                quoteVolume,
                trades: bucketTrades.length,
                takerBuyVolume,
                takerSellVolume,
                delta: takerBuyVolume - takerSellVolume,
            });
        } else {
            // Strict causality: never leak future close/high/low/volume before trades or close
            causal1m.push({
                time: bar.time,
                closeTime: cursorTimeMs,
                open: bar.open,
                high: bar.open,
                low: bar.open,
                close: bar.open,
                volume: 0,
                quoteVolume: 0,
                trades: 0,
                takerBuyVolume: 0,
                takerSellVolume: 0,
                delta: 0,
            });
        }
    }

    if (timeframe === '1m') {
        return causal1m;
    }

    // Group causal 1m bars into target timeframe buckets
    const groupedBuckets = new Map<number, BinanceMarketBar[]>();
    for (const bar1m of causal1m) {
        const bucketTime = Math.floor(bar1m.time / tfSec) * tfSec;
        const list = groupedBuckets.get(bucketTime);
        if (list) {
            list.push(bar1m);
        } else {
            groupedBuckets.set(bucketTime, [bar1m]);
        }
    }

    const first1mBucket = causal1m.length > 0 ? Math.floor(causal1m[0].time / tfSec) * tfSec : Number.POSITIVE_INFINITY;
    const outputMap = new Map<number, BinanceMarketBar>();

    // Use pre-fetched completed higher-TF history strictly BEFORE the 1m coverage window
    for (const bar of sortedTf) {
        const barStartMs = bar.time * 1000;
        const barEndMs = barStartMs + tfMs;
        if (bar.time < first1mBucket && barEndMs <= cursorTimeMs) {
            outputMap.set(bar.time, bar);
        }
    }

    // Aggregate all buckets covered by causal 1m bars (complete prior buckets + developing active bucket)
    for (const [bucketTime, subBars] of groupedBuckets.entries()) {
        subBars.sort((a, b) => a.time - b.time);
        const firstSub = subBars[0];
        // Note: if base1mBars started mid-bucket (only partially covering this earlier bucket) and sortedTf has a completed bar, prefer sortedTf if complete!
        const bucketEndMs = bucketTime * 1000 + tfMs;
        if (bucketTime === first1mBucket && firstSub.time > bucketTime && bucketEndMs <= cursorTimeMs) {
            const matchingTf = sortedTf.find((b) => b.time === bucketTime);
            if (matchingTf) {
                outputMap.set(bucketTime, matchingTf);
                continue;
            }
        }

        let open = firstSub.open;
        let high = firstSub.open;
        let low = firstSub.open;
        let close = firstSub.close;
        let volume = 0;
        let quoteVolume = 0;
        let tradeCount = 0;
        let takerBuyVolume = 0;
        let takerSellVolume = 0;
        let closeTime = firstSub.closeTime;

        for (let idx = 0; idx < subBars.length; idx++) {
            const sb = subBars[idx];
            if (idx === 0) {
                open = sb.open;
                high = sb.high;
                low = sb.low;
            } else {
                if (sb.high > high) high = sb.high;
                if (sb.low < low) low = sb.low;
            }
            close = sb.close;
            closeTime = sb.closeTime;
            volume += sb.volume;
            quoteVolume += sb.quoteVolume;
            tradeCount += sb.trades;
            takerBuyVolume += sb.takerBuyVolume;
            takerSellVolume += sb.takerSellVolume;
        }

        outputMap.set(bucketTime, {
            time: bucketTime,
            closeTime: Math.min(closeTime, bucketEndMs - 1),
            open,
            high,
            low,
            close,
            volume,
            quoteVolume,
            trades: tradeCount,
            takerBuyVolume,
            takerSellVolume,
            delta: takerBuyVolume - takerSellVolume,
        });
    }

    return Array.from(outputMap.values()).sort((a, b) => a.time - b.time);
}
