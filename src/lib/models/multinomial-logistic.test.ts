import { describe, expect, it } from 'vitest';
import {
    MULTINOMIAL_CLASSES,
    MULTINOMIAL_LOGISTIC_FEATURE_VERSION,
    evaluateCalibrationBrier,
    fitMultinomialLogistic,
    predictMultinomialProbs,
    type MultinomialSample,
} from './multinomial-logistic';

/** Deterministic linear congruential generator (no Math.random). */
function makeRng(seed: number): () => number {
    let state = seed >>> 0;
    return () => {
        state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
        return state / 0x1_0000_0000;
    };
}

function makeSeparableDataset(
    countPerClass: {
        REVERSAL: number;
        BREAKOUT_CONTINUATION: number;
        CONSOLIDATION: number;
    },
    options: { startId: number; startMs: number; seed: number },
): MultinomialSample[] {
    const rand = makeRng(options.seed);
    const noise = () => (rand() - 0.5) * 0.9;
    const rows: MultinomialSample[] = [];
    let idx = 0;

    const pushClass = (
        label: 'REVERSAL' | 'BREAKOUT_CONTINUATION' | 'CONSOLIDATION',
        count: number,
        center: [number, number],
    ) => {
        for (let i = 0; i < count; i += 1) {
            const tStart = options.startMs + idx * 60_000;
            rows.push({
                id: `s-${options.startId + idx}`,
                labelStartMs: tStart,
                labelEndMs: tStart + 30_000,
                features: [center[0] + noise(), center[1] + noise()],
                label,
            });
            idx += 1;
        }
    };

    pushClass('REVERSAL', countPerClass.REVERSAL, [-2.2, 2.0]);
    pushClass('BREAKOUT_CONTINUATION', countPerClass.BREAKOUT_CONTINUATION, [2.2, 1.8]);
    pushClass('CONSOLIDATION', countPerClass.CONSOLIDATION, [0.0, -2.2]);

    return rows;
}

