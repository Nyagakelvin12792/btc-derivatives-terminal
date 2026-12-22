import { describe, expect, it } from 'vitest';
import {
    CONTINUOUS_EVAL_VERSION,
    computeContinuousEvalMetrics,
    computePopulationStabilityIndex,
    computeWilson95Ci,
    detectPerformanceDeterioration,
    slicePerformanceByDimension,
    type EvalPredictionRecord,
    type EvalTradeRecord,
} from './continuous-eval';

/** Deterministic LCG (no Math.random). */
function makeRng(seed: number): () => number {
    let state = seed >>> 0;
    return () => {
        state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
        return state / 0x1_0000_0000;
    };
}

function makeSampleSeries(count: number, mean: number, spread: number, seed: number): number[] {
    const rand = makeRng(seed);
    const values: number[] = [];
    for (let i = 0; i < count; i += 1) {
        // Approximate centered bell using sum of 3 uniforms.
        const u = (rand() + rand() + rand()) / 3 - 0.5;
        values.push(mean + u * spread * 2);
    }
    return values;
}

describe('I.01 computeContinuousEvalMetrics', () => {
    it('matches independent hand-computed metrics on known wins, losses, costs, and excluded records', () => {
        const trades: EvalTradeRecord[] = [
            {
                id: 't1',
                timestampMs: 1_000,
                status: 'SETTLED',
                grossPnlUsd: 220,
                feesUsd: 10,
                slippageUsd: 5,
                fundingUsd: 5,
                riskUsd: 100,
                maeUsd: -40,
                mfeUsd: 250,
            },
            {
                id: 't3',
                timestampMs: 3_000,
                status: 'SETTLED',
                grossPnlUsd: 320,
                feesUsd: 10,
                slippageUsd: 5,
                fundingUsd: 5,
                riskUsd: 150,
                maeUsd: 20,
                mfeUsd: 360,
            },
            {
                id: 't2',
                timestampMs: 2_000,
                status: 'SETTLED',
                grossPnlUsd: -80,
                feesUsd: 10,
                slippageUsd: 5,
                fundingUsd: 5,
                riskUsd: 100,
                maeUsd: 110,
                mfeUsd: 30,
            },
            {
                id: 't4',
                timestampMs: 4_000,
                status: 'SETTLED',
                grossPnlUsd: -180,
                feesUsd: 10,
                slippageUsd: 5,
                fundingUsd: 5,
                riskUsd: 100,
                maeUsd: 210,
                mfeUsd: 10,
            },
            // Must be strictly separated from settled denominator:
            {
                id: 'u1',
                timestampMs: 5_000,
                status: 'UNRESOLVED',
                grossPnlUsd: 999,
            },
            {
                id: 'm1',
                timestampMs: 6_000,
                status: 'MISSING_DATA',
                grossPnlUsd: -999,
            },
        ];

        const predictions: EvalPredictionRecord[] = [
            { id: 'p1', timestampMs: 1_000, probability: 0.8, outcome: 1 },
            { id: 'p2', timestampMs: 2_000, probability: 0.2, outcome: 0 },
            { id: 'p3', timestampMs: 3_000, probability: 0.6, outcome: false },
            { id: 'p4', timestampMs: 4_000, probability: 0.9, outcome: true },
            { id: 'pu', timestampMs: 5_000, probability: 0.5, outcome: null },
            { id: 'pi', timestampMs: 5_500, probability: 1.2, outcome: 1 },
            { id: 'pn', timestampMs: 5_600, probability: Number.NaN, outcome: 0 },
        ];

        const metrics = computeContinuousEvalMetrics(trades, predictions, {
            initialEquityUsd: 10_000,
        });

        expect(metrics.version).toBe(CONTINUOUS_EVAL_VERSION);
        expect(metrics.sampleSize).toBe(4);
        expect(metrics.winCount).toBe(2);
        expect(metrics.lossCount).toBe(2);
        expect(metrics.breakevenCount).toBe(0);
        expect(metrics.unresolvedCount).toBe(1);
        expect(metrics.missingDataCount).toBe(1);

        expect(metrics.totalNetPnlUsd).toBeCloseTo(200, 10);
        expect(metrics.totalCostsUsd).toBeCloseTo(80, 10);
        expect(metrics.grossProfitUsd).toBeCloseTo(500, 10);
        expect(metrics.grossLossUsd).toBeCloseTo(300, 10);
        expect(metrics.expectancyUsd).toBeCloseTo(50, 10);
        expect(metrics.expectancyR).toBeCloseTo(0.25, 10);
        expect(metrics.rSampleSize).toBe(4);

        expect(metrics.profitFactor.isInfiniteZeroLoss).toBe(false);
        expect(metrics.profitFactor.value).toBeCloseTo(500 / 300, 10);
        expect(metrics.profitFactor.label).toBe('1.67');

        // Equity path: 10000 -> 10200 -> 10100 (dd 100) -> 10400 -> 10200 (dd 200)
        expect(metrics.maxDrawdownUsd).toBeCloseTo(200, 10);
        expect(metrics.maxDrawdownPct).toBeCloseTo(200 / 10_400, 10);

        expect(metrics.meanMaeUsd).toBeCloseTo((40 + 110 + 20 + 210) / 4, 10);
        expect(metrics.meanMfeUsd).toBeCloseTo((250 + 30 + 360 + 10) / 4, 10);

        expect(metrics.winRate).toBeCloseTo(0.5, 10);
        expect(metrics.winRateCi95).not.toBeNull();
        expect(metrics.winRateCi95?.center).toBeCloseTo(0.5, 10);
        expect(metrics.winRateCi95?.lower).toBeCloseTo(0.150039, 5);
        expect(metrics.winRateCi95?.upper).toBeCloseTo(0.849961, 5);

        expect(metrics.falsePositiveDefinition).toBe('FAILED_SIGNAL_RATE');
        expect(metrics.falsePositiveRate).toBeCloseTo(0.5, 10);
        expect(metrics.falsePositiveCount).toBe(2);

        // (0.04 + 0.04 + 0.36 + 0.01) / 4 = 0.1125
        expect(metrics.brierScore).toBeCloseTo(0.1125, 10);
        expect(metrics.brierSampleSize).toBe(4);
        expect(metrics.unresolvedPredictionCount).toBe(1);
        expect(metrics.missingPredictionCount).toBe(2);
    });

    it('returns INF (0 losses) profit factor rather than NaN on zero-loss profitable trades', () => {
        const trades: EvalTradeRecord[] = [
            { id: 'w1', timestampMs: 100, status: 'SETTLED', netPnlUsd: 150, riskUsd: 50 },
            { id: 'w2', timestampMs: 200, status: 'SETTLED', netPnlUsd: 250, riskUsd: 50 },
        ];

        const metrics = computeContinuousEvalMetrics(trades);

        expect(metrics.sampleSize).toBe(2);
        expect(metrics.profitFactor).toEqual({
            value: null,
            isInfiniteZeroLoss: true,
            label: 'INF (0 losses)',
        });
        expect(metrics.winRate).toBe(1);
        expect(metrics.falsePositiveRate).toBe(0);
        expect(metrics.maxDrawdownUsd).toBe(0);
        expect(metrics.maxDrawdownPct).toBe(0);
        expect(metrics.expectancyUsd).toBeCloseTo(200, 10);
        expect(metrics.expectancyR).toBeCloseTo(4, 10);
    });

    it('handles all-loss cases cleanly with profitFactor 0 and winRate 0', () => {
        const trades: EvalTradeRecord[] = [
            { id: 'l1', timestampMs: 100, status: 'SETTLED', netPnlUsd: -100, riskUsd: 100 },
            { id: 'l2', timestampMs: 200, status: 'SETTLED', netPnlUsd: -150, riskUsd: 100 },
        ];

        const metrics = computeContinuousEvalMetrics(trades, [], { initialEquityUsd: 1_000 });

        expect(metrics.sampleSize).toBe(2);
        expect(metrics.profitFactor).toEqual({
            value: 0,
            isInfiniteZeroLoss: false,
            label: '0.00',
        });
        expect(metrics.winRate).toBe(0);
        expect(metrics.falsePositiveRate).toBe(1);
        expect(metrics.maxDrawdownUsd).toBe(250);
        expect(metrics.maxDrawdownPct).toBeCloseTo(0.25, 10);
        expect(metrics.expectancyUsd).toBeCloseTo(-125, 10);
    });

    it('keeps unresolved-only datasets out of settled denominator', () => {
        const trades: EvalTradeRecord[] = [
            { id: 'u1', timestampMs: 100, status: 'UNRESOLVED', netPnlUsd: 500 },
            { id: 'u2', timestampMs: 200, status: 'UNRESOLVED', netPnlUsd: -200 },
            { id: 'u3', timestampMs: 300, status: 'UNRESOLVED' },
        ];

        const metrics = computeContinuousEvalMetrics(trades);

        expect(metrics.sampleSize).toBe(0);
        expect(metrics.unresolvedCount).toBe(3);
        expect(metrics.expectancyUsd).toBeNull();
        expect(metrics.expectancyR).toBeNull();
        expect(metrics.winRate).toBeNull();
        expect(metrics.winRateCi95).toBeNull();
        expect(metrics.falsePositiveRate).toBeNull();
        expect(metrics.brierScore).toBeNull();
        expect(metrics.profitFactor).toEqual({
            value: null,
            isInfiniteZeroLoss: false,
            label: 'UNAVAILABLE',
        });
    });

    it('guards against empty arrays, NaN, Infinity, and future-dated records', () => {
        const empty = computeContinuousEvalMetrics([]);
        expect(empty.sampleSize).toBe(0);
        expect(empty.expectancyUsd).toBeNull();
        expect(empty.maxDrawdownUsd).toBe(0);

        const dirty: EvalTradeRecord[] = [
            { id: 'nan', timestampMs: 100, status: 'SETTLED', netPnlUsd: Number.NaN },
            { id: 'inf', timestampMs: 200, status: 'SETTLED', grossPnlUsd: 100, feesUsd: Infinity },
            { id: 'fut', timestampMs: 9_999, status: 'SETTLED', netPnlUsd: 1_000 },
            {
                id: 'ok',
                timestampMs: 500,
                status: 'SETTLED',
                netPnlUsd: 100,
                maeUsd: Number.NaN,
                mfeUsd: -10,
                riskUsd: 0,
            },
        ];

        const metrics = computeContinuousEvalMetrics(dirty, [], { asOfTimestampMs: 1_000 });
        expect(metrics.sampleSize).toBe(1);
        expect(metrics.missingDataCount).toBe(3);
        expect(metrics.futureExcludedCount).toBe(1);
        expect(metrics.meanMaeUsd).toBeNull();
        expect(metrics.meanMfeUsd).toBeNull();
        expect(metrics.expectancyR).toBeNull();
        expect(metrics.expectancyUsd).toBe(100);
    });

    it('computes classical FPR when explicit predictedPositive=false records exist', () => {
        const trades: EvalTradeRecord[] = [
            // TP
            { id: 'tp', timestampMs: 1, status: 'SETTLED', netPnlUsd: 100, predictedPositive: true },
            // FP
            { id: 'fp', timestampMs: 2, status: 'SETTLED', netPnlUsd: -50, predictedPositive: true },
            // TN (skipped negative)
            { id: 'tn1', timestampMs: 3, status: 'SETTLED', netPnlUsd: -80, predictedPositive: false },
            { id: 'tn2', timestampMs: 4, status: 'SETTLED', netPnlUsd: -40, predictedPositive: false },
            { id: 'tn3', timestampMs: 5, status: 'SETTLED', netPnlUsd: -20, predictedPositive: false },
        ];

        const metrics = computeContinuousEvalMetrics(trades);
        expect(metrics.falsePositiveDefinition).toBe('CLASSICAL_FP_OVER_ACTUAL_NEGATIVES');
        expect(metrics.falsePositiveCount).toBe(1);
        // FP / (FP + TN) = 1 / (1 + 3) = 0.25
        expect(metrics.falsePositiveRate).toBeCloseTo(0.25, 10);
    });

    it('returns null from computeWilson95Ci on invalid inputs', () => {
        expect(computeWilson95Ci(0, 0)).toBeNull();
        expect(computeWilson95Ci(-1, 10)).toBeNull();
        expect(computeWilson95Ci(11, 10)).toBeNull();
        expect(computeWilson95Ci(Number.NaN, 10)).toBeNull();
    });
});

