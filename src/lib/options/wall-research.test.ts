import { expect, it } from 'vitest';
import type { BinanceDepthSnapshot, BinanceMarketBar } from '../binance/types';
import { minute } from './wall-confluence';
import { advance, emptyBook, wallDepth, type Interaction } from './wall-validation';
import {
    compareStudy,
    expiryBand,
    features,
    issue,
    studies,
    target,
    trainResearch,
    validResearchRow,
    windows,
} from './wall-research';
import { isZeroDteLab } from './major-walls';
import type { Lab } from './options-lab';

const start = Date.UTC(2026, 11, 24),
    day = 86400000,
    k = 50000;
function visit(i: number, minutes = 480): Interaction {
    const t = start + i * day + minute;
    const expiry = t + minutes * minute;
    const part = (optionDelta: number) => ({
        level: {
            contracts: String(expiry),
            oi: 80,
            dex: 10000,
            gex: 4000 + i,
            expiries: [{ expiry, oi: 80, delta: optionDelta }],
            optionDelta,
        },
        change: { oi: 10, dex: 30, gex: -4, optionDelta: 0.01 },
    });
    const kind = Math.abs(i) % 4;
    return {
        forMinute: t,
        captured: t - 10000,
        chainAt: t - 20000,
        expiry,
        side: 'call',
        strike: k,
        strength: 92,
        pair: { call: part(0.44), put: part(-0.56) },
        volatility: 0.005,
        distance: 0.002,
        spot: 49900,
        close: 49900,
        cvd: 23,
        baseline: 0,
        probabilities: null,
        five: { call: 0, put: 0 },
        touchDelta: 2,
        high: k,
        low: k,
        checked: 60,
        flow: {
            net: -100,
            gross: 120,
            trades: 5,
            matched: 5,
            deltaUsd: kind === 1 ? 40000 : -10000,
            grossDelta: 50000,
            excluded: 0,
            calls: 10,
            puts: 110,
            acceleration: 5000,
            strike: k,
        },
        signals: {
            cohort: 'Divergent',
            motion: { coverage: 30, hits: 27, gap: 0.01, gexShift: 100, oiShift: 15, leader: k },
            oiShare: 0.2,
            gexShare: 0.3,
            ratio: 2,
            relativeVolume: 1,
            displacementBps: -3,
            attribution: null,
        },
        defence: {
            at: t + minute + 100,
            volume: 5,
            imbalance: 0.4,
            closeBps: -1,
            failedPenetration: false,
            progressPerBtc: 0,
            replenishmentBtc: null,
        },
        checkpoint: { at: t + 6 * minute + 200, visits: 2, absorbed: 1, inside: 4 },
        absorptionProxy: true,
        swept: false,
        reclaim: false,
        outcomes: windows.map(() => (kind === 0 ? 'Hold' : kind === 1 ? 'Break' : 'Unresolved')),
        windows: windows.map((m) => ({ inside: kind === 2 ? m : 0, endedInside: true, high: k, low: k })),
    };
}
const past = Array.from({ length: 48 }, (_, i) => visit(-i - 1));
const fit = trainResearch(past, start);

it('rejects mixed, stale and longer expiries at chain, forecast and scoring boundaries', () => {
    const lab = {
        asOf: start,
        factors: [
            [k, 1, start + day],
            [k, 0, start + day],
        ],
    } as Lab;
    expect(isZeroDteLab(lab, start + 1)).toBe(true);
    expect(isZeroDteLab(lab, start + day)).toBe(false);
    lab.factors[1][2]++;
    expect(isZeroDteLab(lab, start + 1)).toBe(false);
    const invalid = visit(1);
    invalid.pair.put.level!.contracts += '1';
    for (const e of [invalid, visit(1, 1440), { ...visit(2), signals: undefined }]) {
        expect(validResearchRow(e)).toBe(false);
        expect(target(e, 0)).toBeNull();
        issue(e, fit, 'pre', e.captured);
        expect(e.predictions).toBeUndefined();
    }
    expect([19, 31, 121, 370, 721].map((m) => expiryBand(visit(1, m)))).toEqual([0, 1, 2, 3, 4]);
});

it('separates consolidation from other unresolved prices, confirmed exits and censored horizons', () => {
    const e = visit(2, 40);
    e.windows![0]!.inside = 9;
    expect(target(e, 0)).toBe(2);
    e.windows![0]!.inside = 8;
    expect(target(e, 0)).toBe(3);
    e.windows![1]!.endedInside = false;
    expect(target(e, 1)).toBe(3);
    expect(target(e, 2)).toBeNull();
    e.outcomes[0] = 'Break';
    expect(target(e, 0)).toBe(1);
    e.windows![0] = null;
    expect(target(e, 0)).toBeNull();
    e.outcomes[1] = 'Missing';
    expect(target(e, 1)).toBeNull();
});

it('fits separate matched models with the UTC embargo, even when all baseline calls abstain', () => {
    const e = visit(0);
    expect(trainResearch([...past.slice(0, 39), e], start).fits.flow).toEqual([null, null, null]);
    for (const [id] of studies) expect(fit.fits[id]?.map((x) => x?.n)).toEqual([48, 48, 48]);
    expect(features(e, 'flow')![0]).toEqual(features(e, 'base')![1]);
    expect(features(e, 'flow')![1]).toEqual([...features(e, 'base')![1], ...features(e, 'delta')![1]]);
    const later = visit(2);
    later.flow!.matched--;
    expect(features(later, 'delta')).toBeNull();
    expect(features(later, 'flow')).toBeNull();
    expect(features(later, 'drift')).not.toBeNull();
    later.flow = null;
    expect(features(later, 'strength')).not.toBeNull();
    expect(features(later, 'range')).not.toBeNull();
    expect(features(later, 'absorption')).not.toBeNull();
    later.absorptionProxy = null;
    expect(features(later, 'absorption')).toBeNull();
});

