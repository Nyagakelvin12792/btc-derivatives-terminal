import { describe, expect, it } from 'vitest';
import {
  DEFAULT_PARITY_TOLERANCE,
  MODEL_ARTIFACT_SCHEMA_VERSION,
  MODEL_EXPORT_PARITY_VERSION,
  RUNTIME_FORMAT_JSON_V1,
  evaluateArtifactDeterministic,
  parseModelArtifact,
  serializeModelArtifact,
  verifyCrossRuntimeParity,
  type HarRvArtifactV1,
  type LogisticMultinomialArtifactV1,
  type ParityFixtureInput,
} from './model-export-parity';

const NOW_MS = Date.UTC(2026, 0, 15, 12, 0, 0);

function makeLogisticArtifact(): LogisticMultinomialArtifactV1 {
  return {
    schemaVersion: MODEL_ARTIFACT_SCHEMA_VERSION,
    runtimeFormat: RUNTIME_FORMAT_JSON_V1,
    exportParityVersion: MODEL_EXPORT_PARITY_VERSION,
    deployToLiveTerminal: false,
    artifactId: 'btc-logistic-research-001',
    modelKind: 'LOGISTIC_MULTINOMIAL',
    modelVersion: 'logistic-1.2.0',
    featureVersion: 'G03-v1',
    features: [
      { name: 'ofi_zscore', unit: 'sigma' },
      { name: 'vwap_dist_bps', unit: 'bps' },
      { name: 'gamma_share_pct', unit: 'pct' },
    ],
    scaler: {
      mean: [0.1, -12.5, 22.0],
      std: [1.2, 35.0, 9.5],
    },
    classes: ['REVERSAL', 'BREAKOUT_CONTINUATION', 'CONSOLIDATION'],
    weights: [
      [0.85, -0.45, 0.3],
      [-0.6, 0.72, -0.15],
      [-0.25, -0.27, -0.15],
    ],
    intercepts: [0.25, -0.1, -0.15],
    outputUnit: 'probability',
    trainedAtIso: '2026-01-10T00:00:00.000Z',
    maxInputAgeMs: 60_000,
    calibrationStatus: 'UNVALIDATED_RESEARCH_ONLY',
    notes: 'Offline research export test fixture.',
  };
}

function makeHarRvArtifact(): HarRvArtifactV1 {
  return {
    schemaVersion: MODEL_ARTIFACT_SCHEMA_VERSION,
    runtimeFormat: RUNTIME_FORMAT_JSON_V1,
    exportParityVersion: MODEL_EXPORT_PARITY_VERSION,
    deployToLiveTerminal: false,
    artifactId: 'btc-har-rv-research-001',
    modelKind: 'HAR_RV',
    modelVersion: 'har-rv-1.0.0',
    featureVersion: 'G07-HAR-RV-v1',
    features: [
      { name: 'rv_d', unit: 'pct_annualized' },
      { name: 'rv_w', unit: 'pct_annualized' },
      { name: 'rv_m', unit: 'pct_annualized' },
    ],
    scaler: {
      mean: [42.0, 44.5, 46.0],
      std: [14.0, 11.0, 9.0],
    },
    intercept: 45.2,
    weights: [3.8, 5.1, 2.7],
    forecastFloor: 0.0001,
    outputUnit: 'pct_annualized',
    horizonDays: 1,
    trainedAtIso: '2026-01-10T00:00:00.000Z',
    maxInputAgeMs: 86_400_000,
    calibrationStatus: 'CALIBRATED_OFFLINE_ONLY',
    notes: 'Offline HAR-RV export test fixture.',
  };
}

