import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { WorkspaceTab } from '@/lib/dashboard/types';
import { TerrainSurfaceCell } from '@/lib/terrain/types';
import { DEFAULT_MARKET_VENUE, normalizeMarketVenue, type MarketVenue } from '../binance/types';
import { normalizeDeribitDteFilter, type DeribitDteFilter } from '../deribit/dte-filter';
import { resolveUx16PublicFeatureFlags } from '../orderflow/feature-flags';

export type PersistedChartTimeframe = '1m' | '5m' | '15m' | '1H' | '4H' | '1D';
const VALID_TIMEFRAMES = new Set<PersistedChartTimeframe>(['1m', '5m', '15m', '1H', '4H', '1D']);

const calmWorkspaceEnabled = process.env.NEXT_PUBLIC_UX16_CALM_WORKSPACE !== 'false';

export type WorkspaceMode = 'CONTEXT' | 'FLOW' | 'SETUP';

export interface VisibleLayersState {
    gex: boolean;
    vanna: boolean;
    charm: boolean;
    confluenceFloor: boolean;
    spot: boolean;
    levels: boolean;
    zeroPlane: boolean;
    wireframe: boolean;
}

export interface TerminalState {
    // Active Navigation
    activeWorkspace: WorkspaceTab;
    setActiveWorkspace: (tab: WorkspaceTab) => void;

    // UX16 Workspace Mode Shell (Context / Flow / Setup)
    workspaceMode: WorkspaceMode;
    setWorkspaceMode: (mode: WorkspaceMode) => void;

    // Data Mode & Chart Context
    dataMode: 'LIVE' | 'DEMO' | 'DEGRADED';
    setDataMode: (mode: 'LIVE' | 'DEMO' | 'DEGRADED') => void;
    timeframe: PersistedChartTimeframe;
    setTimeframe: (tf: PersistedChartTimeframe) => void;
    marketVenue: MarketVenue;
    setMarketVenue: (venue: MarketVenue) => void;
    selectedAmtLevelId: string | null;
    setSelectedAmtLevelId: (levelId: string | null) => void;

    // Selection State
    selectedStrike: number | null;
    selectedExpiry: string | null;
    selectedDte: number | null;
    selectedLevelId: string | null;
    selectedContractInstrument: string | null;
    setSelectedStrike: (strike: number | null) => void;
    setSelectedPoint: (strike: number, dte: number, expiry: string) => void;
    setSelectedLevel: (levelId: string, strike: number) => void;
    setSelectedContract: (instrument: string, strike: number, expiry: string, dte: number) => void;

    // Hover State
    hoveredCell: TerrainSurfaceCell | null;
    setHoveredCell: (cell: TerrainSurfaceCell | null) => void;

    // 3D Layer Toggles
    visibleLayers: VisibleLayersState;
    toggleLayer: (layer: keyof VisibleLayersState) => void;
    setLayer: (layer: keyof VisibleLayersState, value: boolean) => void;

    // 3D Viewport
    viewMode: '3d' | '2d';
    setViewMode: (mode: '3d' | '2d') => void;
    isRotating: boolean;
    setIsRotating: (rotating: boolean) => void;

    // UI-only workspace preferences. Market responses are never persisted here.
    inspectorOpen: boolean;
    setInspectorOpen: (open: boolean) => void;
    inspectorTab: 'OPTIONS' | 'DECISION' | 'RISK' | 'DATA';
    setInspectorTab: (tab: 'OPTIONS' | 'DECISION' | 'RISK' | 'DATA') => void;
    studyPaneOpen: boolean;
    setStudyPaneOpen: (open: boolean) => void;
    activeOrderFlowStudy: 'CVD' | 'DELTA' | 'NET_DRIFT' | 'TDI' | 'BOOK' | 'LIQUIDITY';
    setActiveOrderFlowStudy: (study: 'CVD' | 'DELTA' | 'NET_DRIFT' | 'TDI' | 'BOOK' | 'LIQUIDITY') => void;
    dteFilter: DeribitDteFilter;
    setDteFilter: (filter: DeribitDteFilter) => void;
    selectedExpiryFilter: string | null;
    setSelectedExpiryFilter: (expiry: string | null) => void;
    optionsDisplay: 'GEX' | 'OI';
    setOptionsDisplay: (display: 'GEX' | 'OI') => void;
    chartLayers: {
        walls: boolean;
        secondaryWalls: boolean;
        gammaRegime: boolean;
        gammaFlip: boolean;
        maxPain: boolean;
        liquidityHeatmap: boolean;
        volumeProfile: boolean;
        avwap: boolean;
        tradeVolumeProfile?: boolean;
        sessions?: boolean;
    };
    toggleChartLayer: (layer: keyof TerminalState['chartLayers']) => void;
    setChartLayers: (patch: Partial<TerminalState['chartLayers']>) => void;
    vpApproachMode: 'DAILY' | 'WEEKLY' | 'PREV_SESSION' | 'FREE_HOLD';
    setVpApproachMode: (mode: 'DAILY' | 'WEEKLY' | 'PREV_SESSION' | 'FREE_HOLD') => void;
    resetWorkspaceUi: () => void;
}