describe('I.02 slicePerformanceByDimension', () => {
    it('supports all required dimensions, flags INSUFFICIENT_EVIDENCE below minSliceSamples, and compares net expectancy after costs', () => {
        const makeBatch = (
            prefix: string,
            count: number,
            gross: number,
            cost: number,
            overrides: Partial<EvalTradeRecord>,
        ): EvalTradeRecord[] =>
            Array.from({ length: count }, (_, idx) => ({
                id: `${prefix}-${idx}`,
                timestampMs: 1_000 + idx * 60_000,
                status: 'SETTLED' as const,
                grossPnlUsd: gross,
                feesUsd: cost * 0.5,
                slippageUsd: cost * 0.3,
                fundingUsd: cost * 0.2,
                riskUsd: 100,
                ...overrides,
            }));

        const strategy: EvalTradeRecord[] = [
            ...makeBatch('s-bal', 22, 120, 20, {
                regime: 'BALANCE',
                period: '2026-Q1',
                direction: 'LONG',
                expiry: '7DTE',
                timeframe: '15m',
            }),
            ...makeBatch('s-tr', 10, 60, 20, {
                regime: 'TREND',
                period: '2026-Q2',
                direction: 'SHORT',
                expiry: '30DTE',
                timeframe: '1H',
            }),
            {
                id: 's-bal-unres',
                timestampMs: 99_999,
                status: 'UNRESOLVED',
                regime: 'BALANCE',
                period: '2026-Q1',
                direction: 'LONG',
                expiry: '7DTE',
                timeframe: '15m',
            },
        ];

        const baseline: EvalTradeRecord[] = [
            ...makeBatch('b-bal', 20, 80, 20, {
                regime: 'BALANCE',
                period: '2026-Q1',
                direction: 'LONG',
                expiry: '7DTE',
                timeframe: '15m',
            }),
            ...makeBatch('b-tr', 10, 70, 20, {
                regime: 'TREND',
                period: '2026-Q2',
                direction: 'SHORT',
                expiry: '30DTE',
                timeframe: '1H',
            }),
        ];

        const regimeReport = slicePerformanceByDimension(strategy, baseline, 'regime');
        expect(regimeReport.minSliceSamples).toBe(20);
        expect(regimeReport.slices).toHaveLength(2);

        const bal = regimeReport.slices.find((s) => s.sliceKey === 'BALANCE')!;
        expect(bal.status).toBe('EVALUATED');
        expect(bal.baselineInsufficientEvidence).toBe(false);
        expect(bal.strategyMetrics.expectancyUsd).toBeCloseTo(100, 10);
        expect(bal.baselineMetrics.expectancyUsd).toBeCloseTo(60, 10);
        expect(bal.expectancyDeltaUsd).toBeCloseTo(40, 10);
        expect(bal.coverageRatio).toBeCloseTo(22 / 23, 10);
        expect(bal.strategyCostsUsd).toBeCloseTo(440, 10);

        const trend = regimeReport.slices.find((s) => s.sliceKey === 'TREND')!;
        expect(trend.status).toBe('INSUFFICIENT_EVIDENCE');
        expect(trend.baselineInsufficientEvidence).toBe(true);
        expect(trend.expectancyDeltaUsd).toBeCloseTo(-10, 10);

        // Verify all 5 required dimensions work cleanly.
        for (const dim of ['regime', 'period', 'direction', 'expiry', 'timeframe'] as const) {
            const report = slicePerformanceByDimension(strategy, baseline, dim, {
                minSliceSamples: 20,
            });
            expect(report.dimension).toBe(dim);
            expect(report.slices.length).toBe(2);
        }
    });
});

