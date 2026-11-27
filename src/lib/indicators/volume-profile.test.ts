import { describe, expect, it } from 'vitest';
import type { UTCTimestamp } from 'lightweight-charts';
import {
    calculateBarApproximatedVolumeProfile,
    calculateCapturedTradeVolumeProfile,
    calculateDeltaProfile,
    calculateDevelopingVolumeProfile,
    calculateVolumeProfileLevels,
    type VolumeProfileRow,
} from './volume-profile';
import { buildAvwapPrefixSums, computeAvwapFromPrefixSums } from './avwap-prefix-sums';
import { calculateGreeks, calculateNetGEX } from '../quant/engine';

describe('UX20.3-MATH-02 Volume Profile, AVWAP Zero-Volume, and Options Exposure Goldens', () => {
    it('applies deterministic lower-price tie-breaking for POC and 70% Value Area', () => {
        const rows: VolumeProfileRow[] = [
            { low: 69900, high: 70000, price: 69950, volume: 100, upVolume: 60, downVolume: 40, delta: 20, upShare: 0.6, provenance: 'CAPTURED_EXACT' },
            { low: 70000, high: 70100, price: 70050, volume: 250, upVolume: 150, downVolume: 100, delta: 50, upShare: 0.6, provenance: 'CAPTURED_EXACT' },
            { low: 70100, high: 70200, price: 70150, volume: 250, upVolume: 120, downVolume: 130, delta: -10, upShare: 0.48, provenance: 'CAPTURED_EXACT' },
            { low: 70200, high: 70300, price: 70250, volume: 100, upVolume: 40, downVolume: 60, delta: -20, upShare: 0.4, provenance: 'CAPTURED_EXACT' },
        ];

        const levels = calculateVolumeProfileLevels(rows, 0.7);
        expect(levels).not.toBeNull();
        // Rows 1 and 2 tie at 250 BTC; lower-price tie-break selects row 1 (70050)
        expect(levels!.poc).toBe(70050);
        expect(levels!.provenance).toBe('CAPTURED_EXACT');
        expect(levels!.val).toBeLessThanOrEqual(levels!.poc);
        expect(levels!.vah).toBeGreaterThanOrEqual(levels!.poc);
    });

    it('tags bar-derived Volume Profile as BAR_APPROXIMATED and trade-derived as CAPTURED_EXACT', () => {
        const barRows = calculateBarApproximatedVolumeProfile(
            [
                { time: 1_700_000_000 as UTCTimestamp, open: 70000, high: 70100, low: 69900, close: 70050, volume: 100, takerBuyVolume: 65 },
            ],
            0,
            0,
            4,
        );
        expect(barRows).toHaveLength(4);
        expect(barRows.every((r) => r.provenance === 'BAR_APPROXIMATED')).toBe(true);
        const totalVol = barRows.reduce((acc, r) => acc + r.volume, 0);
        expect(totalVol).toBeCloseTo(100, 6);

        const tradeRows = calculateCapturedTradeVolumeProfile(
            [
                { price: 70010, size: 2.5, side: 'buy' },
                { price: 70080, size: 1.5, side: 'sell' },
            ],
            4,
        );
        expect(tradeRows.every((r) => r.provenance === 'CAPTURED_EXACT')).toBe(true);
        expect(tradeRows.reduce((acc, r) => acc + r.volume, 0)).toBeCloseTo(4.0, 6);
    });

    it('handles zero-volume AVWAP anchor prefix without NaN or division-by-zero', () => {
        const bars = [
            { time: 1_700_000_000 as UTCTimestamp, open: 70000, high: 70000, low: 70000, close: 70000, volume: 0 },
            { time: 1_700_000_060 as UTCTimestamp, open: 70100, high: 70200, low: 70000, close: 70100, volume: 50 },
        ];
        const prefix = buildAvwapPrefixSums(bars, 'HLC3');
        const bands = computeAvwapFromPrefixSums(prefix, 0, bars, 1.0, 'STD_DEV');

        expect(bands.center).toHaveLength(2);
        expect(Number.isFinite(bands.center[0].value)).toBe(true);
        expect(bands.center[0].value).toBe(70000);
        expect(bands.center[1].value).toBeCloseTo(70100, 4);
    });

    it('computes Black-Scholes Greeks and signed Net GEX within golden tolerance', () => {
        const spot = 70000;
        const strike = 70000;
        const tte = 30 / 365;
        const iv = 0.6;
        const rate = 0.04;

        const callGreeks = calculateGreeks(spot, strike, tte, iv, rate, 'call');
        const putGreeks = calculateGreeks(spot, strike, tte, iv, rate, 'put');

        // Put-Call delta parity: Call Delta - Put Delta === 1.0
        expect(callGreeks.delta - putGreeks.delta).toBeCloseTo(1.0, 6);
        expect(callGreeks.gamma).toBeGreaterThan(0);
        expect(callGreeks.gamma).toBeCloseTo(putGreeks.gamma, 8);

        const callGex = calculateNetGEX(callGreeks.gamma, 100, spot, 'call');
        const putGex = calculateNetGEX(putGreeks.gamma, 100, spot, 'put');
        expect(callGex).toBeGreaterThan(0);
        expect(putGex).toBeLessThan(0);
        expect(callGex + putGex).toBeCloseTo(0, 6);
    });

    it('crosses >= 70% Value Area target inclusively without breaking early (M-1) and computes Delta Profile', () => {
        // Total = 100, 70% target = 70. POC = 55; next row adds 20 (55+20=75 >= 70).
        // Old broken code stopped at 55% (<70%) because 55+20 > 70!
        const rows: VolumeProfileRow[] = [
            { low: 99, high: 100, price: 99.5, volume: 25, upVolume: 5, downVolume: 20, delta: -15, upShare: 0.2 },
            { low: 100, high: 101, price: 100.5, volume: 55, upVolume: 40, downVolume: 15, delta: 25, upShare: 40 / 55 },
            { low: 101, high: 102, price: 101.5, volume: 20, upVolume: 15, downVolume: 5, delta: 10, upShare: 0.75 },
        ];
        const levels = calculateVolumeProfileLevels(rows, 0.7);
        expect(levels).toEqual({ poc: 100.5, val: 99.5, vah: 100.5 });

        const deltaProf = calculateDeltaProfile(rows, levels);
        expect(deltaProf.totalNetDelta).toBe(20);
        expect(deltaProf.maxAbsDelta).toBe(25);
        expect(deltaProf.strongestPositivePrice).toBe(100.5);
        expect(deltaProf.strongestNegativePrice).toBe(99.5);
        expect(deltaProf.trappedShortLevels).toContain(99.5);
    });

    it('supports TICKS_PER_ROW bucketing and stepped Developing POC/VA calculation (UX21.1)', () => {
        const bars = [
            { time: 1_700_000_000 as UTCTimestamp, open: 60010, high: 60190, low: 60000, close: 60150, volume: 120 },
            { time: 1_700_003_600 as UTCTimestamp, open: 60150, high: 60290, low: 60100, close: 60120, volume: 220 },
            { time: 1_700_007_200 as UTCTimestamp, open: 60120, high: 60350, low: 60080, close: 60300, volume: 180 },
        ];
        const tickRows = calculateBarApproximatedVolumeProfile(bars, 0, 2, {
            rowsLayout: 'TICKS_PER_ROW',
            rowSize: 100,
        });
        expect(tickRows.length).toBe(4);
        expect(tickRows[0].low).toBe(60000);
        expect(tickRows[0].high).toBe(60100);
        expect(tickRows.reduce((s, r) => s + r.volume, 0)).toBeCloseTo(520, 6);

        const dev = calculateDevelopingVolumeProfile(bars, 0, 2, 12, 0.7);
        expect(dev).toHaveLength(3);
        expect(dev[2].time).toBe(1_700_007_200);
        expect(dev[2].vah).toBeGreaterThanOrEqual(dev[2].poc);
        expect(dev[2].val).toBeLessThanOrEqual(dev[2].poc);
    });

    it('supports 1,000+ horizontal rows for VP/Delta, Developing VP, and custom Delta imbalance thresholds (UX21.2)', () => {
        const bars = Array.from({ length: 120 }, (_, i) => ({
            time: (1_700_000_000 + i * 3600) as UTCTimestamp,
            open: 68_000 + Math.sin(i / 6) * 1200,
            high: 68_600 + Math.sin(i / 6) * 1200,
            low: 67_400 + Math.sin(i / 6) * 1200,
            close: 68_200 + Math.sin(i / 6) * 1200,
            volume: 150 + (i % 7) * 25,
            takerBuyVolume: (150 + (i % 7) * 25) * (i % 2 === 0 ? 0.65 : 0.35),
        }));

        const rows1000 = calculateBarApproximatedVolumeProfile(bars, 0, bars.length - 1, {
            rowsLayout: 'NUMBER_OF_ROWS',
            rowSize: 1000,
        });
        expect(rows1000).toHaveLength(1000);
        const totalExpectedVol = bars.reduce((s, b) => s + b.volume, 0);
        expect(rows1000.reduce((s, r) => s + r.volume, 0)).toBeCloseTo(totalExpectedVol, 4);

        const delta = calculateDeltaProfile(rows1000, null, { imbalanceThresholdPct: 60, valueAreaFraction: 0.7 });
        expect(delta.rows).toHaveLength(1000);
        expect(delta.deltaPocPrice).not.toBeNull();
        expect(delta.vahPrice).not.toBeNull();
        expect(delta.valPrice).not.toBeNull();

        const dev1000 = calculateDevelopingVolumeProfile(bars, 0, bars.length - 1, {
            rowsLayout: 'NUMBER_OF_ROWS',
            rowSize: 1000,
        }, 0.7);
        expect(dev1000.length).toBeGreaterThan(2);
    });
});
