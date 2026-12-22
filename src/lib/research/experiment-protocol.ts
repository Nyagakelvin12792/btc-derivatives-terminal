export const EXPERIMENT_PROTOCOL_VERSION = 'E07-v1' as const;

export interface ProtocolSampleV1 {
    readonly id: string;
    readonly labelStartMs: number;
    readonly labelEndMs: number;
}

export type WalkForwardMode = 'EXPANDING' | 'ROLLING';

export interface WalkForwardSplitConfigV1 {
    readonly holdoutFraction: number;
    readonly minHoldoutSamples?: number;
    readonly foldCount?: number;
    readonly initialTrainFraction?: number;
    readonly minTrainSamples?: number;
    readonly calibrationSize?: number;
    readonly stepSize?: number;
    readonly embargoMs?: number;
    readonly mode?: WalkForwardMode;
    readonly rollingTrainSize?: number;
}

export interface WalkForwardFoldV1<T extends ProtocolSampleV1> {
    readonly protocolVersion: typeof EXPERIMENT_PROTOCOL_VERSION;
    readonly foldIndex: number;
    readonly mode: WalkForwardMode;
    readonly train: readonly T[];
    readonly calibration: readonly T[];
    readonly trainStartMs: number | null;
    readonly trainEndMs: number | null;
    readonly evalStartMs: number;
    readonly evalEndMs: number;
    readonly embargoMs: number;
    readonly purgedCount: number;
    readonly purgedIds: readonly string[];
}

export interface WalkForwardSplitsResultV1<T extends ProtocolSampleV1> {
    readonly protocolVersion: typeof EXPERIMENT_PROTOCOL_VERSION;
    readonly totalSamples: number;
    readonly developmentCount: number;
    readonly finalHoldout: readonly T[];
    readonly finalHoldoutStartMs: number;
    readonly finalHoldoutEndMs: number;
    readonly holdoutFractionRequested: number;
    readonly embargoMs: number;
    readonly folds: readonly WalkForwardFoldV1<T>[];
}

export interface FeatureScalerStatsV1 {
    readonly mean: number;
    readonly std: number;
    readonly effectiveStd: number;
    readonly isConstant: boolean;
}

export interface StandardScalerV1<K extends string = string> {
    readonly protocolVersion: typeof EXPERIMENT_PROTOCOL_VERSION;
    readonly featureKeys: readonly K[];
    readonly trainRowCount: number;
    readonly epsilon: number;
    readonly stats: Readonly<Record<K, FeatureScalerStatsV1>>;
}

function assertValidInterval(sample: ProtocolSampleV1): void {
    if (!Number.isFinite(sample.labelStartMs) || !Number.isFinite(sample.labelEndMs)) {
        throw new Error(
            `Sample "${sample.id}" has non-finite label interval [${sample.labelStartMs}, ${sample.labelEndMs}].`,
        );
    }
    if (sample.labelEndMs < sample.labelStartMs) {
        throw new Error(
            `Sample "${sample.id}" has inverted label interval [${sample.labelStartMs}, ${sample.labelEndMs}].`,
        );
    }
}

function sortChronologically<T extends ProtocolSampleV1>(
    samples: readonly T[],
): T[] {
    for (const s of samples) {
        assertValidInterval(s);
    }
    return [...samples].sort((a, b) => {
        if (a.labelStartMs !== b.labelStartMs) {
            return a.labelStartMs - b.labelStartMs;
        }
        return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
    });
}

/**
 * Drops any training sample whose closed label interval `[labelStartMs, labelEndMs]`
 * overlaps the purged evaluation window `[evalStartMs - embargoMs, evalEndMs]`.
 */
export function purgeOverlappingLabels<T extends ProtocolSampleV1>(
    trainSamples: readonly T[],
    evalStartMs: number,
    evalEndMs: number,
    embargoMs = 0,
): T[] {
    if (!Number.isFinite(evalStartMs) || !Number.isFinite(evalEndMs)) {
        throw new Error('evalStartMs and evalEndMs must be finite timestamps.');
    }
    if (evalEndMs < evalStartMs) {
        throw new Error('evalEndMs must be >= evalStartMs.');
    }
    if (!Number.isFinite(embargoMs) || embargoMs < 0) {
        throw new Error('embargoMs must be a finite non-negative number.');
    }

    const windowStart = evalStartMs - embargoMs;
    const windowEnd = evalEndMs;
    const kept: T[] = [];

    for (const sample of trainSamples) {
        assertValidInterval(sample);
        const overlaps =
            sample.labelStartMs <= windowEnd &&
            sample.labelEndMs >= windowStart;
        if (!overlaps) {
            kept.push(sample);
        }
    }

    return kept;
}

