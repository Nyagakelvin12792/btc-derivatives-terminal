export const HAR_RV_FEATURE_VERSION = 'G07-HAR-RV-v1' as const;

export const HAR_RV_DEFAULT_UNCERTAINTY_NOTICE =
  'Unvalidated offline research model (HAR-RV). Forecasts depend on historical realized volatility stationarity, complete causal windows, and matched implied-volatility horizons. Not cleared for live terminal deployment.';

const DAY_MS = 86_400_000;
const EPS = 1e-12;
const MIN_FORECAST_RV_FLOOR_PCT = 1e-4;

export type HarRvDecision = 'RESEARCH_ONLY_HOLD' | 'REJECTED';

export interface DailyRvObservation {
  readonly timestampMs: number;
  readonly rvPct: number | null;
}

export interface HarRvConfig {
  readonly horizonDays?: number;
  readonly weeklyWindowDays?: 5 | 7;
  readonly monthlyWindowDays?: 22 | 30;
  readonly expectedIntervalMs?: number;
  readonly intervalToleranceMs?: number;
  readonly ridgeLambda?: number;
  readonly minTrainSamples?: number;
  readonly trainFraction?: number;
  readonly forecastFloorPct?: number;
}

export interface HarRvCoefficients {
  readonly b0: number;
  readonly bD: number;
  readonly bW: number;
  readonly bM: number;
}

export interface HarRvDesignRow {
  readonly originIndex: number;
  readonly originTimestampMs: number;
  readonly targetEndIndex: number;
  readonly targetEndTimestampMs: number;
  readonly rvD: number;
  readonly rvW: number;
  readonly rvM: number;
  readonly targetRvPct: number;
}

export interface HarRvFitResult {
  readonly featureVersion: typeof HAR_RV_FEATURE_VERSION;
  readonly deployToLiveTerminal: false;
  readonly decision: HarRvDecision;
  readonly status: 'FIT_COMPLETE' | 'INSUFFICIENT_DATA';
  readonly dataGaps: readonly string[];
  readonly uncertaintyNotice: string;
  readonly horizonDays: number;
  readonly weeklyWindowDays: 5 | 7;
  readonly monthlyWindowDays: 22 | 30;
  readonly ridgeLambda: number;
  readonly sampleCount: number;
  readonly validRowCount: number;
  readonly missingIntervalCount: number;
  readonly skippedMissingFeatureCount: number;
  readonly skippedMissingTargetCount: number;
  readonly coefficients: HarRvCoefficients | null;
  readonly inSampleRmse: number | null;
  readonly inSampleQlike: number | null;
  readonly forecastNextRvPct: number | null;
  readonly forecastOriginTimestampMs: number | null;
  readonly forecastTargetEndTimestampMs: number | null;
}

export interface HarRvErrorMetrics {
  readonly forecastCount: number;
  readonly rmse: number | null;
  readonly qlike: number | null;
  readonly mae: number | null;
  readonly meanBias: number | null;
  readonly flooredCount: number;
}

export interface HarRvOosPrediction {
  readonly originTimestampMs: number;
  readonly targetEndTimestampMs: number;
  readonly actualRvPct: number;
  readonly harRvForecastPct: number;
  readonly persistenceForecastPct: number;
}

export interface HarRvOutOfSampleEvaluation {
  readonly featureVersion: typeof HAR_RV_FEATURE_VERSION;
  readonly deployToLiveTerminal: false;
  readonly decision: HarRvDecision;
  readonly status: 'EVALUATED' | 'INSUFFICIENT_DATA';
  readonly dataGaps: readonly string[];
  readonly uncertaintyNotice: string;
  readonly horizonDays: number;
  readonly weeklyWindowDays: 5 | 7;
  readonly monthlyWindowDays: 22 | 30;
  readonly trainRowCount: number;
  readonly testRowCount: number;
  readonly purgedTrainCount: number;
  readonly missingIntervalCount: number;
  readonly skippedMissingFeatureCount: number;
  readonly skippedMissingTargetCount: number;
  readonly coefficients: HarRvCoefficients | null;
  readonly harRv: HarRvErrorMetrics;
  readonly persistence: HarRvErrorMetrics;
  readonly rmseDeltaVsPersistence: number | null;
  readonly qlikeDeltaVsPersistence: number | null;
  readonly rmseImprovementPct: number | null;
  readonly qlikeImprovementPct: number | null;
  readonly beatsPersistenceOnRmse: boolean;
  readonly beatsPersistenceOnQlike: boolean;
  readonly beatsPersistence: boolean;
  readonly predictions: readonly HarRvOosPrediction[];
}

