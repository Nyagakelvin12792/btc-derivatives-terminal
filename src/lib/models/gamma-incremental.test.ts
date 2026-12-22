import { describe, expect, it } from 'vitest';
import {
    DEALER_SIGN_ASSUMPTIONS,
    GAMMA_INCREMENTAL_VERSION,
    evaluateGammaIncrementalValue,
    type GammaMatchedVisit,
    type WallRank,
} from './gamma-incremental';

function createRng(seed: number): () => number {
    let state = seed >>> 0;
    return () => {
        state = (1664525 * state + 1013904223) >>> 0;
        return state / 4294967296;
    };
}

function buildControlledVisits(count: number, seed = 42): GammaMatchedVisit[] {
    const rng = createRng(seed);
    const visits: GammaMatchedVisit[] = [];
    const ranks: WallRank[] = ['C1', 'C2', 'P1', 'P2'];

    for (let i = 0; i < count; i += 1) {
        const wallRank = ranks[i % ranks.length];
        const baselineScore = (rng() - 0.5) * 0.4; // weak price-only signal
        const concentrationPct = 10 + rng() * 85;
        const competitionRatio = 0.2 + rng() * 3.8;
        const migrated = rng() > 0.55;
        const isCall = wallRank === 'C1' || wallRank === 'C2';
        const callGamma = isCall ? 40 + rng() * 120 : 5 + rng() * 25;
        const putGamma = isCall ? 5 + rng() * 25 : 40 + rng() * 120;

        // Controlled data-generating process where gamma structure drives hold outcome:
        // high concentration, high competition ratio, non-migrated, and positive net sign under CALL_POS_PUT_NEG_ASSUMPTION.
        const signedNorm = (callGamma - putGamma) / (callGamma + putGamma);
        const latent =
            0.05 * baselineScore +
            0.05 * (concentrationPct - 50) +
            0.9 * (competitionRatio - 1.5) -
            1.4 * (migrated ? 1 : 0) +
            1.1 * signedNorm;
        const holdProb = 1 / (1 + Math.exp(-latent));
        const held = rng() < holdProb;

        visits.push({
            id: `v-${String(i).padStart(3, '0')}`,
            timestampMs: 1700000000000 + i * 60_000,
            regime: i % 2 === 0 ? 'RANGE' : 'EXPANSION',
            wallRank,
            held,
            baselineScore,
            concentrationPct,
            competitionRatio,
            migrated,
            callGamma,
            putGamma,
        });
    }
    return visits;
}

