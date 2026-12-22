export const TREE_VS_LOGISTIC_FEATURE_VERSION = 'G08-TREE-VS-LOGISTIC-v1' as const;

export const TREE_VS_LOGISTIC_DEFAULT_UNCERTAINTY_NOTICE =
  'Unvalidated offline model comparison (boosted decision stumps vs L2 logistic regression). Occam selection favors the simpler linear model unless trees improve both calibration and net after-cost expectancy across a majority of chronological folds. Not cleared for live deployment.';

const EPS = 1e-12;

export type SelectedModelId = 'LOGISTIC' | 'BOOSTED_STUMPS';

export type TreeVsLogisticDecision =
  | 'REJECTED_COMPLEXITY_NOT_JUSTIFIED'
  | 'RESEARCH_ONLY_HOLD'
  | 'REJECTED';

export interface BinaryResearchSample {
  readonly id: string;
  readonly timestampMs: number;
  readonly labelEndMs?: number;
  readonly label: 0 | 1;
  readonly grossReturnBps: number;
  readonly features: Readonly<Record<string, number>>;
}

export interface TreeVsLogisticConfig {
  readonly foldCount?: number;
  readonly minTrainSamples?: number;
  readonly embargoMs?: number;
  readonly l2Lambda?: number;
  readonly logisticMaxIterations?: number;
  readonly boostingRounds?: number;
  readonly boostingLearningRate?: number;
  readonly treeL2Lambda?: number;
  readonly maxCandidateThresholds?: number;
  readonly decisionThreshold?: number;
  readonly roundTripCostBps?: number;
  readonly complexityPenaltyBpsPerParam?: number;
  readonly minCalibrationImprovement?: number;
  readonly minExpectancyImprovementBps?: number;
  readonly runAblations?: boolean;
}

export interface ModelFoldMetrics {
  readonly sampleCount: number;
  readonly tradeCount: number;
  readonly tradeRate: number;
  readonly brierScore: number;
  readonly logLoss: number;
  readonly grossExpectancyBps: number;
  readonly netExpectancyBps: number;
  readonly perTradeNetBps: number | null;
  readonly effectiveParams: number;
  readonly complexityPenaltyBps: number;
  readonly penalizedNetExpectancyBps: number;
}

export interface FoldComparisonReport {
  readonly foldIndex: number;
  readonly trainCount: number;
  readonly purgedCount: number;
  readonly evalCount: number;
  readonly trainEndMs: number;
  readonly evalStartMs: number;
  readonly evalEndMs: number;
  readonly logistic: ModelFoldMetrics;
  readonly boostedStumps: ModelFoldMetrics;
  readonly brierDeltaTreeMinusLogistic: number;
  readonly netExpectancyDeltaTreeMinusLogisticBps: number;
  readonly penalizedExpectancyDeltaBps: number;
  readonly treeWinsCalibration: boolean;
  readonly treeWinsExpectancy: boolean;
  readonly treeWinsFold: boolean;
}

export interface FeatureAblationDelta {
  readonly ablatedFeature: string;
  readonly remainingFeatureCount: number;
  readonly logisticBrierDelta: number;
  readonly boostedStumpsBrierDelta: number;
  readonly logisticNetExpectancyDeltaBps: number;
  readonly boostedStumpsNetExpectancyDeltaBps: number;
  readonly logisticAblatedBrier: number;
  readonly boostedStumpsAblatedBrier: number;
  readonly logisticAblatedNetExpectancyBps: number;
  readonly boostedStumpsAblatedNetExpectancyBps: number;
}

export interface TreeVsLogisticComparisonResult {
  readonly featureVersion: typeof TREE_VS_LOGISTIC_FEATURE_VERSION;
  readonly deployToLiveTerminal: false;
  readonly decision: TreeVsLogisticDecision;
  readonly selectedModel: SelectedModelId;
  readonly status: 'EVALUATED' | 'INSUFFICIENT_DATA';
  readonly featureKeys: readonly string[];
  readonly totalSamples: number;
  readonly skippedInvalidSamples: number;
  readonly foldCountEvaluated: number;
  readonly foldsTreeWinsCalibration: number;
  readonly foldsTreeWinsExpectancy: number;
  readonly foldsTreeWinsBoth: number;
  readonly majorityThreshold: number;
  readonly stabilityPass: boolean;
  readonly aggregateLogistic: ModelFoldMetrics | null;
  readonly aggregateBoostedStumps: ModelFoldMetrics | null;
  readonly overallBrierDeltaTreeMinusLogistic: number | null;
  readonly overallPenalizedExpectancyDeltaBps: number | null;
  readonly folds: readonly FoldComparisonReport[];
  readonly featureAblations: readonly FeatureAblationDelta[];
  readonly selectionRationale: string;
  readonly dataGaps: readonly string[];
  readonly uncertaintyNotice: string;
}

