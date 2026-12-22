export const OFI_RESILIENCE_FEATURE_VERSION = 'G01-v1' as const;

export type OfiResearchDecision = 'RESEARCH_ONLY_HOLD' | 'REJECTED';

export interface OfiFlowInput {
    readonly bidAddedQty: number;
    readonly bidRemovedQty: number;
    readonly askAddedQty: number;
    readonly askRemovedQty: number;
    readonly executedBuyQty: number;
    readonly executedSellQty: number;
    readonly bookDepthQty?: number;
}

export interface OfiComputeOptions {
    readonly normalizeByDepth?: boolean;
}

export interface OfiComputationResult {
    readonly featureVersion: typeof OFI_RESILIENCE_FEATURE_VERSION;
    readonly deltaBidQty: number;
    readonly deltaAskQty: number;
    readonly executedBuyQty: number;
    readonly executedSellQty: number;
    readonly rawOfi: number;
    readonly normalizedOfi: number | null;
    readonly ofi: number;
    readonly normalized: boolean;
    readonly depthUsed: number | null;
    readonly depthMissing: boolean;
}

export interface TopOfBookQuote {
    readonly bidPrice: number;
    readonly bidQty: number;
    readonly askPrice: number;
    readonly askQty: number;
}

export interface CksOfiResult {
    readonly featureVersion: typeof OFI_RESILIENCE_FEATURE_VERSION;
    readonly bidContribution: number;
    readonly askContribution: number;
    readonly rawOfi: number;
    readonly normalizedOfi: number | null;
    readonly ofi: number;
    readonly normalized: boolean;
    readonly avgTotalDepthQty: number | null;
    readonly depthMissing: boolean;
}

export interface OfiImpactSample {
    readonly id?: string;
    readonly timestampMs?: number;
    readonly ofi: number;
    readonly observedPriceChangeUsd: number;
}

export interface OfiImpactModel {
    readonly featureVersion: typeof OFI_RESILIENCE_FEATURE_VERSION;
    readonly deployToLiveTerminal: false;
    readonly decision: OfiResearchDecision;
    readonly interceptUsd: number;
    readonly betaUsdPerOfi: number;
    readonly rSquared: number;
    readonly residualStdUsd: number;
    readonly rmseUsd: number;
    readonly sampleCount: number;
    readonly excludedSampleCount: number;
    readonly ofiMean: number;
    readonly ofiVariance: number;
    readonly priceChangeMeanUsd: number;
    readonly isDegenerate: boolean;
    readonly dataGaps: readonly string[];
    readonly uncertaintyNotice: string;
}

export type OfiAbsorptionBias = 'BID_ABSORPTION' | 'ASK_ABSORPTION' | 'NEUTRAL';

export interface OfiResilienceEvaluation {
    readonly featureVersion: typeof OFI_RESILIENCE_FEATURE_VERSION;
    readonly deployToLiveTerminal: false;
    readonly decision: OfiResearchDecision;
    readonly ofi: number;
    readonly predictedPriceChangeUsd: number;
    readonly observedPriceChangeUsd: number;
    readonly resilienceUsd: number;
    readonly resilienceZScore: number | null;
    readonly absorptionBias: OfiAbsorptionBias;
    readonly uncertaintyNotice: string;
}

export type AbsorptionSignal = 'BUY_ABSORPTION' | 'SELL_ABSORPTION' | 'NONE';

export type StructuralZone =
    | 'VAL'
    | 'PUT_WALL'
    | 'LOWER_VWAP'
    | 'BID_REPLENISHMENT'
    | 'VAH'
    | 'CALL_WALL'
    | 'UPPER_VWAP'
    | 'ASK_REPLENISHMENT';

export interface AbsorptionContext {
    readonly priceUsd: number;
    readonly valUsd?: number;
    readonly vahUsd?: number;
    readonly putWallUsd?: number;
    readonly callWallUsd?: number;
    readonly lowerVwapBandUsd?: number;
    readonly upperVwapBandUsd?: number;
    readonly bidReplenishmentRatio?: number;
    readonly askReplenishmentRatio?: number;
    readonly realizedVolUsd?: number;
}

