export const CALIBRATION_GATE_VERSION = 'H01-CALIBRATION-GATE-v1' as const;

export const DEFAULT_MIN_SAMPLE_SIZE = 100;
export const DEFAULT_MAX_ECE = 0.08;
export const DEFAULT_MAX_CI_WIDTH = 0.25;
export const DEFAULT_TARGET_PROBABILITY = 0.7;
export const TARGET_70_BIN_HALF_WIDTH = 0.05;

export const ILLUSTRATIVE_FIXTURE_LABEL =
    'ILLUSTRATIVE FIXTURE — NOT LIVE PROBABILITIES' as const;

export const UNRESOLVED_POLICY =
    'EXCLUDED_FROM_DENOMINATOR_AND_DISCLOSED' as const;

/** Two-sided 95% standard normal critical value (z_{0.975}). */
const WILSON_Z_95 = 1.959963984540054;
const SUM_TOLERANCE = 0.01;
const FREQ_TOLERANCE = 1e-6;

export type CalibrationSourceType =
    | 'HOLDOUT_CALIBRATED_MODEL'
    | 'CONFLUENCE_SCORE'
    | 'HEURISTIC_RULE'
    | 'UNVALIDATED_MODEL'
    | 'UNKNOWN';

export interface Wilson95Interval {
    observedRate: number;
    lower: number;
    upper: number;
    width: number;
    sampleSize: number;
    successes: number;
}

export interface Target70WilsonCheck {
    observedRate: number;
    lower: number;
    upper: number;
    consistentWith70Pct: boolean;
}

export interface ReliabilityBin {
    /** Mean predicted probability in [0, 1]. */
    predictedMean: number;
    /** Observed outcome frequency in [0, 1]. */
    observedFrequency: number;
    /** Positive integer count of resolved samples in this bin. */
    count: number;
    /** Optional explicit integer count of observed positive outcomes. */
    successes?: number;
}

export interface EceEvaluation {
    valid: boolean;
    ece: number | null;
    totalCount: number;
    reason?: string;
}

export interface CalibrationGateInput {
    source?: CalibrationSourceType;
    /** Optional raw score string (e.g. "8/10") — rejected as confluence ratio. */
    rawScoreExpression?: string | null;
    /** Optional explicit confluence ratio metadata — rejected as non-probability. */
    confluenceRatio?: { numerator: number; denominator: number } | null;
    hasUntouchedHoldoutTest?: boolean;
    sampleSize?: number;
    minSampleSize?: number;
    brierScore?: number;
    baselineBrierScore?: number;
    reliabilityBins?: readonly ReliabilityBin[] | null;
    maxEce?: number;
    /** Optional explicit CI width; if omitted, derived from Wilson 95% CI. */
    confidenceIntervalWidth?: number;
    maxCiWidth?: number;
    /** Optional explicit cohort around 70% predicted probability for Wilson 95% validation. */
    target70Check?: {
        successes: number;
        total: number;
    } | null;
    calibrationPeriodLabel?: string | null;
    horizonLabel?: string | null;
    /** Optional freshness / future-leakage guards (epoch ms). */
    calibrationEndMs?: number | null;
    nowMs?: number | null;
    maxAgeMs?: number | null;
}

export interface CalibrationGateResult {
    version: typeof CALIBRATION_GATE_VERSION;
    allowed: boolean;
    status: 'CALIBRATED_ALLOWED' | 'UNAVAILABLE';
    reasons: string[];
    ece: number | null;
    brierScore: number | null;
    baselineBrierScore: number | null;
    brierSkillScore: number | null;
    sampleSize: number;
    minSampleSize: number;
    confidenceIntervalWidth: number | null;
    maxCiWidth: number;
    maxEce: number;
    calibrationPeriodLabel: string | null;
    horizonLabel: string | null;
    wilson95ForTarget70: Target70WilsonCheck | null;
    probabilitiesAllowed: boolean;
}

export interface OutcomeFixtureDistribution {
    reversalPct: number;
    continuationPct: number;
    consolidationPct: number;
    unresolvedCount: number;
    unresolvedPolicy: typeof UNRESOLVED_POLICY;
}

