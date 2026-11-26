import { describe, expect, it } from 'vitest';
import { buildDemoTerrainDataContract } from '../terrain/engine';
import { analyzeIvWallReactions, buildIvWallSnapshotFromContract } from './iv-walls';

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
});