export interface ContextualOfiSample extends OfiImpactSample {
    readonly context: AbsorptionContext;
    readonly expectedSignal?: AbsorptionSignal;
}

export interface AbsorptionComparisonConfig {
    readonly fixedThresholdUsd?: number;
    readonly baseAdaptiveThresholdUsd?: number;
    readonly residualStdMultiplier?: number;
    readonly volatilityMultiplier?: number;
    readonly proximityBps?: number;
    readonly minReplenishmentRatio?: number;
    readonly zoneDiscountFactor?: number;
    readonly replenishmentDiscountFactor?: number;
    readonly offZonePenaltyFactor?: number;
    readonly requireNegativeOfiForBuy?: boolean;
    readonly requirePositiveOfiForSell?: boolean;
}

export interface AbsorptionSampleComparison {
    readonly id: string;
    readonly ofi: number;
    readonly predictedPriceChangeUsd: number;
    readonly observedPriceChangeUsd: number;
    readonly resilienceUsd: number;
    readonly fixedThresholdUsd: number;
    readonly adaptiveBuyThresholdUsd: number;
    readonly adaptiveSellThresholdUsd: number;
    readonly fixedSignal: AbsorptionSignal;
    readonly adaptiveSignal: AbsorptionSignal;
    readonly matchedSupportZones: readonly StructuralZone[];
    readonly matchedResistanceZones: readonly StructuralZone[];
    readonly expectedSignal: AbsorptionSignal | null;
}

export interface DetectorSummaryStats {
    readonly totalSignals: number;
    readonly buySignals: number;
    readonly sellSignals: number;
    readonly contextAlignedSignals: number;
    readonly offZoneSignals: number;
    readonly contextAlignmentRate: number | null;
    readonly labeledCount: number;
    readonly truePositives: number;
    readonly falsePositives: number;
    readonly falseNegatives: number;
    readonly precision: number | null;
    readonly recall: number | null;
    readonly f1: number | null;
}

export interface AbsorptionComparisonResult {
    readonly featureVersion: typeof OFI_RESILIENCE_FEATURE_VERSION;
    readonly deployToLiveTerminal: false;
    readonly decision: OfiResearchDecision;
    readonly sampleCount: number;
    readonly fixedThresholdUsd: number;
    readonly configUsed: Required<AbsorptionComparisonConfig>;
    readonly rows: readonly AbsorptionSampleComparison[];
    readonly fixedBaseline: DetectorSummaryStats;
    readonly adaptiveDetector: DetectorSummaryStats;
    readonly dataGaps: readonly string[];
    readonly uncertaintyNotice: string;
}

const DEFAULT_UNCERTAINTY_NOTICE =
    'RESEARCH_ONLY: Synthetic/offline OFI price-impact fit (G01-v1). Not validated on live BTC execution fills, fees, or queue priority; do not deploy to live terminal.';

const DEFAULT_ABSORPTION_CONFIG: Required<AbsorptionComparisonConfig> = Object.freeze({
    fixedThresholdUsd: 120,
    baseAdaptiveThresholdUsd: 100,
    residualStdMultiplier: 1.5,
    volatilityMultiplier: 0.5,
    proximityBps: 25,
    minReplenishmentRatio: 1.0,
    zoneDiscountFactor: 0.7,
    replenishmentDiscountFactor: 0.85,
    offZonePenaltyFactor: 1.35,
    requireNegativeOfiForBuy: true,
    requirePositiveOfiForSell: true,
});

function assertFinite(value: number, name: string): void {
    if (!Number.isFinite(value)) {
        throw new Error(`${name} must be a finite number, received ${String(value)}.`);
    }
}

function assertNonNegativeFinite(value: number, name: string): void {
    assertFinite(value, name);
    if (value < 0) {
        throw new Error(`${name} must be non-negative, received ${value}.`);
    }
}

/**
 * Computes event-level Order Flow Imbalance (OFI):
 *   deltaBidQty = bidAddedQty - bidRemovedQty
 *   deltaAskQty = askAddedQty - askRemovedQty
 *   rawOfi      = (deltaBidQty + executedBuyQty) - (deltaAskQty + executedSellQty)
 *
 * Positive OFI indicates net buying pressure (bid additions, ask removals, aggressive buys).
 * Negative OFI indicates net selling pressure (ask additions, bid removals, aggressive sells).
 * Optionally normalizes by `bookDepthQty` when strictly positive.
 */