export interface OutcomePanelRow {
    key: 'REVERSAL' | 'CONTINUATION' | 'CONSOLIDATION';
    label: string;
    pct: number;
}

export interface OutcomePanelInput {
    gate?: CalibrationGateResult | null;
    horizonLabel?: string | null;
    calibrationPeriodLabel?: string | null;
    sampleCount?: number | null;
    unresolvedCount?: number | null;
    uncertaintyLabel?: string | null;
    isLabeledUiFixture?: boolean;
    fixtureDistribution?: Partial<OutcomeFixtureDistribution> | null;
    calibratedDistribution?: {
        reversalPct: number;
        continuationPct: number;
        consolidationPct: number;
        unresolvedCount: number;
    } | null;
}

export interface OutcomePanelModel {
    version: typeof CALIBRATION_GATE_VERSION;
    status: 'UNAVAILABLE' | 'ILLUSTRATIVE_FIXTURE' | 'CALIBRATED';
    isLabeledUiFixture: boolean;
    fixtureLabel: typeof ILLUSTRATIVE_FIXTURE_LABEL | null;
    rows: readonly OutcomePanelRow[] | null;
    unresolvedCount: number;
    unresolvedPolicy: typeof UNRESOLVED_POLICY;
    reason: string;
    horizonLabel: string;
    calibrationPeriodLabel: string;
    sampleCount: number;
    uncertaintyLabel: string;
    probabilitiesHidden: boolean;
}

const DEFAULT_ILLUSTRATIVE_FIXTURE: Readonly<{
    reversalPct: number;
    continuationPct: number;
    consolidationPct: number;
}> = {
    reversalPct: 62,
    continuationPct: 23,
    consolidationPct: 15,
};

function isFiniteInUnitInterval(value: unknown): value is number {
    return typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= 1;
}

function isNonNegativeInteger(value: unknown): value is number {
    return typeof value === 'number' && Number.isFinite(value) && Number.isInteger(value) && value >= 0;
}

function isPositiveInteger(value: unknown): value is number {
    return isNonNegativeInteger(value) && value > 0;
}

function normalizeLabel(value: string | null | undefined): string | null {
    if (typeof value !== 'string') return null;
    const trimmed = value.trim();
    return trimmed.length > 0 ? trimmed : null;
}

function isConfluenceRatioExpression(value: string | null | undefined): boolean {
    if (typeof value !== 'string') return false;
    const trimmed = value.trim();
    if (!trimmed) return false;
    return /^\d+\s*\/\s*\d+$/.test(trimmed);
}

/**
 * Computes the two-sided 95% Wilson score confidence interval for a binomial proportion.
 * Returns null for NaN, Infinity, negative, fractional, or out-of-range inputs.
 */
export function computeWilson95Interval(
    successes: number,
    total: number,
): Wilson95Interval | null {
    if (!isPositiveInteger(total) || !isNonNegativeInteger(successes)) {
        return null;
    }
    if (successes > total) {
        return null;
    }

    const z = WILSON_Z_95;
    const z2 = z * z;
    const pHat = successes / total;
    const denom = 1 + z2 / total;
    const center = (pHat + z2 / (2 * total)) / denom;
    const varianceTerm = (pHat * (1 - pHat) + z2 / (4 * total)) / total;
    const halfWidth = (z * Math.sqrt(Math.max(0, varianceTerm))) / denom;

    const lower = successes === 0 ? 0 : Math.max(0, center - halfWidth);
    const upper = successes === total ? 1 : Math.min(1, center + halfWidth);

    return {
        observedRate: pHat,
        lower,
        upper,
        width: upper - lower,
        sampleSize: total,
        successes,
    };
}

/**
 * Evaluates Expected Calibration Error (ECE) over reliability diagram bins.
 */
