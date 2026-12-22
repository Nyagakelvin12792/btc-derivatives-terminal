export const GAMMA_INCREMENTAL_VERSION = 'G04-v1' as const;

export const DEALER_SIGN_ASSUMPTIONS = [
    'CALL_POS_PUT_NEG_ASSUMPTION',
    'INVERTED_CALL_NEG_PUT_POS',
    'GROSS_ONLY',
] as const;

export type DealerSignAssumption = (typeof DEALER_SIGN_ASSUMPTIONS)[number];

export type WallRank = 'C1' | 'C2' | 'P1' | 'P2' | 'OTHER';

export const WALL_RANKS: readonly WallRank[] = ['C1', 'C2', 'P1', 'P2', 'OTHER'] as const;

export type GammaIncrementalStatus = 'EVALUATED' | 'INSUFFICIENT_EVIDENCE';

export type GammaResearchDecision = 'RESEARCH_ONLY_HOLD';

export type GammaEvidenceAssessment =
    | 'INSUFFICIENT_EVIDENCE'
    | 'POSITIVE_RESEARCH_SIGNAL_UNVALIDATED'
    | 'NO_INCREMENTAL_GAIN'
    | 'SIGN_SENSITIVE_UNSTABLE';

export interface GammaMatchedVisit {
    readonly id: string;
    readonly timestampMs?: number;
    readonly regime?: string;
    readonly wallRank: WallRank;
    readonly held: boolean;
    /** Price-only / structural baseline score (finite number, higher = stronger structural support/resistance). */
    readonly baselineScore: number;
    /** Concentration of wall gamma at this strike relative to nearby expiry/chain gamma, in [0, 100]. */
    readonly concentrationPct: number;
    /** Ratio of primary wall gamma to nearest competing wall gamma (>= 0). */
    readonly competitionRatio: number;
    /** Whether the wall migrated since the prior snapshot. */
    readonly migrated: boolean;
    /** Optional raw call gamma magnitude for dealer-sign sensitivity analysis. */
    readonly callGamma?: number;
    /** Optional raw put gamma magnitude for dealer-sign sensitivity analysis. */
    readonly putGamma?: number;
    /** Optional identifier linking matched price-only vs gamma-annotated visits. */
    readonly matchGroupId?: string;
    /** Set false if the gamma snapshot was missing/stale for this visit. Defaults to true. */
    readonly hasGammaSnapshot?: boolean;
}

export interface GammaIncrementalConfig {
    readonly minSamples?: number;
    readonly folds?: number;
    readonly l2Penalty?: number;
    readonly learningRate?: number;
    readonly maxIterations?: number;
    readonly minImprovementDelta?: number;
    readonly assumptions?: readonly DealerSignAssumption[];
}

export interface WallRankHoldStats {
    readonly rank: WallRank;
    /** Explicit guard: wall rank labels (C1/P1 vs C2/P2) are ordinal size ranks, never hold probabilities. */
    readonly rankIsNotProbability: true;
    readonly visitCount: number;
    readonly heldCount: number;
    readonly empiricalHoldRate: number | null;
    readonly wilson95Ci: readonly [number, number] | null;
    readonly meanConcentrationPct: number | null;
    readonly meanCompetitionRatio: number | null;
    readonly migratedRate: number | null;
}

export interface RankConflationAudit {
    readonly rankIsNotProbability: true;
    readonly ranksOrderedByEmpiricalHoldRate: readonly WallRank[];
    readonly primaryExceedsSecondaryCalls: boolean | null;
    readonly primaryExceedsSecondaryPuts: boolean | null;
    readonly auditNote: string;
}

export interface BinaryClassifierMetrics {
    readonly sampleCount: number;
    readonly positiveRate: number;
    readonly brierScore: number;
    readonly logLoss: number;
    readonly rocAuc: number | null;
    readonly accuracyAtHalf: number;
}

