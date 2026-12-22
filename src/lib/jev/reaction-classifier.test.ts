import { describe, expect, it } from 'vitest';
import {
    BASELINE_REACTION_THRESHOLDS,
    classifyLevelReaction,
} from './reaction-classifier';

describe('BASELINE_REACTION_THRESHOLDS', () => {
    it('is frozen with all explicit baseline threshold fields', () => {
        expect(Object.isFrozen(BASELINE_REACTION_THRESHOLDS)).toBe(true);
        expect(BASELINE_REACTION_THRESHOLDS).toEqual({
            minAggressionBtc: 25,
            maxProgressBpsForAbsorption: 8,
            exhaustionFadeRatio: 0.45,
            rejectionReturnBps: 12,
            acceptanceHoldBps: 12,
            consolidationBandBps: 15,
        });
    });
});

describe('classifyLevelReaction (F.06)', () => {
    it('classifies mirrored POSSIBLE_BUY_ABSORPTION and POSSIBLE_SELL_ABSORPTION when heavy aggression stalls', () => {
        const buyAbs = classifyLevelReaction({
            executedDeltaBtc: -60,
            priceProgressBps: -2,
            depthAvailable: true,
            possibleReplenishment: true,
        });
        expect(buyAbs.classification).toBe('POSSIBLE_BUY_ABSORPTION');
        expect(buyAbs.replenishmentObserved).toBe(true);
        expect(buyAbs.depthStatus).toBe('AVAILABLE');
        expect(buyAbs.basis).toBe('UNVALIDATED_BASELINE_HEURISTIC');
        expect(buyAbs.probabilitiesHidden).toBe(true);
        expect(buyAbs.probabilities).toBeNull();

        const sellAbs = classifyLevelReaction({
            executedDeltaBtc: 60,
            priceProgressBps: 2,
            depthAvailable: true,
            possibleReplenishment: true,
        });
        expect(sellAbs.classification).toBe('POSSIBLE_SELL_ABSORPTION');
        expect(sellAbs.replenishmentObserved).toBe(true);
        expect(sellAbs.depthStatus).toBe('AVAILABLE');
        expect(sellAbs.probabilitiesHidden).toBe(true);
        expect(sellAbs.probabilities).toBeNull();

        // Sellers aggressively hit bids and price ticks slightly UP against them.
        const buyAbsTickUp = classifyLevelReaction({
            executedDeltaBtc: -40,
            priceProgressBps: 4,
            depthAvailable: false,
        });
        expect(buyAbsTickUp.classification).toBe('POSSIBLE_BUY_ABSORPTION');
        expect(buyAbsTickUp.replenishmentObserved).toBe(false);

        // Buyers aggressively lift offers and price ticks slightly DOWN against them.
        const sellAbsTickDown = classifyLevelReaction({
            executedDeltaBtc: 40,
            priceProgressBps: -4,
            depthAvailable: false,
        });
        expect(sellAbsTickDown.classification).toBe('POSSIBLE_SELL_ABSORPTION');
        expect(sellAbsTickDown.replenishmentObserved).toBe(false);
    });

    it('does NOT classify ordinary aggression WITH price progress as absorption', () => {
        const downProgress = classifyLevelReaction({
            executedDeltaBtc: -60,
            priceProgressBps: -25,
            depthAvailable: true,
        });
        expect(downProgress.classification).not.toBe('POSSIBLE_BUY_ABSORPTION');
        expect(downProgress.classification).toBe('NEUTRAL_TWO_SIDED');

        const upProgress = classifyLevelReaction({
            executedDeltaBtc: 60,
            priceProgressBps: 25,
            depthAvailable: true,
        });
        expect(upProgress.classification).not.toBe('POSSIBLE_SELL_ABSORPTION');
        expect(upProgress.classification).toBe('NEUTRAL_TWO_SIDED');
    });

    it('classifies EXHAUSTION on fading participation, NOT merely CVD divergence', () => {
        const cvdOnly = classifyLevelReaction({
            executedDeltaBtc: 10,
            priceProgressBps: 10,
            cvdDivergence: 'BEARISH',
            currentParticipation: 85,
            priorParticipation: 100,
            depthAvailable: false,
        });
        expect(cvdOnly.classification).not.toBe('EXHAUSTION');
        expect(cvdOnly.classification).toBe('NEUTRAL_TWO_SIDED');

        const cvdNoParticipation = classifyLevelReaction({
            executedDeltaBtc: -8,
            priceProgressBps: -12,
            cvdDivergence: 'BULLISH',
            depthAvailable: false,
        });
        expect(cvdNoParticipation.classification).toBe('NEUTRAL_TWO_SIDED');

        const fading = classifyLevelReaction({
            executedDeltaBtc: 8,
            priceProgressBps: 5,
            currentParticipation: 35,
            priorParticipation: 100,
            depthAvailable: false,
        });
        expect(fading.classification).toBe('EXHAUSTION');
        expect(fading.participationFadeRatio).toBeCloseTo(0.35, 8);
    });

    it('distinguishes REJECTION from ACCEPTANCE at a frozen zone', () => {
        const rejection = classifyLevelReaction({
            executedDeltaBtc: 15,
            priceProgressBps: 18,
            zoneLow: 100_000,
            zoneHigh: 100_200,
            currentPrice: 100_080,
            sweepEvent: 'LOW_SWEEP_RECLAIM',
            returnFromExtremeBps: 20,
            depthAvailable: true,
        });
        expect(rejection.classification).toBe('REJECTION');

        const highRejection = classifyLevelReaction({
            executedDeltaBtc: -15,
            priceProgressBps: -16,
            zoneLow: 100_000,
            zoneHigh: 100_200,
            currentPrice: 100_120,
            sweepEvent: 'HIGH_SWEEP_REJECT',
            returnFromExtremeBps: 18,
            depthAvailable: false,
        });
        expect(highRejection.classification).toBe('REJECTION');

        const acceptance = classifyLevelReaction({
            executedDeltaBtc: 45,
            priceProgressBps: 28,
            zoneLow: 100_000,
            zoneHigh: 100_200,
            currentPrice: 100_420,
            holdBeyondEdgeBps: 22,
            acceptanceConfirmed: true,
            failedBreak: false,
            depthAvailable: true,
        });
        expect(acceptance.classification).toBe('ACCEPTANCE');
    });

    it('classifies CONSOLIDATION for balanced two-sided rotation inside band', () => {
        const consolidation = classifyLevelReaction({
            executedDeltaBtc: 6,
            priceProgressBps: 3,
            rangeWidthBps: 11,
            rotationCount: 4,
            depthAvailable: true,
        });
        expect(consolidation.classification).toBe('CONSOLIDATION');
    });

    it('never sets replenishmentObserved: true when depthAvailable is false', () => {
        const res = classifyLevelReaction({
            executedDeltaBtc: -50,
            priceProgressBps: -1,
            depthAvailable: false,
            possibleReplenishment: true,
        });
        expect(res.classification).toBe('POSSIBLE_BUY_ABSORPTION');
        expect(res.depthStatus).toBe('UNAVAILABLE');
        expect(res.replenishmentObserved).toBe(false);
        expect(
            res.rationale.some((line) => line.toLowerCase().includes('suppressed')),
        ).toBe(true);
    });

    it('preserves higherTimeframeContradiction without erasing observed local reaction', () => {
        const contradiction = 'H4 bearish downtrend opposes local buy absorption';
        const res = classifyLevelReaction({
            executedDeltaBtc: -55,
            priceProgressBps: 1,
            depthAvailable: true,
            possibleReplenishment: true,
            higherTimeframeContradiction: contradiction,
        });
        expect(res.classification).toBe('POSSIBLE_BUY_ABSORPTION');
        expect(res.higherTimeframeContradiction).toBe(contradiction);
    });

    it('fails closed to INSUFFICIENT_EVIDENCE when inputs are missing or stale', () => {
        const missingDelta = classifyLevelReaction({
            executedDeltaBtc: null,
            priceProgressBps: 5,
            depthAvailable: false,
            higherTimeframeContradiction: 'H4 range',
        });
        expect(missingDelta.classification).toBe('INSUFFICIENT_EVIDENCE');
        expect(missingDelta.higherTimeframeContradiction).toBe('H4 range');
        expect(missingDelta.replenishmentObserved).toBe(false);

        const missingProgress = classifyLevelReaction({
            executedDeltaBtc: -40,
            priceProgressBps: Number.NaN,
            depthAvailable: false,
        });
        expect(missingProgress.classification).toBe('INSUFFICIENT_EVIDENCE');

        const staleInput = classifyLevelReaction({
            executedDeltaBtc: -40,
            priceProgressBps: -1,
            depthAvailable: true,
            possibleReplenishment: true,
            inputStatus: 'STALE',
        });
        expect(staleInput.classification).toBe('INSUFFICIENT_EVIDENCE');
    });
});
