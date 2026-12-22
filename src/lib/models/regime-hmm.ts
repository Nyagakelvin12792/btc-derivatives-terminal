export const REGIME_HMM_FEATURE_VERSION = 'G02-v1' as const;

export const MARKET_REGIMES = [
    'BALANCED_ROTATION',
    'BULLISH_EXPANSION',
    'BEARISH_EXPANSION',
    'COMPRESSION',
    'DISORDERLY',
] as const;

export type MarketRegime = (typeof MARKET_REGIMES)[number];

export type RegimeResearchDecision = 'RESEARCH_ONLY_HOLD' | 'REJECTED';

export interface RegimeObservation {
    readonly timestampMs?: number;
    /** Signed return over the observation window in basis points. */
    readonly returnBps: number;
    /** Kaufman-style directional efficiency in [0, 1]. */
    readonly trendEfficiency: number;
    /** Current volatility divided by rolling baseline volatility (1.0 = normal). */
    readonly volatilityRatio: number;
    /** Normalized position within band: -1 (lower band), 0 (mid), +1 (upper band). */
    readonly rangePosition: number;
    /** Normalized orderflow imbalance in [-1, 1]. */
    readonly orderflowImbalance: number;
    /** Optional spread/liquidity stress ratio (1.0 = normal, >= 2.5 = disorderly). */
    readonly spreadStress?: number;
}

export interface RegimeBaselineClassification {
    readonly featureVersion: typeof REGIME_HMM_FEATURE_VERSION;
    readonly deployToLiveTerminal: false;
    readonly decision: RegimeResearchDecision;
    readonly regime: MarketRegime;
    readonly matchedRule: string;
    readonly reasons: readonly string[];
    readonly uncertaintyNotice: string;
}

export interface GaussianFeaturePrior {
    readonly mean: number;
    readonly std: number;
}

export interface RegimeEmissionPrior {
    readonly returnBps: GaussianFeaturePrior;
    readonly trendEfficiency: GaussianFeaturePrior;
    readonly volatilityRatio: GaussianFeaturePrior;
    readonly orderflowImbalance: GaussianFeaturePrior;
    readonly spreadStress: GaussianFeaturePrior;
}

export interface RegimeHmmConfig {
    readonly initialProbs?: Readonly<Record<MarketRegime, number>>;
    readonly transitionMatrix?: Readonly<
        Record<MarketRegime, Readonly<Record<MarketRegime, number>>>
    >;
    readonly emissions?: Readonly<Record<MarketRegime, RegimeEmissionPrior>>;
}

export interface RegimeHmmStepResult {
    readonly index: number;
    readonly timestampMs: number | null;
    readonly posteriors: Readonly<Record<MarketRegime, number>>;
    readonly posteriorSum: number;
    readonly mapRegime: MarketRegime;
    readonly maxPosterior: number;
    readonly entropyBits: number;
    readonly logEvidenceIncrement: number;
    readonly cumulativeLogEvidence: number;
    readonly baselineRegime: MarketRegime;
    readonly disagreesWithBaseline: boolean;
    readonly causalGuarantee: 'FORWARD_ONLY_NO_LOOKAHEAD';
}

export interface RegimeHmmFilterResult {
    readonly featureVersion: typeof REGIME_HMM_FEATURE_VERSION;
    readonly deployToLiveTerminal: false;
    readonly decision: RegimeResearchDecision;
    readonly causalMode: 'FORWARD_FILTER_ONLY';
    readonly observationCount: number;
    readonly steps: readonly RegimeHmmStepResult[];
    readonly finalPosteriors: Readonly<Record<MarketRegime, number>> | null;
    readonly baselineDisagreementCount: number;
    readonly baselineDisagreementRate: number;
    readonly cumulativeLogEvidence: number;
    readonly dataGaps: readonly string[];
    readonly uncertaintyNotice: string;
}

