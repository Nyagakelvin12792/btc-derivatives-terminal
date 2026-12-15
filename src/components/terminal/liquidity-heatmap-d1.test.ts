import { describe, expect, it } from 'vitest';
import {
    mergePersistedTerminalState,
    migratePersistedTerminalState,
    useTerminalStore,
} from '../../lib/dashboard/store';
import { projectLiquidityHeatmapFrames, projectLiquiditySurfaceV2 } from './LiquidityHeatmapOverlay';

describe('D1.12 Depth heatmap default off and empty-depth safety', () => {
    it('defaults liquidityHeatmap to false for fresh workspaces and resetWorkspaceUi', () => {
        useTerminalStore.getState().resetWorkspaceUi();
        const state = useTerminalStore.getState();
        expect(state.chartLayers.liquidityHeatmap).toBe(false);
        expect(state.chartLayers.volumeProfile).toBe(true);
        expect(state.chartLayers.avwap).toBe(true);
    });

    it('never invents heatmap cells when depth frames are empty', () => {
        expect(
            projectLiquiditySurfaceV2([], {
                width: 900,
                height: 500,
                timeToX: (t) => t,
                priceToY: (p) => p,
            }),
        ).toEqual([]);

        expect(
            projectLiquidityHeatmapFrames([], {
                width: 900,
                height: 500,
                timeToX: (t) => t,
                priceToY: (p) => p,
            }),
        ).toEqual([]);
    });

    it('preserves explicitly enabled persisted liquidityHeatmap during store merge/migrate while defaulting omitted key off', () => {
        const current = useTerminalStore.getState();

        const migratedOmitted = migratePersistedTerminalState({ chartLayers: { walls: true } });
        expect(migratedOmitted.chartLayers.liquidityHeatmap).toBe(false);

        const mergedOmitted = mergePersistedTerminalState(
            { chartLayers: { ...current.chartLayers, liquidityHeatmap: undefined as unknown as boolean } },
            current,
        );
        expect(mergedOmitted.chartLayers.liquidityHeatmap).toBe(false);

        const mergedEnabled = mergePersistedTerminalState(
            { chartLayers: { ...current.chartLayers, liquidityHeatmap: true } },
            current,
        );
        expect(mergedEnabled.chartLayers.liquidityHeatmap).toBe(true);
    });
});

