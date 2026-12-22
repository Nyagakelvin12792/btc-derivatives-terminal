export const VWAP_MEAN_REVERSION_VERSION = 'G05-v1' as const;

export type MeanReversionStatus =
    | 'MEAN_REVERTING'
    | 'UNSUPPORTED_NON_REVERTING'
    | 'UNSTABLE'
    | 'INSUFFICIENT_DATA';

export type VwapResearchDecision = 'RESEARCH_ONLY_HOLD';

export interface VwapMeanReversionOptions {
    /** Upper bound on AR(1) phi for valid mean reversion classification. Default: 0.98. */
    readonly maxPhiForReversion?: number;
    /** Minimum number of deviation observations required to fit AR(1). Default: 20. */
    readonly minSamples?: number;
    /** Optional tolerance above 1.0 before marking UNSTABLE. Default: 0. */
    readonly explosiveTolerance?: number;
    /** Optional bar duration in milliseconds to express half-life in time units. */
    readonly barDurationMs?: number;
}

export interface VwapMeanReversionResult {
    readonly featureVersion: typeof VWAP_MEAN_REVERSION_VERSION;
    readonly decision: VwapResearchDecision;
    readonly deployToLiveTerminal: false;
    readonly status: MeanReversionStatus;
    readonly statusReason: string;
    readonly observationCount: number;
    readonly regressionPairCount: number;
    readonly intercept: number | null;
    readonly phi: number | null;
    readonly phiStdErr: number | null;
    /** Descriptive AR(1) statistic (phi - 1) / SE(phi); NOT a calibrated Dickey-Fuller p-value. */
    readonly unitRootTStat: number | null;
    readonly rSquared: number | null;
    readonly residualStd: number | null;
    /** Discrete-to-OU speed kappa = -ln(phi); null whenever status !== 'MEAN_REVERTING'. */
    readonly kappa: number | null;
    /** OU half-life in bars ln(2) / kappa; suppressed to null unless status === 'MEAN_REVERTING'. */
    readonly halfLifeBars: number | null;
    /** Optional half-life in ms when barDurationMs is provided and status === 'MEAN_REVERTING'. */
    readonly halfLifeMs: number | null;
    /** Long-run equilibrium mean c / (1 - phi); null unless status === 'MEAN_REVERTING'. */
    readonly equilibriumMean: number | null;
    readonly maxPhiForReversion: number;
    readonly dataGaps: readonly string[];
    readonly uncertaintyNotice: string;
}

export interface RegimeDeviationSeries {
    readonly regime: string;
    readonly deviations: readonly number[];
}

export interface RegimeMeanReversionEntry {
    readonly regime: string;
    readonly result: VwapMeanReversionResult;
}

export interface RegimeMeanReversionComparison {
    readonly featureVersion: typeof VWAP_MEAN_REVERSION_VERSION;
    readonly decision: VwapResearchDecision;
    readonly deployToLiveTerminal: false;
    readonly regimes: readonly RegimeMeanReversionEntry[];
    readonly regimeCount: number;
    readonly meanRevertingRegimeCount: number;
    readonly nonRevertingRegimeCount: number;
    readonly unstableRegimeCount: number;
    readonly insufficientDataRegimeCount: number;
    readonly fastestMeanRevertingRegime: string | null;
    readonly slowestMeanRevertingRegime: string | null;
    readonly halfLifeSpreadBars: number | null;
    readonly regimeDependent: boolean;
    readonly dataGaps: readonly string[];
    readonly uncertaintyNotice: string;
}

const DEFAULT_MAX_PHI = 0.98;
const DEFAULT_MIN_SAMPLES = 20;
const DEFAULT_EXPLOSIVE_TOLERANCE = 0;
const ZERO_VARIANCE_EPS = 1e-18;

const BASE_UNCERTAINTY_NOTICE =
    'Research-only AR(1) OLS estimate: small-sample Hurwicz/Kendall bias pulls phi downward, regimes are non-stationary, and unitRootTStat is descriptive (not a calibrated Dickey-Fuller p-value).';

/**
 * Fits a discrete AR(1) model `x_t = c + phi * x_{t-1} + eps_t` via OLS on VWAP deviations.
 *
 * - `0 < phi < maxPhiForReversion`: `MEAN_REVERTING`, reports `kappa = -ln(phi)` and `halfLifeBars = ln(2) / kappa`.
 * - `phi <= 0` or `maxPhiForReversion <= phi <= 1.0`: `UNSUPPORTED_NON_REVERTING`, suppresses `halfLifeBars: null`.
 * - `phi > 1.0`: `UNSTABLE`, suppresses `halfLifeBars: null`.
 */