export interface BandTouchEvent {
    readonly priceUsd: number;
    readonly lowerBandUsd: number;
    readonly midBandUsd?: number;
    readonly upperBandUsd?: number;
    readonly touchDirection?: 'DOWN_INTO_LOWER' | 'UP_INTO_UPPER';
    readonly returnBps: number;
    readonly orderflowImbalance: number;
}

export type LowerBandInterpretationCode =
    | 'MEAN_REVERSION_WATCH'
    | 'BREAKDOWN_CONTINUATION_RISK'
    | 'TREND_PULLBACK_SUPPORT_WATCH'
    | 'RANGE_BREAK_COIL_WATCH'
    | 'STAND_ASIDE_DISORDERLY';

export interface BandTouchInterpretation {
    readonly featureVersion: typeof REGIME_HMM_FEATURE_VERSION;
    readonly deployToLiveTerminal: false;
    readonly decision: RegimeResearchDecision;
    readonly regime: MarketRegime;
    readonly code: LowerBandInterpretationCode;
    readonly fadeAllowed: boolean;
    readonly riskBias: 'COUNTER_TREND_MEAN_REVERSION' | 'WITH_TREND_DOWNSIDE' | 'TREND_PULLBACK' | 'COIL_BREAKOUT' | 'CAPITAL_PRESERVATION';
    readonly summary: string;
    readonly distanceToLowerBandBps: number;
    readonly uncertaintyNotice: string;
}

const DEFAULT_UNCERTAINTY_NOTICE =
    'RESEARCH_ONLY: Causal forward-filtered HMM using fixed domain priors (G02-v1). Not fit or validated on live BTC fills; no backward smoothing or Viterbi look-ahead is ever applied.';

export const DEFAULT_INITIAL_PROBS: Readonly<Record<MarketRegime, number>> = Object.freeze({
    BALANCED_ROTATION: 0.4,
    BULLISH_EXPANSION: 0.15,
    BEARISH_EXPANSION: 0.15,
    COMPRESSION: 0.22,
    DISORDERLY: 0.08,
});

/**
 * Sticky row-stochastic transition matrix (each row sums exactly to 1.0).
 */
export const DEFAULT_TRANSITION_MATRIX: Readonly<
    Record<MarketRegime, Readonly<Record<MarketRegime, number>>>
> = Object.freeze({
    BALANCED_ROTATION: Object.freeze({
        BALANCED_ROTATION: 0.78,
        BULLISH_EXPANSION: 0.06,
        BEARISH_EXPANSION: 0.06,
        COMPRESSION: 0.08,
        DISORDERLY: 0.02,
    }),
    BULLISH_EXPANSION: Object.freeze({
        BALANCED_ROTATION: 0.1,
        BULLISH_EXPANSION: 0.8,
        BEARISH_EXPANSION: 0.02,
        COMPRESSION: 0.03,
        DISORDERLY: 0.05,
    }),
    BEARISH_EXPANSION: Object.freeze({
        BALANCED_ROTATION: 0.1,
        BULLISH_EXPANSION: 0.02,
        BEARISH_EXPANSION: 0.8,
        COMPRESSION: 0.03,
        DISORDERLY: 0.05,
    }),
    COMPRESSION: Object.freeze({
        BALANCED_ROTATION: 0.12,
        BULLISH_EXPANSION: 0.06,
        BEARISH_EXPANSION: 0.06,
        COMPRESSION: 0.74,
        DISORDERLY: 0.02,
    }),
    DISORDERLY: Object.freeze({
        BALANCED_ROTATION: 0.12,
        BULLISH_EXPANSION: 0.06,
        BEARISH_EXPANSION: 0.06,
        COMPRESSION: 0.04,
        DISORDERLY: 0.72,
    }),
});

