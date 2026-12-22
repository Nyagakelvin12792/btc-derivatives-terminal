/**
 * Continuous Evaluation Metrics, Slicing, Drift & Deterioration Detection
 *
 * Implements LOOP.md tasks I.01 and I.02 as pure, deterministic functions with
 * strict NaN / Infinity / missing / stale / future-data guards.
 *
 * Safety: 100% PAPER / SIMULATED evaluation analytics only. Does not submit
 * orders, modify live state, or invent missing probabilities.
 */

export const CONTINUOUS_EVAL_VERSION = 'I01-I02-EVAL-v1' as const;

export const DEFAULT_MIN_SLICE_SAMPLES = 20;
export const DEFAULT_INITIAL_EQUITY_USD = 10_000;
export const DEFAULT_PSI_BINS = 10;

/** Exact z-score for a two-sided 95% Wilson confidence interval. */
const WILSON_Z_95 = 1.959963984540054;
const PSI_EPSILON = 1e-4;

export type EvalTradeStatus = 'SETTLED' | 'UNRESOLVED' | 'MISSING_DATA';

export type EvalTradeDirection = 'LONG' | 'SHORT';

export type EvalSliceDimension =
    | 'regime'
    | 'period'
    | 'direction'
    | 'expiry'
    | 'timeframe';

export interface EvalTradeRecord {
    readonly id: string;
    readonly timestampMs: number;
    readonly status: EvalTradeStatus;
    /** Gross realized PnL in USD before fees, slippage, and funding. */
    readonly grossPnlUsd?: number | null;
    /** Non-negative fee cost in USD (positive reduces net PnL). */
    readonly feesUsd?: number | null;
    /** Non-negative slippage cost in USD (positive reduces net PnL). */
    readonly slippageUsd?: number | null;
    /** Funding cost in USD (positive = paid/cost, negative = rebate). */
    readonly fundingUsd?: number | null;
    /** Direct net realized PnL in USD after costs. Overrides gross-cost derivation when finite. */
    readonly netPnlUsd?: number | null;
    /** Initial risk unit (1R) in USD. Must be > 0 for R-multiple expectancy. */
    readonly riskUsd?: number | null;
    /** Maximum Adverse Excursion in USD (normalized via Math.abs to non-negative magnitude). */
    readonly maeUsd?: number | null;
    /** Maximum Favorable Excursion in USD (non-negative magnitude). */
    readonly mfeUsd?: number | null;
    /** Optional binary prediction flag for classical FPR calculation. */
    readonly predictedPositive?: boolean | null;
    /** Slicing dimensions for I.02 evaluation. */
    readonly regime?: string | null;
    readonly period?: string | null;
    readonly direction?: EvalTradeDirection | null;
    readonly expiry?: string | null;
    readonly timeframe?: string | null;
}

export interface EvalPredictionRecord {
    readonly id?: string;
    readonly timestampMs: number;
    /** Predicted event probability in [0, 1]. */
    readonly probability: number | null;
    /** Realized binary outcome: 1/true = occurred, 0/false = did not occur, null = unresolved/missing. */
    readonly outcome: 0 | 1 | boolean | null;
    /** Optional record status; non-SETTLED records are excluded from Brier denominator. */
    readonly status?: EvalTradeStatus;
}

export interface ContinuousEvalOptions {
    /** Starting equity in USD for maxDrawdownPct denominator (default 10_000). */
    readonly initialEquityUsd?: number;
    /** Optional evaluation cutoff timestamp; records with timestampMs > asOfTimestampMs are excluded. */
    readonly asOfTimestampMs?: number;
    /** Whether zero-PnL trades count as failures in false positive rate (default false). */
    readonly treatZeroPnlAsLossForFpr?: boolean;
}

export interface ProfitFactorResult {
    readonly value: number | null;
    readonly isInfiniteZeroLoss: boolean;
    readonly label: string;
}

export interface WilsonConfidenceInterval {
    readonly lower: number;
    readonly upper: number;
    readonly center: number;
    readonly level: 0.95;
}

export type FalsePositiveDefinition =
    | 'CLASSICAL_FP_OVER_ACTUAL_NEGATIVES'
    | 'FAILED_SIGNAL_RATE'
    | 'UNAVAILABLE';

export interface ContinuousEvalMetrics {
    readonly version: typeof CONTINUOUS_EVAL_VERSION;
    readonly expectancyUsd: number | null;
    readonly expectancyR: number | null;
    readonly rSampleSize: number;
    readonly profitFactor: ProfitFactorResult;
    readonly maxDrawdownUsd: number;
    readonly maxDrawdownPct: number | null;
    readonly meanMaeUsd: number | null;
    readonly maeSampleSize: number;
    readonly meanMfeUsd: number | null;
    readonly mfeSampleSize: number;
    readonly winRate: number | null;
    readonly winRateCi95: WilsonConfidenceInterval | null;
    readonly falsePositiveRate: number | null;
    readonly falsePositiveCount: number;
    readonly falsePositiveDefinition: FalsePositiveDefinition;
    readonly brierScore: number | null;
    readonly brierSampleSize: number;
    readonly sampleSize: number;
    readonly winCount: number;
    readonly lossCount: number;
    readonly breakevenCount: number;
    readonly unresolvedCount: number;
    readonly missingDataCount: number;
    readonly futureExcludedCount: number;
    readonly unresolvedPredictionCount: number;
    readonly missingPredictionCount: number;
    readonly grossProfitUsd: number;
    readonly grossLossUsd: number;
    readonly totalNetPnlUsd: number;
    readonly totalCostsUsd: number;
    /** Optional Population Stability Index attached for deterioration checks. */
    readonly psi?: number | null;
}

