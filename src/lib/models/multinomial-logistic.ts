export const MULTINOMIAL_LOGISTIC_FEATURE_VERSION = 'G03-v1' as const;

export const MULTINOMIAL_CLASSES = [
    'REVERSAL',
    'BREAKOUT_CONTINUATION',
    'CONSOLIDATION',
] as const;

export type ResolvedOutcomeClass = (typeof MULTINOMIAL_CLASSES)[number];

export type MultinomialInputLabel =
    | ResolvedOutcomeClass
    | 'UNRESOLVED_TIMEOUT'
    | 'EXCLUDED_GAP';

export type MultinomialResearchDecision = 'RESEARCH_ONLY_HOLD' | 'REJECTED';

export type ClassWeightMode = 'NONE' | 'INVERSE_FREQUENCY';

export interface MultinomialSample {
    readonly id?: string;
    readonly labelStartMs?: number;
    readonly labelEndMs?: number;
    readonly features: readonly number[];
    readonly label: MultinomialInputLabel;
}

export interface MultinomialFitOptions {
    /** L2 regularization strength applied to weights (intercepts are unpenalized). */
    readonly l2Lambda?: number;
    /** Class-imbalance weighting mode. */
    readonly classWeightMode?: ClassWeightMode;
    /** Maximum full-batch Armijo gradient descent iterations. */
    readonly maxIterations?: number;
    /** Convergence tolerance on gradient L2 norm. */
    readonly tolerance?: number;
    /** Minimum resolved sample count required for display gating metadata. */
    readonly minSamples?: number;
    /** Optional start timestamp of evaluation window to enforce zero chronological leakage. */
    readonly evalWindowStartMs?: number;
}

export interface MultinomialLogisticModel {
    readonly featureVersion: typeof MULTINOMIAL_LOGISTIC_FEATURE_VERSION;
    readonly deployToLiveTerminal: false;
    readonly decision: MultinomialResearchDecision;
    readonly displayAllowed: false;
    readonly probabilitiesHidden: true;
    readonly classes: readonly ResolvedOutcomeClass[];
    readonly featureCount: number;
    readonly featureMeans: readonly number[];
    readonly featureStds: readonly number[];
    readonly weights: readonly (readonly number[])[];
    readonly intercepts: readonly number[];
    readonly l2Lambda: number;
    readonly classWeightMode: ClassWeightMode;
    readonly classWeights: Readonly<Record<ResolvedOutcomeClass, number>>;
    readonly classCounts: Readonly<Record<ResolvedOutcomeClass, number>>;
    readonly trainClassPriors: Readonly<Record<ResolvedOutcomeClass, number>>;
    readonly sampleCount: number;
    readonly excludedUnresolvedCount: number;
    readonly excludedGapCount: number;
    readonly excludedNonFiniteCount: number;
    readonly iterationsRun: number;
    readonly converged: boolean;
    readonly finalObjective: number;
    readonly finalGradientNorm: number;
    readonly minSamplesRequired: number;
    readonly sufficientSamples: boolean;
    readonly trainSampleIds: readonly string[];
    readonly maxTrainLabelEndMs: number | null;
    readonly dataGaps: readonly string[];
    readonly uncertaintyNotice: string;
}

export interface MultinomialPrediction {
    readonly featureVersion: typeof MULTINOMIAL_LOGISTIC_FEATURE_VERSION;
    readonly deployToLiveTerminal: false;
    readonly decision: MultinomialResearchDecision;
    readonly displayAllowed: boolean;
    readonly probabilitiesHidden: boolean;
    readonly probabilities: Readonly<Record<ResolvedOutcomeClass, number>>;
    readonly probabilitySum: number;
    readonly predictedClass: ResolvedOutcomeClass;
    readonly maxProbability: number;
    readonly entropyBits: number;
    readonly gateReasons: readonly string[];
    readonly uncertaintyNotice: string;
}

export interface CalibrationBin {
    readonly binIndex: number;
    readonly lowerBound: number;
    readonly upperBound: number;
    readonly count: number;
    readonly meanConfidence: number | null;
    readonly empiricalFrequency: number | null;
    readonly absGap: number | null;
}

export interface CalibrationEvaluationOptions {
    readonly binCount?: number;
    readonly minSamples?: number;
    readonly maxBrierScore?: number;
    readonly maxEce?: number;
    readonly enforceNoLeakage?: boolean;
}