export function computeOfi(
    input: OfiFlowInput,
    options: OfiComputeOptions = {},
): OfiComputationResult {
    assertNonNegativeFinite(input.bidAddedQty, 'bidAddedQty');
    assertNonNegativeFinite(input.bidRemovedQty, 'bidRemovedQty');
    assertNonNegativeFinite(input.askAddedQty, 'askAddedQty');
    assertNonNegativeFinite(input.askRemovedQty, 'askRemovedQty');
    assertNonNegativeFinite(input.executedBuyQty, 'executedBuyQty');
    assertNonNegativeFinite(input.executedSellQty, 'executedSellQty');

    const deltaBidQty = input.bidAddedQty - input.bidRemovedQty;
    const deltaAskQty = input.askAddedQty - input.askRemovedQty;
    const rawOfi =
        deltaBidQty + input.executedBuyQty - (deltaAskQty + input.executedSellQty);

    const hasValidDepth =
        typeof input.bookDepthQty === 'number' &&
        Number.isFinite(input.bookDepthQty) &&
        input.bookDepthQty > 0;
    const normalizedOfi = hasValidDepth ? rawOfi / (input.bookDepthQty as number) : null;
    const shouldNormalize = Boolean(options.normalizeByDepth && hasValidDepth);

    return {
        featureVersion: OFI_RESILIENCE_FEATURE_VERSION,
        deltaBidQty,
        deltaAskQty,
        executedBuyQty: input.executedBuyQty,
        executedSellQty: input.executedSellQty,
        rawOfi,
        normalizedOfi,
        ofi: shouldNormalize ? (normalizedOfi as number) : rawOfi,
        normalized: shouldNormalize,
        depthUsed: hasValidDepth ? (input.bookDepthQty as number) : null,
        depthMissing: !hasValidDepth,
    };
}

/**
 * Standard Cont-Kukanov-Stoikov (2014) top-of-book event OFI between consecutive quotes.
 * Optional normalization divides by average total top-of-book depth across `(prev, curr)`.
 */
export function computeCksEventOfi(
    prev: TopOfBookQuote,
    curr: TopOfBookQuote,
    options: OfiComputeOptions = {},
): CksOfiResult {
    assertFinite(prev.bidPrice, 'prev.bidPrice');
    assertFinite(prev.askPrice, 'prev.askPrice');
    assertFinite(curr.bidPrice, 'curr.bidPrice');
    assertFinite(curr.askPrice, 'curr.askPrice');
    assertNonNegativeFinite(prev.bidQty, 'prev.bidQty');
    assertNonNegativeFinite(prev.askQty, 'prev.askQty');
    assertNonNegativeFinite(curr.bidQty, 'curr.bidQty');
    assertNonNegativeFinite(curr.askQty, 'curr.askQty');

    let bidContribution: number;
    if (curr.bidPrice > prev.bidPrice) {
        bidContribution = curr.bidQty;
    } else if (curr.bidPrice === prev.bidPrice) {
        bidContribution = curr.bidQty - prev.bidQty;
    } else {
        bidContribution = -prev.bidQty;
    }

    let askContribution: number;
    if (curr.askPrice < prev.askPrice) {
        askContribution = curr.askQty;
    } else if (curr.askPrice === prev.askPrice) {
        askContribution = curr.askQty - prev.askQty;
    } else {
        askContribution = -prev.askQty;
    }

    const rawOfi = bidContribution - askContribution;
    const avgTotalDepthQty =
        (prev.bidQty + prev.askQty + curr.bidQty + curr.askQty) / 2;
    const hasValidDepth = Number.isFinite(avgTotalDepthQty) && avgTotalDepthQty > 0;
    const normalizedOfi = hasValidDepth ? rawOfi / avgTotalDepthQty : null;
    const shouldNormalize = Boolean(options.normalizeByDepth && hasValidDepth);

    return {
        featureVersion: OFI_RESILIENCE_FEATURE_VERSION,
        bidContribution,
        askContribution,
        rawOfi,
        normalizedOfi,
        ofi: shouldNormalize ? (normalizedOfi as number) : rawOfi,
        normalized: shouldNormalize,
        avgTotalDepthQty: hasValidDepth ? avgTotalDepthQty : null,
        depthMissing: !hasValidDepth,
    };
}

