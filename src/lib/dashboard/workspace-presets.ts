import type { PersistedChartTimeframe, TerminalState } from './store';

export type WorkspacePresetId = 'ANALYSIS' | 'EXECUTION' | 'RESEARCH' | 'CUSTOM';
export type RightSidebarPanelId = 'NONE' | 'ORDER_FLOW' | 'NET_DRIFT';

export interface WorkspacePresetSnapshot {
    chartLayers: Partial<TerminalState['chartLayers']>;
    studyPaneOpen: boolean;
    activeOrderFlowStudy: TerminalState['activeOrderFlowStudy'];
    rightSidebarPanel: RightSidebarPanelId;
    jevDrawerOpen: boolean;
    showDeltaProfile: boolean;
    showTpoProfile: boolean;
    showHistoricalIvWalls: boolean;
    timeframe?: PersistedChartTimeframe;
}

export interface FocusModeSnapshot {
    rightSidebarPanel: RightSidebarPanelId;
    jevDrawerOpen: boolean;
    riskDrawerOpen: boolean;
    strategyDrawerOpen: boolean;
    studyPaneOpen: boolean;
    orderTicketOpen: boolean;
    tradingBottomOpen: boolean;
    diagnosticsOpen: boolean;
    tipsOpen: boolean;
}

export const WORKSPACE_PRESET_LABELS: Record<WorkspacePresetId, { label: string; description: string }> = {
    ANALYSIS: {
        label: 'Analysis',
        description: 'Candles, VWAP/AVWAP, Volume Profile, Options Walls, and Session structure',
    },
    EXECUTION: {
        label: 'Execution',
        description: 'Candles, CVD pane, Footprint clusters, and active JEV setup context',
    },
    RESEARCH: {
        label: 'Research',
        description: 'Options walls, Depth Heatmap, Net Drift, and Order Flow inspector',
    },
    CUSTOM: {
        label: 'Custom',
        description: 'Preserves your custom panel, layer, and study configuration',
    },
};

export function resolveWorkspacePresetPatch(
    preset: WorkspacePresetId,
    customSnapshot: WorkspacePresetSnapshot | null,
    currentSnapshot: WorkspacePresetSnapshot,
): WorkspacePresetSnapshot {
    if (preset === 'ANALYSIS') {
        return {
            chartLayers: {
                avwap: true,
                volumeProfile: true,
                walls: true,
                secondaryWalls: false,
                gammaRegime: true,
                gammaFlip: true,
                sessions: true,
                footprint: false,
                liquidityHeatmap: false,
            },
            studyPaneOpen: false,
            activeOrderFlowStudy: currentSnapshot.activeOrderFlowStudy,
            rightSidebarPanel: 'NONE',
            jevDrawerOpen: false,
            showDeltaProfile: currentSnapshot.showDeltaProfile,
            showTpoProfile: currentSnapshot.showTpoProfile,
            showHistoricalIvWalls: true,
        };
    }
    if (preset === 'EXECUTION') {
        return {
            chartLayers: {
                avwap: true,
                volumeProfile: true,
                walls: true,
                secondaryWalls: false,
                gammaRegime: true,
                gammaFlip: true,
                sessions: true,
                footprint: true,
                liquidityHeatmap: false,
            },
            studyPaneOpen: true,
            activeOrderFlowStudy: 'CVD',
            rightSidebarPanel: 'NONE',
            jevDrawerOpen: true,
            showDeltaProfile: currentSnapshot.showDeltaProfile,
            showTpoProfile: currentSnapshot.showTpoProfile,
            showHistoricalIvWalls: false,
        };
    }
    if (preset === 'RESEARCH') {
        return {
            chartLayers: {
                avwap: true,
                volumeProfile: true,
                walls: true,
                secondaryWalls: true,
                gammaRegime: true,
                gammaFlip: true,
                sessions: true,
                footprint: false,
                liquidityHeatmap: true,
            },
            studyPaneOpen: true,
            activeOrderFlowStudy: 'NET_DRIFT',
            rightSidebarPanel: 'ORDER_FLOW',
            jevDrawerOpen: false,
            showDeltaProfile: true,
            showTpoProfile: currentSnapshot.showTpoProfile,
            showHistoricalIvWalls: true,
        };
    }
    return customSnapshot ? { ...customSnapshot, chartLayers: { ...customSnapshot.chartLayers } } : currentSnapshot;
}
