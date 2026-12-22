import { describe, expect, it } from 'vitest';
import {
  HAWKES_FEATURE_VERSION,
  LIQUIDATION_UNAVAILABLE_NOTICE,
  evaluateHawkesAtTimestamp,
  evaluateHawkesIntensity,
} from './hawkes-intensity';

const BASE_TS = Date.UTC(2025, 2, 1, 12, 0, 0);

function buildConstantRateArrivals(count: number, spacingMs: number): number[] {
  return Array.from({ length: count }, (_, i) => BASE_TS + i * spacingMs);
}

function buildBurstyClusteredArrivals(): number[] {
  const timestamps: number[] = [];
  // Sparse background trades across 120 seconds, plus two tight micro-bursts.
  for (let s = 0; s < 120; s += 15) {
    timestamps.push(BASE_TS + s * 1000);
  }
  // Burst 1 around t = 30s: 15 trades within 1.5s.
  for (let i = 0; i < 15; i += 1) {
    timestamps.push(BASE_TS + 30_000 + i * 100);
  }
  // Burst 2 around t = 85s: 20 trades within 1.0s.
  for (let i = 0; i < 20; i += 1) {
    timestamps.push(BASE_TS + 85_000 + i * 50);
  }
  return timestamps;
}

describe('G.09 Exponential-kernel Hawkes intensity', () => {
  it('matches the exact closed-form formula including simultaneous timestamp exclusion', () => {
    const timestamps = [BASE_TS, BASE_TS, BASE_TS + 1000, BASE_TS + 2500];
    const params = { mu: 0.4, alpha: 1.0, beta: 2.0 };
    const result = evaluateHawkesIntensity(timestamps, params);

    expect(result.featureVersion).toBe(HAWKES_FEATURE_VERSION);
    expect(result.deployToLiveTerminal).toBe(false);
    expect(result.isStable).toBe(true);
    expect(result.branchingRatio).toBeCloseTo(0.5, 10);
    expect(result.expectedStationaryRatePerSec).toBeCloseTo(0.8, 10);

    // First two arrivals share BASE_TS, so strictly t_j < t_i means both have intensity = mu.
    expect(result.pointIntensities[0].intensityPerSec).toBeCloseTo(0.4, 10);
    expect(result.pointIntensities[1].intensityPerSec).toBeCloseTo(0.4, 10);

    // Third arrival at +1.0s sees TWO prior arrivals at BASE_TS.
    const expectedAt1s = 0.4 + 2 * 1.0 * Math.exp(-2.0 * 1.0);
    expect(result.pointIntensities[2].intensityPerSec).toBeCloseTo(expectedAt1s, 10);
    expect(evaluateHawkesAtTimestamp(timestamps, BASE_TS + 1000, params)).toBeCloseTo(
      expectedAt1s,
      10,
    );

    // Fourth arrival at +2.5s sees two at 0s and one at 1.0s.
    const expectedAt25s =
      0.4 + 2 * 1.0 * Math.exp(-2.0 * 2.5) + 1.0 * Math.exp(-2.0 * 1.5);
    expect(result.pointIntensities[3].intensityPerSec).toBeCloseTo(expectedAt25s, 10);
  });

  it('distinguishes bursty clustered arrivals from quiet constant-rate arrivals vs tape speed', () => {
    const params = { mu: 0.3, alpha: 1.4, beta: 2.0, tapeSpeedWindowMs: 10_000 };
    const bursty = evaluateHawkesIntensity(buildBurstyClusteredArrivals(), params);
    const quiet = evaluateHawkesIntensity(buildConstantRateArrivals(43, 2_800), params);

    expect(bursty.status).toBe('EVALUATED');
    expect(quiet.status).toBe('EVALUATED');
    expect(bursty.burstClassification).toBe('BURSTY_CLUSTERED');
    expect(quiet.burstClassification).toBe('CONSTANT_OR_REGULAR');

    // Same approximate total trade count (~43 trades over ~120s), dramatically different burst metrics.
    expect(bursty.peakIntensityPerMin).toBeGreaterThan(quiet.peakIntensityPerMin * 4);
    expect(bursty.intensityBurstRatio).toBeGreaterThan(quiet.intensityBurstRatio * 2);
    expect(bursty.interArrivalCv!).toBeGreaterThan(1.5);
    expect(quiet.interArrivalCv!).toBeLessThan(0.1);
    expect(bursty.logLikelihoodGainVsPoisson!).toBeGreaterThan(
      quiet.logLikelihoodGainVsPoisson!,
    );
    expect(bursty.peakTapeSpeedPerMin).toBeGreaterThan(quiet.peakTapeSpeedPerMin);
  });

  it('triggers stationarity/stability fail-closed guard when branchingRatio >= 1', () => {
    const timestamps = buildBurstyClusteredArrivals();
    const unstable = evaluateHawkesIntensity(timestamps, {
      mu: 0.5,
      alpha: 2.5,
      beta: 2.0,
      maxIntensityCapPerSec: 10,
    });

    expect(unstable.branchingRatio).toBeCloseTo(1.25, 10);
    expect(unstable.isStable).toBe(false);
    expect(unstable.stabilityStatus).toBe('UNSTABLE_SUPERCRITICAL');
    expect(unstable.expectedStationaryRatePerSec).toBeNull();
    expect(unstable.decision).toBe('REJECTED');
    expect(unstable.deployToLiveTerminal).toBe(false);
    expect(unstable.intensityCappedCount).toBeGreaterThan(0);
    expect(unstable.peakIntensityPerSec).toBeLessThanOrEqual(10);
    expect(unstable.hawkesLogLikelihood).toBeNull();
    expect(unstable.dataGaps.some((g) => g.includes('Stationarity guard'))).toBe(true);

    // Exact boundary alpha / beta === 1.0 must also be rejected as non-stationary.
    const critical = evaluateHawkesIntensity(timestamps, {
      mu: 0.5,
      alpha: 2.0,
      beta: 2.0,
    });
    expect(critical.branchingRatio).toBeCloseTo(1.0, 10);
    expect(critical.isStable).toBe(false);
    expect(critical.decision).toBe('REJECTED');
  });

  it('enforces the critical liquidation safety invariant when feed is omitted, empty, or invalid', () => {
    const trades = buildBurstyClusteredArrivals();

    const omitted = evaluateHawkesIntensity(trades);
    expect(omitted.liquidationIntensity).toBeNull();
    expect(omitted.liquidationStatus).toBe('UNAVAILABLE');
    expect(omitted.liquidationNotice).toBe(LIQUIDATION_UNAVAILABLE_NOTICE);

    const empty = evaluateHawkesIntensity(trades, { observedLiquidationTimestampsMs: [] });
    expect(empty.liquidationIntensity).toBeNull();
    expect(empty.liquidationStatus).toBe('UNAVAILABLE');
    expect(empty.liquidationNotice).toBe(LIQUIDATION_UNAVAILABLE_NOTICE);

    const nulled = evaluateHawkesIntensity(trades, { observedLiquidationTimestampsMs: null });
    expect(nulled.liquidationIntensity).toBeNull();
    expect(nulled.liquidationStatus).toBe('UNAVAILABLE');
    expect(nulled.liquidationNotice).toBe(LIQUIDATION_UNAVAILABLE_NOTICE);

    const invalidOnly = evaluateHawkesIntensity(trades, {
      observedLiquidationTimestampsMs: [Number.NaN],
    });
    expect(invalidOnly.liquidationIntensity).toBeNull();
    expect(invalidOnly.liquidationStatus).toBe('UNAVAILABLE');
    expect(invalidOnly.liquidationNotice).toBe(LIQUIDATION_UNAVAILABLE_NOTICE);
  });

  it('evaluates observed liquidation feed separately only when valid timestamps are supplied', () => {
    const trades = buildBurstyClusteredArrivals();
    const liqFeed = [BASE_TS + 30_200, BASE_TS + 30_400, BASE_TS + 30_700, BASE_TS + 85_100];

    const res = evaluateHawkesIntensity(trades, {
      mu: 0.3,
      alpha: 1.0,
      beta: 2.0,
      observedLiquidationTimestampsMs: liqFeed,
    });

    expect(res.liquidationStatus).toBe('OBSERVED_FEED_EVALUATED');
    expect(res.liquidationIntensity).not.toBeNull();
    expect(res.liquidationIntensity!.eventCount).toBe(4);
    expect(res.tradeCount).toBe(trades.length);
    expect(res.deployToLiveTerminal).toBe(false);
    expect(res.liquidationNotice).not.toBe(LIQUIDATION_UNAVAILABLE_NOTICE);
  });
});