export function computeExpectedCalibrationError(
    bins: readonly ReliabilityBin[] | null | undefined,
): EceEvaluation {
    if (!Array.isArray(bins) || bins.length === 0) {
        return {
            valid: false,
            ece: null,
            totalCount: 0,
            reason: 'MISSING_RELIABILITY_BINS',
        };
    }

    let totalCount = 0;
    let weightedAbsError = 0;

    for (const bin of bins) {
        if (!bin || typeof bin !== 'object') {
            return {
                valid: false,
                ece: null,
                totalCount: 0,
                reason: 'INVALID_RELIABILITY_BINS',
            };
        }
        if (
            !isFiniteInUnitInterval(bin.predictedMean) ||
            !isFiniteInUnitInterval(bin.observedFrequency) ||
            !isPositiveInteger(bin.count)
        ) {
            return {
                valid: false,
                ece: null,
                totalCount: 0,
                reason: 'INVALID_RELIABILITY_BINS',
            };
        }
        if (bin.successes !== undefined) {
            if (!isNonNegativeInteger(bin.successes) || bin.successes > bin.count) {
                return {
                    valid: false,
                    ece: null,
                    totalCount: 0,
                    reason: 'INVALID_RELIABILITY_BINS',
                };
            }
            const derivedRate = bin.successes / bin.count;
            if (Math.abs(derivedRate - bin.observedFrequency) > FREQ_TOLERANCE) {
                return {
                    valid: false,
                    ece: null,
                    totalCount: 0,
                    reason: 'INVALID_RELIABILITY_BINS',
                };
            }
        }

        totalCount += bin.count;
        weightedAbsError += bin.count * Math.abs(bin.predictedMean - bin.observedFrequency);
    }

    if (totalCount <= 0) {
        return {
            valid: false,
            ece: null,
            totalCount: 0,
            reason: 'INVALID_RELIABILITY_BINS',
        };
    }

    const ece = weightedAbsError / totalCount;
    if (!Number.isFinite(ece)) {
        return {
            valid: false,
            ece: null,
            totalCount: 0,
            reason: 'INVALID_RELIABILITY_BINS',
        };
    }

    return {
        valid: true,
        ece,
        totalCount,
    };
}

function buildTarget70WilsonCheck(
    successes: number,
    total: number,
): Target70WilsonCheck | null {
    const interval = computeWilson95Interval(successes, total);
    if (!interval) return null;
    return {
        observedRate: interval.observedRate,
        lower: interval.lower,
        upper: interval.upper,
        consistentWith70Pct:
            interval.lower <= DEFAULT_TARGET_PROBABILITY &&
            DEFAULT_TARGET_PROBABILITY <= interval.upper,
    };
}

function deriveWorstBinWilsonWidth(bins: readonly ReliabilityBin[]): number | null {
    let widest: number | null = null;
    for (const bin of bins) {
        const successes =
            bin.successes !== undefined
                ? bin.successes
                : Math.round(bin.observedFrequency * bin.count);
        const interval = computeWilson95Interval(successes, bin.count);
        if (!interval) return null;
        if (widest === null || interval.width > widest) {
            widest = interval.width;
        }
    }
    return widest;
}

/**
 * Strictly gates whether calibrated outcome probabilities may be displayed.
 * Never returns allowed: true unless EVERY validation gate passes cleanly.
 */
