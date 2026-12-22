export const MODEL_EXPORT_PARITY_VERSION = 'G11-EXPORT-PARITY-v1' as const;
export const MODEL_ARTIFACT_SCHEMA_VERSION = '1.0' as const;
export const RUNTIME_FORMAT_JSON_V1 = 'JSON_COEFFICIENTS_V1' as const;
export const DEFAULT_PARITY_TOLERANCE = 1e-9;

export const MODEL_EXPORT_HONESTY_NOTE =
  'Pure JSON coefficient artifact (JSON_COEFFICIENTS_V1). No ONNX binary blob is claimed or emitted. Offline research artifact only; not cleared for live terminal deployment.';

export type ExportableModelKind = 'LOGISTIC_MULTINOMIAL' | 'HAR_RV';

export type ArtifactCalibrationStatus =
  | 'UNVALIDATED_RESEARCH_ONLY'
  | 'CALIBRATED_OFFLINE_ONLY'
  | 'REJECTED';

export type ArtifactFallbackReason =
  | 'CORRUPT_ARTIFACT'
  | 'MODEL_VERSION_MISMATCH'
  | 'FEATURE_VERSION_MISMATCH'
  | 'INVALID_TIMESTAMP'
  | 'FUTURE_INPUT_TIMESTAMP'
  | 'STALE_INPUT'
  | 'MISSING_FEATURE'
  | 'NON_FINITE_INPUT'
  | 'NON_FINITE_OUTPUT';

export interface ArtifactFeatureSpec {
  readonly name: string;
  readonly unit: string;
  readonly description?: string;
}

export interface ArtifactScalerSpec {
  readonly mean: readonly number[];
  readonly std: readonly number[];
}

interface ModelArtifactBaseV1 {
  readonly schemaVersion: typeof MODEL_ARTIFACT_SCHEMA_VERSION;
  readonly runtimeFormat: typeof RUNTIME_FORMAT_JSON_V1;
  readonly exportParityVersion: typeof MODEL_EXPORT_PARITY_VERSION;
  readonly deployToLiveTerminal: false;
  readonly artifactId: string;
  readonly modelKind: ExportableModelKind;
  readonly modelVersion: string;
  readonly featureVersion: string;
  readonly features: readonly ArtifactFeatureSpec[];
  readonly scaler: ArtifactScalerSpec;
  readonly trainedAtIso: string;
  readonly maxInputAgeMs: number;
  readonly calibrationStatus: ArtifactCalibrationStatus;
  readonly notes?: string;
}

export interface LogisticMultinomialArtifactV1 extends ModelArtifactBaseV1 {
  readonly modelKind: 'LOGISTIC_MULTINOMIAL';
  readonly classes: readonly string[];
  /** Shape: [classes.length][features.length] */
  readonly weights: readonly (readonly number[])[];
  /** Shape: [classes.length] */
  readonly intercepts: readonly number[];
  readonly outputUnit: 'probability';
}

export interface HarRvArtifactV1 extends ModelArtifactBaseV1 {
  readonly modelKind: 'HAR_RV';
  readonly intercept: number;
  /** Length equals features.length */
  readonly weights: readonly number[];
  readonly forecastFloor: number;
  readonly outputUnit: string;
  readonly horizonDays: number;
}

export type ModelArtifactV1 = LogisticMultinomialArtifactV1 | HarRvArtifactV1;

export type ArtifactValidationResult =
  | { readonly ok: true; readonly artifact: ModelArtifactV1 }
  | { readonly ok: false; readonly reasons: readonly string[] };

export type ArtifactParseResult =
  | { readonly ok: true; readonly artifact: ModelArtifactV1 }
  | { readonly ok: false; readonly error: string; readonly reasons: readonly string[] };

export interface ArtifactEvaluationRequest {
  readonly artifactOrJson: ModelArtifactV1 | string;
  readonly features: Readonly<Record<string, number | null | undefined>>;
  readonly inputTimestampMs: number;
  readonly nowMs: number;
  readonly expectedModelVersion?: string;
  readonly expectedFeatureVersion?: string;
}

