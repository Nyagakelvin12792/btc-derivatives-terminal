import { describe, expect, it } from 'vitest';
import { buildDemoTerrainDataContract } from '../terrain/engine';
import {
    analyzeIvWallReactions,
    buildHistoricalDvolCorridor,
    buildIvWallSnapshotFromContract,
    detectObservedWallShifts,
    resolveDteHorizonDays,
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
        expect(analyzeIvWallReactions(bars.slice(0,3),snapshots).events).toEqual([]);
        expect(analysis.events[0]).toMatchObject({touchedAtMs:t0,timestampMs:t0+10800000});
        expect(analysis.totalTests).toBe(1);
        expect(analysis.heldCount).toBe(1);
        expect(analysis.wallHoldRatePct).toBe(100);
        expect(analysis.events[0]?.reaction).toBe('SWEEP_RECLAIM');
    });

    it('builds Deribit DVOL +-1 sigma historical corridor, detects wall shifts, and skips backward OI projection', () => {
        const day0 = Date.UTC(2026, 10, 20, 0, 0, 0);
        const dvolCandles = Array.from({length:10},(_,i)=>({timestampMs:day0+i*3600000,close:50}));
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

    it('aligns DTE horizons between snapshot and DVOL corridor, preserves historical readings, and weights ATM IV by true OI', () => {
        const now = new Date(Date.UTC(2026, 10, 26, 12, 0, 0));
        const contract = buildDemoTerrainDataContract(96_000, now);

        // Verify ALL uses same horizon (2D) and granular 0D-30D resolve cleanly
        expect(resolveDteHorizonDays('0-2D')).toBe(2);
        expect(resolveDteHorizonDays('0D')).toBe(1);
        expect(resolveDteHorizonDays('1D')).toBe(1);
        expect(resolveDteHorizonDays('2D')).toBe(2);
        expect(resolveDteHorizonDays('3D')).toBe(3);
        expect(resolveDteHorizonDays('15D')).toBe(15);
        expect(resolveDteHorizonDays('30D')).toBe(30);
        expect(resolveDteHorizonDays('ALL')).toBe(2);
        const snapAll = buildIvWallSnapshotFromContract(contract, 'ALL');
        const snap14 = buildIvWallSnapshotFromContract(contract, '14D');
        expect(snapAll.expectedMove1SigmaUsd).toBeLessThan(snap14.expectedMove1SigmaUsd);
        const expectedRatio = Math.sqrt(14 / 2);
        expect(snap14.expectedMove1SigmaUsd / snapAll.expectedMove1SigmaUsd).toBeCloseTo(expectedRatio, 1);

        // A later live observation must never overwrite historical bars.
        const day0 = Date.UTC(2026, 10, 25, 0, 0, 0);
        const day1 = Date.UTC(2026, 10, 26, 0, 0, 0);
        const todayOpen = 95_200;

        const rawBars = [
            { time: day0 / 1000, open: 94_000, high: 94_500, low: 93_500, close: 94_200 },
            { time: day1 / 1000, open: todayOpen, high: 96_200, low: 95_000, close: 96_000 },
            { time: (day1 + 3_600_000) / 1000, open: 95_800, high: 96_400, low: 95_600, close: 96_000 },
        ];
        const dvol = [
            { timestampMs: day0, close: 48 },
            { timestampMs: day1, close: 49 },
        ];
        const rawCorridor = buildHistoricalDvolCorridor(rawBars, dvol, 'ALL');
        expect(rawCorridor.map(x=>x.dvolPct)).toEqual([48,49]);
        expect(buildHistoricalDvolCorridor(rawBars, dvol.slice(1), 'ALL')).toEqual(rawCorridor.slice(1));
        expect(buildHistoricalDvolCorridor(rawBars,[...dvol,{timestampMs:day1+3600000,close:88}],'ALL').slice(0,2)).toEqual(rawCorridor);
        // Zero-OI strikes near spot must not dilute weighted ATM IV when OI-bearing strikes exist
        const modifiedContract = structuredClone(contract);
        const firstRow = modifiedContract.surfaceGrid[0];
        if (firstRow) {
            for (const cell of firstRow) {
                cell.openInterestBtc = Math.abs(cell.strike - 96_000) <= 2000 ? 0 : cell.openInterestBtc;
                if (Math.abs(cell.strike - 96_000) <= 2000) {
                    cell.iv = 220; // Poison 0-OI strikes with extreme IV
                }
            }
        }
        const weightedSnap = buildIvWallSnapshotFromContract(modifiedContract, '7D');
        expect(weightedSnap.atmIvPct).toBeLessThan(120);

        // Stale observed OI snapshots (> 12h old) must fall back to DVOL instead of spamming stale wall reactions
        const staleStart = Date.UTC(2026, 10, 20, 0, 0, 0);
        const staleSnaps = [{ timestampMs: staleStart, callIvWall: 70_000, putIvWall: 60_000 }];
        const staleBars = Array.from({ length: 30 }, (_, i) => ({
            time: (staleStart + i * 3_600_000) / 1000,
            open: 59_000,
            high: 59_500,
            low: 58_500,
            close: 59_000,
        }));
        const staleCheck = analyzeIvWallReactions(staleBars, staleSnaps);
        // Only bars within the first 12h window (0..12) trigger once with 6-bar cooldown, not every 2h for 30h
        expect(staleCheck.observedTests).toBeLessThanOrEqual(3);
    });
});
