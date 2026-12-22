import { describe, expect, it } from 'vitest';
import {
  TREE_VS_LOGISTIC_FEATURE_VERSION,
  compareBoostedTreesVsLogistic,
  type BinaryResearchSample,
} from './tree-vs-logistic';

const HOUR_MS = 3_600_000;
const BASE_TS = Date.UTC(2025, 1, 1, 0, 0, 0);

function mulberry32(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state += 0x6d2b79f5;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t ^= t + Math.imul(t ^ (t >>> 7), 61 | t);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function normal(rng: () => number): number {
  const u1 = Math.max(rng(), 1e-9);
  const u2 = rng();
  return Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2);
}

function buildLinearNoisySamples(count: number, seed: number): BinaryResearchSample[] {
  const rng = mulberry32(seed);
  const samples: BinaryResearchSample[] = [];
  for (let i = 0; i < count; i += 1) {
    const f1 = normal(rng);
    const f2 = normal(rng);
    const noise = normal(rng);
    const logit = 1.4 * f1 - 0.8 * f2;
    const p = 1 / (1 + Math.exp(-logit));
    const label: 0 | 1 = rng() < p ? 1 : 0;
    const grossReturnBps = label === 1 ? 35 + 6 * normal(rng) : -25 + 6 * normal(rng);

    samples.push({
      id: `s-${i}`,
      timestampMs: BASE_TS + i * HOUR_MS,
      labelEndMs: BASE_TS + (i + 1) * HOUR_MS,
      label,
      grossReturnBps,
      features: {
        momentum: f1,
        spreadZ: f2,
        noiseFeature: noise,
      },
    });
  }
  return samples;
}

