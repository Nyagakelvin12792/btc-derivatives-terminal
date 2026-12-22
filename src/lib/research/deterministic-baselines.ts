import type { OutcomeLabel } from './outcome-labeling';

export const DETERMINISTIC_BASELINES_VERSION = 'E08-v1' as const;

export type BaselineId =
    | 'PRICE_ONLY_BASELINE'
    | 'DETERMINISTIC_AMT_RULE_BASELINE';

export type BaselineEvaluationStatus = 'EVALUATED' | 'INSUFFICIENT_EVIDENCE';

export interface BaselineEvaluationSampleV1 {
    readonly id: string;
    readonly timestampMs: number;
    readonly regime: string;
    readonly venue: string;
    readonly timeframe: string;
    readonly label: OutcomeLabel;
    readonly grossReturnBps: number | null;
    readonly holdingDurationMs: number;
    readonly requestedNotionalUsd?: number;
    readonly availableVolumeUsd?: number;
    /** Optional explicit price-only trigger override. When omitted, uses price-only geometry fields. */
    readonly priceOnlySignal?: boolean;
    readonly distanceToLevelBps?: number;
    readonly priorRejections?: number;
    /** Optional explicit AMT rule trigger override. When omitted, uses AMT/orderflow fields. */
    readonly amtRuleSignal?: boolean;
    readonly hasAbsorption?: boolean;
    readonly hasRejection?: boolean;
    readonly withinValueAreaEdge?: boolean;
    readonly conflictingAcceptance?: boolean;
}

export interface DeterministicBaselineConfigV1 {
    readonly feeBps: number;
    readonly slippageBps: number;
    readonly fundingBpsPer8h: number;
    readonly maxVolumeParticipation: number;
    readonly defaultNotionalUsd?: number;
    readonly minSamples?: number;
    readonly priceOnlyMaxEntryDistanceBps?: number;
    readonly priceOnlyMinPriorRejections?: number;
}

export interface BaselineTradeOutcomeV1 {
    readonly sampleId: string;
    readonly timestampMs: number;
    readonly regime: string;
    readonly venue: string;
    readonly timeframe: string;
    readonly requestedNotionalUsd: number;
    readonly filledNotionalUsd: number;
    readonly liquidityCapped: boolean;
    readonly grossPnlUsd: number;
    readonly feeUsd: number;
    readonly slippageUsd: number;
    readonly fundingUsd: number;
    readonly totalCostsUsd: number;
    readonly netPnlUsd: number;
}

export interface BaselineMetricsV1 {
    readonly sampleCount: number;
    readonly tradedCount: number;
    readonly skippedSignalCount: number;
    readonly skippedUnresolvedCount: number;
    readonly liquidityCappedCount: number;
    readonly winCount: number;
    readonly lossCount: number;
    readonly breakevenCount: number;
    readonly winRate: number;
    readonly wilson95Ci: readonly [number, number];
    readonly grossPnlUsd: number;
    readonly totalCostsUsd: number;
    readonly totalFeesUsd: number;
    readonly totalSlippageUsd: number;
    readonly totalFundingUsd: number;
    readonly netPnlUsd: number;
    readonly expectancyUsd: number;
    /**
     * Ratio of gross winning net P&L to absolute gross losing net P&L.
     * `null` when there are winning trades and zero losing trades (undefined finite ratio),
     * `0` when there are no winning trades.
     */
    readonly profitFactor: number | null;
    readonly maxDrawdownUsd: number;
    readonly status: BaselineEvaluationStatus;
    readonly statusReason: string;
}

export interface SingleBaselineReportV1 {
    readonly baselineId: BaselineId;
    readonly overall: BaselineMetricsV1;
    readonly byRegime: Readonly<Record<string, BaselineMetricsV1>>;
    readonly byVenue: Readonly<Record<string, BaselineMetricsV1>>;
    readonly byTimeframe: Readonly<Record<string, BaselineMetricsV1>>;
    readonly trades: readonly BaselineTradeOutcomeV1[];
}

