export const HAWKES_FEATURE_VERSION = 'G09-HAWKES-INTENSITY-v1' as const;

export const LIQUIDATION_UNAVAILABLE_NOTICE =
  'Observed liquidation feed unavailable; trade bursts are never labeled as liquidations' as const;

export const HAWKES_DEFAULT_UNCERTAINTY_NOTICE =
  'Unvalidated offline self-exciting point-process research model (exponential-kernel univariate Hawkes). Intensity metrics reflect fixed supplied parameters (mu, alpha, beta) and must never be used to infer unobserved liquidations. Not cleared for live deployment.';

const EPS = 1e-12;

export type HawkesDecision = 'RESEARCH_ONLY_HOLD' | 'REJECTED';

export type HawkesStabilityStatus = 'STABLE_SUBCRITICAL' | 'UNSTABLE_SUPERCRITICAL';

export type LiquidationStatus = 'UNAVAILABLE' | 'OBSERVED_FEED_EVALUATED';

export type BurstClassification =
  | 'BURSTY_CLUSTERED'
  | 'CONSTANT_OR_REGULAR'
  | 'MODERATE'
  | 'INSUFFICIENT_DATA';

export interface HawkesIntensityConfig {
  /** Baseline intensity mu in events per second (>= 0). */
  readonly mu?: number;
  /** Self-excitation jump alpha in events per second (>= 0). */
  readonly alpha?: number;
  /** Exponential decay rate beta in 1/second (> 0). */
  readonly beta?: number;
  /** Optional explicit window bounds [windowStartMs, windowEndMs]. */
  readonly windowStartMs?: number;
  readonly windowEndMs?: number;
  /** Trailing window length in ms for simple tape speed comparison. */
  readonly tapeSpeedWindowMs?: number;
  /** Safety cap on reported intensity (events/sec) when process is unstable. */
  readonly maxIntensityCapPerSec?: number;
  /** Optional verified external liquidation feed timestamps. NEVER inferred from trades. */
  readonly observedLiquidationTimestampsMs?: readonly number[] | null;
}

export interface HawkesPointIntensity {
  readonly timestampMs: number;
  readonly intensityPerSec: number;
  readonly intensityPerMin: number;
  readonly wasCapped: boolean;
}

export interface HawkesFeedSummary {
  readonly eventCount: number;
  readonly windowDurationSec: number;
  readonly meanTapeSpeedPerMin: number;
  readonly peakTapeSpeedPerMin: number;
  readonly tapeSpeedBurstRatio: number;
  readonly meanIntensityPerSec: number;
  readonly peakIntensityPerSec: number;
  readonly meanIntensityPerMin: number;
  readonly peakIntensityPerMin: number;
  readonly intensityBurstRatio: number;
  readonly interArrivalCv: number | null;
  readonly burstClassification: BurstClassification;
  readonly hawkesLogLikelihood: number | null;
  readonly poissonLogLikelihood: number | null;
  readonly logLikelihoodGainVsPoisson: number | null;
  readonly cappedCount: number;
}

