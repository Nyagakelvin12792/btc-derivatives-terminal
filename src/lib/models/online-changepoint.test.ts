import { describe, expect, it } from 'vitest';
import {
    ONLINE_CHANGEPOINT_VERSION,
    detectOnlineChangePoints,
} from './online-changepoint';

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

describe('online-changepoint (G.06)', () => {
    it('detects synthetic upward mean shift promptly with bounded delay and zero false alarms', () => {
        const rng = createRng(101);
        const cp = 60;
        const series: number[] = [];
        for (let t = 0; t < 120; t += 1) {
            const mean = t < cp ? 0 : 3.0;
            series.push(mean + 0.8 * nextNormal(rng));
        }

        const res = detectOnlineChangePoints(series, {
            warmupSamples: 25,
            knownChangePointIndex: cp,
        });

        expect(res.featureVersion).toBe(ONLINE_CHANGEPOINT_VERSION);
        expect(res.decision).toBe('RESEARCH_ONLY_HOLD');
        expect(res.deployToLiveTerminal).toBe(false);
        expect(res.sampleCount).toBe(120);
        expect(res.falseAlarmCount).toBe(0);
        expect(res.detectionDelay).not.toBeNull();
        expect(res.detectionDelay as number).toBeGreaterThanOrEqual(0);
        expect(res.detectionDelay as number).toBeLessThanOrEqual(6);

        const firstAlertIdx = res.changePointIndices[0];
        expect(firstAlertIdx).toBe(cp + (res.detectionDelay as number));
        expect(res.steps[firstAlertIdx].alert).toBe(true);
        expect(res.steps[firstAlertIdx].direction).toBe('UP');
        expect(res.steps[firstAlertIdx].score).toBeGreaterThanOrEqual(1);
    });

    it('detects synthetic downward mean shift with DOWN direction', () => {
        const rng = createRng(202);
        const cp = 55;
        const series: number[] = [];
        for (let t = 0; t < 110; t += 1) {
            const mean = t < cp ? 10 : 6.5;
            series.push(mean + 0.7 * nextNormal(rng));
        }

        const res = detectOnlineChangePoints(series, {
            warmupSamples: 25,
            knownChangePointIndex: cp,
        });

        expect(res.falseAlarmCount).toBe(0);
        expect(res.detectionDelay).not.toBeNull();
        expect(res.detectionDelay as number).toBeLessThanOrEqual(6);
        const firstAlertIdx = res.changePointIndices[0];
        expect(res.steps[firstAlertIdx].direction).toBe('DOWN');
    });

    it('detects synthetic variance break as VOLATILITY alert', () => {
        const rng = createRng(303);
        const cp = 70;
        const series: number[] = [];
        for (let t = 0; t < 140; t += 1) {
            const std = t < cp ? 1.0 : 4.5;
            series.push(std * nextNormal(rng));
        }

        const res = detectOnlineChangePoints(series, {
            warmupSamples: 30,
            knownChangePointIndex: cp,
        });

        expect(res.falseAlarmCount).toBe(0);
        expect(res.detectionDelay).not.toBeNull();
        expect(res.detectionDelay as number).toBeLessThanOrEqual(12);
        const volAlerts = res.steps.filter((s) => s.alert && s.direction === 'VOLATILITY');
        expect(volAlerts.length).toBeGreaterThanOrEqual(1);
        expect(volAlerts[0].index).toBeGreaterThanOrEqual(cp);
    });

    it('produces zero false alarms on quiet stationary series and constant series', () => {
        const rng = createRng(404);
        const quietStationary = Array.from({ length: 200 }, () => nextNormal(rng));
        const quietRes = detectOnlineChangePoints(quietStationary, { warmupSamples: 30 });

        expect(quietRes.changePointIndices).toEqual([]);
        expect(quietRes.falseAlarmCount).toBe(0);
        expect(quietRes.detectionDelay).toBeNull();

        const constant = Array.from({ length: 80 }, () => 65000);
        const constRes = detectOnlineChangePoints(constant, { warmupSamples: 20 });

        expect(constRes.changePointIndices).toEqual([]);
        expect(constRes.falseAlarmCount).toBe(0);
        expect(constRes.steps.every((s) => Number.isFinite(s.score))).toBe(true);
    });

    it('satisfies strict future-data mutation invariance at every cutoff t', () => {
        const rng = createRng(505);
        const original = Array.from({ length: 120 }, (_, t) =>
            (t < 75 ? 0 : 4.0) + 0.9 * nextNormal(rng),
        );

        const baseRes = detectOnlineChangePoints(original, { warmupSamples: 20 });

        for (const cutoff of [10, 19, 20, 45, 74, 75, 90]) {
            const mutated = original.map((val, idx) =>
                idx > cutoff ? (idx % 2 === 0 ? 1000 : -1000) : val,
            );
            const mutRes = detectOnlineChangePoints(mutated, { warmupSamples: 20 });

            expect(JSON.stringify(mutRes.steps.slice(0, cutoff + 1))).toBe(
                JSON.stringify(baseRes.steps.slice(0, cutoff + 1)),
            );
        }
    });
});
