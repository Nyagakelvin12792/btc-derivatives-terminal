import { describe, expect, it } from 'vitest';
import { evaluateFrozenIvLevelTest } from '../iv-walls';

describe('Frozen +1σ IV Level Test (vs Recalculation Drift)', () => {
    const frozenAtTimestampMs = 1_700_000_000_000;
    const frozenUpper = 100_000;
    const frozenLower = 94_000;

    it('records TOUCHED and REJECTED when wick hits $100,180 and closes back at $99,940 without rewriting $100,000', () => {
        const res = evaluateFrozenIvLevelTest({
            frozenAtTimestampMs,
            frozenAtSpot: 97_000,
            frozenUpper1Sigma: frozenUpper,
            frozenLower1Sigma: frozenLower,
            bars: [
                {
                    timestampMs: frozenAtTimestampMs + 60_000,
                    open: 99_600,
                    high: 100_180,
                    low: 99_500,
                    close: 99_940,
                    recomputedUpper1Sigma: 101_400,
                },
            ],
        });

        expect(res.frozenUpper1Sigma).toBe(100_000);
        expect(res.sideTested).toBe('UPPER_1SIGMA');
        expect(res.state).toBe('REJECTED');
        expect(res.touchCount).toBe(1);
        expect(res.driftReason).toBe('PRICE_CROSSING');
    });

    it('confirms CONTINUATION_CONFIRMED after 2 consecutive closes above $100,000 and switches to FAILED_HOLD on return inside', () => {
        const confirmed = evaluateFrozenIvLevelTest({
            frozenAtTimestampMs,
            frozenAtSpot: 97_000,
            frozenUpper1Sigma: frozenUpper,
            frozenLower1Sigma: frozenLower,
            bars: [
                { timestampMs: frozenAtTimestampMs + 60_000, open: 99_800, high: 100_250, low: 99_750, close: 100_120 },
                { timestampMs: frozenAtTimestampMs + 120_000, open: 100_120, high: 100_480, low: 100_050, close: 100_390 },
            ],
        });
        expect(confirmed.state).toBe('CONTINUATION_CONFIRMED');
        expect(confirmed.consecutiveOutsideCloses).toBe(2);
        expect(confirmed.confirmedAtTimestampMs).toBe(frozenAtTimestampMs + 120_000);

        const failedHold = evaluateFrozenIvLevelTest({
            frozenAtTimestampMs,
            frozenAtSpot: 97_000,
            frozenUpper1Sigma: frozenUpper,
            frozenLower1Sigma: frozenLower,
            bars: [
                { timestampMs: frozenAtTimestampMs + 60_000, open: 99_800, high: 100_250, low: 99_750, close: 100_120 },
                { timestampMs: frozenAtTimestampMs + 120_000, open: 100_120, high: 100_480, low: 100_050, close: 100_390 },
                { timestampMs: frozenAtTimestampMs + 180_000, open: 100_390, high: 100_420, low: 99_780, close: 99_850 },
            ],
        });
        expect(failedHold.state).toBe('FAILED_HOLD');
        expect(failedHold.failedAtTimestampMs).toBe(frozenAtTimestampMs + 180_000);
    });

    it('distinguishes RECALCULATION_DRIFT when recomputed +1σ IV drops below spot while price never touched frozen $100,000', () => {
        const res = evaluateFrozenIvLevelTest({
            frozenAtTimestampMs,
            frozenAtSpot: 97_000,
            frozenUpper1Sigma: frozenUpper,
            frozenLower1Sigma: frozenLower,
            bars: [
                {
                    timestampMs: frozenAtTimestampMs + 60_000,
                    open: 97_100,
                    high: 98_200,
                    low: 97_050,
                    close: 98_100,
                    recomputedUpper1Sigma: 97_900,
                },
            ],
        });

        expect(res.state).toBe('UNTOUCHED');
        expect(res.touchCount).toBe(0);
        expect(res.driftReason).toBe('RECALCULATION_DRIFT');
    });
});
