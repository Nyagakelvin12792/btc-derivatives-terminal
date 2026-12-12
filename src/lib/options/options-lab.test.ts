import { it, expect } from 'vitest';
import { appendObservation, inspectWall, interpolate, realized, rank, type Observation } from './options-lab';
import { calculateBlack76Greeks } from '../quant/engine';
import { selectPrimaryGammaFlipFromCurve, buildDemoTerrainDataContract } from '../terrain/engine';
import { computeNetDrift, filterDeribitOptionTradesByDte, reconcile } from './net-drift';
import type { DeribitOptionTrade } from '../deribit/client.server';

it('replays 50k to 52k without changing the prior visit or mixing observations', () => {
    function sample(at: number, score: number, oi: number): Observation {
        const strikes = [
            { strike: 50000, put: 110, call: 0, callGex: 0, putGex: -100 },
            { strike: 52000, put: oi, call: 0, callGex: 0, putGex: -score },
        ];
        return {
            at,
            spot: 53000,
            call: null,
            put: rank(strikes, 'put', 53000),
            interest: strikes.map((s) => [s.strike, 0, s.put]),
            atm: 50,
            forward: 53000,
            expiry: '25DEC26',
            move: 1200,
        };
    }
    let rows = appendObservation([], sample(1000, 50, 40));
    rows = appendObservation(rows, sample(5000, 94, 45));
    const before = inspectWall(rows, 'put', 5000);
    expect(before?.competing).toBe(true);
    rows = appendObservation(rows, sample(9000, 122, 49));
    rows = JSON.parse(JSON.stringify(rows));
    expect(inspectWall(rows, 'put', 0)).toBeNull();
    expect(inspectWall(rows, 'put', 5000)).toEqual(before);
    expect(before?.wall.leader.strike).toBe(50000);
    expect(inspectWall(rows, 'put', 9000)).toMatchObject({
        original: 50000,
        prior: 50000,
        moved: true,
        since: 9000,
        leaderChange: 4,
        priorChange: 0,
        wall: { leader: { strike: 52000 } },
    });
});
it('aligns chart walls and base exposure rankings and separates OI from strike gamma', () => {
    const d = buildDemoTerrainDataContract(64000, new Date('2026-12-12T01:00:00Z'));
    for (const k of ['call', 'put'] as const) {
        expect(d.lab![k].ranking?.leader.strike).toBe(d.keyLevels[k === 'call' ? 'callWall' : 'putWall'].strike);
    }
    expect(d.lab!.terms[0].days).toBeGreaterThan(0);
    expect(d.lab!.terms.every((t) => t.rr25 === null || t.rr25 === t.smile[4]! - t.smile[1]!)).toBe(true);
});
it('does not label numerical underflow or a tangency a flip', () => {
    for (const levels of [
        [0, 0, 0],
        [1, 0, 1],
        [0, 1, 0],
        [5, 6, 7],
    ]) {
        const r = selectPrimaryGammaFlipFromCurve(
            levels.map((gexExposure, i) => ({ spot: i + 1, gexExposure })),
            2,
        );
        expect(r.strike).toBe(0);
        expect(r.crossings).toEqual([]);
    }
});
it('interpolates bracketed IV and rejects missing or future RV candles', () => {
    expect(
        interpolate(
            [
                [0.2, 65],
                [0.3, 55],
            ],
            0.25,
        ),
    ).toBeCloseTo(60);
    expect(
        interpolate(
            [
                [0.2, 65],
                [0.3, 55],
            ],
            0.1,
        ),
    ).toBeNull();
    const b = [100, 110, 121, 800].map((close, i) => ({ time: i * 3600, close }));
    expect(realized(b, 3600, 2 / 24, 10800000)).toBeCloseTo(Math.log(1.1) * Math.sqrt(365 * 24) * 100);
    expect(realized(b.slice(1), 3600, 2 / 24, 10800000)).toBeNull();
});
it('matches independent Black-76 price integration and finite differences for both sides', () => {
    // Composite Simpson quadrature, separate from engine normal CDF.
    function cdf(x: number) {
        let area = 0;
        for (let i = 0; i <= 512; i++)
            area += (i === 0 || i === 512 ? 1 : i % 2 ? 4 : 2) * Math.exp(-0.5 * ((i * x) / 512) ** 2);
        return 0.5 + ((x / 1536) * area) / Math.sqrt(2 * Math.PI);
    }
    for (const type of ['put', 'call'] as const)
        for (const t of [1 / 365, 30 / 365]) {
            const sign = type === 'call' ? 1 : -1;
            function price(f: number, v: number, y: number) {
                const d = Math.log(f / 50000) / (v * Math.sqrt(y)) + (v * Math.sqrt(y)) / 2;
                return Math.exp(-0.03 * y) * sign * (f * cdf(sign * d) - 50000 * cdf(sign * (d - v * Math.sqrt(y))));
            }
            const f = 50500,
                v = 0.63,
                h = 0.00001;
            const delta = (spot: number, vol: number, years: number) =>
                (price(spot + 1, vol, years) - price(spot - 1, vol, years)) / 2;
            const g = calculateBlack76Greeks(f, 50000, t, v, 0.03, type);
            expect(g.delta).toBeCloseTo(delta(f, v, t), 5);
            expect(g.gamma).toBeCloseTo((delta(f + 1, v, t) - delta(f - 1, v, t)) / 2, 8);
            expect(g.vanna).toBeCloseTo((delta(f, v + h, t) - delta(f, v - h, t)) / (2 * h), 4);
            expect(g.charm).toBeCloseTo((delta(f, v, t - h) - delta(f, v, t + h)) / (2 * h), 3);
        }
});
it('cross checks cash signs and rejects duplicated IDs or a wrong premium', () => {
    const tape = ['call', 'put', 'put', 'call'].map((optionType, i) => ({
        optionType,
        tradeId: String(i),
        timestampMs: 1000 + i,
        direction: i < 2 ? 'buy' : 'sell',
        priceBtc: 0.01,
        amountBtc: i + 1,
        indexPriceUsd: 50000,
        premiumUsd: (i + 1) * 500,
        expiryStr: '25DEC26',
    })) as DeribitOptionTrade[];
    const summary = computeNetDrift(tape, { callWall: 0, putWall: 0, gammaFlip: 0, spotPrice: 50000 });
    expect(reconcile(tape, summary)).toMatchObject({ matched: true, net: -1000 });
    expect(reconcile([...tape, tape[0]], summary).matched).toBe(false);
    expect(filterDeribitOptionTradesByDte(tape, '0D', new Date('2026-12-25T08:00Z'), new Set())).toEqual([]);
    tape[0].priceBtc = 0.05;
    expect(reconcile(tape, summary).matched).toBe(false);
});