describe('I.02 computePopulationStabilityIndex', () => {
    it('classifies identical, moderate shift, and significant drift accurately', () => {
        const ref = makeSampleSeries(500, 0, 1, 42);

        // Identical distribution -> PSI === 0, STABLE
        const identical = computePopulationStabilityIndex(ref, ref, 10);
        expect(identical.psi).toBe(0);
        expect(identical.status).toBe('STABLE');

        // Mildly shifted distribution -> STABLE (< 0.1)
        const stable = computePopulationStabilityIndex(ref, makeSampleSeries(500, 0.02, 1.0, 99), 10);
        expect(stable.psi).not.toBeNull();
        expect(stable.psi!).toBeLessThan(0.1);
        expect(stable.status).toBe('STABLE');

        // Moderate shift (~0.39 sigma for this distribution with std ~= 0.33) -> [0.1, 0.25)
        const moderate = computePopulationStabilityIndex(ref, makeSampleSeries(500, 0.13, 1.0, 123), 10);
        expect(moderate.psi).not.toBeNull();
        expect(moderate.psi!).toBeGreaterThanOrEqual(0.1);
        expect(moderate.psi!).toBeLessThan(0.25);
        expect(moderate.status).toBe('MODERATE_SHIFT');

        // Large shift -> >= 0.25
        const shifted = computePopulationStabilityIndex(ref, makeSampleSeries(500, 1.5, 1.0, 321), 10);
        expect(shifted.psi).not.toBeNull();
        expect(shifted.psi!).toBeGreaterThanOrEqual(0.25);
        expect(shifted.status).toBe('SIGNIFICANT_DRIFT');
    });

    it('drops non-finite inputs and returns INSUFFICIENT_DATA on empty samples', () => {
        const empty = computePopulationStabilityIndex([], [1, 2, 3]);
        expect(empty.status).toBe('INSUFFICIENT_DATA');
        expect(empty.psi).toBeNull();

        const filtered = computePopulationStabilityIndex(
            [1, 2, Number.NaN, 3, 4],
            [1, 2, Infinity, 3, 4],
            4,
        );
        expect(filtered.droppedExpectedCount).toBe(1);
        expect(filtered.droppedActualCount).toBe(1);
        expect(filtered.psi).toBe(0);
        expect(filtered.status).toBe('STABLE');
    });
});