export interface DeterministicBaselinesEvaluationV1 {
    readonly version: typeof DETERMINISTIC_BASELINES_VERSION;
    readonly minSamples: number;
    readonly config: Readonly<Required<DeterministicBaselineConfigV1>>;
    readonly baselines: Readonly<Record<BaselineId, SingleBaselineReportV1>>;
}

const Z_95 = 1.959963984540054;

function validateConfig(
    config: DeterministicBaselineConfigV1,
): Required<DeterministicBaselineConfigV1> {
    if (!Number.isFinite(config.feeBps) || config.feeBps < 0) {
        throw new Error('feeBps must be a finite non-negative number.');
    }
    if (!Number.isFinite(config.slippageBps) || config.slippageBps < 0) {
        throw new Error('slippageBps must be a finite non-negative number.');
    }
    if (!Number.isFinite(config.fundingBpsPer8h)) {
        throw new Error('fundingBpsPer8h must be a finite number.');
    }
    if (
        !Number.isFinite(config.maxVolumeParticipation) ||
        config.maxVolumeParticipation <= 0 ||
        config.maxVolumeParticipation > 1
    ) {
        throw new Error(
            'maxVolumeParticipation must be a finite number strictly in (0, 1].',
        );
    }

    const defaultNotionalUsd = config.defaultNotionalUsd ?? 10_000;
    if (!Number.isFinite(defaultNotionalUsd) || defaultNotionalUsd <= 0) {
        throw new Error('defaultNotionalUsd must be a finite positive number.');
    }

    const minSamples = config.minSamples ?? 30;
    if (!Number.isInteger(minSamples) || minSamples < 1) {
        throw new Error('minSamples must be a positive integer.');
    }

    const priceOnlyMaxEntryDistanceBps =
        config.priceOnlyMaxEntryDistanceBps ?? 10;
    if (
        !Number.isFinite(priceOnlyMaxEntryDistanceBps) ||
        priceOnlyMaxEntryDistanceBps < 0
    ) {
        throw new Error(
            'priceOnlyMaxEntryDistanceBps must be a finite non-negative number.',
        );
    }

    const priceOnlyMinPriorRejections = config.priceOnlyMinPriorRejections ?? 1;
    if (
        !Number.isFinite(priceOnlyMinPriorRejections) ||
        priceOnlyMinPriorRejections < 0
    ) {
        throw new Error(
            'priceOnlyMinPriorRejections must be a finite non-negative number.',
        );
    }

    return Object.freeze({
        feeBps: config.feeBps,
        slippageBps: config.slippageBps,
        fundingBpsPer8h: config.fundingBpsPer8h,
        maxVolumeParticipation: config.maxVolumeParticipation,
        defaultNotionalUsd,
        minSamples,
        priceOnlyMaxEntryDistanceBps,
        priceOnlyMinPriorRejections,
    });
}

/**
 * Computes the two-sided Wilson 95% confidence interval for a binomial proportion,
 * strictly clamped to `[0, 1]`.
 */
export function computeWilson95Ci(
    wins: number,
    trials: number,
): readonly [number, number] {
    if (!Number.isFinite(trials) || trials <= 0) {
        return Object.freeze([0, 0] as const);
    }
    const clampedWins = Math.min(trials, Math.max(0, wins));
    const p = clampedWins / trials;
    const z2 = Z_95 * Z_95;
    const denom = 1 + z2 / trials;
    const center = (p + z2 / (2 * trials)) / denom;
    const margin =
        (Z_95 / denom) *
        Math.sqrt((p * (1 - p)) / trials + z2 / (4 * trials * trials));
    const low = Math.max(0, center - margin);
    const high = Math.min(1, center + margin);
    return Object.freeze([low, high] as const);
}

function isTradableSample(sample: BaselineEvaluationSampleV1): boolean {
    if (
        sample.label === 'EXCLUDED_GAP' ||
        sample.label === 'UNRESOLVED_TIMEOUT'
    ) {
        return false;
    }
    return sample.grossReturnBps !== null && Number.isFinite(sample.grossReturnBps);
}

