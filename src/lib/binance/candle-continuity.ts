import type { BinanceInterval, BinanceMarketBar } from './types';

export const INTERVAL_SECONDS: Record<BinanceInterval, number> = {
    '1m': 60,
    '5m': 300,
    '15m': 900,
    '1h': 3_600,
    '4h': 14_400,
    '1d': 86_400,
};

export interface CandleGapDetectionResult {
    gapCount: number;
    lastGapBeforeSec: number | null;
}

export interface ContiguousCandleMergeResult {
    candles: BinanceMarketBar[];
    needsGapFill: boolean;
    gapCount: number;
}

/**
 * Validates that a bar has finite OHLCV fields, positive open, valid high/low ordering,
 * and a timestamp aligned to the active interval grid.
 */
export function isAlignedBar(bar: BinanceMarketBar, intervalSec: number): boolean {
    if (
        !Number.isFinite(bar.time) ||
        !Number.isFinite(bar.open) ||
        !Number.isFinite(bar.high) ||
        !Number.isFinite(bar.low) ||
        !Number.isFinite(bar.close) ||
        !Number.isFinite(bar.volume) ||
        bar.open <= 0 ||
        bar.high < bar.low ||
        intervalSec <= 0
    ) {
        return false;
    }
    return bar.time % intervalSec === 0;
}

/**
 * Filters invalid/misaligned bars, deduplicates by timestamp (later entry wins),
 * sorts strictly ascending, and caps length to `maxBars`.
 */
export function sanitizeAndSortCandles(
    bars: readonly BinanceMarketBar[],
    intervalSec: number,
    maxBars: number,
): BinanceMarketBar[] {
    if (maxBars <= 0 || bars.length === 0) return [];
    const byTime = new Map<number, BinanceMarketBar>();
    for (const bar of bars) {
        if (!isAlignedBar(bar, intervalSec)) continue;
        byTime.set(bar.time, bar);
    }
    const sorted = [...byTime.values()].sort((left, right) => left.time - right.time);
    return sorted.length > maxBars ? sorted.slice(-maxBars) : sorted;
}

/**
 * Scans only the trailing window (`tailWindow`) of sorted candles so ancient historical
 * exchange maintenance outages cannot trigger endless gap-fill refetches.
 */
export function detectRecentGaps(
    candles: readonly BinanceMarketBar[],
    intervalSec: number,
    tailWindow = 300,
): CandleGapDetectionResult {
    if (candles.length < 2 || intervalSec <= 0) {
        return { gapCount: 0, lastGapBeforeSec: null };
    }
    const startIdx = Math.max(1, candles.length - Math.max(1, tailWindow));
    let gapCount = 0;
    let lastGapBeforeSec: number | null = null;

    for (let i = startIdx; i < candles.length; i++) {
        const diff = candles[i].time - candles[i - 1].time;
        if (diff > intervalSec) {
            gapCount += Math.floor(diff / intervalSec) - 1;
            lastGapBeforeSec = candles[i].time;
        }
    }

    return { gapCount, lastGapBeforeSec };
}

/**
 * Merges WebSocket kline updates onto a hydrated REST base array while refusing to
 * stitch across missing bars. Flags `needsGapFill` whenever a future WS bar skips
 * one or more bars OR a gap exists in the trailing window.
 */
export function mergeCandlesContiguously(
    baseCandles: readonly BinanceMarketBar[],
    streamBars: readonly BinanceMarketBar[],
    intervalSec: number,
    maxBars: number,
): ContiguousCandleMergeResult {
    if (baseCandles.length === 0 || maxBars <= 0) {
        return { candles: [], needsGapFill: false, gapCount: 0 };
    }

    const next = baseCandles.slice();
    let needsGapFill = false;
    let wsGapCount = 0;

    for (const incoming of streamBars) {
        if (!isAlignedBar(incoming, intervalSec)) continue;
        const last = next[next.length - 1];
        if (!last) break;

        if (incoming.time === last.time) {
            next[next.length - 1] = incoming;
        } else if (incoming.time === last.time + intervalSec) {
            next.push(incoming);
        } else if (incoming.time > last.time + intervalSec) {
            needsGapFill = true;
            wsGapCount += Math.floor((incoming.time - last.time) / intervalSec) - 1;
        }
        // Ignore stale older WS ticks (incoming.time < last.time).
    }

    const trimmed = next.length > maxBars ? next.slice(-maxBars) : next;
    const recent = detectRecentGaps(trimmed, intervalSec);
    return {
        candles: trimmed,
        needsGapFill: needsGapFill || recent.gapCount > 0,
        gapCount: wsGapCount + recent.gapCount,
    };
}

/**
 * Computes `pageCount` parallel backward cursor `endTime` values (in epoch ms)
 * immediately preceding `earliestBarSec`.
 */
export function computeHistoryPageEndTimes(
    earliestBarSec: number,
    intervalSec: number,
    pageSize: number,
    pageCount: number,
): number[] {
    if (
        !Number.isFinite(earliestBarSec) ||
        !Number.isFinite(intervalSec) ||
        !Number.isFinite(pageSize) ||
        !Number.isFinite(pageCount) ||
        intervalSec <= 0 ||
        pageSize <= 0 ||
        pageCount <= 0
    ) {
        return [];
    }

    const endTimes: number[] = [];
    for (let i = 0; i < pageCount; i++) {
        const endTimeMs = Math.floor(earliestBarSec * 1_000 - 1 - i * pageSize * intervalSec * 1_000);
        if (endTimeMs > 0) {
            endTimes.push(endTimeMs);
        }
    }
    return endTimes;
}