export function evaluateCalibrationGate(
    input: CalibrationGateInput | null | undefined,
): CalibrationGateResult {
    const reasons: string[] = [];

    const minSampleSize =
        input && isPositiveInteger(input.minSampleSize)
            ? input.minSampleSize
            : DEFAULT_MIN_SAMPLE_SIZE;
    const maxEce =
        input &&
        typeof input.maxEce === 'number' &&
        Number.isFinite(input.maxEce) &&
        input.maxEce > 0 &&
        input.maxEce <= 1
            ? input.maxEce
            : DEFAULT_MAX_ECE;
    const maxCiWidth =
        input &&
        typeof input.maxCiWidth === 'number' &&
        Number.isFinite(input.maxCiWidth) &&
        input.maxCiWidth > 0 &&
        input.maxCiWidth <= 1
            ? input.maxCiWidth
            : DEFAULT_MAX_CI_WIDTH;

    if (!input || typeof input !== 'object') {
        return {
            version: CALIBRATION_GATE_VERSION,
            allowed: false,
            status: 'UNAVAILABLE',
            reasons: ['MISSING_CALIBRATION_INPUT'],
            ece: null,
            brierScore: null,
            baselineBrierScore: null,
            brierSkillScore: null,
            sampleSize: 0,
            minSampleSize,
            confidenceIntervalWidth: null,
            maxCiWidth,
            maxEce,
            calibrationPeriodLabel: null,
            horizonLabel: null,
            wilson95ForTarget70: null,
            probabilitiesAllowed: false,
        };
    }

    // Gate 7: Confluence scores / ratios (e.g. 8/10) are NEVER probabilities.
    if (
        input.source === 'CONFLUENCE_SCORE' ||
        input.confluenceRatio != null ||
        isConfluenceRatioExpression(input.rawScoreExpression)
    ) {
        reasons.push('CONFLUENCE_NOT_PROBABILITY');
    } else if (
        input.source !== undefined &&
        input.source !== 'HOLDOUT_CALIBRATED_MODEL'
    ) {
        reasons.push('UNVALIDATED_SOURCE');
    }

    // Gate 1: Untouched holdout test required.
    if (input.hasUntouchedHoldoutTest !== true) {
        reasons.push('MISSING_UNTOUCHED_HOLDOUT_TEST');
    }

    // Gate 2: Minimum sample size check.
    const validSampleSize = isNonNegativeInteger(input.sampleSize) ? input.sampleSize : 0;
    if (!isNonNegativeInteger(input.sampleSize)) {
        reasons.push('INVALID_SAMPLE_SIZE');
    } else if (input.sampleSize < minSampleSize) {
        reasons.push('INSUFFICIENT_SAMPLE_SIZE');
    }

    // Gate 3: Brier score must strictly beat baseline Brier score.
    let validBrier: number | null = null;
    let validBaselineBrier: number | null = null;
    let brierSkillScore: number | null = null;
    if (
        !isFiniteInUnitInterval(input.brierScore) ||
        !isFiniteInUnitInterval(input.baselineBrierScore)
    ) {
        reasons.push('INVALID_BRIER_SCORE');
    } else {
        validBrier = input.brierScore;
        validBaselineBrier = input.baselineBrierScore;
        if (validBaselineBrier <= 0 || validBrier >= validBaselineBrier) {
            reasons.push('BRIER_NOT_BETTER_THAN_BASELINE');
        }
        if (validBaselineBrier > 0) {
            brierSkillScore = 1 - validBrier / validBaselineBrier;
        }
    }

    // Gate 4: Reliability diagram bins and ECE threshold.
    const eceEval = computeExpectedCalibrationError(input.reliabilityBins);
    if (!eceEval.valid || eceEval.ece === null) {
        reasons.push(eceEval.reason ?? 'INVALID_RELIABILITY_BINS');
    } else {
        if (isNonNegativeInteger(input.sampleSize) && eceEval.totalCount !== input.sampleSize) {
            reasons.push('RELIABILITY_BIN_COUNT_MISMATCH');
        }
        if (eceEval.ece > maxEce) {
            reasons.push('ECE_EXCEEDS_THRESHOLD');
        }
    }

    // Target 70% Wilson 95% CI calibration check.
    let wilson95ForTarget70: Target70WilsonCheck | null = null;
    if (input.target70Check != null) {
        const check = buildTarget70WilsonCheck(
            input.target70Check.successes,
            input.target70Check.total,
        );
        if (!check) {
            reasons.push('INVALID_TARGET_70_CHECK');
        } else {
            wilson95ForTarget70 = check;
            if (!check.consistentWith70Pct) {
                reasons.push('TARGET_70_MISCALIBRATED');
            }
        }
    } else if (eceEval.valid && Array.isArray(input.reliabilityBins)) {
        const targetBins = input.reliabilityBins.filter(
            (b) =>
                b.predictedMean >= DEFAULT_TARGET_PROBABILITY - TARGET_70_BIN_HALF_WIDTH &&
                b.predictedMean <= DEFAULT_TARGET_PROBABILITY + TARGET_70_BIN_HALF_WIDTH,
        );
        if (targetBins.length > 0) {
            let aggTotal = 0;
            let aggSuccesses = 0;
            for (const b of targetBins) {
                aggTotal += b.count;
                aggSuccesses +=
                    b.successes !== undefined
                        ? b.successes
                        : Math.round(b.observedFrequency * b.count);
            }
            const check = buildTarget70WilsonCheck(aggSuccesses, aggTotal);
            if (check) {
                wilson95ForTarget70 = check;
                if (!check.consistentWith70Pct) {
                    reasons.push('TARGET_70_MISCALIBRATED');
                }
            }
        }
    }

    // Gate 5: Confidence interval width within maxCiWidth.
    let ciWidth: number | null = null;
    if (input.confidenceIntervalWidth !== undefined) {
        if (!isFiniteInUnitInterval(input.confidenceIntervalWidth)) {
            reasons.push('INVALID_CI_WIDTH');
        } else {
            ciWidth = input.confidenceIntervalWidth;
            if (ciWidth > maxCiWidth) {
                reasons.push('CI_WIDTH_EXCEEDS_THRESHOLD');
            }
        }
    } else if (wilson95ForTarget70 !== null) {
        ciWidth = wilson95ForTarget70.upper - wilson95ForTarget70.lower;
        if (ciWidth > maxCiWidth) {
            reasons.push('CI_WIDTH_EXCEEDS_THRESHOLD');
        }
    } else if (eceEval.valid && Array.isArray(input.reliabilityBins)) {
        const worstWidth = deriveWorstBinWilsonWidth(input.reliabilityBins);
        if (worstWidth === null) {
            reasons.push('INVALID_CI_WIDTH');
        } else {
            ciWidth = worstWidth;
            if (ciWidth > maxCiWidth) {
                reasons.push('CI_WIDTH_EXCEEDS_THRESHOLD');
            }
        }
    } else {
        reasons.push('MISSING_CI_WIDTH');
    }

    // Gate 6: Non-empty calibration period & horizon labels.
    const calibrationPeriodLabel = normalizeLabel(input.calibrationPeriodLabel);
    if (!calibrationPeriodLabel) {
        reasons.push('MISSING_CALIBRATION_PERIOD_LABEL');
    }
    const horizonLabel = normalizeLabel(input.horizonLabel);
    if (!horizonLabel) {
        reasons.push('MISSING_HORIZON_LABEL');
    }

    // Optional stale / future calibration timestamp guards.
    if (input.calibrationEndMs != null || input.nowMs != null) {
        if (
            typeof input.calibrationEndMs !== 'number' ||
            !Number.isFinite(input.calibrationEndMs) ||
            typeof input.nowMs !== 'number' ||
            !Number.isFinite(input.nowMs)
        ) {
            reasons.push('INVALID_CALIBRATION_TIMESTAMP');
        } else if (input.calibrationEndMs > input.nowMs) {
            reasons.push('FUTURE_CALIBRATION_TIMESTAMP');
        } else if (
            input.maxAgeMs != null &&
            typeof input.maxAgeMs === 'number' &&
            Number.isFinite(input.maxAgeMs) &&
            input.maxAgeMs >= 0 &&
            input.nowMs - input.calibrationEndMs > input.maxAgeMs
        ) {
            reasons.push('STALE_CALIBRATION_PERIOD');
        }
    }

    const allowed = reasons.length === 0;

    return {
        version: CALIBRATION_GATE_VERSION,
        allowed,
        status: allowed ? 'CALIBRATED_ALLOWED' : 'UNAVAILABLE',
        reasons,
        ece: eceEval.ece,
        brierScore: validBrier,
        baselineBrierScore: validBaselineBrier,
        brierSkillScore,
        sampleSize: validSampleSize,
        minSampleSize,
        confidenceIntervalWidth: ciWidth,
        maxCiWidth,
        maxEce,
        calibrationPeriodLabel,
        horizonLabel,
        wilson95ForTarget70,
        probabilitiesAllowed: allowed,
    };
}

