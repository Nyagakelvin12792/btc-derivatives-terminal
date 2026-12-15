import { describe, expect, it } from 'vitest';
import {
    mergePersistedTerminalState,
    migratePersistedTerminalState,
    useTerminalStore,
} from '../../lib/dashboard/store';
import { projectLiquidityHeatmapFrames, projectLiquiditySurfaceV2 } from './LiquidityHeatmapOverlay';

describe('D1.12 Depth heatmap default off and empty-depth safety', () => {
    it('defaults liquidityHeatmap to false for fresh workspaces and resetWorkspaceUi', () => {
        useTerminalStore.getState().resetWorkspaceUi();
        const state = useTerminalStore.getState();
        expect(state.chartLayers.liquidityHeatmap).toBe(false);
        expect(state.chartLayers.volumeProfile).toBe(true);
        expect(state.chartLayers.avwap).toBe(true);
    });

    it('never invents heatmap cells when depth frames are empty', () => {
        expect(
            projectLiquiditySurfaceV2([], {
                width: 900,
                height: 500,
                timeToX: (t) => t,
                priceToY: (p) => p,
            }),
        ).toEqual([]);

        expect(
            projectLiquidityHeatmapFrames([], {
                width: 900,
                height: 500,
                timeToX: (t) => t,
                priceToY: (p) => p,
            }),
        ).toEqual([]);
    });

    it('preserves explicitly enabled persisted liquidityHeatmap during store merge/migrate while defaulting omitted key off', () => {
        const current = useTerminalStore.getState();

        const migratedOmitted = migratePersistedTerminalState({ chartLayers: { walls: true } });
        expect(migratedOmitted.chartLayers.liquidityHeatmap).toBe(false);

        const mergedOmitted = mergePersistedTerminalState(
            { chartLayers: { ...current.chartLayers, liquidityHeatmap: undefined as unknown as boolean } },
            current,
        );
        expect(mergedOmitted.chartLayers.liquidityHeatmap).toBe(false);

        const mergedEnabled = mergePersistedTerminalState(
            { chartLayers: { ...current.chartLayers, liquidityHeatmap: true } },
            current,
        );
        expect(mergedEnabled.chartLayers.liquidityHeatmap).toBe(true);
    });
});