export interface HawkesIntensityResult {
  readonly featureVersion: typeof HAWKES_FEATURE_VERSION;
  readonly deployToLiveTerminal: false;
  readonly decision: HawkesDecision;
  readonly status: 'EVALUATED' | 'INSUFFICIENT_DATA';
  readonly mu: number;
  readonly alpha: number;
  readonly beta: number;
  readonly branchingRatio: number;
  readonly isStable: boolean;
  readonly stabilityStatus: HawkesStabilityStatus;
  readonly expectedStationaryRatePerSec: number | null;
  readonly tradeCount: number;
  readonly droppedInvalidTimestamps: number;
  readonly windowStartMs: number | null;
  readonly windowEndMs: number | null;
  readonly windowDurationSec: number;
  readonly tapeSpeedWindowMs: number;
  readonly meanTapeSpeedPerMin: number;
  readonly peakTapeSpeedPerMin: number;
  readonly tapeSpeedBurstRatio: number;
  readonly meanIntensityPerSec: number;
  readonly peakIntensityPerSec: number;
  readonly meanIntensityPerMin: number;
  readonly peakIntensityPerMin: number;
  readonly medianIntensityPerMin: number;
  readonly intensityBurstRatio: number;
  readonly intensityCappedCount: number;
  readonly interArrivalCv: number | null;
  readonly burstClassification: BurstClassification;
  readonly hawkesLogLikelihood: number | null;
  readonly poissonLogLikelihood: number | null;
  readonly logLikelihoodGainVsPoisson: number | null;
  readonly pointIntensities: readonly HawkesPointIntensity[];
  readonly liquidationStatus: LiquidationStatus;
  readonly liquidationIntensity: HawkesFeedSummary | null;
  readonly liquidationNotice: string;
  readonly dataGaps: readonly string[];
  readonly uncertaintyNotice: string;
}

interface NormalizedHawkesConfig {
  readonly mu: number;
  readonly alpha: number;
  readonly beta: number;
  readonly windowStartMs: number | null;
  readonly windowEndMs: number | null;
  readonly tapeSpeedWindowMs: number;
  readonly maxIntensityCapPerSec: number;
  readonly observedLiquidationTimestampsMs: readonly number[] | null | undefined;
}

function normalizeConfig(config: HawkesIntensityConfig = {}): NormalizedHawkesConfig {
  const mu = config.mu ?? 0.5;
  const alpha = config.alpha ?? 1.2;
  const beta = config.beta ?? 2.0;
  const tapeSpeedWindowMs = config.tapeSpeedWindowMs ?? 60_000;
  const maxIntensityCapPerSec = config.maxIntensityCapPerSec ?? 1000;

  if (!Number.isFinite(mu) || mu < 0) {
    throw new Error('mu must be a finite non-negative number.');
  }
  if (!Number.isFinite(alpha) || alpha < 0) {
    throw new Error('alpha must be a finite non-negative number.');
  }
  if (!Number.isFinite(beta) || beta <= 0) {
    throw new Error('beta must be a finite positive number.');
  }
  if (!Number.isFinite(tapeSpeedWindowMs) || tapeSpeedWindowMs <= 0) {
    throw new Error('tapeSpeedWindowMs must be a finite positive number.');
  }
  if (!Number.isFinite(maxIntensityCapPerSec) || maxIntensityCapPerSec <= 0) {
    throw new Error('maxIntensityCapPerSec must be a finite positive number.');
  }
  if (config.windowStartMs !== undefined && !Number.isFinite(config.windowStartMs)) {
    throw new Error('windowStartMs must be finite when supplied.');
  }
  if (config.windowEndMs !== undefined && !Number.isFinite(config.windowEndMs)) {
    throw new Error('windowEndMs must be finite when supplied.');
  }

  return {
    mu,
    alpha,
    beta,
    windowStartMs: config.windowStartMs ?? null,
    windowEndMs: config.windowEndMs ?? null,
    tapeSpeedWindowMs,
    maxIntensityCapPerSec,
    observedLiquidationTimestampsMs: config.observedLiquidationTimestampsMs,
  };
}

function cleanAndSortTimestamps(
  timestampsMs: readonly number[],
  windowStartMs: number | null,
  windowEndMs: number | null,
): { readonly sorted: readonly number[]; readonly dropped: number } {
  const valid: number[] = [];
  let dropped = 0;
  for (const ts of timestampsMs) {
    if (!Number.isFinite(ts)) {
      dropped += 1;
      continue;
    }
    if (windowStartMs !== null && ts < windowStartMs) {
      dropped += 1;
      continue;
    }
    if (windowEndMs !== null && ts > windowEndMs) {
      dropped += 1;
      continue;
    }
    valid.push(ts);
  }
  valid.sort((a, b) => a - b);
  return { sorted: valid, dropped };
}

