import { it, expect } from 'vitest';
import { closedMinutes, minute } from './wall-confluence';
const now = Date.UTC(2026, 11, 23, 13);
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
it('uses only 15 completed, contiguous bars and fails closed across missing or duplicate minutes', () => {
    expect(closedMinutes(bars, now)?.delta).toBe(-45);
    expect(closedMinutes(bars.slice(1), now)).toBeNull();
    expect(closedMinutes([...bars, bars[1]], now)).toBeNull();
});
