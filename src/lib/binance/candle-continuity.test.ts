import { describe, expect, it } from 'vitest';
import {
    computeHistoryPageEndTimes,
    detectRecentGaps,
    INTERVAL_SECONDS,
    isAlignedBar,
    mergeCandlesContiguously,
    sanitizeAndSortCandles,
} from './candle-continuity';
import type { BinanceMarketBar } from './types';

function bar(time: number, close = 60_000): BinanceMarketBar {
    return {
        time,
        closeTime: (time + 60) * 1_000 - 1,
        open: close - 10,
        high: close + 20,
        low: close - 20,
        close,
        volume: 12,
        quoteVolume: 12 * close,
        trades: 40,
        takerBuyVolume: 7,
        takerSellVolume: 5,
        delta: 2,
    };
}

describe('candle-continuity', () => {
    it('validates interval alignment and finite OHLCV bounds', () => {
        expect(isAlignedBar(bar(3600), INTERVAL_SECONDS['1h'])).toBe(true);
        expect(isAlignedBar(bar(3660), INTERVAL_SECONDS['1h'])).toBe(false);
        expect(isAlignedBar({ ...bar(3600), open: 0 }, INTERVAL_SECONDS['1h'])).toBe(false);
        expect(isAlignedBar({ ...bar(3600), high: 100, low: 200 }, INTERVAL_SECONDS['1h'])).toBe(false);
    });

    it('deduplicates, filters misaligned bars, sorts ascending, and trims to maxBars', () => {
        const cleaned = sanitizeAndSortCandles(
            [
                bar(10_800, 100),
                bar(3_600, 90),
                bar(3_660, 95), // off-grid for 1h
                bar(7_200, 98),
                bar(10_800, 105), // newer duplicate overrides 100
            ],
            INTERVAL_SECONDS['1h'],
            2,
        );
        expect(cleaned.map((b) => [b.time, b.close])).toEqual([
            [7_200, 98],
            [10_800, 105],
        ]);
    });

    it('never emits lone WS bars before REST base candles hydrate', () => {
        const res = mergeCandlesContiguously([], [bar(7_200, 61_000)], INTERVAL_SECONDS['1h'], 100);
        expect(res.candles).toEqual([]);
        expect(res.needsGapFill).toBe(false);
    });

    it('updates current bar or appends contiguous next bar without triggering gap-fill', () => {
        const base = [bar(3_600, 60_000), bar(7_200, 60_100)];
        const res = mergeCandlesContiguously(
            base,
            [bar(7_200, 60_150), bar(10_800, 60_250)],
            INTERVAL_SECONDS['1h'],
            100,
        );
        expect(res.candles.map((b) => [b.time, b.close])).toEqual([
            [3_600, 60_000],
            [7_200, 60_150],
            [10_800, 60_250],
        ]);
        expect(res.needsGapFill).toBe(false);
        expect(res.gapCount).toBe(0);
    });

    it('refuses to stitch across skipped bars and flags needsGapFill', () => {
        const base = [bar(3_600, 60_000), bar(7_200, 60_100)];
        // Skips 10_800 and 14_400
        const res = mergeCandlesContiguously(
            base,
            [bar(18_000, 60_500)],
            INTERVAL_SECONDS['1h'],
            100,
        );
        expect(res.candles).toHaveLength(2);
        expect(res.candles.at(-1)?.time).toBe(7_200);
        expect(res.needsGapFill).toBe(true);
        expect(res.gapCount).toBe(2);
    });

    it('detects gaps only inside the trailing window', () => {
        const ancientGapCandles = [
            bar(0),
            bar(7_200), // missing 3_600 (outside tail window of 3 bars)
            bar(10_800),
            bar(14_400),
            bar(18_000),
        ];
        expect(detectRecentGaps(ancientGapCandles, INTERVAL_SECONDS['1h'], 3)).toEqual({
            gapCount: 0,
            lastGapBeforeSec: null,
        });
        expect(detectRecentGaps([bar(3_600), bar(10_800), bar(14_400)], INTERVAL_SECONDS['1h'], 3)).toEqual({
            gapCount: 1,
            lastGapBeforeSec: 10_800,
        });
    });

    it('computes non-overlapping parallel backward cursor endTimes', () => {
        const endTimes = computeHistoryPageEndTimes(10_000_000, 60, 1_000, 3);
        expect(endTimes).toEqual([
            9_999_999_999,
            9_939_999_999,
            9_879_999_999,
        ]);
    });
});