export interface HarRvIvComparisonResult {
  readonly featureVersion: typeof HAR_RV_FEATURE_VERSION;
  readonly deployToLiveTerminal: false;
  readonly decision: HarRvDecision;
  readonly status: 'MATCHED' | 'HORIZON_MISMATCH' | 'INVALID_INPUT';
  readonly horizonDays: number | null;
  readonly ivHorizonDays: number | null;
  readonly horizonMatched: boolean;
  readonly forecastRvPct: number | null;
  readonly matchedIvPct: number | null;
  readonly vrpSpreadPct: number | null;
  readonly vrpVarianceSpread: number | null;
  readonly vrpRatio: number | null;
  readonly ivRegime: 'IV_RICH' | 'IV_CHEAP' | 'FAIR_VALUE' | 'UNAVAILABLE';
  readonly dataGaps: readonly string[];
  readonly uncertaintyNotice: string;
}

interface NormalizedHarRvConfig {
  readonly horizonDays: number;
  readonly weeklyWindowDays: 5 | 7;
  readonly monthlyWindowDays: 22 | 30;
  readonly expectedIntervalMs: number;
  readonly intervalToleranceMs: number;
  readonly ridgeLambda: number;
  readonly minTrainSamples: number;
  readonly trainFraction: number;
  readonly forecastFloorPct: number;
}

function normalizeConfig(config: HarRvConfig = {}): NormalizedHarRvConfig {
  const horizonDays = config.horizonDays ?? 1;
  const weeklyWindowDays = config.weeklyWindowDays ?? 7;
  const monthlyWindowDays = config.monthlyWindowDays ?? 30;
  const expectedIntervalMs = config.expectedIntervalMs ?? DAY_MS;
  const intervalToleranceMs = config.intervalToleranceMs ?? 60_000;
  const ridgeLambda = config.ridgeLambda ?? 1e-6;
  const minTrainSamples = config.minTrainSamples ?? 20;
  const trainFraction = config.trainFraction ?? 0.7;
  const forecastFloorPct = config.forecastFloorPct ?? MIN_FORECAST_RV_FLOOR_PCT;

  if (!Number.isInteger(horizonDays) || horizonDays < 1) {
    throw new Error('horizonDays must be a positive integer.');
  }
  if (weeklyWindowDays !== 5 && weeklyWindowDays !== 7) {
    throw new Error('weeklyWindowDays must be 5 or 7.');
  }
  if (monthlyWindowDays !== 22 && monthlyWindowDays !== 30) {
    throw new Error('monthlyWindowDays must be 22 or 30.');
  }
  if (!Number.isFinite(expectedIntervalMs) || expectedIntervalMs <= 0) {
    throw new Error('expectedIntervalMs must be a finite positive number.');
  }
  if (!Number.isFinite(intervalToleranceMs) || intervalToleranceMs < 0) {
    throw new Error('intervalToleranceMs must be a finite non-negative number.');
  }
  if (!Number.isFinite(ridgeLambda) || ridgeLambda < 0) {
    throw new Error('ridgeLambda must be a finite non-negative number.');
  }
  if (!Number.isInteger(minTrainSamples) || minTrainSamples < 5) {
    throw new Error('minTrainSamples must be an integer >= 5.');
  }
  if (!Number.isFinite(trainFraction) || trainFraction <= 0 || trainFraction >= 1) {
    throw new Error('trainFraction must be strictly between 0 and 1.');
  }
  if (!Number.isFinite(forecastFloorPct) || forecastFloorPct <= 0) {
    throw new Error('forecastFloorPct must be a finite positive number.');
  }

  return {
    horizonDays,
    weeklyWindowDays,
    monthlyWindowDays,
    expectedIntervalMs,
    intervalToleranceMs,
    ridgeLambda,
    minTrainSamples,
    trainFraction,
    forecastFloorPct,
  };
}

interface RegularGrid {
  readonly slots: readonly (number | null)[];
  readonly timestampsMs: readonly number[];
  readonly missingIntervalCount: number;
  readonly gaps: readonly string[];
}

