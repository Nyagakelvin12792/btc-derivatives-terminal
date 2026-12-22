import { describe, expect, it } from 'vitest';
import {
    resolveWorkspacePresetPatch,
    WORKSPACE_PRESET_LABELS,
    type WorkspacePresetSnapshot,
} from './workspace-presets';

const BASE_CUSTOM: WorkspacePresetSnapshot = {
    chartLayers: {
        avwap: true,
        volumeProfile: false,
        walls: true,
        secondaryWalls: false,
        gammaRegime: true,
        gammaFlip: true,
        sessions: false,
        footprint: false,
        liquidityHeatmap: false,
    },
    studyPaneOpen: true,
    activeOrderFlowStudy: 'TDI',
    rightSidebarPanel: 'NET_DRIFT',
    jevDrawerOpen: false,
    showDeltaProfile: false,
    showTpoProfile: true,
    showHistoricalIvWalls: false,
};

describe('D1.11 workspace presets and reversible custom snapshots', () => {
    it('defines Analysis, Execution, Research, and Custom presets cleanly', () => {
        expect(Object.keys(WORKSPACE_PRESET_LABELS)).toEqual(['ANALYSIS', 'EXECUTION', 'RESEARCH', 'CUSTOM']);

        const analysis = resolveWorkspacePresetPatch('ANALYSIS', BASE_CUSTOM, BASE_CUSTOM);
        expect(analysis.chartLayers.avwap).toBe(true);
        expect(analysis.chartLayers.volumeProfile).toBe(true);
        expect(analysis.chartLayers.walls).toBe(true);
        expect(analysis.chartLayers.footprint).toBe(false);
        expect(analysis.studyPaneOpen).toBe(false);
        expect(analysis.rightSidebarPanel).toBe('NONE');

        const execution = resolveWorkspacePresetPatch('EXECUTION', BASE_CUSTOM, BASE_CUSTOM);
        expect(execution.chartLayers.footprint).toBe(true);
        expect(execution.studyPaneOpen).toBe(true);
        expect(execution.activeOrderFlowStudy).toBe('CVD');
        expect(execution.jevDrawerOpen).toBe(true);

        const research = resolveWorkspacePresetPatch('RESEARCH', BASE_CUSTOM, BASE_CUSTOM);
        expect(research.chartLayers.liquidityHeatmap).toBe(true);
        expect(research.chartLayers.secondaryWalls).toBe(true);
        expect(research.studyPaneOpen).toBe(true);
        expect(research.activeOrderFlowStudy).toBe('NET_DRIFT');
        expect(research.rightSidebarPanel).toBe('ORDER_FLOW');
    });

    it('restores saved Custom snapshot without losing study/panel settings', () => {
        const restored = resolveWorkspacePresetPatch('CUSTOM', BASE_CUSTOM, {
            ...BASE_CUSTOM,
            studyPaneOpen: false,
            activeOrderFlowStudy: 'CVD',
            showTpoProfile: false,
        });
        expect(restored.studyPaneOpen).toBe(true);
        expect(restored.activeOrderFlowStudy).toBe('TDI');
        expect(restored.rightSidebarPanel).toBe('NET_DRIFT');
        expect(restored.showTpoProfile).toBe(true);
        expect(restored.chartLayers.volumeProfile).toBe(false);
    });
});
