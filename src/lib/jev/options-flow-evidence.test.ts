import { describe, expect, it } from 'vitest';
import {
    OI_DELAY_NOTICE,
    SKEW_SIGN_LABEL,
    evaluateExecutionEvidence,
    evaluateJevOptionsEvidence,
    type RawExecutionEvidenceInput,
} from './options-flow-evidence';

const NOW = 1_760_000_000_000;
const FRESH = NOW - 15_000;
const PRIOR = NOW - 60_000;
const STALE = NOW - 180_000;
const FUTURE = NOW + 5_000;

describe('evaluateJevOptionsEvidence (F.04)', () => {
    it('computes full fresh options evidence with explicit epistemic invariants', () => {
        const result = evaluateJevOptionsEvidence(
            {
                spot: { value: 100_500, observedAtMs: FRESH, sourceId: 'binance' },
                zoneLow: 99_800,
                zoneHigh: 100_000,
                expiryMs: NOW + 7 * 86_400_000,
                currentLeaderStrike: { value: 105_000, observedAtMs: FRESH, sourceId: 'deribit' },
                previousLeaderStrike: { value: 100_000, observedAtMs: PRIOR, sourceId: 'deribit' },
                leaderWallMagnitude: { value: 1_000, observedAtMs: FRESH, sourceId: 'deribit' },
                runnerWallMagnitude: { value: 400, observedAtMs: FRESH, sourceId: 'deribit' },
                netGexUsd: { value: 25_000_000, observedAtMs: FRESH, sourceId: 'deribit' },
                atmIvPct: { value: 58, observedAtMs: FRESH, sourceId: 'deribit' },
                priorAtmIvPct: { value: 55, observedAtMs: PRIOR, sourceId: 'deribit' },
                matchedRvPct: { value: 50, observedAtMs: FRESH, sourceId: 'binance' },
                ivMaturityDays: 7,
                rvHorizonDays: 7.2,
                callIvPct: { value: 62, observedAtMs: FRESH, sourceId: 'deribit' },
                putIvPct: { value: 57, observedAtMs: FRESH, sourceId: 'deribit' },
                realizedMoveUsd: { value: -1_500, observedAtMs: FRESH, sourceId: 'binance' },
                expectedMoveUsd: { value: 3_000, observedAtMs: FRESH, sourceId: 'deribit' },
                signedPremiumDriftUsd: { value: -200_000, observedAtMs: FRESH, sourceId: 'deribit' },
                priorSignedPremiumDriftUsd: { value: -500_000, observedAtMs: PRIOR, sourceId: 'deribit' },
                localFlowBias: 'BULLISH',
            },
            NOW,
        );

        expect(result.status).toBe('OBSERVED');
        expect(result.staleFields).toEqual([]);
        expect(result.distanceUsd).toBe(500);
        expect(result.distanceBps).toBeCloseTo((500 / 100_500) * 10_000, 6);
        expect(result.direction).toBe('ABOVE');
        expect(result.dteDays).toBeCloseTo(7, 8);
        expect(result.wallCompetitionRatio).toBeCloseTo(0.4, 8);
        expect(result.wallCompetitionBand).toBe('DOMINANT');
        expect(result.migrationState).toBe('SHIFTING_HIGHER');
        expect(result.gammaRegime).toBe('ESTIMATED_POSITIVE');
        expect(result.atmIvPct).toBe(58);
        expect(result.matchedRvPct).toBe(50);
        expect(result.maturityMismatch).toBe(false);
        expect(result.ivMinusRvPts).toBe(8);
        expect(result.skewCallMinusPutPts).toBe(5);
        expect(result.skewSignLabel).toBe(SKEW_SIGN_LABEL);
        expect(result.skewSignLabel).toBe('CALL_MINUS_PUT_PTS');
        expect(result.ivChangePts).toBe(3);
        expect(result.expectedMoveConsumptionPct).toBe(50);
        expect(result.signedPremiumDriftUsd).toBe(-200_000);
        // Negative total drift can still have a positive causal drift change.
        expect(result.driftChangeUsd).toBe(300_000);
        expect(result.driftFlowAlignment).toBe('SUPPORTING');
        expect(result.driftAlignmentBasis).toBe('DRIFT_CHANGE');
        expect(result.premiumEqualsUnderlyingDelta).toBe(false);
        expect(result.oiDelayNotice).toBe(OI_DELAY_NOTICE);
        expect(result.oiDelayNotice).toBe('Deribit public OI delayed ~8h; inventory unverified');
        expect(result.probabilitiesHidden).toBe(true);
        expect(result.probabilities).toBeNull();
    });

    it('handles BELOW and AT_ZONE directions cleanly', () => {
        const below = evaluateJevOptionsEvidence(
            {
                spot: { value: 99_500, observedAtMs: FRESH },
                zoneLow: 100_000,
                zoneHigh: 100_200,
            },
            NOW,
        );
        expect(below.direction).toBe('BELOW');
        expect(below.distanceUsd).toBe(-500);
        expect(below.distanceBps).toBeCloseTo((-500 / 99_500) * 10_000, 6);

        const atZone = evaluateJevOptionsEvidence(
            {
                spot: { value: 100_100, observedAtMs: FRESH },
                zoneLow: 100_000,
                zoneHigh: 100_200,
            },
            NOW,
        );
        expect(atZone.direction).toBe('AT_ZONE');
        expect(atZone.distanceUsd).toBe(0);
        expect(atZone.distanceBps).toBe(0);
    });

    it('flags maturityMismatch and nulls ivMinusRvPts when horizons exceed tolerance', () => {
        const mismatched = evaluateJevOptionsEvidence(
            {
                atmIvPct: { value: 60, observedAtMs: FRESH },
                matchedRvPct: { value: 50, observedAtMs: FRESH },
                ivMaturityDays: 7,
                rvHorizonDays: 8,
            },
            NOW,
        );
        expect(mismatched.maturityMismatch).toBe(true);
        expect(mismatched.ivMinusRvPts).toBeNull();
        expect(mismatched.fieldStatuses.ivMinusRvPts).toBe('UNAVAILABLE');
        expect(mismatched.atmIvPct).toBe(60);
        expect(mismatched.matchedRvPct).toBe(50);

        const withinCustomTol = evaluateJevOptionsEvidence(
            {
                atmIvPct: { value: 60, observedAtMs: FRESH },
                matchedRvPct: { value: 50, observedAtMs: FRESH },
                ivMaturityDays: 7,
                rvHorizonDays: 8,
                maturityMismatchToleranceDays: 1.5,
            },
            NOW,
        );
        expect(withinCustomTol.maturityMismatch).toBe(false);
        expect(withinCustomTol.ivMinusRvPts).toBe(10);
    });

    it('marks stale observations strictly as STALE and never emits stale values as current', () => {
        const result = evaluateJevOptionsEvidence(
            {
                spot: { value: 100_000, observedAtMs: STALE, sourceId: 'binance' },
                levelPrice: 100_000,
                expiryMs: NOW - 1_000,
                netGexUsd: { value: -15_000_000, observedAtMs: STALE, sourceId: 'deribit' },
                atmIvPct: { value: 55, observedAtMs: STALE, sourceId: 'deribit' },
                matchedRvPct: { value: 50, observedAtMs: FRESH, sourceId: 'binance' },
                ivMaturityDays: 7,
                rvHorizonDays: 7,
                skewCallMinusPutPts: { value: -4, observedAtMs: STALE, sourceId: 'deribit' },
                signedPremiumDriftUsd: { value: 100_000, observedAtMs: STALE, sourceId: 'deribit' },
                leaderWallMagnitude: { value: 500, observedAtMs: STALE, sourceId: 'deribit' },
                runnerWallMagnitude: { value: 450, observedAtMs: FRESH, sourceId: 'deribit' },
                currentLeaderStrike: { value: 100_000, observedAtMs: STALE, sourceId: 'deribit' },
                localFlowBias: 'BULLISH',
            },
            NOW,
        );

        expect(result.status).toBe('STALE');
        expect(result.distanceUsd).toBeNull();
        expect(result.direction).toBeNull();
        expect(result.dteDays).toBeNull();
        expect(result.gammaRegime).toBe('UNAVAILABLE');
        expect(result.atmIvPct).toBeNull();
        expect(result.ivMinusRvPts).toBeNull();
        expect(result.skewCallMinusPutPts).toBeNull();
        expect(result.signedPremiumDriftUsd).toBeNull();
        expect(result.driftChangeUsd).toBeNull();
        expect(result.driftFlowAlignment).toBe('UNAVAILABLE');
        expect(result.wallCompetitionRatio).toBeNull();
        expect(result.wallCompetitionBand).toBe('UNAVAILABLE');
        expect(result.migrationState).toBe('UNAVAILABLE');
        expect(result.fieldStatuses.distance).toBe('STALE');
        expect(result.fieldStatuses.dteDays).toBe('STALE');
        expect(result.fieldStatuses.gammaRegime).toBe('STALE');
        expect(result.fieldStatuses.atmIvPct).toBe('STALE');
        expect(result.fieldStatuses.ivMinusRvPts).toBe('STALE');
        expect(result.fieldStatuses.skewCallMinusPutPts).toBe('STALE');
        expect(result.fieldStatuses.signedPremiumDriftUsd).toBe('STALE');
        expect(result.fieldStatuses.wallCompetition).toBe('STALE');
        expect(result.fieldStatuses.migrationState).toBe('STALE');
    });

    it('rejects future timestamps and non-causal prior baselines', () => {
        const result = evaluateJevOptionsEvidence(
            {
                spot: { value: 100_000, observedAtMs: FUTURE },
                levelPrice: 99_000,
                atmIvPct: { value: 55, observedAtMs: PRIOR },
                priorAtmIvPct: { value: 52, observedAtMs: FRESH }, // newer than current!
                signedPremiumDriftUsd: { value: 50_000, observedAtMs: PRIOR },
                priorSignedPremiumDriftUsd: { value: 10_000, observedAtMs: FRESH }, // newer than current!
                localFlowBias: 'BEARISH',
            },
            NOW,
        );

        expect(result.distanceUsd).toBeNull();
        expect(result.fieldStatuses.distance).toBe('UNAVAILABLE');
        expect(result.ivChangePts).toBeNull();
        expect(result.driftChangeUsd).toBeNull();
        expect(result.driftFlowAlignment).toBe('CONTRADICTING');
        expect(result.driftAlignmentBasis).toBe('SIGNED_DRIFT');
    });

    it('classifies wall competition bands and contested/shifting-lower migration states', () => {
        const tie = evaluateJevOptionsEvidence(
            {
                leaderWallMagnitude: { value: 100, observedAtMs: FRESH },
                runnerWallMagnitude: { value: 100, observedAtMs: FRESH },
                currentLeaderStrike: { value: 100_000, observedAtMs: FRESH },
                previousLeaderStrike: { value: 100_000, observedAtMs: PRIOR },
            },
            NOW,
        );
        expect(tie.wallCompetitionBand).toBe('TIE');
        expect(tie.wallCompetitionRatio).toBe(1);
        expect(tie.migrationState).toBe('CONTESTED');

        const lower = evaluateJevOptionsEvidence(
            {
                leaderWallMagnitude: { value: 100, observedAtMs: FRESH },
                runnerWallMagnitude: { value: 60, observedAtMs: FRESH },
                currentLeaderStrike: { value: 95_000, observedAtMs: FRESH },
                previousLeaderStrike: { value: 100_000, observedAtMs: PRIOR },
            },
            NOW,
        );
        expect(lower.wallCompetitionBand).toBe('MEANINGFUL');
        expect(lower.migrationState).toBe('SHIFTING_LOWER');

        const single = evaluateJevOptionsEvidence(
            {
                leaderWallMagnitude: { value: 100, observedAtMs: FRESH },
                currentLeaderStrike: { value: 100_000, observedAtMs: FRESH },
                previousLeaderStrike: { value: 100_000, observedAtMs: PRIOR },
            },
            NOW,
        );
        expect(single.wallCompetitionBand).toBe('SINGLE_STRIKE');
        expect(single.migrationState).toBe('STABLE');

        const negativeGamma = evaluateJevOptionsEvidence(
            {
                netGexUsd: { value: -10_000_000, observedAtMs: FRESH },
                gammaNeutralBandUsd: 1_000_000,
            },
            NOW,
        );
        expect(negativeGamma.gammaRegime).toBe('ESTIMATED_NEGATIVE');

        const neutralGamma = evaluateJevOptionsEvidence(
            {
                netGexUsd: { value: 500_000, observedAtMs: FRESH },
                gammaNeutralBandUsd: 1_000_000,
            },
            NOW,
        );
        expect(neutralGamma.gammaRegime).toBe('NEUTRAL');

        const inverted = evaluateJevOptionsEvidence(
            {
                leaderWallMagnitude: { value: 50, observedAtMs: FRESH },
                runnerWallMagnitude: { value: 80, observedAtMs: FRESH },
            },
            NOW,
        );
        expect(inverted.wallCompetitionBand).toBe('UNAVAILABLE');
        expect(inverted.wallCompetitionRatio).toBeNull();
    });
});