export interface SliceEvalOptions {
    /** Minimum settled strategy samples required before a slice is marked EVALUATED (default 20). */
    readonly minSliceSamples?: number;
    /** Starting equity in USD for per-slice drawdown percentages (default 10_000). */
    readonly initialEquityUsd?: number;
    /** Optional evaluation cutoff timestamp to prevent future leakage. */
    readonly asOfTimestampMs?: number;
    /** Whether trades missing the requested dimension label are grouped under 'UNKNOWN' (default true). */
    readonly includeUnclassified?: boolean;
}

export interface DimensionSliceResult {
    readonly sliceKey: string;
    readonly status: 'EVALUATED' | 'INSUFFICIENT_EVIDENCE';
    readonly baselineInsufficientEvidence: boolean;
    readonly strategyMetrics: ContinuousEvalMetrics;
    readonly baselineMetrics: ContinuousEvalMetrics;
    readonly expectancyDeltaUsd: number | null;
    readonly expectancyDeltaR: number | null;
    readonly coverageRatio: number;
    readonly baselineCoverageRatio: number;
    readonly strategyCostsUsd: number;
    readonly baselineCostsUsd: number;
}

export interface SlicedPerformanceReport {
    readonly version: typeof CONTINUOUS_EVAL_VERSION;
    readonly dimension: EvalSliceDimension;
    readonly minSliceSamples: number;
    readonly slices: readonly DimensionSliceResult[];
    readonly overallStrategyMetrics: ContinuousEvalMetrics;
    readonly overallBaselineMetrics: ContinuousEvalMetrics;
}

export type PsiDriftStatus =
    | 'STABLE'
    | 'MODERATE_SHIFT'
    | 'SIGNIFICANT_DRIFT'
    | 'INSUFFICIENT_DATA';

export interface PsiBinDetail {
    readonly lowerEdge: number;
    readonly upperEdge: number;
    readonly expectedCount: number;
    readonly actualCount: number;
    readonly expectedShare: number;
    readonly actualShare: number;
    readonly contribution: number;
}

export interface PopulationStabilityResult {
    readonly version: typeof CONTINUOUS_EVAL_VERSION;
    readonly psi: number | null;
    readonly status: PsiDriftStatus;
    readonly binCount: number;
    readonly bins: readonly PsiBinDetail[];
    readonly expectedCount: number;
    readonly actualCount: number;
    readonly droppedExpectedCount: number;
    readonly droppedActualCount: number;
}

export type DeteriorationAlertCode =
    | 'EXPECTANCY_DROP'
    | 'DRAWDOWN_BREACH'
    | 'FALSE_POSITIVE_SPIKE'
    | 'BRIER_DEGRADATION'
    | 'DATA_DRIFT';

export type DeteriorationSeverity = 'WARNING' | 'CRITICAL';

export interface DeteriorationThresholds {
    /** Minimum USD drop in expectancy (baseline - recent) to emit EXPECTANCY_DROP (default 50). */
    readonly maxExpectancyDropUsd?: number;
    /** Minimum R drop in expectancy (baseline - recent) to emit EXPECTANCY_DROP (default 0.25). */
    readonly maxExpectancyDropR?: number;
    /** Max allowed drawdown fraction [0, 1] before emitting DRAWDOWN_BREACH (default 0.10). */
    readonly maxDrawdownPct?: number;
    /** Optional max allowed drawdown in USD before emitting DRAWDOWN_BREACH. */
    readonly maxDrawdownUsd?: number;
    /** Minimum increase in false positive rate (recent - baseline) to emit FALSE_POSITIVE_SPIKE (default 0.15). */
    readonly maxFalsePositiveSpike?: number;
    /** Minimum increase in Brier score (recent - baseline) to emit BRIER_DEGRADATION (default 0.05). */
    readonly maxBrierDegradation?: number;
    /** PSI threshold for WARNING DATA_DRIFT (default 0.10). */
    readonly psiWarningThreshold?: number;
    /** PSI threshold for CRITICAL DATA_DRIFT (default 0.25). */
    readonly psiCriticalThreshold?: number;
    /** Optional PSI value override (otherwise uses recentMetrics.psi if finite). */
    readonly psiValue?: number | null;
    /** Optional minimum recent settled sample count required for performance alerts (default 1). */
    readonly minRecentSamples?: number;
    /** Optional timestamp stamped on the report. */
    readonly evaluatedAtMs?: number;
}

export interface DeteriorationAlert {
    readonly code: DeteriorationAlertCode;
    readonly severity: DeteriorationSeverity;
    readonly observedValue: number;
    readonly baselineValue: number | null;
    readonly threshold: number;
    readonly delta: number | null;
    readonly message: string;
}

export interface DeteriorationReport {
    readonly version: typeof CONTINUOUS_EVAL_VERSION;
    readonly healthy: boolean;
    readonly hasCriticalAlert: boolean;
    readonly alerts: readonly DeteriorationAlert[];
    readonly evaluatedAtMs: number | null;
}

interface ResolvedSettledTrade {
    readonly id: string;
    readonly timestampMs: number;
    readonly netPnlUsd: number;
    readonly totalCostUsd: number;
    readonly riskUsd: number | null;
    readonly maeUsd: number | null;
    readonly mfeUsd: number | null;
    readonly predictedPositive: boolean | null;
}

function isFiniteNumber(value: unknown): value is number {
    return typeof value === 'number' && Number.isFinite(value);
}

function clamp(value: number, min: number, max: number): number {
    if (value < min) return min;
    if (value > max) return max;
    return value;
}

/**
 * Computes a two-sided 95% Wilson score confidence interval for a binomial proportion.
 * Returns null for invalid counts or empty denominator.
 */