/**
 * Fits an Ordinary Least Squares (OLS) linear price-impact model:
 *   observedPriceChangeUsd = interceptUsd + betaUsdPerOfi * ofi + residual
 */
export function fitOfiImpactModel(
    samples: readonly OfiImpactSample[],
): OfiImpactModel {
    const valid: OfiImpactSample[] = [];
    let excludedSampleCount = 0;

    for (const s of samples) {
        if (
            Number.isFinite(s.ofi) &&
            Number.isFinite(s.observedPriceChangeUsd)
        ) {
            valid.push(s);
        } else {
            excludedSampleCount += 1;
        }
    }

    const dataGaps: string[] = [];
    if (excludedSampleCount > 0) {
        dataGaps.push(
            `Excluded ${excludedSampleCount} sample(s) with non-finite ofi or observedPriceChangeUsd.`,
        );
    }

    const n = valid.length;
    if (n === 0) {
        dataGaps.push('No valid samples provided for OLS fit; returning degenerate zero model.');
        return {
            featureVersion: OFI_RESILIENCE_FEATURE_VERSION,
            deployToLiveTerminal: false,
            decision: 'RESEARCH_ONLY_HOLD',
            interceptUsd: 0,
            betaUsdPerOfi: 0,
            rSquared: 0,
            residualStdUsd: 0,
            rmseUsd: 0,
            sampleCount: 0,
            excludedSampleCount,
            ofiMean: 0,
            ofiVariance: 0,
            priceChangeMeanUsd: 0,
            isDegenerate: true,
            dataGaps,
            uncertaintyNotice: DEFAULT_UNCERTAINTY_NOTICE,
        };
    }

    let sumX = 0;
    let sumY = 0;
    for (const s of valid) {
        sumX += s.ofi;
        sumY += s.observedPriceChangeUsd;
    }
    const ofiMean = sumX / n;
    const priceChangeMeanUsd = sumY / n;

    let sxx = 0;
    let syy = 0;
    let sxy = 0;
    for (const s of valid) {
        const dx = s.ofi - ofiMean;
        const dy = s.observedPriceChangeUsd - priceChangeMeanUsd;
        sxx += dx * dx;
        syy += dy * dy;
        sxy += dx * dy;
    }

    const ofiVariance = sxx / n;
    let interceptUsd = priceChangeMeanUsd;
    let betaUsdPerOfi = 0;
    let isDegenerate = false;

    if (n < 2) {
        isDegenerate = true;
        dataGaps.push('Fewer than 2 valid samples; slope fixed to 0.');
    } else if (sxx <= 1e-18) {
        isDegenerate = true;
        dataGaps.push('Zero variance in OFI; slope fixed to 0.');
    } else {
        betaUsdPerOfi = sxy / sxx;
        interceptUsd = priceChangeMeanUsd - betaUsdPerOfi * ofiMean;
    }

    let sse = 0;
    for (const s of valid) {
        const predicted = interceptUsd + betaUsdPerOfi * s.ofi;
        const residual = s.observedPriceChangeUsd - predicted;
        sse += residual * residual;
    }

    let rSquared = 0;
    if (!isDegenerate && syy > 1e-18) {
        rSquared = Math.max(0, Math.min(1, 1 - sse / syy));
    } else if (!isDegenerate && syy <= 1e-18) {
        isDegenerate = true;
        dataGaps.push('Zero variance in observed price change; R^2 set to 0.');
    }

    const rmseUsd = Math.sqrt(sse / n);
    const residualStdUsd = n > 2 ? Math.sqrt(sse / (n - 2)) : 0;

    return {
        featureVersion: OFI_RESILIENCE_FEATURE_VERSION,
        deployToLiveTerminal: false,
        decision: 'RESEARCH_ONLY_HOLD',
        interceptUsd,
        betaUsdPerOfi,
        rSquared,
        residualStdUsd,
        rmseUsd,
        sampleCount: n,
        excludedSampleCount,
        ofiMean,
        ofiVariance,
        priceChangeMeanUsd,
        isDegenerate,
        dataGaps,
        uncertaintyNotice: DEFAULT_UNCERTAINTY_NOTICE,
    };
}

