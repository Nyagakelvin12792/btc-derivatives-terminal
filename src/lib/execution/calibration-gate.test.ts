import { describe, expect, it } from 'vitest';
import {
    CALIBRATION_GATE_VERSION,
    ILLUSTRATIVE_FIXTURE_LABEL,
    UNRESOLVED_POLICY,
    buildOutcomePanelModel,
    computeExpectedCalibrationError,
    computeWilson95Interval,
    evaluateCalibrationGate,
    type CalibrationGateInput,
    type ReliabilityBin,
} from './calibration-gate';

function makeValidBins(): ReliabilityBin[] {
    return [
        { predictedMean: 0.3, observedFrequency: 0.32, count: 50, successes: 16 },
        { predictedMean: 0.5, observedFrequency: 0.48, count: 50, successes: 24 },
        { predictedMean: 0.7, observedFrequency: 0.69, count: 100, successes: 69 },
    ];
}

function makePassingInput(overrides: Partial<CalibrationGateInput> = {}): CalibrationGateInput {
    return {
        source: 'HOLDOUT_CALIBRATED_MODEL',
        hasUntouchedHoldoutTest: true,
        sampleSize: 200,
        minSampleSize: 100,
        brierScore: 0.19,
        baselineBrierScore: 0.25,
        reliabilityBins: makeValidBins(),
        maxEce: 0.08,
        maxCiWidth: 0.25,
        calibrationPeriodLabel: '2025-01-01 to 2025-06-30',
        horizonLabel: '4H reaction window',
        ...overrides,
    };
}