export function computeWilson95Ci(
    successes: number,
    total: number,
): WilsonConfidenceInterval | null {
    if (
        !isFiniteNumber(successes) ||
        !isFiniteNumber(total) ||
        total <= 0 ||
        successes < 0 ||
        successes > total
    ) {
        return null;
    }

    const p = successes / total;
    const z = WILSON_Z_95;
    const z2 = z * z;
    const denom = 1 + z2 / total;
    const center = (p + z2 / (2 * total)) / denom;
    const varianceTerm = (p * (1 - p) + z2 / (4 * total)) / total;
    const margin = (z / denom) * Math.sqrt(Math.max(0, varianceTerm));

    return {
        lower: clamp(center - margin, 0, 1),
        upper: clamp(center + margin, 0, 1),
        center: clamp(center, 0, 1),
        level: 0.95,
    };
}

function resolveTradeCosts(trade: EvalTradeRecord): number | null {
    const fees = trade.feesUsd ?? 0;
    const slippage = trade.slippageUsd ?? 0;
    const funding = trade.fundingUsd ?? 0;

    if (!isFiniteNumber(fees) || !isFiniteNumber(slippage) || !isFiniteNumber(funding)) {
        return null;
    }
    return fees + slippage + funding;
}

function resolveNetPnlUsd(
    trade: EvalTradeRecord,
): { readonly netPnlUsd: number; readonly totalCostUsd: number } | null {
    const explicitCosts = resolveTradeCosts(trade);
    if (explicitCosts === null) {
        return null;
    }

    if (isFiniteNumber(trade.netPnlUsd)) {
        return { netPnlUsd: trade.netPnlUsd, totalCostUsd: explicitCosts };
    }

    if (isFiniteNumber(trade.grossPnlUsd)) {
        return {
            netPnlUsd: trade.grossPnlUsd - explicitCosts,
            totalCostUsd: explicitCosts,
        };
    }

    return null;
}

function computeProfitFactor(grossProfitUsd: number, grossLossUsd: number): ProfitFactorResult {
    if (grossLossUsd > 0) {
        const value = grossProfitUsd / grossLossUsd;
        return {
            value,
            isInfiniteZeroLoss: false,
            label: value.toFixed(2),
        };
    }
    if (grossProfitUsd > 0 && grossLossUsd === 0) {
        return {
            value: null,
            isInfiniteZeroLoss: true,
            label: 'INF (0 losses)',
        };
    }
    return {
        value: null,
        isInfiniteZeroLoss: false,
        label: 'UNAVAILABLE',
    };
}

function normalizeBinaryOutcome(outcome: EvalPredictionRecord['outcome']): 0 | 1 | null {
    if (outcome === 1 || outcome === true) return 1;
    if (outcome === 0 || outcome === false) return 0;
    return null;
}

/**
 * Computes I.01 continuous evaluation metrics across settled trades and optional
 * probabilistic predictions.
 *
 * Strictly separates UNRESOLVED, MISSING_DATA, and future-dated records from
 * settled denominator counts so performance metrics are never silently diluted.
 */
