import type { TerrainSurfaceCell } from '@/lib/terrain/types';
import type { MetricConfig } from './metric';

export interface RenderSample {
    strike: number;
    dte: number;
    value: number;
    observed: boolean;
    observedWeight: number;
    sourceCell: TerrainSurfaceCell;
}

export interface RenderGrid {
    samples: RenderSample[][];
    strikeSamples: number[];
    dteSamples: number[];
}

export function buildInterpolatedRenderGrid(
    surfaceGrid: readonly TerrainSurfaceCell[][],
    metric: MetricConfig,
    strikeSampleCount: number,
    dteSampleCount: number
): RenderGrid {
    const rows = surfaceGrid.length;
    const columns = surfaceGrid[0]?.length ?? 0;
    if (rows === 0 || columns === 0) {
        return { samples: [], strikeSamples: [], dteSamples: [] };
    }

    const strikeAxis = surfaceGrid[0].map((cell) => cell.strike);
    const dteAxis = surfaceGrid.map((row) => row[0]?.dte ?? 0);
    const strikeSamples = sampleDomain(strikeAxis, Math.max(2, strikeSampleCount));
    const dteSamples = sampleDomain(dteAxis, Math.max(2, dteSampleCount));

    return {
        strikeSamples,
        dteSamples,
        samples: dteSamples.map((dte) => strikeSamples.map((strike) => {
            const sample = interpolateObservedCell(surfaceGrid, strikeAxis, dteAxis, strike, dte, metric);
            return {
                strike,
                dte,
                value: sample.value,
                observed: sample.observed,
                observedWeight: sample.observedWeight,
                sourceCell: nearestCell(surfaceGrid, strikeAxis, dteAxis, strike, dte),
            };
        })),
    };
}

export function interpolateObservedCell(
    surfaceGrid: readonly TerrainSurfaceCell[][],
    strikeAxis: readonly number[],
    dteAxis: readonly number[],
    strike: number,
    dte: number,
    metric: MetricConfig
): { value: number; observed: boolean; observedWeight: number } {
    const x = bracketAxis(strikeAxis, strike);
    const z = bracketAxis(dteAxis, dte);

    const corners: Array<{ cell: TerrainSurfaceCell | undefined; weight: number }> = [
        { cell: surfaceGrid[z.lower]?.[x.lower], weight: (1 - x.weight) * (1 - z.weight) },
        { cell: surfaceGrid[z.lower]?.[x.upper], weight: x.weight * (1 - z.weight) },
        { cell: surfaceGrid[z.upper]?.[x.lower], weight: (1 - x.weight) * z.weight },
        { cell: surfaceGrid[z.upper]?.[x.upper], weight: x.weight * z.weight },
    ];

    let weightedSum = 0;
    let observedWeight = 0;

    for (const corner of corners) {
        if (!corner.cell || corner.cell.observed !== true) continue;
        const val = metric.value(corner.cell);
        if (!Number.isFinite(val)) continue;
        weightedSum += val * corner.weight;
        observedWeight += corner.weight;
    }

    if (observedWeight <= 0) {
        return { value: 0, observed: false, observedWeight: 0 };
    }

    return {
        value: weightedSum / observedWeight,
        observed: true,
        observedWeight,
    };
}

export function interpolateCellValue(
    surfaceGrid: readonly TerrainSurfaceCell[][],
    strikeAxis: readonly number[],
    dteAxis: readonly number[],
    strike: number,
    dte: number,
    metric: MetricConfig
): number {
    return interpolateObservedCell(surfaceGrid, strikeAxis, dteAxis, strike, dte, metric).value;
}

export function nearestCell(
    surfaceGrid: readonly TerrainSurfaceCell[][],
    strikeAxis: readonly number[],
    dteAxis: readonly number[],
    strike: number,
    dte: number
): TerrainSurfaceCell {
    const strikeIndex = nearestIndex(strikeAxis, strike);
    const dteIndex = nearestIndex(dteAxis, dte);
    return surfaceGrid[dteIndex]?.[strikeIndex] ?? surfaceGrid[0][0];
}

function sampleDomain(axis: readonly number[], count: number): number[] {
    if (axis.length === 0) return [];
    if (axis.length === 1) return [axis[0]];
    const min = axis[0];
    const max = axis[axis.length - 1];
    return Array.from({ length: count }, (_, index) => min + ((max - min) * index) / (count - 1));
}

function bracketAxis(axis: readonly number[], value: number): { lower: number; upper: number; weight: number } {
    if (axis.length <= 1) return { lower: 0, upper: 0, weight: 0 };
    if (value <= axis[0]) return { lower: 0, upper: 0, weight: 0 };
    const lastIndex = axis.length - 1;
    if (value >= axis[lastIndex]) return { lower: lastIndex, upper: lastIndex, weight: 0 };

    for (let i = 0; i < lastIndex; i++) {
        const lowerValue = axis[i];
        const upperValue = axis[i + 1];
        if (value >= lowerValue && value <= upperValue) {
            return {
                lower: i,
                upper: i + 1,
                weight: (value - lowerValue) / (upperValue - lowerValue),
            };
        }
    }

    return { lower: lastIndex, upper: lastIndex, weight: 0 };
}

function nearestIndex(axis: readonly number[], value: number): number {
    if (axis.length === 0) return 0;
    let bestIndex = 0;
    let bestDistance = Infinity;
    for (let i = 0; i < axis.length; i++) {
        const distance = Math.abs(axis[i] - value);
        if (distance < bestDistance) {
            bestDistance = distance;
            bestIndex = i;
        }
    }
    return bestIndex;
}
