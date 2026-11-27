import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import {
    DEFAULT_AVWAP_SETTINGS,
    loadPersistedAvwapSettings,
    savePersistedAvwapSettings,
    type AvwapSettings,
} from '../indicators/avwap-settings';
import { DEFAULT_TPO_SETTINGS, type TpoSettings } from '../indicators/tpo-profile';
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
export type IndicatorSettingsModalKind = 'VP' | 'TPO' | 'AVWAP' | 'POSITION' | null;

export interface VpCoordinateRange {
    startTime: number;
    endTime: number;
}

export interface VpActionRequest {
    type: 'FIT_VISIBLE' | 'PRESET';
    preset?: 'DAILY' | 'WEEKLY' | 'PREV_SESSION' | 'FREE_HOLD';
    nonce: number;
}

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
    vpRange: VpCoordinateRange | null;
    vpActionRequest: VpActionRequest | null;
    tpoSettings: TpoSettings;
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
    setVpRange: (range: VpCoordinateRange | null) => void;
    requestVpAction: (type: 'FIT_VISIBLE' | 'PRESET', preset?: 'DAILY' | 'WEEKLY' | 'PREV_SESSION' | 'FREE_HOLD') => void;
    setTpoSettings: (next: TpoSettings) => void;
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
            showDeltaProfile: false,
            showStrategyMarkers: true,
            showWatchZones: true,
            strategyDrawerOpen: false,
            jevDrawerOpen: true,
            activeSettingsModal: null,
            vpSettings: loadPersistedVolumeProfileSettings(),
            vpRange: null,
            vpActionRequest: null,
            tpoSettings: { ...DEFAULT_TPO_SETTINGS, enabled: true },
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
                set({ vpSettings, showDeltaProfile: vpSettings.showDeltaProfile });
            },
            setVpRange: (vpRange) => set({ vpRange }),
            requestVpAction: (type, preset) =>
                set((s) => ({
                    vpActionRequest: {
                        type,
                        preset,
                        nonce: (s.vpActionRequest?.nonce ?? 0) + 1,
                    },
                })),
            setTpoSettings: (tpoSettings) => set({ tpoSettings }),
            setAvwapSettings: (avwapSettings) => {
                savePersistedAvwapSettings(avwapSettings);
                set({ avwapSettings });
            },
            setStrategyMarkers: (strategyMarkers) => set({ strategyMarkers }),
        }),
        {
            name: 'btc-terminal-ux21-v1',
            version: 2,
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
                tpoSettings: state.tpoSettings,
                avwapSettings: state.avwapSettings,
            }),
            merge: (persisted, current) => {
                const p = (persisted as Partial<Ux21StoreState> | undefined) ?? {};
                const parsedVp = VolumeProfileSettingsSchema.safeParse(p.vpSettings);
                return {
                    ...current,
                    ...p,
                    vpSettings: parsedVp.success ? parsedVp.data : DEFAULT_VOLUME_PROFILE_SETTINGS,
                    tpoSettings: p.tpoSettings ?? current.tpoSettings,
                    avwapSettings: p.avwapSettings ?? DEFAULT_AVWAP_SETTINGS,
                };
            },
        },
    ),
);