export function computeContinuousEvalMetrics(
    trades: readonly EvalTradeRecord[],
    predictions: readonly EvalPredictionRecord[] = [],
    options: ContinuousEvalOptions = {},
): ContinuousEvalMetrics {
    const hasExplicitInitialEquity = options.initialEquityUsd !== undefined;
    const validInitialEquity =
        hasExplicitInitialEquity
            ? isFiniteNumber(options.initialEquityUsd) && options.initialEquityUsd > 0
                ? options.initialEquityUsd
                : null
            : DEFAULT_INITIAL_EQUITY_USD;

    const asOfMs =
        options.asOfTimestampMs !== undefined && isFiniteNumber(options.asOfTimestampMs)
            ? options.asOfTimestampMs
            : null;
    const treatZeroPnlAsLossForFpr = options.treatZeroPnlAsLossForFpr === true;

    const settled: ResolvedSettledTrade[] = [];
    let unresolvedCount = 0;
    let missingDataCount = 0;
    let futureExcludedCount = 0;

    for (const trade of trades) {
        if (!trade || typeof trade !== 'object') {
            missingDataCount += 1;
            continue;
        }
        if (trade.status === 'UNRESOLVED') {
            unresolvedCount += 1;
            continue;
        }
        if (trade.status === 'MISSING_DATA') {
            missingDataCount += 1;
            continue;
        }
        if (trade.status !== 'SETTLED') {
            missingDataCount += 1;
            continue;
        }
        if (!isFiniteNumber(trade.timestampMs)) {
            missingDataCount += 1;
            continue;
        }
        if (asOfMs !== null && trade.timestampMs > asOfMs) {
            futureExcludedCount += 1;
            missingDataCount += 1;
            continue;
        }

        const pnl = resolveNetPnlUsd(trade);
        if (pnl === null) {
            missingDataCount += 1;
            continue;
        }

        const riskUsd =
            isFiniteNumber(trade.riskUsd) && trade.riskUsd > 0 ? trade.riskUsd : null;
        const maeUsd = isFiniteNumber(trade.maeUsd) ? Math.abs(trade.maeUsd) : null;
        const mfeUsd =
            isFiniteNumber(trade.mfeUsd) && trade.mfeUsd >= 0 ? trade.mfeUsd : null;
        const predictedPositive =
            typeof trade.predictedPositive === 'boolean' ? trade.predictedPositive : null;

        settled.push({
            id: typeof trade.id === 'string' ? trade.id : '',
            timestampMs: trade.timestampMs,
            netPnlUsd: pnl.netPnlUsd,
            totalCostUsd: pnl.totalCostUsd,
            riskUsd,
            maeUsd,
            mfeUsd,
            predictedPositive,
        });
    }

    // Chronological sort for accurate drawdown curve.
    settled.sort((a, b) => {
        if (a.timestampMs !== b.timestampMs) return a.timestampMs - b.timestampMs;
        return a.id.localeCompare(b.id);
    });

    const sampleSize = settled.length;
    let winCount = 0;
    let lossCount = 0;
    let breakevenCount = 0;
    let grossProfitUsd = 0;
    let grossLossUsd = 0;
    let totalNetPnlUsd = 0;
    let totalCostsUsd = 0;

    let rSum = 0;
    let rSampleSize = 0;
    let maeSum = 0;
    let maeSampleSize = 0;
    let mfeSum = 0;
    let mfeSampleSize = 0;

    let peakEquity = validInitialEquity ?? 0;
    let currentEquity = validInitialEquity ?? 0;
    let maxDrawdownUsd = 0;
    let maxDrawdownPct = validInitialEquity !== null ? 0 : null;

    let hasExplicitNegatives = false;
    let classicalFp = 0;
    let classicalTn = 0;

    for (const trade of settled) {
        totalNetPnlUsd += trade.netPnlUsd;
        totalCostsUsd += trade.totalCostUsd;

        if (trade.netPnlUsd > 0) {
            winCount += 1;
            grossProfitUsd += trade.netPnlUsd;
        } else if (trade.netPnlUsd < 0) {
            lossCount += 1;
            grossLossUsd += Math.abs(trade.netPnlUsd);
        } else {
            breakevenCount += 1;
        }

        if (trade.riskUsd !== null) {
            rSum += trade.netPnlUsd / trade.riskUsd;
            rSampleSize += 1;
        }
        if (trade.maeUsd !== null) {
            maeSum += trade.maeUsd;
            maeSampleSize += 1;
        }
        if (trade.mfeUsd !== null) {
            mfeSum += trade.mfeUsd;
            mfeSampleSize += 1;
        }

        currentEquity += trade.netPnlUsd;
        if (currentEquity > peakEquity) {
            peakEquity = currentEquity;
        }
        const ddUsd = peakEquity - currentEquity;
        if (ddUsd > maxDrawdownUsd) {
            maxDrawdownUsd = ddUsd;
        }
        if (maxDrawdownPct !== null && peakEquity > 0) {
            const ddPct = ddUsd / peakEquity;
            if (ddPct > maxDrawdownPct) {
                maxDrawdownPct = ddPct;
            }
        }

        const isFailure = treatZeroPnlAsLossForFpr
            ? trade.netPnlUsd <= 0
            : trade.netPnlUsd < 0;

        if (trade.predictedPositive === false) {
            hasExplicitNegatives = true;
            if (isFailure) {
                classicalTn += 1;
            }
        } else if (trade.predictedPositive === true && isFailure) {
            classicalFp += 1;
        }
    }

    const expectancyUsd = sampleSize > 0 ? totalNetPnlUsd / sampleSize : null;
    const expectancyR = rSampleSize > 0 ? rSum / rSampleSize : null;
    const profitFactor = computeProfitFactor(grossProfitUsd, grossLossUsd);
    const meanMaeUsd = maeSampleSize > 0 ? maeSum / maeSampleSize : null;
    const meanMfeUsd = mfeSampleSize > 0 ? mfeSum / mfeSampleSize : null;
    const winRate = sampleSize > 0 ? winCount / sampleSize : null;
    const winRateCi95 = sampleSize > 0 ? computeWilson95Ci(winCount, sampleSize) : null;

    let falsePositiveRate: number | null = null;
    let falsePositiveCount = 0;
    let falsePositiveDefinition: FalsePositiveDefinition = 'UNAVAILABLE';

    if (sampleSize > 0) {
        if (hasExplicitNegatives) {
            falsePositiveDefinition = 'CLASSICAL_FP_OVER_ACTUAL_NEGATIVES';
            falsePositiveCount = classicalFp;
            const actualNegatives = classicalFp + classicalTn;
            falsePositiveRate = actualNegatives > 0 ? classicalFp / actualNegatives : null;
        } else {
            falsePositiveDefinition = 'FAILED_SIGNAL_RATE';
            falsePositiveCount = treatZeroPnlAsLossForFpr
                ? lossCount + breakevenCount
                : lossCount;
            falsePositiveRate = falsePositiveCount / sampleSize;
        }
    }

    // Brier score over valid settled probabilistic predictions.
    let brierSum = 0;
    let brierSampleSize = 0;
    let unresolvedPredictionCount = 0;
    let missingPredictionCount = 0;

    for (const pred of predictions) {
        if (!pred || typeof pred !== 'object') {
            missingPredictionCount += 1;
            continue;
        }
        if (pred.status === 'UNRESOLVED') {
            unresolvedPredictionCount += 1;
            continue;
        }
        if (pred.status === 'MISSING_DATA') {
            missingPredictionCount += 1;
            continue;
        }
        if (!isFiniteNumber(pred.timestampMs)) {
            missingPredictionCount += 1;
            continue;
        }
        if (asOfMs !== null && pred.timestampMs > asOfMs) {
            missingPredictionCount += 1;
            continue;
        }
        if (
            !isFiniteNumber(pred.probability) ||
            pred.probability < 0 ||
            pred.probability > 1
        ) {
            missingPredictionCount += 1;
            continue;
        }
        const y = normalizeBinaryOutcome(pred.outcome);
        if (y === null) {
            if (pred.outcome === null && pred.status === undefined) {
                unresolvedPredictionCount += 1;
            } else {
                missingPredictionCount += 1;
            }
            continue;
        }
        const diff = pred.probability - y;
        brierSum += diff * diff;
        brierSampleSize += 1;
    }

    const brierScore = brierSampleSize > 0 ? brierSum / brierSampleSize : null;

    return {
        version: CONTINUOUS_EVAL_VERSION,
        expectancyUsd,
        expectancyR,
        rSampleSize,
        profitFactor,
        maxDrawdownUsd,
        maxDrawdownPct,
        meanMaeUsd,
        maeSampleSize,
        meanMfeUsd,
        mfeSampleSize,
        winRate,
        winRateCi95,
        falsePositiveRate,
        falsePositiveCount,
        falsePositiveDefinition,
        brierScore,
        brierSampleSize,
        sampleSize,
        winCount,
        lossCount,
        breakevenCount,
        unresolvedCount,
        missingDataCount,
        futureExcludedCount,
        unresolvedPredictionCount,
        missingPredictionCount,
        grossProfitUsd,
        grossLossUsd,
        totalNetPnlUsd,
        totalCostsUsd,
    };
}

