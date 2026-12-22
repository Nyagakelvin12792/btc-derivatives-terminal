import { describe, expect, it } from 'vitest';
import {
  HAR_RV_FEATURE_VERSION,
  compareHarRvWithMatchedIv,
  evaluateHarRvOutOfSample,
  fitHarRvModel,
  predictHarRv,
  type DailyRvObservation,
} from './har-rv';

const DAY_MS = 86_400_000;
const BASE_TS = Date.UTC(2025, 0, 1, 0, 0, 0);

function mulberry32(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state += 0x6d2b79f5;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t ^= t + Math.imul(t ^ (t >>> 7), 61 | t);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function generateSyntheticHarSeries(
  days: number,
  options?: {
    b0?: number;
    bD?: number;
    bW?: number;
    bM?: number;
    noiseStd?: number;
    seed?: number;
    weeklyWindow?: 5 | 7;
    monthlyWindow?: 22 | 30;
    regimeShockAmp?: number;
  },
): DailyRvObservation[] {
  const b0 = options?.b0 ?? 4.0;
  const bD = options?.bD ?? 0.25;
  const bW = options?.bW ?? 0.40;
  const bM = options?.bM ?? 0.25;
  const noiseStd = options?.noiseStd ?? 1.2;
  const weeklyWindow = options?.weeklyWindow ?? 7;
  const monthlyWindow = options?.monthlyWindow ?? 30;
  const regimeShockAmp = options?.regimeShockAmp ?? 0;
  const rng = mulberry32(options?.seed ?? 42);

  const values: number[] = [];
  for (let i = 0; i < monthlyWindow; i += 1) {
    // Seed initial history with mild oscillations around 40% RV.
    values.push(40 + 8 * Math.sin(i * 0.45));
  }

  for (let t = monthlyWindow; t < days; t += 1) {
    const rvD = values[t - 1];
    const rvW =
      values.slice(t - weeklyWindow, t).reduce((a, b) => a + b, 0) / weeklyWindow;
    const rvM =
      values.slice(t - monthlyWindow, t).reduce((a, b) => a + b, 0) / monthlyWindow;
    // Box-Muller deterministic normal noise.
    const u1 = Math.max(rng(), 1e-9);
    const u2 = rng();
    const z = Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2);
    const regimeShock = regimeShockAmp > 0 && t % 37 === 0 ? regimeShockAmp : 0;
    const nextVal = Math.max(12, b0 + bD * rvD + bW * rvW + bM * rvM + noiseStd * z + regimeShock);
    values.push(nextVal);
  }

  return values.map((rvPct, idx) => ({
    timestampMs: BASE_TS + idx * DAY_MS,
    rvPct,
  }));
}