function buildCausalGrid(
  dailyRvSeries: readonly DailyRvObservation[],
  expectedIntervalMs: number,
  intervalToleranceMs: number,
): RegularGrid {
  if (dailyRvSeries.length === 0) {
    return {
      slots: [],
      timestampsMs: [],
      missingIntervalCount: 0,
      gaps: ['Empty daily RV input series.'],
    };
  }

  const sorted = [...dailyRvSeries].sort((a, b) => a.timestampMs - b.timestampMs);
  for (const point of sorted) {
    if (!Number.isFinite(point.timestampMs)) {
      throw new Error('All RV observations must have finite timestampMs.');
    }
  }

  const gaps: string[] = [];
  const t0 = sorted[0].timestampMs;
  let maxIndex = 0;
  const bySlot = new Map<number, number | null>();
  let irregularCount = 0;
  let duplicateCount = 0;

  for (const point of sorted) {
    const rawOffset = (point.timestampMs - t0) / expectedIntervalMs;
    const slotIndex = Math.round(rawOffset);
    const deviationMs = Math.abs(point.timestampMs - (t0 + slotIndex * expectedIntervalMs));

    if (deviationMs > intervalToleranceMs) {
      irregularCount += 1;
      continue;
    }

    if (bySlot.has(slotIndex)) {
      duplicateCount += 1;
      bySlot.set(slotIndex, null);
      continue;
    }

    const validRv =
      point.rvPct !== null && Number.isFinite(point.rvPct) && point.rvPct > 0
        ? point.rvPct
        : null;
    bySlot.set(slotIndex, validRv);
    if (slotIndex > maxIndex) {
      maxIndex = slotIndex;
    }
  }

  if (irregularCount > 0) {
    gaps.push(
      `Excluded ${irregularCount} observation(s) falling outside expected interval tolerance.`,
    );
  }
  if (duplicateCount > 0) {
    gaps.push(
      `Marked ${duplicateCount} duplicate interval slot(s) as missing to prevent ambiguous alignment.`,
    );
  }

  const slots: (number | null)[] = [];
  const timestampsMs: number[] = [];
  let missingIntervalCount = 0;

  for (let i = 0; i <= maxIndex; i += 1) {
    timestampsMs.push(t0 + i * expectedIntervalMs);
    const value = bySlot.get(i) ?? null;
    slots.push(value);
    if (value === null) {
      missingIntervalCount += 1;
    }
  }

  if (missingIntervalCount > 0) {
    gaps.push(
      `Detected ${missingIntervalCount} missing or non-positive RV interval(s); affected windows are excluded without imputation.`,
    );
  }

  return {
    slots,
    timestampsMs,
    missingIntervalCount,
    gaps,
  };
}

function causalWindowMean(
  slots: readonly (number | null)[],
  endIndex: number,
  windowLength: number,
): number | null {
  const startIndex = endIndex - windowLength + 1;
  if (startIndex < 0 || endIndex >= slots.length) {
    return null;
  }
  let sum = 0;
  for (let i = startIndex; i <= endIndex; i += 1) {
    const val = slots[i];
    if (val === null) {
      return null;
    }
    sum += val;
  }
  return sum / windowLength;
}

function forwardHorizonMean(
  slots: readonly (number | null)[],
  originIndex: number,
  horizonDays: number,
): number | null {
  const startIndex = originIndex + 1;
  const endIndex = originIndex + horizonDays;
  if (endIndex >= slots.length) {
    return null;
  }
  let sum = 0;
  for (let i = startIndex; i <= endIndex; i += 1) {
    const val = slots[i];
    if (val === null) {
      return null;
    }
    sum += val;
  }
  return sum / horizonDays;
}

function buildDesignMatrix(
  grid: RegularGrid,
  cfg: NormalizedHarRvConfig,
): {
  readonly rows: readonly HarRvDesignRow[];
  readonly skippedMissingFeatureCount: number;
  readonly skippedMissingTargetCount: number;
  readonly latestCausalFeatures: {
    readonly originTimestampMs: number;
    readonly targetEndTimestampMs: number;
    readonly rvD: number;
    readonly rvW: number;
    readonly rvM: number;
  } | null;
} {
  const rows: HarRvDesignRow[] = [];
  let skippedMissingFeatureCount = 0;
  let skippedMissingTargetCount = 0;
  let latestCausalFeatures: {
    readonly originTimestampMs: number;
    readonly targetEndTimestampMs: number;
    readonly rvD: number;
    readonly rvW: number;
    readonly rvM: number;
  } | null = null;

  const firstOrigin = cfg.monthlyWindowDays - 1;
  for (let t = firstOrigin; t < grid.slots.length; t += 1) {
    const rvD = grid.slots[t];
    const rvW = causalWindowMean(grid.slots, t, cfg.weeklyWindowDays);
    const rvM = causalWindowMean(grid.slots, t, cfg.monthlyWindowDays);

    if (rvD === null || rvW === null || rvM === null) {
      skippedMissingFeatureCount += 1;
      continue;
    }

    latestCausalFeatures = {
      originTimestampMs: grid.timestampsMs[t],
      targetEndTimestampMs: grid.timestampsMs[t] + cfg.horizonDays * cfg.expectedIntervalMs,
      rvD,
      rvW,
      rvM,
    };

    const targetEndIndex = t + cfg.horizonDays;
    if (targetEndIndex >= grid.slots.length) {
      continue;
    }

    const targetRvPct = forwardHorizonMean(grid.slots, t, cfg.horizonDays);
    if (targetRvPct === null) {
      skippedMissingTargetCount += 1;
      continue;
    }

    rows.push({
      originIndex: t,
      originTimestampMs: grid.timestampsMs[t],
      targetEndIndex,
      targetEndTimestampMs: grid.timestampsMs[targetEndIndex],
      rvD,
      rvW,
      rvM,
      targetRvPct,
    });
  }

  return {
    rows,
    skippedMissingFeatureCount,
    skippedMissingTargetCount,
    latestCausalFeatures,
  };
}

