export const ONLINE_CHANGEPOINT_VERSION = 'G06-v1' as const;

export type ChangePointDirection = 'UP' | 'DOWN' | 'VOLATILITY' | null;

export type OnlineChangePointDecision = 'RESEARCH_ONLY_HOLD';

export interface OnlineChangePointConfig {
    /** Number of initial causal observations used to seed baseline mean/variance. Default: 20. */
    readonly warmupSamples?: number;
    /** Page-Hinkley allowance (drift slack) in causal standard-deviation units. Default: 0.5. */
    readonly delta?: number;
    /** Page-Hinkley cumulative threshold in causal standard-deviation units. Default: 8.0. */
    readonly meanThreshold?: number;
    /** EWMA smoothing factor for the slow causal baseline mean. Default: 0.02. */
    readonly slowMeanAlpha?: number;
    /** Optional cap multiplier on moving-range variance updates (in multiples of pre-step variance). Default: 10. */
    readonly mrSqCapMultiplier?: number;
    /** EWMA smoothing factor for the slow causal reference variance. Default: 0.02. */
    readonly slowVarAlpha?: number;
    /** EWMA smoothing factor for the fast causal variance tracker. Default: 0.15. */
    readonly fastVarAlpha?: number;
    /** Minimum variance ratio (fastVar / slowVar) to trigger VOLATILITY alert. Default: 3.5. */
    readonly varianceThreshold?: number;
    /** Minimum number of steps after an alert before another alert can fire. Default: 5. */
    readonly cooldownSteps?: number;
    /** Floor on causal standard deviation to prevent divide-by-zero on constant series. Default: 1e-9. */
    readonly minStd?: number;
    /**
     * Optional ground-truth change-point index for synthetic benchmark evaluation.
     * Used strictly for post-hoc summary metrics (`detectionDelay`, `falseAlarmCount`);
     * NEVER read by the causal forward detector loop.
     */
    readonly knownChangePointIndex?: number;
}

export interface OnlineChangePointStep {
    readonly index: number;
    readonly value: number;
    /** Normalized composite score: max(meanScore, volatilityScore). Crossing >= 1.0 indicates threshold breach. */
    readonly score: number;
    /** Normalized Page-Hinkley score: max(phUp, phDown) / meanThreshold. */
    readonly meanScore: number;
    /** Normalized EWMA variance ratio score: max(0, (varianceRatio - 1) / (varianceThreshold - 1)). */
    readonly volatilityScore: number;
    readonly phUp: number;
    readonly phDown: number;
    readonly varianceRatio: number;
    readonly alert: boolean;
    readonly direction: ChangePointDirection;
    readonly baselineMean: number;
    readonly baselineStd: number;
    readonly inWarmup: boolean;
}

export interface OnlineChangePointResult {
    readonly featureVersion: typeof ONLINE_CHANGEPOINT_VERSION;
    readonly decision: OnlineChangePointDecision;
    readonly deployToLiveTerminal: false;
    readonly sampleCount: number;
    readonly steps: readonly OnlineChangePointStep[];
    readonly changePointIndices: readonly number[];
    /**
     * Delay (firstAlert >= knownChangePointIndex) - knownChangePointIndex when `knownChangePointIndex`
     * is supplied and a subsequent alert fired; otherwise `null`.
     */
    readonly detectionDelay: number | null;
    /**
     * When `knownChangePointIndex` is supplied, number of alerts strictly before that index.
     * When omitted, equals `changePointIndices.length` (treats the series as a no-change benchmark).
     */
    readonly falseAlarmCount: number;
    readonly dataGaps: readonly string[];
    readonly uncertaintyNotice: string;
}

const DEFAULT_WARMUP_SAMPLES = 20;
const DEFAULT_DELTA = 0.5;
const DEFAULT_MEAN_THRESHOLD = 8.0;
const DEFAULT_SLOW_MEAN_ALPHA = 0.02;
const DEFAULT_MR_SQ_CAP_MULTIPLIER = 10;
const DEFAULT_SLOW_VAR_ALPHA = 0.02;
const DEFAULT_FAST_VAR_ALPHA = 0.15;
const DEFAULT_VARIANCE_THRESHOLD = 3.5;
const DEFAULT_COOLDOWN_STEPS = 5;
const DEFAULT_MIN_STD = 1e-9;

function assertUnitOpen(value: number, label: string): void {
    if (!Number.isFinite(value) || value <= 0 || value >= 1) {
        throw new Error(`${label} must be strictly between 0 and 1, received ${String(value)}.`);
    }
}

/**
 * Strictly causal forward-only online change-point detector combining:
 * 1. Standardized two-sided Page-Hinkley accumulator for upward/downward mean shifts.
 * 2. Fast-vs-slow EWMA moving-range variance ratio (`0.5 * (x_t - x_{t-1})^2`) with
 *    capped single-step contribution so pure mean shifts do not masquerade as variance breaks.
 *
 * Invariant: mutating any element `series[k]` for `k > t` leaves `steps[0..t]` byte-identical.
 */
