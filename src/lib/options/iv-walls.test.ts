import { describe, expect, it } from 'vitest';
import { buildDemoTerrainDataContract } from '../terrain/engine';
import {
    analyzeIvWallReactions,
    buildHistoricalDvolCorridor,
    buildIvWallSnapshotFromContract,
    detectObservedWallShifts,
} from './iv-walls';

describe('Black-76 IV Walls & Historical Reaction Tracker (UX21 / M-6)', () => {
    it('extracts Call/Put IV walls, 1-sigma expected move, skew, and term structure', () => {
        const contract = buildDemoTerrainDataContract(96_000, new Date(Date.UTC(2026, 10, 26, 12, 0, 0)));
        const snap = buildIvWallSnapshotFromContract(contract, '14D');

        expect(snap.spotPrice).toBe(96_000);
        expect(snap.callIvWall).toBeGreaterThan(snap.putIvWall);
        expect(snap.expectedMove1SigmaUsd).toBeGreaterThan(1000);
        expect(snap.upper1Sigma).toBeGreaterThan(snap.spotPrice);
        expect(snap.lower1Sigma).toBeLessThan(snap.spotPrice);
        expect(Number.isFinite(snap.skew25dPct)).toBe(true);
    });

    it('classifies historical IV wall touches as Sweep & Reclaim, Bounce, or Breakout Close', () => {
        const t0 = Date.UTC(2026, 10, 20, 0, 0, 0);
        const snapshots = [{ timestampMs: t0, callIvWall: 98_500, putIvWall: 94_000 }];
        const bars = [
            // Sweep & Reclaim off Put IV Wall (94,000)
            { time: t0 / 1000, open: 94_400, high: 94_500, low: 93_750, close: 94_250 },
            { time: (t0 + 3600_000) / 1000, open: 94_250, high: 95_000, low: 94_200, close: 94_900 },
            { time: (t0 + 7200_000) / 1000, open: 94_900, high: 95_600, low: 94_800, close: 95_400 },
            { time: (t0 + 10800_000) / 1000, open: 95_400, high: 95_800, low: 95_200, close: 95_700 },
        ];

        const analysis = analyzeIvWallReactions(bars, snapshots);
        expect(analysis.totalTests).toBe(1);
        expect(analysis.heldCount).toBe(1);
        expect(analysis.wallHoldRatePct).toBe(100);
        expect(analysis.events[0]?.reaction).toBe('SWEEP_RECLAIM');
    });

    it('builds Deribit DVOL +-1 sigma historical corridor, detects wall shifts, and skips backward OI projection', () => {
        const day0 = Date.UTC(2026, 10, 20, 0, 0, 0);
        const dvolCandles = [
            { timestampMs: day0, close: 50 }, // 50% DVOL
        ];
        // 10 hourly bars; bar 2 spikes above +1 sigma (~66,000 * (1 + 0.50*sqrt(2/365)) ~ 68,444) and reverts
        const bars = Array.from({ length: 10 }, (_, i) => ({
            time: (day0 + i * 3_600_000) / 1000,
            open: 66_000,
            high: i === 2 ? 68_700 : 66_300,
            low: 65_800,
            close: 66_050,
        }));

        const corridor = buildHistoricalDvolCorridor(bars, dvolCandles, 'ALL');
        expect(corridor.length).toBe(10);
        expect(corridor[0].upper1Sigma).toBeGreaterThan(68_000);
        expect(corridor[0].lower1Sigma).toBeLessThan(64_000);

        // Observed OI snapshot ONLY starts at bar 7 (must NOT project backwards to bars 0..6)
        const snapshots = [
            { timestampMs: day0 + 7 * 3_600_000, callIvWall: 80_000, putIvWall: 60_000 },
            { timestampMs: day0 + 8 * 3_600_000, callIvWall: 68_000, putIvWall: 58_000 },
        ];
        const shifts = detectObservedWallShifts(snapshots);
        expect(shifts).toHaveLength(2);
        expect(shifts[0].deltaStrike).toBe(-12_000);
        expect(shifts[1].deltaStrike).toBe(-2_000);

        const hybrid = analyzeIvWallReactions(bars, snapshots, corridor);
        expect(hybrid.dvolTests).toBeGreaterThanOrEqual(1);
        expect(hybrid.totalTests).toBeGreaterThanOrEqual(1);
        expect(hybrid.events[0]?.source).toBe('DVOL_CORRIDOR');
        expect(hybrid.reactionsSource).toBe('DVOL_CORRIDOR');
    });
});
