import { it, expect } from 'vitest';
import type { BinanceMarketBar as Bar } from '../binance/types';
import type { ClassifiedTradeV1 as Trade } from '../orderflow/contracts';
import {
    advance,
    emptyBook,
    freeze,
    localVolume,
    report,
    train,
    snapshot,
    type Interaction,
    type Wall,
} from './wall-validation';
import { minute, closedMinutes } from './wall-confluence';
import { exposureFrame } from './major-walls';
import type { Lab } from './options-lab';
import { rankOptionSnapshot } from './call-walls';

const t = Date.UTC(2026, 11, 24, 12),
    day = 86400000,
    k = 50000;
function bar(i: number, close = 49900, high = close + 5, low = close - 5): Bar {
    const start = t + i * minute;
    return {
        time: start / 1000,
        closeTime: start + minute - 1,
        open: close,
        close,
        high,
        low,
        volume: 10,
        delta: 4,
    } as Bar;
}
function sample() {
    const make = (at: number) =>
        ({
            asOf: at,
            spot: 49900,
            factors: [
                [k, 0, t + day, 300, 0.5, 1, 1 / 365],
                [k, 1, t + day, 200, 0.5, 1, 1 / 365],
                [51000, 0, t + day, 5, 0.5, 1, 1 / 365],
            ],
        }) as Lab;
    const lab = make(t - minute),
        rank = rankOptionSnapshot(lab, 'ALL')!;
    const frame = exposureFrame(lab, rank, 'ALL');
    const history = [exposureFrame(make(t - 16 * minute), rank, 'ALL')];
    const tape = closedMinutes(
        Array.from({ length: 15 }, (_, i) => bar(i - 16)),
        t - minute,
    )!;
    const flows = [
        {
            strike: k,
            trades: 5,
            matched: 5,
            gross: 100,
            grossDelta: 80,
            excluded: 0,
            net: 90,
            deltaUsd: 40,
            calls: 95,
            puts: 5,
        },
    ];
    return snapshot(frame, history, rank, { call: 1, put: 1 }, 49900, tape, flows);
}
const [call, put] = sample();
function book(w: Wall = call) {
    const b = emptyBook();
    const captured = t - 15000;
    const queued = freeze([w], captured, t - minute, null);
    advance(b, [], t - minute, queued, captured);
    return b;
}
const touched = [bar(-1), bar(0, 49980, 50070)];
function score(b = book(), bars = [...touched, bar(1), bar(2)]) {
    const end = bars.at(-1)!.closeTime + 1;
    advance(b, bars, end, [], end);
    return b.events;
}
it('freezes exact top-ranked strikes and maps pre-touch pressure to side-specific decisions', () => {
    expect(sample().map((x) => x.strike)).toEqual([k, k]);
    expect(call.baseline).toBe(-1);
    expect(put.baseline).toBe(1);
    expect(book().queue[0].pair.put.level?.oi).toBe(200);
    expect(book(put).queue).toHaveLength(0);
    expect(book({ ...call, distance: 0.004 }).queue).toHaveLength(0);
    expect(freeze([call], t - 1, t, null)).toEqual([]);
    expect(freeze([call], t - 1, t - 3 * minute, null)).toEqual([]);
});
it('never measures off-wall trades, near misses, late predictions, wrong-side or repeated touches', () => {
    for (const bars of [
        [bar(-1), bar(0, 49900, 49949)],
        [bar(-1, 50100), bar(0, k)],
        [bar(-1, k), bar(0, k)],
        [bar(-1), bar(0, k), bar(0, k)],
    ]) {
        expect(score(book(), bars)).toHaveLength(0);
    }
    const late = book();
    late.queue[0].captured = t;
    expect(score(late)).toHaveLength(0);
    const b = book();
    score(b);
    b.queue = [{ ...book().queue[0], forMinute: t + 4 * minute, captured: t + 3 * minute }];
    expect(score(b, [bar(3), bar(4, k)])).toHaveLength(1);
});
it('counts only later consecutive closes and never relabels the first outcome', () => {
    const b = book();
    expect(score(b, [...touched, bar(1)])[0].outcomes[0]).toBe('Pending');
    const e = score(b, [...touched, bar(1), bar(2), bar(3, 50100), bar(4, 50100)])[0];
    expect(e.outcomes).toEqual(['Hold', 'Hold', 'Hold']);
    expect(e.reclaim).toBe(true);
    expect(e.absorptionProxy).toBeNull();
    expect(score(book(), [...touched, bar(1, 50100), bar(2, 50100)])[0].outcomes[0]).toBe('Break');
    for (const [close, out] of [
        [50100, 'Hold'],
        [49900, 'Break'],
    ] as const) {
        const p = book({ ...put, close: 50100, distance: 0.002 });
        expect(score(p, [bar(-1, 50100), bar(0, k), bar(1, close), bar(2, close)])[0].outcomes[0]).toBe(out);
    }
});
it('separates missing candles, unresolved tests, and confirmations in a longer window', () => {
    expect(score(book(), [...touched, bar(2), bar(3)])[0].outcomes).toEqual(['Missing', 'Missing', 'Missing']);
    const bars = [...touched, ...Array.from({ length: 15 }, (_, i) => bar(i + 1, k)), bar(16), bar(17)];
    expect(score(book(), bars)[0].outcomes).toEqual(['Unresolved', 'Hold', 'Hold']);
    expect(
        score(book(), [...touched, ...Array.from({ length: 60 }, (_, i) => bar(i + 1, k))])[0].outcomes,
    ).toEqual(['Unresolved', 'Unresolved', 'Unresolved']);
});
it('requires a continuous trade sequence around the touch minute, counting only in-band aggressors', () => {
    const trades = [-1, 10, 20, 30, 60001].map(
        (time, i) =>
            ({
                tradeTime: t + time,
                price: i === 2 ? 51000 : k,
                quantityBtc: i === 2 ? 999 : 1,
                aggressor: i === 2 ? 'SELL' : 'BUY',
                aggregateTradeId: i,
                venue: 'BINANCE_PERP',
            }) as Trade,
    );
    const v = (xs: Trade[]) => localVolume(xs, 'BINANCE_PERP', t, k);
    expect(v(trades)).toEqual({ total: 2, delta: 2 });
    expect(v(trades.slice(1))).toBeNull();
    expect(v(trades.filter((_, i) => i !== 2))).toBeNull();
    const b = book();
    advance(b, touched, t + minute, [], t + minute, trades);
    expect(b.events[0]).toMatchObject({ touchDelta: 2, absorptionProxy: true });
});
it('purges future outcomes and only compares paired forecasts made after training', () => {
    const ex = score()[0];
    const events: Interaction[] = Array.from({ length: 40 }, (_, i) => ({
        ...ex,
        forMinute: t - (i + 2) * day,
        outcomes: [i % 2 ? 'Hold' : 'Break', 'Hold', 'Hold'],
    }));
    expect(train(events.slice(1), t)).toBeNull();
    const fit = train([...events, ex], t);
    expect(fit?.n).toBe(40);
    expect(fit).toEqual(train(events, t));
    expect(freeze([call], t - 100, t - minute, fit)[0].probabilities).toHaveLength(5);
    expect(freeze([{ ...call, baseline: 0 }], t - 100, t - minute, fit)[0].probabilities).toBeNull();
    expect(report(events).paired).toBe(0);
    const paired = events.map((e) => ({
        ...e,
        probabilities: [0.4, 0.5, 0.6, e.outcomes[0] === 'Hold' ? 0.8 : 0.2, 0.55],
    }));
    const results = report([...paired, ex]);
    expect(results.paired).toBe(40);
    expect(results.stats[3].acc).toBe(1);
    expect(results.stats[3].brier).toBeCloseTo(0.04);
    expect(results.stats[3].ci?.[0]).toBeGreaterThan(0);
});

it('counts paper returns only for a fill inside the touched wall, including costs', () => {
    const bars = [...touched, ...Array.from({ length: 15 }, (_, i) => bar(i + 1, i === 0 ? k : 49900))];
    const e = score(book(), bars)[0];
    e.probabilities = [0.6, 0.6, 0.6, 0.4, 0.4];
    const stats = report([e], 0, 14);
    expect(stats.paper).toBe(1);
    expect(stats.stats[0].meanBps).toBeCloseTo(6);
    expect(stats.stats[3].meanBps).toBeCloseTo(-34);
    expect(report([{ ...e, entry: undefined }]).paper).toBe(0);
});