export interface CalibrationEvaluationResult {
    readonly featureVersion: typeof MULTINOMIAL_LOGISTIC_FEATURE_VERSION;
    readonly deployToLiveTerminal: false;
    readonly decision: MultinomialResearchDecision;
    readonly displayAllowed: boolean;
    readonly probabilitiesHidden: boolean;
    readonly gateReasons: readonly string[];
    readonly sampleCount: number;
    readonly excludedUnresolvedCount: number;
    readonly excludedGapCount: number;
    readonly excludedNonFiniteCount: number;
    readonly classCounts: Readonly<Record<ResolvedOutcomeClass, number>>;
    /** Multi-class Brier score in [0, 2]: mean sum_k (p_k - y_k)^2. */
    readonly brierScore: number;
    /** Uniform 3-class Brier baseline (2/3 ≈ 0.6667). */
    readonly uniformBaselineBrier: number;
    /** Constant predictor Brier score using training-set class priors. */
    readonly trainPriorBaselineBrier: number;
    /** Skill score relative to training-prior baseline: 1 - brier / trainPriorBrier. */
    readonly brierSkillScore: number;
    readonly logLoss: number;
    readonly accuracy: number;
    readonly ece: number;
    readonly mce: number;
    readonly maxProbabilitySumError: number;
    readonly topClassBins: readonly CalibrationBin[];
    readonly perClassBins: Readonly<Record<ResolvedOutcomeClass, readonly CalibrationBin[]>>;
    readonly leakageDetected: boolean;
    readonly overlappingSampleIds: readonly string[];
    readonly dataGaps: readonly string[];
    readonly uncertaintyNotice: string;
}

const DEFAULT_UNCERTAINTY_NOTICE =
    'RESEARCH_ONLY: L2-regularized multinomial logistic regression (G03-v1). Strictly train-only scaler; unvalidated for live trading. Probabilities must remain hidden whenever sample count, leakage, or calibration gates fail.';

const K = MULTINOMIAL_CLASSES.length;
const UNIFORM_THREE_CLASS_BRIER = 2 / 3;

function isResolvedOutcomeClass(
    label: MultinomialInputLabel,
): label is ResolvedOutcomeClass {
    return (
        label === 'REVERSAL' ||
        label === 'BREAKOUT_CONTINUATION' ||
        label === 'CONSOLIDATION'
    );
}

function classIndexOf(label: ResolvedOutcomeClass): number {
    return MULTINOMIAL_CLASSES.indexOf(label);
}

function emptyClassRecord(fill = 0): Record<ResolvedOutcomeClass, number> {
    return {
        REVERSAL: fill,
        BREAKOUT_CONTINUATION: fill,
        CONSOLIDATION: fill,
    };
}

function isFiniteFeatureVector(features: readonly number[]): boolean {
    if (features.length === 0) {
        return false;
    }
    for (const v of features) {
        if (!Number.isFinite(v)) {
            return false;
        }
    }
    return true;
}

function softmaxStable(logits: readonly number[]): number[] {
    let maxLogit = -Infinity;
    for (const z of logits) {
        if (z > maxLogit) {
            maxLogit = z;
        }
    }
    const exps = new Array<number>(logits.length);
    let sum = 0;
    for (let i = 0; i < logits.length; i += 1) {
        const e = Math.exp(logits[i] - maxLogit);
        exps[i] = e;
        sum += e;
    }
    for (let i = 0; i < logits.length; i += 1) {
        exps[i] /= sum;
    }
    return exps;
}

function standardizeRow(
    features: readonly number[],
    means: readonly number[],
    stds: readonly number[],
): number[] {
    if (features.length !== means.length) {
        throw new Error(
            `Expected feature vector length ${means.length}, received ${features.length}.`,
        );
    }
    const out = new Array<number>(features.length);
    for (let d = 0; d < features.length; d += 1) {
        if (!Number.isFinite(features[d])) {
            throw new Error(`Feature[${d}] must be finite, received ${String(features[d])}.`);
        }
        const s = stds[d];
        out[d] = s > 0 ? (features[d] - means[d]) / s : 0;
    }
    return out;
}