function solveLinearSystem(matrix: number[][], rhs: number[]): number[] | null {
  const n = rhs.length;
  const a = matrix.map((row) => [...row]);
  const b = [...rhs];

  for (let col = 0; col < n; col += 1) {
    let pivotRow = col;
    let pivotAbs = Math.abs(a[col][col]);
    for (let row = col + 1; row < n; row += 1) {
      const candidate = Math.abs(a[row][col]);
      if (candidate > pivotAbs) {
        pivotAbs = candidate;
        pivotRow = row;
      }
    }

    if (pivotAbs < EPS) {
      return null;
    }

    if (pivotRow !== col) {
      const tmpRow = a[col];
      a[col] = a[pivotRow];
      a[pivotRow] = tmpRow;
      const tmpVal = b[col];
      b[col] = b[pivotRow];
      b[pivotRow] = tmpVal;
    }

    const pivot = a[col][col];
    for (let row = col + 1; row < n; row += 1) {
      const factor = a[row][col] / pivot;
      for (let j = col; j < n; j += 1) {
        a[row][j] -= factor * a[col][j];
      }
      b[row] -= factor * b[col];
    }
  }

  const solution = new Array<number>(n).fill(0);
  for (let row = n - 1; row >= 0; row -= 1) {
    let sum = b[row];
    for (let col = row + 1; col < n; col += 1) {
      sum -= a[row][col] * solution[col];
    }
    const diag = a[row][row];
    if (Math.abs(diag) < EPS) {
      return null;
    }
    solution[row] = sum / diag;
  }

  return solution.every((v) => Number.isFinite(v)) ? solution : null;
}

function fitRidgeOls(
  rows: readonly HarRvDesignRow[],
  ridgeLambda: number,
): HarRvCoefficients | null {
  if (rows.length < 4) {
    return null;
  }

  const xtx: number[][] = [
    [0, 0, 0, 0],
    [0, 0, 0, 0],
    [0, 0, 0, 0],
    [0, 0, 0, 0],
  ];
  const xty: number[] = [0, 0, 0, 0];

  for (const row of rows) {
    const x = [1, row.rvD, row.rvW, row.rvM];
    const y = row.targetRvPct;
    for (let i = 0; i < 4; i += 1) {
      xty[i] += x[i] * y;
      for (let j = 0; j < 4; j += 1) {
        xtx[i][j] += x[i] * x[j];
      }
    }
  }

  // Do not penalize intercept (index 0).
  for (let i = 1; i < 4; i += 1) {
    xtx[i][i] += ridgeLambda;
  }

  const beta = solveLinearSystem(xtx, xty);
  if (!beta) {
    return null;
  }

  return {
    b0: beta[0],
    bD: beta[1],
    bW: beta[2],
    bM: beta[3],
  };
}

/**
 * Pure prediction helper for a fitted Corsi HAR-RV model.
 */
export function predictHarRv(
  coefficients: HarRvCoefficients,
  rvD: number,
  rvW: number,
  rvM: number,
): number | null {
  if (!Number.isFinite(rvD) || !Number.isFinite(rvW) || !Number.isFinite(rvM)) {
    return null;
  }
  const prediction =
    coefficients.b0 +
    coefficients.bD * rvD +
    coefficients.bW * rvW +
    coefficients.bM * rvM;
  return Number.isFinite(prediction) ? prediction : null;
}

/**
 * Computes RMSE (in RV% units) and Patton QLIKE (in variance units, (rvPct/100)^2).
 * Forecasts below `forecastFloorPct` are floored strictly for QLIKE stability and counted.
 */
function computeErrorMetrics(
  actualsPct: readonly number[],
  rawForecastsPct: readonly number[],
  forecastFloorPct: number,
): HarRvErrorMetrics {
  const n = actualsPct.length;
  if (n === 0 || rawForecastsPct.length !== n) {
    return {
      forecastCount: 0,
      rmse: null,
      qlike: null,
      mae: null,
      meanBias: null,
      flooredCount: 0,
    };
  }

  let sqErrSum = 0;
  let absErrSum = 0;
  let biasSum = 0;
  let qlikeSum = 0;
  let flooredCount = 0;

  for (let i = 0; i < n; i += 1) {
    const actual = actualsPct[i];
    const rawForecast = rawForecastsPct[i];
    const err = rawForecast - actual;
    sqErrSum += err * err;
    absErrSum += Math.abs(err);
    biasSum += err;

    const safeForecast =
      rawForecast < forecastFloorPct ? ((flooredCount += 1), forecastFloorPct) : rawForecast;
    const actualVar = (actual / 100) * (actual / 100);
    const forecastVar = (safeForecast / 100) * (safeForecast / 100);
    const ratio = actualVar / forecastVar;
    qlikeSum += ratio - Math.log(ratio) - 1;
  }

  return {
    forecastCount: n,
    rmse: Math.sqrt(sqErrSum / n),
    qlike: qlikeSum / n,
    mae: absErrSum / n,
    meanBias: biasSum / n,
    flooredCount,
  };
}

