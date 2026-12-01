import { detectRecentGaps, INTERVAL_SECONDS, isAlignedBar } from './candle-continuity';
import { getVenueTickSize, type BinanceInterval, type BinanceMarketBar, type MarketVenue } from './types';

export type BarGapClassification =
    | 'OK'
    | 'MISSING_BUCKET_GAP'
    | 'FLAT_ZERO_VOLUME_GAP'
    | 'EXCHANGE_MAINTENANCE_SUSPECT';

export interface CandleGapWindow {
    afterTimeSec: number;
    beforeTimeSec: number;
    missingBars: number;
    classification: 'MISSING_BUCKET_GAP' | 'EXCHANGE_MAINTENANCE_SUSPECT';
}

export interface BarIntegrityReport {
    time: number;
    interval: BinanceInterval;
    intervalSec: number;
    previousTime: number | null;
    deltaSeconds: number | null;
    missingPrecedingBars: number;
    classification: BarGapClassification;
    isAligned: boolean;
    ohlcOrderValid: boolean;
    hasPositiveVolume: boolean;
}

export interface RenderLatencySummary {
    lastMs: number | null;
    p50Ms: number | null;
    p95Ms: number | null;
    sampleCount: number;
}

export interface CandleSeriesDiagnostics {
    interval: BinanceInterval;
    venue: MarketVenue;
    priceBasis: 'LAST_TRADED';
    candleStyle: 'STANDARD_OHLC';
    totalBars: number;
    earliestSec: number | null;
    latestSec: number | null;
    alignedCount: number;
    misalignedCount: number;
    recentMissingGapCount: number;
    totalMissingBarsAcrossSeries: number;
    gapWindows: CandleGapWindow[];
    renderLatency: RenderLatencySummary;
}

export interface ReferenceComparisonResult {
    referenceVenue: MarketVenue;
    barTime: number;
    priceBasis: 'LAST_TRADED';
    openDiffUsd: number;
    highDiffUsd: number;
    lowDiffUsd: number;
    closeDiffUsd: number;
    volumeDiffBtc: number;
    maxPriceDiffUsd: number;
    tickSize: number;
    withinOneTick: boolean;
}

export function computeRenderLatencySummary(samples: readonly number[]): RenderLatencySummary {
    const finite = samples.filter((value) => Number.isFinite(value) && value >= 0);
    if (finite.length === 0) {
        return { lastMs: null, p50Ms: null, p95Ms: null, sampleCount: 0 };
    }
    const sorted = [...finite].sort((a, b) => a - b);
    const p50Index = Math.min(sorted.length - 1, Math.floor((sorted.length - 1) * 0.5));
    const p95Index = Math.min(sorted.length - 1, Math.floor((sorted.length - 1) * 0.95));
    return {
        lastMs: Math.round(finite[finite.length - 1] * 10) / 10,
        p50Ms: Math.round(sorted[p50Index] * 10) / 10,
        p95Ms: Math.round(sorted[p95Index] * 10) / 10,
        sampleCount: finite.length,
    };
}

export function classifyMissingBarsGap(missingBars: number): 'MISSING_BUCKET_GAP' | 'EXCHANGE_MAINTENANCE_SUSPECT' {
    // 4+ contiguous missing intervals almost always indicate an exchange maintenance window or genuine market halt;
    // preserve rather than synthesizing synthetic candles.
    return missingBars >= 4 ? 'EXCHANGE_MAINTENANCE_SUSPECT' : 'MISSING_BUCKET_GAP';
}

