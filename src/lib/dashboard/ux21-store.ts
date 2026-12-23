import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import {
    DEFAULT_AVWAP_SETTINGS,
    loadPersistedAvwapSettings,
    savePersistedAvwapSettings,
    type AvwapSettings,
} from '../indicators/avwap-settings';
import {
    DEFAULT_DELTA_PROFILE_SETTINGS,
    DeltaProfileSettingsSchema,
    loadPersistedDeltaProfileSettings,
    savePersistedDeltaProfileSettings,
    type DeltaProfileSettings,
} from '../indicators/delta-profile-settings';
import {
    DEFAULT_TPO_SETTINGS,
    TpoSettingsSchema,
    loadPersistedTpoSettings,
    savePersistedTpoSettings,
    type TpoSettings,
} from '../indicators/tpo-settings';
import {
    DEFAULT_VOLUME_PROFILE_SETTINGS,
    VolumeProfileSettingsSchema,
    loadPersistedVolumeProfileSettings,
    savePersistedVolumeProfileSettings,
    type VolumeProfileSettings,
} from '../indicators/volume-profile-settings';
import {
    DEFAULT_LUX_SESSIONS_SETTINGS,
    LuxSessionsSettingsSchema,
    loadPersistedLuxSessionsSettings,
    savePersistedLuxSessionsSettings,
    type LuxSessionsSettings,
} from '../orderflow/lux-sessions-settings';
import {
    AmtDeltaSettingsSchema,
    DEFAULT_AMT_DELTA_SETTINGS,
    loadPersistedAmtDeltaSettings,
    savePersistedAmtDeltaSettings,
    type AmtDeltaSettings,
} from '../indicators/amt-delta-tape';
import type { StrategyTradeMarker } from '../strategy/backtest-runner';
import type { LiquidityColorTheme, LiquidityDensityMode } from '../binance/liquidity-surface-contracts';
import type {
    FocusModeSnapshot,
    RightSidebarPanelId,
    WorkspacePresetId,
    WorkspacePresetSnapshot,
} from './workspace-presets';

export interface PersistedLiquidityHeatmapSettings {
    minNotionalUsd: number;
    minPersistenceFrames: number;
    opacity: number;
    colorTheme: LiquidityColorTheme;
    densityMode: LiquidityDensityMode;
}

export const DEFAULT_LIQUIDITY_HEATMAP_SETTINGS: PersistedLiquidityHeatmapSettings = {
    minNotionalUsd: 500_000,
    minPersistenceFrames: 1,
    opacity: 0.65,
    colorTheme: 'BID_ASK_SEMANTIC',
    densityMode: 'FOCUSED',
};

export type TerminalThemeMode = 'dark' | 'light';
export type TerminalDensityMode = 'compact' | 'standard' | 'detailed';
export type OptionsWallMetricMode = 'GROSS_SIDE_GEX' | 'NET_GEX' | 'OI';
export type OptionsWallCount = 0 | 1 | 2 | 3;
export type TopWorkspaceTab = 'CHART' | 'CALL_WALLS' | 'MACRO' | 'SIMULATOR';

function restoreTopWorkspace(tab: string): TopWorkspaceTab {
    if (tab === 'OPTIONS_3D') return 'CALL_WALLS';
    return tab === 'CALL_WALLS' || tab === 'MACRO' || tab === 'SIMULATOR' ? tab : 'CHART';
}
export type IndicatorSettingsModalKind = 'VP' | 'DELTA' | 'TPO' | 'AVWAP' | 'POSITION' | 'SESSIONS' | null;
export type PersistedTradingTab = 'POSITIONS' | 'ORDERS' | 'FILLS' | 'HISTORY' | 'JOURNAL';

export interface SidePaneWidths {
    simTrade: number;
    jev: number;
    risk: number;
    analyticalSidebar: number;
}

export interface HiddenToolsSnapshot {
    studyPaneOpen: boolean;
    studyPaneHeight: number | null;
}

export interface SavedRiskPosition {
    drawingId: string;
    side: 'LONG' | 'SHORT';
    entry: number;
    stop: number;
    target: number;
    updatedAtMs: number;
}

export interface CoordinateRange {
    startTime: number;
    endTime: number;
}

export type CoordinateRangeUpdater =
    | CoordinateRange
    | null
    | ((prev: CoordinateRange | null) => CoordinateRange | null);