export interface LogisticEvaluationOutput {
  readonly modelKind: 'LOGISTIC_MULTINOMIAL';
  readonly classes: readonly string[];
  readonly logits: readonly number[];
  readonly probabilities: Readonly<Record<string, number>>;
  readonly probabilitySum: number;
  readonly predictedClass: string;
  readonly outputUnit: 'probability';
}

export interface HarRvEvaluationOutput {
  readonly modelKind: 'HAR_RV';
  readonly rawForecast: number;
  readonly forecast: number;
  readonly floorApplied: boolean;
  readonly outputUnit: string;
  readonly horizonDays: number;
}

export type ArtifactEvaluationOutput = LogisticEvaluationOutput | HarRvEvaluationOutput;

export type ArtifactEvaluationResult =
  | {
      readonly status: 'EVALUATED';
      readonly deployToLiveTerminal: false;
      readonly runtimeFormat: typeof RUNTIME_FORMAT_JSON_V1;
      readonly exportParityVersion: typeof MODEL_EXPORT_PARITY_VERSION;
      readonly modelKind: ExportableModelKind;
      readonly modelVersion: string;
      readonly featureVersion: string;
      readonly calibrationStatus: ArtifactCalibrationStatus;
      readonly output: ArtifactEvaluationOutput;
      readonly reason: null;
      readonly detail: null;
      readonly latencyMs: number;
    }
  | {
      readonly status: 'FALLBACK_DETERMINISTIC';
      readonly deployToLiveTerminal: false;
      readonly runtimeFormat: typeof RUNTIME_FORMAT_JSON_V1;
      readonly exportParityVersion: typeof MODEL_EXPORT_PARITY_VERSION;
      readonly modelKind: ExportableModelKind | null;
      readonly modelVersion: string | null;
      readonly featureVersion: string | null;
      readonly calibrationStatus: ArtifactCalibrationStatus | null;
      readonly output: null;
      readonly reason: ArtifactFallbackReason;
      readonly detail: string;
      readonly latencyMs: number;
    };

export interface ParityFixtureInput {
  readonly id: string;
  readonly features: Readonly<Record<string, number>>;
  readonly inputTimestampMs: number;
}

export interface ParityFixtureResult {
  readonly id: string;
  readonly compared: boolean;
  readonly maxAbsDiff: number | null;
  readonly passed: boolean;
  readonly latencyMs: number;
  readonly reason: string | null;
}

export interface CrossRuntimeParityOptions {
  readonly nowMs: number;
  readonly tolerance?: number;
  readonly expectedModelVersion?: string;
  readonly expectedFeatureVersion?: string;
  readonly referenceEvaluator?: (
    artifact: ModelArtifactV1,
    features: Readonly<Record<string, number>>,
  ) => ArtifactEvaluationOutput;
}

export interface CrossRuntimeParityReport {
  readonly exportParityVersion: typeof MODEL_EXPORT_PARITY_VERSION;
  readonly runtimeFormat: typeof RUNTIME_FORMAT_JSON_V1;
  readonly deployToLiveTerminal: false;
  readonly modelKind: ExportableModelKind | null;
  readonly modelVersion: string | null;
  readonly featureVersion: string | null;
  readonly tolerance: number;
  readonly sampleCount: number;
  readonly comparedCount: number;
  readonly failedCount: number;
  readonly maxAbsDiff: number;
  readonly parityPassed: boolean;
  readonly avgLatencyMs: number;
  readonly p95LatencyMs: number;
  readonly perFixtureResults: readonly ParityFixtureResult[];
  readonly note: string;
}

const VALID_CALIBRATION_STATUSES = new Set<string>([
  'UNVALIDATED_RESEARCH_ONLY',
  'CALIBRATED_OFFLINE_ONLY',
  'REJECTED',
]);

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0;
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function highResNowMs(): number {
  if (typeof globalThis.performance !== 'undefined' && typeof globalThis.performance.now === 'function') {
    return globalThis.performance.now();
  }
  return Date.now();
}