interface NormalizedConfig {
  readonly foldCount: number;
  readonly minTrainSamples: number;
  readonly embargoMs: number;
  readonly l2Lambda: number;
  readonly logisticMaxIterations: number;
  readonly boostingRounds: number;
  readonly boostingLearningRate: number;
  readonly treeL2Lambda: number;
  readonly maxCandidateThresholds: number;
  readonly decisionThreshold: number;
  readonly roundTripCostBps: number;
  readonly complexityPenaltyBpsPerParam: number;
  readonly minCalibrationImprovement: number;
  readonly minExpectancyImprovementBps: number;
  readonly runAblations: boolean;
}

interface LogisticModel {
  readonly means: readonly number[];
  readonly stds: readonly number[];
  readonly weights: readonly number[];
  readonly intercept: number;
  readonly effectiveParams: number;
}

interface DecisionStump {
  readonly featureIndex: number;
  readonly threshold: number;
  readonly leftValue: number;
  readonly rightValue: number;
}

interface BoostedStumpModel {
  readonly baseScore: number;
  readonly learningRate: number;
  readonly stumps: readonly DecisionStump[];
  readonly effectiveParams: number;
}

interface PreparedFold {
  readonly foldIndex: number;
  readonly train: readonly BinaryResearchSample[];
  readonly eval: readonly BinaryResearchSample[];
  readonly purgedCount: number;
  readonly trainEndMs: number;
  readonly evalStartMs: number;
  readonly evalEndMs: number;
}

function normalizeConfig(config: TreeVsLogisticConfig = {}): NormalizedConfig {
  const foldCount = config.foldCount ?? 5;
  const minTrainSamples = config.minTrainSamples ?? 20;
  const embargoMs = config.embargoMs ?? 0;
  const l2Lambda = config.l2Lambda ?? 1.0;
  const logisticMaxIterations = config.logisticMaxIterations ?? 25;
  const boostingRounds = config.boostingRounds ?? 12;
  const boostingLearningRate = config.boostingLearningRate ?? 0.2;
  const treeL2Lambda = config.treeL2Lambda ?? 2.0;
  const maxCandidateThresholds = config.maxCandidateThresholds ?? 16;
  const decisionThreshold = config.decisionThreshold ?? 0.5;
  const roundTripCostBps = config.roundTripCostBps ?? 10;
  const complexityPenaltyBpsPerParam = config.complexityPenaltyBpsPerParam ?? 0.25;
  const minCalibrationImprovement = config.minCalibrationImprovement ?? 0.001;
  const minExpectancyImprovementBps = config.minExpectancyImprovementBps ?? 0.0;
  const runAblations = config.runAblations ?? true;

  if (!Number.isInteger(foldCount) || foldCount < 1) {
    throw new Error('foldCount must be a positive integer.');
  }
  if (!Number.isInteger(minTrainSamples) || minTrainSamples < 6) {
    throw new Error('minTrainSamples must be an integer >= 6.');
  }
  if (!Number.isFinite(embargoMs) || embargoMs < 0) {
    throw new Error('embargoMs must be a finite non-negative number.');
  }
  if (!Number.isFinite(l2Lambda) || l2Lambda <= 0) {
    throw new Error('l2Lambda must be a finite positive number.');
  }
  if (!Number.isInteger(logisticMaxIterations) || logisticMaxIterations < 1) {
    throw new Error('logisticMaxIterations must be a positive integer.');
  }
  if (!Number.isInteger(boostingRounds) || boostingRounds < 1) {
    throw new Error('boostingRounds must be a positive integer.');
  }
  if (!Number.isFinite(boostingLearningRate) || boostingLearningRate <= 0 || boostingLearningRate > 1) {
    throw new Error('boostingLearningRate must be in (0, 1].');
  }
  if (!Number.isFinite(treeL2Lambda) || treeL2Lambda <= 0) {
    throw new Error('treeL2Lambda must be a finite positive number.');
  }
  if (!Number.isInteger(maxCandidateThresholds) || maxCandidateThresholds < 2) {
    throw new Error('maxCandidateThresholds must be an integer >= 2.');
  }
  if (!Number.isFinite(decisionThreshold) || decisionThreshold <= 0 || decisionThreshold >= 1) {
    throw new Error('decisionThreshold must be strictly between 0 and 1.');
  }
  if (!Number.isFinite(roundTripCostBps) || roundTripCostBps < 0) {
    throw new Error('roundTripCostBps must be a finite non-negative number.');
  }
  if (!Number.isFinite(complexityPenaltyBpsPerParam) || complexityPenaltyBpsPerParam < 0) {
    throw new Error('complexityPenaltyBpsPerParam must be a finite non-negative number.');
  }
  if (!Number.isFinite(minCalibrationImprovement) || minCalibrationImprovement < 0) {
    throw new Error('minCalibrationImprovement must be a finite non-negative number.');
  }
  if (!Number.isFinite(minExpectancyImprovementBps)) {
    throw new Error('minExpectancyImprovementBps must be finite.');
  }

  return {
    foldCount,
    minTrainSamples,
    embargoMs,
    l2Lambda,
    logisticMaxIterations,
    boostingRounds,
    boostingLearningRate,
    treeL2Lambda,
    maxCandidateThresholds,
    decisionThreshold,
    roundTripCostBps,
    complexityPenaltyBpsPerParam,
    minCalibrationImprovement,
    minExpectancyImprovementBps,
    runAblations,
  };
}