function rangesEqual(a: CoordinateRange | null, b: CoordinateRange | null): boolean {
    if (a === b) return true;
    if (!a || !b) return false;
    return a.startTime === b.startTime && a.endTime === b.endTime;
}

function resolveRangeUpdate(prev: CoordinateRange | null, next: CoordinateRangeUpdater): CoordinateRange | null {
    const resolved = typeof next === 'function' ? next(prev) : next;
    return rangesEqual(prev, resolved) ? prev : resolved;
}

export type VpCoordinateRange = CoordinateRange;

export interface RangeActionRequest {
    type: 'FIT_VISIBLE' | 'PRESET';
    preset?: 'DAILY' | 'WEEKLY' | 'PREV_SESSION' | 'FREE_HOLD';
    nonce: number;
}

export type VpActionRequest = RangeActionRequest;

export interface Ux21StoreState {
    theme: TerminalThemeMode;
    densityMode: TerminalDensityMode;
    topWorkspace: TopWorkspaceTab;
    ivWallsOnlyMode: boolean;
    showHistoricalIvWalls: boolean;
    showAoiSignals: boolean;
    showTpoProfile: boolean;
    showDeltaProfile: boolean;
    showStrategyMarkers: boolean;
    showWatchZones: boolean;
    strategyDrawerOpen: boolean;
    jevDrawerOpen: boolean;
    riskDrawerOpen: boolean;
    studyLegendCollapsed: boolean;
    objectsManagerOpen: boolean;
    activeSettingsModal: IndicatorSettingsModalKind;
    vpSettings: VolumeProfileSettings;
    vpRange: CoordinateRange | null;
    vpActionRequest: RangeActionRequest | null;
    deltaSettings: DeltaProfileSettings;
    deltaRange: CoordinateRange | null;
    deltaActionRequest: RangeActionRequest | null;
    tpoSettings: TpoSettings;
    tpoRange: CoordinateRange | null;
    tpoActionRequest: RangeActionRequest | null;
    avwapSettings: AvwapSettings;
    luxSessionsSettings: LuxSessionsSettings;
    amtDeltaSettings: AmtDeltaSettings;
    savedRiskPosition: SavedRiskPosition | null;
    strategyMarkers: StrategyTradeMarker[];
    orderSoundEnabled: boolean;
    tradingDrawerOpen: boolean;
    tradingDrawerTab: PersistedTradingTab;
    tradingDrawerHeight: number;
    sidePaneWidths: SidePaneWidths;
    showBarCloseCountdown: boolean;
    chartToolsHidden: boolean;
    hiddenToolsSnapshot: HiddenToolsSnapshot | null;
    workspacePreset: WorkspacePresetId;
    customWorkspaceSnapshot: WorkspacePresetSnapshot | null;
    rightSidebarPanel: RightSidebarPanelId;
    focusMode: boolean;
    focusModePriorState: FocusModeSnapshot | null;
    liquidityHeatmapSettings: PersistedLiquidityHeatmapSettings;
    optionsWallMetric: OptionsWallMetricMode;
    optionsCallWallCount: OptionsWallCount;
    optionsPutWallCount: OptionsWallCount;
    optionsShowOriginalWall: boolean;
    optionsShowMigrationHistory: boolean;