describe('gamma-incremental (G.04)', () => {
    it('returns INSUFFICIENT_EVIDENCE when matched sample size < minSamples (default 30)', () => {
        const small = buildControlledVisits(29, 7);
        const res = evaluateGammaIncrementalValue(small);

        expect(res.featureVersion).toBe(GAMMA_INCREMENTAL_VERSION);
        expect(res.status).toBe('INSUFFICIENT_EVIDENCE');
        expect(res.decision).toBe('RESEARCH_ONLY_HOLD');
        expect(res.deployToLiveTerminal).toBe(false);
        expect(res.evidenceAssessment).toBe('INSUFFICIENT_EVIDENCE');
        expect(res.matchedSampleCount).toBe(29);
        expect(res.minSamplesRequired).toBe(30);
        expect(res.baselineMetrics).toBeNull();
        expect(res.assumptionSensitivity).toHaveLength(0);
        expect(res.signSensitivitySpreadBrier).toBeNull();
        expect(res.dataGaps.some((g) => g.includes('below minSamples threshold'))).toBe(true);
        expect(res.uncertaintyNotice.length).toBeGreaterThan(20);
    });

    it('excludes visits with hasGammaSnapshot === false from matched count', () => {
        const visits = buildControlledVisits(32, 11).map((v, idx) =>
            idx < 5 ? { ...v, hasGammaSnapshot: false } : v,
        );
        const res = evaluateGammaIncrementalValue(visits);

        expect(res.totalVisitsProvided).toBe(32);
        expect(res.matchedSampleCount).toBe(27);
        expect(res.excludedUnmatchedCount).toBe(5);
        expect(res.status).toBe('INSUFFICIENT_EVIDENCE');
        expect(res.deployToLiveTerminal).toBe(false);
    });

    it('evaluates incremental gamma value vs baseline across all 3 dealer sign assumptions', () => {
        const visits = buildControlledVisits(120, 123);
        const res = evaluateGammaIncrementalValue(visits, { folds: 5 });

        expect(res.status).toBe('EVALUATED');
        expect(res.decision).toBe('RESEARCH_ONLY_HOLD');
        expect(res.deployToLiveTerminal).toBe(false);
        expect(res.matchedSampleCount).toBe(120);
        expect(res.foldsUsed).toBe(5);
        expect(res.baselineMetrics).not.toBeNull();

        expect(res.assumptionSensitivity.map((a) => a.assumption)).toEqual([
            ...DEALER_SIGN_ASSUMPTIONS,
        ]);

        const primary = res.assumptionSensitivity.find(
            (a) => a.assumption === 'CALL_POS_PUT_NEG_ASSUMPTION',
        )!;
        const inverted = res.assumptionSensitivity.find(
            (a) => a.assumption === 'INVERTED_CALL_NEG_PUT_POS',
        )!;
        const grossOnly = res.assumptionSensitivity.find((a) => a.assumption === 'GROSS_ONLY')!;

        expect(primary.usedRankProxyForSign).toBe(false);
        expect(inverted.usedRankProxyForSign).toBe(false);
        expect(grossOnly.usedRankProxyForSign).toBe(false);
        expect(grossOnly.meanEffectiveSignedGamma).toBe(0);
        expect(primary.meanEffectiveSignedGamma).toBeCloseTo(
            -inverted.meanEffectiveSignedGamma,
            10,
        );

        // Controlled gamma-driven fixture should outperform the weak price-only baseline
        expect(primary.deltaBrier).toBeGreaterThan(0.05);
        expect(primary.deltaLogLoss).toBeGreaterThan(0.1);
        expect(primary.deltaAuc).not.toBeNull();
        expect(primary.deltaAuc as number).toBeGreaterThan(0.15);
        expect(primary.gammaBeatsBaselineOnBrier).toBe(true);
        expect(primary.gammaBeatsBaselineOnLogLoss).toBe(true);
        expect(res.signSensitivitySpreadBrier).not.toBeNull();
    });

    it('separates wall rank (C1/P1 vs C2/P2) from empirical hold frequency without conflation', () => {
        // Deliberately make C2 and P2 hold MORE frequently than C1 and P1
        const visits: GammaMatchedVisit[] = [];
        for (let i = 0; i < 40; i += 1) {
            const rank: WallRank =
                i < 10 ? 'C1' : i < 20 ? 'C2' : i < 30 ? 'P1' : 'P2';
            const held =
                rank === 'C1'
                    ? i % 10 < 2 // 20%
                    : rank === 'C2'
                        ? (i - 10) < 8 // 80%
                        : rank === 'P1'
                            ? (i - 20) < 3 // 30%
                            : (i - 30) < 9; // 90%

            visits.push({
                id: `rk-${i}`,
                timestampMs: 1700000000000 + i * 60_000,
                wallRank: rank,
                held,
                baselineScore: i % 2 === 0 ? 0.5 : -0.5,
                concentrationPct: rank === 'C1' || rank === 'P1' ? 75 : 35,
                competitionRatio: rank === 'C1' || rank === 'P1' ? 2.5 : 1.1,
                migrated: false,
            });
        }

        const res = evaluateGammaIncrementalValue(visits);
        const byRank = new Map(res.wallRankBreakdown.map((r) => [r.rank, r]));

        expect(byRank.get('C1')?.rankIsNotProbability).toBe(true);
        expect(byRank.get('C2')?.rankIsNotProbability).toBe(true);
        expect(byRank.get('C1')?.empiricalHoldRate).toBeCloseTo(0.2, 6);
        expect(byRank.get('C2')?.empiricalHoldRate).toBeCloseTo(0.8, 6);
        expect(byRank.get('P1')?.empiricalHoldRate).toBeCloseTo(0.3, 6);
        expect(byRank.get('P2')?.empiricalHoldRate).toBeCloseTo(0.9, 6);
        expect(res.rankConflationAudit.rankIsNotProbability).toBe(true);
        expect(res.rankConflationAudit.primaryExceedsSecondaryCalls).toBe(false);
        expect(res.rankConflationAudit.primaryExceedsSecondaryPuts).toBe(false);
        expect(res.rankConflationAudit.ranksOrderedByEmpiricalHoldRate).toEqual([
            'P2',
            'C2',
            'P1',
            'C1',
        ]);
        expect(res.dataGaps.some((g) => g.includes('rank-based sign proxy'))).toBe(true);
    });

    it('reports NO_INCREMENTAL_GAIN when gamma features are pure noise and outcome follows baseline', () => {
        const rng = createRng(99);
        const visits: GammaMatchedVisit[] = [];
        for (let i = 0; i < 80; i += 1) {
            const baselineScore = (rng() - 0.5) * 6;
            const held = rng() < 1 / (1 + Math.exp(-baselineScore));
            visits.push({
                id: `noise-${i}`,
                timestampMs: 1700000000000 + i * 60_000,
                wallRank: i % 2 === 0 ? 'C1' : 'P1',
                held,
                baselineScore,
                concentrationPct: rng() * 100,
                competitionRatio: rng() * 4,
                migrated: rng() > 0.5,
                callGamma: 10 + rng() * 50,
                putGamma: 10 + rng() * 50,
            });
        }

        const res = evaluateGammaIncrementalValue(visits, { minImprovementDelta: 0.01 });
        expect(res.status).toBe('EVALUATED');
        expect(res.decision).toBe('RESEARCH_ONLY_HOLD');
        expect(res.deployToLiveTerminal).toBe(false);
        expect(res.evidenceAssessment).toBe('NO_INCREMENTAL_GAIN');
    });

    it('is deterministic regardless of input array ordering', () => {
        const visits = buildControlledVisits(60, 2025);
        const reversed = [...visits].reverse();
        const a = evaluateGammaIncrementalValue(visits);
        const b = evaluateGammaIncrementalValue(reversed);
        expect(a).toEqual(b);
    });
});
