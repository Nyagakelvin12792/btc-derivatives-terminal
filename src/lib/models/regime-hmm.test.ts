import { describe, expect, it } from 'vitest';
import {
    MARKET_REGIMES,
    REGIME_HMM_FEATURE_VERSION,
    classifyRegimeRuleBaseline,
    filterRegimeHmm,
    interpretLowerBandTouch,
    type BandTouchEvent,
    type RegimeObservation,
} from './regime-hmm';

function makeSeries(): RegimeObservation[] {
    return [
        // Balanced rotation
        {
            timestampMs: 1_000,
            returnBps: 4,
            trendEfficiency: 0.22,
            volatilityRatio: 0.95,
            rangePosition: -0.1,
            orderflowImbalance: 0.05,
            spreadStress: 1.0,
        },
        {
            timestampMs: 2_000,
            returnBps: -6,
            trendEfficiency: 0.2,
            volatilityRatio: 1.02,
            rangePosition: -0.4,
            orderflowImbalance: -0.04,
            spreadStress: 1.0,
        },
        // Compression
        {
            timestampMs: 3_000,
            returnBps: 2,
            trendEfficiency: 0.14,
            volatilityRatio: 0.42,
            rangePosition: 0.0,
            orderflowImbalance: 0.01,
            spreadStress: 0.82,
        },
        {
            timestampMs: 4_000,
            returnBps: -1,
            trendEfficiency: 0.15,
            volatilityRatio: 0.46,
            rangePosition: 0.05,
            orderflowImbalance: -0.02,
            spreadStress: 0.85,
        },
        // Bullish expansion
        {
            timestampMs: 5_000,
            returnBps: 52,
            trendEfficiency: 0.78,
            volatilityRatio: 1.35,
            rangePosition: 0.85,
            orderflowImbalance: 0.58,
            spreadStress: 1.1,
        },
        {
            timestampMs: 6_000,
            returnBps: 60,
            trendEfficiency: 0.82,
            volatilityRatio: 1.4,
            rangePosition: 0.95,
            orderflowImbalance: 0.65,
            spreadStress: 1.15,
        },
        // Bearish expansion
        {
            timestampMs: 7_000,
            returnBps: -58,
            trendEfficiency: 0.75,
            volatilityRatio: 1.45,
            rangePosition: -0.88,
            orderflowImbalance: -0.62,
            spreadStress: 1.25,
        },
        {
            timestampMs: 8_000,
            returnBps: -65,
            trendEfficiency: 0.8,
            volatilityRatio: 1.5,
            rangePosition: -0.96,
            orderflowImbalance: -0.7,
            spreadStress: 1.3,
        },
        // Disorderly shock
        {
            timestampMs: 9_000,
            returnBps: -240,
            trendEfficiency: 0.35,
            volatilityRatio: 3.1,
            rangePosition: -1.0,
            orderflowImbalance: -0.9,
            spreadStress: 3.4,
        },
    ];
}