export interface GammaAssumptionSensitivityResult {
    readonly assumption: DealerSignAssumption;
    readonly signConventionNote: string;
    readonly usedRankProxyForSign: boolean;
    readonly matchedCount: number;
    readonly meanEffectiveSignedGamma: number;
    readonly baselineMetrics: BinaryClassifierMetrics;
    readonly gammaAugmentedMetrics: BinaryClassifierMetrics;
    /** Positive means gamma-augmented model reduced Brier score vs baseline. */
    readonly deltaBrier: number;
    /** Positive means gamma-augmented model reduced log-loss vs baseline. */
    readonly deltaLogLoss: number;
    /** Positive means gamma-augmented model raised ROC-AUC vs baseline. */
    readonly deltaAuc: number | null;
    readonly gammaBeatsBaselineOnBrier: boolean;
    readonly gammaBeatsBaselineOnLogLoss: boolean;
    readonly gammaBeatsBaselineOnAuc: boolean | null;
}

export interface GammaDescriptiveDiagnostics {
    readonly highConcentrationThresholdPct: number;
    readonly highConcentrationCount: number;
    readonly highConcentrationHoldRate: number | null;
    readonly lowConcentrationCount: number;
    readonly lowConcentrationHoldRate: number | null;
    readonly migratedCount: number;
    readonly migratedHoldRate: number | null;
    readonly nonMigratedCount: number;
    readonly nonMigratedHoldRate: number | null;
    readonly meanCompetitionRatioHeld: number | null;
    readonly meanCompetitionRatioBroken: number | null;
}

export interface GammaIncrementalResult {
    readonly featureVersion: typeof GAMMA_INCREMENTAL_VERSION;
    readonly status: GammaIncrementalStatus;
    readonly decision: GammaResearchDecision;
    readonly deployToLiveTerminal: false;
    readonly evidenceAssessment: GammaEvidenceAssessment;
    readonly totalVisitsProvided: number;
    readonly matchedSampleCount: number;
    readonly excludedUnmatchedCount: number;
    readonly minSamplesRequired: number;
    readonly foldsUsed: number;
    readonly wallRankBreakdown: readonly WallRankHoldStats[];
    readonly rankConflationAudit: RankConflationAudit;
    readonly descriptiveDiagnostics: GammaDescriptiveDiagnostics;
    readonly baselineMetrics: BinaryClassifierMetrics | null;
    readonly assumptionSensitivity: readonly GammaAssumptionSensitivityResult[];
    readonly signSensitivitySpreadBrier: number | null;
    readonly dataGaps: readonly string[];
    readonly uncertaintyNotice: string;
}

const DEFAULT_MIN_SAMPLES = 30;
const DEFAULT_FOLDS = 5;
const DEFAULT_L2_PENALTY = 1.0;
const DEFAULT_LEARNING_RATE = 0.25;
const DEFAULT_MAX_ITERATIONS = 300;
const DEFAULT_MIN_IMPROVEMENT_DELTA = 0.005;
const EPS = 1e-9;
const PROB_CLIP = 1e-6;
const WILSON_Z_95 = 1.959963984540054;

function assertFinite(value: number, label: string): number {
    if (!Number.isFinite(value)) {
        throw new Error(`Expected finite number for ${label}, received ${String(value)}.`);
    }
    return value;
}

function clampProb(p: number): number {
    if (p < PROB_CLIP) return PROB_CLIP;
    if (p > 1 - PROB_CLIP) return 1 - PROB_CLIP;
    return p;
}

function sigmoid(z: number): number {
    if (z >= 0) {
        const ez = Math.exp(-z);
        return 1 / (1 + ez);
    }
    const ez = Math.exp(z);
    return ez / (1 + ez);
}

function computeWilson95Ci(successes: number, total: number): readonly [number, number] | null {
    if (total <= 0) return null;
    const p = successes / total;
    const z2 = WILSON_Z_95 * WILSON_Z_95;
    const denom = 1 + z2 / total;
    const center = (p + z2 / (2 * total)) / denom;
    const margin = (WILSON_Z_95 * Math.sqrt((p * (1 - p) + z2 / (4 * total)) / total)) / denom;
    return [Math.max(0, center - margin), Math.min(1, center + margin)];
}