function sigmoid(z: number): number {
  const clamped = Math.max(-35, Math.min(35, z));
  return 1 / (1 + Math.exp(-clamped));
}

function clampProb(p: number): number {
  return Math.max(1e-7, Math.min(1 - 1e-7, p));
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
      [a[col], a[pivotRow]] = [a[pivotRow], a[col]];
      [b[col], b[pivotRow]] = [b[pivotRow], b[col]];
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

  const x = new Array<number>(n).fill(0);
  for (let row = n - 1; row >= 0; row -= 1) {
    let sum = b[row];
    for (let col = row + 1; col < n; col += 1) {
      sum -= a[row][col] * x[col];
    }
    if (Math.abs(a[row][row]) < EPS) {
      return null;
    }
    x[row] = sum / a[row][row];
  }
  return x.every((v) => Number.isFinite(v)) ? x : null;
}

function extractValidSamples(
  samples: readonly BinaryResearchSample[],
  featureKeys: readonly string[],
): { readonly valid: readonly BinaryResearchSample[]; readonly skipped: number } {
  const valid: BinaryResearchSample[] = [];
  let skipped = 0;
  for (const s of samples) {
    if (
      !Number.isFinite(s.timestampMs) ||
      (s.labelEndMs !== undefined && (!Number.isFinite(s.labelEndMs) || s.labelEndMs < s.timestampMs)) ||
      (s.label !== 0 && s.label !== 1) ||
      !Number.isFinite(s.grossReturnBps)
    ) {
      skipped += 1;
      continue;
    }
    let allFinite = true;
    for (const key of featureKeys) {
      const val = s.features[key];
      if (typeof val !== 'number' || !Number.isFinite(val)) {
        allFinite = false;
        break;
      }
    }
    if (!allFinite) {
      skipped += 1;
      continue;
    }
    valid.push(s);
  }
  valid.sort((a, b) => {
    if (a.timestampMs !== b.timestampMs) {
      return a.timestampMs - b.timestampMs;
    }
    return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
  });
  return { valid, skipped };
}

function buildChronologicalFolds(
  sortedSamples: readonly BinaryResearchSample[],
  cfg: NormalizedConfig,
): readonly PreparedFold[] {
  const remaining = sortedSamples.length - cfg.minTrainSamples;
  if (remaining < cfg.foldCount) {
    return [];
  }
  const blockSize = Math.floor(remaining / cfg.foldCount);
  if (blockSize < 2) {
    return [];
  }

  const folds: PreparedFold[] = [];
  for (let f = 0; f < cfg.foldCount; f += 1) {
    const evalStartIdx = cfg.minTrainSamples + f * blockSize;
    const evalEndIdx =
      f === cfg.foldCount - 1 ? sortedSamples.length : evalStartIdx + blockSize;
    const evalSlice = sortedSamples.slice(evalStartIdx, evalEndIdx);
    if (evalSlice.length === 0) {
      continue;
    }
    const evalStartMs = evalSlice[0].timestampMs;
    const evalEndMs = evalSlice[evalSlice.length - 1].timestampMs;
    const rawTrain = sortedSamples.slice(0, evalStartIdx);
    const purgedTrain = rawTrain.filter((sample) => {
      const endMs = sample.labelEndMs ?? sample.timestampMs;
      return endMs <= evalStartMs - cfg.embargoMs;
    });
    const purgedCount = rawTrain.length - purgedTrain.length;
    if (purgedTrain.length < 6) {
      continue;
    }
    folds.push({
      foldIndex: f,
      train: purgedTrain,
      eval: evalSlice,
      purgedCount,
      trainEndMs: purgedTrain[purgedTrain.length - 1].timestampMs,
      evalStartMs,
      evalEndMs,
    });
  }
  return folds;
}