function extractDimensionKey(trade: EvalTradeRecord, dimension: EvalSliceDimension): string | null {
    const raw = trade[dimension];
    if (typeof raw !== 'string') return null;
    const trimmed = raw.trim();
    return trimmed.length > 0 ? trimmed : null;
}

/**
 * Slices strategy and baseline trade performance across a single evaluation dimension.
 *
 * Marks slices with settled sampleSize < minSliceSamples (default 20) as
 * INSUFFICIENT_EVIDENCE and reports net expectancy delta after fees, slippage, and funding.
 */
export function slicePerformanceByDimension(
    trades: readonly EvalTradeRecord[],
    baselineTrades: readonly EvalTradeRecord[],
    dimension: EvalSliceDimension,
    options: SliceEvalOptions = {},
): SlicedPerformanceReport {
    const minSliceSamples =
        isFiniteNumber(options.minSliceSamples) && options.minSliceSamples >= 1
            ? Math.floor(options.minSliceSamples)
            : DEFAULT_MIN_SLICE_SAMPLES;
    const includeUnclassified = options.includeUnclassified !== false;

    const evalOptions: ContinuousEvalOptions = {
        initialEquityUsd: options.initialEquityUsd,
        asOfTimestampMs: options.asOfTimestampMs,
    };

    const strategyBuckets = new Map<string, EvalTradeRecord[]>();
    const baselineBuckets = new Map<string, EvalTradeRecord[]>();
    const allKeys = new Set<string>();

    const bucketAdd = (
        map: Map<string, EvalTradeRecord[]>,
        key: string,
        trade: EvalTradeRecord,
    ) => {
        const list = map.get(key);
        if (list) {
            list.push(trade);
        } else {
            map.set(key, [trade]);
        }
        allKeys.add(key);
    };

    for (const trade of trades) {
        const rawKey = extractDimensionKey(trade, dimension);
        if (rawKey === null) {
            if (includeUnclassified) {
                bucketAdd(strategyBuckets, 'UNKNOWN', trade);
            }
        } else {
            bucketAdd(strategyBuckets, rawKey, trade);
        }
    }

    for (const trade of baselineTrades) {
        const rawKey = extractDimensionKey(trade, dimension);
        if (rawKey === null) {
            if (includeUnclassified) {
                bucketAdd(baselineBuckets, 'UNKNOWN', trade);
            }
        } else {
            bucketAdd(baselineBuckets, rawKey, trade);
        }
    }

    const sortedKeys = Array.from(allKeys).sort((a, b) => a.localeCompare(b));
    const slices: DimensionSliceResult[] = [];

    for (const sliceKey of sortedKeys) {
        const stratRows = strategyBuckets.get(sliceKey) ?? [];
        const baseRows = baselineBuckets.get(sliceKey) ?? [];

        const strategyMetrics = computeContinuousEvalMetrics(stratRows, [], evalOptions);
        const baselineMetrics = computeContinuousEvalMetrics(baseRows, [], evalOptions);

        const totalStratRows = stratRows.length;
        const totalBaseRows = baseRows.length;
        const coverageRatio =
            totalStratRows > 0 ? strategyMetrics.sampleSize / totalStratRows : 0;
        const baselineCoverageRatio =
            totalBaseRows > 0 ? baselineMetrics.sampleSize / totalBaseRows : 0;

        const expectancyDeltaUsd =
            strategyMetrics.expectancyUsd !== null && baselineMetrics.expectancyUsd !== null
                ? strategyMetrics.expectancyUsd - baselineMetrics.expectancyUsd
                : null;
        const expectancyDeltaR =
            strategyMetrics.expectancyR !== null && baselineMetrics.expectancyR !== null
                ? strategyMetrics.expectancyR - baselineMetrics.expectancyR
                : null;

        const status: 'EVALUATED' | 'INSUFFICIENT_EVIDENCE' =
            strategyMetrics.sampleSize >= minSliceSamples
                ? 'EVALUATED'
                : 'INSUFFICIENT_EVIDENCE';
        const baselineInsufficientEvidence = baselineMetrics.sampleSize < minSliceSamples;

        slices.push({
            sliceKey,
            status,
            baselineInsufficientEvidence,
            strategyMetrics,
            baselineMetrics,
            expectancyDeltaUsd,
            expectancyDeltaR,
            coverageRatio,
            baselineCoverageRatio,
            strategyCostsUsd: strategyMetrics.totalCostsUsd,
            baselineCostsUsd: baselineMetrics.totalCostsUsd,
        });
    }

    return {
        version: CONTINUOUS_EVAL_VERSION,
        dimension,
        minSliceSamples,
        slices,
        overallStrategyMetrics: computeContinuousEvalMetrics(trades, [], evalOptions),
        overallBaselineMetrics: computeContinuousEvalMetrics(baselineTrades, [], evalOptions),
    };
}

function buildPsiEdges(sortedExpected: readonly number[], targetBins: number): number[] {
    const minVal = sortedExpected[0];
    const maxVal = sortedExpected[sortedExpected.length - 1];
    if (minVal === maxVal) {
        return [-Infinity, minVal, Infinity];
    }

    // Quantile-based inner cutpoints from the expected (reference) distribution.
    const innerEdges: number[] = [];
    for (let i = 1; i < targetBins; i += 1) {
        const rank = (i / targetBins) * (sortedExpected.length - 1);
        const lo = Math.floor(rank);
        const hi = Math.ceil(rank);
        const frac = rank - lo;
        const cut = sortedExpected[lo] + frac * (sortedExpected[hi] - sortedExpected[lo]);
        if (
            cut > minVal &&
            cut < maxVal &&
            (innerEdges.length === 0 || cut > innerEdges[innerEdges.length - 1])
        ) {
            innerEdges.push(cut);
        }
    }

    if (innerEdges.length > 0) {
        return [-Infinity, ...innerEdges, Infinity];
    }

    // Fallback to equal-width edges when quantiles collapse on heavily tied values.
    const step = (maxVal - minVal) / targetBins;
    const eqInner: number[] = [];
    for (let i = 1; i < targetBins; i += 1) {
        const cut = minVal + i * step;
        if (cut > minVal && cut < maxVal) {
            eqInner.push(cut);
        }
    }
    return [-Infinity, ...eqInner, Infinity];
}

