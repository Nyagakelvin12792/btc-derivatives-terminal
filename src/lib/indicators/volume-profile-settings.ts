import { z } from 'zod';

/**
 * TradingView-Aligned 3-Tab Volume Profile & Delta Profile Settings Schema (UX21).
 */
export const VolumeProfileRowsLayoutSchema = z.enum(['NUMBER_OF_ROWS', 'TICKS_PER_ROW']);
export type VolumeProfileRowsLayout = z.infer<typeof VolumeProfileRowsLayoutSchema>;

export const VolumeProfileVolumeModeSchema = z.enum(['TOTAL', 'UP_DOWN', 'DELTA']);
export type VolumeProfileVolumeMode = z.infer<typeof VolumeProfileVolumeModeSchema>;

export const VolumeProfilePlacementSchema = z.enum(['LEFT', 'RIGHT']);
export type VolumeProfilePlacement = z.infer<typeof VolumeProfilePlacementSchema>;

export const VolumeProfileSettingsSchema = z.object({
    // Inputs tab
    rowsLayout: VolumeProfileRowsLayoutSchema.default('NUMBER_OF_ROWS'),
    rowSize: z.number().min(12).max(240).default(100),
    volumeMode: VolumeProfileVolumeModeSchema.default('UP_DOWN'),
    valueAreaPercent: z.number().min(10).max(99).default(70),
    placement: VolumeProfilePlacementSchema.default('RIGHT'),
    widthPercent: z.number().min(10).max(60).default(30),
    extendPocRight: z.boolean().default(true),
    showVahVal: z.boolean().default(true),
    showDevelopingPoc: z.boolean().default(false),
    showDeltaProfile: z.boolean().default(true),

    // Style tab
    upVolumeColor: z.string().default('#38BDF8'),
    downVolumeColor: z.string().default('#F6465D'),
    valueAreaOpacity: z.number().min(10).max(100).default(52),
    outsideValueOpacity: z.number().min(5).max(80).default(22),
    pocColor: z.string().default('#F5B731'),
    pocWidth: z.number().min(1).max(4).default(2),
    vahValColor: z.string().default('#38BDF8'),
    showHistogramBg: z.boolean().default(false),

    // Visibility tab
    visibleTimeframes: z
        .object({
            '1m': z.boolean(),
            '5m': z.boolean(),
            '15m': z.boolean(),
            '30m': z.boolean(),
            '1h': z.boolean(),
            '4h': z.boolean(),
            '1d': z.boolean(),
        })
        .default({
            '1m': true,
            '5m': true,
            '15m': true,
            '30m': true,
            '1h': true,
            '4h': true,
            '1d': true,
        }),
});

export type VolumeProfileSettings = z.infer<typeof VolumeProfileSettingsSchema>;

export const DEFAULT_VOLUME_PROFILE_SETTINGS: VolumeProfileSettings = VolumeProfileSettingsSchema.parse({});

export const VP_SETTINGS_STORAGE_KEY = 'btc-terminal-vp-settings-v3';

export function loadPersistedVolumeProfileSettings(): VolumeProfileSettings {
    if (typeof window === 'undefined' || !window.localStorage) {
        return DEFAULT_VOLUME_PROFILE_SETTINGS;
    }
    try {
        const raw = window.localStorage.getItem(VP_SETTINGS_STORAGE_KEY);
        if (!raw) return DEFAULT_VOLUME_PROFILE_SETTINGS;
        return VolumeProfileSettingsSchema.parse(JSON.parse(raw));
    } catch {
        return DEFAULT_VOLUME_PROFILE_SETTINGS;
    }
}

export function savePersistedVolumeProfileSettings(settings: VolumeProfileSettings): void {
    if (typeof window === 'undefined' || !window.localStorage) return;
    try {
        window.localStorage.setItem(VP_SETTINGS_STORAGE_KEY, JSON.stringify(settings));
    } catch {
        // storage unavailable
    }
}