function fitLogisticRegression(
  train: readonly BinaryResearchSample[],
  featureKeys: readonly string[],
  l2Lambda: number,
  maxIterations: number,
): LogisticModel {
  const n = train.length;
  const p = featureKeys.length;
  const means = new Array<number>(p).fill(0);
  const stds = new Array<number>(p).fill(1);

  for (let j = 0; j < p; j += 1) {
    const key = featureKeys[j];
    let sum = 0;
    for (let i = 0; i < n; i += 1) {
      sum += train[i].features[key];
    }
    const mean = sum / n;
    means[j] = mean;
    let varSum = 0;
    for (let i = 0; i < n; i += 1) {
      const diff = train[i].features[key] - mean;
      varSum += diff * diff;
    }
    const std = Math.sqrt(varSum / n);
    stds[j] = std > EPS ? std : 1;
  }

  const xStd: number[][] = train.map((row) =>
    featureKeys.map((key, j) => (row.features[key] - means[j]) / stds[j]),
  );

  // Parameter vector: [intercept, w_0, ..., w_{p-1}]
  const dim = p + 1;
  const beta = new Array<number>(dim).fill(0);
  let posCount = 0;
  for (let i = 0; i < n; i += 1) {
    posCount += train[i].label;
  }
  const prior = clampProb(posCount / n);
  beta[0] = Math.log(prior / (1 - prior));

  for (let iter = 0; iter < maxIterations; iter += 1) {
    const grad = new Array<number>(dim).fill(0);
    const hess: number[][] = Array.from({ length: dim }, () => new Array<number>(dim).fill(0));

    for (let i = 0; i < n; i += 1) {
      let z = beta[0];
      for (let j = 0; j < p; j += 1) {
        z += beta[j + 1] * xStd[i][j];
      }
      const prob = sigmoid(z);
      const err = train[i].label - prob;
      const w = Math.max(prob * (1 - prob), 1e-6);

      grad[0] += err;
      hess[0][0] += w;
      for (let j = 0; j < p; j += 1) {
        const xij = xStd[i][j];
        grad[j + 1] += err * xij;
        hess[0][j + 1] += w * xij;
        hess[j + 1][0] += w * xij;
        for (let k = j; k < p; k += 1) {
          const val = w * xij * xStd[i][k];
          hess[j + 1][k + 1] += val;
          if (k !== j) {
            hess[k + 1][j + 1] += val;
          }
        }
      }
    }

    // Small ridge on intercept only for numerical stability; full l2Lambda on weights.
    hess[0][0] += 1e-6;
    for (let j = 1; j < dim; j += 1) {
      grad[j] -= l2Lambda * beta[j];
      hess[j][j] += l2Lambda;
    }

    const step = solveLinearSystem(hess, grad);
    if (!step) {
      break;
    }

    let maxStep = 0;
    for (let j = 0; j < dim; j += 1) {
      const clampedStep = Math.max(-5, Math.min(5, step[j]));
      beta[j] += clampedStep;
      maxStep = Math.max(maxStep, Math.abs(clampedStep));
    }
    if (maxStep < 1e-6) {
      break;
    }
  }

  return {
    means,
    stds,
    intercept: beta[0],
    weights: beta.slice(1),
    effectiveParams: p + 1,
  };
}

function predictLogistic(model: LogisticModel, sample: BinaryResearchSample, featureKeys: readonly string[]): number {
  let z = model.intercept;
  for (let j = 0; j < featureKeys.length; j += 1) {
    const x = (sample.features[featureKeys[j]] - model.means[j]) / model.stds[j];
    z += model.weights[j] * x;
  }
  return clampProb(sigmoid(z));
}