    setTheme: (theme: TerminalThemeMode) => void;
    toggleTheme: () => void;
    setDensityMode: (densityMode: TerminalDensityMode) => void;
    setTopWorkspace: (tab: TopWorkspaceTab) => void;
    setWorkspacePreset: (preset: WorkspacePresetId) => void;
    setCustomWorkspaceSnapshot: (snapshot: WorkspacePresetSnapshot | null) => void;
    setRightSidebarPanel: (
        panel: RightSidebarPanelId | ((prev: RightSidebarPanelId) => RightSidebarPanelId),
    ) => void;
    setFocusMode: (enabled: boolean, prior?: FocusModeSnapshot | null) => void;
    setLiquidityHeatmapSettings: (patch: Partial<PersistedLiquidityHeatmapSettings>) => void;
    setOptionsWallMetric: (metric: OptionsWallMetricMode) => void;
    setOptionsCallWallCount: (count: OptionsWallCount) => void;
    setOptionsPutWallCount: (count: OptionsWallCount) => void;
    setOptionsShowOriginalWall: (show: boolean) => void;
    setOptionsShowMigrationHistory: (show: boolean) => void;
    setIvWallsOnlyMode: (enabled: boolean) => void;
    toggleIvWallsOnlyMode: () => void;
    setShowHistoricalIvWalls: (enabled: boolean) => void;
    setShowAoiSignals: (enabled: boolean) => void;
    setShowTpoProfile: (enabled: boolean) => void;
    setShowDeltaProfile: (enabled: boolean) => void;
    setShowStrategyMarkers: (enabled: boolean) => void;
    setShowWatchZones: (enabled: boolean) => void;
    setStrategyDrawerOpen: (open: boolean) => void;
    setJevDrawerOpen: (open: boolean) => void;
    setRiskDrawerOpen: (open: boolean) => void;
    toggleRiskDrawer: () => void;
    setOrderSoundEnabled: (enabled: boolean) => void;
    setTradingDrawerOpen: (open: boolean) => void;
    setTradingDrawerTab: (tab: PersistedTradingTab) => void;
    setTradingDrawerHeight: (height: number) => void;
    setSidePaneWidth: (pane: keyof SidePaneWidths, width: number) => void;
    setShowBarCloseCountdown: (show: boolean) => void;
    setChartToolsHidden: (hidden: boolean, snapshot?: HiddenToolsSnapshot | null) => void;
    setStudyLegendCollapsed: (collapsed: boolean) => void;
    toggleStudyLegendCollapsed: () => void;
    setObjectsManagerOpen: (open: boolean) => void;
    toggleObjectsManagerOpen: () => void;
    setActiveSettingsModal: (kind: IndicatorSettingsModalKind) => void;
    setVpSettings: (next: VolumeProfileSettings) => void;
    setVpRange: (range: CoordinateRangeUpdater) => void;
    requestVpAction: (type: 'FIT_VISIBLE' | 'PRESET', preset?: 'DAILY' | 'WEEKLY' | 'PREV_SESSION' | 'FREE_HOLD') => void;
    setDeltaSettings: (next: DeltaProfileSettings) => void;
    setDeltaRange: (range: CoordinateRangeUpdater) => void;
    requestDeltaAction: (type: 'FIT_VISIBLE' | 'PRESET', preset?: 'DAILY' | 'WEEKLY' | 'PREV_SESSION' | 'FREE_HOLD') => void;
    setTpoSettings: (next: TpoSettings) => void;
    setTpoRange: (range: CoordinateRangeUpdater) => void;
    requestTpoAction: (type: 'FIT_VISIBLE' | 'PRESET', preset?: 'DAILY' | 'WEEKLY' | 'PREV_SESSION' | 'FREE_HOLD') => void;
    setAvwapSettings: (next: AvwapSettings) => void;
    setLuxSessionsSettings: (next: LuxSessionsSettings) => void;
    setAmtDeltaSettings: (next: AmtDeltaSettings) => void;
    setSavedRiskPosition: (next: SavedRiskPosition | null) => void;
    clearSavedRiskPosition: () => void;
    setStrategyMarkers: (markers: StrategyTradeMarker[]) => void;
}

