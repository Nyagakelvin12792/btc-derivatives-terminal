import { describe, expect, it } from 'vitest';
import {
    projectUtcTimestampToX,
    resolvePermittedDriftAtTime,
} from '../study-pane-settings';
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
});