export function inspectCandleSeriesIntegrity(
    candles: readonly BinanceMarketBar[],
    interval: BinanceInterval,
    venue: MarketVenue,
    renderLatencySamples: readonly number[] = [],
): CandleSeriesDiagnostics {
    const intervalSec = INTERVAL_SECONDS[interval];
    let alignedCount = 0;
    let misalignedCount = 0;
    let totalMissingBarsAcrossSeries = 0;
    const gapWindows: CandleGapWindow[] = [];

    for (let i = 0; i < candles.length; i++) {
        const bar = candles[i];
        if (isAlignedBar(bar, intervalSec)) alignedCount += 1;
        else misalignedCount += 1;

        if (i > 0) {
            const prev = candles[i - 1];
            const diff = bar.time - prev.time;
            if (diff > intervalSec) {
                const missingBars = Math.floor(diff / intervalSec) - 1;
                if (missingBars > 0) {
                    totalMissingBarsAcrossSeries += missingBars;
                    gapWindows.push({
                        afterTimeSec: prev.time,
                        beforeTimeSec: bar.time,
                        missingBars,
                        classification: classifyMissingBarsGap(missingBars),
                    });
                }
            }
        }
    }

    const recentGaps = detectRecentGaps(candles, intervalSec);
    return {
        interval,
        venue,
        priceBasis: 'LAST_TRADED',
        candleStyle: 'STANDARD_OHLC',
        totalBars: candles.length,
        earliestSec: candles[0]?.time ?? null,
        latestSec: candles[candles.length - 1]?.time ?? null,
        alignedCount,
        misalignedCount,
        recentMissingGapCount: recentGaps.gapCount,
        totalMissingBarsAcrossSeries,
        gapWindows,
        renderLatency: computeRenderLatencySummary(renderLatencySamples),
    };
}

export function inspectSingleBarIntegrity(
    candles: readonly BinanceMarketBar[],
    barTime: number,
    interval: BinanceInterval,
): BarIntegrityReport | null {
    const index = candles.findIndex((bar) => bar.time === barTime);
    if (index < 0) return null;
    const bar = candles[index];
    const prev = index > 0 ? candles[index - 1] : null;
    const intervalSec = INTERVAL_SECONDS[interval];
    const deltaSeconds = prev ? bar.time - prev.time : null;
    const missingPrecedingBars = deltaSeconds !== null && deltaSeconds > intervalSec
        ? Math.max(0, Math.floor(deltaSeconds / intervalSec) - 1)
        : 0;
    const hasPositiveVolume = Number.isFinite(bar.volume) && bar.volume > 0;
    const ohlcOrderValid = bar.high >= Math.max(bar.open, bar.close) && bar.low <= Math.min(bar.open, bar.close) && bar.high >= bar.low;
    const isAligned = isAlignedBar(bar, intervalSec);

    let classification: BarGapClassification = 'OK';
    if (missingPrecedingBars > 0) {
        classification = classifyMissingBarsGap(missingPrecedingBars);
    } else if (!hasPositiveVolume && bar.open === bar.close && bar.high === bar.low) {
        classification = 'FLAT_ZERO_VOLUME_GAP';
    }

    return {
        time: bar.time,
        interval,
        intervalSec,
        previousTime: prev?.time ?? null,
        deltaSeconds,
        missingPrecedingBars,
        classification,
        isAligned,
        ohlcOrderValid,
        hasPositiveVolume,
    };
}

export function compareBarAgainstReference(
    chartBar: BinanceMarketBar,
    referenceBar: BinanceMarketBar,
    referenceVenue: MarketVenue,
): ReferenceComparisonResult {
    const tickSize = getVenueTickSize(referenceVenue);
    const openDiffUsd = chartBar.open - referenceBar.open;
    const highDiffUsd = chartBar.high - referenceBar.high;
    const lowDiffUsd = chartBar.low - referenceBar.low;
    const closeDiffUsd = chartBar.close - referenceBar.close;
    const maxPriceDiffUsd = Math.max(
        Math.abs(openDiffUsd),
        Math.abs(highDiffUsd),
        Math.abs(lowDiffUsd),
        Math.abs(closeDiffUsd),
    );
    return {
        referenceVenue,
        barTime: chartBar.time,
        priceBasis: 'LAST_TRADED',
        openDiffUsd,
        highDiffUsd,
        lowDiffUsd,
        closeDiffUsd,
        volumeDiffBtc: chartBar.volume - referenceBar.volume,
        maxPriceDiffUsd,
        tickSize,
        withinOneTick: maxPriceDiffUsd <= tickSize + 1e-9,
    };
}