/**
 * Evaluates orderflow resilience for a single observation against a fitted OLS model.
 * Identity:
 *   resilienceUsd = observedPriceChangeUsd - predictedPriceChangeUsd
 * Example:
 *   predictedPriceChangeUsd = -180, observedPriceChangeUsd = -25 -> resilienceUsd = +155.
 */
export function evaluateOfiResilience(
    model: OfiImpactModel,
    sample: OfiImpactSample,
): OfiResilienceEvaluation {
    assertFinite(sample.ofi, 'sample.ofi');
    assertFinite(sample.observedPriceChangeUsd, 'sample.observedPriceChangeUsd');
    assertFinite(model.interceptUsd, 'model.interceptUsd');
    assertFinite(model.betaUsdPerOfi, 'model.betaUsdPerOfi');

    const predictedPriceChangeUsd =
        model.interceptUsd + model.betaUsdPerOfi * sample.ofi;
    const observedPriceChangeUsd = sample.observedPriceChangeUsd;
    const resilienceUsd = observedPriceChangeUsd - predictedPriceChangeUsd;
    const resilienceZScore =
        Number.isFinite(model.residualStdUsd) && model.residualStdUsd > 1e-12
            ? resilienceUsd / model.residualStdUsd
            : null;

    let absorptionBias: OfiAbsorptionBias = 'NEUTRAL';
    if (sample.ofi < 0 && resilienceUsd > 0) {
        absorptionBias = 'BID_ABSORPTION';
    } else if (sample.ofi > 0 && resilienceUsd < 0) {
        absorptionBias = 'ASK_ABSORPTION';
    }

    return {
        featureVersion: OFI_RESILIENCE_FEATURE_VERSION,
        deployToLiveTerminal: false,
        decision: model.decision,
        ofi: sample.ofi,
        predictedPriceChangeUsd,
        observedPriceChangeUsd,
        resilienceUsd,
        resilienceZScore,
        absorptionBias,
        uncertaintyNotice: model.uncertaintyNotice,
    };
}

function isNearLevel(
    priceUsd: number,
    levelUsd: number | undefined,
    proximityBps: number,
): boolean {
    if (
        typeof levelUsd !== 'number' ||
        !Number.isFinite(levelUsd) ||
        levelUsd <= 0 ||
        !Number.isFinite(priceUsd) ||
        priceUsd <= 0
    ) {
        return false;
    }
    const distanceBps = (Math.abs(priceUsd - levelUsd) / levelUsd) * 10_000;
    return distanceBps <= proximityBps;
}

function detectZones(
    context: AbsorptionContext,
    proximityBps: number,
    minReplenishmentRatio: number,
): {
    supportZones: StructuralZone[];
    resistanceZones: StructuralZone[];
    hasSupportZone: boolean;
    hasBidReplenishment: boolean;
    hasResistanceZone: boolean;
    hasAskReplenishment: boolean;
} {
    const supportZones: StructuralZone[] = [];
    const resistanceZones: StructuralZone[] = [];

    if (isNearLevel(context.priceUsd, context.valUsd, proximityBps)) {
        supportZones.push('VAL');
    }
    if (isNearLevel(context.priceUsd, context.putWallUsd, proximityBps)) {
        supportZones.push('PUT_WALL');
    }
    if (isNearLevel(context.priceUsd, context.lowerVwapBandUsd, proximityBps)) {
        supportZones.push('LOWER_VWAP');
    }
    const hasSupportZone = supportZones.length > 0;
    const hasBidReplenishment =
        typeof context.bidReplenishmentRatio === 'number' &&
        Number.isFinite(context.bidReplenishmentRatio) &&
        context.bidReplenishmentRatio >= minReplenishmentRatio;
    if (hasBidReplenishment) {
        supportZones.push('BID_REPLENISHMENT');
    }

    if (isNearLevel(context.priceUsd, context.vahUsd, proximityBps)) {
        resistanceZones.push('VAH');
    }
    if (isNearLevel(context.priceUsd, context.callWallUsd, proximityBps)) {
        resistanceZones.push('CALL_WALL');
    }
    if (isNearLevel(context.priceUsd, context.upperVwapBandUsd, proximityBps)) {
        resistanceZones.push('UPPER_VWAP');
    }
    const hasResistanceZone = resistanceZones.length > 0;
    const hasAskReplenishment =
        typeof context.askReplenishmentRatio === 'number' &&
        Number.isFinite(context.askReplenishmentRatio) &&
        context.askReplenishmentRatio >= minReplenishmentRatio;
    if (hasAskReplenishment) {
        resistanceZones.push('ASK_REPLENISHMENT');
    }

    return {
        supportZones,
        resistanceZones,
        hasSupportZone,
        hasBidReplenishment,
        hasResistanceZone,
        hasAskReplenishment,
    };
}