export const DEFAULT_EMISSION_PRIORS: Readonly<Record<MarketRegime, RegimeEmissionPrior>> =
    Object.freeze({
        BALANCED_ROTATION: Object.freeze({
            returnBps: Object.freeze({ mean: 0, std: 22 }),
            trendEfficiency: Object.freeze({ mean: 0.25, std: 0.16 }),
            volatilityRatio: Object.freeze({ mean: 1.0, std: 0.25 }),
            orderflowImbalance: Object.freeze({ mean: 0.0, std: 0.25 }),
            spreadStress: Object.freeze({ mean: 1.0, std: 0.35 }),
        }),
        BULLISH_EXPANSION: Object.freeze({
            returnBps: Object.freeze({ mean: 45, std: 30 }),
            trendEfficiency: Object.freeze({ mean: 0.7, std: 0.18 }),
            volatilityRatio: Object.freeze({ mean: 1.3, std: 0.35 }),
            orderflowImbalance: Object.freeze({ mean: 0.5, std: 0.25 }),
            spreadStress: Object.freeze({ mean: 1.15, std: 0.4 }),
        }),
        BEARISH_EXPANSION: Object.freeze({
            returnBps: Object.freeze({ mean: -45, std: 30 }),
            trendEfficiency: Object.freeze({ mean: 0.7, std: 0.18 }),
            volatilityRatio: Object.freeze({ mean: 1.35, std: 0.35 }),
            orderflowImbalance: Object.freeze({ mean: -0.5, std: 0.25 }),
            spreadStress: Object.freeze({ mean: 1.2, std: 0.4 }),
        }),
        COMPRESSION: Object.freeze({
            returnBps: Object.freeze({ mean: 0, std: 10 }),
            trendEfficiency: Object.freeze({ mean: 0.18, std: 0.12 }),
            volatilityRatio: Object.freeze({ mean: 0.45, std: 0.15 }),
            orderflowImbalance: Object.freeze({ mean: 0.0, std: 0.15 }),
            spreadStress: Object.freeze({ mean: 0.85, std: 0.25 }),
        }),
        DISORDERLY: Object.freeze({
            returnBps: Object.freeze({ mean: 0, std: 140 }),
            trendEfficiency: Object.freeze({ mean: 0.35, std: 0.28 }),
            volatilityRatio: Object.freeze({ mean: 2.8, std: 0.7 }),
            orderflowImbalance: Object.freeze({ mean: 0.0, std: 0.65 }),
            spreadStress: Object.freeze({ mean: 3.0, std: 0.85 }),
        }),
    });

function logGaussianPdf(x: number, prior: GaussianFeaturePrior): number {
    const std = Math.max(1e-6, prior.std);
    const z = (x - prior.mean) / std;
    return -0.5 * Math.log(2 * Math.PI) - Math.log(std) - 0.5 * z * z;
}

function logSumExp(values: readonly number[]): number {
    let maxVal = -Infinity;
    for (const v of values) {
        if (v > maxVal) {
            maxVal = v;
        }
    }
    if (!Number.isFinite(maxVal)) {
        return maxVal;
    }
    let sum = 0;
    for (const v of values) {
        sum += Math.exp(v - maxVal);
    }
    return maxVal + Math.log(sum);
}

function validateObservation(obs: RegimeObservation, index: number): void {
    const required: Array<[string, number]> = [
        ['returnBps', obs.returnBps],
        ['trendEfficiency', obs.trendEfficiency],
        ['volatilityRatio', obs.volatilityRatio],
        ['rangePosition', obs.rangePosition],
        ['orderflowImbalance', obs.orderflowImbalance],
    ];
    for (const [name, value] of required) {
        if (!Number.isFinite(value)) {
            throw new Error(
                `Observation[${index}].${name} must be finite, received ${String(value)}.`,
            );
        }
    }
    if (obs.spreadStress !== undefined && !Number.isFinite(obs.spreadStress)) {
        throw new Error(
            `Observation[${index}].spreadStress must be finite when provided.`,
        );
    }
}

function validateProbabilityVector(
    probs: Readonly<Record<MarketRegime, number>>,
    label: string,
): void {
    let sum = 0;
    for (const r of MARKET_REGIMES) {
        const p = probs[r];
        if (!Number.isFinite(p) || p < 0) {
            throw new Error(`${label}.${r} must be finite and >= 0, received ${String(p)}.`);
        }
        sum += p;
    }
    if (Math.abs(sum - 1) > 1e-6) {
        throw new Error(`${label} must sum to 1 within 1e-6, received ${sum}.`);
    }
}