function computeMean(values: readonly number[]): number | null {
    if (values.length === 0) return null;
    let sum = 0;
    for (let i = 0; i < values.length; i += 1) {
        sum += values[i];
    }
    return sum / values.length;
}

function computeMedian(values: readonly number[]): number {
    if (values.length === 0) return 0;
    const sorted = [...values].sort((a, b) => a - b);
    const mid = Math.floor(sorted.length / 2);
    if (sorted.length % 2 === 1) {
        return sorted[mid];
    }
    return (sorted[mid - 1] + sorted[mid]) / 2;
}

function computeRocAuc(yTrue: readonly number[], yProb: readonly number[]): number | null {
    const pos: number[] = [];
    const neg: number[] = [];
    for (let i = 0; i < yTrue.length; i += 1) {
        if (yTrue[i] === 1) {
            pos.push(yProb[i]);
        } else {
            neg.push(yProb[i]);
        }
    }
    if (pos.length === 0 || neg.length === 0) return null;

    let concordant = 0;
    for (let i = 0; i < pos.length; i += 1) {
        for (let j = 0; j < neg.length; j += 1) {
            if (pos[i] > neg[j]) {
                concordant += 1;
            } else if (pos[i] === neg[j]) {
                concordant += 0.5;
            }
        }
    }
    return concordant / (pos.length * neg.length);
}

function computeBinaryMetrics(
    yTrue: readonly number[],
    yProb: readonly number[],
): BinaryClassifierMetrics {
    const n = yTrue.length;
    if (n === 0) {
        throw new Error('Cannot compute classifier metrics on empty predictions.');
    }
    let posCount = 0;
    let brierSum = 0;
    let logLossSum = 0;
    let correct = 0;

    for (let i = 0; i < n; i += 1) {
        const y = yTrue[i];
        const p = clampProb(yProb[i]);
        posCount += y;
        const diff = p - y;
        brierSum += diff * diff;
        logLossSum -= y * Math.log(p) + (1 - y) * Math.log(1 - p);
        const pred = p >= 0.5 ? 1 : 0;
        if (pred === y) correct += 1;
    }

    return {
        sampleCount: n,
        positiveRate: posCount / n,
        brierScore: brierSum / n,
        logLoss: logLossSum / n,
        rocAuc: computeRocAuc(yTrue, yProb),
        accuracyAtHalf: correct / n,
    };
}

interface Scaler {
    readonly means: readonly number[];
    readonly stds: readonly number[];
}

function fitScaler(matrix: readonly (readonly number[])[]): Scaler {
    const dims = matrix[0].length;
    const n = matrix.length;
    const means = new Array<number>(dims).fill(0);
    const stds = new Array<number>(dims).fill(1);

    for (let d = 0; d < dims; d += 1) {
        let sum = 0;
        for (let i = 0; i < n; i += 1) sum += matrix[i][d];
        means[d] = sum / n;
    }

    for (let d = 0; d < dims; d += 1) {
        let varSum = 0;
        for (let i = 0; i < n; i += 1) {
            const diff = matrix[i][d] - means[d];
            varSum += diff * diff;
        }
        const std = Math.sqrt(varSum / n);
        stds[d] = std > EPS ? std : 1;
    }

    return { means, stds };
}

function applyScaler(row: readonly number[], scaler: Scaler): number[] {
    const out = new Array<number>(row.length);
    for (let d = 0; d < row.length; d += 1) {
        out[d] = (row[d] - scaler.means[d]) / scaler.stds[d];
    }
    return out;
}

/**
 * Deterministic L2-regularized logistic regression fit via batch gradient descent.
 * Intercept is unregularized; feature columns are standardized strictly on the training fold.
 */