function partitionSamples(
    samples: readonly MultinomialSample[],
    expectedFeatureCount?: number,
): {
    resolved: Array<{ sample: MultinomialSample; y: number }>;
    excludedUnresolvedCount: number;
    excludedGapCount: number;
    excludedNonFiniteCount: number;
    featureCount: number;
} {
    const resolved: Array<{ sample: MultinomialSample; y: number }> = [];
    let excludedUnresolvedCount = 0;
    let excludedGapCount = 0;
    let excludedNonFiniteCount = 0;
    let featureCount = expectedFeatureCount ?? 0;

    for (const sample of samples) {
        if (sample.label === 'UNRESOLVED_TIMEOUT') {
            excludedUnresolvedCount += 1;
            continue;
        }
        if (sample.label === 'EXCLUDED_GAP') {
            excludedGapCount += 1;
            continue;
        }
        if (!isResolvedOutcomeClass(sample.label)) {
            excludedGapCount += 1;
            continue;
        }
        if (!isFiniteFeatureVector(sample.features)) {
            excludedNonFiniteCount += 1;
            continue;
        }
        if (featureCount === 0) {
            featureCount = sample.features.length;
        } else if (sample.features.length !== featureCount) {
            throw new Error(
                `Inconsistent feature length: expected ${featureCount}, received ${sample.features.length}.`,
            );
        }
        resolved.push({ sample, y: classIndexOf(sample.label) });
    }

    return {
        resolved,
        excludedUnresolvedCount,
        excludedGapCount,
        excludedNonFiniteCount,
        featureCount,
    };
}

function computeObjectiveAndGradient(
    xScaled: readonly (readonly number[])[],
    yIdx: readonly number[],
    sampleWeights: readonly number[],
    weightSum: number,
    weights: readonly (readonly number[])[],
    intercepts: readonly number[],
    l2Lambda: number,
    computeGrad: boolean,
): { objective: number; gradW: number[][]; gradB: number[]; gradNorm: number } {
    const n = xScaled.length;
    const p = xScaled[0].length;
    const gradW = computeGrad
        ? Array.from({ length: K }, () => new Array<number>(p).fill(0))
        : [];
    const gradB = computeGrad ? new Array<number>(K).fill(0) : [];

    let nll = 0;
    const logits = new Array<number>(K);

    for (let i = 0; i < n; i += 1) {
        const row = xScaled[i];
        const y = yIdx[i];
        const alpha = sampleWeights[i] / weightSum;

        for (let k = 0; k < K; k += 1) {
            let z = intercepts[k];
            const wk = weights[k];
            for (let d = 0; d < p; d += 1) {
                z += wk[d] * row[d];
            }
            logits[k] = z;
        }
        const probs = softmaxStable(logits);
        const py = Math.max(1e-15, probs[y]);
        nll -= alpha * Math.log(py);

        if (computeGrad) {
            for (let k = 0; k < K; k += 1) {
                const diff = alpha * (probs[k] - (k === y ? 1 : 0));
                gradB[k] += diff;
                const gwk = gradW[k];
                for (let d = 0; d < p; d += 1) {
                    gwk[d] += diff * row[d];
                }
            }
        }
    }

    let l2Penalty = 0;
    for (let k = 0; k < K; k += 1) {
        const wk = weights[k];
        for (let d = 0; d < p; d += 1) {
            l2Penalty += wk[d] * wk[d];
            if (computeGrad) {
                gradW[k][d] += l2Lambda * wk[d];
            }
        }
    }

    let gradNormSq = 0;
    if (computeGrad) {
        for (let k = 0; k < K; k += 1) {
            gradNormSq += gradB[k] * gradB[k];
            for (let d = 0; d < p; d += 1) {
                gradNormSq += gradW[k][d] * gradW[k][d];
            }
        }
    }

    return {
        objective: nll + 0.5 * l2Lambda * l2Penalty,
        gradW,
        gradB,
        gradNorm: Math.sqrt(gradNormSq),
    };
}

/**
 * Fits an L2-regularized multinomial logistic regression over resolved outcomes:
 *   REVERSAL | BREAKOUT_CONTINUATION | CONSOLIDATION
 *
 * Strictly excludes UNRESOLVED_TIMEOUT, EXCLUDED_GAP, and non-finite rows.
 * Computes feature standardization strictly from resolved training rows only.
 */