const defaultChartLayers = {
    walls: true,
    secondaryWalls: false,
    gammaRegime: true,
    gammaFlip: true,
    maxPain: false,
    liquidityHeatmap: false,
    volumeProfile: true,
    avwap: true,
    tradeVolumeProfile: false,
    sessions: true,
};

// Legacy layouts can carry these removed layer flags alongside user settings.
function currentChartLayers(layers?: Partial<TerminalState['chartLayers']>) {
    const result: Partial<TerminalState['chartLayers']> & { footprint?: boolean; leftExecutionPane?: boolean } = { ...layers };
    delete result.footprint;
    delete result.leftExecutionPane;
    return result;
}

export function migratePersistedTerminalState(persisted: unknown) {
    const p = (persisted && typeof persisted === 'object' ? persisted : {}) as Partial<TerminalState>;
    return {
        activeWorkspace: String(p.activeWorkspace) === 'SURFACE MAP' ? 'CALL WALLS' : p.activeWorkspace ?? 'MARKET STRUCTURE',
        workspaceMode: p.workspaceMode ?? 'CONTEXT',
        dataMode: p.dataMode ?? 'LIVE',
        timeframe: p.timeframe ?? '1H',
        marketVenue: normalizeMarketVenue(typeof p.marketVenue === 'string' ? p.marketVenue : DEFAULT_MARKET_VENUE),
        inspectorOpen: p.inspectorOpen ?? true,
        inspectorTab: p.inspectorTab ?? (calmWorkspaceEnabled ? 'DECISION' : 'OPTIONS'),
        studyPaneOpen: p.studyPaneOpen ?? true,
        activeOrderFlowStudy: p.activeOrderFlowStudy ?? 'CVD',
        dteFilter: normalizeDeribitDteFilter(typeof p.dteFilter === 'string' ? p.dteFilter : 'ALL'),
        selectedExpiryFilter: typeof p.selectedExpiryFilter === 'string' ? p.selectedExpiryFilter : null,
        optionsDisplay: p.optionsDisplay ?? 'GEX',
        chartLayers: {
            ...defaultChartLayers,
            ...currentChartLayers(p.chartLayers),
            liquidityHeatmap:
                typeof p.chartLayers?.liquidityHeatmap === 'boolean' ? p.chartLayers.liquidityHeatmap : false,
        },
        vpApproachMode: p.vpApproachMode ?? 'FREE_HOLD',
    };
}

export function mergePersistedTerminalState(persisted: unknown, current: TerminalState): TerminalState {
    const p = (persisted as Partial<TerminalState> | undefined) ?? {};
    const restoredTf =
        typeof p.timeframe === 'string' && VALID_TIMEFRAMES.has(p.timeframe as PersistedChartTimeframe)
            ? (p.timeframe as PersistedChartTimeframe)
            : current.timeframe;
    const restoredStudy =
        p.activeOrderFlowStudy === 'BOOK' || p.activeOrderFlowStudy === 'LIQUIDITY'
            ? 'CVD'
            : p.activeOrderFlowStudy ?? current.activeOrderFlowStudy;
    return {
        ...current,
        ...p,
        activeWorkspace: String(p.activeWorkspace) === 'SURFACE MAP' ? 'CALL WALLS' : p.activeWorkspace ?? current.activeWorkspace,
        timeframe: restoredTf,
        marketVenue: normalizeMarketVenue(typeof p.marketVenue === 'string' ? p.marketVenue : DEFAULT_MARKET_VENUE),
        activeOrderFlowStudy: restoredStudy,
        dteFilter: normalizeDeribitDteFilter(typeof p.dteFilter === 'string' ? p.dteFilter : 'ALL'),
        selectedExpiryFilter: typeof p.selectedExpiryFilter === 'string' ? p.selectedExpiryFilter : null,
        chartLayers: {
            ...defaultChartLayers,
            ...currentChartLayers(p.chartLayers),
            liquidityHeatmap:
                typeof p.chartLayers?.liquidityHeatmap === 'boolean' ? p.chartLayers.liquidityHeatmap : false,
        },
    };
}