function fitPredictLogistic(
    trainXRaw: readonly (readonly number[])[],
    trainY: readonly number[],
    evalXRaw: readonly (readonly number[])[],
    l2Penalty: number,
    learningRate: number,
    maxIterations: number,
): number[] {
    const n = trainXRaw.length;
    const d = trainXRaw[0].length;
    const scaler = fitScaler(trainXRaw);
    const trainX = trainXRaw.map((row) => applyScaler(row, scaler));
    const evalX = evalXRaw.map((row) => applyScaler(row, scaler));

    let pos = 0;
    for (let i = 0; i < n; i += 1) pos += trainY[i];
    const baseRate = clampProb(pos / n);
    let bias = Math.log(baseRate / (1 - baseRate));
    const weights = new Array<number>(d).fill(0);
    const gradW = new Array<number>(d).fill(0);

    for (let iter = 0; iter < maxIterations; iter += 1) {
        let gradB = 0;
        gradW.fill(0);

        for (let i = 0; i < n; i += 1) {
            let z = bias;
            const row = trainX[i];
            for (let j = 0; j < d; j += 1) {
                z += weights[j] * row[j];
            }
            const err = sigmoid(z) - trainY[i];
            gradB += err;
            for (let j = 0; j < d; j += 1) {
                gradW[j] += err * row[j];
            }
        }

        const invN = 1 / n;
        bias -= learningRate * gradB * invN;
        for (let j = 0; j < d; j += 1) {
            const regGrad = (l2Penalty * weights[j]) * invN;
            weights[j] -= learningRate * (gradW[j] * invN + regGrad);
        }
    }

    const preds = new Array<number>(evalX.length);
    for (let i = 0; i < evalX.length; i += 1) {
        let z = bias;
        const row = evalX[i];
        for (let j = 0; j < d; j += 1) {
            z += weights[j] * row[j];
        }
        preds[i] = sigmoid(z);
    }
    return preds;
}

function runBlockedCrossValidation(
    features: readonly (readonly number[])[],
    labels: readonly number[],
    foldsRequested: number,
    l2Penalty: number,
    learningRate: number,
    maxIterations: number,
): number[] {
    const n = features.length;
    const folds = Math.max(2, Math.min(foldsRequested, n));
    const preds = new Array<number>(n).fill(0);

    for (let f = 0; f < folds; f += 1) {
        const start = Math.floor((f * n) / folds);
        const end = Math.floor(((f + 1) * n) / folds);

        const trainX: (readonly number[])[] = [];
        const trainY: number[] = [];
        const evalX: (readonly number[])[] = [];
        const evalIndices: number[] = [];

        for (let i = 0; i < n; i += 1) {
            if (i >= start && i < end) {
                evalX.push(features[i]);
                evalIndices.push(i);
            } else {
                trainX.push(features[i]);
                trainY.push(labels[i]);
            }
        }

        const foldPreds = fitPredictLogistic(
            trainX,
            trainY,
            evalX,
            l2Penalty,
            learningRate,
            maxIterations,
        );
        for (let k = 0; k < evalIndices.length; k += 1) {
            preds[evalIndices[k]] = foldPreds[k];
        }
    }

    return preds;
}

function computeEffectiveSignedGamma(
    visit: GammaMatchedVisit,
    assumption: DealerSignAssumption,
): { readonly signedFeature: number; readonly usedRankProxy: boolean } {
    const hasRaw =
        visit.callGamma !== undefined &&
        visit.putGamma !== undefined &&
        Number.isFinite(visit.callGamma) &&
        Number.isFinite(visit.putGamma);

    if (hasRaw) {
        const callG = visit.callGamma as number;
        const putG = visit.putGamma as number;
        const gross = Math.abs(callG) + Math.abs(putG);
        if (assumption === 'GROSS_ONLY') {
            return {
                signedFeature: 0,
                usedRankProxy: false,
            };
        }
        const normalizedNet = gross > EPS ? (callG - putG) / gross : 0;
        const signedFeature =
            assumption === 'CALL_POS_PUT_NEG_ASSUMPTION' ? normalizedNet : -normalizedNet;
        return { signedFeature, usedRankProxy: false };
    }

    if (assumption === 'GROSS_ONLY') {
        return { signedFeature: 0, usedRankProxy: false };
    }

    const rankSign =
        visit.wallRank === 'C1' || visit.wallRank === 'C2'
            ? 1
            : visit.wallRank === 'P1' || visit.wallRank === 'P2'
                ? -1
                : 0;
    const concUnit = Math.max(0, Math.min(100, visit.concentrationPct)) / 100;
    const baseSigned = rankSign * concUnit;
    const signedFeature =
        assumption === 'CALL_POS_PUT_NEG_ASSUMPTION' ? baseSigned : -baseSigned;
    return { signedFeature, usedRankProxy: true };
}