/**
 * Builds deterministic chronological walk-forward folds (`train`, `calibration`)
 * plus a strictly untouched `finalHoldout` partition at the tail of the timeline.
 *
 * Every fold's training set is purged against both its own calibration interval
 * (with embargo) and the final holdout interval (with embargo) so zero label
 * intervals can overlap across splits.
 */
export function createWalkForwardSplits<T extends ProtocolSampleV1>(
    samples: readonly T[],
    config: WalkForwardSplitConfigV1,
): WalkForwardSplitsResultV1<T> {
    if (
        !Number.isFinite(config.holdoutFraction) ||
        config.holdoutFraction <= 0 ||
        config.holdoutFraction >= 0.5
    ) {
        throw new Error(
            'holdoutFraction must be strictly within (0, 0.5) to preserve an untouched final holdout.',
        );
    }

    const embargoMs = config.embargoMs ?? 0;
    if (!Number.isFinite(embargoMs) || embargoMs < 0) {
        throw new Error('embargoMs must be a finite non-negative number.');
    }

    const mode: WalkForwardMode = config.mode ?? 'EXPANDING';
    const sorted = sortChronologically(samples);
    const totalSamples = sorted.length;

    const minHoldoutSamples = Math.max(1, Math.floor(config.minHoldoutSamples ?? 1));
    const holdoutCount = Math.max(
        minHoldoutSamples,
        Math.floor(totalSamples * config.holdoutFraction),
    );
    const developmentCount = totalSamples - holdoutCount;

    if (developmentCount < 2) {
        throw new Error(
            `Not enough samples (${totalSamples}) to reserve holdout (${holdoutCount}) and build walk-forward folds.`,
        );
    }

    const development = sorted.slice(0, developmentCount);
    const finalHoldout = sorted.slice(developmentCount);
    const finalHoldoutStartMs = finalHoldout[0].labelStartMs;
    const finalHoldoutEndMs = finalHoldout.reduce(
        (maxEnd, s) => Math.max(maxEnd, s.labelEndMs),
        finalHoldout[0].labelEndMs,
    );

    const requestedFoldCount = config.foldCount ?? 3;
    if (!Number.isInteger(requestedFoldCount) || requestedFoldCount < 1) {
        throw new Error('foldCount must be a positive integer.');
    }

    const initialTrainFraction = config.initialTrainFraction ?? 0.5;
    if (
        !Number.isFinite(initialTrainFraction) ||
        initialTrainFraction <= 0 ||
        initialTrainFraction >= 1
    ) {
        throw new Error('initialTrainFraction must be strictly within (0, 1).');
    }

    const minTrainSamples = Math.max(1, Math.floor(config.minTrainSamples ?? 1));
    const initialTrainSize = Math.max(
        minTrainSamples,
        Math.floor(developmentCount * initialTrainFraction),
    );

    if (initialTrainSize >= developmentCount) {
        throw new Error(
            `initialTrainSize (${initialTrainSize}) must be strictly smaller than developmentCount (${developmentCount}).`,
        );
    }

    const remainingForCalibration = developmentCount - initialTrainSize;
    const calibrationSize =
        config.calibrationSize !== undefined
            ? Math.max(1, Math.floor(config.calibrationSize))
            : Math.max(1, Math.floor(remainingForCalibration / requestedFoldCount));
    const stepSize =
        config.stepSize !== undefined
            ? Math.max(1, Math.floor(config.stepSize))
            : calibrationSize;

    const folds: WalkForwardFoldV1<T>[] = [];
    for (let foldIndex = 0; foldIndex < requestedFoldCount; foldIndex++) {
        const calStartIdx = initialTrainSize + foldIndex * stepSize;
        if (calStartIdx >= developmentCount) {
            break;
        }
        const calEndIdx = Math.min(developmentCount, calStartIdx + calibrationSize);
        const calibration = development.slice(calStartIdx, calEndIdx);
        if (calibration.length === 0) {
            break;
        }

        const evalStartMs = calibration[0].labelStartMs;
        const evalEndMs = calibration.reduce(
            (maxEnd, s) => Math.max(maxEnd, s.labelEndMs),
            calibration[0].labelEndMs,
        );

        const rawTrainStartIdx =
            mode === 'ROLLING'
                ? Math.max(
                      0,
                      calStartIdx -
                          Math.max(1, Math.floor(config.rollingTrainSize ?? initialTrainSize)),
                  )
                : 0;
        const rawTrain = development.slice(rawTrainStartIdx, calStartIdx);

        // First purge against fold's calibration window (+ embargo), then also against final holdout (+ embargo).
        const afterCalPurge = purgeOverlappingLabels(
            rawTrain,
            evalStartMs,
            evalEndMs,
            embargoMs,
        );
        const purgedTrain = purgeOverlappingLabels(
            afterCalPurge,
            finalHoldoutStartMs,
            finalHoldoutEndMs,
            embargoMs,
        );

        const keptIds = new Set(purgedTrain.map((s) => s.id));
        const purgedIds = rawTrain
            .filter((s) => !keptIds.has(s.id))
            .map((s) => s.id);

        const trainStartMs =
            purgedTrain.length > 0 ? purgedTrain[0].labelStartMs : null;
        const trainEndMs =
            purgedTrain.length > 0
                ? purgedTrain.reduce(
                      (maxEnd, s) => Math.max(maxEnd, s.labelEndMs),
                      purgedTrain[0].labelEndMs,
                  )
                : null;

        folds.push(
            Object.freeze({
                protocolVersion: EXPERIMENT_PROTOCOL_VERSION,
                foldIndex,
                mode,
                train: Object.freeze(purgedTrain),
                calibration: Object.freeze(calibration),
                trainStartMs,
                trainEndMs,
                evalStartMs,
                evalEndMs,
                embargoMs,
                purgedCount: purgedIds.length,
                purgedIds: Object.freeze(purgedIds),
            }),
        );
    }

    if (folds.length === 0) {
        throw new Error('Unable to construct any valid walk-forward folds from configuration.');
    }

    return Object.freeze({
        protocolVersion: EXPERIMENT_PROTOCOL_VERSION,
        totalSamples,
        developmentCount,
        finalHoldout: Object.freeze(finalHoldout),
        finalHoldoutStartMs,
        finalHoldoutEndMs,
        holdoutFractionRequested: config.holdoutFraction,
        embargoMs,
        folds: Object.freeze(folds),
    });
}