it('freezes before contact and at independent checkpoints with no retroactive probability edits', () => {
    const e = visit(0, 40);
    issue(e, fit, 'pre', e.captured);
    const original = JSON.stringify(e.predictions);
    expect(e.predictions?.flow?.[0]?.[1].reduce((a, b) => a + b)).toBeCloseTo(1);
    expect(e.predictions?.flow?.[2]).toBeNull();
    expect(e.signals?.gexPercentile).toBe(100);
    expect(e.predictions?.absorption).toBeUndefined();
    e.flow!.deltaUsd = 100;
    issue(e, fit, 'pre', e.captured);
    expect(JSON.stringify(e.predictions)).toBe(original);
    issue(e, fit, 'touch', e.defence!.at);
    expect(e.predictions?.absorption?.[0]).toBeTruthy();
    expect(e.predictions?.repeat).toBeUndefined();
    issue(e, fit, 'five', e.checkpoint!.at);
    expect(e.predictions?.repeat?.[0]).toBeTruthy();
    const late = visit(1);
    issue(late, fit, 'touch', late.forMinute + 2 * minute);
    late.first = 4;
    issue(late, fit, 'five', late.checkpoint!.at);
    expect(late.predictions).toBeUndefined();
});

it('scores matched forecasts only with independent consolidation calibration and daily intervals', () => {
    const data = Array.from({ length: 12 }, (_, i) => {
        const e = visit(i);
        const perfect = [0, 1, 2, 3].map((j) => Number(j === i % 4));
        e.predictions = { flow: [[[0.25, 0.25, 0.25, 0.25], perfect]] };
        return e;
    });
    const stats = compareStudy([...data, visit(12)], 0, 'flow');
    expect(stats).toMatchObject({
        eligible: 13,
        n: 12,
        brier: 0,
        gain: 0.75,
        rangeGain: 0.1875,
        rangeBrier: 0,
        ci: [0.75, 0.75],
    });
    expect(stats.bins[4].hits).toBe(3);
    expect(compareStudy(data, 1, 'flow').n).toBe(0);
    expect(compareStudy(data, 0, 'strength').n).toBe(0);
    expect(compareStudy(data.slice(0, 9), 0, 'flow').ci).toBeNull();
});

it('finalizes each window from actual closed bars and does not backfill missed absorption checks', () => {
    const event = visit(2);
    Object.assign(event, {
        checked: 0,
        windows: undefined,
        checkpoint: undefined,
        outcomes: windows.map(() => 'Pending'),
    });
    const book = { ...emptyBook(), events: [event] };
    const bars = Array.from({ length: 60 }, (_, i) => {
        const at = event.forMinute + (i + 1) * minute;
        const price = i < 15 ? k : k + 100;
        return {
            time: at / 1000,
            closeTime: at + minute - 1,
            open: price,
            high: price,
            low: price,
            close: price,
            volume: 1,
            delta: 0,
        } as BinanceMarketBar;
    });
    const end = event.forMinute + 61 * minute;
    advance(book, bars, end, [], end);
    expect(windows.map((_, h) => target(event, h))).toEqual([2, 1, 1]);
    expect(event.windows?.map((w) => w?.inside)).toEqual([15, 15, 15]);
    expect(event.checkpoint).toBeUndefined();
});

it('only samples depth from a fresh, covered book on the correct side of a monitored wall', () => {
    const e = visit(1);
    const snap = {
        source: 'BINANCE_PERP',
        dataMode: 'LIVE',
        symbol: 'BTCUSDT',
        timestamp: new Date(start + 2).toISOString(),
        book: {
            asks: [
                { price: k, quantity: 4 },
                { price: k + 70, quantity: 8 },
            ],
            bids: [{ price: k - 5, quantity: 1 }],
        },
    } as BinanceDepthSnapshot;
    expect(Object.values(wallDepth([e], snap, 'BINANCE_PERP', start, start + 3))).toEqual([4]);
    expect(wallDepth([{ ...e, side: 'put' }], snap, 'BINANCE_PERP', start, start + 3)).toEqual({});
    expect(wallDepth([e], snap, 'BINANCE_PERP', start + 3, start + 4)).toEqual({});
    expect(wallDepth([], snap, 'BINANCE_PERP', start, start + 3)).toEqual({});
});

it('keeps independent raw rank studies out of existing flow and strength features', () => {
    const e = visit(0);
    const original = features(e, 'strength'),
        flow = features(e, 'flow');
    expect(features(e, 'persistence')).toEqual([[], [0.9]]);
    expect(features(e, 'dominance')).toEqual([[], [Math.tanh(0.01)]]);
    expect(features(e, 'migration')).toEqual([[], [Math.tanh(0.2), Math.tanh(0.03)]]);
    Object.assign(e.signals!.motion!, { coverage: 29, gap: null, oiShift: null });
    for (const id of ['persistence', 'dominance', 'migration'] as const) expect(features(e, id)).toBeNull();
    expect(features(e, 'strength')).toEqual(original);
    expect(features(e, 'flow')).toEqual(flow);
});