export function fitMultinomialLogistic(
    samples: readonly MultinomialSample[],
    options: MultinomialFitOptions = {},
): MultinomialLogisticModel {
    const l2Lambda = options.l2Lambda ?? 1.0;
    const classWeightMode: ClassWeightMode = options.classWeightMode ?? 'NONE';
    const maxIterations = options.maxIterations ?? 400;
    const tolerance = options.tolerance ?? 1e-6;
    const minSamplesRequired = options.minSamples ?? 60;

    if (!Number.isFinite(l2Lambda) || l2Lambda < 0) {
        throw new Error(`l2Lambda must be finite and >= 0, received ${l2Lambda}.`);
    }
    if (!Number.isInteger(maxIterations) || maxIterations < 1) {
        throw new Error(`maxIterations must be a positive integer, received ${maxIterations}.`);
    }

    const {
        resolved,
        excludedUnresolvedCount,
        excludedGapCount,
        excludedNonFiniteCount,
        featureCount,
    } = partitionSamples(samples);

    const dataGaps: string[] = [];
    if (excludedUnresolvedCount > 0) {
        dataGaps.push(`Excluded ${excludedUnresolvedCount} UNRESOLVED_TIMEOUT row(s).`);
    }
    if (excludedGapCount > 0) {
        dataGaps.push(`Excluded ${excludedGapCount} EXCLUDED_GAP/unknown row(s).`);
    }
    if (excludedNonFiniteCount > 0) {
        dataGaps.push(`Excluded ${excludedNonFiniteCount} row(s) with non-finite features.`);
    }

    // Optional strict chronological leakage guard against an eval window start.
    if (
        options.evalWindowStartMs !== undefined &&
        Number.isFinite(options.evalWindowStartMs)
    ) {
        for (const item of resolved) {
            if (
                item.sample.labelEndMs !== undefined &&
                Number.isFinite(item.sample.labelEndMs) &&
                item.sample.labelEndMs >= options.evalWindowStartMs
            ) {
                throw new Error(
                    `Train-only leakage detected: training sample "${item.sample.id ?? 'unnamed'}" has labelEndMs=${item.sample.labelEndMs} >= evalWindowStartMs=${options.evalWindowStartMs}.`,
                );
            }
        }
    }

    const n = resolved.length;
    const classCounts = emptyClassRecord(0);
    const trainSampleIds: string[] = [];
    let maxTrainLabelEndMs: number | null = null;

    for (const item of resolved) {
        classCounts[MULTINOMIAL_CLASSES[item.y]] += 1;
        if (item.sample.id) {
            trainSampleIds.push(item.sample.id);
        }
        if (
            item.sample.labelEndMs !== undefined &&
            Number.isFinite(item.sample.labelEndMs)
        ) {
            maxTrainLabelEndMs =
                maxTrainLabelEndMs === null
                    ? item.sample.labelEndMs
                    : Math.max(maxTrainLabelEndMs, item.sample.labelEndMs);
        }
    }

    const trainClassPriors = emptyClassRecord(1 / K);
    const classWeights = emptyClassRecord(1);
    const presentClasses = MULTINOMIAL_CLASSES.filter((c) => classCounts[c] > 0);
    if (n > 0) {
        for (const c of MULTINOMIAL_CLASSES) {
            trainClassPriors[c] = classCounts[c] / n;
            if (classCounts[c] === 0) {
                classWeights[c] = 0;
                dataGaps.push(`Class "${c}" has 0 resolved training samples.`);
            } else if (classWeightMode === 'INVERSE_FREQUENCY') {
                classWeights[c] = n / (presentClasses.length * classCounts[c]);
            } else {
                classWeights[c] = 1;
            }
        }
    } else {
        dataGaps.push('No resolved training samples available; returning uniform research stub.');
    }

    if (n < minSamplesRequired) {
        dataGaps.push(
            `Resolved sampleCount (${n}) < minSamplesRequired (${minSamplesRequired}).`,
        );
    }

    if (n === 0 || featureCount === 0) {
        return {
            featureVersion: MULTINOMIAL_LOGISTIC_FEATURE_VERSION,
            deployToLiveTerminal: false,
            decision: 'RESEARCH_ONLY_HOLD',
            displayAllowed: false,
            probabilitiesHidden: true,
            classes: MULTINOMIAL_CLASSES,
            featureCount,
            featureMeans: new Array<number>(featureCount).fill(0),
            featureStds: new Array<number>(featureCount).fill(1),
            weights: Array.from({ length: K }, () => new Array<number>(featureCount).fill(0)),
            intercepts: new Array<number>(K).fill(0),
            l2Lambda,
            classWeightMode,
            classWeights,
            classCounts,
            trainClassPriors,
            sampleCount: 0,
            excludedUnresolvedCount,
            excludedGapCount,
            excludedNonFiniteCount,
            iterationsRun: 0,
            converged: false,
            finalObjective: Math.log(K),
            finalGradientNorm: 0,
            minSamplesRequired,
            sufficientSamples: false,
            trainSampleIds,
            maxTrainLabelEndMs,
            dataGaps,
            uncertaintyNotice: DEFAULT_UNCERTAINTY_NOTICE,
        };
    }

    // Train-only feature standardization stats.
    const featureMeans = new Array<number>(featureCount).fill(0);
    for (const item of resolved) {
        for (let d = 0; d < featureCount; d += 1) {
            featureMeans[d] += item.sample.features[d];
        }
    }
    for (let d = 0; d < featureCount; d += 1) {
        featureMeans[d] /= n;
    }

    const featureStds = new Array<number>(featureCount).fill(0);
    for (const item of resolved) {
        for (let d = 0; d < featureCount; d += 1) {
            const diff = item.sample.features[d] - featureMeans[d];
            featureStds[d] += diff * diff;
        }
    }
    for (let d = 0; d < featureCount; d += 1) {
        const variance = featureStds[d] / n;
        featureStds[d] = variance > 1e-18 ? Math.sqrt(variance) : 0;
    }

    const xScaled = resolved.map((item) =>
        standardizeRow(item.sample.features, featureMeans, featureStds),
    );
    const yIdx = resolved.map((item) => item.y);
    const sampleWeights = resolved.map(
        (item) => classWeights[MULTINOMIAL_CLASSES[item.y]],
    );
    const weightSum = sampleWeights.reduce((acc, w) => acc + w, 0);

    // Initialize weights at 0 and intercepts to log class priors (weighted).
    const weights: number[][] = Array.from({ length: K }, () =>
        new Array<number>(featureCount).fill(0),
    );
    const intercepts: number[] = MULTINOMIAL_CLASSES.map((c) => {
        const weightedCount = classCounts[c] * classWeights[c];
        return weightedCount > 0 ? Math.log(weightedCount / weightSum) : -12;
    });

    let current = computeObjectiveAndGradient(
        xScaled,
        yIdx,
        sampleWeights,
        weightSum,
        weights,
        intercepts,
        l2Lambda,
        true,
    );

    let iterationsRun = 0;
    let converged = current.gradNorm <= tolerance;
    let stepSize = 1.0;

    while (!converged && iterationsRun < maxIterations) {
        iterationsRun += 1;
        const gradNormSq = current.gradNorm * current.gradNorm;

        // Backtracking Armijo line search for guaranteed monotonic decrease.
        let accepted = false;
        let trialStep = Math.min(4.0, stepSize * 1.25);

        for (let ls = 0; ls < 30; ls += 1) {
            const nextWeights = weights.map((wk, k) =>
                wk.map((w, d) => w - trialStep * current.gradW[k][d]),
            );
            const nextIntercepts = intercepts.map(
                (b, k) => b - trialStep * current.gradB[k],
            );

            const trial = computeObjectiveAndGradient(
                xScaled,
                yIdx,
                sampleWeights,
                weightSum,
                nextWeights,
                nextIntercepts,
                l2Lambda,
                false,
            );

            if (trial.objective <= current.objective - 1e-4 * trialStep * gradNormSq) {
                for (let k = 0; k < K; k += 1) {
                    intercepts[k] = nextIntercepts[k];
                    for (let d = 0; d < featureCount; d += 1) {
                        weights[k][d] = nextWeights[k][d];
                    }
                }
                const objDecrease = current.objective - trial.objective;
                current = computeObjectiveAndGradient(
                    xScaled,
                    yIdx,
                    sampleWeights,
                    weightSum,
                    weights,
                    intercepts,
                    l2Lambda,
                    true,
                );
                stepSize = trialStep;
                accepted = true;
                if (current.gradNorm <= tolerance || objDecrease <= 1e-12) {
                    converged = true;
                }
                break;
            }
            trialStep *= 0.5;
        }

        if (!accepted) {
            break;
        }
    }

    return {
        featureVersion: MULTINOMIAL_LOGISTIC_FEATURE_VERSION,
        deployToLiveTerminal: false,
        decision: 'RESEARCH_ONLY_HOLD',
        displayAllowed: false,
        probabilitiesHidden: true,
        classes: MULTINOMIAL_CLASSES,
        featureCount,
        featureMeans,
        featureStds,
        weights,
        intercepts,
        l2Lambda,
        classWeightMode,
        classWeights,
        classCounts,
        trainClassPriors,
        sampleCount: n,
        excludedUnresolvedCount,
        excludedGapCount,
        excludedNonFiniteCount,
        iterationsRun,
        converged,
        finalObjective: current.objective,
        finalGradientNorm: current.gradNorm,
        minSamplesRequired,
        sufficientSamples: n >= minSamplesRequired,
        trainSampleIds,
        maxTrainLabelEndMs,
        dataGaps,
        uncertaintyNotice: DEFAULT_UNCERTAINTY_NOTICE,
    };
}

