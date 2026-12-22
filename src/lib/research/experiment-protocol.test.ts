import { describe, expect, it } from 'vitest';
import {
    EXPERIMENT_PROTOCOL_VERSION,
    applyStandardScaler,
    createWalkForwardSplits,
    fitStandardScalerOnTrainOnly,
    purgeOverlappingLabels,
    type ProtocolSampleV1,
} from './experiment-protocol';

interface FeatureSample extends ProtocolSampleV1 {
    readonly f1: number;
    readonly f2: number;
    readonly constFeat: number;
    readonly y: number;
}

const STEP_MS = 60_000;
const T0 = Date.UTC(2026, 6, 1, 0, 0, 0);

function buildSamples(count: number, labelSpanMs = 5 * STEP_MS): FeatureSample[] {
    return Array.from({ length: count }, (_, i) => ({
        id: `s-${String(i).padStart(3, '0')}`,
        labelStartMs: T0 + i * STEP_MS,
        labelEndMs: T0 + i * STEP_MS + labelSpanMs,
        f1: 10 + i * 0.5,
        f2: 100 - i * 2,
        constFeat: 42,
        y: i % 2 === 0 ? 1 : 0,
    }));
}

describe('E.07 experiment-protocol', () => {
    it('exports frozen E07-v1 protocol version', () => {
        expect(EXPERIMENT_PROTOCOL_VERSION).toBe('E07-v1');
    });

    it('purges every training sample whose [labelStartMs, labelEndMs] overlaps [evalStartMs - embargoMs, evalEndMs]', () => {
        const embargoMs = 2 * STEP_MS;
        const evalStartMs = T0 + 10 * STEP_MS;
        const evalEndMs = T0 + 15 * STEP_MS;
        const train: ProtocolSampleV1[] = [
            // Ends at T0 + 7m < T0 + 8m (evalStart - embargo) => KEEP
            { id: 'keep-early', labelStartMs: T0 + 1 * STEP_MS, labelEndMs: T0 + 7 * STEP_MS },
            // Ends exactly at T0 + 8m (touches embargo boundary) => DROP
            { id: 'drop-embargo-edge', labelStartMs: T0 + 2 * STEP_MS, labelEndMs: T0 + 8 * STEP_MS },
            // Overlaps start of eval => DROP
            { id: 'drop-overlap-start', labelStartMs: T0 + 5 * STEP_MS, labelEndMs: T0 + 11 * STEP_MS },
            // Spans completely across eval => DROP
            { id: 'drop-spanning', labelStartMs: T0 + 4 * STEP_MS, labelEndMs: T0 + 20 * STEP_MS },
            // Starts strictly after evalEnd => KEEP (no overlap with [evalStart-embargo, evalEnd])
            { id: 'keep-after', labelStartMs: T0 + 16 * STEP_MS, labelEndMs: T0 + 20 * STEP_MS },
        ];

        const purged = purgeOverlappingLabels(train, evalStartMs, evalEndMs, embargoMs);
        expect(purged.map((s) => s.id)).toEqual(['keep-early', 'keep-after']);
    });

    it('creates chronological walk-forward splits with zero label overlap and strictly isolated finalHoldout', () => {
        const samples = buildSamples(40, 4 * STEP_MS);
        const embargoMs = 2 * STEP_MS;

        const splits = createWalkForwardSplits(samples, {
            holdoutFraction: 0.2,
            foldCount: 3,
            initialTrainFraction: 0.5,
            calibrationSize: 4,
            stepSize: 4,
            embargoMs,
            mode: 'EXPANDING',
        });

        expect(splits.protocolVersion).toBe('E07-v1');
        expect(splits.totalSamples).toBe(40);
        expect(splits.finalHoldout).toHaveLength(8);
        expect(splits.developmentCount).toBe(32);
        expect(splits.folds.length).toBe(3);

        const holdoutIds = new Set(splits.finalHoldout.map((s) => s.id));
        expect(splits.finalHoldoutStartMs).toBe(samples[32].labelStartMs);

        for (const fold of splits.folds) {
            expect(fold.purgedCount).toBeGreaterThan(0);

            for (const calSample of fold.calibration) {
                expect(holdoutIds.has(calSample.id)).toBe(false);
                expect(calSample.labelStartMs).toBeLessThan(splits.finalHoldoutStartMs);
            }

            for (const trSample of fold.train) {
                expect(holdoutIds.has(trSample.id)).toBe(false);
                // Zero overlap with [evalStartMs - embargoMs, evalEndMs]
                const overlapsEval =
                    trSample.labelStartMs <= fold.evalEndMs &&
                    trSample.labelEndMs >= fold.evalStartMs - fold.embargoMs;
                expect(overlapsEval).toBe(false);
                // Zero overlap with [finalHoldoutStartMs - embargoMs, finalHoldoutEndMs]
                const overlapsHoldout =
                    trSample.labelStartMs <= splits.finalHoldoutEndMs &&
                    trSample.labelEndMs >= splits.finalHoldoutStartMs - fold.embargoMs;
                expect(overlapsHoldout).toBe(false);
            }
        }
    });

    it('fits standard scaler strictly on trainRows (unaffected by extreme val/holdout outliers) and guards zero std', () => {
        const trainRows: FeatureSample[] = [
            { id: 't1', labelStartMs: T0, labelEndMs: T0 + 1, f1: 10, f2: 20, constFeat: 7, y: 0 },
            { id: 't2', labelStartMs: T0 + 2, labelEndMs: T0 + 3, f1: 20, f2: 40, constFeat: 7, y: 1 },
            { id: 't3', labelStartMs: T0 + 4, labelEndMs: T0 + 5, f1: 30, f2: 60, constFeat: 7, y: 0 },
        ];
        const extremeValAndHoldout: FeatureSample[] = [
            {
                id: 'v1',
                labelStartMs: T0 + 6,
                labelEndMs: T0 + 7,
                f1: 1_000_000,
                f2: -999_999,
                constFeat: 999,
                y: 1,
            },
        ];

        const scaler = fitStandardScalerOnTrainOnly(trainRows, ['f1', 'f2', 'constFeat']);
        const scalerAfterRefitSameTrain = fitStandardScalerOnTrainOnly(
            [...trainRows],
            ['f1', 'f2', 'constFeat'],
        );
        expect(JSON.stringify(scaler)).toBe(JSON.stringify(scalerAfterRefitSameTrain));

        // Population mean of [10,20,30] is 20; std is sqrt(((100+0+100)/3)) = sqrt(200/3)
        expect(scaler.stats.f1.mean).toBeCloseTo(20, 10);
        expect(scaler.stats.f1.std).toBeCloseTo(Math.sqrt(200 / 3), 10);
        expect(scaler.stats.f1.isConstant).toBe(false);

        // Constant feature is flagged and guarded safely (never NaN / Infinity)
        expect(scaler.stats.constFeat.isConstant).toBe(true);
        expect(scaler.stats.constFeat.std).toBe(0);

        const scaledTrain = applyStandardScaler(trainRows, scaler);
        expect(scaledTrain[0].f1).toBeCloseTo(-10 / Math.sqrt(200 / 3), 10);
        expect(scaledTrain[1].f1).toBeCloseTo(0, 10);
        expect(scaledTrain[2].f1).toBeCloseTo(10 / Math.sqrt(200 / 3), 10);
        expect(scaledTrain[0].constFeat).toBe(0);

        // Scaling extreme val/holdout does NOT mutate train scaler or inputs
        const scaledVal = applyStandardScaler(extremeValAndHoldout, scaler);
        expect(Number.isFinite(scaledVal[0].f1)).toBe(true);
        expect(scaledVal[0].constFeat).toBe(0);
        expect(extremeValAndHoldout[0].f1).toBe(1_000_000);
        expect(scaler.stats.f1.mean).toBeCloseTo(20, 10);
    });

    it('guarantees future-data mutation invariance before cutoff timestamp t', () => {
        // Cutoff sits strictly after fold 0's calibration window (and well before final holdout).
        const original = buildSamples(40, 2 * STEP_MS);
        const cutoffIdx = 22; // T0 + 22m
        const cutoffMs = original[cutoffIdx].labelEndMs;

        const mutated = original.map((s) => {
            if (s.labelStartMs > cutoffMs) {
                // Aggressively mutate every future timestamp, feature, and label while staying > cutoffMs.
                return {
                    ...s,
                    labelStartMs: s.labelStartMs + 500 * STEP_MS,
                    labelEndMs: s.labelEndMs + 999 * STEP_MS,
                    f1: s.f1 * 10_000 + 777,
                    f2: -s.f2 * 5_000 - 333,
                    constFeat: -999_999,
                    y: s.y === 1 ? 0 : 1,
                };
            }
            return s;
        });

        const config = {
            holdoutFraction: 0.2,
            foldCount: 2,
            initialTrainFraction: 0.5, // 16 train samples in fold 0
            calibrationSize: 4, // samples 16..19 -> max labelEndMs = T0 + 21m < cutoffMs (T0 + 24m)
            stepSize: 4,
            embargoMs: 1 * STEP_MS,
            mode: 'EXPANDING' as const,
        };

        const splitsA = createWalkForwardSplits(original, config);
        const splitsB = createWalkForwardSplits(mutated, config);

        // Fold 0 boundaries, train set, calibration set, and purged ids are byte-identical!
        const fold0A = splitsA.folds[0];
        const fold0B = splitsB.folds[0];
        expect(JSON.stringify(fold0A)).toBe(JSON.stringify(fold0B));

        // Scaler fitted on fold 0 train is byte-identical!
        const scalerA = fitStandardScalerOnTrainOnly(fold0A.train, ['f1', 'f2', 'constFeat']);
        const scalerB = fitStandardScalerOnTrainOnly(fold0B.train, ['f1', 'f2', 'constFeat']);
        expect(JSON.stringify(scalerA)).toBe(JSON.stringify(scalerB));

        // Predictions / linear scores on every earlier row <= cutoffMs are byte-identical!
        const scaledEarlyA = applyStandardScaler(fold0A.calibration, scalerA);
        const scaledEarlyB = applyStandardScaler(fold0B.calibration, scalerB);
        const predict = (row: FeatureSample): number =>
            0.7 * row.f1 - 0.3 * row.f2 + 0.1 * row.constFeat;

        expect(JSON.stringify(scaledEarlyA)).toBe(JSON.stringify(scaledEarlyB));
        expect(JSON.stringify(scaledEarlyA.map(predict))).toBe(
            JSON.stringify(scaledEarlyB.map(predict)),
        );
    });
});
