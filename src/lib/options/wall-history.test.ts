import { it, expect } from 'vitest';
import { explain, dailyRank } from './wall-history';
import { validFlow } from './flow-freshness';
import {
    buildDemoTerrainDataContract,
    calculateGexExposureUsdPerOnePercentMove,
    calculateCharmExposureUsdPerDay,
    calculateVannaExposureUsdPerVolPoint,
} from '../terrain/engine';
import { calculateBlack76Greeks } from '../quant/engine';
import cases from './black76-fixtures.json';
import { rank } from './options-lab';

it('matches Python CDF differences across 15 minutes to 90 days, signed in USD', () => {
    for (const [t, f, v, d, gamma, vanna, charm] of cases)
        for (const side of ['put', 'call'] as const) {
            const s = side === 'call' ? 1 : -1,
                spot = 49800,
                oi = 5.5;
            const g = calculateBlack76Greeks(f, 50000, t, v, 0, side);
            expect(g.delta).toBeCloseTo(d + (s - 1) / 2, 6);
            expect(calculateGexExposureUsdPerOnePercentMove(g.gamma, oi, spot, side, f)).toBeCloseTo(
                (s * gamma * oi * f * spot) / 100,
                2,
            );
            expect(calculateVannaExposureUsdPerVolPoint(g.vanna, oi, spot, side)).toBeCloseTo(
                (s * vanna * oi * spot) / 100,
                4,
            );
            expect(calculateCharmExposureUsdPerDay(g.charm, oi, spot, side)).toBeCloseTo(
                (s * charm * oi * spot) / 365,
                2,
            );
        }
});
it('attributes a 50k to 52k migration, separates roll, and preserves inputs', () => {
    const lab = buildDemoTerrainDataContract(53000, new Date('2026-12-12T01:00:00Z')).lab!;
    const sample = (at: number, oi: number) => ({
        ...lab,
        spot: 53000,
        asOf: at,
        put: {
            ...lab.put,
            ranking: rank(
                [50000, 52000].map((strike, i) => ({
                    strike,
                    put: i ? oi : 100,
                    call: 0,
                    callGex: 0,
                    putGex: i ? -oi : -100,
                })),
                'put',
                53000,
            ),
        },
        factors: [
            [50000, 1, 2500, 100, 0.5, 1, 0.1],
            [52000, 1, 5000, oi, 0.5, 1, 0.1],
        ],
    });
    const a = sample(1000, 25),
        b = sample(2000, 150);
    const copy = structuredClone(a);
    const e = explain(a, b, 'put')!;
    expect(e.start).toBeLessThan(0);
    expect(e.end).toBeGreaterThan(0);
    expect(e.parts.oi).toBeCloseTo(e.end - e.start, 8);
    expect(e.residual).toBeCloseTo(0, 8);
    expect(a).toEqual(copy);
    const c = sample(3000, 150);
    c.factors.shift();
    c.factors[0][4] = 0.65;
    c.factors[0][5] = 0.999;
    c.factors[0][6] = 0.09;
    c.spot = 51990;
    const r = explain(b, c, 'put')!;
    expect(r.crossed).toBe(true);
    expect(r.parts.expired).toBeGreaterThan(0);
    for (const n of [r.parts.time, r.parts.iv, r.parts.spot, r.parts.basis]) expect(n).not.toBe(0);
    expect(r.residual).toBeCloseTo(0, 8);
    expect(explain(c, b, 'put')).toBeNull();
});
it('daily rank excludes current day, repeated rows and future closes', () => {
    const day = 86400000,
        rows = Array.from({ length: 368 }, (_, i) => ({ timestampMs: i * day, close: i + 1 }));
    expect(dailyRank([...rows, rows[0]], 366 * day + 123)).toMatchObject({
        value: 366,
        count: 365,
        percentile: 100,
        missing: 0,
    });
    expect(dailyRank(rows.slice(0, 365), 366 * day)).toBeNull();
    expect(dailyRank(rows.slice(362), 366 * day)?.percentile).toBeNull();
});
it('rejects stale data and old filtered expiries across 08 UTC, resumes after recovery', () => {
    const roll = Date.parse('2026-12-12T08:00Z'),
        old = new Date(roll - 1000).toISOString();
    expect(validFlow(old, roll, true)).toBe(false);
    expect(validFlow(old, roll, false)).toBe(true);
    expect(validFlow(old, roll + 90000, false)).toBe(false);
    expect(validFlow(new Date(roll + 90000).toISOString(), roll + 91000, true)).toBe(true);
    expect(validFlow('invalid', roll, false)).toBe(false);
});

import { premium, portfolio } from './portfolio-check';
it('reproduces independent price and vega and obeys put-call parity', () => {
    for (const [t, f, v, , , , , price, vega] of cases) {
        const call = premium(f, 50000, t, v, false),
            put = premium(f, 50000, t, v, true);
        expect(Math.abs(call.price - price)).toBeLessThan(0.01);
        expect(call.price - put.price).toBeCloseTo(f - 50000, 6);
        expect(put.vega).toBeCloseTo(vega, 5);
    }
});
it('reconciles modeled exposures to the full surface and revalues expiries', () => {
    const d = buildDemoTerrainDataContract(53000, new Date('2026-12-12T01:00:00Z'));
    const p = portfolio(d.lab!, [51000, 54000])!;
    expect(p.intervals.length).toBe(3);
    expect(p.gross).toBeGreaterThanOrEqual(Math.abs(p.net));
    expect(p.net).toBeCloseTo(d.summary.netGex, 1);
    expect(p.expiries.reduce((n, x) => n + x[1], 0)).toBeCloseTo(p.net, 3);
    const single = portfolio({ ...d.lab!, factors: [[53000, 1, 1, 10, 0.5, 1, 1 / 365 / 24]] }, [])!;
    expect(single.shocks[2].expired).toBe(1);
    expect(single.shocks[2].delta).toEqual(single.shocks[3].delta);
});
