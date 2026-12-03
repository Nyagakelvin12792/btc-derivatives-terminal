import { describe, expect, it } from 'vitest';
import {
    projectUtcTimestampToX,
    resolvePermittedDriftAtTime,
} from '../study-pane-settings';
import {
    buildGapAwareSegments,
    computePriceDriftRelation,
    NET_DRIFT_MAX_CONTINUOUS_GAP_MS,
} from '../NetDriftPanel';
import { logicalIndexToTime, timeToLogicalIndex } from '../drawing-model';
import type { NetDriftPoint } from '../../../lib/options/net-drift';

function makeDriftPoint(timestampMs: number, callDriftUsd: number, putDriftUsd: number): NetDriftPoint {
    return {
        timestampMs,
        callDriftUsd,
        putDriftUsd,
        netDriftUsd: callDriftUsd - putDriftUsd,
        callVolumeUsd: Math.abs(callDriftUsd),
        putVolumeUsd: Math.abs(putDriftUsd),
        tradeCount: 1,
        spotPrice: 97_200,
    };
}

describe('Timestamp-positioned Net Drift & Crosshair Synchronization', () => {
    it('spaces irregularly spaced options observations strictly by UTC timestamp rather than array index', () => {
        const t0 = Date.UTC(2025, 0, 15, 10, 0, 0); // 10:00 UTC
        const tQuiet = Date.UTC(2025, 0, 15, 10, 50, 0); // 10:50 UTC (+50m quiet gap)
        const tBusy = Date.UTC(2025, 0, 15, 10, 51, 0); // 10:51 UTC (+1m busy print)
        const tEnd = Date.UTC(2025, 0, 15, 11, 0, 0); // 11:00 UTC (60m total span)

        const fromSec = t0 / 1000;
        const toSec = tEnd / 1000;
        const plotWidth = 600;

        const x0 = projectUtcTimestampToX(t0, fromSec, toSec, plotWidth)!;
        const xQuiet = projectUtcTimestampToX(tQuiet, fromSec, toSec, plotWidth)!;
        const xBusy = projectUtcTimestampToX(tBusy, fromSec, toSec, plotWidth)!;

        // 50 minutes out of 60 = 500 px gap; 1 minute out of 60 = 10 px gap
        expect(x0).toBeCloseTo(0, 4);
        expect(xQuiet).toBeCloseTo(500, 4);
        expect(xBusy).toBeCloseTo(510, 4);
        expect(xQuiet - x0).toBeGreaterThan((xBusy - xQuiet) * 40);
    });

    it('resolves the latest permitted observation at or before a candle timestamp and flags sparse age', () => {
        const base = Date.UTC(2025, 0, 15, 10, 0, 0);
        const series: NetDriftPoint[] = [
            makeDriftPoint(base, 120_000, 40_000),
            makeDriftPoint(base + 14 * 60_000, 260_000, 90_000),
            makeDriftPoint(base + 45 * 60_000, 500_000, 120_000),
        ];

        // Hover at 10:25 UTC -> must NOT look ahead to 10:45 UTC; must return 10:14 UTC (+11m age, sparse)
        const targetTimeMs = base + 25 * 60_000;
        const resolved = resolvePermittedDriftAtTime(series, targetTimeMs, 5 * 60_000);
        expect(resolved.point?.timestampMs).toBe(base + 14 * 60_000);
        expect(resolved.point?.netDriftUsd).toBe(170_000);
        expect(resolved.ageMs).toBe(11 * 60_000);
        expect(resolved.isSparse).toBe(true);

        // Hover before any observations exist -> null with isSparse=true
        const beforeFirst = resolvePermittedDriftAtTime(series, base - 60_000);
        expect(beforeFirst.point).toBeNull();
        expect(beforeFirst.isSparse).toBe(true);
    });

    it('classifies Price vs Net Drift confirmation and divergence accurately', () => {
        const base = Date.UTC(2026, 11, 1, 10, 0, 0);
        const series: NetDriftPoint[] = [
            makeDriftPoint(base, 100_000, 80_000), // net +20k
            makeDriftPoint(base + 3_600_000, 350_000, 90_000), // net +260k (+240k net bullish drift)
        ];

        const confirmedBull = computePriceDriftRelation(series, [
            { timeSec: base / 1000, close: 60_000 },
            { timeSec: (base + 3_600_000) / 1000, close: 60_900 },
        ]);
        expect(confirmedBull.kind).toBe('CONFIRMED_BULL');

        const bullDivergence = computePriceDriftRelation(series, [
            { timeSec: base / 1000, close: 61_000 },
            { timeSec: (base + 3_600_000) / 1000, close: 60_100 },
        ]);
        expect(bullDivergence.kind).toBe('BULL_DIVERGENCE');

        const bearSeries: NetDriftPoint[] = [
            makeDriftPoint(base, 100_000, 100_000),
            makeDriftPoint(base + 3_600_000, 60_000, 320_000), // -260k bearish drift
        ];
        const bearDiv = computePriceDriftRelation(bearSeries, [
            { timeSec: base / 1000, close: 60_000 },
            { timeSec: (base + 3_600_000) / 1000, close: 60_600 },
        ]);
        expect(bearDiv.kind).toBe('BEAR_DIVERGENCE');

        const confirmedBear = computePriceDriftRelation(bearSeries, [
            { timeSec: base / 1000, close: 60_600 },
            { timeSec: (base + 3_600_000) / 1000, close: 59_700 },
        ]);
        expect(confirmedBear.kind).toBe('CONFIRMED_BEAR');
    });

    it('breaks continuous path segments on missing gaps > 5 minutes and ignores non-finite coordinates', () => {
        const baseMs = Date.UTC(2025, 0, 15, 12, 0, 0);
        expect(NET_DRIFT_MAX_CONTINUOUS_GAP_MS).toBe(5 * 60_000);

        const points = [
            { pt: makeDriftPoint(baseMs, 10_000, 0), x: 10 },
            { pt: makeDriftPoint(baseMs + 3 * 60_000, 20_000, 0), x: 40 },
            { pt: makeDriftPoint(baseMs + 8 * 60_000, 30_000, 0), x: 90 }, // exact 5m gap from +3m -> still contiguous
            { pt: makeDriftPoint(baseMs + 9 * 60_000, 35_000, 0), x: Number.NaN }, // skipped non-finite
            { pt: makeDriftPoint(baseMs + 15 * 60_000, 40_000, 0), x: 170 }, // +7m gap from +8m -> split!
            { pt: makeDriftPoint(baseMs + 25 * 60_000, 50_000, 0), x: 270 }, // +10m gap -> isolated single point
            { pt: makeDriftPoint(baseMs + 32 * 60_000, 60_000, 0), x: 340 }, // +7m gap -> new single/start segment
            { pt: makeDriftPoint(baseMs + 34 * 60_000, 70_000, 0), x: 360 }, // +2m gap -> contiguous
        ];

        const segments = buildGapAwareSegments(points);
        expect(segments).toHaveLength(4);
        expect(segments[0].map((item) => item.x)).toEqual([10, 40, 90]);
        expect(segments[1].map((item) => item.x)).toEqual([170]);
        expect(segments[2].map((item) => item.x)).toEqual([270]);
        expect(segments[3].map((item) => item.x)).toEqual([340, 360]);
    });

    it('maps first, middle, right-edge, and intra-bar timestamps across 1m, 5m, 15m, 1H, and 4H bars', () => {
        const tfSeconds = [60, 300, 900, 3600, 14400] as const;
        const t0 = Date.UTC(2025, 0, 15, 0, 0, 0) / 1000;

        for (const stepSec of tfSeconds) {
            const barTimes = Array.from({ length: 40 }, (_, idx) => t0 + idx * stepSec);
            const sampleIndices = [0, 19, 39];

            for (const idx of sampleIndices) {
                const timeSec = barTimes[idx];
                const logical = timeToLogicalIndex(barTimes, timeSec, stepSec);
                expect(logical).not.toBeNull();
                expect(logical!).toBeCloseTo(idx, 6);
                expect(logicalIndexToTime(barTimes, logical!, stepSec)).toBe(timeSec);
            }

            // Intra-bar timestamps and fractional indices inside 1m/5m/15m/1H/4H bars
            const intraTime = barTimes[12] + Math.round(stepSec * 0.4);
            const intraLogical = timeToLogicalIndex(barTimes, intraTime, stepSec);
            expect(intraLogical).not.toBeNull();
            expect(intraLogical!).toBeCloseTo(12.4, 5);
            expect(logicalIndexToTime(barTimes, intraLogical!, stepSec)).toBe(intraTime);

            // Extrapolation past right edge preserves exact timeframe cadence
            const futureTime = barTimes[barTimes.length - 1] + stepSec * 2;
            const futureLogical = timeToLogicalIndex(barTimes, futureTime, stepSec);
            expect(futureLogical).toBeCloseTo(41, 6);
            expect(logicalIndexToTime(barTimes, futureLogical!, stepSec)).toBe(futureTime);
        }
    });
});