function computeMedian(values: readonly number[]): number {
  if (values.length === 0) {
    return 0;
  }
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 1) {
    return sorted[mid];
  }
  return 0.5 * (sorted[mid - 1] + sorted[mid]);
}

function computeInterArrivalCv(sortedTimestampsMs: readonly number[]): number | null {
  if (sortedTimestampsMs.length < 3) {
    return null;
  }
  const deltas: number[] = [];
  for (let i = 1; i < sortedTimestampsMs.length; i += 1) {
    deltas.push((sortedTimestampsMs[i] - sortedTimestampsMs[i - 1]) / 1000);
  }
  const mean = deltas.reduce((acc, v) => acc + v, 0) / deltas.length;
  if (mean <= EPS) {
    return null;
  }
  const variance =
    deltas.reduce((acc, v) => acc + (v - mean) * (v - mean), 0) / deltas.length;
  return Math.sqrt(variance) / mean;
}

function classifyBurstiness(
  eventCount: number,
  interArrivalCv: number | null,
  intensityBurstRatio: number,
): BurstClassification {
  if (eventCount < 3 || interArrivalCv === null) {
    return 'INSUFFICIENT_DATA';
  }
  if (interArrivalCv >= 1.2 || intensityBurstRatio >= 2.0) {
    return 'BURSTY_CLUSTERED';
  }
  if (interArrivalCv <= 0.5 && intensityBurstRatio < 1.35) {
    return 'CONSTANT_OR_REGULAR';
  }
  return 'MODERATE';
}

function computePeakTapeSpeedPerMin(
  sortedTimestampsMs: readonly number[],
  tapeSpeedWindowMs: number,
): number {
  if (sortedTimestampsMs.length === 0) {
    return 0;
  }
  let left = 0;
  let maxInWindow = 1;
  for (let right = 0; right < sortedTimestampsMs.length; right += 1) {
    while (sortedTimestampsMs[right] - sortedTimestampsMs[left] > tapeSpeedWindowMs) {
      left += 1;
    }
    const count = right - left + 1;
    if (count > maxInWindow) {
      maxInWindow = count;
    }
  }
  return maxInWindow * (60_000 / tapeSpeedWindowMs);
}

/**
 * Evaluates the exact exponential-kernel Hawkes intensity at a single query timestamp t:
 * lambda(t) = mu + sum_{t_i < t} alpha * exp(-beta * (t - t_i))
 */
export function evaluateHawkesAtTimestamp(
  sortedTimestampsMs: readonly number[],
  queryTimestampMs: number,
  params: Pick<HawkesIntensityConfig, 'mu' | 'alpha' | 'beta'>,
): number {
  const mu = params.mu ?? 0.5;
  const alpha = params.alpha ?? 1.2;
  const beta = params.beta ?? 2.0;

  if (!Number.isFinite(queryTimestampMs)) {
    throw new Error('queryTimestampMs must be finite.');
  }
  if (!Number.isFinite(mu) || mu < 0 || !Number.isFinite(alpha) || alpha < 0 || !Number.isFinite(beta) || beta <= 0) {
    throw new Error('Invalid Hawkes parameters (require mu >= 0, alpha >= 0, beta > 0).');
  }

  let excitation = 0;
  for (const ti of sortedTimestampsMs) {
    if (!Number.isFinite(ti)) {
      continue;
    }
    if (ti >= queryTimestampMs) {
      continue;
    }
    const dtSec = (queryTimestampMs - ti) / 1000;
    excitation += Math.exp(-beta * dtSec);
  }
  return mu + alpha * excitation;
}