function classifyPsi(psi: number): PsiDriftStatus {
    if (psi < 0.1) return 'STABLE';
    if (psi < 0.25) return 'MODERATE_SHIFT';
    return 'SIGNIFICANT_DRIFT';
}

/**
 * Computes the Population Stability Index (PSI) between expected (reference) and
 * actual (recent) numeric feature distributions.
 *
 * Thresholds:
 * - PSI < 0.10: STABLE
 * - 0.10 <= PSI < 0.25: MODERATE_SHIFT
 * - PSI >= 0.25: SIGNIFICANT_DRIFT
 */
export function computePopulationStabilityIndex(
    expectedValues: readonly number[],
    actualValues: readonly number[],
    bins: number = DEFAULT_PSI_BINS,
): PopulationStabilityResult {
    const cleanExpected: number[] = [];
    let droppedExpectedCount = 0;
    for (const v of expectedValues) {
        if (isFiniteNumber(v)) {
            cleanExpected.push(v);
        } else {
            droppedExpectedCount += 1;
        }
    }

    const cleanActual: number[] = [];
    let droppedActualCount = 0;
    for (const v of actualValues) {
        if (isFiniteNumber(v)) {
            cleanActual.push(v);
        } else {
            droppedActualCount += 1;
        }
    }

    const requestedBins =
        isFiniteNumber(bins) && bins >= 2 ? Math.floor(bins) : DEFAULT_PSI_BINS;

    if (cleanExpected.length === 0 || cleanActual.length === 0) {
        return {
            version: CONTINUOUS_EVAL_VERSION,
            psi: null,
            status: 'INSUFFICIENT_DATA',
            binCount: 0,
            bins: [],
            expectedCount: cleanExpected.length,
            actualCount: cleanActual.length,
            droppedExpectedCount,
            droppedActualCount,
        };
    }

    const sortedExpected = [...cleanExpected].sort((a, b) => a - b);
    const minVal = sortedExpected[0];
    const maxVal = sortedExpected[sortedExpected.length - 1];

    // Special exact handling for constant reference distributions.
    if (minVal === maxVal) {
        const below = cleanActual.filter((v) => v < minVal).length;
        const equal = cleanActual.filter((v) => v === minVal).length;
        const above = cleanActual.filter((v) => v > minVal).length;
        if (below === 0 && above === 0) {
            return {
                version: CONTINUOUS_EVAL_VERSION,
                psi: 0,
                status: 'STABLE',
                binCount: 1,
                bins: [
                    {
                        lowerEdge: minVal,
                        upperEdge: maxVal,
                        expectedCount: cleanExpected.length,
                        actualCount: equal,
                        expectedShare: 1,
                        actualShare: 1,
                        contribution: 0,
                    },
                ],
                expectedCount: cleanExpected.length,
                actualCount: cleanActual.length,
                droppedExpectedCount,
                droppedActualCount,
            };
        }
        const rawBuckets = [
            { lowerEdge: -Infinity, upperEdge: minVal, exp: 0, act: below },
            { lowerEdge: minVal, upperEdge: minVal, exp: cleanExpected.length, act: equal },
            { lowerEdge: minVal, upperEdge: Infinity, exp: 0, act: above },
        ];
        const binDetails: PsiBinDetail[] = [];
        let psi = 0;
        for (const b of rawBuckets) {
            const pRaw = b.exp / cleanExpected.length;
            const qRaw = b.act / cleanActual.length;
            const p = pRaw === 0 ? PSI_EPSILON : pRaw;
            const q = qRaw === 0 ? PSI_EPSILON : qRaw;
            const contribution = pRaw === qRaw ? 0 : (q - p) * Math.log(q / p);
            psi += contribution;
            binDetails.push({
                lowerEdge: b.lowerEdge,
                upperEdge: b.upperEdge,
                expectedCount: b.exp,
                actualCount: b.act,
                expectedShare: pRaw,
                actualShare: qRaw,
                contribution,
            });
        }
        return {
            version: CONTINUOUS_EVAL_VERSION,
            psi,
            status: classifyPsi(psi),
            binCount: binDetails.length,
            bins: binDetails,
            expectedCount: cleanExpected.length,
            actualCount: cleanActual.length,
            droppedExpectedCount,
            droppedActualCount,
        };
    }

    const edges = buildPsiEdges(sortedExpected, requestedBins);
    const numBins = edges.length - 1;
    const expectedCounts = new Array<number>(numBins).fill(0);
    const actualCounts = new Array<number>(numBins).fill(0);

    const findBin = (value: number): number => {
        for (let i = 0; i < numBins; i += 1) {
            if (i === numBins - 1) return i;
            if (value <= edges[i + 1]) return i;
        }
        return numBins - 1;
    };

    for (const v of cleanExpected) {
        expectedCounts[findBin(v)] += 1;
    }
    for (const v of cleanActual) {
        actualCounts[findBin(v)] += 1;
    }

    const binDetails: PsiBinDetail[] = [];
    let psi = 0;

    for (let i = 0; i < numBins; i += 1) {
        const expShareRaw = expectedCounts[i] / cleanExpected.length;
        const actShareRaw = actualCounts[i] / cleanActual.length;
        const p = expShareRaw === 0 ? PSI_EPSILON : expShareRaw;
        const q = actShareRaw === 0 ? PSI_EPSILON : actShareRaw;
        const contribution = expShareRaw === actShareRaw ? 0 : (q - p) * Math.log(q / p);
        psi += contribution;
        binDetails.push({
            lowerEdge: edges[i],
            upperEdge: edges[i + 1],
            expectedCount: expectedCounts[i],
            actualCount: actualCounts[i],
            expectedShare: expShareRaw,
            actualShare: actShareRaw,
            contribution,
        });
    }

    return {
        version: CONTINUOUS_EVAL_VERSION,
        psi,
        status: classifyPsi(psi),
        binCount: numBins,
        bins: binDetails,
        expectedCount: cleanExpected.length,
        actualCount: cleanActual.length,
        droppedExpectedCount,
        droppedActualCount,
    };
}

