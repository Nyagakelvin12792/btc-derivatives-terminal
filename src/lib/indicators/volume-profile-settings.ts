import { z } from 'zod';

/**
 * TradingView-Exact 4-Tab Fixed Range Volume Profile & Delta Profile Settings Schema (UX21.1).
 */
export const VolumeProfileRowsLayoutSchema = z.enum(['NUMBER_OF_ROWS', 'TICKS_PER_ROW']);
export type VolumeProfileRowsLayout = z.infer<typeof VolumeProfileRowsLayoutSchema>;

export const VolumeProfileVolumeModeSchema = z.enum(['TOTAL', 'UP_DOWN', 'DELTA']);
export type VolumeProfileVolumeMode = z.infer<typeof VolumeProfileVolumeModeSchema>;

export const VolumeProfilePlacementSchema = z.enum(['LEFT', 'RIGHT']);
export type VolumeProfilePlacement = z.infer<typeof VolumeProfilePlacementSchema>;

export const VolumeProfileValuesModeSchema = z.enum(['NONE', 'VOLUME', 'BUY_SELL', 'DELTA']);
export type VolumeProfileValuesMode = z.infer<typeof VolumeProfileValuesModeSchema>;

export const VolumeProfileLineStyleSchema = z.enum(['SOLID', 'DASHED', 'DOTTED']);
export type VolumeProfileLineStyle = z.infer<typeof VolumeProfileLineStyleSchema>;

export const VolumeProfileSettingsSchema = z.object({
    // Inputs tab (TradingView parity)
    rowsLayout: VolumeProfileRowsLayoutSchema.default('NUMBER_OF_ROWS'),
    rowSize: z.number().min(5).max(2000).default(24),
    volumeMode: VolumeProfileVolumeModeSchema.default('UP_DOWN'),
    valueAreaPercent: z.number().min(10).max(99).default(70),
    extendRight: z.boolean().default(false),
    extendLeft: z.boolean().default(false),
    showDeltaProfile: z.boolean().default(false),

    // Style tab (TradingView parity)
    showVolumeProfile: z.boolean().default(true),
    placement: VolumeProfilePlacementSchema.default('LEFT'),
    widthPercent: z.number().min(10).max(100).default(30),
    valuesMode: VolumeProfileValuesModeSchema.default('NONE'),
    valuesColor: z.string().default('#D1D4DC'),

    upVolumeColor: z.string().default('#2962FF'),
    upVolumeOpacity: z.number().min(0).max(100).default(30),
    downVolumeColor: z.string().default('#F7B924'),
    downVolumeOpacity: z.number().min(0).max(100).default(30),

    valueAreaUpColor: z.string().default('#2962FF'),
    valueAreaUpOpacity: z.number().min(0).max(100).default(78),
    valueAreaDownColor: z.string().default('#F7B924'),
    valueAreaDownOpacity: z.number().min(0).max(100).default(78),

    showPoc: z.boolean().default(true),
    pocColor: z.string().default('#F23645'),
    pocWidth: z.number().min(1).max(4).default(2),
    pocStyle: VolumeProfileLineStyleSchema.default('SOLID'),
    extendPocRight: z.boolean().default(true),
    extendPocLeft: z.boolean().default(false),

    showVah: z.boolean().default(true),
    vahColor: z.string().default('#2962FF'),
    vahWidth: z.number().min(1).max(4).default(1),
    vahStyle: VolumeProfileLineStyleSchema.default('DASHED'),

    showVal: z.boolean().default(true),
    valColor: z.string().default('#2962FF'),
    valWidth: z.number().min(1).max(4).default(1),
    valStyle: VolumeProfileLineStyleSchema.default('DASHED'),
    extendVaRight: z.boolean().default(false),

    showDevelopingPoc: z.boolean().default(false),
    developingPocColor: z.string().default('#F23645'),
    developingPocWidth: z.number().min(1).max(4).default(1),

    showDevelopingVa: z.boolean().default(false),
    developingVaColor: z.string().default('#2962FF'),
    developingVaWidth: z.number().min(1).max(4).default(1),

    showHistogramBox: z.boolean().default(true),
    histogramBoxColor: z.string().default('#2962FF'),
    histogramBoxOpacity: z.number().min(0).max(100).default(6),

    showValueAreaBox: z.boolean().default(true),
    valueAreaBoxColor: z.string().default('#2962FF'),
    valueAreaBoxOpacity: z.number().min(0).max(100).default(10),

    showPriceLabels: z.boolean().default(true),

    // Compatibility fields preserved cleanly
    valueAreaOpacity: z.number().min(10).max(100).default(78),
    outsideValueOpacity: z.number().min(5).max(80).default(30),
    showVahVal: z.boolean().default(true),
    vahValColor: z.string().default('#2962FF'),
    showHistogramBg: z.boolean().default(true),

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

export const VP_SETTINGS_STORAGE_KEY = 'btc-terminal-vp-settings-v4';

export function loadPersistedVolumeProfileSettings(): VolumeProfileSettings {
    if (typeof window === 'undefined' || !window.localStorage) {
        return DEFAULT_VOLUME_PROFILE_SETTINGS;
    }
    try {
        const raw = window.localStorage.getItem(VP_SETTINGS_STORAGE_KEY);
        if (!raw) return DEFAULT_VOLUME_PROFILE_SETTINGS;
        const parsed = VolumeProfileSettingsSchema.safeParse(JSON.parse(raw));
        return parsed.success ? parsed.data : DEFAULT_VOLUME_PROFILE_SETTINGS;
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