describe('G.11 model export & cross-runtime parity', () => {
  it('round-trips LOGISTIC_MULTINOMIAL and HAR_RV JSON artifacts with honest metadata', () => {
    const logArtifact = makeLogisticArtifact();
    const logJson = serializeModelArtifact(logArtifact);
    const logParsed = parseModelArtifact(logJson);
    expect(logParsed.ok).toBe(true);
    if (logParsed.ok) {
      expect(logParsed.artifact).toEqual(logArtifact);
      expect(logParsed.artifact.runtimeFormat).toBe('JSON_COEFFICIENTS_V1');
      expect(logParsed.artifact.deployToLiveTerminal).toBe(false);
    }

    const harArtifact = makeHarRvArtifact();
    const harJson = serializeModelArtifact(harArtifact);
    const harParsed = parseModelArtifact(harJson);
    expect(harParsed.ok).toBe(true);
    if (harParsed.ok) {
      expect(harParsed.artifact).toEqual(harArtifact);
      expect(harParsed.artifact.runtimeFormat).toBe('JSON_COEFFICIENTS_V1');
      expect(harParsed.artifact.deployToLiveTerminal).toBe(false);
    }
  });

  it('passes exact cross-runtime parity (< 1e-9) and latency budget for LOGISTIC_MULTINOMIAL', () => {
    const artifact = makeLogisticArtifact();
    const fixtures: ParityFixtureInput[] = Array.from({ length: 50 }, (_, idx) => ({
      id: `log-fx-${idx}`,
      inputTimestampMs: NOW_MS - idx * 500,
      features: {
        ofi_zscore: -3 + idx * 0.12,
        vwap_dist_bps: -150 + idx * 6.5,
        gamma_share_pct: 5 + idx * 0.9,
      },
    }));

    const report = verifyCrossRuntimeParity(serializeModelArtifact(artifact), fixtures, {
      nowMs: NOW_MS,
      tolerance: DEFAULT_PARITY_TOLERANCE,
      expectedModelVersion: 'logistic-1.2.0',
      expectedFeatureVersion: 'G03-v1',
    });

    expect(report.exportParityVersion).toBe(MODEL_EXPORT_PARITY_VERSION);
    expect(report.runtimeFormat).toBe(RUNTIME_FORMAT_JSON_V1);
    expect(report.deployToLiveTerminal).toBe(false);
    expect(report.sampleCount).toBe(50);
    expect(report.comparedCount).toBe(50);
    expect(report.failedCount).toBe(0);
    expect(report.maxAbsDiff).toBeLessThan(1e-9);
    expect(report.parityPassed).toBe(true);
    expect(report.avgLatencyMs).toBeLessThan(5);
    expect(report.p95LatencyMs).toBeLessThan(10);
  });

  it('passes exact cross-runtime parity (< 1e-9) and floor behavior for HAR_RV', () => {
    const artifact = makeHarRvArtifact();
    const fixtures: ParityFixtureInput[] = [
      {
        id: 'har-normal-1',
        inputTimestampMs: NOW_MS - 1_000,
        features: { rv_d: 40, rv_w: 45, rv_m: 50 },
      },
      {
        id: 'har-high-vol',
        inputTimestampMs: NOW_MS - 2_000,
        features: { rv_d: 95, rv_w: 80, rv_m: 68 },
      },
      {
        // Drives raw forecast negative to exercise floor clamping in both runtimes.
        id: 'har-floor-clamp',
        inputTimestampMs: NOW_MS - 3_000,
        features: { rv_d: -200, rv_w: -200, rv_m: -200 },
      },
      ...Array.from({ length: 27 }, (_, idx) => ({
        id: `har-sweep-${idx}`,
        inputTimestampMs: NOW_MS - (idx + 4) * 1_000,
        features: {
          rv_d: 20 + idx * 2.5,
          rv_w: 22 + idx * 2.1,
          rv_m: 25 + idx * 1.8,
        },
      })),
    ];

    const report = verifyCrossRuntimeParity(artifact, fixtures, {
      nowMs: NOW_MS,
      tolerance: 1e-9,
      expectedModelVersion: 'har-rv-1.0.0',
      expectedFeatureVersion: 'G07-HAR-RV-v1',
    });

    expect(report.sampleCount).toBe(30);
    expect(report.comparedCount).toBe(30);
    expect(report.failedCount).toBe(0);
    expect(report.maxAbsDiff).toBeLessThan(1e-9);
    expect(report.parityPassed).toBe(true);
    expect(report.avgLatencyMs).toBeLessThan(5);
    expect(report.p95LatencyMs).toBeLessThan(10);

    const floorEval = evaluateArtifactDeterministic({
      artifactOrJson: artifact,
      features: { rv_d: -200, rv_w: -200, rv_m: -200 },
      inputTimestampMs: NOW_MS - 1_000,
      nowMs: NOW_MS,
    });
    expect(floorEval.status).toBe('EVALUATED');
    if (floorEval.status === 'EVALUATED' && floorEval.output.modelKind === 'HAR_RV') {
      expect(floorEval.output.floorApplied).toBe(true);
      expect(floorEval.output.forecast).toBe(artifact.forecastFloor);
    }
  });

  it('triggers fail-closed FALLBACK_DETERMINISTIC on missing, non-finite, stale, future, version mismatch, and corrupt inputs', () => {
    const artifact = makeLogisticArtifact();
    const validFeatures = {
      ofi_zscore: 0.5,
      vwap_dist_bps: -20,
      gamma_share_pct: 28,
    };

    // Missing feature
    const missing = evaluateArtifactDeterministic({
      artifactOrJson: artifact,
      features: { ofi_zscore: 0.5, vwap_dist_bps: -20 },
      inputTimestampMs: NOW_MS - 1_000,
      nowMs: NOW_MS,
    });
    expect(missing.status).toBe('FALLBACK_DETERMINISTIC');
    expect(missing.output).toBeNull();
    expect(missing.reason).toBe('MISSING_FEATURE');

    // Non-finite input
    const nonFinite = evaluateArtifactDeterministic({
      artifactOrJson: artifact,
      features: { ...validFeatures, ofi_zscore: Number.NaN },
      inputTimestampMs: NOW_MS - 1_000,
      nowMs: NOW_MS,
    });
    expect(nonFinite.status).toBe('FALLBACK_DETERMINISTIC');
    expect(nonFinite.output).toBeNull();
    expect(nonFinite.reason).toBe('NON_FINITE_INPUT');

    // Stale timestamp
    const stale = evaluateArtifactDeterministic({
      artifactOrJson: artifact,
      features: validFeatures,
      inputTimestampMs: NOW_MS - artifact.maxInputAgeMs - 1,
      nowMs: NOW_MS,
    });
    expect(stale.status).toBe('FALLBACK_DETERMINISTIC');
    expect(stale.output).toBeNull();
    expect(stale.reason).toBe('STALE_INPUT');

    // Future timestamp
    const future = evaluateArtifactDeterministic({
      artifactOrJson: artifact,
      features: validFeatures,
      inputTimestampMs: NOW_MS + 100,
      nowMs: NOW_MS,
    });
    expect(future.status).toBe('FALLBACK_DETERMINISTIC');
    expect(future.output).toBeNull();
    expect(future.reason).toBe('FUTURE_INPUT_TIMESTAMP');

    // Invalid timestamp
    const badTs = evaluateArtifactDeterministic({
      artifactOrJson: artifact,
      features: validFeatures,
      inputTimestampMs: Number.POSITIVE_INFINITY,
      nowMs: NOW_MS,
    });
    expect(badTs.status).toBe('FALLBACK_DETERMINISTIC');
    expect(badTs.output).toBeNull();
    expect(badTs.reason).toBe('INVALID_TIMESTAMP');

    // modelVersion mismatch
    const badModelVer = evaluateArtifactDeterministic({
      artifactOrJson: artifact,
      features: validFeatures,
      inputTimestampMs: NOW_MS - 1_000,
      nowMs: NOW_MS,
      expectedModelVersion: 'logistic-9.9.9',
    });
    expect(badModelVer.status).toBe('FALLBACK_DETERMINISTIC');
    expect(badModelVer.output).toBeNull();
    expect(badModelVer.reason).toBe('MODEL_VERSION_MISMATCH');

    // featureVersion mismatch
    const badFeatureVer = evaluateArtifactDeterministic({
      artifactOrJson: artifact,
      features: validFeatures,
      inputTimestampMs: NOW_MS - 1_000,
      nowMs: NOW_MS,
      expectedFeatureVersion: 'G99-v9',
    });
    expect(badFeatureVer.status).toBe('FALLBACK_DETERMINISTIC');
    expect(badFeatureVer.output).toBeNull();
    expect(badFeatureVer.reason).toBe('FEATURE_VERSION_MISMATCH');

    // Corrupt JSON
    const corruptJson = evaluateArtifactDeterministic({
      artifactOrJson: '{not valid json',
      features: validFeatures,
      inputTimestampMs: NOW_MS - 1_000,
      nowMs: NOW_MS,
    });
    expect(corruptJson.status).toBe('FALLBACK_DETERMINISTIC');
    expect(corruptJson.output).toBeNull();
    expect(corruptJson.reason).toBe('CORRUPT_ARTIFACT');

    // NaN weights must throw on serialize and fail closed on evaluate
    const nanArtifact: LogisticMultinomialArtifactV1 = {
      ...artifact,
      weights: [
        [Number.NaN, -0.45, 0.3],
        [-0.6, 0.72, -0.15],
        [-0.25, -0.27, -0.15],
      ],
    };
    expect(() => serializeModelArtifact(nanArtifact)).toThrow();
    const nanEval = evaluateArtifactDeterministic({
      artifactOrJson: nanArtifact,
      features: validFeatures,
      inputTimestampMs: NOW_MS - 1_000,
      nowMs: NOW_MS,
    });
    expect(nanEval.status).toBe('FALLBACK_DETERMINISTIC');
    expect(nanEval.output).toBeNull();
    expect(nanEval.reason).toBe('CORRUPT_ARTIFACT');

    // Attempting to flip deployToLiveTerminal: true must be rejected
    const unsafeRaw = JSON.stringify({ ...artifact, deployToLiveTerminal: true });
    expect(parseModelArtifact(unsafeRaw).ok).toBe(false);
    const unsafeEval = evaluateArtifactDeterministic({
      artifactOrJson: unsafeRaw,
      features: validFeatures,
      inputTimestampMs: NOW_MS - 1_000,
      nowMs: NOW_MS,
    });
    expect(unsafeEval.status).toBe('FALLBACK_DETERMINISTIC');
    expect(unsafeEval.reason).toBe('CORRUPT_ARTIFACT');
  });
});