/**
 * Predicts calibrated-form softmax probabilities over the 3 resolved outcome classes.
 * Always guarantees probabilities sum to 1 within floating-point precision (<= 1e-9).
 */
export function predictMultinomialProbs(
    model: MultinomialLogisticModel,
    features: readonly number[],
    calibrationGate?: {
        readonly displayAllowed: boolean;
        readonly probabilitiesHidden: boolean;
        readonly gateReasons?: readonly string[];
    },
): MultinomialPrediction {
    const scaled =
        model.featureCount > 0
            ? standardizeRow(features, model.featureMeans, model.featureStds)
            : [];
    const logits = new Array<number>(K);
    for (let k = 0; k < K; k += 1) {
        let z = model.intercepts[k];
        const wk = model.weights[k];
        for (let d = 0; d < model.featureCount; d += 1) {
            z += wk[d] * scaled[d];
        }
        logits[k] = z;
    }

    const probsArr = softmaxStable(logits);
    const probabilities: Record<ResolvedOutcomeClass, number> = {
        REVERSAL: probsArr[0],
        BREAKOUT_CONTINUATION: probsArr[1],
        CONSOLIDATION: probsArr[2],
    };

    let probabilitySum = 0;
    let predictedClass: ResolvedOutcomeClass = MULTINOMIAL_CLASSES[0];
    let maxProbability = -1;
    let entropyBits = 0;

    for (let k = 0; k < K; k += 1) {
        const c = MULTINOMIAL_CLASSES[k];
        const p = probsArr[k];
        probabilitySum += p;
        if (p > maxProbability) {
            maxProbability = p;
            predictedClass = c;
        }
        if (p > 0) {
            entropyBits -= p * Math.log2(p);
        }
    }

    const gateReasons: string[] = [];
    if (!model.sufficientSamples) {
        gateReasons.push(
            `Training sampleCount (${model.sampleCount}) < minSamplesRequired (${model.minSamplesRequired}).`,
        );
    }

    let displayAllowed = false;
    let probabilitiesHidden = true;

    if (calibrationGate) {
        displayAllowed = model.sufficientSamples && calibrationGate.displayAllowed;
        probabilitiesHidden = !displayAllowed || calibrationGate.probabilitiesHidden;
        if (calibrationGate.gateReasons) {
            gateReasons.push(...calibrationGate.gateReasons);
        }
    } else {
        gateReasons.push('No out-of-sample calibration gate evaluation provided.');
    }

    return {
        featureVersion: MULTINOMIAL_LOGISTIC_FEATURE_VERSION,
        deployToLiveTerminal: false,
        decision: 'RESEARCH_ONLY_HOLD',
        displayAllowed,
        probabilitiesHidden,
        probabilities: Object.freeze(probabilities),
        probabilitySum,
        predictedClass,
        maxProbability,
        entropyBits,
        gateReasons,
        uncertaintyNotice: model.uncertaintyNotice,
    };
}