describe('G.07 HAR-RV model', () => {
  it('recovers coefficients closely on a synthetic persistent HAR series', () => {
    const series = generateSyntheticHarSeries(1500, {
      b0: 4.0,
      bD: 0.25,
      bW: 0.40,
      bM: 0.25,
      noiseStd: 3.0,
      seed: 101,
    });
    const fit = fitHarRvModel(series, {
      horizonDays: 1,
      weeklyWindowDays: 7,
      monthlyWindowDays: 30,
      ridgeLambda: 1e-6,
    });

    expect(fit.featureVersion).toBe(HAR_RV_FEATURE_VERSION);
    expect(fit.deployToLiveTerminal).toBe(false);
    expect(fit.decision).toBe('RESEARCH_ONLY_HOLD');
    expect(fit.status).toBe('FIT_COMPLETE');
    expect(fit.missingIntervalCount).toBe(0);
    expect(fit.coefficients).not.toBeNull();
    expect(fit.inSampleRmse).not.toBeNull();
    expect(fit.inSampleQlike).not.toBeNull();
    expect(fit.forecastNextRvPct).not.toBeNull();
    expect(fit.forecastOriginTimestampMs).toBe(series[series.length - 1].timestampMs);
    expect(fit.forecastTargetEndTimestampMs).toBe(series[series.length - 1].timestampMs + DAY_MS);

    const c = fit.coefficients!;
    // In-sample RMSE should match DGP noise std (~3.0) and recover positive HAR structure.
    expect(fit.inSampleRmse!).toBeLessThan(3.5);
    expect(c.bD).toBeCloseTo(0.25, 1);
    expect(c.bW).toBeCloseTo(0.40, 1);
    expect(c.bM).toBeCloseTo(0.25, 1);
    expect(c.bD + c.bW + c.bM).toBeCloseTo(0.9, 1);

    const manual = predictHarRv(c, 50, 45, 40);
    expect(manual).toBeCloseTo(c.b0 + c.bD * 50 + c.bW * 45 + c.bM * 40, 10);
    expect(predictHarRv(c, Number.NaN, 45, 40)).toBeNull();
  });

  it('beats simple persistence baseline on RMSE and QLIKE out-of-sample for HAR DGP', () => {
    const series = generateSyntheticHarSeries(280, {
      b0: 5.0,
      bD: 0.20,
      bW: 0.45,
      bM: 0.25,
      noiseStd: 1.5,
      seed: 202,
    });
    const oos = evaluateHarRvOutOfSample(series, {
      horizonDays: 1,
      weeklyWindowDays: 7,
      monthlyWindowDays: 30,
      trainFraction: 0.65,
    });

    expect(oos.deployToLiveTerminal).toBe(false);
    expect(oos.status).toBe('EVALUATED');
    expect(oos.purgedTrainCount).toBe(1);
    expect(oos.harRv.rmse).not.toBeNull();
    expect(oos.persistence.rmse).not.toBeNull();
    expect(oos.harRv.qlike).not.toBeNull();
    expect(oos.persistence.qlike).not.toBeNull();
    expect(oos.beatsPersistenceOnRmse).toBe(true);
    expect(oos.beatsPersistenceOnQlike).toBe(true);
    expect(oos.beatsPersistence).toBe(true);
    expect(oos.rmseDeltaVsPersistence!).toBeLessThan(0);
    expect(oos.qlikeDeltaVsPersistence!).toBeLessThan(0);
    expect(oos.decision).toBe('RESEARCH_ONLY_HOLD');
    expect(oos.predictions.length).toBe(oos.testRowCount);
  });

  it('handles missing intervals and omitted timestamps honestly without future imputation', () => {
    const full = generateSyntheticHarSeries(180, { seed: 303 });
    // Remove day 100 completely and mark day 120 as null, day 125 as non-positive.
    const withGaps = full
      .filter((_, idx) => idx !== 100)
      .map((pt, idx) => {
        if (pt.timestampMs === BASE_TS + 120 * DAY_MS) {
          return { ...pt, rvPct: null };
        }
        if (pt.timestampMs === BASE_TS + 125 * DAY_MS) {
          return { ...pt, rvPct: -5 };
        }
        // Keep everything else intact.
        return idx >= 0 ? pt : pt;
      });

    const fit = fitHarRvModel(withGaps, {
      horizonDays: 5,
      weeklyWindowDays: 5,
      monthlyWindowDays: 22,
    });

    expect(fit.deployToLiveTerminal).toBe(false);
    expect(fit.missingIntervalCount).toBe(3);
    expect(fit.skippedMissingFeatureCount).toBeGreaterThanOrEqual(22);
    expect(fit.skippedMissingTargetCount).toBeGreaterThan(0);
    expect(fit.dataGaps.some((g) => g.includes('without imputation'))).toBe(true);

    // Multi-horizon OOS should purge train rows whose target crosses the test start origin.
    const oos = evaluateHarRvOutOfSample(withGaps, {
      horizonDays: 5,
      weeklyWindowDays: 5,
      monthlyWindowDays: 22,
      trainFraction: 0.7,
    });
    expect(oos.purgedTrainCount).toBe(5);
    expect(oos.missingIntervalCount).toBe(3);
  });

  it('rejects insufficient data cleanly and fails closed on horizon mismatch', () => {
    const shortSeries = generateSyntheticHarSeries(35, { seed: 404 });
    const fit = fitHarRvModel(shortSeries, { minTrainSamples: 20 });
    expect(fit.status).toBe('INSUFFICIENT_DATA');
    expect(fit.decision).toBe('REJECTED');
    expect(fit.coefficients).toBeNull();
    expect(fit.deployToLiveTerminal).toBe(false);

    const oos = evaluateHarRvOutOfSample(shortSeries, { minTrainSamples: 20 });
    expect(oos.status).toBe('INSUFFICIENT_DATA');
    expect(oos.decision).toBe('REJECTED');
  });

  it('compares HAR-RV forecast against matched IV and rejects mismatched horizons', () => {
    const rich = compareHarRvWithMatchedIv(50, 62, 7, 7);
    expect(rich.status).toBe('MATCHED');
    expect(rich.horizonMatched).toBe(true);
    expect(rich.vrpSpreadPct).toBeCloseTo(12, 8);
    expect(rich.vrpVarianceSpread).toBeCloseTo(0.62 * 0.62 - 0.5 * 0.5, 8);
    expect(rich.vrpRatio).toBeCloseTo(1.24, 8);
    expect(rich.ivRegime).toBe('IV_RICH');
    expect(rich.deployToLiveTerminal).toBe(false);
    expect(rich.decision).toBe('RESEARCH_ONLY_HOLD');

    const cheap = compareHarRvWithMatchedIv(65, 55, 30);
    expect(cheap.ivRegime).toBe('IV_CHEAP');
    expect(cheap.vrpSpreadPct).toBeCloseTo(-10, 8);

    const mismatch = compareHarRvWithMatchedIv(50, 62, 7, 30);
    expect(mismatch.status).toBe('HORIZON_MISMATCH');
    expect(mismatch.horizonMatched).toBe(false);
    expect(mismatch.vrpSpreadPct).toBeNull();
    expect(mismatch.vrpRatio).toBeNull();
    expect(mismatch.decision).toBe('REJECTED');

    const invalid = compareHarRvWithMatchedIv(null, 62, 7);
    expect(invalid.status).toBe('INVALID_INPUT');
    expect(invalid.vrpSpreadPct).toBeNull();
    expect(invalid.decision).toBe('REJECTED');
  });

  it('rejects HAR-RV when a pure random-walk series favors persistence', () => {
    const rng = mulberry32(777);
    const rw: DailyRvObservation[] = [];
    let level = 120;
    for (let t = 0; t < 240; t += 1) {
      const u1 = Math.max(rng(), 1e-9);
      const u2 = rng();
      const shock = 1.5 * Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2);
      level += shock;
      rw.push({ timestampMs: BASE_TS + t * DAY_MS, rvPct: level });
    }
    const oos = evaluateHarRvOutOfSample(rw, { horizonDays: 1, trainFraction: 0.6 });
    expect(oos.status).toBe('EVALUATED');
    expect(oos.deployToLiveTerminal).toBe(false);
    expect(oos.beatsPersistence).toBe(false);
    expect(oos.decision).toBe('REJECTED');
  });
});