export function validateModelArtifact(input: unknown): ArtifactValidationResult {
  const reasons: string[] = [];
  if (!isPlainRecord(input)) {
    return { ok: false, reasons: ['ARTIFACT_NOT_OBJECT'] };
  }

  if (input.schemaVersion !== MODEL_ARTIFACT_SCHEMA_VERSION) {
    reasons.push('INVALID_SCHEMA_VERSION');
  }
  if (input.runtimeFormat !== RUNTIME_FORMAT_JSON_V1) {
    reasons.push('INVALID_RUNTIME_FORMAT');
  }
  if (input.exportParityVersion !== MODEL_EXPORT_PARITY_VERSION) {
    reasons.push('INVALID_EXPORT_PARITY_VERSION');
  }
  if (input.deployToLiveTerminal !== false) {
    reasons.push('LIVE_DEPLOY_FLAG_MUST_BE_FALSE');
  }
  if (!isNonEmptyString(input.artifactId)) {
    reasons.push('INVALID_ARTIFACT_ID');
  }
  if (!isNonEmptyString(input.modelVersion)) {
    reasons.push('INVALID_MODEL_VERSION');
  }
  if (!isNonEmptyString(input.featureVersion)) {
    reasons.push('INVALID_FEATURE_VERSION');
  }
  if (!isNonEmptyString(input.trainedAtIso) || Number.isNaN(Date.parse(input.trainedAtIso))) {
    reasons.push('INVALID_TRAINED_AT_ISO');
  }
  if (!isFiniteNumber(input.maxInputAgeMs) || input.maxInputAgeMs <= 0) {
    reasons.push('INVALID_MAX_INPUT_AGE_MS');
  }
  if (
    typeof input.calibrationStatus !== 'string' ||
    !VALID_CALIBRATION_STATUSES.has(input.calibrationStatus)
  ) {
    reasons.push('INVALID_CALIBRATION_STATUS');
  }
  if (input.notes !== undefined && typeof input.notes !== 'string') {
    reasons.push('INVALID_NOTES');
  }

  const featuresRaw = input.features;
  const featureNames = new Set<string>();
  let featureCount = 0;
  if (!Array.isArray(featuresRaw) || featuresRaw.length === 0) {
    reasons.push('INVALID_FEATURES_LIST');
  } else {
    featureCount = featuresRaw.length;
    for (let i = 0; i < featuresRaw.length; i += 1) {
      const f = featuresRaw[i];
      if (!isPlainRecord(f)) {
        reasons.push(`FEATURE_${i}_NOT_OBJECT`);
        continue;
      }
      if (!isNonEmptyString(f.name)) {
        reasons.push(`FEATURE_${i}_INVALID_NAME`);
      } else if (featureNames.has(f.name)) {
        reasons.push(`FEATURE_${i}_DUPLICATE_NAME`);
      } else {
        featureNames.add(f.name);
      }
      if (!isNonEmptyString(f.unit)) {
        reasons.push(`FEATURE_${i}_INVALID_UNIT`);
      }
      if (f.description !== undefined && typeof f.description !== 'string') {
        reasons.push(`FEATURE_${i}_INVALID_DESCRIPTION`);
      }
    }
  }

  const scalerRaw = input.scaler;
  if (!isPlainRecord(scalerRaw)) {
    reasons.push('INVALID_SCALER');
  } else {
    const mean = scalerRaw.mean;
    const std = scalerRaw.std;
    if (!Array.isArray(mean) || mean.length !== featureCount) {
      reasons.push('INVALID_SCALER_MEAN_LENGTH');
    } else if (!mean.every(isFiniteNumber)) {
      reasons.push('NON_FINITE_SCALER_MEAN');
    }
    if (!Array.isArray(std) || std.length !== featureCount) {
      reasons.push('INVALID_SCALER_STD_LENGTH');
    } else if (!std.every((v) => isFiniteNumber(v) && v > 0)) {
      reasons.push('INVALID_SCALER_STD_VALUE');
    }
  }

  if (input.modelKind === 'LOGISTIC_MULTINOMIAL') {
    if (input.outputUnit !== 'probability') {
      reasons.push('INVALID_OUTPUT_UNIT');
    }
    const classes = input.classes;
    const seenClasses = new Set<string>();
    let classCount = 0;
    if (!Array.isArray(classes) || classes.length < 2) {
      reasons.push('INVALID_CLASSES');
    } else {
      classCount = classes.length;
      for (let c = 0; c < classes.length; c += 1) {
        const label = classes[c];
        if (!isNonEmptyString(label)) {
          reasons.push(`CLASS_${c}_INVALID`);
        } else if (seenClasses.has(label)) {
          reasons.push(`CLASS_${c}_DUPLICATE`);
        } else {
          seenClasses.add(label);
        }
      }
    }

    const intercepts = input.intercepts;
    if (!Array.isArray(intercepts) || intercepts.length !== classCount) {
      reasons.push('INVALID_INTERCEPTS_LENGTH');
    } else if (!intercepts.every(isFiniteNumber)) {
      reasons.push('NON_FINITE_INTERCEPT');
    }

    const weights = input.weights;
    if (!Array.isArray(weights) || weights.length !== classCount) {
      reasons.push('INVALID_WEIGHTS_ROW_COUNT');
    } else {
      for (let c = 0; c < weights.length; c += 1) {
        const row = weights[c];
        if (!Array.isArray(row) || row.length !== featureCount) {
          reasons.push(`WEIGHTS_ROW_${c}_INVALID_LENGTH`);
        } else if (!row.every(isFiniteNumber)) {
          reasons.push(`WEIGHTS_ROW_${c}_NON_FINITE`);
        }
      }
    }
  } else if (input.modelKind === 'HAR_RV') {
    if (!isFiniteNumber(input.intercept)) {
      reasons.push('NON_FINITE_INTERCEPT');
    }
    const weights = input.weights;
    if (!Array.isArray(weights) || weights.length !== featureCount) {
      reasons.push('INVALID_WEIGHTS_LENGTH');
    } else if (!weights.every(isFiniteNumber)) {
      reasons.push('NON_FINITE_WEIGHT');
    }
    if (!isFiniteNumber(input.forecastFloor) || input.forecastFloor < 0) {
      reasons.push('INVALID_FORECAST_FLOOR');
    }
    if (!isNonEmptyString(input.outputUnit)) {
      reasons.push('INVALID_OUTPUT_UNIT');
    }
    if (
      !isFiniteNumber(input.horizonDays) ||
      !Number.isInteger(input.horizonDays) ||
      input.horizonDays <= 0
    ) {
      reasons.push('INVALID_HORIZON_DAYS');
    }
  } else {
    reasons.push('INVALID_MODEL_KIND');
  }

  if (reasons.length > 0) {
    return { ok: false, reasons };
  }

  return { ok: true, artifact: input as unknown as ModelArtifactV1 };
}