function shouldTakeBaselineTrade(
    baselineId: BaselineId,
    sample: BaselineEvaluationSampleV1,
    config: Required<DeterministicBaselineConfigV1>,
): boolean {
    if (baselineId === 'PRICE_ONLY_BASELINE') {
        if (sample.priceOnlySignal !== undefined) {
            return sample.priceOnlySignal;
        }
        const distOk =
            Math.abs(sample.distanceToLevelBps ?? 0) <=
            config.priceOnlyMaxEntryDistanceBps;
        const touchesOk =
            (sample.priorRejections ?? 1) >= config.priceOnlyMinPriorRejections;
        return distOk && touchesOk;
    }

    // DETERMINISTIC_AMT_RULE_BASELINE
    if (sample.amtRuleSignal !== undefined) {
        return sample.amtRuleSignal;
    }
    const hasEdgeEvidence =
        Boolean(sample.hasAbsorption) || Boolean(sample.hasRejection);
    const withinValue = sample.withinValueAreaEdge ?? true;
    const noConflict = !sample.conflictingAcceptance;
    return hasEdgeEvidence && withinValue && noConflict;
}

function computeSliceMetrics(params: {
    sampleCount: number;
    skippedSignalCount: number;
    skippedUnresolvedCount: number;
    trades: readonly BaselineTradeOutcomeV1[];
    minSamples: number;
}): BaselineMetricsV1 {
    const {
        sampleCount,
        skippedSignalCount,
        skippedUnresolvedCount,
        trades,
        minSamples,
    } = params;

    const tradedCount = trades.length;
    let winCount = 0;
    let lossCount = 0;
    let breakevenCount = 0;
    let liquidityCappedCount = 0;
    let grossPnlUsd = 0;
    let totalFeesUsd = 0;
    let totalSlippageUsd = 0;
    let totalFundingUsd = 0;
    let totalCostsUsd = 0;
    let netPnlUsd = 0;
    let grossWinningNetUsd = 0;
    let grossLosingNetUsd = 0;

    let equityUsd = 0;
    let peakEquityUsd = 0;
    let maxDrawdownUsd = 0;

    for (const trade of trades) {
        if (trade.liquidityCapped) {
            liquidityCappedCount += 1;
        }
        grossPnlUsd += trade.grossPnlUsd;
        totalFeesUsd += trade.feeUsd;
        totalSlippageUsd += trade.slippageUsd;
        totalFundingUsd += trade.fundingUsd;
        totalCostsUsd += trade.totalCostsUsd;
        netPnlUsd += trade.netPnlUsd;

        if (trade.netPnlUsd > 0) {
            winCount += 1;
            grossWinningNetUsd += trade.netPnlUsd;
        } else if (trade.netPnlUsd < 0) {
            lossCount += 1;
            grossLosingNetUsd += Math.abs(trade.netPnlUsd);
        } else {
            breakevenCount += 1;
        }

        equityUsd += trade.netPnlUsd;
        if (equityUsd > peakEquityUsd) {
            peakEquityUsd = equityUsd;
        }
        const drawdownUsd = peakEquityUsd - equityUsd;
        if (drawdownUsd > maxDrawdownUsd) {
            maxDrawdownUsd = drawdownUsd;
        }
    }

    const winRate = tradedCount > 0 ? winCount / tradedCount : 0;
    const wilson95Ci = computeWilson95Ci(winCount, tradedCount);
    const expectancyUsd = tradedCount > 0 ? netPnlUsd / tradedCount : 0;
    const profitFactor =
        tradedCount === 0
            ? 0
            : grossLosingNetUsd > 0
              ? grossWinningNetUsd / grossLosingNetUsd
              : grossWinningNetUsd > 0
                ? null
                : 0;

    const status: BaselineEvaluationStatus =
        tradedCount >= minSamples ? 'EVALUATED' : 'INSUFFICIENT_EVIDENCE';
    const statusReason =
        status === 'EVALUATED'
            ? `Evaluated on ${tradedCount} traded sample(s) (minimum ${minSamples}).`
            : `Insufficient evidence: ${tradedCount} traded sample(s) below minimum ${minSamples}.`;

    return Object.freeze({
        sampleCount,
        tradedCount,
        skippedSignalCount,
        skippedUnresolvedCount,
        liquidityCappedCount,
        winCount,
        lossCount,
        breakevenCount,
        winRate,
        wilson95Ci,
        grossPnlUsd,
        totalCostsUsd,
        totalFeesUsd,
        totalSlippageUsd,
        totalFundingUsd,
        netPnlUsd,
        expectancyUsd,
        profitFactor,
        maxDrawdownUsd,
        status,
        statusReason,
    });
}