/**
 * Fits a strictly causal Corsi HAR-RV model:
 * RV_{t+h} = b0 + b_d * RV_d + b_w * RV_w + b_m * RV_m
 */
export function fitHarRvModel(
  dailyRvSeries: readonly DailyRvObservation[],
  config: HarRvConfig = {},
): HarRvFitResult {
  const cfg = normalizeConfig(config);
  const grid = buildCausalGrid(dailyRvSeries, cfg.expectedIntervalMs, cfg.intervalToleranceMs);
  const design = buildDesignMatrix(grid, cfg);
  const dataGaps = [...grid.gaps];

  if (design.rows.length < cfg.minTrainSamples) {
    dataGaps.push(
      `Insufficient complete HAR-RV rows: ${design.rows.length} available, ${cfg.minTrainSamples} required.`,
    );
    return {
      featureVersion: HAR_RV_FEATURE_VERSION,
      deployToLiveTerminal: false,
      decision: 'REJECTED',
      status: 'INSUFFICIENT_DATA',
      dataGaps,
      uncertaintyNotice: HAR_RV_DEFAULT_UNCERTAINTY_NOTICE,
      horizonDays: cfg.horizonDays,
      weeklyWindowDays: cfg.weeklyWindowDays,
      monthlyWindowDays: cfg.monthlyWindowDays,
      ridgeLambda: cfg.ridgeLambda,
      sampleCount: dailyRvSeries.length,
      validRowCount: design.rows.length,
      missingIntervalCount: grid.missingIntervalCount,
      skippedMissingFeatureCount: design.skippedMissingFeatureCount,
      skippedMissingTargetCount: design.skippedMissingTargetCount,
      coefficients: null,
      inSampleRmse: null,
      inSampleQlike: null,
      forecastNextRvPct: null,
      forecastOriginTimestampMs: null,
      forecastTargetEndTimestampMs: null,
    };
  }

  const coefficients = fitRidgeOls(design.rows, cfg.ridgeLambda);
  if (!coefficients) {
    dataGaps.push('Normal equations are singular or ill-conditioned; HAR-RV fit failed.');
    return {
      featureVersion: HAR_RV_FEATURE_VERSION,
      deployToLiveTerminal: false,
      decision: 'REJECTED',
      status: 'INSUFFICIENT_DATA',
      dataGaps,
      uncertaintyNotice: HAR_RV_DEFAULT_UNCERTAINTY_NOTICE,
      horizonDays: cfg.horizonDays,
      weeklyWindowDays: cfg.weeklyWindowDays,
      monthlyWindowDays: cfg.monthlyWindowDays,
      ridgeLambda: cfg.ridgeLambda,
      sampleCount: dailyRvSeries.length,
      validRowCount: design.rows.length,
      missingIntervalCount: grid.missingIntervalCount,
      skippedMissingFeatureCount: design.skippedMissingFeatureCount,
      skippedMissingTargetCount: design.skippedMissingTargetCount,
      coefficients: null,
      inSampleRmse: null,
      inSampleQlike: null,
      forecastNextRvPct: null,
      forecastOriginTimestampMs: null,
      forecastTargetEndTimestampMs: null,
    };
  }

  const actuals = design.rows.map((r) => r.targetRvPct);
  const preds = design.rows.map(
    (r) => predictHarRv(coefficients, r.rvD, r.rvW, r.rvM) ?? Number.NaN,
  );
  const inSample = computeErrorMetrics(actuals, preds, cfg.forecastFloorPct);
  if (inSample.flooredCount > 0) {
    dataGaps.push(
      `Floored ${inSample.flooredCount} in-sample forecast(s) at ${cfg.forecastFloorPct}% for QLIKE stability.`,
    );
  }

  let forecastNextRvPct: number | null = null;
  let forecastOriginTimestampMs: number | null = null;
  let forecastTargetEndTimestampMs: number | null = null;
  if (design.latestCausalFeatures) {
    const rawNext = predictHarRv(
      coefficients,
      design.latestCausalFeatures.rvD,
      design.latestCausalFeatures.rvW,
      design.latestCausalFeatures.rvM,
    );
    if (rawNext !== null) {
      forecastNextRvPct = rawNext;
      forecastOriginTimestampMs = design.latestCausalFeatures.originTimestampMs;
      forecastTargetEndTimestampMs = design.latestCausalFeatures.targetEndTimestampMs;
    }
  } else {
    dataGaps.push('Latest causal trailing window is incomplete; next-horizon forecast is null.');
  }

  return {
    featureVersion: HAR_RV_FEATURE_VERSION,
    deployToLiveTerminal: false,
    decision: 'RESEARCH_ONLY_HOLD',
    status: 'FIT_COMPLETE',
    dataGaps,
    uncertaintyNotice: HAR_RV_DEFAULT_UNCERTAINTY_NOTICE,
    horizonDays: cfg.horizonDays,
    weeklyWindowDays: cfg.weeklyWindowDays,
    monthlyWindowDays: cfg.monthlyWindowDays,
    ridgeLambda: cfg.ridgeLambda,
    sampleCount: dailyRvSeries.length,
    validRowCount: design.rows.length,
    missingIntervalCount: grid.missingIntervalCount,
    skippedMissingFeatureCount: design.skippedMissingFeatureCount,
    skippedMissingTargetCount: design.skippedMissingTargetCount,
    coefficients,
    inSampleRmse: inSample.rmse,
    inSampleQlike: inSample.qlike,
    forecastNextRvPct,
    forecastOriginTimestampMs,
    forecastTargetEndTimestampMs,
  };
}