function signConventionNote(assumption: DealerSignAssumption): string {
    switch (assumption) {
        case 'CALL_POS_PUT_NEG_ASSUMPTION':
            return 'Assumes dealers are net long call gamma (+) and net short put gamma (-); unverified assumption, not observed dealer inventory.';
        case 'INVERTED_CALL_NEG_PUT_POS':
            return 'Inverted sign sensitivity check assuming dealers are net short call gamma (-) and net long put gamma (+).';
        case 'GROSS_ONLY':
            return 'Unsigned gross gamma structure only (signed gamma feature forced to 0); tests whether concentration/competition/migration carry value without sign assumptions.';
    }
}

function sortVisitsDeterministically(visits: readonly GammaMatchedVisit[]): GammaMatchedVisit[] {
    return [...visits].sort((a, b) => {
        const ta = a.timestampMs ?? 0;
        const tb = b.timestampMs ?? 0;
        if (ta !== tb) return ta - tb;
        return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
    });
}

function buildWallRankBreakdown(
    visits: readonly GammaMatchedVisit[],
): { readonly breakdown: readonly WallRankHoldStats[]; readonly audit: RankConflationAudit } {
    const breakdown: WallRankHoldStats[] = WALL_RANKS.map((rank) => {
        const subset = visits.filter((v) => v.wallRank === rank);
        const heldCount = subset.filter((v) => v.held).length;
        const concValues = subset.map((v) => v.concentrationPct);
        const compValues = subset.map((v) => v.competitionRatio);
        const migratedCount = subset.filter((v) => v.migrated).length;
        return {
            rank,
            rankIsNotProbability: true,
            visitCount: subset.length,
            heldCount,
            empiricalHoldRate: subset.length > 0 ? heldCount / subset.length : null,
            wilson95Ci: computeWilson95Ci(heldCount, subset.length),
            meanConcentrationPct: computeMean(concValues),
            meanCompetitionRatio: computeMean(compValues),
            migratedRate: subset.length > 0 ? migratedCount / subset.length : null,
        };
    });

    const byRank = new Map<WallRank, WallRankHoldStats>(
        breakdown.map((entry) => [entry.rank, entry]),
    );
    const c1 = byRank.get('C1')?.empiricalHoldRate ?? null;
    const c2 = byRank.get('C2')?.empiricalHoldRate ?? null;
    const p1 = byRank.get('P1')?.empiricalHoldRate ?? null;
    const p2 = byRank.get('P2')?.empiricalHoldRate ?? null;

    const observed = breakdown
        .filter((entry) => entry.empiricalHoldRate !== null)
        .sort((a, b) => {
            const diff = (b.empiricalHoldRate as number) - (a.empiricalHoldRate as number);
            if (diff !== 0) return diff;
            return a.rank < b.rank ? -1 : a.rank > b.rank ? 1 : 0;
        })
        .map((entry) => entry.rank);

    const primaryExceedsSecondaryCalls = c1 !== null && c2 !== null ? c1 > c2 : null;
    const primaryExceedsSecondaryPuts = p1 !== null && p2 !== null ? p1 > p2 : null;

    const auditNote =
        'Wall ranks (C1/P1 vs C2/P2) denote ordinal gamma-size ordering only and are reported separately from empirical hold frequencies with Wilson 95% intervals.';

    return {
        breakdown,
        audit: {
            rankIsNotProbability: true,
            ranksOrderedByEmpiricalHoldRate: observed,
            primaryExceedsSecondaryCalls,
            primaryExceedsSecondaryPuts,
            auditNote,
        },
    };
}