describe('I.02 detectPerformanceDeterioration', () => {
    it('stays silent on a healthy control', () => {
        const baseline = computeContinuousEvalMetrics(
            Array.from({ length: 20 }, (_, i) => ({
                id: `b-${i}`,
                timestampMs: 1_000 + i * 1_000,
                status: 'SETTLED' as const,
                netPnlUsd: i % 4 === 0 ? -80 : 120,
                riskUsd: 100,
            })),
            Array.from({ length: 20 }, (_, i) => ({
                timestampMs: 1_000 + i * 1_000,
                probability: i % 2 === 0 ? 0.8 : 0.2,
                outcome: (i % 2 === 0 ? 1 : 0) as 0 | 1,
            })),
            { initialEquityUsd: 10_000 },
        );

        const recent = computeContinuousEvalMetrics(
            Array.from({ length: 20 }, (_, i) => ({
                id: `r-${i}`,
                timestampMs: 50_000 + i * 1_000,
                status: 'SETTLED' as const,
                netPnlUsd: i % 4 === 0 ? -85 : 115,
                riskUsd: 100,
            })),
            Array.from({ length: 20 }, (_, i) => ({
                timestampMs: 50_000 + i * 1_000,
                probability: i % 2 === 0 ? 0.78 : 0.22,
                outcome: (i % 2 === 0 ? 1 : 0) as 0 | 1,
            })),
            { initialEquityUsd: 10_000 },
        );

        const report = detectPerformanceDeterioration(recent, baseline, {
            psiValue: 0.04,
            evaluatedAtMs: 80_000,
        });

        expect(report.healthy).toBe(true);
        expect(report.hasCriticalAlert).toBe(false);
        expect(report.alerts).toEqual([]);
        expect(report.evaluatedAtMs).toBe(80_000);
    });

    it('emits all five deterioration alert codes on controlled degradation', () => {
        const baseline = computeContinuousEvalMetrics(
            [
                { id: 'b1', timestampMs: 1, status: 'SETTLED', netPnlUsd: 200, riskUsd: 100 },
                { id: 'b2', timestampMs: 2, status: 'SETTLED', netPnlUsd: 200, riskUsd: 100 },
                { id: 'b3', timestampMs: 3, status: 'SETTLED', netPnlUsd: 200, riskUsd: 100 },
                { id: 'b4', timestampMs: 4, status: 'SETTLED', netPnlUsd: -100, riskUsd: 100 },
            ],
            [
                { timestampMs: 1, probability: 0.9, outcome: 1 },
                { timestampMs: 2, probability: 0.1, outcome: 0 },
            ],
            { initialEquityUsd: 2_000 },
        );

        const degraded = computeContinuousEvalMetrics(
            [
                { id: 'r1', timestampMs: 10, status: 'SETTLED', netPnlUsd: -150, riskUsd: 100 },
                { id: 'r2', timestampMs: 20, status: 'SETTLED', netPnlUsd: -150, riskUsd: 100 },
                { id: 'r3', timestampMs: 30, status: 'SETTLED', netPnlUsd: -150, riskUsd: 100 },
                { id: 'r4', timestampMs: 40, status: 'SETTLED', netPnlUsd: 50, riskUsd: 100 },
            ],
            [
                { timestampMs: 10, probability: 0.9, outcome: 0 },
                { timestampMs: 20, probability: 0.1, outcome: 1 },
            ],
            { initialEquityUsd: 2_000 },
        );

        const report = detectPerformanceDeterioration(degraded, baseline, {
            maxExpectancyDropUsd: 50,
            maxDrawdownPct: 0.1,
            maxFalsePositiveSpike: 0.15,
            maxBrierDegradation: 0.05,
            psiValue: 0.31,
            evaluatedAtMs: 99_000,
        });

        expect(report.healthy).toBe(false);
        expect(report.hasCriticalAlert).toBe(true);
        const codes = report.alerts.map((a) => a.code);
        expect(codes).toContain('EXPECTANCY_DROP');
        expect(codes).toContain('DRAWDOWN_BREACH');
        expect(codes).toContain('FALSE_POSITIVE_SPIKE');
        expect(codes).toContain('BRIER_DEGRADATION');
        expect(codes).toContain('DATA_DRIFT');
    });
});