export function estimateVwapMeanReversion(
    deviations: readonly number[],
    options: VwapMeanReversionOptions = {},
): VwapMeanReversionResult {
    const maxPhiForReversion = options.maxPhiForReversion ?? DEFAULT_MAX_PHI;
    const minSamples = options.minSamples ?? DEFAULT_MIN_SAMPLES;
    const explosiveTolerance = options.explosiveTolerance ?? DEFAULT_EXPLOSIVE_TOLERANCE;
    const barDurationMs = options.barDurationMs;

    if (!Number.isFinite(maxPhiForReversion) || maxPhiForReversion <= 0 || maxPhiForReversion >= 1) {
        throw new Error(
            `maxPhiForReversion must be strictly between 0 and 1, received ${String(maxPhiForReversion)}.`,
        );
    }
    if (!Number.isInteger(minSamples) || minSamples < 4) {
        throw new Error(`minSamples must be an integer >= 4, received ${String(minSamples)}.`);
    }
    if (!Number.isFinite(explosiveTolerance) || explosiveTolerance < 0) {
        throw new Error(
            `explosiveTolerance must be finite and >= 0, received ${String(explosiveTolerance)}.`,
        );
    }
    if (barDurationMs !== undefined && (!Number.isFinite(barDurationMs) || barDurationMs <= 0)) {
        throw new Error(
            `barDurationMs must be finite and > 0 when provided, received ${String(barDurationMs)}.`,
        );
    }

    for (let i = 0; i < deviations.length; i += 1) {
        if (!Number.isFinite(deviations[i])) {
            throw new Error(
                `deviations[${i}] must be a finite number, received ${String(deviations[i])}.`,
            );
        }
    }

    const dataGaps: string[] = [
        'OLS AR(1) assumes homoscedastic i.i.d. innovations and constant equilibrium; VWAP resets and volatility clustering violate both assumptions.',
        'Execution costs, intraday liquidity variation, and VWAP anchor drift are excluded.',
    ];

    const observationCount = deviations.length;
    const regressionPairCount = Math.max(0, observationCount - 1);

    if (observationCount < minSamples) {
        dataGaps.push(
            `Observation count ${observationCount} is below minSamples threshold (${minSamples}); AR(1) fit suppressed.`,
        );
        return {
            featureVersion: VWAP_MEAN_REVERSION_VERSION,
            decision: 'RESEARCH_ONLY_HOLD',
            deployToLiveTerminal: false,
            status: 'INSUFFICIENT_DATA',
            statusReason: `Insufficient observations (${observationCount} < ${minSamples}).`,
            observationCount,
            regressionPairCount,
            intercept: null,
            phi: null,
            phiStdErr: null,
            unitRootTStat: null,
            rSquared: null,
            residualStd: null,
            kappa: null,
            halfLifeBars: null,
            halfLifeMs: null,
            equilibriumMean: null,
            maxPhiForReversion,
            dataGaps,
            uncertaintyNotice: BASE_UNCERTAINTY_NOTICE,
        };
    }

    const n = regressionPairCount;
    let sumX = 0;
    let sumY = 0;
    for (let t = 1; t < observationCount; t += 1) {
        sumX += deviations[t - 1];
        sumY += deviations[t];
    }
    const meanX = sumX / n;
    const meanY = sumY / n;

    let sxx = 0;
    let sxy = 0;
    let syy = 0;
    for (let t = 1; t < observationCount; t += 1) {
        const dx = deviations[t - 1] - meanX;
        const dy = deviations[t] - meanY;
        sxx += dx * dx;
        sxy += dx * dy;
        syy += dy * dy;
    }

    if (sxx <= ZERO_VARIANCE_EPS) {
        dataGaps.push('Lagged deviations have zero variance; AR(1) slope is undefined.');
        return {
            featureVersion: VWAP_MEAN_REVERSION_VERSION,
            decision: 'RESEARCH_ONLY_HOLD',
            deployToLiveTerminal: false,
            status: 'UNSUPPORTED_NON_REVERTING',
            statusReason: 'Zero variance in lagged deviations; AR(1) slope is undefined.',
            observationCount,
            regressionPairCount: n,
            intercept: null,
            phi: null,
            phiStdErr: null,
            unitRootTStat: null,
            rSquared: null,
            residualStd: null,
            kappa: null,
            halfLifeBars: null,
            halfLifeMs: null,
            equilibriumMean: null,
            maxPhiForReversion,
            dataGaps,
            uncertaintyNotice: BASE_UNCERTAINTY_NOTICE,
        };
    }

    const phi = sxy / sxx;
    const intercept = meanY - phi * meanX;

    let sse = 0;
    for (let t = 1; t < observationCount; t += 1) {
        const pred = intercept + phi * deviations[t - 1];
        const resid = deviations[t] - pred;
        sse += resid * resid;
    }

    const residualVar = n > 2 ? sse / (n - 2) : null;
    const residualStd = residualVar !== null ? Math.sqrt(residualVar) : null;
    const phiStdErr = residualVar !== null ? Math.sqrt(residualVar / sxx) : null;
    const unitRootTStat =
        phiStdErr !== null && phiStdErr > ZERO_VARIANCE_EPS ? (phi - 1) / phiStdErr : null;
    const rSquared = syy > ZERO_VARIANCE_EPS ? Math.max(0, 1 - sse / syy) : 1;

    if (phi > 1.0 + explosiveTolerance) {
        return {
            featureVersion: VWAP_MEAN_REVERSION_VERSION,
            decision: 'RESEARCH_ONLY_HOLD',
            deployToLiveTerminal: false,
            status: 'UNSTABLE',
            statusReason: `Explosive AR(1) slope phi=${phi.toFixed(4)} > 1.0; half-life suppressed.`,
            observationCount,
            regressionPairCount: n,
            intercept,
            phi,
            phiStdErr,
            unitRootTStat,
            rSquared,
            residualStd,
            kappa: null,
            halfLifeBars: null,
            halfLifeMs: null,
            equilibriumMean: null,
            maxPhiForReversion,
            dataGaps,
            uncertaintyNotice: BASE_UNCERTAINTY_NOTICE,
        };
    }

    if (phi >= maxPhiForReversion) {
        return {
            featureVersion: VWAP_MEAN_REVERSION_VERSION,
            decision: 'RESEARCH_ONLY_HOLD',
            deployToLiveTerminal: false,
            status: 'UNSUPPORTED_NON_REVERTING',
            statusReason: `Random-walk / trending AR(1) slope phi=${phi.toFixed(4)} >= maxPhiForReversion (${maxPhiForReversion}); half-life suppressed.`,
            observationCount,
            regressionPairCount: n,
            intercept,
            phi,
            phiStdErr,
            unitRootTStat,
            rSquared,
            residualStd,
            kappa: null,
            halfLifeBars: null,
            halfLifeMs: null,
            equilibriumMean: null,
            maxPhiForReversion,
            dataGaps,
            uncertaintyNotice: BASE_UNCERTAINTY_NOTICE,
        };
    }

    if (phi <= 0) {
        return {
            featureVersion: VWAP_MEAN_REVERSION_VERSION,
            decision: 'RESEARCH_ONLY_HOLD',
            deployToLiveTerminal: false,
            status: 'UNSUPPORTED_NON_REVERTING',
            statusReason: `Non-positive AR(1) slope phi=${phi.toFixed(4)} <= 0; continuous OU kappa=-ln(phi) is undefined and half-life is suppressed.`,
            observationCount,
            regressionPairCount: n,
            intercept,
            phi,
            phiStdErr,
            unitRootTStat,
            rSquared,
            residualStd,
            kappa: null,
            halfLifeBars: null,
            halfLifeMs: null,
            equilibriumMean: null,
            maxPhiForReversion,
            dataGaps,
            uncertaintyNotice: BASE_UNCERTAINTY_NOTICE,
        };
    }

    const kappa = -Math.log(phi);
    const halfLifeBars = Math.log(2) / kappa;
    const halfLifeMs = barDurationMs !== undefined ? halfLifeBars * barDurationMs : null;
    const equilibriumMean = intercept / (1 - phi);

    return {
        featureVersion: VWAP_MEAN_REVERSION_VERSION,
        decision: 'RESEARCH_ONLY_HOLD',
        deployToLiveTerminal: false,
        status: 'MEAN_REVERTING',
        statusReason: `Discrete AR(1) mean-reverting regime (0 < phi=${phi.toFixed(4)} < ${maxPhiForReversion}).`,
        observationCount,
        regressionPairCount: n,
        intercept,
        phi,
        phiStdErr,
        unitRootTStat,
        rSquared,
        residualStd,
        kappa,
        halfLifeBars,
        halfLifeMs,
        equilibriumMean,
        maxPhiForReversion,
        dataGaps,
        uncertaintyNotice: BASE_UNCERTAINTY_NOTICE,
    };
}