describe('H.01 calibration-gate', () => {
    it('exports the exact H01 version constant', () => {
        expect(CALIBRATION_GATE_VERSION).toBe('H01-CALIBRATION-GATE-v1');
    });

    describe('computeWilson95Interval', () => {
        it('matches the analytical Wilson 95% score interval for 70/100', () => {
            const ci = computeWilson95Interval(70, 100);
            expect(ci).not.toBeNull();
            expect(ci!.observedRate).toBeCloseTo(0.7, 10);
            // Reference Wilson 95% CI for 70/100: [0.604166..., 0.781082...]
            expect(ci!.lower).toBeCloseTo(0.604166, 4);
            expect(ci!.upper).toBeCloseTo(0.781082, 4);
            expect(ci!.width).toBeCloseTo(ci!.upper - ci!.lower, 12);
            expect(ci!.sampleSize).toBe(100);
            expect(ci!.successes).toBe(70);
        });

        it('bounds extreme proportions cleanly inside [0, 1]', () => {
            const zero = computeWilson95Interval(0, 10);
            expect(zero).not.toBeNull();
            expect(zero!.lower).toBe(0);
            expect(zero!.upper).toBeGreaterThan(0);
            expect(zero!.upper).toBeLessThan(1);

            const full = computeWilson95Interval(10, 10);
            expect(full).not.toBeNull();
            expect(full!.upper).toBe(1);
            expect(full!.lower).toBeGreaterThan(0);
            expect(full!.lower).toBeLessThan(1);
        });

        it('rejects NaN, Infinity, negative, fractional, and out-of-bounds inputs', () => {
            expect(computeWilson95Interval(Number.NaN, 100)).toBeNull();
            expect(computeWilson95Interval(70, Number.POSITIVE_INFINITY)).toBeNull();
            expect(computeWilson95Interval(-1, 100)).toBeNull();
            expect(computeWilson95Interval(101, 100)).toBeNull();
            expect(computeWilson95Interval(0, 0)).toBeNull();
            expect(computeWilson95Interval(10.5, 100)).toBeNull();
            expect(computeWilson95Interval(10, 100.2)).toBeNull();
        });
    });

    describe('computeExpectedCalibrationError', () => {
        it('computes weighted ECE accurately', () => {
            const evalResult = computeExpectedCalibrationError(makeValidBins());
            // (50*0.02 + 50*0.02 + 100*0.01) / 200 = 3 / 200 = 0.015
            expect(evalResult.valid).toBe(true);
            expect(evalResult.totalCount).toBe(200);
            expect(evalResult.ece).toBeCloseTo(0.015, 10);
        });

        it('rejects empty, malformed, mismatched successes, and non-finite bins', () => {
            expect(computeExpectedCalibrationError([]).valid).toBe(false);
            expect(computeExpectedCalibrationError(null).valid).toBe(false);
            expect(
                computeExpectedCalibrationError([
                    { predictedMean: Number.NaN, observedFrequency: 0.5, count: 10 },
                ]).valid,
            ).toBe(false);
            expect(
                computeExpectedCalibrationError([
                    { predictedMean: 1.2, observedFrequency: 0.5, count: 10 },
                ]).valid,
            ).toBe(false);
            expect(
                computeExpectedCalibrationError([
                    { predictedMean: 0.7, observedFrequency: 0.7, count: 100, successes: 50 },
                ]).valid,
            ).toBe(false);
        });
    });

    describe('evaluateCalibrationGate', () => {
        it('allows calibrated probabilities only when every single gate passes', () => {
            const result = evaluateCalibrationGate(makePassingInput());
            expect(result.version).toBe(CALIBRATION_GATE_VERSION);
            expect(result.allowed).toBe(true);
            expect(result.status).toBe('CALIBRATED_ALLOWED');
            expect(result.probabilitiesAllowed).toBe(true);
            expect(result.reasons).toEqual([]);
            expect(result.brierSkillScore).toBeCloseTo(1 - 0.19 / 0.25, 10);
            expect(result.ece).toBeCloseTo(0.015, 10);
            expect(result.wilson95ForTarget70).not.toBeNull();
            expect(result.wilson95ForTarget70!.observedRate).toBeCloseTo(0.69, 10);
            expect(result.wilson95ForTarget70!.consistentWith70Pct).toBe(true);
        });

        it('is strictly deterministic for identical inputs', () => {
            const input = makePassingInput();
            expect(evaluateCalibrationGate(input)).toEqual(evaluateCalibrationGate(input));
        });

        it('rejects null / missing input cleanly', () => {
            const result = evaluateCalibrationGate(null);
            expect(result.allowed).toBe(false);
            expect(result.status).toBe('UNAVAILABLE');
            expect(result.probabilitiesAllowed).toBe(false);
            expect(result.reasons).toContain('MISSING_CALIBRATION_INPUT');
        });

        it('explicitly rejects CONFLUENCE_SCORE and 8/10 confluence ratio expressions', () => {
            const bySource = evaluateCalibrationGate(
                makePassingInput({ source: 'CONFLUENCE_SCORE' }),
            );
            expect(bySource.allowed).toBe(false);
            expect(bySource.status).toBe('UNAVAILABLE');
            expect(bySource.reasons).toContain('CONFLUENCE_NOT_PROBABILITY');

            const byExpr = evaluateCalibrationGate(
                makePassingInput({ rawScoreExpression: '8/10' }),
            );
            expect(byExpr.allowed).toBe(false);
            expect(byExpr.reasons).toContain('CONFLUENCE_NOT_PROBABILITY');

            const byRatio = evaluateCalibrationGate(
                makePassingInput({ confluenceRatio: { numerator: 8, denominator: 10 } }),
            );
            expect(byRatio.allowed).toBe(false);
            expect(byRatio.reasons).toContain('CONFLUENCE_NOT_PROBABILITY');
        });

        it('rejects non-holdout, heuristic, or unvalidated sources', () => {
            const res = evaluateCalibrationGate(
                makePassingInput({ source: 'HEURISTIC_RULE' }),
            );
            expect(res.allowed).toBe(false);
            expect(res.reasons).toContain('UNVALIDATED_SOURCE');
        });

        it('rejects missing untouched holdout test', () => {
            const res = evaluateCalibrationGate(
                makePassingInput({ hasUntouchedHoldoutTest: false }),
            );
            expect(res.allowed).toBe(false);
            expect(res.reasons).toContain('MISSING_UNTOUCHED_HOLDOUT_TEST');
        });

        it('rejects sparse sample sizes below minSampleSize (default 100)', () => {
            const res = evaluateCalibrationGate(
                makePassingInput({
                    sampleSize: 99,
                    minSampleSize: undefined,
                    reliabilityBins: [
                        { predictedMean: 0.7, observedFrequency: 0.69697, count: 99, successes: 69 },
                    ],
                }),
            );
            expect(res.allowed).toBe(false);
            expect(res.minSampleSize).toBe(100);
            expect(res.reasons).toContain('INSUFFICIENT_SAMPLE_SIZE');
        });

        it('rejects Brier score that does not strictly beat baseline', () => {
            const equal = evaluateCalibrationGate(
                makePassingInput({ brierScore: 0.25, baselineBrierScore: 0.25 }),
            );
            expect(equal.allowed).toBe(false);
            expect(equal.reasons).toContain('BRIER_NOT_BETTER_THAN_BASELINE');

            const worse = evaluateCalibrationGate(
                makePassingInput({ brierScore: 0.31, baselineBrierScore: 0.25 }),
            );
            expect(worse.allowed).toBe(false);
            expect(worse.reasons).toContain('BRIER_NOT_BETTER_THAN_BASELINE');

            const nanBrier = evaluateCalibrationGate(
                makePassingInput({ brierScore: Number.NaN, baselineBrierScore: 0.25 }),
            );
            expect(nanBrier.allowed).toBe(false);
            expect(nanBrier.reasons).toContain('INVALID_BRIER_SCORE');
        });

        it('rejects missing reliability bins, bin count mismatch, and excessive ECE', () => {
            const missing = evaluateCalibrationGate(
                makePassingInput({ reliabilityBins: [] }),
            );
            expect(missing.allowed).toBe(false);
            expect(missing.reasons).toContain('MISSING_RELIABILITY_BINS');

            const mismatch = evaluateCalibrationGate(
                makePassingInput({ sampleSize: 250 }),
            );
            expect(mismatch.allowed).toBe(false);
            expect(mismatch.reasons).toContain('RELIABILITY_BIN_COUNT_MISMATCH');

            const highEce = evaluateCalibrationGate(
                makePassingInput({
                    reliabilityBins: [
                        { predictedMean: 0.3, observedFrequency: 0.45, count: 100, successes: 45 },
                        { predictedMean: 0.7, observedFrequency: 0.55, count: 100, successes: 55 },
                    ],
                }),
            );
            expect(highEce.allowed).toBe(false);
            expect(highEce.reasons).toContain('ECE_EXCEEDS_THRESHOLD');
        });

        it('rejects wide confidence intervals and miscalibrated 70% predictions', () => {
            const wideCi = evaluateCalibrationGate(
                makePassingInput({ confidenceIntervalWidth: 0.31, maxCiWidth: 0.25 }),
            );
            expect(wideCi.allowed).toBe(false);
            expect(wideCi.reasons).toContain('CI_WIDTH_EXCEEDS_THRESHOLD');

            const miscalibrated70 = evaluateCalibrationGate(
                makePassingInput({ target70Check: { successes: 50, total: 100 } }),
            );
            expect(miscalibrated70.allowed).toBe(false);
            expect(miscalibrated70.wilson95ForTarget70).not.toBeNull();
            expect(miscalibrated70.wilson95ForTarget70!.consistentWith70Pct).toBe(false);
            expect(miscalibrated70.reasons).toContain('TARGET_70_MISCALIBRATED');
        });

        it('rejects missing period/horizon labels and stale or future timestamps', () => {
            const missingLabels = evaluateCalibrationGate(
                makePassingInput({ calibrationPeriodLabel: '   ', horizonLabel: '' }),
            );
            expect(missingLabels.allowed).toBe(false);
            expect(missingLabels.reasons).toContain('MISSING_CALIBRATION_PERIOD_LABEL');
            expect(missingLabels.reasons).toContain('MISSING_HORIZON_LABEL');

            const future = evaluateCalibrationGate(
                makePassingInput({ calibrationEndMs: 2_000, nowMs: 1_000 }),
            );
            expect(future.allowed).toBe(false);
            expect(future.reasons).toContain('FUTURE_CALIBRATION_TIMESTAMP');

            const stale = evaluateCalibrationGate(
                makePassingInput({ calibrationEndMs: 1_000, nowMs: 10_000, maxAgeMs: 5_000 }),
            );
            expect(stale.allowed).toBe(false);
            expect(stale.reasons).toContain('STALE_CALIBRATION_PERIOD');
        });
    });
});