function summarizeDetector(
    rows: readonly AbsorptionSampleComparison[],
    kind: 'fixed' | 'adaptive',
): DetectorSummaryStats {
    let totalSignals = 0;
    let buySignals = 0;
    let sellSignals = 0;
    let contextAlignedSignals = 0;
    let offZoneSignals = 0;
    let labeledCount = 0;
    let truePositives = 0;
    let falsePositives = 0;
    let falseNegatives = 0;

    for (const row of rows) {
        const signal = kind === 'fixed' ? row.fixedSignal : row.adaptiveSignal;
        if (signal === 'BUY_ABSORPTION') {
            totalSignals += 1;
            buySignals += 1;
            if (row.matchedSupportZones.length > 0) {
                contextAlignedSignals += 1;
            } else {
                offZoneSignals += 1;
            }
        } else if (signal === 'SELL_ABSORPTION') {
            totalSignals += 1;
            sellSignals += 1;
            if (row.matchedResistanceZones.length > 0) {
                contextAlignedSignals += 1;
            } else {
                offZoneSignals += 1;
            }
        }

        if (row.expectedSignal !== null) {
            labeledCount += 1;
            if (signal !== 'NONE' && signal === row.expectedSignal) {
                truePositives += 1;
            } else if (signal !== 'NONE' && signal !== row.expectedSignal) {
                falsePositives += 1;
            } else if (signal === 'NONE' && row.expectedSignal !== 'NONE') {
                falseNegatives += 1;
            }
        }
    }

    const contextAlignmentRate =
        totalSignals > 0 ? contextAlignedSignals / totalSignals : null;
    const precision =
        labeledCount > 0 && truePositives + falsePositives > 0
            ? truePositives / (truePositives + falsePositives)
            : null;
    const recall =
        labeledCount > 0 && truePositives + falseNegatives > 0
            ? truePositives / (truePositives + falseNegatives)
            : null;
    const f1 =
        precision !== null && recall !== null && precision + recall > 0
            ? (2 * precision * recall) / (precision + recall)
            : null;

    return {
        totalSignals,
        buySignals,
        sellSignals,
        contextAlignedSignals,
        offZoneSignals,
        contextAlignmentRate,
        labeledCount,
        truePositives,
        falsePositives,
        falseNegatives,
        precision,
        recall,
        f1,
    };
}

/**
 * Compares context-blind fixed-threshold absorption detection against adaptive
 * zone/replenishment-aware absorption detection (symmetric for both buying near
 * VAL/put wall/lower VWAP/replenishing bids and selling near VAH/call wall/upper VWAP/
 * replenishing asks).
 */
