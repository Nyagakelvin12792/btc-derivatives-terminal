import { describe, expect, it } from 'vitest';
import {
    VWAP_MEAN_REVERSION_VERSION,
    compareMeanReversionByRegime,
    estimateVwapMeanReversion,
} from './vwap-mean-reversion';

function createRng(seed: number): () => number {
    let state = seed >>> 0;
    return () => {
        state = (1664525 * state + 1013904223) >>> 0;
        return state / 4294967296;
    };
}

function nextNormal(rng: () => number): number {
    const u1 = Math.max(1e-12, rng());
    const u2 = rng();
    return Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2);
}

function simulateOuSeries(
    n: number,
    phi: number,
    equilibrium: number,
    noiseStd: number,
    seed: number,
): number[] {
    const rng = createRng(seed);
    const out: number[] = [equilibrium + 2 * noiseStd];
    const c = equilibrium * (1 - phi);
    for (let t = 1; t < n; t += 1) {
        out.push(c + phi * out[t - 1] + noiseStd * nextNormal(rng));
    }
    return out;
}

describe('vwap-mean-reversion (G.05)', () => {
    it('recovers accurate kappa and half-life on a known reverting OU series', () => {
        const truePhi = 0.85;
        const trueKappa = -Math.log(truePhi);
        const trueHalfLife = Math.log(2) / trueKappa;
        const series = simulateOuSeries(1500, truePhi, 0, 1.0, 42);

        const res = estimateVwapMeanReversion(series, { barDurationMs: 60_000 });

        expect(res.featureVersion).toBe(VWAP_MEAN_REVERSION_VERSION);
        expect(res.decision).toBe('RESEARCH_ONLY_HOLD');
        expect(res.deployToLiveTerminal).toBe(false);
        expect(res.status).toBe('MEAN_REVERTING');
        expect(res.phi).not.toBeNull();
        expect(res.kappa).not.toBeNull();
        expect(res.halfLifeBars).not.toBeNull();
        expect(res.halfLifeMs).not.toBeNull();
        expect(res.equilibriumMean).not.toBeNull();

        expect(Math.abs((res.phi as number) - truePhi)).toBeLessThan(0.03);
        expect(Math.abs((res.kappa as number) - trueKappa)).toBeLessThan(0.04);
        expect(Math.abs((res.halfLifeBars as number) - trueHalfLife)).toBeLessThan(1.0);
        expect(res.halfLifeMs).toBeCloseTo((res.halfLifeBars as number) * 60_000, 6);
        expect(res.unitRootTStat as number).toBeLessThan(-5);
    });

    it('suppresses halfLifeBars to null for trending and random-walk series', () => {
        // Pure linear trend: AR(1) slope phi = 1.0 exactly
        const linearTrend = Array.from({ length: 60 }, (_, i) => i * 2.5);
        const trendRes = estimateVwapMeanReversion(linearTrend);

        expect(trendRes.status).toBe('UNSUPPORTED_NON_REVERTING');
        expect(trendRes.phi).toBeCloseTo(1.0, 10);
        expect(trendRes.kappa).toBeNull();
        expect(trendRes.halfLifeBars).toBeNull();
        expect(trendRes.halfLifeMs).toBeNull();
        expect(trendRes.equilibriumMean).toBeNull();
        expect(trendRes.deployToLiveTerminal).toBe(false);

        // Long near-unit-root series where sample phi falls in [maxPhiForReversion, 1.0]
        const nearUnitRoot = simulateOuSeries(1500, 0.997, 0, 1.0, 77);
        const rwRes = estimateVwapMeanReversion(nearUnitRoot, { maxPhiForReversion: 0.98 });
        expect(rwRes.phi as number).toBeGreaterThanOrEqual(0.98);
        expect(rwRes.phi as number).toBeLessThanOrEqual(1.0);
        expect(rwRes.status).toBe('UNSUPPORTED_NON_REVERTING');
        expect(rwRes.halfLifeBars).toBeNull();
        expect(rwRes.kappa).toBeNull();
    });

    it('suppresses halfLifeBars to null for non-positive oscillatory AR(1) slopes (phi <= 0)', () => {
        const oscillating = Array.from({ length: 50 }, (_, i) => (i % 2 === 0 ? 1 : -1));
        const res = estimateVwapMeanReversion(oscillating);

        expect(res.status).toBe('UNSUPPORTED_NON_REVERTING');
        expect(res.phi as number).toBeLessThan(0);
        expect(res.kappa).toBeNull();
        expect(res.halfLifeBars).toBeNull();
        expect(res.deployToLiveTerminal).toBe(false);
    });

    it('flags explosive AR(1) series (phi > 1.0) as UNSTABLE and suppresses halfLifeBars', () => {
        const explosive: number[] = [1.0];
        for (let t = 1; t < 30; t += 1) {
            explosive.push(1.08 * explosive[t - 1]);
        }

        const res = estimateVwapMeanReversion(explosive);

        expect(res.status).toBe('UNSTABLE');
        expect(res.phi).toBeCloseTo(1.08, 10);
        expect(res.kappa).toBeNull();
        expect(res.halfLifeBars).toBeNull();
        expect(res.equilibriumMean).toBeNull();
        expect(res.decision).toBe('RESEARCH_ONLY_HOLD');
        expect(res.deployToLiveTerminal).toBe(false);
    });

    it('handles insufficient data and constant zero-variance series safely', () => {
        const shortRes = estimateVwapMeanReversion([1, 2, 3, 4, 5], { minSamples: 20 });
        expect(shortRes.status).toBe('INSUFFICIENT_DATA');
        expect(shortRes.halfLifeBars).toBeNull();
        expect(shortRes.phi).toBeNull();

        const constantRes = estimateVwapMeanReversion(Array(30).fill(5));
        expect(constantRes.status).toBe('UNSUPPORTED_NON_REVERTING');
        expect(constantRes.halfLifeBars).toBeNull();
        expect(constantRes.phi).toBeNull();
    });

    it('compares mean reversion across regimes deterministically', () => {
        const fastRange = simulateOuSeries(600, 0.5, 0, 1.0, 11);
        const slowRange = simulateOuSeries(600, 0.9, 0, 1.0, 22);
        const trend = Array.from({ length: 120 }, (_, i) => i * 1.5);
        const explosive = Array.from({ length: 30 }, (_, i) => Math.pow(1.05, i));

        const comp = compareMeanReversionByRegime([
            { regime: 'TREND', deviations: trend },
            { regime: 'SLOW_RANGE', deviations: slowRange },
            { regime: 'EXPLOSIVE', deviations: explosive },
            { regime: 'FAST_RANGE', deviations: fastRange },
        ]);

        expect(comp.featureVersion).toBe(VWAP_MEAN_REVERSION_VERSION);
        expect(comp.decision).toBe('RESEARCH_ONLY_HOLD');
        expect(comp.deployToLiveTerminal).toBe(false);
        expect(comp.regimes.map((r) => r.regime)).toEqual([
            'EXPLOSIVE',
            'FAST_RANGE',
            'SLOW_RANGE',
            'TREND',
        ]);
        expect(comp.meanRevertingRegimeCount).toBe(2);
        expect(comp.nonRevertingRegimeCount).toBe(1);
        expect(comp.unstableRegimeCount).toBe(1);
        expect(comp.fastestMeanRevertingRegime).toBe('FAST_RANGE');
        expect(comp.slowestMeanRevertingRegime).toBe('SLOW_RANGE');
        expect(comp.halfLifeSpreadBars).not.toBeNull();
        expect(comp.halfLifeSpreadBars as number).toBeGreaterThan(3);
        expect(comp.regimeDependent).toBe(true);
    });
});