describe('G.03 multinomial-logistic', () => {
    it('strictly excludes UNRESOLVED_TIMEOUT and EXCLUDED_GAP rows and guarantees probabilities sum to 1', () => {
        const train = [
            ...makeSeparableDataset(
                { REVERSAL: 30, BREAKOUT_CONTINUATION: 30, CONSOLIDATION: 30 },
                { startId: 1, startMs: 1_000_000, seed: 42 },
            ),
            {
                id: 'timeout-1',
                features: [99, 99],
                label: 'UNRESOLVED_TIMEOUT' as const,
            },
            {
                id: 'gap-1',
                features: [-99, -99],
                label: 'EXCLUDED_GAP' as const,
            },
        ];

        const model = fitMultinomialLogistic(train, {
            l2Lambda: 0.2,
            minSamples: 60,
        });

        expect(model.featureVersion).toBe(MULTINOMIAL_LOGISTIC_FEATURE_VERSION);
        expect(model.deployToLiveTerminal).toBe(false);
        expect(model.decision).toBe('RESEARCH_ONLY_HOLD');
        expect(model.displayAllowed).toBe(false);
        expect(model.probabilitiesHidden).toBe(true);
        expect(model.sampleCount).toBe(90);
        expect(model.excludedUnresolvedCount).toBe(1);
        expect(model.excludedGapCount).toBe(1);
        expect(model.converged).toBe(true);

        const predRev = predictMultinomialProbs(model, [-2.2, 2.0]);
        const predBrk = predictMultinomialProbs(model, [2.2, 1.8]);
        const predCon = predictMultinomialProbs(model, [0.0, -2.2]);

        expect(predRev.predictedClass).toBe('REVERSAL');
        expect(predBrk.predictedClass).toBe('BREAKOUT_CONTINUATION');
        expect(predCon.predictedClass).toBe('CONSOLIDATION');

        for (const pred of [predRev, predBrk, predCon]) {
            const sum = MULTINOMIAL_CLASSES.reduce(
                (acc, c) => acc + pred.probabilities[c],
                0,
            );
            expect(Math.abs(sum - 1)).toBeLessThan(1e-9);
            expect(Math.abs(pred.probabilitySum - 1)).toBeLessThan(1e-9);
            expect(pred.deployToLiveTerminal).toBe(false);
            expect(pred.decision).toBe('RESEARCH_ONLY_HOLD');
            expect(pred.probabilitiesHidden).toBe(true); // no calibration gate passed
        }
    });

    it('supports inverse-frequency class-imbalance weighting', () => {
        const imbalanced = makeSeparableDataset(
            { REVERSAL: 12, BREAKOUT_CONTINUATION: 72, CONSOLIDATION: 12 },
            { startId: 100, startMs: 1_000_000, seed: 7 },
        );

        const unweighted = fitMultinomialLogistic(imbalanced, {
            l2Lambda: 0.5,
            classWeightMode: 'NONE',
        });
        const weighted = fitMultinomialLogistic(imbalanced, {
            l2Lambda: 0.5,
            classWeightMode: 'INVERSE_FREQUENCY',
        });

        expect(unweighted.classWeights.REVERSAL).toBe(1);
        expect(unweighted.classWeights.BREAKOUT_CONTINUATION).toBe(1);

        // N = 96, K = 3 -> rare weight = 96 / (3 * 12) = 8/3, majority weight = 96 / (3 * 72) = 4/9
        expect(weighted.classWeights.REVERSAL).toBeCloseTo(96 / 36, 12);
        expect(weighted.classWeights.CONSOLIDATION).toBeCloseTo(96 / 36, 12);
        expect(weighted.classWeights.BREAKOUT_CONTINUATION).toBeCloseTo(96 / 216, 12);

        // Minority class probability at boundary point increases under inverse-frequency weighting
        const boundary = [-0.6, 1.9];
        const pUnweighted = predictMultinomialProbs(unweighted, boundary).probabilities.REVERSAL;
        const pWeighted = predictMultinomialProbs(weighted, boundary).probabilities.REVERSAL;
        expect(pWeighted).toBeGreaterThan(pUnweighted);
    });

    it('computes multi-class Brier score, reliability bins, and passes calibration gate on clean OOS split', () => {
        const train = makeSeparableDataset(
            { REVERSAL: 30, BREAKOUT_CONTINUATION: 30, CONSOLIDATION: 30 },
            { startId: 1, startMs: 1_000_000, seed: 101 },
        );
        const evalData = [
            ...makeSeparableDataset(
                { REVERSAL: 25, BREAKOUT_CONTINUATION: 25, CONSOLIDATION: 25 },
                { startId: 500, startMs: 20_000_000, seed: 202 },
            ),
            {
                id: 'eval-timeout',
                labelStartMs: 40_000_000,
                labelEndMs: 40_030_000,
                features: [0, 0],
                label: 'UNRESOLVED_TIMEOUT' as const,
            },
        ];

        const model = fitMultinomialLogistic(train, {
            l2Lambda: 0.02,
            minSamples: 60,
            evalWindowStartMs: 20_000_000,
        });
        const evalResult = evaluateCalibrationBrier(model, evalData, {
            binCount: 10,
            minSamples: 60,
            maxBrierScore: 0.5,
            maxEce: 0.15,
        });

        expect(evalResult.featureVersion).toBe('G03-v1');
        expect(evalResult.deployToLiveTerminal).toBe(false);
        expect(evalResult.decision).toBe('RESEARCH_ONLY_HOLD');
        expect(evalResult.sampleCount).toBe(75);
        expect(evalResult.excludedUnresolvedCount).toBe(1);
        expect(evalResult.leakageDetected).toBe(false);
        expect(evalResult.maxProbabilitySumError).toBeLessThan(1e-9);
        expect(evalResult.brierScore).toBeLessThan(evalResult.uniformBaselineBrier);
        expect(evalResult.brierScore).toBeLessThan(evalResult.trainPriorBaselineBrier);
        expect(evalResult.brierSkillScore).toBeGreaterThan(0.5);
        expect(evalResult.accuracy).toBeGreaterThan(0.95);
        expect(evalResult.topClassBins.length).toBe(10);
        expect(evalResult.perClassBins.REVERSAL.length).toBe(10);
        expect(evalResult.displayAllowed).toBe(true);
        expect(evalResult.probabilitiesHidden).toBe(false);
    });

    it('hides probabilities when sampleCount < minSamples or calibration fails threshold', () => {
        const smallTrain = makeSeparableDataset(
            { REVERSAL: 10, BREAKOUT_CONTINUATION: 10, CONSOLIDATION: 10 },
            { startId: 1, startMs: 1_000_000, seed: 303 },
        );
        const smallModel = fitMultinomialLogistic(smallTrain, {
            l2Lambda: 1.0,
            minSamples: 60,
        });
        expect(smallModel.sufficientSamples).toBe(false);

        const smallEval = evaluateCalibrationBrier(
            smallModel,
            makeSeparableDataset(
                { REVERSAL: 10, BREAKOUT_CONTINUATION: 10, CONSOLIDATION: 10 },
                { startId: 200, startMs: 50_000_000, seed: 404 },
            ),
            { minSamples: 60 },
        );
        expect(smallEval.displayAllowed).toBe(false);
        expect(smallEval.probabilitiesHidden).toBe(true);
        expect(smallEval.decision).toBe('RESEARCH_ONLY_HOLD');
        expect(smallEval.deployToLiveTerminal).toBe(false);
        expect(smallEval.gateReasons.length).toBeGreaterThan(0);

        const predBlocked = predictMultinomialProbs(smallModel, [-2.2, 2.0], smallEval);
        expect(predBlocked.displayAllowed).toBe(false);
        expect(predBlocked.probabilitiesHidden).toBe(true);
        expect(predBlocked.decision).toBe('RESEARCH_ONLY_HOLD');

        // Fail calibration threshold even with >= minSamples
        const noisyEvalData = makeSeparableDataset(
            { REVERSAL: 25, BREAKOUT_CONTINUATION: 25, CONSOLIDATION: 25 },
            { startId: 900, startMs: 80_000_000, seed: 505 },
        ).map((row) => ({
            ...row,
            label:
                row.label === 'REVERSAL'
                    ? ('BREAKOUT_CONTINUATION' as const)
                    : row.label === 'BREAKOUT_CONTINUATION'
                      ? ('CONSOLIDATION' as const)
                      : ('REVERSAL' as const),
        }));
        const goodTrain = makeSeparableDataset(
            { REVERSAL: 30, BREAKOUT_CONTINUATION: 30, CONSOLIDATION: 30 },
            { startId: 1, startMs: 1_000_000, seed: 606 },
        );
        const goodModel = fitMultinomialLogistic(goodTrain, { minSamples: 60 });
        const failedCal = evaluateCalibrationBrier(goodModel, noisyEvalData, {
            minSamples: 60,
            maxBrierScore: 0.6,
            maxEce: 0.15,
        });
        expect(failedCal.sampleCount).toBe(75);
        expect(failedCal.brierScore).toBeGreaterThan(0.6);
        expect(failedCal.displayAllowed).toBe(false);
        expect(failedCal.probabilitiesHidden).toBe(true);
        expect(failedCal.decision).toBe('RESEARCH_ONLY_HOLD');
    });

    it('detects and blocks train/eval leakage by sample ID and timestamp overlap', () => {
        const train = makeSeparableDataset(
            { REVERSAL: 25, BREAKOUT_CONTINUATION: 25, CONSOLIDATION: 25 },
            { startId: 1, startMs: 1_000_000, seed: 707 },
        );

        expect(() =>
            fitMultinomialLogistic(train, {
                evalWindowStartMs: 2_000_000,
            }),
        ).toThrow(/leakage/i);

        const model = fitMultinomialLogistic(train, { minSamples: 60 });
        const leakedEval = evaluateCalibrationBrier(model, train, { minSamples: 60 });
        expect(leakedEval.leakageDetected).toBe(true);
        expect(leakedEval.overlappingSampleIds.length).toBe(75);
        expect(leakedEval.displayAllowed).toBe(false);
        expect(leakedEval.probabilitiesHidden).toBe(true);
        expect(leakedEval.decision).toBe('RESEARCH_ONLY_HOLD');
    });
});