function evaluateFeedSeries(
  sortedTimestampsMs: readonly number[],
  windowStartMs: number,
  windowEndMs: number,
  cfg: NormalizedHawkesConfig,
  isStable: boolean,
): {
  readonly summary: HawkesFeedSummary;
  readonly points: readonly HawkesPointIntensity[];
  readonly medianIntensityPerMin: number;
} {
  const n = sortedTimestampsMs.length;
  const windowDurationSec = Math.max((windowEndMs - windowStartMs) / 1000, EPS);
  const meanTapeSpeedPerMin = (n / windowDurationSec) * 60;
  const peakTapeSpeedPerMin = computePeakTapeSpeedPerMin(
    sortedTimestampsMs,
    cfg.tapeSpeedWindowMs,
  );
  const tapeSpeedBurstRatio =
    meanTapeSpeedPerMin > EPS ? peakTapeSpeedPerMin / meanTapeSpeedPerMin : 0;

  // Exact O(N) recursion for strictly causal sum_{t_j < t_i} exp(-beta * (t_i - t_j)),
  // correctly excluding simultaneous arrivals sharing the exact same timestamp.
  const points: HawkesPointIntensity[] = [];
  const intensitiesPerSec: number[] = [];
  let recursiveSum = 0;
  let lastDistinctTsMs: number | null = null;
  let sameTimestampCount = 0;
  let cappedCount = 0;
  let logIntensitySum = 0;
  let integralExcitationSum = 0;

  for (let i = 0; i < n; i += 1) {
    const tMs = sortedTimestampsMs[i];
    if (lastDistinctTsMs === null) {
      recursiveSum = 0;
      lastDistinctTsMs = tMs;
      sameTimestampCount = 1;
    } else if (tMs > lastDistinctTsMs) {
      const dtSec = (tMs - lastDistinctTsMs) / 1000;
      recursiveSum = Math.exp(-cfg.beta * dtSec) * (recursiveSum + sameTimestampCount);
      lastDistinctTsMs = tMs;
      sameTimestampCount = 1;
    } else {
      // Same timestamp as previous arrival: strictly keep sum_{t_j < t_i}.
      sameTimestampCount += 1;
    }

    const rawIntensity = cfg.mu + cfg.alpha * recursiveSum;
    const shouldCap = !isStable && rawIntensity > cfg.maxIntensityCapPerSec;
    const reportedIntensity = shouldCap ? cfg.maxIntensityCapPerSec : rawIntensity;
    if (shouldCap) {
      cappedCount += 1;
    }

    intensitiesPerSec.push(reportedIntensity);
    points.push({
      timestampMs: tMs,
      intensityPerSec: reportedIntensity,
      intensityPerMin: reportedIntensity * 60,
      wasCapped: shouldCap,
    });

    if (isStable) {
      logIntensitySum += Math.log(Math.max(rawIntensity, EPS));
      const remainingSec = Math.max(0, (windowEndMs - tMs) / 1000);
      integralExcitationSum += 1 - Math.exp(-cfg.beta * remainingSec);
    }
  }

  const meanIntensityPerSec =
    intensitiesPerSec.length > 0
      ? intensitiesPerSec.reduce((acc, v) => acc + v, 0) / intensitiesPerSec.length
      : cfg.mu;
  const peakIntensityPerSec =
    intensitiesPerSec.length > 0 ? Math.max(...intensitiesPerSec) : cfg.mu;
  const meanIntensityPerMin = meanIntensityPerSec * 60;
  const peakIntensityPerMin = peakIntensityPerSec * 60;
  const medianIntensityPerMin = computeMedian(intensitiesPerSec) * 60;
  const intensityBurstRatio =
    meanIntensityPerSec > EPS ? peakIntensityPerSec / meanIntensityPerSec : 0;

  const interArrivalCv = computeInterArrivalCv(sortedTimestampsMs);
  const burstClassification = classifyBurstiness(n, interArrivalCv, intensityBurstRatio);

  let hawkesLogLikelihood: number | null = null;
  let poissonLogLikelihood: number | null = null;
  let logLikelihoodGainVsPoisson: number | null = null;

  if (isStable && n >= 2 && windowDurationSec > EPS) {
    const compensator =
      cfg.mu * windowDurationSec + (cfg.alpha / cfg.beta) * integralExcitationSum;
    hawkesLogLikelihood = logIntensitySum - compensator;

    const poissonRate = n / windowDurationSec;
    poissonLogLikelihood = n * Math.log(Math.max(poissonRate, EPS)) - poissonRate * windowDurationSec;
    logLikelihoodGainVsPoisson = hawkesLogLikelihood - poissonLogLikelihood;
  }

  return {
    summary: {
      eventCount: n,
      windowDurationSec,
      meanTapeSpeedPerMin,
      peakTapeSpeedPerMin,
      tapeSpeedBurstRatio,
      meanIntensityPerSec,
      peakIntensityPerSec,
      meanIntensityPerMin,
      peakIntensityPerMin,
      intensityBurstRatio,
      interArrivalCv,
      burstClassification,
      hawkesLogLikelihood,
      poissonLogLikelihood,
      logLikelihoodGainVsPoisson,
      cappedCount,
    },
    points,
    medianIntensityPerMin,
  };
}