function emissionLogLikelihood(
    obs: RegimeObservation,
    prior: RegimeEmissionPrior,
): number {
    const spreadValue = obs.spreadStress ?? 1.0;
    return (
        logGaussianPdf(obs.returnBps, prior.returnBps) +
        logGaussianPdf(obs.trendEfficiency, prior.trendEfficiency) +
        logGaussianPdf(obs.volatilityRatio, prior.volatilityRatio) +
        logGaussianPdf(obs.orderflowImbalance, prior.orderflowImbalance) +
        logGaussianPdf(spreadValue, prior.spreadStress)
    );
}

/**
 * Transparent rule-based regime baseline classifier.
 */
export function classifyRegimeRuleBaseline(
    obs: RegimeObservation,
): RegimeBaselineClassification {
    validateObservation(obs, 0);
    const reasons: string[] = [];
    const spreadStress = obs.spreadStress ?? 1.0;

    if (
        obs.volatilityRatio >= 2.2 ||
        spreadStress >= 2.5 ||
        Math.abs(obs.returnBps) >= 180
    ) {
        if (obs.volatilityRatio >= 2.2) {
            reasons.push(`volatilityRatio ${obs.volatilityRatio.toFixed(2)} >= 2.20`);
        }
        if (spreadStress >= 2.5) {
            reasons.push(`spreadStress ${spreadStress.toFixed(2)} >= 2.50`);
        }
        if (Math.abs(obs.returnBps) >= 180) {
            reasons.push(`|returnBps| ${Math.abs(obs.returnBps).toFixed(1)} >= 180.0`);
        }
        return {
            featureVersion: REGIME_HMM_FEATURE_VERSION,
            deployToLiveTerminal: false,
            decision: 'RESEARCH_ONLY_HOLD',
            regime: 'DISORDERLY',
            matchedRule: 'DISORDERLY_VOL_OR_LIQUIDITY_SHOCK',
            reasons,
            uncertaintyNotice: DEFAULT_UNCERTAINTY_NOTICE,
        };
    }

    if (
        obs.volatilityRatio <= 0.65 &&
        Math.abs(obs.returnBps) <= 15 &&
        obs.trendEfficiency <= 0.35
    ) {
        reasons.push(
            `volatilityRatio ${obs.volatilityRatio.toFixed(2)} <= 0.65`,
            `|returnBps| ${Math.abs(obs.returnBps).toFixed(1)} <= 15.0`,
            `trendEfficiency ${obs.trendEfficiency.toFixed(2)} <= 0.35`,
        );
        return {
            featureVersion: REGIME_HMM_FEATURE_VERSION,
            deployToLiveTerminal: false,
            decision: 'RESEARCH_ONLY_HOLD',
            regime: 'COMPRESSION',
            matchedRule: 'COMPRESSION_LOW_VOL_LOW_DRIFT',
            reasons,
            uncertaintyNotice: DEFAULT_UNCERTAINTY_NOTICE,
        };
    }

    if (
        obs.returnBps >= 20 &&
        obs.trendEfficiency >= 0.45 &&
        obs.orderflowImbalance >= 0.15
    ) {
        reasons.push(
            `returnBps ${obs.returnBps.toFixed(1)} >= 20.0`,
            `trendEfficiency ${obs.trendEfficiency.toFixed(2)} >= 0.45`,
            `orderflowImbalance ${obs.orderflowImbalance.toFixed(2)} >= 0.15`,
        );
        return {
            featureVersion: REGIME_HMM_FEATURE_VERSION,
            deployToLiveTerminal: false,
            decision: 'RESEARCH_ONLY_HOLD',
            regime: 'BULLISH_EXPANSION',
            matchedRule: 'BULLISH_INITIATIVE_EXPANSION',
            reasons,
            uncertaintyNotice: DEFAULT_UNCERTAINTY_NOTICE,
        };
    }

    if (
        obs.returnBps <= -20 &&
        obs.trendEfficiency >= 0.45 &&
        obs.orderflowImbalance <= -0.15
    ) {
        reasons.push(
            `returnBps ${obs.returnBps.toFixed(1)} <= -20.0`,
            `trendEfficiency ${obs.trendEfficiency.toFixed(2)} >= 0.45`,
            `orderflowImbalance ${obs.orderflowImbalance.toFixed(2)} <= -0.15`,
        );
        return {
            featureVersion: REGIME_HMM_FEATURE_VERSION,
            deployToLiveTerminal: false,
            decision: 'RESEARCH_ONLY_HOLD',
            regime: 'BEARISH_EXPANSION',
            matchedRule: 'BEARISH_INITIATIVE_EXPANSION',
            reasons,
            uncertaintyNotice: DEFAULT_UNCERTAINTY_NOTICE,
        };
    }

    reasons.push('No expansion, compression, or disorderly trigger met.');
    return {
        featureVersion: REGIME_HMM_FEATURE_VERSION,
        deployToLiveTerminal: false,
        decision: 'RESEARCH_ONLY_HOLD',
        regime: 'BALANCED_ROTATION',
        matchedRule: 'DEFAULT_BALANCED_ROTATION',
        reasons,
        uncertaintyNotice: DEFAULT_UNCERTAINTY_NOTICE,
    };
}