describe('D1.13 Min USD threshold, persistence filter, monotonic scaling, and pan/zoom invariance ($48k fixture)', () => {
    const mid48k = 48_000;
    const frameBase = (idx: number, includeSmallAsk: boolean) => ({
        schemaVersion: 1 as const,
        source: 'BINANCE_PERP' as const,
        symbol: 'BTCUSDT' as const,
        venue: 'BINANCE_PERP' as const,
        capturedAt: (1_000 + idx * 60) * 1000,
        eventTime: (1_000 + idx * 60) * 1000,
        lastUpdateId: 100 + idx,
        bestBid: 47_990,
        bestAsk: 48_010,
        midPrice: mid48k,
        levels: [
            { side: 'ASK' as const, price: 48_500, quantity: 247.4, notionalUsd: 12_000_000 },
            { side: 'ASK' as const, price: 48_300, quantity: 41.4, notionalUsd: 2_000_000 },
            ...(includeSmallAsk
                ? [{ side: 'ASK' as const, price: 48_100, quantity: 10.4, notionalUsd: 500_000 }]
                : []),
            { side: 'BID' as const, price: 47_800, quantity: 125.5, notionalUsd: 6_000_000 },
            { side: 'BID' as const, price: 47_500, quantity: 505.3, notionalUsd: 24_000_000 },
        ],
    });

    const fixtureFrames = [frameBase(0, true), frameBase(1, false), frameBase(2, false)];

    it('orders intensities strictly monotonically ($24M > $12M > $6M > $2M > $500K) and preserves sides', () => {
        const linearY = (p: number) => 100 + (49_000 - p) * 0.2;
        const linearX = (t: number) => 100 + (t - 1_000) * 2;
        const cells = projectLiquiditySurfaceV2(fixtureFrames, {
            width: 1200,
            height: 600,
            timeToX: linearX,
            priceToY: linearY,
            settings: { minNotionalUsd: 250_000, minPersistenceFrames: 1, densityMode: 'FOCUSED' },
        });
        const firstFrame = cells.filter((c) => c.bucketStart === 1_000_000);
        const byPrice = new Map(firstFrame.map((c) => [c.price, c]));

        expect(byPrice.get(47_500)?.side).toBe('BID');
        expect(byPrice.get(47_800)?.side).toBe('BID');
        expect(byPrice.get(48_500)?.side).toBe('ASK');
        expect(byPrice.get(48_300)?.side).toBe('ASK');
        expect(byPrice.get(48_100)?.side).toBe('ASK');

        const i24 = byPrice.get(47_500)!.intensity;
        const i12 = byPrice.get(48_500)!.intensity;
        const i6 = byPrice.get(47_800)!.intensity;
        const i2 = byPrice.get(48_300)!.intensity;
        const i05 = byPrice.get(48_100)!.intensity;
        expect(i24).toBeGreaterThan(i12);
        expect(i12).toBeGreaterThan(i6);
        expect(i6).toBeGreaterThan(i2);
        expect(i2).toBeGreaterThan(i05);
    });

    it('enforces exact USD cutoffs and persistence frame counts consistently across pan and zoom', () => {
        const linearY = (p: number) => 100 + (49_000 - p) * 0.2;
        const panZoomX = (t: number) => 50 + (t - 1_000) * 4;

        // $1M cutoff omits $500K @ 48100
        const min1m = projectLiquiditySurfaceV2(fixtureFrames, {
            width: 1200,
            height: 600,
            timeToX: panZoomX,
            priceToY: linearY,
            settings: { minNotionalUsd: 1_000_000, minPersistenceFrames: 1, densityMode: 'FOCUSED' },
        });
        expect(min1m.some((c) => c.price === 48_100)).toBe(false);
        expect(new Set(min1m.map((c) => c.price))).toEqual(new Set([47_500, 47_800, 48_300, 48_500]));

        // $5M cutoff leaves only $24M, $12M, $6M
        const min5m = projectLiquiditySurfaceV2(fixtureFrames, {
            width: 1200,
            height: 600,
            timeToX: panZoomX,
            priceToY: linearY,
            settings: { minNotionalUsd: 5_000_000, minPersistenceFrames: 1, densityMode: 'FOCUSED' },
        });
        expect(new Set(min5m.map((c) => c.price))).toEqual(new Set([47_500, 47_800, 48_500]));

        // Persistence >= 2 removes 1-frame $500K level even when minNotionalUsd is $0
        const persistentOnly = projectLiquiditySurfaceV2(fixtureFrames, {
            width: 1200,
            height: 600,
            timeToX: panZoomX,
            priceToY: linearY,
            settings: { minNotionalUsd: 0, minPersistenceFrames: 2, minPercentile: 0, densityMode: 'FOCUSED' },
        });
        expect(persistentOnly.some((c) => c.price === 48_100)).toBe(false);

        // Simulated zoom clipping top asks out of Y bounds preserves Bid intensity identically
        const clippedY = (p: number) => (p >= 48_400 ? -50 : 100 + (48_350 - p) * 0.4);
        const zoomed = projectLiquiditySurfaceV2(fixtureFrames, {
            width: 1200,
            height: 600,
            timeToX: panZoomX,
            priceToY: clippedY,
            settings: { minNotionalUsd: 250_000, minPersistenceFrames: 1, densityMode: 'FOCUSED' },
        });
        const unzoomed = projectLiquiditySurfaceV2(fixtureFrames, {
            width: 1200,
            height: 600,
            timeToX: (t) => 100 + (t - 1_000) * 2,
            priceToY: linearY,
            settings: { minNotionalUsd: 250_000, minPersistenceFrames: 1, densityMode: 'FOCUSED' },
        });
        const zoomedBid24 = zoomed.find((c) => c.price === 47_500 && c.bucketStart === 1_000_000);
        const unzoomedBid24 = unzoomed.find((c) => c.price === 47_500 && c.bucketStart === 1_000_000);
        expect(zoomedBid24?.intensity).toBeCloseTo(unzoomedBid24!.intensity, 6);
    });
});