function evaluateSingleBaseline(
    baselineId: BaselineId,
    sortedSamples: readonly BaselineEvaluationSampleV1[],
    config: Required<DeterministicBaselineConfigV1>,
): SingleBaselineReportV1 {
    interface StratumBucket {
        sampleCount: number;
        skippedSignalCount: number;
        skippedUnresolvedCount: number;
        trades: BaselineTradeOutcomeV1[];
    }

    const newBucket = (): StratumBucket => ({
        sampleCount: 0,
        skippedSignalCount: 0,
        skippedUnresolvedCount: 0,
        trades: [],
    });

    const getOrCreate = (
        map: Map<string, StratumBucket>,
        key: string,
    ): StratumBucket => {
        let existing = map.get(key);
        if (!existing) {
            existing = newBucket();
            map.set(key, existing);
        }
        return existing;
    };

    const overallBucket = newBucket();
    const regimeMap = new Map<string, StratumBucket>();
    const venueMap = new Map<string, StratumBucket>();
    const timeframeMap = new Map<string, StratumBucket>();

    const roundTripFeeBps = 2 * config.feeBps;
    const roundTripSlippageBps = 2 * config.slippageBps;

    for (const sample of sortedSamples) {
        const regimeBucket = getOrCreate(regimeMap, sample.regime);
        const venueBucket = getOrCreate(venueMap, sample.venue);
        const timeframeBucket = getOrCreate(timeframeMap, sample.timeframe);

        overallBucket.sampleCount += 1;
        regimeBucket.sampleCount += 1;
        venueBucket.sampleCount += 1;
        timeframeBucket.sampleCount += 1;

        if (!isTradableSample(sample)) {
            overallBucket.skippedUnresolvedCount += 1;
            regimeBucket.skippedUnresolvedCount += 1;
            venueBucket.skippedUnresolvedCount += 1;
            timeframeBucket.skippedUnresolvedCount += 1;
            continue;
        }

        if (!shouldTakeBaselineTrade(baselineId, sample, config)) {
            overallBucket.skippedSignalCount += 1;
            regimeBucket.skippedSignalCount += 1;
            venueBucket.skippedSignalCount += 1;
            timeframeBucket.skippedSignalCount += 1;
            continue;
        }

        const requestedNotionalUsd =
            sample.requestedNotionalUsd ?? config.defaultNotionalUsd;
        if (!Number.isFinite(requestedNotionalUsd) || requestedNotionalUsd <= 0) {
            throw new Error(
                `Sample "${sample.id}" has invalid requestedNotionalUsd: ${requestedNotionalUsd}.`,
            );
        }

        const hasVolumeCap =
            sample.availableVolumeUsd !== undefined &&
            Number.isFinite(sample.availableVolumeUsd);
        const maxFillableUsd = hasVolumeCap
            ? Math.max(0, (sample.availableVolumeUsd as number) * config.maxVolumeParticipation)
            : requestedNotionalUsd;

        const filledNotionalUsd = Math.min(requestedNotionalUsd, maxFillableUsd);
        const liquidityCapped = filledNotionalUsd < requestedNotionalUsd;

        if (filledNotionalUsd <= 0) {
            overallBucket.skippedSignalCount += 1;
            regimeBucket.skippedSignalCount += 1;
            venueBucket.skippedSignalCount += 1;
            timeframeBucket.skippedSignalCount += 1;
            continue;
        }

        const grossReturnBps = sample.grossReturnBps as number;
        const holdingHours = Math.max(0, sample.holdingDurationMs / 3_600_000);
        const fundingPeriods = holdingHours / 8;

        const grossPnlUsd = filledNotionalUsd * (grossReturnBps / 10_000);
        const feeUsd = filledNotionalUsd * (roundTripFeeBps / 10_000);
        const slippageUsd = filledNotionalUsd * (roundTripSlippageBps / 10_000);
        const fundingUsd =
            filledNotionalUsd *
            ((config.fundingBpsPer8h * fundingPeriods) / 10_000);
        const totalCostsUsd = feeUsd + slippageUsd + fundingUsd;
        const netPnlUsd = grossPnlUsd - totalCostsUsd;

        const outcome: BaselineTradeOutcomeV1 = Object.freeze({
            sampleId: sample.id,
            timestampMs: sample.timestampMs,
            regime: sample.regime,
            venue: sample.venue,
            timeframe: sample.timeframe,
            requestedNotionalUsd,
            filledNotionalUsd,
            liquidityCapped,
            grossPnlUsd,
            feeUsd,
            slippageUsd,
            fundingUsd,
            totalCostsUsd,
            netPnlUsd,
        });

        overallBucket.trades.push(outcome);
        regimeBucket.trades.push(outcome);
        venueBucket.trades.push(outcome);
        timeframeBucket.trades.push(outcome);
    }

    const finalizeStratification = (
        map: Map<string, StratumBucket>,
    ): Readonly<Record<string, BaselineMetricsV1>> => {
        const sortedKeys = [...map.keys()].sort((a, b) =>
            a < b ? -1 : a > b ? 1 : 0,
        );
        const record: Record<string, BaselineMetricsV1> = {};
        for (const key of sortedKeys) {
            const bucket = map.get(key)!;
            record[key] = computeSliceMetrics({
                sampleCount: bucket.sampleCount,
                skippedSignalCount: bucket.skippedSignalCount,
                skippedUnresolvedCount: bucket.skippedUnresolvedCount,
                trades: bucket.trades,
                minSamples: config.minSamples,
            });
        }
        return Object.freeze(record);
    };

    return Object.freeze({
        baselineId,
        overall: computeSliceMetrics({
            sampleCount: overallBucket.sampleCount,
            skippedSignalCount: overallBucket.skippedSignalCount,
            skippedUnresolvedCount: overallBucket.skippedUnresolvedCount,
            trades: overallBucket.trades,
            minSamples: config.minSamples,
        }),
        byRegime: finalizeStratification(regimeMap),
        byVenue: finalizeStratification(venueMap),
        byTimeframe: finalizeStratification(timeframeMap),
        trades: Object.freeze(overallBucket.trades),
    });
}

