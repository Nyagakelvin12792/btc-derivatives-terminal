import { describe, expect, it } from 'vitest';
import { BAR_TIMEFRAME_SECONDS, computeCandleCloseCountdown } from '../candle-countdown';

describe('Candle Close Countdown on Exchange-Aligned UTC Boundaries', () => {
    it('matches exact remaining times at 10:07:30 UTC across 1m, 15m, and 1H intervals', () => {
        const nowMs = Date.UTC(2025, 0, 15, 10, 7, 30);

        const c1m = computeCandleCloseCountdown({
            nowMs,
            intervalSec: BAR_TIMEFRAME_SECONDS['1m'],
        });
        expect(c1m.formatted).toBe('00:30');

        const c15m = computeCandleCloseCountdown({
            nowMs,
            intervalSec: BAR_TIMEFRAME_SECONDS['15m'],
        });
        expect(c15m.formatted).toBe('07:30');

        const c1h = computeCandleCloseCountdown({
            nowMs,
            intervalSec: BAR_TIMEFRAME_SECONDS['1H'],
        });
        expect(c1h.formatted).toBe('52:30');

        const c4h = computeCandleCloseCountdown({
            nowMs,
            intervalSec: BAR_TIMEFRAME_SECONDS['4H'],
        });
        expect(c4h.formatted).toBe('01:52:30');
    });

    it('follows replay clock freeze & advance deterministically', () => {
        const pausedCursor = Date.UTC(2025, 0, 15, 10, 7, 15);
        const first = computeCandleCloseCountdown({
            nowMs: pausedCursor,
            intervalSec: BAR_TIMEFRAME_SECONDS['1m'],
        });
        const secondFrozen = computeCandleCloseCountdown({
            nowMs: pausedCursor,
            intervalSec: BAR_TIMEFRAME_SECONDS['1m'],
        });
        expect(first.formatted).toBe('00:45');
        expect(secondFrozen.formatted).toBe('00:45');

        const stepped = computeCandleCloseCountdown({
            nowMs: pausedCursor + 15_000,
            intervalSec: BAR_TIMEFRAME_SECONDS['1m'],
        });
        expect(stepped.formatted).toBe('00:30');
    });
});
