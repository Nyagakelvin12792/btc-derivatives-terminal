import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { IChartApi } from 'lightweight-charts';
import {
    captureChartScaleSnapshot,
    clearPersistedChartScale,
    computeRestoredLogicalRange,
    loadPersistedChartScale,
    savePersistedChartScale,
} from './chart-scale-persistence';

function makeBars(count: number, startSec = 1_700_000_000, stepSec = 3600) {
    return Array.from({ length: count }, (_, i) => ({ time: startSec + i * stepSec }));
}

describe('Chart Scale Persistence Helper (UX21.2)', () => {
    const originalWindow = globalThis.window;

    beforeEach(() => {
        const mem = new Map<string, string>();
        (globalThis as unknown as { window: { localStorage: Storage } }).window = {
            localStorage: {
                get length() { return mem.size; },
                clear: () => mem.clear(),
                getItem: (k: string) => mem.get(k) ?? null,
                key: (idx: number) => Array.from(mem.keys())[idx] ?? null,
                removeItem: (k: string) => { mem.delete(k); },
                setItem: (k: string, v: string) => { mem.set(k, v); },
            },
        };
    });

    afterEach(() => {
        if (originalWindow === undefined) {
            delete (globalThis as unknown as { window?: unknown }).window;
        } else {
            globalThis.window = originalWindow;
        }
    });

    it('captures, saves, loads, and clears both time scale and manual Y-axis range per context', () => {
        const bars = makeBars(300);
        const mockChart = {
            timeScale: () => ({
                options: () => ({ barSpacing: 9.5 }),
                getVisibleLogicalRange: () => ({ from: 110, to: 210 }),
            }),
            priceScale: () => ({
                options: () => ({ autoScale: false }),
                getVisibleRange: () => ({ from: 61_500, to: 72_250 }),
            }),
        } as unknown as IChartApi;

        const snap = captureChartScaleSnapshot(mockChart, bars);
        expect(snap).not.toBeNull();
        expect(snap!.barSpacing).toBe(9.5);
        expect(snap!.isAtRealtimeEdge).toBe(false);
        expect(snap!.autoScale).toBe(false);
        expect(snap!.priceFrom).toBe(61_500);
        expect(snap!.priceTo).toBe(72_250);

        savePersistedChartScale('LIVE:1H', snap!);
        const loaded = loadPersistedChartScale('LIVE:1H');
        expect(loaded).not.toBeNull();
        expect(loaded!.priceFrom).toBe(61_500);
        expect(loaded!.priceTo).toBe(72_250);

        const restoredHistorical = computeRestoredLogicalRange(loaded!, bars);
        expect(restoredHistorical.from).toBeCloseTo(110, 4);
        expect(restoredHistorical.to).toBeCloseTo(210, 4);

        clearPersistedChartScale('LIVE:1H');
        expect(loadPersistedChartScale('LIVE:1H')).toBeNull();
    });

    it('preserves realtime right offset when anchored to latest candles across shifting bars', () => {
        const barsBefore = makeBars(300);
        const mockChart = {
            timeScale: () => ({
                options: () => ({ barSpacing: 11 }),
                getVisibleLogicalRange: () => ({ from: 190, to: 304 }),
            }),
            priceScale: () => ({
                options: () => ({ autoScale: true }),
                getVisibleRange: () => null,
            }),
        } as unknown as IChartApi;

        const snap = captureChartScaleSnapshot(mockChart, barsBefore)!;
        expect(snap.isAtRealtimeEdge).toBe(true);
        expect(snap.rightOffsetBars).toBeCloseTo(5, 4);
        expect(snap.barSpan).toBeCloseTo(114, 4);

        // Simulate 5 new live candles arriving while user was away
        const barsAfter = makeBars(305);
        const restoredRealtime = computeRestoredLogicalRange(snap, barsAfter);
        expect(restoredRealtime.to).toBeCloseTo(309, 4);
        expect(restoredRealtime.to - restoredRealtime.from).toBeCloseTo(114, 4);
    });
});