export function serializeModelArtifact(artifact: ModelArtifactV1): string {
  const validation = validateModelArtifact(artifact);
  if (!validation.ok) {
    throw new Error(`Invalid ModelArtifactV1: ${validation.reasons.join(', ')}`);
  }
  return JSON.stringify(validation.artifact, null, 2);
}

export function parseModelArtifact(rawJson: string): ArtifactParseResult {
  if (typeof rawJson !== 'string' || rawJson.trim().length === 0) {
    return {
      ok: false,
      error: 'Artifact JSON must be a non-empty string.',
      reasons: ['EMPTY_JSON'],
    };
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawJson);
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Failed to parse JSON.',
      reasons: ['JSON_PARSE_ERROR'],
    };
  }
  const validation = validateModelArtifact(parsed);
  if (!validation.ok) {
    return {
      ok: false,
      error: `Schema validation failed: ${validation.reasons.join(', ')}`,
      reasons: validation.reasons,
    };
  }
  return { ok: true, artifact: validation.artifact };
}

function makeFallback(
  startedMs: number,
  reason: ArtifactFallbackReason,
  detail: string,
  meta?: {
    modelKind?: ExportableModelKind | null;
    modelVersion?: string | null;
    featureVersion?: string | null;
    calibrationStatus?: ArtifactCalibrationStatus | null;
  },
): ArtifactEvaluationResult {
  return {
    status: 'FALLBACK_DETERMINISTIC',
    deployToLiveTerminal: false,
    runtimeFormat: RUNTIME_FORMAT_JSON_V1,
    exportParityVersion: MODEL_EXPORT_PARITY_VERSION,
    modelKind: meta?.modelKind ?? null,
    modelVersion: meta?.modelVersion ?? null,
    featureVersion: meta?.featureVersion ?? null,
    calibrationStatus: meta?.calibrationStatus ?? null,
    output: null,
    reason,
    detail,
    latencyMs: Math.max(0, highResNowMs() - startedMs),
  };
}