/**
 * Evaluates an exponential-kernel univariate Hawkes intensity process on trade timestamps:
 * lambda(t) = mu + sum_{t_i < t} alpha * exp(-beta * (t - t_i))
 *
 * CRITICAL SAFETY INVARIANT:
 * When `observedLiquidationTimestampsMs` is omitted, null, empty, or contains no valid timestamps,
 * strictly returns `liquidationIntensity: null`, `liquidationStatus: 'UNAVAILABLE'`, and
 * `liquidationNotice: 'Observed liquidation feed unavailable; trade bursts are never labeled as liquidations'`.
 */
export function evaluateHawkesIntensity(
  tradeTimestampsMs: readonly number[],
  config: HawkesIntensityConfig = {},
): HawkesIntensityResult {
  const cfg = normalizeConfig(config);
  const branchingRatio = cfg.alpha / cfg.beta;
  const isStable = Number.isFinite(branchingRatio) && branchingRatio >= 0 && branchingRatio < 1;
  const stabilityStatus: HawkesStabilityStatus = isStable
    ? 'STABLE_SUBCRITICAL'
    : 'UNSTABLE_SUPERCRITICAL';
  const expectedStationaryRatePerSec = isStable ? cfg.mu / (1 - branchingRatio) : null;

  const dataGaps: string[] = [];
  if (!isStable) {
    dataGaps.push(
      `Stationarity guard triggered: branching ratio alpha/beta = ${branchingRatio.toFixed(4)} >= 1. Process is supercritical/non-stationary; intensities are capped at ${cfg.maxIntensityCapPerSec}/sec and log-likelihood is suppressed.`,
    );
  }

  const cleanedTrades = cleanAndSortTimestamps(
    tradeTimestampsMs,
    cfg.windowStartMs,
    cfg.windowEndMs,
  );
  if (cleanedTrades.dropped > 0) {
    dataGaps.push(`Excluded ${cleanedTrades.dropped} invalid or out-of-window trade timestamp(s).`);
  }

  // Evaluate liquidation feed STRICTLY from supplied observed liquidation timestamps.
  let liquidationStatus: LiquidationStatus = 'UNAVAILABLE';
  let liquidationIntensity: HawkesFeedSummary | null = null;
  let liquidationNotice: string = LIQUIDATION_UNAVAILABLE_NOTICE;

  if (
    cfg.observedLiquidationTimestampsMs !== undefined &&
    cfg.observedLiquidationTimestampsMs !== null &&
    cfg.observedLiquidationTimestampsMs.length > 0
  ) {
    const cleanedLiqs = cleanAndSortTimestamps(
      cfg.observedLiquidationTimestampsMs,
      cfg.windowStartMs,
      cfg.windowEndMs,
    );
    if (cleanedLiqs.sorted.length > 0) {
      const liqStartMs = cfg.windowStartMs ?? cleanedLiqs.sorted[0];
      const liqEndMs =
        cfg.windowEndMs ??
        Math.max(
          cleanedLiqs.sorted[cleanedLiqs.sorted.length - 1],
          liqStartMs + 1000,
        );
      const liqEval = evaluateFeedSeries(
        cleanedLiqs.sorted,
        liqStartMs,
        liqEndMs,
        cfg,
        isStable,
      );
      liquidationStatus = 'OBSERVED_FEED_EVALUATED';
      liquidationIntensity = liqEval.summary;
      liquidationNotice =
        'Computed strictly from supplied observed liquidation feed timestamps; unvalidated research metric.';
    } else {
      dataGaps.push('Supplied observedLiquidationTimestampsMs contained no valid in-window timestamps.');
    }
  } else {
    dataGaps.push(LIQUIDATION_UNAVAILABLE_NOTICE);
  }

  if (cleanedTrades.sorted.length < 2) {
    dataGaps.push(
      `Insufficient trade timestamps (${cleanedTrades.sorted.length}) to evaluate Hawkes dynamics.`,
    );
    return {
      featureVersion: HAWKES_FEATURE_VERSION,
      deployToLiveTerminal: false,
      decision: 'REJECTED',
      status: 'INSUFFICIENT_DATA',
      mu: cfg.mu,
      alpha: cfg.alpha,
      beta: cfg.beta,
      branchingRatio,
      isStable,
      stabilityStatus,
      expectedStationaryRatePerSec,
      tradeCount: cleanedTrades.sorted.length,
      droppedInvalidTimestamps: cleanedTrades.dropped,
      windowStartMs: cfg.windowStartMs ?? (cleanedTrades.sorted[0] ?? null),
      windowEndMs: cfg.windowEndMs ?? (cleanedTrades.sorted[0] ?? null),
      windowDurationSec: 0,
      tapeSpeedWindowMs: cfg.tapeSpeedWindowMs,
      meanTapeSpeedPerMin: 0,
      peakTapeSpeedPerMin: 0,
      tapeSpeedBurstRatio: 0,
      meanIntensityPerSec: cfg.mu,
      peakIntensityPerSec: cfg.mu,
      meanIntensityPerMin: cfg.mu * 60,
      peakIntensityPerMin: cfg.mu * 60,
      medianIntensityPerMin: cfg.mu * 60,
      intensityBurstRatio: 0,
      intensityCappedCount: 0,
      interArrivalCv: null,
      burstClassification: 'INSUFFICIENT_DATA',
      hawkesLogLikelihood: null,
      poissonLogLikelihood: null,
      logLikelihoodGainVsPoisson: null,
      pointIntensities: [],
      liquidationStatus,
      liquidationIntensity,
      liquidationNotice,
      dataGaps,
      uncertaintyNotice: HAWKES_DEFAULT_UNCERTAINTY_NOTICE,
    };
  }

  const windowStartMs = cfg.windowStartMs ?? cleanedTrades.sorted[0];
  const windowEndMs =
    cfg.windowEndMs ??
    Math.max(cleanedTrades.sorted[cleanedTrades.sorted.length - 1], windowStartMs + 1);

  if (windowEndMs <= windowStartMs) {
    dataGaps.push('Degenerate zero-length observation window.');
    return {
      featureVersion: HAWKES_FEATURE_VERSION,
      deployToLiveTerminal: false,
      decision: 'REJECTED',
      status: 'INSUFFICIENT_DATA',
      mu: cfg.mu,
      alpha: cfg.alpha,
      beta: cfg.beta,
      branchingRatio,
      isStable,
      stabilityStatus,
      expectedStationaryRatePerSec,
      tradeCount: cleanedTrades.sorted.length,
      droppedInvalidTimestamps: cleanedTrades.dropped,
      windowStartMs,
      windowEndMs,
      windowDurationSec: 0,
      tapeSpeedWindowMs: cfg.tapeSpeedWindowMs,
      meanTapeSpeedPerMin: 0,
      peakTapeSpeedPerMin: 0,
      tapeSpeedBurstRatio: 0,
      meanIntensityPerSec: cfg.mu,
      peakIntensityPerSec: cfg.mu,
      meanIntensityPerMin: cfg.mu * 60,
      peakIntensityPerMin: cfg.mu * 60,
      medianIntensityPerMin: cfg.mu * 60,
      intensityBurstRatio: 0,
      intensityCappedCount: 0,
      interArrivalCv: null,
      burstClassification: 'INSUFFICIENT_DATA',
      hawkesLogLikelihood: null,
      poissonLogLikelihood: null,
      logLikelihoodGainVsPoisson: null,
      pointIntensities: [],
      liquidationStatus,
      liquidationIntensity,
      liquidationNotice,
      dataGaps,
      uncertaintyNotice: HAWKES_DEFAULT_UNCERTAINTY_NOTICE,
    };
  }

  const tradeEval = evaluateFeedSeries(
    cleanedTrades.sorted,
    windowStartMs,
    windowEndMs,
    cfg,
    isStable,
  );

  if (tradeEval.summary.cappedCount > 0) {
    dataGaps.push(
      `Capped ${tradeEval.summary.cappedCount} unstable intensity value(s) at ${cfg.maxIntensityCapPerSec}/sec.`,
    );
  }

  return {
    featureVersion: HAWKES_FEATURE_VERSION,
    deployToLiveTerminal: false,
    decision: isStable ? 'RESEARCH_ONLY_HOLD' : 'REJECTED',
    status: 'EVALUATED',
    mu: cfg.mu,
    alpha: cfg.alpha,
    beta: cfg.beta,
    branchingRatio,
    isStable,
    stabilityStatus,
    expectedStationaryRatePerSec,
    tradeCount: tradeEval.summary.eventCount,
    droppedInvalidTimestamps: cleanedTrades.dropped,
    windowStartMs,
    windowEndMs,
    windowDurationSec: tradeEval.summary.windowDurationSec,
    tapeSpeedWindowMs: cfg.tapeSpeedWindowMs,
    meanTapeSpeedPerMin: tradeEval.summary.meanTapeSpeedPerMin,
    peakTapeSpeedPerMin: tradeEval.summary.peakTapeSpeedPerMin,
    tapeSpeedBurstRatio: tradeEval.summary.tapeSpeedBurstRatio,
    meanIntensityPerSec: tradeEval.summary.meanIntensityPerSec,
    peakIntensityPerSec: tradeEval.summary.peakIntensityPerSec,
    meanIntensityPerMin: tradeEval.summary.meanIntensityPerMin,
    peakIntensityPerMin: tradeEval.summary.peakIntensityPerMin,
    medianIntensityPerMin: tradeEval.medianIntensityPerMin,
    intensityBurstRatio: tradeEval.summary.intensityBurstRatio,
    intensityCappedCount: tradeEval.summary.cappedCount,
    interArrivalCv: tradeEval.summary.interArrivalCv,
    burstClassification: tradeEval.summary.burstClassification,
    hawkesLogLikelihood: tradeEval.summary.hawkesLogLikelihood,
    poissonLogLikelihood: tradeEval.summary.poissonLogLikelihood,
    logLikelihoodGainVsPoisson: tradeEval.summary.logLikelihoodGainVsPoisson,
    pointIntensities: tradeEval.points,
    liquidationStatus,
    liquidationIntensity,
    liquidationNotice,
    dataGaps,
    uncertaintyNotice: HAWKES_DEFAULT_UNCERTAINTY_NOTICE,
  };
}