/**
 * Evaluates the two non-ML deterministic baselines (`PRICE_ONLY_BASELINE` and
 * `DETERMINISTIC_AMT_RULE_BASELINE`) under explicit fee, slippage, funding, and
 * liquidity-participation caps, stratified cleanly by regime, venue, and timeframe.
 */
export function evaluateDeterministicBaselines(
    samples: readonly BaselineEvaluationSampleV1[],
    config: DeterministicBaselineConfigV1,
): DeterministicBaselinesEvaluationV1 {
    const resolvedConfig = validateConfig(config);

    // Deterministic chronological sort without mutating caller input.
    const sortedSamples = [...samples].sort((a, b) => {
        if (a.timestampMs !== b.timestampMs) {
            return a.timestampMs - b.timestampMs;
        }
        return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
    });

    const priceOnly = evaluateSingleBaseline(
        'PRICE_ONLY_BASELINE',
        sortedSamples,
        resolvedConfig,
    );
    const deterministicAmt = evaluateSingleBaseline(
        'DETERMINISTIC_AMT_RULE_BASELINE',
        sortedSamples,
        resolvedConfig,
    );

    return Object.freeze({
        version: DETERMINISTIC_BASELINES_VERSION,
        minSamples: resolvedConfig.minSamples,
        config: resolvedConfig,
        baselines: Object.freeze({
            PRICE_ONLY_BASELINE: priceOnly,
            DETERMINISTIC_AMT_RULE_BASELINE: deterministicAmt,
        }),
    });
}