export const useTerminalStore = create<TerminalState>()(persist((set) => ({
    activeWorkspace: 'MARKET STRUCTURE',
    setActiveWorkspace: (tab) => set({ activeWorkspace: tab }),

    workspaceMode: 'CONTEXT',
    setWorkspaceMode: (mode) => set({ workspaceMode: mode }),

    dataMode: 'LIVE',
    setDataMode: (mode) => set({ dataMode: mode }),
    timeframe: '1H',
    setTimeframe: (tf) => set({ timeframe: tf }),
    marketVenue: DEFAULT_MARKET_VENUE,
    setMarketVenue: (venue) => set({ marketVenue: venue }),
    selectedAmtLevelId: null,
    setSelectedAmtLevelId: (levelId) => set({ selectedAmtLevelId: levelId }),

    selectedStrike: 72000,
    selectedExpiry: '2025-06-27',
    selectedDte: 30,
    selectedLevelId: 'cw-1',
    selectedContractInstrument: null,

    setSelectedStrike: (strike) => set({ selectedStrike: strike }),
    setSelectedPoint: (strike, dte, expiry) =>
        set({ selectedStrike: strike, selectedDte: dte, selectedExpiry: expiry, selectedContractInstrument: null }),
    setSelectedLevel: (levelId, strike) =>
        set({ selectedLevelId: levelId, selectedStrike: strike, selectedContractInstrument: null }),
    setSelectedContract: (instrument, strike, expiry, dte) =>
        set({ selectedContractInstrument: instrument, selectedStrike: strike, selectedExpiry: expiry, selectedDte: dte }),

    hoveredCell: null,
    setHoveredCell: (cell) => set({ hoveredCell: cell }),

    visibleLayers: {
        gex: true,
        vanna: true,
        charm: true,
        confluenceFloor: true,
        spot: true,
        levels: true,
        zeroPlane: true,
        wireframe: true,
    },
    toggleLayer: (layer) =>
        set((state) => ({
            visibleLayers: { ...state.visibleLayers, [layer]: !state.visibleLayers[layer] },
        })),
    setLayer: (layer, value) =>
        set((state) => ({
            visibleLayers: { ...state.visibleLayers, [layer]: value },
        })),

    viewMode: '3d',
    setViewMode: (mode) => set({ viewMode: mode }),
    isRotating: false,
    setIsRotating: (rotating) => set({ isRotating: rotating }),

    inspectorOpen: true,
    setInspectorOpen: (open) => set({ inspectorOpen: open }),
    inspectorTab: calmWorkspaceEnabled ? 'DECISION' : 'OPTIONS',
    setInspectorTab: (tab) => set({ inspectorTab: tab }),
    studyPaneOpen: true,
    setStudyPaneOpen: (open) => set({ studyPaneOpen: open }),
    activeOrderFlowStudy: 'CVD',
    setActiveOrderFlowStudy: (study) => set({ activeOrderFlowStudy: study }),
    dteFilter: 'ALL',
    setDteFilter: (filter) => set({ dteFilter: normalizeDeribitDteFilter(filter), selectedExpiryFilter: null }),
    selectedExpiryFilter: null,
    setSelectedExpiryFilter: (expiry) => set({ selectedExpiryFilter: expiry }),
    optionsDisplay: 'GEX',
    setOptionsDisplay: (display) => set({ optionsDisplay: display }),
    chartLayers: defaultChartLayers,
    toggleChartLayer: (layer) => set((state) => ({
        chartLayers: {
            ...defaultChartLayers,
            ...state.chartLayers,
            [layer]: !(state.chartLayers[layer] ?? defaultChartLayers[layer]),
        },
    })),
    setChartLayers: (patch) => set((state) => ({
        chartLayers: {
            ...defaultChartLayers,
            ...state.chartLayers,
            ...currentChartLayers(patch),
        },
    })),
    vpApproachMode: 'FREE_HOLD',
    setVpApproachMode: (mode) => set({ vpApproachMode: mode }),
    resetWorkspaceUi: () => set({
        workspaceMode: 'CONTEXT',
        inspectorOpen: true,
        inspectorTab: calmWorkspaceEnabled ? 'DECISION' : 'OPTIONS',
        studyPaneOpen: true,
        activeOrderFlowStudy: 'CVD',
        dteFilter: 'ALL',
        selectedExpiryFilter: null,
        optionsDisplay: 'GEX',
        chartLayers: defaultChartLayers,
        vpApproachMode: 'FREE_HOLD',
    }),
}), {
    name: 'btc-terminal-ui-v1',
    version: 2,
    migrate: migratePersistedTerminalState,
    partialize: (state) => ({
        activeWorkspace: state.activeWorkspace,
        workspaceMode: state.workspaceMode,
        dataMode: state.dataMode,
        timeframe: state.timeframe,
        marketVenue: state.marketVenue,
        inspectorOpen: state.inspectorOpen,
        inspectorTab: state.inspectorTab,
        studyPaneOpen: state.studyPaneOpen,
        activeOrderFlowStudy: state.activeOrderFlowStudy,
        dteFilter: state.dteFilter,
        selectedExpiryFilter: state.selectedExpiryFilter,
        optionsDisplay: state.optionsDisplay,
        chartLayers: state.chartLayers,
        vpApproachMode: state.vpApproachMode,
    }),
    merge: mergePersistedTerminalState,
}));

export {
    useUx21Store,
    type CoordinateRange,
    type CoordinateRangeUpdater,
    type IndicatorSettingsModalKind,
    type RangeActionRequest,
    type SavedRiskPosition,
    type TerminalThemeMode,
    type TopWorkspaceTab,
    type Ux21StoreState,
} from './ux21-store';