function isValidPercentageDistribution(
    reversalPct: unknown,
    continuationPct: unknown,
    consolidationPct: unknown,
): reversalPct is number {
    if (
        typeof reversalPct !== 'number' ||
        !Number.isFinite(reversalPct) ||
        reversalPct < 0 ||
        reversalPct > 100
    ) {
        return false;
    }
    if (
        typeof continuationPct !== 'number' ||
        !Number.isFinite(continuationPct) ||
        continuationPct < 0 ||
        continuationPct > 100
    ) {
        return false;
    }
    if (
        typeof consolidationPct !== 'number' ||
        !Number.isFinite(consolidationPct) ||
        consolidationPct < 0 ||
        consolidationPct > 100
    ) {
        return false;
    }
    return Math.abs(reversalPct + continuationPct + consolidationPct - 100) <= SUM_TOLERANCE;
}

function sanitizeCount(value: number | null | undefined): number {
    return isNonNegativeInteger(value) ? value : 0;
}

function formatUnavailableReason(gate: CalibrationGateResult | null | undefined): string {
    if (!gate) {
        return 'Outcome probabilities unavailable: uncalibrated or sparse evidence.';
    }
    if (gate.reasons.includes('CONFLUENCE_NOT_PROBABILITY')) {
        return 'Outcome probabilities unavailable: confluence scores are not probabilities.';
    }
    if (gate.reasons.includes('INSUFFICIENT_SAMPLE_SIZE')) {
        return `Outcome probabilities unavailable: sparse evidence (${gate.sampleSize} / ${gate.minSampleSize} required samples).`;
    }
    if (gate.reasons.length > 0) {
        return `Outcome probabilities unavailable: calibration gate failed (${gate.reasons.join(', ')}).`;
    }
    return 'Outcome probabilities unavailable: uncalibrated or sparse evidence.';
}

