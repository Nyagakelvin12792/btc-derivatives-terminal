import { describe, expect, it } from 'vitest';
import {
    buildAvwapPrefixSums,
    computeAvwapFromPrefixSums,
    computeMultiBandAvwapFromPrefixSums,
} from './avwap-prefix-sums';
import { DEFAULT_AVWAP_SETTINGS } from './avwap-settings';
import { createDemoAvwapBands, createDemoMarketBars } from '../ui/market-fixtures';

describe('AVWAP Prefix Sums Analytical Engine', () => {
    it('produces identical results to legacy createDemoAvwapBands across various anchors', () => {
        const bars = createDemoMarketBars(68000, 300, 60);
        const prefixSums = buildAvwapPrefixSums(bars);

        const testAnchors = [0, 1, 10, 50, 120, 250, 299];

        for (const anchor of testAnchors) {
            const legacy = createDemoAvwapBands(bars, anchor);
            const optimized = computeAvwapFromPrefixSums(prefixSums, anchor, bars);

            expect(optimized.center.length).toBe(legacy.center.length);
            expect(optimized.upper.length).toBe(legacy.upper.length);
            expect(optimized.lower.length).toBe(legacy.lower.length);

            for (let i = 0; i < legacy.center.length; i++) {
                expect(optimized.center[i].time).toBe(legacy.center[i].time);
                expect(optimized.center[i].value).toBeCloseTo(legacy.center[i].value, 3);
                expect(optimized.upper[i].value).toBeCloseTo(legacy.upper[i].value, 1);
                expect(optimized.lower[i].value).toBeCloseTo(legacy.lower[i].value, 1);
            }
        }
    });

    it('matches exact Welford online weighted variance on $100,000+ BTC late anchors without IEEE-754 cancellation (M-2)', () => {
        const bars = createDemoMarketBars(105_000, 1_200, 60);
        const prefixSums = buildAvwapPrefixSums(bars, 'HLC3');
        const anchor = 950;
        const optimized = computeAvwapFromPrefixSums(prefixSums, anchor, bars, 1.0, 'STD_DEV');

        // Exact two-pass reference from anchor..end
        let sumW = 0;
        let mean = 0;
        let m2 = 0;
        for (let i = anchor; i < bars.length; i++) {
            const b = bars[i];
            const tp = (b.high + b.low + b.close) / 3;
            const w = b.volume;
            const temp = sumW + w;
            const delta = tp - mean;
            const r = (delta * w) / temp;
            mean += r;
            m2 += sumW * delta * r;
            sumW = temp;
        }
        const exactStdDev = Math.sqrt(m2 / sumW);
        const lastIdx = optimized.center.length - 1;
        expect(optimized.center[lastIdx].value).toBeCloseTo(mean, 8);
        expect(optimized.upper[lastIdx].value - optimized.center[lastIdx].value).toBeCloseTo(exactStdDev, 6);
    });

    it('computes all 3 configurable TradingView AVWAP bands', () => {
        const bars = createDemoMarketBars(96_000, 120, 900);
        const prefix = buildAvwapPrefixSums(bars, 'HLC3');
        const result = computeMultiBandAvwapFromPrefixSums(
            prefix,
            20,
            {
                ...DEFAULT_AVWAP_SETTINGS,
                bandsEnabled: true,
                band1: { ...DEFAULT_AVWAP_SETTINGS.band1, enabled: true, multiplier: 1.0 },
                band2: { ...DEFAULT_AVWAP_SETTINGS.band2, enabled: true, multiplier: 2.0 },
                band3: { ...DEFAULT_AVWAP_SETTINGS.band3, enabled: true, multiplier: 3.0 },
            },
            bars
        );

        expect(result.center).toHaveLength(100);
        expect(result.band1Upper).toHaveLength(100);
        expect(result.band2Upper).toHaveLength(100);
        expect(result.band3Upper).toHaveLength(100);
        const last = result.center.length - 1;
        expect(result.band3Upper[last].value).toBeGreaterThan(result.band2Upper[last].value);
        expect(result.band2Upper[last].value).toBeGreaterThan(result.band1Upper[last].value);
    });

    it('handles empty bars gracefully without crashing', () => {
        const prefixSums = buildAvwapPrefixSums([]);
        const result = computeAvwapFromPrefixSums(prefixSums, 0);
        expect(result.center).toEqual([]);
        expect(result.upper).toEqual([]);
        expect(result.lower).toEqual([]);
    });

    it('clamps anchor bounds safely if index is negative or beyond length', () => {
        const bars = createDemoMarketBars(68000, 50, 60);
        const prefixSums = buildAvwapPrefixSums(bars);

        const negResult = computeAvwapFromPrefixSums(prefixSums, -10, bars);
        const atZeroResult = computeAvwapFromPrefixSums(prefixSums, 0, bars);
        expect(negResult.center.length).toBe(atZeroResult.center.length);
        expect(negResult.center[0].value).toBe(atZeroResult.center[0].value);

        const pastResult = computeAvwapFromPrefixSums(prefixSums, 1000, bars);
        expect(pastResult.center.length).toBe(1);
    });

    it('evaluates AVWAP across 1,200 bars in under 5 milliseconds', () => {
        const bars = createDemoMarketBars(68000, 1200, 60);
        const startBuild = performance.now();
        const prefixSums = buildAvwapPrefixSums(bars);
        const buildTime = performance.now() - startBuild;

        const startCalc = performance.now();
        const result = computeAvwapFromPrefixSums(prefixSums, 500, bars);
        const calcTime = performance.now() - startCalc;

        expect(result.center.length).toBe(700);
        expect(buildTime).toBeLessThan(15);
        expect(calcTime).toBeLessThan(5);
    });
});