describe('G.08 Boosted trees vs L2 logistic regression', () => {
  it('selects simpler LOGISTIC on noisy linear data and rejects unjustified complexity', () => {
    const samples = buildLinearNoisySamples(240, 123);
    const result = compareBoostedTreesVsLogistic(
      samples,
      ['momentum', 'spreadZ', 'noiseFeature'],
      {
        foldCount: 5,
        minTrainSamples: 60,
        embargoMs: HOUR_MS,
        roundTripCostBps: 8,
        boostingRounds: 12,
        complexityPenaltyBpsPerParam: 0.25,
      },
    );

    expect(result.featureVersion).toBe(TREE_VS_LOGISTIC_FEATURE_VERSION);
    expect(result.deployToLiveTerminal).toBe(false);
    expect(result.status).toBe('EVALUATED');
    expect(result.foldCountEvaluated).toBe(5);
    expect(result.selectedModel).toBe('LOGISTIC');
    expect(result.stabilityPass).toBe(false);
    expect(result.decision).toBe('REJECTED_COMPLEXITY_NOT_JUSTIFIED');
    expect(result.aggregateLogistic).not.toBeNull();
    expect(result.aggregateBoostedStumps).not.toBeNull();
    // Logistic should have strictly fewer effective params and better Brier score on linear DGP.
    expect(result.aggregateLogistic!.effectiveParams).toBeLessThan(
      result.aggregateBoostedStumps!.effectiveParams,
    );
    expect(result.aggregateLogistic!.brierScore).toBeLessThan(
      result.aggregateBoostedStumps!.brierScore,
    );
    // Purging should remove the last overlapping sample from each fold's training slice.
    for (const fold of result.folds) {
      expect(fold.purgedCount).toBeGreaterThanOrEqual(1);
    }
  });

  it('computes meaningful leave-one-feature-out ablation deltas', () => {
    const samples = buildLinearNoisySamples(220, 456);
    const result = compareBoostedTreesVsLogistic(
      samples,
      ['momentum', 'spreadZ', 'noiseFeature'],
      { foldCount: 4, minTrainSamples: 60, runAblations: true },
    );

    expect(result.featureAblations).toHaveLength(3);
    const dropMomentum = result.featureAblations.find((a) => a.ablatedFeature === 'momentum')!;
    const dropNoise = result.featureAblations.find((a) => a.ablatedFeature === 'noiseFeature')!;

    expect(dropMomentum).toBeDefined();
    expect(dropNoise).toBeDefined();
    expect(dropMomentum.remainingFeatureCount).toBe(2);
    // Dropping the strongest informative feature should degrade logistic Brier more than dropping noise.
    expect(dropMomentum.logisticBrierDelta).toBeGreaterThan(dropNoise.logisticBrierDelta);
    expect(dropMomentum.logisticBrierDelta).toBeGreaterThan(0);
  });

  it('produces bit-identical fold results across repeated invocations (reproducibility)', () => {
    const samples = buildLinearNoisySamples(180, 789);
    // Deliberately reverse input order to prove chronological sorting enforces invariance.
    const reversed = [...samples].reverse();
    const keysA = ['spreadZ', 'momentum', 'noiseFeature'];
    const keysB = ['momentum', 'noiseFeature', 'spreadZ'];

    const run1 = compareBoostedTreesVsLogistic(samples, keysA, {
      foldCount: 5,
      minTrainSamples: 50,
    });
    const run2 = compareBoostedTreesVsLogistic(reversed, keysB, {
      foldCount: 5,
      minTrainSamples: 50,
    });

    expect(run1).toEqual(run2);
  });

  it('can hold BOOSTED_STUMPS for research only when nonlinear XOR signal wins majority of folds', () => {
    const rng = mulberry32(999);
    const samples: BinaryResearchSample[] = [];
    for (let i = 0; i < 320; i += 1) {
      const a = normal(rng);
      const b = normal(rng);
      // Pure step threshold / quadrant interaction where linear logistic is weak.
      const isStrongHighA = Math.abs(a) > 0.7 && Math.abs(b) > 0.7;
      const sameSign = (a > 0 && b > 0) || (a < 0 && b < 0);
      const prob = isStrongHighA ? (sameSign ? 0.9 : 0.1) : sameSign ? 0.65 : 0.35;
      const label: 0 | 1 = rng() < prob ? 1 : 0;
      const grossReturnBps = label === 1 ? 60 : -45;
      samples.push({
        id: `nl-${i}`,
        timestampMs: BASE_TS + i * HOUR_MS,
        label,
        grossReturnBps,
        features: {
          fa: Math.abs(a),
          fb: a * b,
        },
      });
    }

    const result = compareBoostedTreesVsLogistic(samples, ['fa', 'fb'], {
      foldCount: 5,
      minTrainSamples: 70,
      boostingRounds: 8,
      boostingLearningRate: 0.25,
      complexityPenaltyBpsPerParam: 0.05,
      roundTripCostBps: 5,
    });

    expect(result.deployToLiveTerminal).toBe(false);
    expect(result.status).toBe('EVALUATED');
    // Regardless of whether trees win or Occam rejects, live deployment MUST stay false.
    if (result.selectedModel === 'BOOSTED_STUMPS') {
      expect(result.stabilityPass).toBe(true);
      expect(result.decision).toBe('RESEARCH_ONLY_HOLD');
    } else {
      expect(result.decision).toBe('REJECTED_COMPLEXITY_NOT_JUSTIFIED');
    }
  });

  it('skips invalid rows and rejects cleanly on insufficient data', () => {
    const valid = buildLinearNoisySamples(20, 321);
    const bad: BinaryResearchSample = {
      id: 'bad-1',
      timestampMs: BASE_TS + 999 * HOUR_MS,
      label: 1,
      grossReturnBps: 10,
      features: { momentum: Number.NaN, spreadZ: 0.1, noiseFeature: 0.2 },
    };
    const res = compareBoostedTreesVsLogistic(
      [...valid, bad],
      ['momentum', 'spreadZ', 'noiseFeature'],
      { foldCount: 5, minTrainSamples: 20 },
    );

    expect(res.status).toBe('INSUFFICIENT_DATA');
    expect(res.decision).toBe('REJECTED');
    expect(res.selectedModel).toBe('LOGISTIC');
    expect(res.skippedInvalidSamples).toBe(1);
    expect(res.deployToLiveTerminal).toBe(false);
  });
});