describe('evaluateExecutionEvidence (F.05)', () => {
    function buildAllFresh(): RawExecutionEvidenceInput {
        return {
            executedDeltaBtc: { value: -35.5, observedAtMs: FRESH, sourceId: 'binance-aggtrade' },
            cvdBtc: { value: -410, observedAtMs: FRESH, sourceId: 'binance-aggtrade' },
            cvdDivergence: { value: 'BULLISH', observedAtMs: FRESH, sourceId: 'flow-engine' },
            orderBookImbalance: { value: 0.32, observedAtMs: FRESH, sourceId: 'binance-depth' },
            tapeSpeedTradesPerMin: { value: 185, observedAtMs: FRESH, sourceId: 'binance-aggtrade' },
            priceImpactBpsPerBtc: { value: 0.08, observedAtMs: FRESH, sourceId: 'flow-engine' },
            depthPersistenceScore: { value: 0.78, observedAtMs: FRESH, sourceId: 'binance-depth' },
            possibleReplenishment: { value: true, observedAtMs: FRESH, sourceId: 'binance-depth' },
            swingsSummary: { value: 'HL after range sweep', observedAtMs: FRESH, sourceId: 'structure' },
            sweepEvent: { value: 'LOW_SWEEP_RECLAIM', observedAtMs: FRESH, sourceId: 'structure' },
            failedBreak: { value: true, observedAtMs: FRESH, sourceId: 'structure' },
            retestStatus: { value: 'HELD', observedAtMs: FRESH, sourceId: 'structure' },
            tdiDivergence: { value: 'BULLISH', observedAtMs: FRESH, sourceId: 'indicators' },
            momentumShift: { value: 'BULLISH', observedAtMs: FRESH, sourceId: 'indicators' },
            session: { value: 'NY', observedAtMs: FRESH, sourceId: 'clock' },
            expiryProximityHours: { value: 6.5, observedAtMs: FRESH, sourceId: 'deribit' },
            timeAtLevelSec: { value: 420, observedAtMs: FRESH, sourceId: 'structure' },
        };
    }

    it('wraps all 17 execution metrics cleanly when fresh and valid', () => {
        const res = evaluateExecutionEvidence(buildAllFresh(), NOW);
        expect(res.observedCount).toBe(17);
        expect(res.staleCount).toBe(0);
        expect(res.unavailableCount).toBe(0);
        expect(res.allObserved).toBe(true);
        expect(res.probabilitiesHidden).toBe(true);
        expect(res.probabilities).toBeNull();

        expect(res.executedDeltaBtc).toEqual({
            value: -35.5,
            observedAtMs: FRESH,
            status: 'OBSERVED',
            sourceId: 'binance-aggtrade',
        });
        expect(res.session.value).toBe('NY');
        expect(res.retestStatus.value).toBe('HELD');
        expect(res.sweepEvent.value).toBe('LOW_SWEEP_RECLAIM');
        expect(res.possibleReplenishment.value).toBe(true);
        expect(res.timeAtLevelSec.value).toBe(420);
    });

    it('marks expired timestamps as STALE and future timestamps as UNAVAILABLE with null values', () => {
        const raw = buildAllFresh();
        const res = evaluateExecutionEvidence(
            {
                ...raw,
                executedDeltaBtc: { value: -50, observedAtMs: STALE, sourceId: 'binance-aggtrade' },
                cvdBtc: { value: -300, observedAtMs: FUTURE, sourceId: 'binance-aggtrade' },
                orderBookImbalance: { value: 2.5, observedAtMs: FRESH, sourceId: 'binance-depth' }, // out of [-1, 1]
                depthPersistenceScore: { value: -0.2, observedAtMs: FRESH, sourceId: 'binance-depth' }, // out of [0, 1]
                tapeSpeedTradesPerMin: { value: -10, observedAtMs: FRESH, sourceId: 'binance-aggtrade' }, // negative
            },
            NOW,
        );

        expect(res.executedDeltaBtc).toEqual({
            value: null,
            observedAtMs: STALE,
            status: 'STALE',
            sourceId: 'binance-aggtrade',
        });
        expect(res.cvdBtc).toEqual({
            value: null,
            observedAtMs: FUTURE,
            status: 'UNAVAILABLE',
            sourceId: 'binance-aggtrade',
        });
        expect(res.orderBookImbalance.status).toBe('UNAVAILABLE');
        expect(res.orderBookImbalance.value).toBeNull();
        expect(res.depthPersistenceScore.status).toBe('UNAVAILABLE');
        expect(res.depthPersistenceScore.value).toBeNull();
        expect(res.tapeSpeedTradesPerMin.status).toBe('UNAVAILABLE');
        expect(res.tapeSpeedTradesPerMin.value).toBeNull();
        expect(res.staleCount).toBe(1);
        expect(res.unavailableCount).toBe(4);
        expect(res.observedCount).toBe(12);
        expect(res.allObserved).toBe(false);
    });

    it('fails closed on missing metrics and when depthAvailable is false', () => {
        const res = evaluateExecutionEvidence(
            {
                orderBookImbalance: { value: 0.4, observedAtMs: FRESH, sourceId: 'binance-depth' },
                depthPersistenceScore: { value: 0.9, observedAtMs: FRESH, sourceId: 'binance-depth' },
                possibleReplenishment: { value: true, observedAtMs: FRESH, sourceId: 'binance-depth' },
                depthAvailable: false,
            },
            NOW,
        );

        expect(res.orderBookImbalance.status).toBe('UNAVAILABLE');
        expect(res.orderBookImbalance.value).toBeNull();
        expect(res.depthPersistenceScore.status).toBe('UNAVAILABLE');
        expect(res.depthPersistenceScore.value).toBeNull();
        expect(res.possibleReplenishment.status).toBe('UNAVAILABLE');
        expect(res.possibleReplenishment.value).toBeNull();
        expect(res.swingsSummary).toEqual({
            value: null,
            observedAtMs: null,
            status: 'UNAVAILABLE',
            sourceId: 'UNKNOWN',
        });
        expect(res.unavailableCount).toBe(17);
    });
});