/**
 * Strictly causal forward-filtered Hidden Markov Model over the 5 market regimes.
 *
 * Implements the forward recursion ONLY in log-space:
 *   log alpha_t(j) = log p(y_t | s_t = j) + log sum_i exp(log alpha_{t-1}(i) + log A_{i,j})
 *
 * NEVER applies backward smoothing (alpha-beta), Viterbi decoding, or future-window
 * standardization. Consequently, step t depends strictly on observations[0..t].
 */
export function filterRegimeHmm(
    observations: readonly RegimeObservation[],
    config: RegimeHmmConfig = {},
): RegimeHmmFilterResult {
    const initialProbs = config.initialProbs ?? DEFAULT_INITIAL_PROBS;
    const transitionMatrix = config.transitionMatrix ?? DEFAULT_TRANSITION_MATRIX;
    const emissions = config.emissions ?? DEFAULT_EMISSION_PRIORS;

    validateProbabilityVector(initialProbs, 'initialProbs');
    for (const fromRegime of MARKET_REGIMES) {
        validateProbabilityVector(
            transitionMatrix[fromRegime],
            `transitionMatrix.${fromRegime}`,
        );
    }

    const dataGaps: string[] = [];
    if (observations.length === 0) {
        dataGaps.push('Empty observation sequence provided to filterRegimeHmm.');
        return {
            featureVersion: REGIME_HMM_FEATURE_VERSION,
            deployToLiveTerminal: false,
            decision: 'RESEARCH_ONLY_HOLD',
            causalMode: 'FORWARD_FILTER_ONLY',
            observationCount: 0,
            steps: [],
            finalPosteriors: null,
            baselineDisagreementCount: 0,
            baselineDisagreementRate: 0,
            cumulativeLogEvidence: 0,
            dataGaps,
            uncertaintyNotice: DEFAULT_UNCERTAINTY_NOTICE,
        };
    }

    const logFloor = -1e30;
    const safeLog = (p: number): number => (p > 0 ? Math.log(p) : logFloor);

    // Precompute log transition matrix from static config only (never touches data).
    const logA: number[][] = MARKET_REGIMES.map((from) =>
        MARKET_REGIMES.map((to) => safeLog(transitionMatrix[from][to])),
    );

    let prevLogPost: number[] = MARKET_REGIMES.map((r) => safeLog(initialProbs[r]));
    let cumulativeLogEvidence = 0;
    let baselineDisagreementCount = 0;
    let missingSpreadCount = 0;

    const steps: RegimeHmmStepResult[] = [];

    for (let t = 0; t < observations.length; t += 1) {
        const obs = observations[t];
        validateObservation(obs, t);
        if (obs.spreadStress === undefined) {
            missingSpreadCount += 1;
        }

        const unnormalizedLogAlpha: number[] = new Array(MARKET_REGIMES.length);
        for (let j = 0; j < MARKET_REGIMES.length; j += 1) {
            const targetRegime = MARKET_REGIMES[j];
            let logPred: number;
            if (t === 0) {
                logPred = prevLogPost[j];
            } else {
                const terms: number[] = new Array(MARKET_REGIMES.length);
                for (let i = 0; i < MARKET_REGIMES.length; i += 1) {
                    terms[i] = prevLogPost[i] + logA[i][j];
                }
                logPred = logSumExp(terms);
            }
            const logEmit = emissionLogLikelihood(obs, emissions[targetRegime]);
            unnormalizedLogAlpha[j] = logPred + logEmit;
        }

        const logEvidenceIncrement = logSumExp(unnormalizedLogAlpha);
        cumulativeLogEvidence += logEvidenceIncrement;

        const currLogPost: number[] = new Array(MARKET_REGIMES.length);
        const posteriorsObj: Record<MarketRegime, number> = {
            BALANCED_ROTATION: 0,
            BULLISH_EXPANSION: 0,
            BEARISH_EXPANSION: 0,
            COMPRESSION: 0,
            DISORDERLY: 0,
        };

        let posteriorSum = 0;
        let mapRegime: MarketRegime = MARKET_REGIMES[0];
        let maxPosterior = -1;
        let entropyBits = 0;

        for (let j = 0; j < MARKET_REGIMES.length; j += 1) {
            const regime = MARKET_REGIMES[j];
            const logP = unnormalizedLogAlpha[j] - logEvidenceIncrement;
            currLogPost[j] = logP;
            const p = Math.exp(logP);
            posteriorsObj[regime] = p;
            posteriorSum += p;
            if (p > maxPosterior) {
                maxPosterior = p;
                mapRegime = regime;
            }
            if (p > 0) {
                entropyBits -= p * Math.log2(p);
            }
        }

        prevLogPost = currLogPost;

        const baseline = classifyRegimeRuleBaseline(obs);
        const disagreesWithBaseline = mapRegime !== baseline.regime;
        if (disagreesWithBaseline) {
            baselineDisagreementCount += 1;
        }

        steps.push({
            index: t,
            timestampMs: obs.timestampMs ?? null,
            posteriors: Object.freeze(posteriorsObj),
            posteriorSum,
            mapRegime,
            maxPosterior,
            entropyBits,
            logEvidenceIncrement,
            cumulativeLogEvidence,
            baselineRegime: baseline.regime,
            disagreesWithBaseline,
            causalGuarantee: 'FORWARD_ONLY_NO_LOOKAHEAD',
        });
    }

    if (missingSpreadCount > 0) {
        dataGaps.push(
            `spreadStress omitted on ${missingSpreadCount} observation(s); defaulted to neutral prior 1.0.`,
        );
    }

    return {
        featureVersion: REGIME_HMM_FEATURE_VERSION,
        deployToLiveTerminal: false,
        decision: 'RESEARCH_ONLY_HOLD',
        causalMode: 'FORWARD_FILTER_ONLY',
        observationCount: observations.length,
        steps,
        finalPosteriors: steps[steps.length - 1].posteriors,
        baselineDisagreementCount,
        baselineDisagreementRate: baselineDisagreementCount / observations.length,
        cumulativeLogEvidence,
        dataGaps,
        uncertaintyNotice: DEFAULT_UNCERTAINTY_NOTICE,
    };
}

