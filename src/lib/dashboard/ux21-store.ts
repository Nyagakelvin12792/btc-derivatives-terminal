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
import type { StrategyTradeMarker } from '../strategy/backtest-runner';

export type TerminalThemeMode = 'dark' | 'light';
export type TopWorkspaceTab = 'CHART' | 'OPTIONS_3D' | 'MACRO' | 'FOOTPRINT';
export type IndicatorSettingsModalKind = 'VP' | 'DELTA' | 'TPO' | 'AVWAP' | 'POSITION' | null;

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
    topWorkspace: TopWorkspaceTab;
    ivWallsOnlyMode: boolean;
    showHistoricalIvWalls: boolean;
    showTpoProfile: boolean;
    showDeltaProfile: boolean;
    showStrategyMarkers: boolean;
    showWatchZones: boolean;
    strategyDrawerOpen: boolean;
    jevDrawerOpen: boolean;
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
    strategyMarkers: StrategyTradeMarker[];

    setTheme: (theme: TerminalThemeMode) => void;
    toggleTheme: () => void;
    setTopWorkspace: (tab: TopWorkspaceTab) => void;
    setIvWallsOnlyMode: (enabled: boolean) => void;
    toggleIvWallsOnlyMode: () => void;
    setShowHistoricalIvWalls: (enabled: boolean) => void;
    setShowTpoProfile: (enabled: boolean) => void;
    setShowDeltaProfile: (enabled: boolean) => void;
    setShowStrategyMarkers: (enabled: boolean) => void;
    setShowWatchZones: (enabled: boolean) => void;
    setStrategyDrawerOpen: (open: boolean) => void;
    setJevDrawerOpen: (open: boolean) => void;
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
    setStrategyMarkers: (markers: StrategyTradeMarker[]) => void;
}

export const useUx21Store = create<Ux21StoreState>()(
    persist(
        (set) => ({
            theme: 'dark',
            topWorkspace: 'CHART',
            ivWallsOnlyMode: false,
            showHistoricalIvWalls: true,
            showTpoProfile: true,
            showDeltaProfile: true,
            showStrategyMarkers: true,
            showWatchZones: true,
            strategyDrawerOpen: false,
            jevDrawerOpen: true,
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
            strategyMarkers: [],

            setTheme: (theme) => set({ theme }),
            toggleTheme: () => set((s) => ({ theme: s.theme === 'dark' ? 'light' : 'dark' })),
            setTopWorkspace: (topWorkspace) => set({ topWorkspace }),
            setIvWallsOnlyMode: (ivWallsOnlyMode) => set({ ivWallsOnlyMode }),
            toggleIvWallsOnlyMode: () => set((s) => ({ ivWallsOnlyMode: !s.ivWallsOnlyMode })),
            setShowHistoricalIvWalls: (showHistoricalIvWalls) => set({ showHistoricalIvWalls }),
            setShowTpoProfile: (showTpoProfile) => set({ showTpoProfile }),
            setShowDeltaProfile: (showDeltaProfile) => set({ showDeltaProfile }),
            setShowStrategyMarkers: (showStrategyMarkers) => set({ showStrategyMarkers }),
            setShowWatchZones: (showWatchZones) => set({ showWatchZones }),
            setStrategyDrawerOpen: (strategyDrawerOpen) => set({ strategyDrawerOpen }),
            setJevDrawerOpen: (jevDrawerOpen) => set({ jevDrawerOpen }),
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
            setStrategyMarkers: (strategyMarkers) => set({ strategyMarkers }),
        }),
        {
            name: 'btc-terminal-ux21-v1',
            version: 3,
            partialize: (state) => ({
                theme: state.theme,
                topWorkspace: state.topWorkspace,
                ivWallsOnlyMode: state.ivWallsOnlyMode,
                showHistoricalIvWalls: state.showHistoricalIvWalls,
                showTpoProfile: state.showTpoProfile,
                showDeltaProfile: state.showDeltaProfile,
                showStrategyMarkers: state.showStrategyMarkers,
                showWatchZones: state.showWatchZones,
                vpSettings: state.vpSettings,
                deltaSettings: state.deltaSettings,
                tpoSettings: state.tpoSettings,
                avwapSettings: state.avwapSettings,
            }),
            migrate: (persisted, version) => {
                const p = (persisted as Partial<Ux21StoreState> | undefined) ?? {};
                return {
                    theme: p.theme ?? 'dark',
                    topWorkspace: p.topWorkspace ?? 'CHART',
                    ivWallsOnlyMode: p.ivWallsOnlyMode ?? false,
                    showHistoricalIvWalls: p.showHistoricalIvWalls ?? true,
                    showTpoProfile: p.showTpoProfile ?? true,
                    showDeltaProfile: version < 3 ? true : (p.showDeltaProfile ?? true),
                    showStrategyMarkers: p.showStrategyMarkers ?? true,
                    showWatchZones: p.showWatchZones ?? true,
                    vpSettings: p.vpSettings ?? DEFAULT_VOLUME_PROFILE_SETTINGS,
                    deltaSettings: p.deltaSettings ?? DEFAULT_DELTA_PROFILE_SETTINGS,
                    tpoSettings: p.tpoSettings ?? { ...DEFAULT_TPO_SETTINGS, enabled: true },
                    avwapSettings: p.avwapSettings ?? DEFAULT_AVWAP_SETTINGS,
                };
            },
            merge: (persisted, current) => {
                const p = (persisted as Partial<Ux21StoreState> | undefined) ?? {};
                const parsedVp = VolumeProfileSettingsSchema.safeParse(p.vpSettings);
                const parsedDelta = DeltaProfileSettingsSchema.safeParse(p.deltaSettings);
                const parsedTpo = TpoSettingsSchema.safeParse(p.tpoSettings);
                return {
                    ...current,
                    ...p,
                    vpSettings: parsedVp.success ? parsedVp.data : DEFAULT_VOLUME_PROFILE_SETTINGS,
                    deltaSettings: parsedDelta.success ? parsedDelta.data : DEFAULT_DELTA_PROFILE_SETTINGS,
                    tpoSettings: parsedTpo.success ? parsedTpo.data : { ...DEFAULT_TPO_SETTINGS, enabled: true },
                    avwapSettings: p.avwapSettings ?? DEFAULT_AVWAP_SETTINGS,
                };
            },
        },
    ),
);