export const useUx21Store = create<Ux21StoreState>()(
    persist(
        (set) => ({
            theme: 'dark',
            densityMode: 'standard',
            topWorkspace: 'CHART',
            ivWallsOnlyMode: false,
            showHistoricalIvWalls: false,
            showAoiSignals: false,
            showTpoProfile: false,
            showDeltaProfile: false,
            showStrategyMarkers: false,
            showWatchZones: true,
            strategyDrawerOpen: false,
            jevDrawerOpen: false,
            riskDrawerOpen: false,
            studyLegendCollapsed: true,
            objectsManagerOpen: false,
            workspacePreset: 'CUSTOM',
            customWorkspaceSnapshot: null,
            rightSidebarPanel: 'NONE',
            focusMode: false,
            focusModePriorState: null,
            liquidityHeatmapSettings: DEFAULT_LIQUIDITY_HEATMAP_SETTINGS,
            optionsWallMetric: 'GROSS_SIDE_GEX',
            optionsCallWallCount: 2,
            optionsPutWallCount: 2,
            optionsShowOriginalWall: true,
            optionsShowMigrationHistory: false,
            activeSettingsModal: null,
            vpSettings: loadPersistedVolumeProfileSettings(),
            vpRange: null,
            vpActionRequest: null,
            deltaSettings: loadPersistedDeltaProfileSettings(),
            deltaRange: null,
            deltaActionRequest: null,
            tpoSettings: { ...loadPersistedTpoSettings(), enabled: true },
            tpoRange: null,
            tpoActionRequest: null,
            avwapSettings: loadPersistedAvwapSettings(),
            luxSessionsSettings: loadPersistedLuxSessionsSettings(),
            amtDeltaSettings: loadPersistedAmtDeltaSettings(),
            savedRiskPosition: null,
            strategyMarkers: [],
            orderSoundEnabled: false,
            tradingDrawerOpen: false,
            tradingDrawerTab: 'POSITIONS',
            tradingDrawerHeight: 220,
            sidePaneWidths: { simTrade: 348, jev: 348, risk: 348, analyticalSidebar: 360 },
            showBarCloseCountdown: true,
            chartToolsHidden: false,
            hiddenToolsSnapshot: null,

            setTheme: (theme) => set({ theme }),
            toggleTheme: () => set((s) => ({ theme: s.theme === 'dark' ? 'light' : 'dark' })),
            setDensityMode: (densityMode) => set({ densityMode }),
            setTopWorkspace: (topWorkspace) => set({ topWorkspace }),
            setWorkspacePreset: (workspacePreset) => set({ workspacePreset }),
            setCustomWorkspaceSnapshot: (customWorkspaceSnapshot) => set({ customWorkspaceSnapshot }),
            setRightSidebarPanel: (panel) =>
                set((s) => ({
                    rightSidebarPanel: typeof panel === 'function' ? panel(s.rightSidebarPanel) : panel,
                })),
            setFocusMode: (focusMode, prior) =>
                set((s) => ({
                    focusMode,
                    focusModePriorState:
                        prior !== undefined ? prior : focusMode ? s.focusModePriorState : null,
                })),
            setLiquidityHeatmapSettings: (patch) =>
                set((s) => ({
                    liquidityHeatmapSettings: {
                        ...s.liquidityHeatmapSettings,
                        ...patch,
                        minNotionalUsd:
                            patch.minNotionalUsd !== undefined
                                ? Math.max(0, patch.minNotionalUsd)
                                : s.liquidityHeatmapSettings.minNotionalUsd,
                        minPersistenceFrames:
                            patch.minPersistenceFrames !== undefined
                                ? Math.max(1, Math.floor(patch.minPersistenceFrames))
                                : s.liquidityHeatmapSettings.minPersistenceFrames,
                        opacity:
                            patch.opacity !== undefined
                                ? Math.max(0.1, Math.min(1, patch.opacity))
                                : s.liquidityHeatmapSettings.opacity,
                    },
                })),
            setOptionsWallMetric: (optionsWallMetric) => set({ optionsWallMetric }),
            setOptionsCallWallCount: (optionsCallWallCount) => set({ optionsCallWallCount }),
            setOptionsPutWallCount: (optionsPutWallCount) => set({ optionsPutWallCount }),
            setOptionsShowOriginalWall: (optionsShowOriginalWall) => set({ optionsShowOriginalWall }),
            setOptionsShowMigrationHistory: (optionsShowMigrationHistory) => set({ optionsShowMigrationHistory }),
            setIvWallsOnlyMode: (ivWallsOnlyMode) => set({ ivWallsOnlyMode }),
            toggleIvWallsOnlyMode: () => set((s) => ({ ivWallsOnlyMode: !s.ivWallsOnlyMode })),
            setShowHistoricalIvWalls: (showHistoricalIvWalls) => set({ showHistoricalIvWalls }),
            setShowAoiSignals: (showAoiSignals) => set({ showAoiSignals }),
            setShowTpoProfile: (showTpoProfile) => set({ showTpoProfile }),
            setShowDeltaProfile: (showDeltaProfile) => set({ showDeltaProfile }),
            setShowStrategyMarkers: (showStrategyMarkers) => set({ showStrategyMarkers }),
            setShowWatchZones: (showWatchZones) => set({ showWatchZones }),
            setStrategyDrawerOpen: (strategyDrawerOpen) => set({ strategyDrawerOpen }),
            setJevDrawerOpen: (jevDrawerOpen) =>
                set((s) => ({
                    jevDrawerOpen,
                    riskDrawerOpen: jevDrawerOpen ? false : s.riskDrawerOpen,
                })),
            setRiskDrawerOpen: (riskDrawerOpen) =>
                set((s) => ({
                    riskDrawerOpen,
                    jevDrawerOpen: riskDrawerOpen ? false : s.jevDrawerOpen,
                })),
            toggleRiskDrawer: () =>
                set((s) => {
                    const nextOpen = !s.riskDrawerOpen;
                    return {
                        riskDrawerOpen: nextOpen,
                        jevDrawerOpen: nextOpen ? false : s.jevDrawerOpen,
                    };
                }),
            setOrderSoundEnabled: (orderSoundEnabled) => set({ orderSoundEnabled }),
            setTradingDrawerOpen: (tradingDrawerOpen) => set({ tradingDrawerOpen }),
            setTradingDrawerTab: (tradingDrawerTab) => set({ tradingDrawerTab }),
            setTradingDrawerHeight: (height) =>
                set({
                    tradingDrawerHeight: Math.round(Math.max(140, Math.min(420, height))),
                }),
            setSidePaneWidth: (pane, width) =>
                set((s) => ({
                    sidePaneWidths: {
                        ...s.sidePaneWidths,
                        [pane]: Math.round(Math.max(280, Math.min(560, width))),
                    },
                })),
            setShowBarCloseCountdown: (showBarCloseCountdown) => set({ showBarCloseCountdown }),
            setChartToolsHidden: (chartToolsHidden, snapshot) =>
                set((s) => ({
                    chartToolsHidden,
                    hiddenToolsSnapshot:
                        snapshot !== undefined ? snapshot : chartToolsHidden ? s.hiddenToolsSnapshot : null,
                })),
            setStudyLegendCollapsed: (studyLegendCollapsed) => set({ studyLegendCollapsed }),
            toggleStudyLegendCollapsed: () => set((s) => ({ studyLegendCollapsed: !s.studyLegendCollapsed })),
            setObjectsManagerOpen: (objectsManagerOpen) => set({ objectsManagerOpen }),
            toggleObjectsManagerOpen: () => set((s) => ({ objectsManagerOpen: !s.objectsManagerOpen })),
            setActiveSettingsModal: (activeSettingsModal) => set({ activeSettingsModal }),
            setVpSettings: (vpSettings) => {
                savePersistedVolumeProfileSettings(vpSettings);
                set({ vpSettings });
            },
            setVpRange: (next) =>
                set((s) => {
                    const resolved = resolveRangeUpdate(s.vpRange, next);
                    return resolved === s.vpRange ? s : { vpRange: resolved };
                }),
            requestVpAction: (type, preset) =>
                set((s) => ({
                    vpActionRequest: {
                        type,
                        preset,
                        nonce: (s.vpActionRequest?.nonce ?? 0) + 1,
                    },
                })),
            setDeltaSettings: (deltaSettings) => {
                savePersistedDeltaProfileSettings(deltaSettings);
                set({ deltaSettings });
            },
            setDeltaRange: (next) =>
                set((s) => {
                    const resolved = resolveRangeUpdate(s.deltaRange, next);
                    return resolved === s.deltaRange ? s : { deltaRange: resolved };
                }),
            requestDeltaAction: (type, preset) =>
                set((s) => ({
                    deltaActionRequest: {
                        type,
                        preset,
                        nonce: (s.deltaActionRequest?.nonce ?? 0) + 1,
                    },
                })),
            setTpoSettings: (tpoSettings) => {
                savePersistedTpoSettings(tpoSettings);
                set({ tpoSettings });
            },
            setTpoRange: (next) =>
                set((s) => {
                    const resolved = resolveRangeUpdate(s.tpoRange, next);
                    return resolved === s.tpoRange ? s : { tpoRange: resolved };
                }),
            requestTpoAction: (type, preset) =>
                set((s) => ({
                    tpoActionRequest: {
                        type,
                        preset,
                        nonce: (s.tpoActionRequest?.nonce ?? 0) + 1,
                    },
                })),
            setAvwapSettings: (avwapSettings) => {
                savePersistedAvwapSettings(avwapSettings);
                set({ avwapSettings });
            },
            setLuxSessionsSettings: (luxSessionsSettings) => {
                savePersistedLuxSessionsSettings(luxSessionsSettings);
                set({ luxSessionsSettings });
            },
            setAmtDeltaSettings: (amtDeltaSettings) => {
                savePersistedAmtDeltaSettings(amtDeltaSettings);
                set({ amtDeltaSettings });
            },
            setSavedRiskPosition: (next) =>
                set((s) => {
                    const prev = s.savedRiskPosition;
                    if (prev === next) return s;
                    if (
                        prev &&
                        next &&
                        prev.drawingId === next.drawingId &&
                        prev.side === next.side &&
                        prev.entry === next.entry &&
                        prev.stop === next.stop &&
                        prev.target === next.target
                    ) {
                        return s;
                    }
                    return { savedRiskPosition: next };
                }),
            clearSavedRiskPosition: () => set({ savedRiskPosition: null }),
            setStrategyMarkers: (strategyMarkers) => set({ strategyMarkers }),
        }),
        {
            name: 'btc-terminal-ux21-v1',
            version: 8,
            partialize: (state) => ({
                vpRange: state.vpRange, deltaRange: state.deltaRange, tpoRange: state.tpoRange,
                theme: state.theme,
                densityMode: state.densityMode,
                topWorkspace: state.topWorkspace,
                workspacePreset: state.workspacePreset,
                customWorkspaceSnapshot: state.customWorkspaceSnapshot,
                ivWallsOnlyMode: state.ivWallsOnlyMode,
                showHistoricalIvWalls: state.showHistoricalIvWalls,
                showAoiSignals: state.showAoiSignals,
                showTpoProfile: state.showTpoProfile,
                showDeltaProfile: state.showDeltaProfile,
                showStrategyMarkers: state.showStrategyMarkers,
                showWatchZones: state.showWatchZones,
                studyLegendCollapsed: state.studyLegendCollapsed,
                vpSettings: state.vpSettings,
                deltaSettings: state.deltaSettings,
                tpoSettings: state.tpoSettings,
                avwapSettings: state.avwapSettings,
                luxSessionsSettings: state.luxSessionsSettings,
                amtDeltaSettings: state.amtDeltaSettings,
                savedRiskPosition: state.savedRiskPosition,
                orderSoundEnabled: state.orderSoundEnabled,
                tradingDrawerOpen: state.tradingDrawerOpen,
                tradingDrawerTab: state.tradingDrawerTab,
                tradingDrawerHeight: state.tradingDrawerHeight,
                sidePaneWidths: state.sidePaneWidths,
                showBarCloseCountdown: state.showBarCloseCountdown,
                liquidityHeatmapSettings: state.liquidityHeatmapSettings,
                optionsWallMetric: state.optionsWallMetric,
                optionsCallWallCount: state.optionsCallWallCount,
                optionsPutWallCount: state.optionsPutWallCount,
                optionsShowOriginalWall: state.optionsShowOriginalWall,
                optionsShowMigrationHistory: state.optionsShowMigrationHistory,
            }),
            migrate: (persisted, version) => {
                const p = (persisted as Partial<Ux21StoreState & { topWorkspace?: string }> | undefined) ?? {};
                const migratedAmt =
                    version < 5
                        ? {
                              ...DEFAULT_AMT_DELTA_SETTINGS,
                              enabled: p.amtDeltaSettings?.enabled ?? true,
                              scope: p.amtDeltaSettings?.scope ?? DEFAULT_AMT_DELTA_SETTINGS.scope,
                          }
                        : (p.amtDeltaSettings ?? DEFAULT_AMT_DELTA_SETTINGS);
                const rawTab = typeof p.topWorkspace === 'string' ? p.topWorkspace : 'CHART';
                const topWorkspace: TopWorkspaceTab =
                    restoreTopWorkspace(rawTab);
                return {
                    theme: p.theme ?? 'dark',
                    densityMode:
                        p.densityMode === 'compact' || p.densityMode === 'detailed' ? p.densityMode : 'standard',
                    topWorkspace,
                    workspacePreset:
                        p.workspacePreset === 'ANALYSIS' ||
                        p.workspacePreset === 'EXECUTION' ||
                        p.workspacePreset === 'RESEARCH' ||
                        p.workspacePreset === 'CUSTOM'
                            ? p.workspacePreset
                            : 'CUSTOM',
                    customWorkspaceSnapshot: p.customWorkspaceSnapshot ?? null,
                    ivWallsOnlyMode: p.ivWallsOnlyMode ?? false,
                    showHistoricalIvWalls: p.showHistoricalIvWalls ?? false,
                    showAoiSignals: p.showAoiSignals ?? false,
                    showTpoProfile: p.showTpoProfile ?? false,
                    showDeltaProfile: p.showDeltaProfile ?? false,
                    showStrategyMarkers: p.showStrategyMarkers ?? false,
                    showWatchZones: p.showWatchZones ?? true,
                    studyLegendCollapsed: p.studyLegendCollapsed ?? true,
                    vpSettings: p.vpSettings ?? DEFAULT_VOLUME_PROFILE_SETTINGS,
                    deltaSettings: p.deltaSettings ?? DEFAULT_DELTA_PROFILE_SETTINGS,
                    tpoSettings: p.tpoSettings ?? { ...DEFAULT_TPO_SETTINGS, enabled: true },
                    avwapSettings: p.avwapSettings ?? DEFAULT_AVWAP_SETTINGS,
                    luxSessionsSettings: p.luxSessionsSettings ?? DEFAULT_LUX_SESSIONS_SETTINGS,
                    amtDeltaSettings: migratedAmt,
                    savedRiskPosition: p.savedRiskPosition ?? null,
                    liquidityHeatmapSettings: {
                        ...DEFAULT_LIQUIDITY_HEATMAP_SETTINGS,
                        ...(p.liquidityHeatmapSettings ?? {}),
                    },
                    optionsWallMetric:
                        p.optionsWallMetric === 'NET_GEX' || p.optionsWallMetric === 'OI'
                            ? p.optionsWallMetric
                            : 'GROSS_SIDE_GEX',
                    optionsCallWallCount:
                        p.optionsCallWallCount === 0 || p.optionsCallWallCount === 1 || p.optionsCallWallCount === 3
                            ? p.optionsCallWallCount
                            : 2,
                    optionsPutWallCount:
                        p.optionsPutWallCount === 0 || p.optionsPutWallCount === 1 || p.optionsPutWallCount === 3
                            ? p.optionsPutWallCount
                            : 2,
                    optionsShowOriginalWall: p.optionsShowOriginalWall ?? true,
                    optionsShowMigrationHistory: p.optionsShowMigrationHistory ?? false,
                };
            },
            merge: (persisted, current) => {
                const p = (persisted as Partial<Ux21StoreState & { topWorkspace?: string }> | undefined) ?? {};
                const parsedVp = VolumeProfileSettingsSchema.safeParse(p.vpSettings);
                const parsedDelta = DeltaProfileSettingsSchema.safeParse(p.deltaSettings);
                const parsedTpo = TpoSettingsSchema.safeParse(p.tpoSettings);
                const parsedLux = LuxSessionsSettingsSchema.safeParse(p.luxSessionsSettings);
                const parsedAmt = AmtDeltaSettingsSchema.safeParse(p.amtDeltaSettings);
                const rawTab = typeof p.topWorkspace === 'string' ? p.topWorkspace : current.topWorkspace;
                const safeTopWorkspace: TopWorkspaceTab =
                    restoreTopWorkspace(rawTab);
                const savedPos =
                    p.savedRiskPosition &&
                    typeof p.savedRiskPosition.drawingId === 'string' &&
                    Number.isFinite(p.savedRiskPosition.entry) &&
                    p.savedRiskPosition.entry > 0 &&
                    Number.isFinite(p.savedRiskPosition.stop) &&
                    p.savedRiskPosition.stop > 0 &&
                    Number.isFinite(p.savedRiskPosition.target) &&
                    p.savedRiskPosition.target > 0
                        ? p.savedRiskPosition
                        : null;
                return {
                    ...current,
                    ...p,
                    densityMode:
                        p.densityMode === 'compact' || p.densityMode === 'detailed'
                            ? p.densityMode
                            : current.densityMode,
                    topWorkspace: safeTopWorkspace,
                    workspacePreset:
                        p.workspacePreset === 'ANALYSIS' ||
                        p.workspacePreset === 'EXECUTION' ||
                        p.workspacePreset === 'RESEARCH' ||
                        p.workspacePreset === 'CUSTOM'
                            ? p.workspacePreset
                            : current.workspacePreset,
                    customWorkspaceSnapshot: p.customWorkspaceSnapshot ?? current.customWorkspaceSnapshot ?? null,
                    rightSidebarPanel: 'NONE',
                    focusMode: false,
                    focusModePriorState: null,
                    studyLegendCollapsed: Boolean(p.studyLegendCollapsed ?? true),
                    showAoiSignals: p.showAoiSignals ?? false,
                    vpSettings: parsedVp.success ? parsedVp.data : DEFAULT_VOLUME_PROFILE_SETTINGS,
                    deltaSettings: parsedDelta.success ? parsedDelta.data : DEFAULT_DELTA_PROFILE_SETTINGS,
                    tpoSettings: parsedTpo.success ? parsedTpo.data : { ...DEFAULT_TPO_SETTINGS, enabled: true },
                    avwapSettings: p.avwapSettings ?? DEFAULT_AVWAP_SETTINGS,
                    luxSessionsSettings: parsedLux.success ? parsedLux.data : DEFAULT_LUX_SESSIONS_SETTINGS,
                    amtDeltaSettings: parsedAmt.success ? parsedAmt.data : DEFAULT_AMT_DELTA_SETTINGS,
                    savedRiskPosition: savedPos,
                    orderSoundEnabled: Boolean(p.orderSoundEnabled ?? false),
                    tradingDrawerOpen: Boolean(p.tradingDrawerOpen ?? false),
                    tradingDrawerTab:
                        p.tradingDrawerTab === 'POSITIONS' ||
                        p.tradingDrawerTab === 'ORDERS' ||
                        p.tradingDrawerTab === 'FILLS' ||
                        p.tradingDrawerTab === 'HISTORY' ||
                        p.tradingDrawerTab === 'JOURNAL'
                            ? p.tradingDrawerTab
                            : 'POSITIONS',
                    tradingDrawerHeight:
                        typeof p.tradingDrawerHeight === 'number' && Number.isFinite(p.tradingDrawerHeight)
                            ? Math.round(Math.max(140, Math.min(420, p.tradingDrawerHeight)))
                            : 220,
                    sidePaneWidths: {
                        simTrade:
                            typeof p.sidePaneWidths?.simTrade === 'number' && Number.isFinite(p.sidePaneWidths.simTrade)
                                ? Math.round(Math.max(280, Math.min(560, p.sidePaneWidths.simTrade)))
                                : 348,
                        jev:
                            typeof p.sidePaneWidths?.jev === 'number' && Number.isFinite(p.sidePaneWidths.jev)
                                ? Math.round(Math.max(280, Math.min(560, p.sidePaneWidths.jev)))
                                : 348,
                        risk:
                            typeof p.sidePaneWidths?.risk === 'number' && Number.isFinite(p.sidePaneWidths.risk)
                                ? Math.round(Math.max(280, Math.min(560, p.sidePaneWidths.risk)))
                                : 348,
                        analyticalSidebar:
                            typeof p.sidePaneWidths?.analyticalSidebar === 'number' &&
                            Number.isFinite(p.sidePaneWidths.analyticalSidebar)
                                ? Math.round(Math.max(280, Math.min(560, p.sidePaneWidths.analyticalSidebar)))
                                : 360,
                    },
                    showBarCloseCountdown: p.showBarCloseCountdown ?? true,
                    liquidityHeatmapSettings: {
                        ...DEFAULT_LIQUIDITY_HEATMAP_SETTINGS,
                        ...(p.liquidityHeatmapSettings ?? {}),
                    },
                    optionsWallMetric:
                        p.optionsWallMetric === 'NET_GEX' || p.optionsWallMetric === 'OI'
                            ? p.optionsWallMetric
                            : current.optionsWallMetric,
                    optionsCallWallCount:
                        p.optionsCallWallCount === 0 ||
                        p.optionsCallWallCount === 1 ||
                        p.optionsCallWallCount === 2 ||
                        p.optionsCallWallCount === 3
                            ? p.optionsCallWallCount
                            : current.optionsCallWallCount,
                    optionsPutWallCount:
                        p.optionsPutWallCount === 0 ||
                        p.optionsPutWallCount === 1 ||
                        p.optionsPutWallCount === 2 ||
                        p.optionsPutWallCount === 3
                            ? p.optionsPutWallCount
                            : current.optionsPutWallCount,
                    optionsShowOriginalWall: p.optionsShowOriginalWall ?? current.optionsShowOriginalWall,
                    optionsShowMigrationHistory: p.optionsShowMigrationHistory ?? current.optionsShowMigrationHistory,
                };
            },
        },
    ),
);