export function compareAbsorptionDetectors(
    model: OfiImpactModel,
    samples: readonly ContextualOfiSample[],
    config: AbsorptionComparisonConfig = {},
): AbsorptionComparisonResult {
    const cfg: Required<AbsorptionComparisonConfig> = {
        ...DEFAULT_ABSORPTION_CONFIG,
        ...config,
    };

    const dataGaps: string[] = [...model.dataGaps];
    if (samples.length === 0) {
        dataGaps.push('No contextual samples supplied for absorption comparison.');
    }

    const rows: AbsorptionSampleComparison[] = [];

    for (let i = 0; i < samples.length; i += 1) {
        const sample = samples[i];
        const evaluation = evaluateOfiResilience(model, sample);
        const zones = detectZones(
            sample.context,
            cfg.proximityBps,
            cfg.minReplenishmentRatio,
        );

        const buyOfiEligible = !cfg.requireNegativeOfiForBuy || sample.ofi < 0;
        const sellOfiEligible = !cfg.requirePositiveOfiForSell || sample.ofi > 0;

        let fixedSignal: AbsorptionSignal = 'NONE';
        if (buyOfiEligible && evaluation.resilienceUsd >= cfg.fixedThresholdUsd) {
            fixedSignal = 'BUY_ABSORPTION';
        } else if (sellOfiEligible && evaluation.resilienceUsd <= -cfg.fixedThresholdUsd) {
            fixedSignal = 'SELL_ABSORPTION';
        }

        const volComponent =
            typeof sample.context.realizedVolUsd === 'number' &&
            Number.isFinite(sample.context.realizedVolUsd) &&
            sample.context.realizedVolUsd > 0
                ? sample.context.realizedVolUsd * cfg.volatilityMultiplier
                : 0;
        const stdComponent =
            Number.isFinite(model.residualStdUsd) && model.residualStdUsd > 0
                ? model.residualStdUsd * cfg.residualStdMultiplier
                : 0;
        const baseThreshold = Math.max(
            cfg.baseAdaptiveThresholdUsd,
            stdComponent,
            volComponent,
        );

        let buyMultiplier = cfg.offZonePenaltyFactor;
        if (zones.hasSupportZone || zones.hasBidReplenishment) {
            buyMultiplier = 1.0;
            if (zones.hasSupportZone) {
                buyMultiplier *= cfg.zoneDiscountFactor;
            }
            if (zones.hasBidReplenishment) {
                buyMultiplier *= cfg.replenishmentDiscountFactor;
            }
        }

        let sellMultiplier = cfg.offZonePenaltyFactor;
        if (zones.hasResistanceZone || zones.hasAskReplenishment) {
            sellMultiplier = 1.0;
            if (zones.hasResistanceZone) {
                sellMultiplier *= cfg.zoneDiscountFactor;
            }
            if (zones.hasAskReplenishment) {
                sellMultiplier *= cfg.replenishmentDiscountFactor;
            }
        }

        const adaptiveBuyThresholdUsd = baseThreshold * buyMultiplier;
        const adaptiveSellThresholdUsd = baseThreshold * sellMultiplier;

        let adaptiveSignal: AbsorptionSignal = 'NONE';
        if (buyOfiEligible && evaluation.resilienceUsd >= adaptiveBuyThresholdUsd) {
            adaptiveSignal = 'BUY_ABSORPTION';
        } else if (
            sellOfiEligible &&
            evaluation.resilienceUsd <= -adaptiveSellThresholdUsd
        ) {
            adaptiveSignal = 'SELL_ABSORPTION';
        }

        rows.push({
            id: sample.id ?? `sample-${i}`,
            ofi: sample.ofi,
            predictedPriceChangeUsd: evaluation.predictedPriceChangeUsd,
            observedPriceChangeUsd: evaluation.observedPriceChangeUsd,
            resilienceUsd: evaluation.resilienceUsd,
            fixedThresholdUsd: cfg.fixedThresholdUsd,
            adaptiveBuyThresholdUsd,
            adaptiveSellThresholdUsd,
            fixedSignal,
            adaptiveSignal,
            matchedSupportZones: zones.supportZones,
            matchedResistanceZones: zones.resistanceZones,
            expectedSignal: sample.expectedSignal ?? null,
        });
    }

    const fixedBaseline = summarizeDetector(rows, 'fixed');
    const adaptiveDetector = summarizeDetector(rows, 'adaptive');

    return {
        featureVersion: OFI_RESILIENCE_FEATURE_VERSION,
        deployToLiveTerminal: false,
        decision: 'RESEARCH_ONLY_HOLD',
        sampleCount: rows.length,
        fixedThresholdUsd: cfg.fixedThresholdUsd,
        configUsed: cfg,
        rows,
        fixedBaseline,
        adaptiveDetector,
        dataGaps,
        uncertaintyNotice: model.uncertaintyNotice,
    };
}