/**
 * Compares recent continuous evaluation metrics against a reference baseline and emits
 * structured deterioration alerts for controlled degradation monitoring.
 */
export function detectPerformanceDeterioration(
    recentMetrics: ContinuousEvalMetrics,
    baselineMetrics: ContinuousEvalMetrics,
    thresholds: DeteriorationThresholds = {},
): DeteriorationReport {
    const maxExpectancyDropUsd =
        isFiniteNumber(thresholds.maxExpectancyDropUsd) && thresholds.maxExpectancyDropUsd >= 0
            ? thresholds.maxExpectancyDropUsd
            : 50;
    const maxExpectancyDropR =
        isFiniteNumber(thresholds.maxExpectancyDropR) && thresholds.maxExpectancyDropR >= 0
            ? thresholds.maxExpectancyDropR
            : 0.25;
    const maxDrawdownPct =
        isFiniteNumber(thresholds.maxDrawdownPct) && thresholds.maxDrawdownPct >= 0
            ? thresholds.maxDrawdownPct
            : 0.1;
    const maxDrawdownUsd =
        isFiniteNumber(thresholds.maxDrawdownUsd) && thresholds.maxDrawdownUsd >= 0
            ? thresholds.maxDrawdownUsd
            : null;
    const maxFalsePositiveSpike =
        isFiniteNumber(thresholds.maxFalsePositiveSpike) && thresholds.maxFalsePositiveSpike >= 0
            ? thresholds.maxFalsePositiveSpike
            : 0.15;
    const maxBrierDegradation =
        isFiniteNumber(thresholds.maxBrierDegradation) && thresholds.maxBrierDegradation >= 0
            ? thresholds.maxBrierDegradation
            : 0.05;
    const psiWarningThreshold =
        isFiniteNumber(thresholds.psiWarningThreshold) && thresholds.psiWarningThreshold >= 0
            ? thresholds.psiWarningThreshold
            : 0.1;
    const psiCriticalThreshold =
        isFiniteNumber(thresholds.psiCriticalThreshold) && thresholds.psiCriticalThreshold >= 0
            ? thresholds.psiCriticalThreshold
            : 0.25;
    const minRecentSamples =
        isFiniteNumber(thresholds.minRecentSamples) && thresholds.minRecentSamples >= 0
            ? Math.floor(thresholds.minRecentSamples)
            : 1;

    const alerts: DeteriorationAlert[] = [];
    const hasEnoughRecentSamples = recentMetrics.sampleSize >= minRecentSamples;

    // 1. EXPECTANCY_DROP (USD or R)
    if (hasEnoughRecentSamples) {
        let expectancyTriggered = false;
        if (
            isFiniteNumber(recentMetrics.expectancyUsd) &&
            isFiniteNumber(baselineMetrics.expectancyUsd)
        ) {
            const dropUsd = baselineMetrics.expectancyUsd - recentMetrics.expectancyUsd;
            if (dropUsd >= maxExpectancyDropUsd) {
                const severity: DeteriorationSeverity =
                    dropUsd >= maxExpectancyDropUsd * 2 || recentMetrics.expectancyUsd < 0
                        ? 'CRITICAL'
                        : 'WARNING';
                alerts.push({
                    code: 'EXPECTANCY_DROP',
                    severity,
                    observedValue: recentMetrics.expectancyUsd,
                    baselineValue: baselineMetrics.expectancyUsd,
                    threshold: maxExpectancyDropUsd,
                    delta: -dropUsd,
                    message: `Net expectancy dropped by $${dropUsd.toFixed(2)} (baseline $${baselineMetrics.expectancyUsd.toFixed(2)} -> recent $${recentMetrics.expectancyUsd.toFixed(2)}).`,
                });
                expectancyTriggered = true;
            }
        }
        if (
            !expectancyTriggered &&
            isFiniteNumber(recentMetrics.expectancyR) &&
            isFiniteNumber(baselineMetrics.expectancyR)
        ) {
            const dropR = baselineMetrics.expectancyR - recentMetrics.expectancyR;
            if (dropR >= maxExpectancyDropR) {
                const severity: DeteriorationSeverity =
                    dropR >= maxExpectancyDropR * 2 || recentMetrics.expectancyR < 0
                        ? 'CRITICAL'
                        : 'WARNING';
                alerts.push({
                    code: 'EXPECTANCY_DROP',
                    severity,
                    observedValue: recentMetrics.expectancyR,
                    baselineValue: baselineMetrics.expectancyR,
                    threshold: maxExpectancyDropR,
                    delta: -dropR,
                    message: `Expectancy in R dropped by ${dropR.toFixed(2)}R (baseline ${baselineMetrics.expectancyR.toFixed(2)}R -> recent ${recentMetrics.expectancyR.toFixed(2)}R).`,
                });
            }
        }

        // 2. DRAWDOWN_BREACH
        const pctBreached =
            isFiniteNumber(recentMetrics.maxDrawdownPct) &&
            recentMetrics.maxDrawdownPct >= maxDrawdownPct;
        const usdBreached =
            maxDrawdownUsd !== null &&
            isFiniteNumber(recentMetrics.maxDrawdownUsd) &&
            recentMetrics.maxDrawdownUsd >= maxDrawdownUsd;

        if (pctBreached) {
            const ddPct = recentMetrics.maxDrawdownPct as number;
            const severity: DeteriorationSeverity =
                ddPct >= maxDrawdownPct * 1.5 ? 'CRITICAL' : 'WARNING';
            alerts.push({
                code: 'DRAWDOWN_BREACH',
                severity,
                observedValue: ddPct,
                baselineValue: isFiniteNumber(baselineMetrics.maxDrawdownPct)
                    ? baselineMetrics.maxDrawdownPct
                    : null,
                threshold: maxDrawdownPct,
                delta: isFiniteNumber(baselineMetrics.maxDrawdownPct)
                    ? ddPct - baselineMetrics.maxDrawdownPct
                    : null,
                message: `Max drawdown ${(ddPct * 100).toFixed(2)}% breached threshold ${(maxDrawdownPct * 100).toFixed(2)}%.`,
            });
        } else if (usdBreached && maxDrawdownUsd !== null) {
            const ddUsd = recentMetrics.maxDrawdownUsd;
            const severity: DeteriorationSeverity =
                ddUsd >= maxDrawdownUsd * 1.5 ? 'CRITICAL' : 'WARNING';
            alerts.push({
                code: 'DRAWDOWN_BREACH',
                severity,
                observedValue: ddUsd,
                baselineValue: isFiniteNumber(baselineMetrics.maxDrawdownUsd)
                    ? baselineMetrics.maxDrawdownUsd
                    : null,
                threshold: maxDrawdownUsd,
                delta: isFiniteNumber(baselineMetrics.maxDrawdownUsd)
                    ? ddUsd - baselineMetrics.maxDrawdownUsd
                    : null,
                message: `Max drawdown $${ddUsd.toFixed(2)} breached USD threshold $${maxDrawdownUsd.toFixed(2)}.`,
            });
        }

        // 3. FALSE_POSITIVE_SPIKE
        if (
            isFiniteNumber(recentMetrics.falsePositiveRate) &&
            isFiniteNumber(baselineMetrics.falsePositiveRate)
        ) {
            const spike = recentMetrics.falsePositiveRate - baselineMetrics.falsePositiveRate;
            if (spike >= maxFalsePositiveSpike) {
                const severity: DeteriorationSeverity =
                    spike >= maxFalsePositiveSpike * 2 ? 'CRITICAL' : 'WARNING';
                alerts.push({
                    code: 'FALSE_POSITIVE_SPIKE',
                    severity,
                    observedValue: recentMetrics.falsePositiveRate,
                    baselineValue: baselineMetrics.falsePositiveRate,
                    threshold: maxFalsePositiveSpike,
                    delta: spike,
                    message: `False positive rate spiked by ${(spike * 100).toFixed(1)}pp (baseline ${(baselineMetrics.falsePositiveRate * 100).toFixed(1)}% -> recent ${(recentMetrics.falsePositiveRate * 100).toFixed(1)}%).`,
                });
            }
        }
    }

    // 4. BRIER_DEGRADATION (evaluated independently of trade sampleSize when predictions exist)
    if (
        isFiniteNumber(recentMetrics.brierScore) &&
        isFiniteNumber(baselineMetrics.brierScore)
    ) {
        const brierIncrease = recentMetrics.brierScore - baselineMetrics.brierScore;
        if (brierIncrease >= maxBrierDegradation) {
            const severity: DeteriorationSeverity =
                brierIncrease >= maxBrierDegradation * 2 || recentMetrics.brierScore >= 0.25
                    ? 'CRITICAL'
                    : 'WARNING';
            alerts.push({
                code: 'BRIER_DEGRADATION',
                severity,
                observedValue: recentMetrics.brierScore,
                baselineValue: baselineMetrics.brierScore,
                threshold: maxBrierDegradation,
                delta: brierIncrease,
                message: `Brier score degraded by +${brierIncrease.toFixed(4)} (baseline ${baselineMetrics.brierScore.toFixed(4)} -> recent ${recentMetrics.brierScore.toFixed(4)}).`,
            });
        }
    }

    // 5. DATA_DRIFT (via thresholds.psiValue or recentMetrics.psi)
    const psiValue =
        thresholds.psiValue !== undefined
            ? thresholds.psiValue
            : recentMetrics.psi;
    if (isFiniteNumber(psiValue) && psiValue >= psiWarningThreshold) {
        const isCritical = psiValue >= psiCriticalThreshold;
        alerts.push({
            code: 'DATA_DRIFT',
            severity: isCritical ? 'CRITICAL' : 'WARNING',
            observedValue: psiValue,
            baselineValue: isFiniteNumber(baselineMetrics.psi) ? baselineMetrics.psi : null,
            threshold: isCritical ? psiCriticalThreshold : psiWarningThreshold,
            delta: isFiniteNumber(baselineMetrics.psi)
                ? psiValue - baselineMetrics.psi
                : psiValue,
            message: isCritical
                ? `Significant feature data drift detected (PSI ${psiValue.toFixed(3)} >= ${psiCriticalThreshold.toFixed(2)}).`
                : `Moderate feature shift detected (PSI ${psiValue.toFixed(3)} >= ${psiWarningThreshold.toFixed(2)}).`,
        });
    }

    const hasCriticalAlert = alerts.some((alert) => alert.severity === 'CRITICAL');

    return {
        version: CONTINUOUS_EVAL_VERSION,
        healthy: alerts.length === 0,
        hasCriticalAlert,
        alerts,
        evaluatedAtMs:
            thresholds.evaluatedAtMs !== undefined && isFiniteNumber(thresholds.evaluatedAtMs)
                ? thresholds.evaluatedAtMs
                : null,
    };
}