function buildReliabilityBins(
    pairs: readonly { readonly prob: number; readonly outcome: number }[],
    binCount: number,
): { bins: CalibrationBin[]; ece: number; mce: number } {
    const counts = new Array<number>(binCount).fill(0);
    const sumProb = new Array<number>(binCount).fill(0);
    const sumOutcome = new Array<number>(binCount).fill(0);

    for (const pair of pairs) {
        const clamped = Math.max(0, Math.min(1, pair.prob));
        const idx = Math.min(binCount - 1, Math.floor(clamped * binCount));
        counts[idx] += 1;
        sumProb[idx] += clamped;
        sumOutcome[idx] += pair.outcome;
    }

    const n = pairs.length;
    const bins: CalibrationBin[] = [];
    let ece = 0;
    let mce = 0;

    for (let b = 0; b < binCount; b += 1) {
        const lowerBound = b / binCount;
        const upperBound = (b + 1) / binCount;
        const count = counts[b];
        if (count === 0) {
            bins.push({
                binIndex: b,
                lowerBound,
                upperBound,
                count: 0,
                meanConfidence: null,
                empiricalFrequency: null,
                absGap: null,
            });
            continue;
        }
        const meanConfidence = sumProb[b] / count;
        const empiricalFrequency = sumOutcome[b] / count;
        const absGap = Math.abs(empiricalFrequency - meanConfidence);
        ece += (count / n) * absGap;
        if (absGap > mce) {
            mce = absGap;
        }
        bins.push({
            binIndex: b,
            lowerBound,
            upperBound,
            count,
            meanConfidence,
            empiricalFrequency,
            absGap,
        });
    }

    return { bins, ece, mce };
}

