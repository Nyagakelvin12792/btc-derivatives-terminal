import { it, expect } from 'vitest';
import { closedMinutes, confluence, minute, observeSignals, strikeFlows, type Observation } from './wall-confluence';
import type { DeribitOptionTrade } from '../deribit/client.server';
const now = Date.UTC(2026, 11, 23, 13);
function trade(
    strike: number,
    optionType: 'call' | 'put',
    direction: 'buy' | 'sell',
    premiumUsd: number,
    age = 1,
    expiryStr = '25DEC26',
): DeribitOptionTrade {
    return {
        strike,
        optionType,
        direction,
        premiumUsd,
        timestampMs: now - age * minute,
        expiryStr,
        tradeId: String(premiumUsd),
        instrumentName: 'BTC',
        priceBtc: 0.01,
        amountBtc: 1,
        indexPriceUsd: 50000,
        ivPct: 45,
    };
}
it('separates adjacent strikes, excludes other expiries and future or out-of-window prints, signs all four sides', () => {
    const rows = strikeFlows(
        [
            trade(50000, 'call', 'buy', 20),
            trade(50000, 'put', 'buy', 10),
            trade(50000, 'put', 'sell', 5),
            trade(50000, 'call', 'sell', 3),
            trade(50500, 'put', 'buy', 100),
            trade(50000, 'call', 'sell', 42, 15),
            trade(50000, 'call', 'buy', 75, -1),
            trade(50000, 'put', 'sell', 12, 1, '26DEC26'),
        ],
        new Set(['25DEC26']),
        now,
    );
    expect(rows).toMatchObject([
        { strike: 50000, netUsd: 12, grossUsd: 38, trades: 4 },
        { strike: 50500, netUsd: -100, grossUsd: 100, trades: 1 },
    ]);
});
const bars = Array.from({ length: 16 }, (_, i) => {
    const start = now + (i - 15) * minute;
    return {
        time: start / 1000,
        closeTime: start + minute - 1,
        open: 49800,
        close: 49800,
        high: i === 12 ? 50005 : 49850,
        low: 49700,
        volume: 10,
        delta: -3,
        takerBuyVolume: 3.5,
        takerSellVolume: 6.5,
        trades: 10,
        quoteVolume: 500000,
    };
});
const flow = { strike: 50000, netUsd: -50, grossUsd: 100, trades: 4, comboUsd: 0 };
const base = { strike: 50000, flow, tape: closedMinutes(bars, now), change: 3, leaderMinutes: 7 };
it('uses only 15 completed, contiguous bars and fails closed across missing or duplicate minutes', () => {
    expect(base.tape?.delta).toBe(-45);
    expect(closedMinutes(bars.slice(1), now)).toBeNull();
    expect(closedMinutes([...bars, bars[1]], now)).toBeNull();
});
it('requires price, delta, GEX and exact flow agreement, with history and persistence vetoes', () => {
    expect(confluence(base).label).toBe('Rejection');
    const lastTouch = bars.map((b, i) => ({ ...b, high: i === 14 ? 50005 : 49850 }));
    expect(confluence({ ...base, tape: closedMinutes(lastTouch, now) }).label).toBe('Flow ↓');
    expect(confluence({ ...base, flow: { ...flow, comboUsd: 60 } }).label).toBe('Thin');
    const rising = bars.map((b, i) => ({ ...b, delta: 2, ...(i > 12 ? { high: 50200, close: 50100 } : {}) }));
    expect(
        confluence({ ...base, tape: closedMinutes(rising, now), change: -4, flow: { ...flow, netUsd: 65 } }).label,
    ).toBe('Breakout');
    for (const patch of [
        { change: -3 },
        { leaderMinutes: 2 },
        { flow: { ...flow, netUsd: 60 } },
        { history: { held: 1, tests: 5 } },
    ])
        expect(confluence({ ...base, ...patch }).label).toBe('Mixed');
    expect(confluence({ ...base, change: null }).label).toBe('Pending');
    expect(confluence({ ...base, flow: null }).label).toBe('Offline');
    expect(confluence({ ...base, flow: undefined }).label).toBe('No trades');
    expect(confluence({ ...base, flow: { ...flow, trades: 1 } }).label).toBe('Thin');
    expect(confluence({ ...base, flow: { ...flow, netUsd: 1 } }).label).toBe('Neutral');
    expect(confluence({ ...base, flow: { ...flow, strike: 50500 } }).label).toBe('Offline');
    expect(confluence({ ...base, tape: null }).label).toBe('Flow ↓');
});
it('freezes the first qualifying test and scores only the specified future close', () => {
    const event: Observation = { strike: 50000, at: now, price: 49900, direction: 'Rejection', confirmed: true };
    const logged = observeSignals([], [event, { ...event, confirmed: false, at: now + 1000 }], [], now + 1000);
    expect(logged).toEqual([event]);
    const next = [{ ...bars[0], time: (now + 59 * minute) / 1000, closeTime: now + 60 * minute - 1 }];
    expect(observeSignals(logged, [], next, now + 59 * minute)[0].outcome).toBeUndefined();
    expect(observeSignals(logged, [], next, now + 60 * minute)[0].outcome).toBe('hit');
    expect(observeSignals(logged, [], [], now + 66 * minute)[0].outcome).toBe('missing');
});