describe('H.02 buildOutcomePanelModel', () => {
    it('returns UNAVAILABLE with null rows for uncalibrated or sparse live evidence', () => {
        const model = buildOutcomePanelModel({
            horizonLabel: '4H reaction window',
            calibrationPeriodLabel: 'Uncalibrated',
            sampleCount: 12,
        });
        expect(model.status).toBe('UNAVAILABLE');
        expect(model.isLabeledUiFixture).toBe(false);
        expect(model.fixtureLabel).toBeNull();
        expect(model.rows).toBeNull();
        expect(model.probabilitiesHidden).toBe(true);
        expect(model.sampleCount).toBe(12);
        expect(model.horizonLabel).toBe('4H reaction window');
        expect(model.reason).toMatch(/unavailable/i);
    });

    it('never leaks percentages when gate.allowed === false even if calibratedDistribution is supplied', () => {
        const failedGate = evaluateCalibrationGate(
            makePassingInput({ source: 'CONFLUENCE_SCORE', rawScoreExpression: '8/10' }),
        );
        const model = buildOutcomePanelModel({
            gate: failedGate,
            sampleCount: 200,
            calibratedDistribution: {
                reversalPct: 62,
                continuationPct: 23,
                consolidationPct: 15,
                unresolvedCount: 4,
            },
        });
        expect(model.status).toBe('UNAVAILABLE');
        expect(model.rows).toBeNull();
        expect(model.probabilitiesHidden).toBe(true);
        expect(model.reason).toMatch(/confluence/i);
    });

    it('supports the exact 62/23/15 illustrative fixture ONLY when isLabeledUiFixture === true', () => {
        const model = buildOutcomePanelModel({
            isLabeledUiFixture: true,
            horizonLabel: '4H reaction window',
            calibrationPeriodLabel: 'UI Fixture Only',
            sampleCount: 140,
            unresolvedCount: 9,
        });
        expect(model.status).toBe('ILLUSTRATIVE_FIXTURE');
        expect(model.isLabeledUiFixture).toBe(true);
        expect(model.fixtureLabel).toBe(ILLUSTRATIVE_FIXTURE_LABEL);
        expect(model.unresolvedPolicy).toBe(UNRESOLVED_POLICY);
        expect(model.unresolvedCount).toBe(9);
        expect(model.rows).toEqual([
            { key: 'REVERSAL', label: 'Reversal', pct: 62 },
            { key: 'CONTINUATION', label: 'Continuation', pct: 23 },
            { key: 'CONSOLIDATION', label: 'Consolidation', pct: 15 },
        ]);
        const total = model.rows!.reduce((acc, row) => acc + row.pct, 0);
        expect(total).toBe(100);
    });

    it('rejects malformed fixture distributions that do not sum to 100%', () => {
        const model = buildOutcomePanelModel({
            isLabeledUiFixture: true,
            fixtureDistribution: {
                reversalPct: 62,
                continuationPct: 23,
                consolidationPct: 20,
                unresolvedCount: 5,
            },
        });
        expect(model.status).toBe('UNAVAILABLE');
        expect(model.rows).toBeNull();
        expect(model.probabilitiesHidden).toBe(true);
    });

    it('emits CALIBRATED rows when gate passes and distribution is valid, else falls back safely', () => {
        const passingGate = evaluateCalibrationGate(makePassingInput());
        const okModel = buildOutcomePanelModel({
            gate: passingGate,
            sampleCount: 200,
            calibratedDistribution: {
                reversalPct: 50,
                continuationPct: 30,
                consolidationPct: 20,
                unresolvedCount: 7,
            },
        });
        expect(okModel.status).toBe('CALIBRATED');
        expect(okModel.isLabeledUiFixture).toBe(false);
        expect(okModel.fixtureLabel).toBeNull();
        expect(okModel.probabilitiesHidden).toBe(false);
        expect(okModel.unresolvedCount).toBe(7);
        expect(okModel.unresolvedPolicy).toBe(UNRESOLVED_POLICY);
        expect(okModel.rows).toHaveLength(3);

        const missingDist = buildOutcomePanelModel({
            gate: passingGate,
            sampleCount: 200,
        });
        expect(missingDist.status).toBe('UNAVAILABLE');
        expect(missingDist.rows).toBeNull();
        expect(missingDist.probabilitiesHidden).toBe(true);
    });
});