function candidateThresholds(values: readonly number[], maxCount: number): readonly number[] {
  const unique = Array.from(new Set(values)).sort((a, b) => a - b);
  if (unique.length < 2) {
    return [];
  }
  const midpoints: number[] = [];
  for (let i = 0; i < unique.length - 1; i += 1) {
    midpoints.push(0.5 * (unique[i] + unique[i + 1]));
  }
  if (midpoints.length <= maxCount) {
    return midpoints;
  }
  const selected: number[] = [];
  for (let i = 0; i < maxCount; i += 1) {
    const idx = Math.floor(((i + 0.5) * midpoints.length) / maxCount);
    const candidate = midpoints[Math.min(midpoints.length - 1, idx)];
    if (selected.length === 0 || candidate > selected[selected.length - 1]) {
      selected.push(candidate);
    }
  }
  return selected;
}

function fitBoostedStumps(
  train: readonly BinaryResearchSample[],
  featureKeys: readonly string[],
  cfg: NormalizedConfig,
): BoostedStumpModel {
  const n = train.length;
  const p = featureKeys.length;

  let posCount = 0;
  for (let i = 0; i < n; i += 1) {
    posCount += train[i].label;
  }
  const prior = clampProb(posCount / n);
  const baseScore = Math.log(prior / (1 - prior));
  const rawScores = new Array<number>(n).fill(baseScore);

  const featureColumns = featureKeys.map((key) => train.map((row) => row.features[key]));
  const thresholdsByFeature = featureColumns.map((col) =>
    candidateThresholds(col, cfg.maxCandidateThresholds),
  );

  const stumps: DecisionStump[] = [];

  for (let round = 0; round < cfg.boostingRounds; round += 1) {
    const grads = new Array<number>(n);
    const hess = new Array<number>(n);
    let totalG = 0;
    let totalH = 0;

    for (let i = 0; i < n; i += 1) {
      const prob = sigmoid(rawScores[i]);
      const g = train[i].label - prob;
      const h = Math.max(prob * (1 - prob), 1e-6);
      grads[i] = g;
      hess[i] = h;
      totalG += g;
      totalH += h;
    }

    const parentScore = (totalG * totalG) / (totalH + cfg.treeL2Lambda);
    let bestGain = 1e-12;
    let bestStump: DecisionStump | null = null;

    for (let j = 0; j < p; j += 1) {
      const col = featureColumns[j];
      const thresholds = thresholdsByFeature[j];
      for (const threshold of thresholds) {
        let leftG = 0;
        let leftH = 0;
        let leftCount = 0;

        for (let i = 0; i < n; i += 1) {
          if (col[i] <= threshold) {
            leftG += grads[i];
            leftH += hess[i];
            leftCount += 1;
          }
        }
        const rightCount = n - leftCount;
        if (leftCount === 0 || rightCount === 0) {
          continue;
        }
        const rightG = totalG - leftG;
        const rightH = totalH - leftH;

        const gain =
          0.5 *
          ((leftG * leftG) / (leftH + cfg.treeL2Lambda) +
            (rightG * rightG) / (rightH + cfg.treeL2Lambda) -
            parentScore);

        if (gain > bestGain) {
          bestGain = gain;
          bestStump = {
            featureIndex: j,
            threshold,
            leftValue: leftG / (leftH + cfg.treeL2Lambda),
            rightValue: rightG / (rightH + cfg.treeL2Lambda),
          };
        }
      }
    }

    if (!bestStump) {
      break;
    }
    stumps.push(bestStump);
    const col = featureColumns[bestStump.featureIndex];
    for (let i = 0; i < n; i += 1) {
      const leaf = col[i] <= bestStump.threshold ? bestStump.leftValue : bestStump.rightValue;
      rawScores[i] += cfg.boostingLearningRate * leaf;
    }
  }

  return {
    baseScore,
    learningRate: cfg.boostingLearningRate,
    stumps,
    effectiveParams: 1 + stumps.length * 3,
  };
}

function predictBoostedStumps(
  model: BoostedStumpModel,
  sample: BinaryResearchSample,
  featureKeys: readonly string[],
): number {
  let score = model.baseScore;
  for (const stump of model.stumps) {
    const val = sample.features[featureKeys[stump.featureIndex]];
    const leaf = val <= stump.threshold ? stump.leftValue : stump.rightValue;
    score += model.learningRate * leaf;
  }
  return clampProb(sigmoid(score));
}