/**
 * Fits a population mean/std standard scaler strictly on `trainRows`.
 * Constant / zero-variance features are flagged (`isConstant: true`) and scaled
 * safely to `0` rather than producing `NaN` or `Infinity`.
 */
export function fitStandardScalerOnTrainOnly<
    K extends string,
    T extends Readonly<Record<K, number>>,
>(
    trainRows: readonly T[],
    featureKeys: readonly K[],
    epsilon = 1e-12,
): StandardScalerV1<K> {
    if (trainRows.length === 0) {
        throw new Error('Cannot fit standard scaler on an empty trainRows slice.');
    }
    if (featureKeys.length === 0) {
        throw new Error('featureKeys must contain at least one key.');
    }
    if (!Number.isFinite(epsilon) || epsilon <= 0) {
        throw new Error('epsilon must be a finite positive number.');
    }

    const n = trainRows.length;
    const stats = {} as Record<K, FeatureScalerStatsV1>;

    for (const key of featureKeys) {
        let sum = 0;
        for (const row of trainRows) {
            const value = row[key];
            if (!Number.isFinite(value)) {
                throw new Error(
                    `Non-finite training value encountered for feature "${key}".`,
                );
            }
            sum += value;
        }
        const mean = sum / n;

        let varianceSum = 0;
        for (const row of trainRows) {
            const diff = row[key] - mean;
            varianceSum += diff * diff;
        }
        const std = Math.sqrt(varianceSum / n);
        const isConstant = !Number.isFinite(std) || std <= epsilon;

        stats[key] = Object.freeze({
            mean,
            std: isConstant ? 0 : std,
            effectiveStd: isConstant ? 1 : std,
            isConstant,
        });
    }

    return Object.freeze({
        protocolVersion: EXPERIMENT_PROTOCOL_VERSION,
        featureKeys: Object.freeze([...featureKeys]),
        trainRowCount: n,
        epsilon,
        stats: Object.freeze(stats),
    });
}

/**
 * Applies a previously fitted train-only standard scaler without mutating
 * input rows. Constant features map deterministically to `0`.
 */
export function applyStandardScaler<
    K extends string,
    T extends Readonly<Record<K, number>>,
>(rows: readonly T[], scaler: StandardScalerV1<K>): T[] {
    return rows.map((row) => {
        const next: Record<string, unknown> = { ...row };
        for (const key of scaler.featureKeys) {
            const raw = row[key];
            if (!Number.isFinite(raw)) {
                throw new Error(
                    `Non-finite value encountered while scaling feature "${key}".`,
                );
            }
            const stat = scaler.stats[key];
            next[key] = stat.isConstant ? 0 : (raw - stat.mean) / stat.effectiveStd;
        }
        return next as T;
    });
}