export function evaluateArtifactDeterministic(
  request: ArtifactEvaluationRequest,
): ArtifactEvaluationResult {
  const startedMs = highResNowMs();

  let artifact: ModelArtifactV1;
  if (typeof request.artifactOrJson === 'string') {
    const parsed = parseModelArtifact(request.artifactOrJson);
    if (!parsed.ok) {
      return makeFallback(startedMs, 'CORRUPT_ARTIFACT', parsed.error);
    }
    artifact = parsed.artifact;
  } else {
    const validated = validateModelArtifact(request.artifactOrJson);
    if (!validated.ok) {
      return makeFallback(
        startedMs,
        'CORRUPT_ARTIFACT',
        `Invalid artifact: ${validated.reasons.join(', ')}`,
      );
    }
    artifact = validated.artifact;
  }

  const meta = {
    modelKind: artifact.modelKind,
    modelVersion: artifact.modelVersion,
    featureVersion: artifact.featureVersion,
    calibrationStatus: artifact.calibrationStatus,
  };

  if (
    request.expectedModelVersion !== undefined &&
    artifact.modelVersion !== request.expectedModelVersion
  ) {
    return makeFallback(
      startedMs,
      'MODEL_VERSION_MISMATCH',
      `Expected modelVersion=${request.expectedModelVersion}, got ${artifact.modelVersion}`,
      meta,
    );
  }

  if (
    request.expectedFeatureVersion !== undefined &&
    artifact.featureVersion !== request.expectedFeatureVersion
  ) {
    return makeFallback(
      startedMs,
      'FEATURE_VERSION_MISMATCH',
      `Expected featureVersion=${request.expectedFeatureVersion}, got ${artifact.featureVersion}`,
      meta,
    );
  }

  if (!isFiniteNumber(request.nowMs) || !isFiniteNumber(request.inputTimestampMs)) {
    return makeFallback(startedMs, 'INVALID_TIMESTAMP', 'Non-finite timestamp supplied.', meta);
  }

  if (request.inputTimestampMs > request.nowMs) {
    return makeFallback(
      startedMs,
      'FUTURE_INPUT_TIMESTAMP',
      `Input timestamp ${request.inputTimestampMs} exceeds nowMs ${request.nowMs}.`,
      meta,
    );
  }

  if (request.nowMs - request.inputTimestampMs > artifact.maxInputAgeMs) {
    return makeFallback(
      startedMs,
      'STALE_INPUT',
      `Input age ${request.nowMs - request.inputTimestampMs}ms exceeds maxInputAgeMs ${artifact.maxInputAgeMs}ms.`,
      meta,
    );
  }

  const standardized: number[] = new Array(artifact.features.length);
  for (let i = 0; i < artifact.features.length; i += 1) {
    const spec = artifact.features[i];
    if (!Object.prototype.hasOwnProperty.call(request.features, spec.name)) {
      return makeFallback(
        startedMs,
        'MISSING_FEATURE',
        `Missing required feature '${spec.name}'.`,
        meta,
      );
    }
    const rawVal = request.features[spec.name];
    if (rawVal === undefined || rawVal === null) {
      return makeFallback(
        startedMs,
        'MISSING_FEATURE',
        `Feature '${spec.name}' is null or undefined.`,
        meta,
      );
    }
    if (!isFiniteNumber(rawVal)) {
      return makeFallback(
        startedMs,
        'NON_FINITE_INPUT',
        `Feature '${spec.name}' is non-finite.`,
        meta,
      );
    }
    const z = (rawVal - artifact.scaler.mean[i]) / artifact.scaler.std[i];
    if (!isFiniteNumber(z)) {
      return makeFallback(
        startedMs,
        'NON_FINITE_OUTPUT',
        `Standardization overflow for feature '${spec.name}'.`,
        meta,
      );
    }
    standardized[i] = z;
  }

  if (artifact.modelKind === 'LOGISTIC_MULTINOMIAL') {
    const classCount = artifact.classes.length;
    const logits: number[] = new Array(classCount);
    let maxLogit = Number.NEGATIVE_INFINITY;

    for (let c = 0; c < classCount; c += 1) {
      let acc = artifact.intercepts[c];
      const row = artifact.weights[c];
      for (let j = 0; j < standardized.length; j += 1) {
        acc += row[j] * standardized[j];
      }
      if (!isFiniteNumber(acc)) {
        return makeFallback(startedMs, 'NON_FINITE_OUTPUT', `Non-finite logit for class ${c}.`, meta);
      }
      logits[c] = acc;
      if (acc > maxLogit) maxLogit = acc;
    }

    const exps: number[] = new Array(classCount);
    let expSum = 0;
    for (let c = 0; c < classCount; c += 1) {
      const e = Math.exp(logits[c] - maxLogit);
      exps[c] = e;
      expSum += e;
    }
    if (!isFiniteNumber(expSum) || expSum <= 0) {
      return makeFallback(startedMs, 'NON_FINITE_OUTPUT', 'Softmax denominator non-finite.', meta);
    }

    const probabilities: Record<string, number> = {};
    let probabilitySum = 0;
    let bestClass = artifact.classes[0];
    let bestProb = Number.NEGATIVE_INFINITY;

    for (let c = 0; c < classCount; c += 1) {
      const p = exps[c] / expSum;
      const cls = artifact.classes[c];
      if (!isFiniteNumber(p)) {
        return makeFallback(startedMs, 'NON_FINITE_OUTPUT', `Non-finite probability for ${cls}.`, meta);
      }
      probabilities[cls] = p;
      probabilitySum += p;
      if (p > bestProb) {
        bestProb = p;
        bestClass = cls;
      }
    }

    return {
      status: 'EVALUATED',
      deployToLiveTerminal: false,
      runtimeFormat: RUNTIME_FORMAT_JSON_V1,
      exportParityVersion: MODEL_EXPORT_PARITY_VERSION,
      modelKind: artifact.modelKind,
      modelVersion: artifact.modelVersion,
      featureVersion: artifact.featureVersion,
      calibrationStatus: artifact.calibrationStatus,
      output: {
        modelKind: 'LOGISTIC_MULTINOMIAL',
        classes: [...artifact.classes],
        logits,
        probabilities,
        probabilitySum,
        predictedClass: bestClass,
        outputUnit: 'probability',
      },
      reason: null,
      detail: null,
      latencyMs: Math.max(0, highResNowMs() - startedMs),
    };
  }

  // HAR_RV deterministic linear evaluation with floor.
  let rawForecast = artifact.intercept;
  for (let j = 0; j < standardized.length; j += 1) {
    rawForecast += artifact.weights[j] * standardized[j];
  }
  if (!isFiniteNumber(rawForecast)) {
    return makeFallback(startedMs, 'NON_FINITE_OUTPUT', 'Non-finite HAR-RV forecast.', meta);
  }
  const floorApplied = rawForecast < artifact.forecastFloor;
  const forecast = floorApplied ? artifact.forecastFloor : rawForecast;

  return {
    status: 'EVALUATED',
    deployToLiveTerminal: false,
    runtimeFormat: RUNTIME_FORMAT_JSON_V1,
    exportParityVersion: MODEL_EXPORT_PARITY_VERSION,
    modelKind: artifact.modelKind,
    modelVersion: artifact.modelVersion,
    featureVersion: artifact.featureVersion,
    calibrationStatus: artifact.calibrationStatus,
    output: {
      modelKind: 'HAR_RV',
      rawForecast,
      forecast,
      floorApplied,
      outputUnit: artifact.outputUnit,
      horizonDays: artifact.horizonDays,
    },
    reason: null,
    detail: null,
    latencyMs: Math.max(0, highResNowMs() - startedMs),
  };
}