function evaluatePredictions(
  evalSamples: readonly BinaryResearchSample[],
  probabilities: readonly number[],
  effectiveParams: number,
  cfg: NormalizedConfig,
  extraParamsOverLogistic: number,
): ModelFoldMetrics {
  const n = evalSamples.length;
  let brierSum = 0;
  let logLossSum = 0;
  let tradeCount = 0;
  let grossTotalBps = 0;
  let netTotalBps = 0;

  for (let i = 0; i < n; i += 1) {
    const y = evalSamples[i].label;
    const p = clampProb(probabilities[i]);
    const diff = p - y;
    brierSum += diff * diff;
    logLossSum += -(y * Math.log(p) + (1 - y) * Math.log(1 - p));

    if (p >= cfg.decisionThreshold) {
      tradeCount += 1;
      const gross = evalSamples[i].grossReturnBps;
      grossTotalBps += gross;
      netTotalBps += gross - cfg.roundTripCostBps;
    }
  }

  const grossExpectancyBps = grossTotalBps / n;
  const netExpectancyBps = netTotalBps / n;
  const complexityPenaltyBps =
    Math.max(0, extraParamsOverLogistic) * cfg.complexityPenaltyBpsPerParam;

  return {
    sampleCount: n,
    tradeCount,
    tradeRate: tradeCount / n,
    brierScore: brierSum / n,
    logLoss: logLossSum / n,
    grossExpectancyBps,
    netExpectancyBps,
    perTradeNetBps: tradeCount > 0 ? netTotalBps / tradeCount : null,
    effectiveParams,
    complexityPenaltyBps,
    penalizedNetExpectancyBps: netExpectancyBps - complexityPenaltyBps,
  };
}

function runFoldSuite(
  folds: readonly PreparedFold[],
  featureKeys: readonly string[],
  cfg: NormalizedConfig,
): {
  readonly foldReports: readonly FoldComparisonReport[];
  readonly aggregateLogistic: ModelFoldMetrics;
  readonly aggregateTree: ModelFoldMetrics;
} {
  const foldReports: FoldComparisonReport[] = [];
  const allSamples: BinaryResearchSample[] = [];
  const allLogisticProbs: number[] = [];
  const allTreeProbs: number[] = [];
  let maxLogisticParams = featureKeys.length + 1;
  let sumTreeParams = 0;

  for (const fold of folds) {
    const logisticModel = fitLogisticRegression(
      fold.train,
      featureKeys,
      cfg.l2Lambda,
      cfg.logisticMaxIterations,
    );
    const treeModel = fitBoostedStumps(fold.train, featureKeys, cfg);

    const logisticProbs = fold.eval.map((s) => predictLogistic(logisticModel, s, featureKeys));
    const treeProbs = fold.eval.map((s) => predictBoostedStumps(treeModel, s, featureKeys));

    const extraParams = Math.max(0, treeModel.effectiveParams - logisticModel.effectiveParams);
    const logisticMetrics = evaluatePredictions(
      fold.eval,
      logisticProbs,
      logisticModel.effectiveParams,
      cfg,
      0,
    );
    const treeMetrics = evaluatePredictions(
      fold.eval,
      treeProbs,
      treeModel.effectiveParams,
      cfg,
      extraParams,
    );

    const brierDelta = treeMetrics.brierScore - logisticMetrics.brierScore;
    const netDelta = treeMetrics.netExpectancyBps - logisticMetrics.netExpectancyBps;
    const penDelta =
      treeMetrics.penalizedNetExpectancyBps - logisticMetrics.netExpectancyBps;
    const treeWinsCalibration = brierDelta < -cfg.minCalibrationImprovement;
    const treeWinsExpectancy = penDelta > cfg.minExpectancyImprovementBps;

    foldReports.push({
      foldIndex: fold.foldIndex,
      trainCount: fold.train.length,
      purgedCount: fold.purgedCount,
      evalCount: fold.eval.length,
      trainEndMs: fold.trainEndMs,
      evalStartMs: fold.evalStartMs,
      evalEndMs: fold.evalEndMs,
      logistic: logisticMetrics,
      boostedStumps: treeMetrics,
      brierDeltaTreeMinusLogistic: brierDelta,
      netExpectancyDeltaTreeMinusLogisticBps: netDelta,
      penalizedExpectancyDeltaBps: penDelta,
      treeWinsCalibration,
      treeWinsExpectancy,
      treeWinsFold: treeWinsCalibration && treeWinsExpectancy,
    });

    maxLogisticParams = Math.max(maxLogisticParams, logisticModel.effectiveParams);
    sumTreeParams += treeModel.effectiveParams;
    for (let i = 0; i < fold.eval.length; i += 1) {
      allSamples.push(fold.eval[i]);
      allLogisticProbs.push(logisticProbs[i]);
      allTreeProbs.push(treeProbs[i]);
    }
  }

  const avgTreeParams = sumTreeParams / folds.length;
  const aggregateExtraParams = Math.max(0, avgTreeParams - maxLogisticParams);
  const aggregateLogistic = evaluatePredictions(
    allSamples,
    allLogisticProbs,
    maxLogisticParams,
    cfg,
    0,
  );
  const aggregateTree = evaluatePredictions(
    allSamples,
    allTreeProbs,
    avgTreeParams,
    cfg,
    aggregateExtraParams,
  );

  return { foldReports, aggregateLogistic, aggregateTree };
}