/**
 * Builds the view model for the H.02 Outcome Panel.
 * Live / uncalibrated inputs strictly return status: 'UNAVAILABLE' with rows: null.
 * The illustrative 62 / 23 / 15 distribution is ONLY emitted when isLabeledUiFixture === true.
 */
export function buildOutcomePanelModel(
    input: OutcomePanelInput | null | undefined,
): OutcomePanelModel {
    const safeInput = input ?? {};
    const unresolvedCount = sanitizeCount(
        safeInput.isLabeledUiFixture
            ? safeInput.fixtureDistribution?.unresolvedCount ?? safeInput.unresolvedCount
            : safeInput.calibratedDistribution?.unresolvedCount ?? safeInput.unresolvedCount,
    );
    const horizonLabel =
        normalizeLabel(safeInput.horizonLabel ?? safeInput.gate?.horizonLabel) ??
        'Not specified';
    const calibrationPeriodLabel =
        normalizeLabel(
            safeInput.calibrationPeriodLabel ?? safeInput.gate?.calibrationPeriodLabel,
        ) ?? 'Uncalibrated';
    const sampleCount = sanitizeCount(safeInput.sampleCount ?? safeInput.gate?.sampleSize);
    const defaultUncertainty =
        safeInput.gate?.wilson95ForTarget70 != null
            ? `Wilson 95% CI: ${(safeInput.gate.wilson95ForTarget70.lower * 100).toFixed(1)}%–${(safeInput.gate.wilson95ForTarget70.upper * 100).toFixed(1)}%`
            : 'Unavailable (uncalibrated / sparse evidence)';
    const uncertaintyLabel = normalizeLabel(safeInput.uncertaintyLabel) ?? defaultUncertainty;

    if (safeInput.isLabeledUiFixture === true) {
        const reversalPct =
            safeInput.fixtureDistribution?.reversalPct ??
            DEFAULT_ILLUSTRATIVE_FIXTURE.reversalPct;
        const continuationPct =
            safeInput.fixtureDistribution?.continuationPct ??
            DEFAULT_ILLUSTRATIVE_FIXTURE.continuationPct;
        const consolidationPct =
            safeInput.fixtureDistribution?.consolidationPct ??
            DEFAULT_ILLUSTRATIVE_FIXTURE.consolidationPct;

        if (!isValidPercentageDistribution(reversalPct, continuationPct, consolidationPct)) {
            return {
                version: CALIBRATION_GATE_VERSION,
                status: 'UNAVAILABLE',
                isLabeledUiFixture: false,
                fixtureLabel: null,
                rows: null,
                unresolvedCount,
                unresolvedPolicy: UNRESOLVED_POLICY,
                reason: 'Fixture distribution rejected: percentages must be finite, non-negative, and sum to 100%.',
                horizonLabel,
                calibrationPeriodLabel,
                sampleCount,
                uncertaintyLabel: 'Unavailable (invalid fixture distribution)',
                probabilitiesHidden: true,
            };
        }

        return {
            version: CALIBRATION_GATE_VERSION,
            status: 'ILLUSTRATIVE_FIXTURE',
            isLabeledUiFixture: true,
            fixtureLabel: ILLUSTRATIVE_FIXTURE_LABEL,
            rows: [
                { key: 'REVERSAL', label: 'Reversal', pct: reversalPct },
                { key: 'CONTINUATION', label: 'Continuation', pct: continuationPct },
                { key: 'CONSOLIDATION', label: 'Consolidation', pct: consolidationPct },
            ],
            unresolvedCount,
            unresolvedPolicy: UNRESOLVED_POLICY,
            reason: `${ILLUSTRATIVE_FIXTURE_LABEL}. Unresolved outcomes (${unresolvedCount}) excluded from denominator and disclosed.`,
            horizonLabel,
            calibrationPeriodLabel,
            sampleCount,
            uncertaintyLabel,
            probabilitiesHidden: false,
        };
    }

    const gate = safeInput.gate;
    if (!gate || !gate.allowed || !gate.probabilitiesAllowed) {
        return {
            version: CALIBRATION_GATE_VERSION,
            status: 'UNAVAILABLE',
            isLabeledUiFixture: false,
            fixtureLabel: null,
            rows: null,
            unresolvedCount,
            unresolvedPolicy: UNRESOLVED_POLICY,
            reason: formatUnavailableReason(gate),
            horizonLabel,
            calibrationPeriodLabel,
            sampleCount,
            uncertaintyLabel: 'Unavailable (uncalibrated / sparse evidence)',
            probabilitiesHidden: true,
        };
    }

    const dist = safeInput.calibratedDistribution;
    if (
        !dist ||
        !isValidPercentageDistribution(
            dist.reversalPct,
            dist.continuationPct,
            dist.consolidationPct,
        ) ||
        sampleCount < gate.minSampleSize
    ) {
        return {
            version: CALIBRATION_GATE_VERSION,
            status: 'UNAVAILABLE',
            isLabeledUiFixture: false,
            fixtureLabel: null,
            rows: null,
            unresolvedCount,
            unresolvedPolicy: UNRESOLVED_POLICY,
            reason: 'Outcome probabilities unavailable: missing or invalid calibrated outcome distribution.',
            horizonLabel,
            calibrationPeriodLabel,
            sampleCount,
            uncertaintyLabel: 'Unavailable (invalid calibrated distribution)',
            probabilitiesHidden: true,
        };
    }

    return {
        version: CALIBRATION_GATE_VERSION,
        status: 'CALIBRATED',
        isLabeledUiFixture: false,
        fixtureLabel: null,
        rows: [
            { key: 'REVERSAL', label: 'Reversal', pct: dist.reversalPct },
            { key: 'CONTINUATION', label: 'Continuation', pct: dist.continuationPct },
            { key: 'CONSOLIDATION', label: 'Consolidation', pct: dist.consolidationPct },
        ],
        unresolvedCount,
        unresolvedPolicy: UNRESOLVED_POLICY,
        reason: `Calibrated on untouched holdout (${calibrationPeriodLabel}). Unresolved outcomes (${unresolvedCount}) excluded from denominator and disclosed.`,
        horizonLabel,
        calibrationPeriodLabel,
        sampleCount,
        uncertaintyLabel,
        probabilitiesHidden: false,
    };
}