/**
 * Independent reference formula evaluator simulating a Python coefficient runtime
 * (intentionally separate code path from evaluateArtifactDeterministic).
 */
export function referenceEvaluateArtifact(
  artifact: ModelArtifactV1,
  features: Readonly<Record<string, number>>,
): ArtifactEvaluationOutput {
  const xScaled = artifact.features.map(
    (spec, idx) => (features[spec.name] - artifact.scaler.mean[idx]) / artifact.scaler.std[idx],
  );

  if (artifact.modelKind === 'LOGISTIC_MULTINOMIAL') {
    const logits = artifact.classes.map((_, clsIdx) =>
      artifact.weights[clsIdx].reduce(
        (sum, w, featIdx) => sum + w * xScaled[featIdx],
        artifact.intercepts[clsIdx],
      ),
    );
    const shift = Math.max(...logits);
    const expVals = logits.map((v) => Math.exp(v - shift));
    const denom = expVals.reduce((a, b) => a + b, 0);
    const probs = expVals.map((v) => v / denom);
    const probabilities: Record<string, number> = {};
    let bestIdx = 0;
    for (let i = 0; i < artifact.classes.length; i += 1) {
      probabilities[artifact.classes[i]] = probs[i];
      if (probs[i] > probs[bestIdx]) bestIdx = i;
    }
    return {
      modelKind: 'LOGISTIC_MULTINOMIAL',
      classes: [...artifact.classes],
      logits,
      probabilities,
      probabilitySum: probs.reduce((a, b) => a + b, 0),
      predictedClass: artifact.classes[bestIdx],
      outputUnit: 'probability',
    };
  }

  const rawForecast = artifact.weights.reduce(
    (sum, w, featIdx) => sum + w * xScaled[featIdx],
    artifact.intercept,
  );
  const floorApplied = rawForecast < artifact.forecastFloor;
  return {
    modelKind: 'HAR_RV',
    rawForecast,
    forecast: Math.max(artifact.forecastFloor, rawForecast),
    floorApplied,
    outputUnit: artifact.outputUnit,
    horizonDays: artifact.horizonDays,
  };
}