/**
 * Compares deterministic gradient-boosted decision stumps against L2 logistic regression
 * on identical chronological walk-forward folds with leave-one-feature-out ablations.
 * Enforces an Occam selection rule favoring LOGISTIC unless boosted stumps win on both
 * net after-cost (complexity-penalized) expectancy and Brier calibration across a majority of folds.
 */
export function compareBoostedTreesVsLogistic(
  samples: readonly BinaryResearchSample[],
  featureKeys: readonly string[],
  config: TreeVsLogisticConfig = {},
): TreeVsLogisticComparisonResult {
  const cfg = normalizeConfig(config);
  const uniqueKeys = Array.from(new Set(featureKeys)).sort();
  const dataGaps: string[] = [];

  if (uniqueKeys.length === 0) {
    return {
      featureVersion: TREE_VS_LOGISTIC_FEATURE_VERSION,
      deployToLiveTerminal: false,
      decision: 'REJECTED',
      selectedModel: 'LOGISTIC',
      status: 'INSUFFICIENT_DATA',
      featureKeys: [],
      totalSamples: samples.length,
      skippedInvalidSamples: samples.length,
      foldCountEvaluated: 0,
      foldsTreeWinsCalibration: 0,
      foldsTreeWinsExpectancy: 0,
      foldsTreeWinsBoth: 0,
      majorityThreshold: 1,
      stabilityPass: false,
      aggregateLogistic: null,
      aggregateBoostedStumps: null,
      overallBrierDeltaTreeMinusLogistic: null,
      overallPenalizedExpectancyDeltaBps: null,
      folds: [],
      featureAblations: [],
      selectionRationale: 'No feature keys provided; comparison rejected.',
      dataGaps: ['Feature key list is empty.'],
      uncertaintyNotice: TREE_VS_LOGISTIC_DEFAULT_UNCERTAINTY_NOTICE,
    };
  }

  const { valid, skipped } = extractValidSamples(samples, uniqueKeys);
  if (skipped > 0) {
    dataGaps.push(`Skipped ${skipped} sample(s) with invalid timestamps, labels, returns, or non-finite features.`);
  }

  const folds = buildChronologicalFolds(valid, cfg);
  if (folds.length === 0) {
    dataGaps.push(
      `Insufficient chronological samples (${valid.length}) for minTrainSamples=${cfg.minTrainSamples} and foldCount=${cfg.foldCount}.`,
    );
    return {
      featureVersion: TREE_VS_LOGISTIC_FEATURE_VERSION,
      deployToLiveTerminal: false,
      decision: 'REJECTED',
      selectedModel: 'LOGISTIC',
      status: 'INSUFFICIENT_DATA',
      featureKeys: uniqueKeys,
      totalSamples: samples.length,
      skippedInvalidSamples: skipped,
      foldCountEvaluated: 0,
      foldsTreeWinsCalibration: 0,
      foldsTreeWinsExpectancy: 0,
      foldsTreeWinsBoth: 0,
      majorityThreshold: 1,
      stabilityPass: false,
      aggregateLogistic: null,
      aggregateBoostedStumps: null,
      overallBrierDeltaTreeMinusLogistic: null,
      overallPenalizedExpectancyDeltaBps: null,
      folds: [],
      featureAblations: [],
      selectionRationale: 'Insufficient valid chronological folds; defaulted to simpler LOGISTIC baseline.',
      dataGaps,
      uncertaintyNotice: TREE_VS_LOGISTIC_DEFAULT_UNCERTAINTY_NOTICE,
    };
  }

  const fullRun = runFoldSuite(folds, uniqueKeys, cfg);
  const foldsTreeWinsCalibration = fullRun.foldReports.filter((f) => f.treeWinsCalibration).length;
  const foldsTreeWinsExpectancy = fullRun.foldReports.filter((f) => f.treeWinsExpectancy).length;
  const foldsTreeWinsBoth = fullRun.foldReports.filter((f) => f.treeWinsFold).length;
  const majorityThreshold = Math.floor(folds.length / 2) + 1;
  const stabilityPass = foldsTreeWinsBoth >= majorityThreshold;

  const overallBrierDelta =
    fullRun.aggregateTree.brierScore - fullRun.aggregateLogistic.brierScore;
  const overallPenalizedDelta =
    fullRun.aggregateTree.penalizedNetExpectancyBps -
    fullRun.aggregateLogistic.netExpectancyBps;

  const overallPass =
    overallBrierDelta < -cfg.minCalibrationImprovement &&
    overallPenalizedDelta > cfg.minExpectancyImprovementBps;

  const selectedModel: SelectedModelId =
    stabilityPass && overallPass ? 'BOOSTED_STUMPS' : 'LOGISTIC';

  const decision: TreeVsLogisticDecision =
    selectedModel === 'BOOSTED_STUMPS'
      ? 'RESEARCH_ONLY_HOLD'
      : 'REJECTED_COMPLEXITY_NOT_JUSTIFIED';

  const selectionRationale =
    selectedModel === 'BOOSTED_STUMPS'
      ? `Boosted stumps outperformed L2 logistic regression on both Brier calibration and complexity-penalized net expectancy in ${foldsTreeWinsBoth}/${folds.length} folds (majority >= ${majorityThreshold}) and overall. Held for further research only (deployToLiveTerminal: false).`
      : `Occam rule selected simpler LOGISTIC baseline: boosted stumps won both calibration and penalized net expectancy in only ${foldsTreeWinsBoth}/${folds.length} folds (required >= ${majorityThreshold}; overall Brier delta=${overallBrierDelta.toFixed(5)}, penalized expectancy delta=${overallPenalizedDelta.toFixed(2)} bps). Added complexity rejected.`;

  const featureAblations: FeatureAblationDelta[] = [];
  if (cfg.runAblations && uniqueKeys.length >= 2) {
    for (const dropKey of uniqueKeys) {
      const reducedKeys = uniqueKeys.filter((k) => k !== dropKey);
      const ablatedRun = runFoldSuite(folds, reducedKeys, cfg);
      featureAblations.push({
        ablatedFeature: dropKey,
        remainingFeatureCount: reducedKeys.length,
        logisticBrierDelta:
          ablatedRun.aggregateLogistic.brierScore - fullRun.aggregateLogistic.brierScore,
        boostedStumpsBrierDelta:
          ablatedRun.aggregateTree.brierScore - fullRun.aggregateTree.brierScore,
        logisticNetExpectancyDeltaBps:
          ablatedRun.aggregateLogistic.netExpectancyBps -
          fullRun.aggregateLogistic.netExpectancyBps,
        boostedStumpsNetExpectancyDeltaBps:
          ablatedRun.aggregateTree.netExpectancyBps -
          fullRun.aggregateTree.netExpectancyBps,
        logisticAblatedBrier: ablatedRun.aggregateLogistic.brierScore,
        boostedStumpsAblatedBrier: ablatedRun.aggregateTree.brierScore,
        logisticAblatedNetExpectancyBps: ablatedRun.aggregateLogistic.netExpectancyBps,
        boostedStumpsAblatedNetExpectancyBps: ablatedRun.aggregateTree.netExpectancyBps,
      });
    }
  } else if (cfg.runAblations && uniqueKeys.length < 2) {
    dataGaps.push('Leave-one-feature-out ablation skipped because fewer than 2 features were supplied.');
  }

  return {
    featureVersion: TREE_VS_LOGISTIC_FEATURE_VERSION,
    deployToLiveTerminal: false,
    decision,
    selectedModel,
    status: 'EVALUATED',
    featureKeys: uniqueKeys,
    totalSamples: samples.length,
    skippedInvalidSamples: skipped,
    foldCountEvaluated: folds.length,
    foldsTreeWinsCalibration,
    foldsTreeWinsExpectancy,
    foldsTreeWinsBoth,
    majorityThreshold,
    stabilityPass,
    aggregateLogistic: fullRun.aggregateLogistic,
    aggregateBoostedStumps: fullRun.aggregateTree,
    overallBrierDeltaTreeMinusLogistic: overallBrierDelta,
    overallPenalizedExpectancyDeltaBps: overallPenalizedDelta,
    folds: fullRun.foldReports,
    featureAblations,
    selectionRationale,
    dataGaps,
    uncertaintyNotice: TREE_VS_LOGISTIC_DEFAULT_UNCERTAINTY_NOTICE,
  };
}