/**
 * Compares discrete AR(1) VWAP mean-reversion estimates across labeled market regimes.
 * Regimes are sorted lexicographically for deterministic output.
 */
export function compareMeanReversionByRegime(
    regimeSeries: readonly RegimeDeviationSeries[],
    options: VwapMeanReversionOptions = {},
): RegimeMeanReversionComparison {
    const sorted = [...regimeSeries].sort((a, b) =>
        a.regime < b.regime ? -1 : a.regime > b.regime ? 1 : 0,
    );

    const regimes: RegimeMeanReversionEntry[] = sorted.map((entry) => ({
        regime: entry.regime,
        result: estimateVwapMeanReversion(entry.deviations, options),
    }));

    let meanRevertingRegimeCount = 0;
    let nonRevertingRegimeCount = 0;
    let unstableRegimeCount = 0;
    let insufficientDataRegimeCount = 0;

    let fastestRegime: string | null = null;
    let fastestHl = Number.POSITIVE_INFINITY;
    let slowestRegime: string | null = null;
    let slowestHl = Number.NEGATIVE_INFINITY;

    const observedStatuses = new Set<MeanReversionStatus>();
    for (let i = 0; i < regimes.length; i += 1) {
        const entry = regimes[i];
        const status = entry.result.status;
        observedStatuses.add(status);

        if (status === 'MEAN_REVERTING') {
            meanRevertingRegimeCount += 1;
            const hl = entry.result.halfLifeBars as number;
            if (hl < fastestHl) {
                fastestHl = hl;
                fastestRegime = entry.regime;
            }
            if (hl > slowestHl) {
                slowestHl = hl;
                slowestRegime = entry.regime;
            }
        } else if (status === 'UNSUPPORTED_NON_REVERTING') {
            nonRevertingRegimeCount += 1;
        } else if (status === 'UNSTABLE') {
            unstableRegimeCount += 1;
        } else {
            insufficientDataRegimeCount += 1;
        }
    }

    const halfLifeSpreadBars =
        meanRevertingRegimeCount >= 2 ? slowestHl - fastestHl : null;

    const significantHalfLifeDivergence =
        meanRevertingRegimeCount >= 2 &&
        fastestHl > 0 &&
        (slowestHl / fastestHl >= 1.5 || slowestHl - fastestHl >= 2);

    const hasDifferentActiveStatuses =
        (meanRevertingRegimeCount > 0 &&
            (nonRevertingRegimeCount > 0 || unstableRegimeCount > 0)) ||
        (nonRevertingRegimeCount > 0 && unstableRegimeCount > 0);

    const regimeDependent = hasDifferentActiveStatuses || significantHalfLifeDivergence;

    const dataGaps: string[] = [
        'Cross-regime comparison assumes pre-assigned regime labels are causally available at decision time without lookahead.',
        'Formal structural break hypothesis tests (e.g. Chow/SupF) across regimes are not applied in this research diagnostic.',
    ];
    if (insufficientDataRegimeCount > 0) {
        dataGaps.push(
            `${insufficientDataRegimeCount} regime(s) had insufficient observations and were excluded from half-life spread.`,
        );
    }

    return {
        featureVersion: VWAP_MEAN_REVERSION_VERSION,
        decision: 'RESEARCH_ONLY_HOLD',
        deployToLiveTerminal: false,
        regimes,
        regimeCount: regimes.length,
        meanRevertingRegimeCount,
        nonRevertingRegimeCount,
        unstableRegimeCount,
        insufficientDataRegimeCount,
        fastestMeanRevertingRegime: fastestRegime,
        slowestMeanRevertingRegime: slowestRegime,
        halfLifeSpreadBars,
        regimeDependent,
        dataGaps,
        uncertaintyNotice:
            'Research-only cross-regime comparison; observed differences in AR(1) half-life or stability across regimes do not establish profitable out-of-sample mean-reversion trading.',
    };
}