/**
 * Provides regime-conditioned contextual interpretation for a lower-band touch event.
 * The exact same touch event receives materially different guidance under
 * BALANCED_ROTATION vs BEARISH_EXPANSION vs DISORDERLY.
 */
export function interpretLowerBandTouch(
    regime: MarketRegime,
    event: BandTouchEvent,
): BandTouchInterpretation {
    if (!Number.isFinite(event.priceUsd) || !Number.isFinite(event.lowerBandUsd) || event.lowerBandUsd <= 0) {
        throw new Error('BandTouchEvent priceUsd and positive lowerBandUsd must be finite.');
    }
    const distanceToLowerBandBps =
        ((event.priceUsd - event.lowerBandUsd) / event.lowerBandUsd) * 10_000;

    switch (regime) {
        case 'BALANCED_ROTATION':
            return {
                featureVersion: REGIME_HMM_FEATURE_VERSION,
                deployToLiveTerminal: false,
                decision: 'RESEARCH_ONLY_HOLD',
                regime,
                code: 'MEAN_REVERSION_WATCH',
                fadeAllowed: true,
                riskBias: 'COUNTER_TREND_MEAN_REVERSION',
                summary:
                    'Lower-band touch in BALANCED_ROTATION: treat as responsive mean-reversion / value-area re-acceptance watch pending bid confirmation.',
                distanceToLowerBandBps,
                uncertaintyNotice: DEFAULT_UNCERTAINTY_NOTICE,
            };
        case 'BEARISH_EXPANSION':
            return {
                featureVersion: REGIME_HMM_FEATURE_VERSION,
                deployToLiveTerminal: false,
                decision: 'RESEARCH_ONLY_HOLD',
                regime,
                code: 'BREAKDOWN_CONTINUATION_RISK',
                fadeAllowed: false,
                riskBias: 'WITH_TREND_DOWNSIDE',
                summary:
                    'Lower-band touch in BEARISH_EXPANSION: high initiative breakdown continuation risk; do not blindly fade without strong absorption and reclaim.',
                distanceToLowerBandBps,
                uncertaintyNotice: DEFAULT_UNCERTAINTY_NOTICE,
            };
        case 'BULLISH_EXPANSION':
            return {
                featureVersion: REGIME_HMM_FEATURE_VERSION,
                deployToLiveTerminal: false,
                decision: 'RESEARCH_ONLY_HOLD',
                regime,
                code: 'TREND_PULLBACK_SUPPORT_WATCH',
                fadeAllowed: true,
                riskBias: 'TREND_PULLBACK',
                summary:
                    'Lower-band touch in BULLISH_EXPANSION: monitor as potential higher-timeframe trend pullback into support; invalidate if selling efficiency expands.',
                distanceToLowerBandBps,
                uncertaintyNotice: DEFAULT_UNCERTAINTY_NOTICE,
            };
        case 'COMPRESSION':
            return {
                featureVersion: REGIME_HMM_FEATURE_VERSION,
                deployToLiveTerminal: false,
                decision: 'RESEARCH_ONLY_HOLD',
                regime,
                code: 'RANGE_BREAK_COIL_WATCH',
                fadeAllowed: false,
                riskBias: 'COIL_BREAKOUT',
                summary:
                    'Lower-band touch in COMPRESSION: volatility coiled near boundary; avoid premature fades until break-and-fail or expansion confirms direction.',
                distanceToLowerBandBps,
                uncertaintyNotice: DEFAULT_UNCERTAINTY_NOTICE,
            };
        case 'DISORDERLY':
            return {
                featureVersion: REGIME_HMM_FEATURE_VERSION,
                deployToLiveTerminal: false,
                decision: 'RESEARCH_ONLY_HOLD',
                regime,
                code: 'STAND_ASIDE_DISORDERLY',
                fadeAllowed: false,
                riskBias: 'CAPITAL_PRESERVATION',
                summary:
                    'Lower-band touch in DISORDERLY regime: wide spreads/extreme volatility invalidate standard band fades; prioritize capital preservation.',
                distanceToLowerBandBps,
                uncertaintyNotice: DEFAULT_UNCERTAINTY_NOTICE,
            };
    }
}