/**
 * Evaluates HAR-RV strictly out-of-sample against a simple persistence baseline (RV_{t+h} = RV_t).
 * Uses chronological splitting with purging so no training target overlaps any test origin.
 */
export function evaluateHarRvOutOfSample(
  dailyRvSeries: readonly DailyRvObservation[],
  config: HarRvConfig = {},
): HarRvOutOfSampleEvaluation {
  const cfg = normalizeConfig(config);
  const grid = buildCausalGrid(dailyRvSeries, cfg.expectedIntervalMs, cfg.intervalToleranceMs);
  const design = buildDesignMatrix(grid, cfg);
  const dataGaps = [...grid.gaps];

  const splitIdx = Math.floor(design.rows.length * cfg.trainFraction);
  const testRows = design.rows.slice(splitIdx);
  const rawTrainRows = design.rows.slice(0, splitIdx);
  const testStartOriginIdx = testRows.length > 0 ? testRows[0].originIndex : Number.POSITIVE_INFINITY;

  // Strictly purge any train row whose forward target window reaches or crosses the test origin.
  const trainRows = rawTrainRows.filter((row) => row.targetEndIndex < testStartOriginIdx);
  const purgedTrainCount = rawTrainRows.length - trainRows.length;

  const emptyMetrics: HarRvErrorMetrics = {
    forecastCount: 0,
    rmse: null,
    qlike: null,
    mae: null,
    meanBias: null,
    flooredCount: 0,
  };

  if (trainRows.length < cfg.minTrainSamples || testRows.length < 5) {
    dataGaps.push(
      `Insufficient out-of-sample split: train=${trainRows.length} (min ${cfg.minTrainSamples}), test=${testRows.length} (min 5).`,
    );
    return {
      featureVersion: HAR_RV_FEATURE_VERSION,
      deployToLiveTerminal: false,
      decision: 'REJECTED',
      status: 'INSUFFICIENT_DATA',
      dataGaps,
      uncertaintyNotice: HAR_RV_DEFAULT_UNCERTAINTY_NOTICE,
      horizonDays: cfg.horizonDays,
      weeklyWindowDays: cfg.weeklyWindowDays,
      monthlyWindowDays: cfg.monthlyWindowDays,
      trainRowCount: trainRows.length,
      testRowCount: testRows.length,
      purgedTrainCount,
      missingIntervalCount: grid.missingIntervalCount,
      skippedMissingFeatureCount: design.skippedMissingFeatureCount,
      skippedMissingTargetCount: design.skippedMissingTargetCount,
      coefficients: null,
      harRv: emptyMetrics,
      persistence: emptyMetrics,
      rmseDeltaVsPersistence: null,
      qlikeDeltaVsPersistence: null,
      rmseImprovementPct: null,
      qlikeImprovementPct: null,
      beatsPersistenceOnRmse: false,
      beatsPersistenceOnQlike: false,
      beatsPersistence: false,
      predictions: [],
    };
  }

  const coefficients = fitRidgeOls(trainRows, cfg.ridgeLambda);
  if (!coefficients) {
    dataGaps.push('Training normal equations are singular or ill-conditioned.');
    return {
      featureVersion: HAR_RV_FEATURE_VERSION,
      deployToLiveTerminal: false,
      decision: 'REJECTED',
      status: 'INSUFFICIENT_DATA',
      dataGaps,
      uncertaintyNotice: HAR_RV_DEFAULT_UNCERTAINTY_NOTICE,
      horizonDays: cfg.horizonDays,
      weeklyWindowDays: cfg.weeklyWindowDays,
      monthlyWindowDays: cfg.monthlyWindowDays,
      trainRowCount: trainRows.length,
      testRowCount: testRows.length,
      purgedTrainCount,
      missingIntervalCount: grid.missingIntervalCount,
      skippedMissingFeatureCount: design.skippedMissingFeatureCount,
      skippedMissingTargetCount: design.skippedMissingTargetCount,
      coefficients: null,
      harRv: emptyMetrics,
      persistence: emptyMetrics,
      rmseDeltaVsPersistence: null,
      qlikeDeltaVsPersistence: null,
      rmseImprovementPct: null,
      qlikeImprovementPct: null,
      beatsPersistenceOnRmse: false,
      beatsPersistenceOnQlike: false,
      beatsPersistence: false,
      predictions: [],
    };
  }

  const actuals: number[] = [];
  const harPreds: number[] = [];
  const persistencePreds: number[] = [];
  const predictions: HarRvOosPrediction[] = [];

  for (const row of testRows) {
    const harPred = predictHarRv(coefficients, row.rvD, row.rvW, row.rvM);
    if (harPred === null) {
      continue;
    }
    const persistencePred = row.rvD;
    actuals.push(row.targetRvPct);
    harPreds.push(harPred);
    persistencePreds.push(persistencePred);
    predictions.push({
      originTimestampMs: row.originTimestampMs,
      targetEndTimestampMs: row.targetEndTimestampMs,
      actualRvPct: row.targetRvPct,
      harRvForecastPct: harPred,
      persistenceForecastPct: persistencePred,
    });
  }

  const harRvMetrics = computeErrorMetrics(actuals, harPreds, cfg.forecastFloorPct);
  const persistenceMetrics = computeErrorMetrics(actuals, persistencePreds, cfg.forecastFloorPct);

  if (harRvMetrics.flooredCount > 0) {
    dataGaps.push(
      `Floored ${harRvMetrics.flooredCount} out-of-sample HAR-RV forecast(s) at ${cfg.forecastFloorPct}% for QLIKE stability.`,
    );
  }

  const rmseDelta =
    harRvMetrics.rmse !== null && persistenceMetrics.rmse !== null
      ? harRvMetrics.rmse - persistenceMetrics.rmse
      : null;
  const qlikeDelta =
    harRvMetrics.qlike !== null && persistenceMetrics.qlike !== null
      ? harRvMetrics.qlike - persistenceMetrics.qlike
      : null;

  const rmseImprovementPct =
    rmseDelta !== null && persistenceMetrics.rmse !== null && persistenceMetrics.rmse > EPS
      ? ((-rmseDelta) / persistenceMetrics.rmse) * 100
      : null;
  const qlikeImprovementPct =
    qlikeDelta !== null && persistenceMetrics.qlike !== null && persistenceMetrics.qlike > EPS
      ? ((-qlikeDelta) / persistenceMetrics.qlike) * 100
      : null;

  const beatsPersistenceOnRmse = rmseDelta !== null && rmseDelta < 0;
  const beatsPersistenceOnQlike = qlikeDelta !== null && qlikeDelta < 0;
  const beatsPersistence = beatsPersistenceOnRmse && beatsPersistenceOnQlike;

  if (!beatsPersistence) {
    dataGaps.push(
      'HAR-RV did not outperform the persistence baseline on both RMSE and QLIKE out-of-sample.',
    );
  }

  return {
    featureVersion: HAR_RV_FEATURE_VERSION,
    deployToLiveTerminal: false,
    decision: beatsPersistence ? 'RESEARCH_ONLY_HOLD' : 'REJECTED',
    status: 'EVALUATED',
    dataGaps,
    uncertaintyNotice: HAR_RV_DEFAULT_UNCERTAINTY_NOTICE,
    horizonDays: cfg.horizonDays,
    weeklyWindowDays: cfg.weeklyWindowDays,
    monthlyWindowDays: cfg.monthlyWindowDays,
    trainRowCount: trainRows.length,
    testRowCount: predictions.length,
    purgedTrainCount,
    missingIntervalCount: grid.missingIntervalCount,
    skippedMissingFeatureCount: design.skippedMissingFeatureCount,
    skippedMissingTargetCount: design.skippedMissingTargetCount,
    coefficients,
    harRv: harRvMetrics,
    persistence: persistenceMetrics,
    rmseDeltaVsPersistence: rmseDelta,
    qlikeDeltaVsPersistence: qlikeDelta,
    rmseImprovementPct,
    qlikeImprovementPct,
    beatsPersistenceOnRmse,
    beatsPersistenceOnQlike,
    beatsPersistence,
    predictions,
  };
}

