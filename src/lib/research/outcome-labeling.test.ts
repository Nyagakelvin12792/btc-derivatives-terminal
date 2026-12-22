import { describe, expect, it } from 'vitest';
import {
    DEFAULT_OUTCOME_LABELING_SPEC,
    OUTCOME_LABELING_SCHEMA_VERSION,
    isExcludedOrUnresolvedLabel,
    isResolvedDirectionalLabel,
    labelLevelVisit,
    partitionOutcomeLabels,
    type LevelVisitBarV1,
    type OutcomeLabelingSpecV1,
} from './outcome-labeling';

const BAR_MS = 60_000;
const BASE_TS = Date.UTC(2026, 5, 1, 12, 0, 0);
const LEVEL_PRICE = 100_000;

function makeBars(
    specs: ReadonlyArray<{
        open?: number;
        high: number;
        low: number;
        close: number;
        volume?: number;
        isGap?: boolean;
        offsetBars?: number;
    }>,
): LevelVisitBarV1[] {
    return specs.map((s, idx) => {
        const slot = s.offsetBars ?? idx;
        const openTimeMs = BASE_TS + slot * BAR_MS;
        return {
            openTimeMs,
            closeTimeMs: openTimeMs + BAR_MS - 1,
            open: s.open ?? LEVEL_PRICE,
            high: s.high,
            low: s.low,
            close: s.close,
            volume: s.volume ?? 10,
            isGap: s.isGap,
        };
    });
}

function makeFlatBars(count: number): LevelVisitBarV1[] {
    return makeBars(
        Array.from({ length: count }, () => ({
            high: LEVEL_PRICE + 50,
            low: LEVEL_PRICE - 50,
            close: LEVEL_PRICE + 10,
        })),
    );
}

