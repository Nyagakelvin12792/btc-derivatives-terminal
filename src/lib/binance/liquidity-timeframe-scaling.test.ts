import { describe, expect, it } from 'vitest';
import type { LiquidityHeatmapFrame } from './types';
import { projectLiquiditySurfaceV2 } from '../../components/terminal/LiquidityHeatmapOverlay';

function makeRecordedFrame(index: number, timeSec: number, levels: Array<{ side: 'BID' | 'ASK'; price: number; notionalUsd: number }>): LiquidityHeatmapFrame {
    return {
        schemaVersion: 1,
        source: 'BINANCE_PERP',
        symbol: 'BTCUSDT',
        venue: 'BINANCE_PERP',
        capturedAt: timeSec * 1000,
        eventTime: timeSec * 1000,
        lastUpdateId: 1000 + index,
        bestBid: 67_990,
        bestAsk: 68_010,
        midPrice: 68_000,
        levels: levels.map((l) => ({ ...l, quantity: l.notionalUsd / l.price })),
    };
}

describe('D1.15 heatmap unstretched time alignment and 1m/5m vs 1H/4H simplification', () => {
    // Recorded book:
    // Segment A (t=1000, 1060, 1120): persistent Bid $68k? $67,520+$67,540 & transient Ask @ $68,410 (only 1 frame)
    // Gap from t=1120 to t=2000 (880s gap)
    // Segment B (t=2000): isolated observation
    const recordedFrames: LiquidityHeatmapFrame[] = [
        makeRecordedFrame(0, 1_000, [
            { side: 'BID', price: 67_510, notionalUsd: 3_000_000 },
            { side: 'ASK', price: 68_410, notionalUsd: 1_500_000 }, // 1-frame transient
        ]),
        makeRecordedFrame(1, 1_060, [
            { side: 'BID', price: 67_520, notionalUsd: 3_500_000 },
        ]),
        makeRecordedFrame(2, 1_120, [
            { side: 'BID', price: 67_530, notionalUsd: 4_000_000 },
        ]),
        makeRecordedFrame(3, 2_000, [
            { side: 'BID', price: 67_600, notionalUsd: 2_500_000 },
        ]),
    ];

    const timeToX = (timeSec: number) => 50 + (timeSec - 1_000) * 0.5; // 1 px per 2s
    const priceToY = (price: number) => 300 + (68_000 - price) * 0.2;

    it('never stretches isolated or gap-bounded observations across full bar durations on 1m, 5m, 1H, and 4H', () => {
        for (const tfSec of [60, 300, 3_600, 14_400]) {
            const cells = projectLiquiditySurfaceV2(recordedFrames, {
                width: 1_200,
                height: 600,
                timeToX,
                priceToY,
                timeframeSeconds: tfSec,
                settings: { densityMode: 'FULL', minNotionalUsd: 500_000, minPersistenceFrames: 1 },
            });

            // Isolated frame at t=2000 (x = 550) must stay <= 6px and NEVER stretch across timeframeSec
            const isolatedCells = cells.filter((c) => c.bucketStart === 2_000_000);
            if (tfSec <= 300) {
                expect(isolatedCells.length).toBe(1);
                expect(isolatedCells[0].x).toBeCloseTo(timeToX(2_000), 1);
                expect(isolatedCells[0].width).toBeLessThanOrEqual(6);
            } else {
                // On 1H/4H, isolated 1-frame observation is suppressed by persistent-zone filtering
                expect(isolatedCells.length).toBe(0);
            }

            // No cell ever enters the 880s gap window [x=115..545] (t=1130..1990)
            const bridgedGapCells = cells.filter((c) => c.x + c.width > 125 && c.x < 540);
            expect(bridgedGapCells).toEqual([]);
        }
    });

    it('renders fine DETAIL cells on 1m/5m and simplifies into coarser PERSISTENT_ZONES on 1H/4H within <= 1px time alignment', () => {
        const detail1m = projectLiquiditySurfaceV2(recordedFrames, {
            width: 1_200,
            height: 600,
            timeToX,
            priceToY,
            timeframeSeconds: 60,
            settings: { densityMode: 'FULL', minNotionalUsd: 500_000, minPersistenceFrames: 1 },
        });
        expect(detail1m.every((c) => c.presentationMode === 'DETAIL')).toBe(true);
        // Transient $68,410 ask is preserved on 1m
        expect(detail1m.some((c) => c.price === 68_410)).toBe(true);

        const coarse4h = projectLiquiditySurfaceV2(recordedFrames, {
            width: 1_200,
            height: 600,
            timeToX,
            priceToY,
            timeframeSeconds: 14_400,
            settings: { densityMode: 'FULL', minNotionalUsd: 500_000, minPersistenceFrames: 1 },
        });
        expect(coarse4h.length).toBeGreaterThan(0);
        expect(coarse4h.every((c) => c.presentationMode === 'PERSISTENT_ZONES')).toBe(true);
        // Transient single-frame ask ($68,410) is filtered out in 4H persistent zones, while $67,500 bid zone remains
        expect(coarse4h.some((c) => c.price === 68_400 || c.price === 68_410)).toBe(false);
        expect(coarse4h.every((c) => c.price === 67_500)).toBe(true);

        // Crosshair time alignment within <= 1px of recorded eventTime
        for (const c of [...detail1m, ...coarse4h]) {
            expect(Math.abs(c.x - timeToX(c.bucketStart / 1000))).toBeLessThanOrEqual(1);
        }
    });
});