function computePercentile(sortedValues: readonly number[], p: number): number {
  if (sortedValues.length === 0) return 0;
  const idx = Math.min(
    sortedValues.length - 1,
    Math.max(0, Math.ceil((p / 100) * sortedValues.length) - 1),
  );
  return sortedValues[idx];
}

function compareOutputs(
  tsOut: ArtifactEvaluationOutput,
  refOut: ArtifactEvaluationOutput,
): number {
  if (tsOut.modelKind !== refOut.modelKind) {
    return Number.POSITIVE_INFINITY;
  }
  if (tsOut.modelKind === 'LOGISTIC_MULTINOMIAL' && refOut.modelKind === 'LOGISTIC_MULTINOMIAL') {
    let maxDiff = Math.abs(tsOut.probabilitySum - refOut.probabilitySum);
    for (let i = 0; i < tsOut.classes.length; i += 1) {
      const cls = tsOut.classes[i];
      const pDiff = Math.abs(tsOut.probabilities[cls] - refOut.probabilities[cls]);
      const lDiff = Math.abs(tsOut.logits[i] - refOut.logits[i]);
      if (pDiff > maxDiff) maxDiff = pDiff;
      if (lDiff > maxDiff) maxDiff = lDiff;
    }
    return maxDiff;
  }
  if (tsOut.modelKind === 'HAR_RV' && refOut.modelKind === 'HAR_RV') {
    return Math.max(
      Math.abs(tsOut.rawForecast - refOut.rawForecast),
      Math.abs(tsOut.forecast - refOut.forecast),
    );
  }
  return Number.POSITIVE_INFINITY;
}