/**
 * Compares a HAR-RV forecast against a horizon-matched implied volatility quote.
 * Fails closed when horizons mismatch or inputs are missing/non-positive.
 */
export function compareHarRvWithMatchedIv(
  forecastRvPct: number | null,
  matchedIvPct: number | null,
  horizonDays: number,
  ivHorizonDays: number = horizonDays,
): HarRvIvComparisonResult {
  const dataGaps: string[] = [];

  if (!Number.isInteger(horizonDays) || horizonDays < 1) {
    return {
      featureVersion: HAR_RV_FEATURE_VERSION,
      deployToLiveTerminal: false,
      decision: 'REJECTED',
      status: 'INVALID_INPUT',
      horizonDays: Number.isFinite(horizonDays) ? horizonDays : null,
      ivHorizonDays: Number.isFinite(ivHorizonDays) ? ivHorizonDays : null,
      horizonMatched: false,
      forecastRvPct: null,
      matchedIvPct: null,
      vrpSpreadPct: null,
      vrpVarianceSpread: null,
      vrpRatio: null,
      ivRegime: 'UNAVAILABLE',
      dataGaps: ['horizonDays must be a positive integer.'],
      uncertaintyNotice: HAR_RV_DEFAULT_UNCERTAINTY_NOTICE,
    };
  }

  if (!Number.isInteger(ivHorizonDays) || ivHorizonDays < 1 || ivHorizonDays !== horizonDays) {
    dataGaps.push(
      `Horizon mismatch: HAR-RV forecast is ${horizonDays}d while IV quote is ${ivHorizonDays}d.`,
    );
    return {
      featureVersion: HAR_RV_FEATURE_VERSION,
      deployToLiveTerminal: false,
      decision: 'REJECTED',
      status: 'HORIZON_MISMATCH',
      horizonDays,
      ivHorizonDays: Number.isFinite(ivHorizonDays) ? ivHorizonDays : null,
      horizonMatched: false,
      forecastRvPct:
        forecastRvPct !== null && Number.isFinite(forecastRvPct) && forecastRvPct > 0
          ? forecastRvPct
          : null,
      matchedIvPct:
        matchedIvPct !== null && Number.isFinite(matchedIvPct) && matchedIvPct > 0
          ? matchedIvPct
          : null,
      vrpSpreadPct: null,
      vrpVarianceSpread: null,
      vrpRatio: null,
      ivRegime: 'UNAVAILABLE',
      dataGaps,
      uncertaintyNotice: HAR_RV_DEFAULT_UNCERTAINTY_NOTICE,
    };
  }

  if (
    forecastRvPct === null ||
    !Number.isFinite(forecastRvPct) ||
    forecastRvPct <= 0 ||
    matchedIvPct === null ||
    !Number.isFinite(matchedIvPct) ||
    matchedIvPct <= 0
  ) {
    dataGaps.push('Both forecastRvPct and matchedIvPct must be finite positive percentages.');
    return {
      featureVersion: HAR_RV_FEATURE_VERSION,
      deployToLiveTerminal: false,
      decision: 'REJECTED',
      status: 'INVALID_INPUT',
      horizonDays,
      ivHorizonDays,
      horizonMatched: true,
      forecastRvPct:
        forecastRvPct !== null && Number.isFinite(forecastRvPct) && forecastRvPct > 0
          ? forecastRvPct
          : null,
      matchedIvPct:
        matchedIvPct !== null && Number.isFinite(matchedIvPct) && matchedIvPct > 0
          ? matchedIvPct
          : null,
      vrpSpreadPct: null,
      vrpVarianceSpread: null,
      vrpRatio: null,
      ivRegime: 'UNAVAILABLE',
      dataGaps,
      uncertaintyNotice: HAR_RV_DEFAULT_UNCERTAINTY_NOTICE,
    };
  }

  const vrpSpreadPct = matchedIvPct - forecastRvPct;
  const ivVar = (matchedIvPct / 100) * (matchedIvPct / 100);
  const rvVar = (forecastRvPct / 100) * (forecastRvPct / 100);
  const vrpVarianceSpread = ivVar - rvVar;
  const vrpRatio = matchedIvPct / forecastRvPct;

  const ivRegime =
    vrpSpreadPct > 1e-6 ? 'IV_RICH' : vrpSpreadPct < -1e-6 ? 'IV_CHEAP' : 'FAIR_VALUE';

  return {
    featureVersion: HAR_RV_FEATURE_VERSION,
    deployToLiveTerminal: false,
    decision: 'RESEARCH_ONLY_HOLD',
    status: 'MATCHED',
    horizonDays,
    ivHorizonDays,
    horizonMatched: true,
    forecastRvPct,
    matchedIvPct,
    vrpSpreadPct,
    vrpVarianceSpread,
    vrpRatio,
    ivRegime,
    dataGaps,
    uncertaintyNotice: HAR_RV_DEFAULT_UNCERTAINTY_NOTICE,
  };
}