export function detectOnlineChangePoints(
    series: readonly number[],
    config: OnlineChangePointConfig = {},
): OnlineChangePointResult {
    const warmupSamples = config.warmupSamples ?? DEFAULT_WARMUP_SAMPLES;
    const delta = config.delta ?? DEFAULT_DELTA;
    const meanThreshold = config.meanThreshold ?? DEFAULT_MEAN_THRESHOLD;
    const slowMeanAlpha = config.slowMeanAlpha ?? DEFAULT_SLOW_MEAN_ALPHA;
    const mrSqCapMultiplier = config.mrSqCapMultiplier ?? DEFAULT_MR_SQ_CAP_MULTIPLIER;
    const slowVarAlpha = config.slowVarAlpha ?? DEFAULT_SLOW_VAR_ALPHA;
    const fastVarAlpha = config.fastVarAlpha ?? DEFAULT_FAST_VAR_ALPHA;
    const varianceThreshold = config.varianceThreshold ?? DEFAULT_VARIANCE_THRESHOLD;
    const cooldownSteps = config.cooldownSteps ?? DEFAULT_COOLDOWN_STEPS;
    const minStd = config.minStd ?? DEFAULT_MIN_STD;
    const knownChangePointIndex = config.knownChangePointIndex;

    if (!Number.isInteger(warmupSamples) || warmupSamples < 2) {
        throw new Error(`warmupSamples must be an integer >= 2, received ${String(warmupSamples)}.`);
    }
    if (!Number.isFinite(delta) || delta < 0) {
        throw new Error(`delta must be finite and >= 0, received ${String(delta)}.`);
    }
    if (!Number.isFinite(meanThreshold) || meanThreshold <= 0) {
        throw new Error(`meanThreshold must be finite and > 0, received ${String(meanThreshold)}.`);
    }
    assertUnitOpen(slowMeanAlpha, 'slowMeanAlpha');
    if (!Number.isFinite(mrSqCapMultiplier) || mrSqCapMultiplier <= 1) {
        throw new Error(
            `mrSqCapMultiplier must be finite and > 1, received ${String(mrSqCapMultiplier)}.`,
        );
    }
    assertUnitOpen(slowVarAlpha, 'slowVarAlpha');
    assertUnitOpen(fastVarAlpha, 'fastVarAlpha');
    if (!Number.isFinite(varianceThreshold) || varianceThreshold <= 1) {
        throw new Error(
            `varianceThreshold must be finite and > 1, received ${String(varianceThreshold)}.`,
        );
    }
    if (!Number.isInteger(cooldownSteps) || cooldownSteps < 0) {
        throw new Error(
            `cooldownSteps must be an integer >= 0, received ${String(cooldownSteps)}.`,
        );
    }
    if (!Number.isFinite(minStd) || minStd <= 0) {
        throw new Error(`minStd must be finite and > 0, received ${String(minStd)}.`);
    }

    const minVar = minStd * minStd;
    const steps: OnlineChangePointStep[] = [];
    const changePointIndices: number[] = [];

    // Causal Welford accumulator for warmup period
    let welfordCount = 0;
    let welfordMean = 0;
    let welfordM2 = 0;

    // Causal post-warmup detector state
    let slowMean = 0;
    let fastMean = 0;
    let prevX = 0;
    let slowVar = minVar;
    let fastVar = minVar;
    let phUp = 0;
    let phDown = 0;
    let cooldownRemaining = 0;
    const fastMeanAnchorAlpha = 0.35;

    // Strictly forward-only loop: reads ONLY series[t] at step t.
    for (let t = 0; t < series.length; t += 1) {
        const x = series[t];
        if (!Number.isFinite(x)) {
            throw new Error(`series[${t}] must be a finite number, received ${String(x)}.`);
        }

        if (t < warmupSamples) {
            welfordCount += 1;
            const d1 = x - welfordMean;
            welfordMean += d1 / welfordCount;
            const d2 = x - welfordMean;
            welfordM2 += d1 * d2;

            const sampleVar = welfordCount > 1 ? welfordM2 / (welfordCount - 1) : 0;
            const safeStd = Math.sqrt(Math.max(sampleVar, minVar));

            if (t === warmupSamples - 1) {
                slowMean = welfordMean;
                fastMean = welfordMean;
                prevX = x;
                slowVar = Math.max(sampleVar, 0);
                fastVar = Math.max(sampleVar, 0);
            }

            steps.push({
                index: t,
                value: x,
                score: 0,
                meanScore: 0,
                volatilityScore: 0,
                phUp: 0,
                phDown: 0,
                varianceRatio: 1,
                alert: false,
                direction: null,
                baselineMean: welfordMean,
                baselineStd: safeStd,
                inWarmup: true,
            });
            continue;
        }

        // Pre-update causal baseline values strictly from 0..t-1
        const preSlowMean = slowMean;
        const preSlowVar = slowVar;
        const preSlowStd = Math.sqrt(Math.max(preSlowVar, minVar));

        // 1. Standardized Page-Hinkley mean-shift statistics against slow causal baseline
        const z = (x - preSlowMean) / preSlowStd;
        phUp = Math.max(0, phUp + z - delta);
        phDown = Math.max(0, phDown - z - delta);
        const maxPh = Math.max(phUp, phDown);
        const meanScore = maxPh / meanThreshold;

        // 2. Causal EWMA moving-range variance estimator: E[(x_t - x_{t-1})^2 / 2] = sigma^2.
        //    Unlike level residuals, a step shift in mean spikes only once at t = cp and
        //    does not stay elevated; capping single-step contribution prevents a large jump
        //    from masquerading as a volatility break before Page-Hinkley accumulates.
        const diff = x - prevX;
        const rawMrSq = 0.5 * diff * diff;
        const cappedMrSq =
            preSlowVar > minVar
                ? Math.min(rawMrSq, mrSqCapMultiplier * preSlowVar)
                : rawMrSq;
        fastVar = (1 - fastVarAlpha) * fastVar + fastVarAlpha * cappedMrSq;
        const varianceRatio =
            preSlowVar <= minVar && fastVar <= minVar
                ? 1
                : fastVar / Math.max(preSlowVar, minVar);
        const volatilityScore =
            varianceRatio > 1 ? (varianceRatio - 1) / (varianceThreshold - 1) : 0;

        const score = Math.max(meanScore, volatilityScore);

        let alert = false;
        let direction: ChangePointDirection = null;

        if (cooldownRemaining > 0) {
            cooldownRemaining -= 1;
        } else if (meanScore >= 1) {
            alert = true;
            direction = phUp >= phDown ? 'UP' : 'DOWN';
        } else if (volatilityScore >= 1) {
            alert = true;
            direction = 'VOLATILITY';
        }

        steps.push({
            index: t,
            value: x,
            score,
            meanScore,
            volatilityScore,
            phUp,
            phDown,
            varianceRatio,
            alert,
            direction,
            baselineMean: preSlowMean,
            baselineStd: preSlowStd,
            inWarmup: false,
        });

        prevX = x;
        fastMean = (1 - fastMeanAnchorAlpha) * fastMean + fastMeanAnchorAlpha * x;

        if (alert) {
            changePointIndices.push(t);
            phUp = 0;
            phDown = 0;
            cooldownRemaining = cooldownSteps;

            if (direction === 'UP' || direction === 'DOWN') {
                // Re-anchor slow baseline to causal fast EWMA mean instead of a single raw outlier
                slowMean = fastMean;
                fastVar = slowVar;
            } else {
                // Re-anchor slow variance to observed new volatility regime
                slowVar = fastVar;
            }
        } else {
            // Update causal baselines after emitting step t
            slowMean = (1 - slowMeanAlpha) * preSlowMean + slowMeanAlpha * x;
            slowVar = (1 - slowVarAlpha) * preSlowVar + slowVarAlpha * cappedMrSq;
        }
    }

    // Post-hoc benchmark summary metrics (never used inside the causal loop above)
    let detectionDelay: number | null = null;
    let falseAlarmCount = changePointIndices.length;

    if (knownChangePointIndex !== undefined) {
        if (!Number.isInteger(knownChangePointIndex) || knownChangePointIndex < 0) {
            throw new Error(
                `knownChangePointIndex must be a non-negative integer, received ${String(knownChangePointIndex)}.`,
            );
        }
        falseAlarmCount = 0;
        for (let i = 0; i < changePointIndices.length; i += 1) {
            const idx = changePointIndices[i];
            if (idx < knownChangePointIndex) {
                falseAlarmCount += 1;
            } else if (detectionDelay === null) {
                detectionDelay = idx - knownChangePointIndex;
            }
        }
    }

    const dataGaps: string[] = [
        'Detector is uncalibrated on live BTC tick/bar microstructure with fat tails, autocorrelation, and intraday seasonality.',
        'False-alarm rate and detection delay depend heavily on threshold selection and warmup stability.',
    ];
    if (series.length <= warmupSamples) {
        dataGaps.push(
            `Series length (${series.length}) does not exceed warmupSamples (${warmupSamples}); no post-warmup detection occurred.`,
        );
    }

    return {
        featureVersion: ONLINE_CHANGEPOINT_VERSION,
        decision: 'RESEARCH_ONLY_HOLD',
        deployToLiveTerminal: false,
        sampleCount: series.length,
        steps,
        changePointIndices,
        detectionDelay,
        falseAlarmCount,
        dataGaps,
        uncertaintyNotice:
            'Research-only causal detector: synthetic shift detection performance does not generalize directly to non-stationary crypto markets or guarantee live regime edge.',
    };
}