export function verifyCrossRuntimeParity(
  artifactOrJson: ModelArtifactV1 | string,
  fixtures: readonly ParityFixtureInput[],
  options: CrossRuntimeParityOptions,
): CrossRuntimeParityReport {
  const tolerance =
    isFiniteNumber(options.tolerance) && options.tolerance >= 0
      ? options.tolerance
      : DEFAULT_PARITY_TOLERANCE;
  const refFn = options.referenceEvaluator ?? referenceEvaluateArtifact;

  const parsedArtifact: ArtifactParseResult =
    typeof artifactOrJson === 'string'
      ? parseModelArtifact(artifactOrJson)
      : (() => {
          const val = validateModelArtifact(artifactOrJson);
          return val.ok
            ? { ok: true as const, artifact: val.artifact }
            : {
                ok: false as const,
                error: val.reasons.join(', '),
                reasons: val.reasons,
              };
        })();

  if (!parsedArtifact.ok) {
    return {
      exportParityVersion: MODEL_EXPORT_PARITY_VERSION,
      runtimeFormat: RUNTIME_FORMAT_JSON_V1,
      deployToLiveTerminal: false,
      modelKind: null,
      modelVersion: null,
      featureVersion: null,
      tolerance,
      sampleCount: fixtures.length,
      comparedCount: 0,
      failedCount: fixtures.length,
      maxAbsDiff: Number.POSITIVE_INFINITY,
      parityPassed: false,
      avgLatencyMs: 0,
      p95LatencyMs: 0,
      perFixtureResults: fixtures.map((f) => ({
        id: f.id,
        compared: false,
        maxAbsDiff: null,
        passed: false,
        latencyMs: 0,
        reason: `CORRUPT_ARTIFACT: ${parsedArtifact.error}`,
      })),
      note: MODEL_EXPORT_HONESTY_NOTE,
    };
  }

  const artifact = parsedArtifact.artifact;
  const perFixtureResults: ParityFixtureResult[] = [];
  const latencies: number[] = [];
  let comparedCount = 0;
  let failedCount = 0;
  let overallMaxDiff = 0;

  for (let i = 0; i < fixtures.length; i += 1) {
    const fixture = fixtures[i];
    const evalResult = evaluateArtifactDeterministic({
      artifactOrJson: artifact,
      features: fixture.features,
      inputTimestampMs: fixture.inputTimestampMs,
      nowMs: options.nowMs,
      expectedModelVersion: options.expectedModelVersion,
      expectedFeatureVersion: options.expectedFeatureVersion,
    });
    latencies.push(evalResult.latencyMs);

    if (evalResult.status !== 'EVALUATED') {
      failedCount += 1;
      perFixtureResults.push({
        id: fixture.id,
        compared: false,
        maxAbsDiff: null,
        passed: false,
        latencyMs: evalResult.latencyMs,
        reason: `${evalResult.reason}: ${evalResult.detail}`,
      });
      continue;
    }

    const refOutput = refFn(artifact, fixture.features);
    const diff = compareOutputs(evalResult.output, refOutput);
    comparedCount += 1;
    if (diff > overallMaxDiff) overallMaxDiff = diff;
    const passed = isFiniteNumber(diff) && diff <= tolerance;
    if (!passed) failedCount += 1;

    perFixtureResults.push({
      id: fixture.id,
      compared: true,
      maxAbsDiff: diff,
      passed,
      latencyMs: evalResult.latencyMs,
      reason: passed ? null : `DIFF_${diff}_EXCEEDS_TOL_${tolerance}`,
    });
  }

  const sortedLatencies = [...latencies].sort((a, b) => a - b);
  const avgLatencyMs =
    latencies.length > 0 ? latencies.reduce((a, b) => a + b, 0) / latencies.length : 0;
  const p95LatencyMs = computePercentile(sortedLatencies, 95);

  return {
    exportParityVersion: MODEL_EXPORT_PARITY_VERSION,
    runtimeFormat: RUNTIME_FORMAT_JSON_V1,
    deployToLiveTerminal: false,
    modelKind: artifact.modelKind,
    modelVersion: artifact.modelVersion,
    featureVersion: artifact.featureVersion,
    tolerance,
    sampleCount: fixtures.length,
    comparedCount,
    failedCount,
    maxAbsDiff: overallMaxDiff,
    parityPassed: fixtures.length > 0 && failedCount === 0 && overallMaxDiff <= tolerance,
    avgLatencyMs,
    p95LatencyMs,
    perFixtureResults,
    note: MODEL_EXPORT_HONESTY_NOTE,
  };
}