describe('E.06 outcome-labeling', () => {
    it('exports a frozen E06-v1 default specification with all required fields', () => {
        expect(OUTCOME_LABELING_SCHEMA_VERSION).toBe('E06-v1');
        expect(Object.isFrozen(DEFAULT_OUTCOME_LABELING_SPEC)).toBe(true);
        expect(DEFAULT_OUTCOME_LABELING_SPEC.schemaVersion).toBe('E06-v1');
        expect(DEFAULT_OUTCOME_LABELING_SPEC.approachSide).toBe('FROM_ABOVE');
        expect(DEFAULT_OUTCOME_LABELING_SPEC.targetBarrierBps).toBe(50);
        expect(DEFAULT_OUTCOME_LABELING_SPEC.invalidationBarrierBps).toBe(40);
        expect(DEFAULT_OUTCOME_LABELING_SPEC.consolidationBandBps).toBe(15);
        expect(DEFAULT_OUTCOME_LABELING_SPEC.horizonBars).toBe(12);
        expect(DEFAULT_OUTCOME_LABELING_SPEC.retestWindowBars).toBe(4);
        expect(DEFAULT_OUTCOME_LABELING_SPEC.minGapFreeCoverageRatio).toBe(0.9);
        expect(DEFAULT_OUTCOME_LABELING_SPEC.sameBarPolicy).toBe('CONSERVATIVE_LOSS');
        expect(DEFAULT_OUTCOME_LABELING_SPEC.roundTripCostBps).toBe(10);
    });

    it('hand-labels a clean REVERSAL (FROM_ABOVE) and computes exact gross/net bps', () => {
        const bars = makeFlatBars(12);
        // targetBarrierBps=50 on 100,000 => 100,500
        bars[2] = {
            ...bars[2],
            high: 100_520,
            low: 99_950,
            close: 100_480,
        };

        const result = labelLevelVisit(
            { id: 'v-rev', levelPrice: LEVEL_PRICE, visitTimeMs: BASE_TS },
            bars,
            DEFAULT_OUTCOME_LABELING_SPEC,
        );

        expect(result.label).toBe('REVERSAL');
        expect(result.isResolvedDirectional).toBe(true);
        expect(result.isResolved).toBe(true);
        expect(result.failedBreak).toBe(false);
        expect(result.sameBarAmbiguous).toBe(false);
        expect(result.exitBarIndex).toBe(2);
        expect(result.exitPrice).toBeCloseTo(100_500, 6);
        expect(result.grossReturnBps).toBeCloseTo(50, 6);
        expect(result.netReturnBps).toBeCloseTo(40, 6); // 50 - 10 roundTripCostBps
        expect(result.labelStartMs).toBe(BASE_TS);
        expect(result.labelEndMs).toBe(bars[2].closeTimeMs);
    });

    it('hand-labels a clean BREAKOUT_CONTINUATION (FROM_ABOVE) when invalidation holds', () => {
        const bars = makeFlatBars(12);
        // invalidationBarrierBps=40 on 100,000 => 99,600
        bars[1] = {
            ...bars[1],
            high: 99_980,
            low: 99_580,
            close: 99_620,
        };
        for (let i = 2; i < 12; i++) {
            bars[i] = {
                ...bars[i],
                high: 99_800,
                low: 99_500,
                close: 99_550,
            };
        }

        const result = labelLevelVisit(
            { id: 'v-bo', levelPrice: LEVEL_PRICE, visitTimeMs: BASE_TS },
            bars,
            DEFAULT_OUTCOME_LABELING_SPEC,
        );

        expect(result.label).toBe('BREAKOUT_CONTINUATION');
        expect(result.isResolvedDirectional).toBe(true);
        expect(result.failedBreak).toBe(false);
        expect(result.exitBarIndex).toBe(1);
        expect(result.exitPrice).toBeCloseTo(99_600, 6);
        expect(result.grossReturnBps).toBeCloseTo(-40, 6);
        expect(result.netReturnBps).toBeCloseTo(-50, 6); // -40 - 10
        expect(result.labelEndMs).toBe(bars[11].closeTimeMs);
    });

    it('hand-labels a clean FROM_BELOW REVERSAL (bounce down from resistance)', () => {
        const bars = makeFlatBars(12);
        // FROM_BELOW targetBarrierBps=50 => 99,500
        bars[3] = {
            ...bars[3],
            high: 100_100,
            low: 99_480,
            close: 99_520,
        };

        const spec: OutcomeLabelingSpecV1 = {
            ...DEFAULT_OUTCOME_LABELING_SPEC,
            approachSide: 'FROM_BELOW',
        };

        const result = labelLevelVisit(
            { id: 'v-rev-below', levelPrice: LEVEL_PRICE, visitTimeMs: BASE_TS },
            bars,
            spec,
        );

        expect(result.label).toBe('REVERSAL');
        expect(result.approachSide).toBe('FROM_BELOW');
        expect(result.exitPrice).toBeCloseTo(99_500, 6);
        expect(result.grossReturnBps).toBeCloseTo(50, 6);
        expect(result.netReturnBps).toBeCloseTo(40, 6);
    });

    it('hand-labels CONSOLIDATION when price stays between barriers and closes in band', () => {
        const bars = makeFlatBars(12);
        // All bars within +-5 bps and close +1 bps (inside 15 bps consolidationBandBps)
        const result = labelLevelVisit(
            { id: 'v-cons', levelPrice: LEVEL_PRICE, visitTimeMs: BASE_TS },
            bars,
            DEFAULT_OUTCOME_LABELING_SPEC,
        );

        expect(result.label).toBe('CONSOLIDATION');
        expect(result.isResolved).toBe(true);
        expect(result.isResolvedDirectional).toBe(false);
        expect(result.failedBreak).toBe(false);
        expect(result.grossReturnBps).toBeCloseTo(1, 6);
        expect(result.netReturnBps).toBeCloseTo(-9, 6);
    });

    it('hand-labels UNRESOLVED_TIMEOUT when neither barrier hits and close exits consolidation band', () => {
        const bars = makeFlatBars(12);
        // Closes +30 bps (outside 15 bps band, below 50 bps target barrier)
        bars[11] = {
            ...bars[11],
            high: 100_350,
            low: 100_050,
            close: 100_300,
        };

        const result = labelLevelVisit(
            { id: 'v-timeout', levelPrice: LEVEL_PRICE, visitTimeMs: BASE_TS },
            bars,
            DEFAULT_OUTCOME_LABELING_SPEC,
        );

        expect(result.label).toBe('UNRESOLVED_TIMEOUT');
        expect(result.isResolved).toBe(false);
        expect(result.isResolvedDirectional).toBe(false);
        expect(result.grossReturnBps).toBeNull();
        expect(result.netReturnBps).toBeNull();
        expect(result.terminalMoveBps).toBeCloseTo(30, 6);
    });

    it('detects failed break when price breaks invalidation barrier then reverses to target inside horizon', () => {
        const bars = makeFlatBars(12);
        // Bar 1 breaks down past 99,600 invalidation barrier
        bars[1] = {
            ...bars[1],
            high: 99_950,
            low: 99_550,
            close: 99_590,
        };
        // Bar 3 sweeps back up and hits target barrier 100,500
        bars[3] = {
            ...bars[3],
            high: 100_550,
            low: 99_980,
            close: 100_490,
        };

        const result = labelLevelVisit(
            { id: 'v-failed-break', levelPrice: LEVEL_PRICE, visitTimeMs: BASE_TS },
            bars,
            DEFAULT_OUTCOME_LABELING_SPEC,
        );

        expect(result.label).toBe('REVERSAL');
        expect(result.failedBreak).toBe(true);
        expect(result.exitBarIndex).toBe(3);
        expect(result.labelEndMs).toBe(bars[3].closeTimeMs);
        expect(result.grossReturnBps).toBeCloseTo(50, 6);
        expect(result.netReturnBps).toBeCloseTo(40, 6);
        expect(result.reason).toContain('Failed break');
    });

    it('handles same-bar barrier ambiguity under both CONSERVATIVE_LOSS and AMBIGUOUS_UNRESOLVED policies', () => {
        const bars = makeFlatBars(12);
        bars[1] = {
            ...bars[1],
            high: 100_550, // >= 100,500 target
            low: 99_550, // <= 99,600 invalidation
            close: 100_100,
        };

        const conservative = labelLevelVisit(
            { id: 'v-ambig-c', levelPrice: LEVEL_PRICE, visitTimeMs: BASE_TS },
            bars,
            {
                ...DEFAULT_OUTCOME_LABELING_SPEC,
                sameBarPolicy: 'CONSERVATIVE_LOSS',
            },
        );
        expect(conservative.sameBarAmbiguous).toBe(true);
        expect(conservative.label).toBe('BREAKOUT_CONTINUATION');
        expect(conservative.grossReturnBps).toBeCloseTo(-40, 6);
        expect(conservative.netReturnBps).toBeCloseTo(-50, 6);

        const unresolved = labelLevelVisit(
            { id: 'v-ambig-u', levelPrice: LEVEL_PRICE, visitTimeMs: BASE_TS },
            bars,
            {
                ...DEFAULT_OUTCOME_LABELING_SPEC,
                sameBarPolicy: 'AMBIGUOUS_UNRESOLVED',
            },
        );
        expect(unresolved.sameBarAmbiguous).toBe(true);
        expect(unresolved.label).toBe('UNRESOLVED_TIMEOUT');
        expect(unresolved.isResolved).toBe(false);
        expect(unresolved.grossReturnBps).toBeNull();
        expect(unresolved.netReturnBps).toBeNull();
    });

    it('flags overlapping visits based on previousLabelEndMs or explicit flag', () => {
        const bars = makeFlatBars(12);
        const byPreviousEnd = labelLevelVisit(
            {
                id: 'v-ov-1',
                levelPrice: LEVEL_PRICE,
                visitTimeMs: BASE_TS,
                previousLabelEndMs: BASE_TS + 2 * BAR_MS,
            },
            bars,
        );
        expect(byPreviousEnd.overlappingVisit).toBe(true);

        const nonOverlapping = labelLevelVisit(
            {
                id: 'v-ov-2',
                levelPrice: LEVEL_PRICE,
                visitTimeMs: BASE_TS,
                previousLabelEndMs: BASE_TS - 1,
            },
            bars,
        );
        expect(nonOverlapping.overlappingVisit).toBe(false);

        const explicit = labelLevelVisit(
            {
                id: 'v-ov-3',
                levelPrice: LEVEL_PRICE,
                visitTimeMs: BASE_TS,
                overlappingVisit: true,
            },
            bars,
        );
        expect(explicit.overlappingVisit).toBe(true);
    });

    it('excludes missing-data gaps as EXCLUDED_GAP and partitions unresolved/excluded strictly', () => {
        const bars = makeFlatBars(12);
        // Mark 3 bars as explicit gaps => 9/12 = 75% < 90% minGapFreeCoverageRatio
        bars[2] = { ...bars[2], isGap: true };
        bars[3] = { ...bars[3], isGap: true };
        bars[4] = { ...bars[4], isGap: true };

        const gapped = labelLevelVisit(
            { id: 'v-gap', levelPrice: LEVEL_PRICE, visitTimeMs: BASE_TS },
            bars,
        );
        expect(gapped.label).toBe('EXCLUDED_GAP');
        expect(gapped.isResolved).toBe(false);
        expect(gapped.grossReturnBps).toBeNull();
        expect(gapped.netReturnBps).toBeNull();
        expect(gapped.coverageRatio).toBeCloseTo(0.75, 6);

        // Also detect missing timestamp slot jump inside window
        const skippedSlotBars = makeBars([
            { high: 100_040, low: 99_960, close: 100_010, offsetBars: 0 },
            { high: 100_040, low: 99_960, close: 100_010, offsetBars: 1 },
            // 5 missing bars here (slots 2..6)
            { high: 100_040, low: 99_960, close: 100_010, offsetBars: 7 },
            { high: 100_040, low: 99_960, close: 100_010, offsetBars: 8 },
            { high: 100_040, low: 99_960, close: 100_010, offsetBars: 9 },
        ]);
        const jumped = labelLevelVisit(
            {
                id: 'v-jump',
                levelPrice: LEVEL_PRICE,
                visitTimeMs: BASE_TS,
                expectedBarIntervalMs: BAR_MS,
            },
            skippedSlotBars,
        );
        expect(jumped.label).toBe('EXCLUDED_GAP');
        expect(jumped.coverageRatio).toBeCloseTo(5 / 12, 6);

        const rev = labelLevelVisit(
            { id: 'v-ok', levelPrice: LEVEL_PRICE, visitTimeMs: BASE_TS },
            makeBars(
                Array.from({ length: 12 }, (_, idx) => ({
                    high: idx === 1 ? 100_600 : 100_040,
                    low: 99_960,
                    close: 100_010,
                })),
            ),
        );
        const cons = labelLevelVisit(
            { id: 'v-cons', levelPrice: LEVEL_PRICE, visitTimeMs: BASE_TS },
            makeFlatBars(12),
        );
        const timeout = labelLevelVisit(
            { id: 'v-to', levelPrice: LEVEL_PRICE, visitTimeMs: BASE_TS },
            makeBars(
                Array.from({ length: 12 }, (_, idx) => ({
                    high: 100_350,
                    low: 99_960,
                    close: idx === 11 ? 100_300 : 100_010,
                })),
            ),
        );

        const partition = partitionOutcomeLabels([rev, cons, timeout, gapped]);
        expect(partition.resolvedDirectional.map((x) => x.visitId)).toEqual(['v-ok']);
        expect(partition.consolidation.map((x) => x.visitId)).toEqual(['v-cons']);
        expect(partition.resolvedAll.map((x) => x.visitId)).toEqual(['v-ok', 'v-cons']);
        expect(partition.unresolved.map((x) => x.visitId)).toEqual(['v-to']);
        expect(partition.excluded.map((x) => x.visitId)).toEqual(['v-gap']);
        expect(partition.excludedOrUnresolved.map((x) => x.visitId)).toEqual([
            'v-to',
            'v-gap',
        ]);
        expect(isResolvedDirectionalLabel('REVERSAL')).toBe(true);
        expect(isResolvedDirectionalLabel('CONSOLIDATION')).toBe(false);
        expect(isExcludedOrUnresolvedLabel('EXCLUDED_GAP')).toBe(true);
        expect(isExcludedOrUnresolvedLabel('UNRESOLVED_TIMEOUT')).toBe(true);
    });
});
