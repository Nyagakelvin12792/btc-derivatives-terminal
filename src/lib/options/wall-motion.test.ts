import { it, expect } from 'vitest';
import { stabilize, rankSample, recordRanks, motion, type RankSample } from './wall-motion';
import { minute } from './wall-confluence';
import type { Frame } from './major-walls';
const a = { strike: 50000, value: 100 },
    b = { strike: 51000, value: 105 };
const initial = stabilize(undefined, 'call', 0, [a, { ...b, value: 95 }], 2);
it('counts distinct minutes without changing raw ranks and confirms the third lead', () => {
    const raw = [b, a];
    let state = initial;
    for (const n of [1, 1.3, 1.9, 2]) {
        state = stabilize(state, 'call', n * minute, raw, 2);
        expect(state.seats.map((x) => x.strike)).toEqual([a.strike, b.strike]);
    }
    expect(stabilize(state, 'call', 3 * minute, raw, 2).seats[0].strike).toBe(b.strike);
    expect(raw).toEqual([b, a]);
});
it('switches immediately at ten percent, removal, missing samples or scope changes', () => {
    for (const s of [
        stabilize(initial, 'call', minute, [{ ...b, value: 110 }, a], 2),
        stabilize(initial, 'call', minute, [b], 1),
        stabilize(initial, 'call', 2 * minute, [b, a], 2),
        stabilize(initial, 'next', minute, [b, a], 2),
    ])
        expect(s.seats[0].strike).toBe(b.strike);
});
const expiry = 480 * minute;
function sample(n: number, gex = 200) {
    const frame = {
        at: n * minute,
        scope: '0D',
        levels: Object.fromEntries(
            [100, gex, 50].map((v, i) => [
                'call/' + (50000 + i * 1000),
                { contracts: String(expiry), oi: 1, gex: v },
            ]),
        ),
    } as Frame;
    return rankSample(frame, expiry)!;
}
it('measures raw presence and separates GEX repricing from unchanged OI', () => {
    let history: RankSample[] = [];
    for (let i = 0; i < 30; i++) history = recordRanks(history, sample(i, i < 15 ? 20 : 200));
    history = recordRanks(history, sample(29.1));
    const data = motion(history, 'call', 51000)!;
    expect(data).toMatchObject({ hits: 15, coverage: 30, gap: 1, leader: 51000, oiShift: 0 });
    expect(data.gexShift).toBeGreaterThan(0);
    expect(motion(history, 'put', 51000)).toBeUndefined();
    expect(recordRanks(history, { ...sample(30), expiry: expiry + 86400000 })).toHaveLength(1);
});
it('never fills missing minutes or borrows a different migration baseline', () => {
    const h = recordRanks([sample(0)], sample(16));
    expect(motion(h, 'call', 50000)).toMatchObject({ coverage: 2, gexShift: null, oiShift: null });
});