/**
 * Evaluates multi-class Brier score, log-loss, accuracy, reliability bins,
 * train-only leakage checks, and strict display gating.
 */
export function evaluateCalibrationBrier(
    model: MultinomialLogisticModel,
    evalSamples: readonly MultinomialSample[],
    options: CalibrationEvaluationOptions = {},
): CalibrationEvaluationResult {
    const binCount = options.binCount ?? 10;
    const minSamples = options.minSamples ?? model.minSamplesRequired;
    const maxBrierScore = options.maxBrierScore ?? 0.6;
    const maxEce = options.maxEce ?? 0.15;
    const enforceNoLeakage = options.enforceNoLeakage ?? true;

    if (!Number.isInteger(binCount) || binCount < 2) {
        throw new Error(`binCount must be an integer >= 2, received ${binCount}.`);
    }

    const {
        resolved,
        excludedUnresolvedCount,
        excludedGapCount,
        excludedNonFiniteCount,
    } = partitionSamples(
        evalSamples,
        model.featureCount > 0 ? model.featureCount : undefined,
    );

    const dataGaps: string[] = [...model.dataGaps];
    if (excludedUnresolvedCount > 0) {
        dataGaps.push(
            `Eval excluded ${excludedUnresolvedCount} UNRESOLVED_TIMEOUT row(s).`,
        );
    }
    if (excludedGapCount > 0) {
        dataGaps.push(`Eval excluded ${excludedGapCount} EXCLUDED_GAP/unknown row(s).`);
    }
    if (excludedNonFiniteCount > 0) {
        dataGaps.push(
            `Eval excluded ${excludedNonFiniteCount} row(s) with non-finite features.`,
        );
    }

    const trainIdSet = new Set(model.trainSampleIds);
    const overlappingSampleIds: string[] = [];
    let temporalOverlapDetected = false;

    for (const item of resolved) {
        if (item.sample.id && trainIdSet.has(item.sample.id)) {
            overlappingSampleIds.push(item.sample.id);
        }
        if (
            model.maxTrainLabelEndMs !== null &&
            item.sample.labelStartMs !== undefined &&
            Number.isFinite(item.sample.labelStartMs) &&
            item.sample.labelStartMs <= model.maxTrainLabelEndMs
        ) {
            temporalOverlapDetected = true;
        }
    }

    const leakageDetected = overlappingSampleIds.length > 0 || temporalOverlapDetected;
    const gateReasons: string[] = [];

    if (!model.sufficientSamples) {
        gateReasons.push(
            `Training sampleCount (${model.sampleCount}) < model minSamplesRequired (${model.minSamplesRequired}).`,
        );
    }
    if (resolved.length < minSamples) {
        gateReasons.push(
            `Evaluation sampleCount (${resolved.length}) < minSamples (${minSamples}).`,
        );
    }
    if (enforceNoLeakage && leakageDetected) {
        if (overlappingSampleIds.length > 0) {
            gateReasons.push(
                `Leakage detected: ${overlappingSampleIds.length} overlapping sample ID(s) between train and eval.`,
            );
        }
        if (temporalOverlapDetected) {
            gateReasons.push(
                `Leakage detected: evaluation labelStartMs overlaps training maxTrainLabelEndMs (${model.maxTrainLabelEndMs}).`,
            );
        }
    }

    const classCounts = emptyClassRecord(0);
    if (resolved.length === 0) {
        const emptyBins = buildReliabilityBins([], binCount).bins;
        return {
            featureVersion: MULTINOMIAL_LOGISTIC_FEATURE_VERSION,
            deployToLiveTerminal: false,
            decision: 'RESEARCH_ONLY_HOLD',
            displayAllowed: false,
            probabilitiesHidden: true,
            gateReasons,
            sampleCount: 0,
            excludedUnresolvedCount,
            excludedGapCount,
            excludedNonFiniteCount,
            classCounts,
            brierScore: UNIFORM_THREE_CLASS_BRIER,
            uniformBaselineBrier: UNIFORM_THREE_CLASS_BRIER,
            trainPriorBaselineBrier: UNIFORM_THREE_CLASS_BRIER,
            brierSkillScore: 0,
            logLoss: Math.log(K),
            accuracy: 0,
            ece: 1,
            mce: 1,
            maxProbabilitySumError: 0,
            topClassBins: emptyBins,
            perClassBins: {
                REVERSAL: emptyBins,
                BREAKOUT_CONTINUATION: emptyBins,
                CONSOLIDATION: emptyBins,
            },
            leakageDetected,
            overlappingSampleIds,
            dataGaps,
            uncertaintyNotice: model.uncertaintyNotice,
        };
    }

    let brierSum = 0;
    let trainPriorBrierSum = 0;
    let logLossSum = 0;
    let correctCount = 0;
    let maxProbabilitySumError = 0;

    const topClassPairs: Array<{ prob: number; outcome: number }> = [];
    const perClassPairs: Record<
        ResolvedOutcomeClass,
        Array<{ prob: number; outcome: number }>
    > = {
        REVERSAL: [],
        BREAKOUT_CONTINUATION: [],
        CONSOLIDATION: [],
    };

    for (const item of resolved) {
        const pred = predictMultinomialProbs(model, item.sample.features);
        const trueClass = MULTINOMIAL_CLASSES[item.y];
        classCounts[trueClass] += 1;

        const sumErr = Math.abs(pred.probabilitySum - 1);
        if (sumErr > maxProbabilitySumError) {
            maxProbabilitySumError = sumErr;
        }

        let rowBrier = 0;
        let rowPriorBrier = 0;
        for (const c of MULTINOMIAL_CLASSES) {
            const p = pred.probabilities[c];
            const priorP = model.trainClassPriors[c];
            const y = c === trueClass ? 1 : 0;
            rowBrier += (p - y) * (p - y);
            rowPriorBrier += (priorP - y) * (priorP - y);
            perClassPairs[c].push({ prob: p, outcome: y });
        }

        brierSum += rowBrier;
        trainPriorBrierSum += rowPriorBrier;
        logLossSum -= Math.log(Math.max(1e-15, pred.probabilities[trueClass]));

        const isCorrect = pred.predictedClass === trueClass ? 1 : 0;
        correctCount += isCorrect;
        topClassPairs.push({ prob: pred.maxProbability, outcome: isCorrect });
    }

    const n = resolved.length;
    const brierScore = brierSum / n;
    const trainPriorBaselineBrier = trainPriorBrierSum / n;
    const brierSkillScore =
        trainPriorBaselineBrier > 1e-12
            ? 1 - brierScore / trainPriorBaselineBrier
            : 0;
    const logLoss = logLossSum / n;
    const accuracy = correctCount / n;

    const topReliability = buildReliabilityBins(topClassPairs, binCount);
    const perClassBins: Record<ResolvedOutcomeClass, readonly CalibrationBin[]> = {
        REVERSAL: buildReliabilityBins(perClassPairs.REVERSAL, binCount).bins,
        BREAKOUT_CONTINUATION: buildReliabilityBins(
            perClassPairs.BREAKOUT_CONTINUATION,
            binCount,
        ).bins,
        CONSOLIDATION: buildReliabilityBins(perClassPairs.CONSOLIDATION, binCount).bins,
    };

    if (brierScore > maxBrierScore) {
        gateReasons.push(
            `Brier score (${brierScore.toFixed(4)}) exceeds maxBrierScore (${maxBrierScore.toFixed(4)}).`,
        );
    }
    if (topReliability.ece > maxEce) {
        gateReasons.push(
            `Calibration ECE (${topReliability.ece.toFixed(4)}) exceeds maxEce (${maxEce.toFixed(4)}).`,
        );
    }

    const displayAllowed = gateReasons.length === 0;
    const probabilitiesHidden = !displayAllowed;

    return {
        featureVersion: MULTINOMIAL_LOGISTIC_FEATURE_VERSION,
        deployToLiveTerminal: false,
        decision: 'RESEARCH_ONLY_HOLD',
        displayAllowed,
        probabilitiesHidden,
        gateReasons,
        sampleCount: n,
        excludedUnresolvedCount,
        excludedGapCount,
        excludedNonFiniteCount,
        classCounts,
        brierScore,
        uniformBaselineBrier: UNIFORM_THREE_CLASS_BRIER,
        trainPriorBaselineBrier,
        brierSkillScore,
        logLoss,
        accuracy,
        ece: topReliability.ece,
        mce: topReliability.mce,
        maxProbabilitySumError,
        topClassBins: topReliability.bins,
        perClassBins,
        leakageDetected,
        overlappingSampleIds,
        dataGaps,
        uncertaintyNotice: model.uncertaintyNotice,
    };
}
