import { expect, it } from 'vitest';
import { buildDemoTerrainDataContract } from '../terrain/engine';
import { callWallRows, observedCallTests, rankOptionSnapshot } from './call-walls';
import type { IvWallReactionEventV1 } from './iv-walls';

const now = Date.UTC(2026, 1, 12, 19);
const hour = 3600000;
const lab = buildDemoTerrainDataContract(69000, new Date(now)).lab!;

it('compares only call levels, using the same ranking, spot and metric as Options Lab', () => {
    const rankings = rankOptionSnapshot(lab, 'ALL')!;
    for (const [metric, ranking] of [
        ['OI', rankings.call.oi],
        ['GROSS_SIDE_GEX', rankings.call.grossSideGex],
        ['NET_GEX', rankings.call.netGex],
    ] as const) {
        const rows = callWallRows(rankings, metric, lab.spot);
        expect(rows.length).toBeGreaterThan(2);
        expect(rows.map((r) => r.strike)).toEqual(ranking.ranked.map((r) => r.strike));
        expect(rows[0].strength).toBe(100);
        expect(rows[1].strength).toBeCloseTo((100 * ranking.runner!.value) / ranking.leader!.value);
        expect(rows[1].distance).toBeCloseTo((rows[1].strike / lab.spot - 1) * 100);
    }
});

it('does not create walls from missing contracts, unavailable data, or an invalid spot', () => {
    expect(callWallRows(rankOptionSnapshot(null, 'ALL'), 'OI', 69000)).toEqual([]);
    expect(callWallRows(rankOptionSnapshot({ ...lab, factors: [] }, 'ALL'), 'GROSS_SIDE_GEX', lab.spot)).toEqual([]);
    expect(callWallRows(rankOptionSnapshot(lab, 'ALL'), 'OI', 0)).toEqual([]);
});

it('counts only confirmed observations for each call strike over the trailing week', () => {
    const event = (hours: number, overrides: Partial<IvWallReactionEventV1> = {}): IvWallReactionEventV1 => ({
        touchedAtMs: now - hours * hour,
        timestampMs: now - (hours - 3) * hour,
        wallStrike: 73000,
        source: 'OBSERVED_OI',
        wallType: 'CALL_IV_WALL',
        reaction: 'BOUNCE',
        movePct: -0.1,
        ...overrides,
    });
    const tests = observedCallTests(
        [
            event(8),
            event(8),
            event(16, { reaction: 'SWEEP_RECLAIM' }),
            event(24, { reaction: 'BREAKOUT_CLOSE' }),
            event(32, { reaction: 'BREAKOUT_CLOSE', wallStrike: 74000 }),
            event(48, { wallType: 'PUT_IV_WALL' }),
            event(56, { source: 'DVOL_CORRIDOR' }),
            event(64, { source: undefined }),
            event(2),
            event(169),
        ],
        now,
    );
    expect([...tests]).toEqual([
        [73000, { held: 2, tests: 3 }],
        [74000, { held: 0, tests: 1 }],
    ]);
});