function buildDescriptiveDiagnostics(
    visits: readonly GammaMatchedVisit[],
): GammaDescriptiveDiagnostics {
    const threshold = computeMedian(visits.map((v) => v.concentrationPct));
    const highConc = visits.filter((v) => v.concentrationPct >= threshold);
    const lowConc = visits.filter((v) => v.concentrationPct < threshold);
    const migrated = visits.filter((v) => v.migrated);
    const nonMigrated = visits.filter((v) => !v.migrated);
    const held = visits.filter((v) => v.held);
    const broken = visits.filter((v) => !v.held);

    return {
        highConcentrationThresholdPct: threshold,
        highConcentrationCount: highConc.length,
        highConcentrationHoldRate:
            highConc.length > 0 ? highConc.filter((v) => v.held).length / highConc.length : null,
        lowConcentrationCount: lowConc.length,
        lowConcentrationHoldRate:
            lowConc.length > 0 ? lowConc.filter((v) => v.held).length / lowConc.length : null,
        migratedCount: migrated.length,
        migratedHoldRate:
            migrated.length > 0 ? migrated.filter((v) => v.held).length / migrated.length : null,
        nonMigratedCount: nonMigrated.length,
        nonMigratedHoldRate:
            nonMigrated.length > 0
                ? nonMigrated.filter((v) => v.held).length / nonMigrated.length
                : null,
        meanCompetitionRatioHeld: computeMean(held.map((v) => v.competitionRatio)),
        meanCompetitionRatioBroken: computeMean(broken.map((v) => v.competitionRatio)),
    };
}

/**
 * Evaluates whether gamma-wall features (`concentrationPct`, `competitionRatio`, `migrated`,
 * plus dealer-sign-assumption-conditioned signed gamma) add out-of-fold predictive value over
 * a matched price-only / structural baseline.
 *
 * Strictly research-only: always emits `deployToLiveTerminal: false` and
 * `decision: 'RESEARCH_ONLY_HOLD'`.
 */
