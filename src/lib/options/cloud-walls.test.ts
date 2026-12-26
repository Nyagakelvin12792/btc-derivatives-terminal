import { expect, it } from 'vitest';
import type { BinanceMarketBar } from '../binance/types';
import type { Lab } from './options-lab';
import { collectMinute, type Claim } from './cloud-walls';
import { minute } from './wall-confluence';

const t = Date.UTC(2026, 11, 24, 12);
function tick(n: number, previous?: Claim, touch = false, verified = true) {
    const slot = t + n * minute;
    const lab = {
        asOf: slot + 5000, spot: 49900,
        factors: [[50000, 0, t + 86400000, 300 + n, .5, 1, 1 / 365],
            [50000, 1, t + 86400000, 200, .5, 1, 1 / 365]],
    } as Lab;
    const bars = Array.from({ length: 15 }, (_, i) => {
        const start = slot - (15 - i) * minute;
        return { time: start / 1000, closeTime: start + minute - 1, open: 49900, close: 49900,
            high: touch && start === t + minute ? 50010 : 49905, low: 49895, volume: 10, delta: 4 } as BinanceMarketBar;
    });
    const flows = [{strike: 50000, trades: 5, matched: 5, gross: 100, grossDelta: 80,
        excluded: 0, net: 90, deltaUsd: 40, calls: 95, puts: 5}];
    return collectMinute({state: {}, events: [], history: [], ...previous, slot}, lab, bars,
        verified ? flows : null, [], slot + 9000);
}

it('persists a pre-touch call across worker restarts and resolves it once with no browser tape', () => {
    let prior: Claim | undefined;
    for (let n = 0; n <= 5; n++) {
        const result = tick(n, prior, true);
        expect(result.events).toHaveLength(n < 2 ? 0 : 1);
        if (n >= 2) {
            expect(result.events[0]).toMatchObject({
                captured: t + 9000, forMinute: t + minute, side: 'call', absorptionProxy: null, baseline: -1,
            });
            expect(result.events[0].outcomes[0]).toBe(n >= 4 ? 'Hold' : 'Pending');
        }
        prior = JSON.parse(JSON.stringify({...result, history: [result.frame]}));
    }
    expect(() => tick(5, prior)).toThrow('Stale');
});

it('resets change features after an outage and abstains without verified strike flow', () => {
    const prior = {slot: t, ...tick(14), history: [tick(0).frame, tick(10).frame]};
    const next = tick(15, prior);
    const row = next.state.queue.at(-1)!;
    expect(row.pair.call.change?.oi).toBeCloseTo(5);
    expect(row.five.call).toBeCloseTo(0);
    const late = tick(16, prior, false, false);
    const other = late.state.queue.at(-1)!;
    expect(other.pair.call.change).toBeNull();
    expect(other.five.call).toBeNull();
    expect(Math.abs(other.baseline)).toBe(0);
    expect(late.flow).toBe(false);
    expect(late.events).toHaveLength(0);
});