describe('G.02 regime-hmm', () => {
    it('classifies all 5 regimes cleanly with the transparent rule baseline', () => {
        expect(
            classifyRegimeRuleBaseline({
                returnBps: 3,
                trendEfficiency: 0.25,
                volatilityRatio: 1.0,
                rangePosition: 0,
                orderflowImbalance: 0.0,
            }).regime,
        ).toBe('BALANCED_ROTATION');

        expect(
            classifyRegimeRuleBaseline({
                returnBps: 45,
                trendEfficiency: 0.68,
                volatilityRatio: 1.25,
                rangePosition: 0.9,
                orderflowImbalance: 0.45,
            }).regime,
        ).toBe('BULLISH_EXPANSION');

        expect(
            classifyRegimeRuleBaseline({
                returnBps: -45,
                trendEfficiency: 0.72,
                volatilityRatio: 1.3,
                rangePosition: -0.9,
                orderflowImbalance: -0.45,
            }).regime,
        ).toBe('BEARISH_EXPANSION');

        expect(
            classifyRegimeRuleBaseline({
                returnBps: 4,
                trendEfficiency: 0.2,
                volatilityRatio: 0.5,
                rangePosition: 0.1,
                orderflowImbalance: 0.02,
            }).regime,
        ).toBe('COMPRESSION');

        const disorderly = classifyRegimeRuleBaseline({
            returnBps: -210,
            trendEfficiency: 0.4,
            volatilityRatio: 2.9,
            rangePosition: -1.0,
            orderflowImbalance: -0.8,
            spreadStress: 3.1,
        });
        expect(disorderly.regime).toBe('DISORDERLY');
        expect(disorderly.featureVersion).toBe(REGIME_HMM_FEATURE_VERSION);
        expect(disorderly.deployToLiveTerminal).toBe(false);
        expect(disorderly.decision).toBe('RESEARCH_ONLY_HOLD');
    });

    it('runs strictly causal forward-filtered HMM with normalized posteriors across all 5 regimes', () => {
        const series = makeSeries();
        const result = filterRegimeHmm(series);

        expect(result.featureVersion).toBe('G02-v1');
        expect(result.deployToLiveTerminal).toBe(false);
        expect(result.decision).toBe('RESEARCH_ONLY_HOLD');
        expect(result.causalMode).toBe('FORWARD_FILTER_ONLY');
        expect(result.observationCount).toBe(series.length);
        expect(result.steps.length).toBe(series.length);

        for (const step of result.steps) {
            expect(step.causalGuarantee).toBe('FORWARD_ONLY_NO_LOOKAHEAD');
            expect(step.posteriorSum).toBeCloseTo(1, 12);
            expect(step.entropyBits).toBeGreaterThanOrEqual(0);
            expect(step.entropyBits).toBeLessThanOrEqual(Math.log2(MARKET_REGIMES.length) + 1e-12);
            let sum = 0;
            for (const r of MARKET_REGIMES) {
                sum += step.posteriors[r];
                expect(step.posteriors[r]).toBeGreaterThanOrEqual(0);
                expect(step.posteriors[r]).toBeLessThanOrEqual(1);
            }
            expect(sum).toBeCloseTo(1, 12);
        }

        // Verify filter tracks persistent regimes accurately
        expect(result.steps[1].mapRegime).toBe('BALANCED_ROTATION');
        expect(result.steps[3].mapRegime).toBe('COMPRESSION');
        expect(result.steps[5].mapRegime).toBe('BULLISH_EXPANSION');
        expect(result.steps[7].mapRegime).toBe('BEARISH_EXPANSION');
        expect(result.steps[8].mapRegime).toBe('DISORDERLY');
    });

    it('enforces future-data mutation invariance (byte-identical posteriors for 0..t)', () => {
        const base = makeSeries();
        const splitIndex = 4; // steps 0..4 must remain byte-identical

        const mutatedSevere: RegimeObservation[] = base.map((obs, idx) =>
            idx > splitIndex
                ? {
                      timestampMs: obs.timestampMs,
                      returnBps: 950 * (idx % 2 === 0 ? 1 : -1),
                      trendEfficiency: 0.99,
                      volatilityRatio: 8.5,
                      rangePosition: idx % 2 === 0 ? 1 : -1,
                      orderflowImbalance: idx % 2 === 0 ? 1 : -1,
                      spreadStress: 12.0,
                  }
                : obs,
        );

        const truncated = base.slice(0, splitIndex + 1);

        const resBase = filterRegimeHmm(base);
        const resMutated = filterRegimeHmm(mutatedSevere);
        const resTruncated = filterRegimeHmm(truncated);

        for (let t = 0; t <= splitIndex; t += 1) {
            expect(JSON.stringify(resMutated.steps[t])).toBe(
                JSON.stringify(resBase.steps[t]),
            );
            expect(JSON.stringify(resTruncated.steps[t])).toBe(
                JSON.stringify(resBase.steps[t]),
            );
            for (const regime of MARKET_REGIMES) {
                expect(Object.is(resMutated.steps[t].posteriors[regime], resBase.steps[t].posteriors[regime])).toBe(true);
                expect(Object.is(resTruncated.steps[t].posteriors[regime], resBase.steps[t].posteriors[regime])).toBe(true);
            }
        }
        // Steps after split MUST differ (sanity check that mutation actually mattered)
        expect(JSON.stringify(resMutated.steps[splitIndex + 1])).not.toBe(
            JSON.stringify(resBase.steps[splitIndex + 1]),
        );
    });

    it('interprets an identical lower-band touch differently in BALANCED_ROTATION vs BEARISH_EXPANSION', () => {
        const identicalTouch: BandTouchEvent = {
            priceUsd: 60000,
            lowerBandUsd: 60005,
            midBandUsd: 60800,
            upperBandUsd: 61595,
            touchDirection: 'DOWN_INTO_LOWER',
            returnBps: -35,
            orderflowImbalance: -0.4,
        };

        const balanced = interpretLowerBandTouch('BALANCED_ROTATION', identicalTouch);
        const bearish = interpretLowerBandTouch('BEARISH_EXPANSION', identicalTouch);
        const disorderly = interpretLowerBandTouch('DISORDERLY', identicalTouch);

        expect(balanced.code).toBe('MEAN_REVERSION_WATCH');
        expect(balanced.fadeAllowed).toBe(true);
        expect(balanced.riskBias).toBe('COUNTER_TREND_MEAN_REVERSION');

        expect(bearish.code).toBe('BREAKDOWN_CONTINUATION_RISK');
        expect(bearish.fadeAllowed).toBe(false);
        expect(bearish.riskBias).toBe('WITH_TREND_DOWNSIDE');

        expect(disorderly.code).toBe('STAND_ASIDE_DISORDERLY');
        expect(disorderly.fadeAllowed).toBe(false);

        expect(balanced.code).not.toBe(bearish.code);
        expect(balanced.summary).not.toBe(bearish.summary);
        expect(balanced.distanceToLowerBandBps).toBeCloseTo(
            bearish.distanceToLowerBandBps,
            12,
        );
        expect(balanced.deployToLiveTerminal).toBe(false);
        expect(bearish.deployToLiveTerminal).toBe(false);
    });

    it('handles empty sequence and validates transition matrix stochasticity', () => {
        const empty = filterRegimeHmm([]);
        expect(empty.observationCount).toBe(0);
        expect(empty.finalPosteriors).toBeNull();
        expect(empty.dataGaps.length).toBeGreaterThan(0);
        expect(empty.deployToLiveTerminal).toBe(false);

        expect(() =>
            filterRegimeHmm(makeSeries().slice(0, 1), {
                initialProbs: {
                    BALANCED_ROTATION: 0.5,
                    BULLISH_EXPANSION: 0.5,
                    BEARISH_EXPANSION: 0.5,
                    COMPRESSION: 0,
                    DISORDERLY: 0,
                },
            }),
        ).toThrow(/sum to 1/i);
    });
});
