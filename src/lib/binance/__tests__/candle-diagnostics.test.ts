import { describe, expect, it } from 'vitest';
import {
    compareBarAgainstReference,
    computeRenderLatencySummary,
    inspectCandleSeriesIntegrity,
    inspectSingleBarIntegrity,
} from '../candle-diagnostics';
import type { BinanceMarketBar } from '../types';

function makeBar(time: number, open: number, close = open, volume = 120): BinanceMarketBar {
    return {
        time,
        closeTime: time * 1_000 + 14_399_999,
        open,
        high: Math.max(open, close) + 40,
        low: Math.min(open, close) - 35,
        close,
        volume,
        quoteVolume: volume * close,
        trades: 4_500,
        takerBuyVolume: volume * 0.55,
        takerSellVolume: volume * 0.45,
        delta: volume * 0.1,
    };
}

describe('candle-diagnostics', () => {
    it('detects and classifies both 1-bar missing bucket gaps and multi-bar exchange maintenance gaps', () => {
        const base = 1_700_006_400; // aligned to 14,400s (4h)
        const candles: BinanceMarketBar[] = [
            makeBar(base, 68_000, 68_200),
            makeBar(base + 14_400, 68_200, 68_400),
            // 1 skipped 4H bucket here (+28_800 skipped -> next is +43_200)
            makeBar(base + 43_200, 68_450, 68_600),
            // 5 skipped 4H buckets here (maintenance outage: +57_600..+115_200 skipped -> next is +129_600)
            makeBar(base + 129_600, 69_000, 69_100),
        ];

        const diagnostics = inspectCandleSeriesIntegrity(candles, '4h', 'BINANCE_PERP', [12.4, 18.2, 41.0]);
        expect(diagnostics.totalBars).toBe(4);
        expect(diagnostics.alignedCount).toBe(4);
        expect(diagnostics.misalignedCount).toBe(0);
        expect(diagnostics.totalMissingBarsAcrossSeries).toBe(6);
        expect(diagnostics.gapWindows).toEqual([
            {
                afterTimeSec: base + 14_400,
                beforeTimeSec: base + 43_200,
                missingBars: 1,
                classification: 'MISSING_BUCKET_GAP',
            },
            {
                afterTimeSec: base + 43_200,
                beforeTimeSec: base + 129_600,
                missingBars: 5,
                classification: 'EXCHANGE_MAINTENANCE_SUSPECT',
            },
        ]);
        expect(diagnostics.renderLatency).toEqual({
            lastMs: 41,
            p50Ms: 18.2,
            p95Ms: 18.2,
            sampleCount: 3,
        });

        const single = inspectSingleBarIntegrity(candles, base + 43_200, '4h');
        expect(single?.classification).toBe('MISSING_BUCKET_GAP');
        expect(single?.missingPrecedingBars).toBe(1);
    });

    it('preserves genuine flat zero-volume bars cleanly without mislabeling them as dropped buckets', () => {
        const base = 1_700_006_400;
        const flatBar: BinanceMarketBar = {
            time: base + 14_400,
            closeTime: (base + 14_400) * 1_000 + 14_399_999,
            open: 68_200,
            high: 68_200,
            low: 68_200,
            close: 68_200,
            volume: 0,
            quoteVolume: 0,
            trades: 0,
            takerBuyVolume: 0,
            takerSellVolume: 0,
            delta: 0,
        };
        const single = inspectSingleBarIntegrity([makeBar(base, 68_000, 68_200), flatBar], base + 14_400, '4h');
        expect(single?.classification).toBe('FLAT_ZERO_VOLUME_GAP');
        expect(single?.missingPrecedingBars).toBe(0);
        expect(single?.ohlcOrderValid).toBe(true);
    });

    it('compares chart bar OHLCV against Binance BTCUSDT Perpetual within one tick', () => {
        const t = 1_700_006_400;
        const chartBar = makeBar(t, 68_120.5, 68_450.2, 2_150.4);
        const perpRef = makeBar(t, 68_120.5, 68_450.3, 2_150.4);
        const exactMatch = compareBarAgainstReference(chartBar, perpRef, 'BINANCE_PERP');
        expect(exactMatch.withinOneTick).toBe(true);
        expect(exactMatch.tickSize).toBe(0.1);

        const spotDrift = makeBar(t, 68_100.0, 68_420.0, 1_900.0);
        const driftComparison = compareBarAgainstReference(chartBar, spotDrift, 'BINANCE_PERP');
        expect(driftComparison.withinOneTick).toBe(false);
        expect(driftComparison.closeDiffUsd).toBeCloseTo(30.2, 5);
    });

    it('handles empty latency samples gracefully', () => {
        expect(computeRenderLatencySummary([Number.NaN, -1])).toEqual({
            lastMs: null,
            p50Ms: null,
            p95Ms: null,
            sampleCount: 0,
        });
    });
});