export function evaluateGammaIncrementalValue(
    matchedVisits: readonly GammaMatchedVisit[],
    config: GammaIncrementalConfig = {},
): GammaIncrementalResult {
    const minSamples = config.minSamples ?? DEFAULT_MIN_SAMPLES;
    const foldsRequested = config.folds ?? DEFAULT_FOLDS;
    const l2Penalty = config.l2Penalty ?? DEFAULT_L2_PENALTY;
    const learningRate = config.learningRate ?? DEFAULT_LEARNING_RATE;
    const maxIterations = config.maxIterations ?? DEFAULT_MAX_ITERATIONS;
    const minImprovementDelta = config.minImprovementDelta ?? DEFAULT_MIN_IMPROVEMENT_DELTA;
    const assumptions = config.assumptions ?? DEALER_SIGN_ASSUMPTIONS;

    if (!Number.isInteger(minSamples) || minSamples < 1) {
        throw new Error(`minSamples must be a positive integer, received ${String(minSamples)}.`);
    }
    if (!Number.isInteger(foldsRequested) || foldsRequested < 2) {
        throw new Error(`folds must be an integer >= 2, received ${String(foldsRequested)}.`);
    }
    if (!Number.isFinite(l2Penalty) || l2Penalty < 0) {
        throw new Error(`l2Penalty must be finite and >= 0, received ${String(l2Penalty)}.`);
    }
    if (!Number.isFinite(learningRate) || learningRate <= 0) {
        throw new Error(`learningRate must be finite and > 0, received ${String(learningRate)}.`);
    }
    if (!Number.isInteger(maxIterations) || maxIterations < 1) {
        throw new Error(
            `maxIterations must be a positive integer, received ${String(maxIterations)}.`,
        );
    }

    const sorted = sortVisitsDeterministically(matchedVisits);
    const validVisits: GammaMatchedVisit[] = [];
    let excludedUnmatchedCount = 0;

    for (let i = 0; i < sorted.length; i += 1) {
        const v = sorted[i];
        if (v.hasGammaSnapshot === false) {
            excludedUnmatchedCount += 1;
            continue;
        }
        assertFinite(v.baselineScore, `visit[${v.id}].baselineScore`);
        assertFinite(v.concentrationPct, `visit[${v.id}].concentrationPct`);
        assertFinite(v.competitionRatio, `visit[${v.id}].competitionRatio`);
        if (v.competitionRatio < 0) {
            throw new Error(`visit[${v.id}].competitionRatio must be >= 0.`);
        }
        validVisits.push(v);
    }

    const dataGaps: string[] = [
        'True dealer gamma inventory/positioning sign is unobserved in public options data.',
        'Model evaluation uses deterministic blocked cross-validation on matched research visits; live slippage, fees, and regime non-stationarity are not certified.',
    ];
    if (excludedUnmatchedCount > 0) {
        dataGaps.push(
            `Excluded ${excludedUnmatchedCount} visit(s) missing a valid gamma snapshot (hasGammaSnapshot === false).`,
        );
    }
    const missingRawCallPut = validVisits.some(
        (v) => v.callGamma === undefined || v.putGamma === undefined,
    );
    if (missingRawCallPut) {
        dataGaps.push(
            'One or more visits lack raw callGamma/putGamma magnitudes; rank-based sign proxy used for signed dealer-assumption sensitivity.',
        );
    }

    const { breakdown, audit } = buildWallRankBreakdown(validVisits);
    const descriptiveDiagnostics = buildDescriptiveDiagnostics(validVisits);

    const uncertaintyNotice =
        'Research-only evaluation: wall rank is NOT hold probability, dealer gamma sign is an unverified assumption, and blocked CV gains on historical matched visits do not prove deployable live trading edge.';

    if (validVisits.length < minSamples) {
        dataGaps.push(
            `Matched sample size ${validVisits.length} is below minSamples threshold (${minSamples}); incremental delta comparisons suppressed.`,
        );
        return {
            featureVersion: GAMMA_INCREMENTAL_VERSION,
            status: 'INSUFFICIENT_EVIDENCE',
            decision: 'RESEARCH_ONLY_HOLD',
            deployToLiveTerminal: false,
            evidenceAssessment: 'INSUFFICIENT_EVIDENCE',
            totalVisitsProvided: matchedVisits.length,
            matchedSampleCount: validVisits.length,
            excludedUnmatchedCount,
            minSamplesRequired: minSamples,
            foldsUsed: 0,
            wallRankBreakdown: breakdown,
            rankConflationAudit: audit,
            descriptiveDiagnostics,
            baselineMetrics: null,
            assumptionSensitivity: [],
            signSensitivitySpreadBrier: null,
            dataGaps,
            uncertaintyNotice,
        };
    }

    const labels = validVisits.map((v) => (v.held ? 1 : 0));
    const uniqueLabels = new Set(labels);
    if (uniqueLabels.size < 2) {
        dataGaps.push(
            'Matched sample contains only a single outcome class (all held or all broken); discriminative incremental comparison is suppressed.',
        );
        return {
            featureVersion: GAMMA_INCREMENTAL_VERSION,
            status: 'INSUFFICIENT_EVIDENCE',
            decision: 'RESEARCH_ONLY_HOLD',
            deployToLiveTerminal: false,
            evidenceAssessment: 'INSUFFICIENT_EVIDENCE',
            totalVisitsProvided: matchedVisits.length,
            matchedSampleCount: validVisits.length,
            excludedUnmatchedCount,
            minSamplesRequired: minSamples,
            foldsUsed: 0,
            wallRankBreakdown: breakdown,
            rankConflationAudit: audit,
            descriptiveDiagnostics,
            baselineMetrics: null,
            assumptionSensitivity: [],
            signSensitivitySpreadBrier: null,
            dataGaps,
            uncertaintyNotice,
        };
    }

    const foldsUsed = Math.max(2, Math.min(foldsRequested, validVisits.length));
    const baselineX = validVisits.map((v) => [v.baselineScore]);
    const baselinePreds = runBlockedCrossValidation(
        baselineX,
        labels,
        foldsUsed,
        l2Penalty,
        learningRate,
        maxIterations,
    );
    const baselineMetrics = computeBinaryMetrics(labels, baselinePreds);

    const assumptionSensitivity: GammaAssumptionSensitivityResult[] = assumptions.map(
        (assumption) => {
            let usedRankProxy = false;
            let signedSum = 0;

            const gammaX = validVisits.map((v) => {
                const eff = computeEffectiveSignedGamma(v, assumption);
                if (eff.usedRankProxy) usedRankProxy = true;
                signedSum += eff.signedFeature;
                const baseFeatures = [
                    v.baselineScore,
                    v.concentrationPct,
                    Math.log1p(v.competitionRatio),
                    v.migrated ? 1 : 0,
                ];
                if (assumption === 'GROSS_ONLY') {
                    return baseFeatures;
                }
                return [...baseFeatures, eff.signedFeature];
            });

            const gammaPreds = runBlockedCrossValidation(
                gammaX,
                labels,
                foldsUsed,
                l2Penalty,
                learningRate,
                maxIterations,
            );
            const gammaAugmentedMetrics = computeBinaryMetrics(labels, gammaPreds);
            const deltaBrier = baselineMetrics.brierScore - gammaAugmentedMetrics.brierScore;
            const deltaLogLoss = baselineMetrics.logLoss - gammaAugmentedMetrics.logLoss;
            const deltaAuc =
                baselineMetrics.rocAuc !== null && gammaAugmentedMetrics.rocAuc !== null
                    ? gammaAugmentedMetrics.rocAuc - baselineMetrics.rocAuc
                    : null;

            return {
                assumption,
                signConventionNote: signConventionNote(assumption),
                usedRankProxyForSign: usedRankProxy,
                matchedCount: validVisits.length,
                meanEffectiveSignedGamma: signedSum / validVisits.length,
                baselineMetrics,
                gammaAugmentedMetrics,
                deltaBrier,
                deltaLogLoss,
                deltaAuc,
                gammaBeatsBaselineOnBrier: deltaBrier > minImprovementDelta,
                gammaBeatsBaselineOnLogLoss: deltaLogLoss > minImprovementDelta,
                gammaBeatsBaselineOnAuc: deltaAuc !== null ? deltaAuc > minImprovementDelta : null,
            };
        },
    );

    const briers = assumptionSensitivity.map((r) => r.gammaAugmentedMetrics.brierScore);
    const signSensitivitySpreadBrier =
        briers.length >= 2 ? Math.max(...briers) - Math.min(...briers) : 0;

    const positiveAssumptions = assumptionSensitivity.filter(
        (r) => r.gammaBeatsBaselineOnBrier && r.gammaBeatsBaselineOnLogLoss,
    ).length;

    let evidenceAssessment: GammaEvidenceAssessment;
    if (positiveAssumptions === 0) {
        evidenceAssessment = 'NO_INCREMENTAL_GAIN';
    } else if (positiveAssumptions < assumptionSensitivity.length) {
        evidenceAssessment = 'SIGN_SENSITIVE_UNSTABLE';
    } else {
        evidenceAssessment = 'POSITIVE_RESEARCH_SIGNAL_UNVALIDATED';
    }

    return {
        featureVersion: GAMMA_INCREMENTAL_VERSION,
        status: 'EVALUATED',
        decision: 'RESEARCH_ONLY_HOLD',
        deployToLiveTerminal: false,
        evidenceAssessment,
        totalVisitsProvided: matchedVisits.length,
        matchedSampleCount: validVisits.length,
        excludedUnmatchedCount,
        minSamplesRequired: minSamples,
        foldsUsed,
        wallRankBreakdown: breakdown,
        rankConflationAudit: audit,
        descriptiveDiagnostics,
        baselineMetrics,
        assumptionSensitivity,
        signSensitivitySpreadBrier,
        dataGaps,
        uncertaintyNotice,
    };
}
