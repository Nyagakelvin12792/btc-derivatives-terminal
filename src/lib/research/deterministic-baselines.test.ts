import { describe, expect, it } from 'vitest';
import {
    DETERMINISTIC_BASELINES_VERSION,
    computeWilson95Ci,
    evaluateDeterministicBaselines,
    type BaselineEvaluationSampleV1,
    type DeterministicBaselineConfigV1,
} from './deterministic-baselines';

const T0 = Date.UTC(2026, 7, 1, 0, 0, 0);
const EIGHT_HOURS_MS = 8 * 3_600_000;

const BASE_CONFIG: DeterministicBaselineConfigV1 = {
    feeBps: 5, // 10 bps round-trip
    slippageBps: 2, // 4 bps round-trip
    fundingBpsPer8h: 1, // 1 bps per 8h
    maxVolumeParticipation: 0.1, // cap at 10% of available volume
    defaultNotionalUsd: 10_000,
    minSamples: 2,
};

describe('E.08 deterministic-baselines', () => {
    it('exports E08-v1 version and produces byte-identical output across reruns and input orderings', () => {
        const samples: BaselineEvaluationSampleV1[] = [
            {
                id: 'a',
                timestampMs: T0 + 1000,
                regime: 'TRENDING',
                venue: 'BINANCE_PERP',
                timeframe: '15m',
                label: 'REVERSAL',
                grossReturnBps: 50,
                holdingDurationMs: EIGHT_HOURS_MS,
                hasAbsorption: true,
            },
            {
                id: 'b',
                timestampMs: T0 + 2000,
                regime: 'BALANCED',
                venue: 'BYBIT_PERP',
                timeframe: '1h',
                label: 'BREAKOUT_CONTINUATION',
                grossReturnBps: -40,
                holdingDurationMs: EIGHT_HOURS_MS / 2,
                hasAbsorption: false,
                hasRejection: false,
            },
            {
                id: 'c',
                timestampMs: T0 + 3000,
                regime: 'TRENDING',
                venue: 'BINANCE_PERP',
                timeframe: '15m',
                label: 'REVERSAL',
                grossReturnBps: 60,
                holdingDurationMs: EIGHT_HOURS_MS,
                hasRejection: true,
            },
        ];

        const run1 = evaluateDeterministicBaselines(samples, BASE_CONFIG);
        const run2 = evaluateDeterministicBaselines(samples, BASE_CONFIG);
        const runReversed = evaluateDeterministicBaselines([...samples].reverse(), BASE_CONFIG);

        expect(run1.version).toBe(DETERMINISTIC_BASELINES_VERSION);
        expect(JSON.stringify(run1)).toBe(JSON.stringify(run2));
        expect(JSON.stringify(run1)).toBe(JSON.stringify(runReversed));
    });

    it('matches exact hand calculations for fees, slippage, funding, and liquidity participation cap', () => {
        // Trade 1: requested $20,000, available $100,000, maxParticipation 0.1 => capped at $10,000!
        // grossReturnBps = +100 => gross = $100.00
        // fee = $10,000 * (2 * 5 / 10,000) = $10.00
        // slippage = $10,000 * (2 * 2 / 10,000) = $4.00
        // funding (8h = 1 period, 1 bps/8h) = $10,000 * (1 / 10,000) = $1.00
        // totalCosts = $15.00, netPnl = $85.00
        //
        // Trade 2: requested $10,000, available $500,000 => uncapped $10,000
        // grossReturnBps = -50 => gross = -$50.00
        // fee = $10.00, slippage = $4.00, funding (16h = 2 periods) = $2.00
        // totalCosts = $16.00, netPnl = -$66.00
        //
        // Overall: netPnl = $85 - $66 = $19.00, totalCosts = $31.00
        // expectancy = $19 / 2 = $9.50, profitFactor = 85 / 66, maxDrawdown = $66.00
        const samples: BaselineEvaluationSampleV1[] = [
            {
                id: 't1',
                timestampMs: T0,
                regime: 'BALANCED',
                venue: 'BINANCE_PERP',
                timeframe: '15m',
                label: 'REVERSAL',
                grossReturnBps: 100,
                holdingDurationMs: EIGHT_HOURS_MS,
                requestedNotionalUsd: 20_000,
                availableVolumeUsd: 100_000,
                hasAbsorption: true,
            },
            {
                id: 't2',
                timestampMs: T0 + 10_000,
                regime: 'BALANCED',
                venue: 'BINANCE_PERP',
                timeframe: '15m',
                label: 'BREAKOUT_CONTINUATION',
                grossReturnBps: -50,
                holdingDurationMs: 2 * EIGHT_HOURS_MS,
                requestedNotionalUsd: 10_000,
                availableVolumeUsd: 500_000,
                hasRejection: true,
            },
        ];

        const result = evaluateDeterministicBaselines(samples, BASE_CONFIG);
        const priceOnly = result.baselines.PRICE_ONLY_BASELINE;

        expect(priceOnly.overall.status).toBe('EVALUATED');
        expect(priceOnly.overall.tradedCount).toBe(2);
        expect(priceOnly.overall.liquidityCappedCount).toBe(1);
        expect(priceOnly.overall.winCount).toBe(1);
        expect(priceOnly.overall.lossCount).toBe(1);
        expect(priceOnly.overall.winRate).toBeCloseTo(0.5, 10);

        expect(priceOnly.trades[0].filledNotionalUsd).toBeCloseTo(10_000, 10);
        expect(priceOnly.trades[0].liquidityCapped).toBe(true);
        expect(priceOnly.trades[0].grossPnlUsd).toBeCloseTo(100, 10);
        expect(priceOnly.trades[0].feeUsd).toBeCloseTo(10, 10);
        expect(priceOnly.trades[0].slippageUsd).toBeCloseTo(4, 10);
        expect(priceOnly.trades[0].fundingUsd).toBeCloseTo(1, 10);
        expect(priceOnly.trades[0].totalCostsUsd).toBeCloseTo(15, 10);
        expect(priceOnly.trades[0].netPnlUsd).toBeCloseTo(85, 10);

        expect(priceOnly.trades[1].filledNotionalUsd).toBeCloseTo(10_000, 10);
        expect(priceOnly.trades[1].liquidityCapped).toBe(false);
        expect(priceOnly.trades[1].netPnlUsd).toBeCloseTo(-66, 10);

        expect(priceOnly.overall.grossPnlUsd).toBeCloseTo(50, 10);
        expect(priceOnly.overall.totalCostsUsd).toBeCloseTo(31, 10);
        expect(priceOnly.overall.netPnlUsd).toBeCloseTo(19, 10);
        expect(priceOnly.overall.expectancyUsd).toBeCloseTo(9.5, 10);
        expect(priceOnly.overall.profitFactor).toBeCloseTo(85 / 66, 10);
        expect(priceOnly.overall.maxDrawdownUsd).toBeCloseTo(66, 10);
    });

    it('keeps Wilson 95% CI strictly bounded within [0, 1] across edge cases', () => {
        const cases: Array<[number, number]> = [
            [0, 0],
            [0, 1],
            [1, 1],
            [0, 10],
            [10, 10],
            [50, 100],
            [17, 23],
        ];
        for (const [wins, trials] of cases) {
            const [low, high] = computeWilson95Ci(wins, trials);
            expect(low).toBeGreaterThanOrEqual(0);
            expect(high).toBeLessThanOrEqual(1);
            expect(low).toBeLessThanOrEqual(high);
            if (trials > 0) {
                const p = wins / trials;
                expect(low).toBeLessThanOrEqual(p + 1e-12);
                expect(high).toBeGreaterThanOrEqual(p - 1e-12);
            }
        }
    });

    it('reconciles stratification totals across regime, venue, and timeframe and skips unresolved/gap rows', () => {
        const samples: BaselineEvaluationSampleV1[] = [
            {
                id: 's1',
                timestampMs: T0 + 1,
                regime: 'TRENDING',
                venue: 'BINANCE_PERP',
                timeframe: '5m',
                label: 'REVERSAL',
                grossReturnBps: 50,
                holdingDurationMs: EIGHT_HOURS_MS,
                hasAbsorption: true,
            },
            {
                id: 's2',
                timestampMs: T0 + 2,
                regime: 'BALANCED',
                venue: 'BYBIT_PERP',
                timeframe: '15m',
                label: 'BREAKOUT_CONTINUATION',
                grossReturnBps: -40,
                holdingDurationMs: EIGHT_HOURS_MS,
                hasAbsorption: true,
                conflictingAcceptance: true, // skipped by AMT rule baseline
            },
            {
                id: 's3',
                timestampMs: T0 + 3,
                regime: 'HIGH_VOL',
                venue: 'BINANCE_SPOT',
                timeframe: '1h',
                label: 'EXCLUDED_GAP',
                grossReturnBps: null,
                holdingDurationMs: 0,
                hasAbsorption: true,
            },
            {
                id: 's4',
                timestampMs: T0 + 4,
                regime: 'TRENDING',
                venue: 'BINANCE_PERP',
                timeframe: '15m',
                label: 'UNRESOLVED_TIMEOUT',
                grossReturnBps: null,
                holdingDurationMs: EIGHT_HOURS_MS,
                hasRejection: true,
            },
        ];

        const report = evaluateDeterministicBaselines(samples, {
            ...BASE_CONFIG,
            minSamples: 1,
        });

        for (const id of ['PRICE_ONLY_BASELINE', 'DETERMINISTIC_AMT_RULE_BASELINE'] as const) {
            const baseline = report.baselines[id];
            expect(baseline.overall.skippedUnresolvedCount).toBe(2);

            for (const table of [baseline.byRegime, baseline.byVenue, baseline.byTimeframe]) {
                const slices = Object.values(table);
                const sumSamples = slices.reduce((acc, s) => acc + s.sampleCount, 0);
                const sumTraded = slices.reduce((acc, s) => acc + s.tradedCount, 0);
                const sumWins = slices.reduce((acc, s) => acc + s.winCount, 0);
                const sumLosses = slices.reduce((acc, s) => acc + s.lossCount, 0);
                const sumNet = slices.reduce((acc, s) => acc + s.netPnlUsd, 0);
                const sumCosts = slices.reduce((acc, s) => acc + s.totalCostsUsd, 0);

                expect(sumSamples).toBe(baseline.overall.sampleCount);
                expect(sumTraded).toBe(baseline.overall.tradedCount);
                expect(sumWins).toBe(baseline.overall.winCount);
                expect(sumLosses).toBe(baseline.overall.lossCount);
                expect(sumNet).toBeCloseTo(baseline.overall.netPnlUsd, 10);
                expect(sumCosts).toBeCloseTo(baseline.overall.totalCostsUsd, 10);
            }
        }

        // Price-only trades both resolved samples (s1, s2); AMT rule skips s2 due to conflictingAcceptance
        expect(report.baselines.PRICE_ONLY_BASELINE.overall.tradedCount).toBe(2);
        expect(report.baselines.DETERMINISTIC_AMT_RULE_BASELINE.overall.tradedCount).toBe(1);
    });

    it('rejects small sample counts with INSUFFICIENT_EVIDENCE', () => {
        const samples: BaselineEvaluationSampleV1[] = [
            {
                id: 'only-one',
                timestampMs: T0,
                regime: 'BALANCED',
                venue: 'BINANCE_PERP',
                timeframe: '15m',
                label: 'REVERSAL',
                grossReturnBps: 50,
                holdingDurationMs: EIGHT_HOURS_MS,
                hasAbsorption: true,
            },
        ];

        const report = evaluateDeterministicBaselines(samples, {
            ...BASE_CONFIG,
            minSamples: 5,
        });

        expect(report.baselines.PRICE_ONLY_BASELINE.overall.status).toBe(
            'INSUFFICIENT_EVIDENCE',
        );
        expect(
            report.baselines.PRICE_ONLY_BASELINE.overall.statusReason,
        ).toContain('below minimum 5');
        expect(
            report.baselines.DETERMINISTIC_AMT_RULE_BASELINE.overall.status,
        ).toBe('INSUFFICIENT_EVIDENCE');
    });
});
