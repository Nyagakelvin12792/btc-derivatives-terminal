import type { CandlestickData, HistogramData, UTCTimestamp } from 'lightweight-charts';
import type { BinanceMarketBar, BinanceOrderBook } from './types';

export interface CvdBar extends CandlestickData<UTCTimestamp> {
    delta: number;
    reset: boolean;
}
export type CvdAnchor = 'VISIBLE' | 'UTC_DAY' | 'UTC_WEEK' | 'UTC_MONTH';
export interface LiquidityLevel {
    side: 'BID' | 'ASK';
    price: number;
    quantity: number;
    notionalUsd: number;
    share: number;
}

function anchorKey(timeSeconds: number, anchor: CvdAnchor): number {
    if (anchor === 'VISIBLE') return 0;
    if (anchor === 'UTC_DAY') return Math.floor(timeSeconds / 86_400);
    // 1970-01-01 was Thursday (day 0); Monday starts at day 4 -> +3 aligns week boundaries on Monday 00:00 UTC.
    if (anchor === 'UTC_WEEK') return Math.floor((timeSeconds + 3 * 86_400) / 604_800);
    const date = new Date(timeSeconds * 1_000);
    return date.getUTCFullYear() * 12 + date.getUTCMonth();
}

export function buildCvdBars(
    bars: readonly { time: number | UTCTimestamp; delta?: number }[],
    anchor: CvdAnchor = 'VISIBLE',
): CvdBar[] {
    let cumulative = 0;
    let previousAnchor: number | null = null;
    return bars.map((bar) => {
        const barTime = Number(bar.time);
        const delta = bar.delta ?? 0;
        const currentAnchor = anchorKey(barTime, anchor);
        const reset = previousAnchor !== currentAnchor;
        if (reset) cumulative = 0;
        const open = cumulative;
        const close = open + delta;
        cumulative = close;
        previousAnchor = currentAnchor;
        return {
            time: bar.time as UTCTimestamp,
            open,
            high: Math.max(open, close),
            low: Math.min(open, close),
            close,
            delta,
            reset,
        };
    });
}

export function buildDeltaHistogram(
    bars: readonly { time: number | UTCTimestamp; delta?: number }[],
): HistogramData<UTCTimestamp>[] {
    return bars.map((bar) => {
        const delta = bar.delta ?? 0;
        return {
            time: bar.time as UTCTimestamp,
            value: delta,
            color: delta >= 0 ? 'rgba(39, 211, 170, 0.8)' : 'rgba(239, 93, 115, 0.8)',
        };
    });
}

export function selectLiquidityLevels(book: BinanceOrderBook | null, count = 8): LiquidityLevel[] {
    if (!book) return [];
    const levels = [
        ...book.bids.map((level) => ({ ...level, side: 'BID' as const })),
        ...book.asks.map((level) => ({ ...level, side: 'ASK' as const })),
    ].sort((a, b) => b.notionalUsd - a.notionalUsd).slice(0, count);
    const maxNotional = Math.max(...levels.map((level) => level.notionalUsd), 1);
    return levels.map((level) => ({ ...level, share: level.notionalUsd / maxNotional }));
}
