import { z } from 'zod';
import {
    VolumeProfileLineStyleSchema,
    VolumeProfilePlacementSchema,
    VolumeProfileRowsLayoutSchema,
} from './volume-profile-settings';

/**
 * TradingView-Parity 4-Tab Delta Profile Settings Schema (UX21.2).
 * Supports both Attached Side-by-Side (paired directly onto Volume Profile's opposite side)
 * and Independent Fixed Range anchoring with up to 2,000 horizontal rows.
 */
export const DeltaAnchorModeSchema = z.enum([
    'ATTACHED_OPPOSITE_SIDE',
    'ATTACHED_OPPOSITE_WALL',
    'INDEPENDENT',
]);
export type DeltaAnchorMode = z.infer<typeof DeltaAnchorModeSchema>;

export const DeltaModeSchema = z.enum(['NET_DELTA', 'BID_ASK_SPLIT', 'DELTA_PCT']);
export type DeltaMode = z.infer<typeof DeltaModeSchema>;

export const DeltaValuesModeSchema = z.enum(['NONE', 'NET_DELTA', 'DELTA_PCT', 'BUY_SELL']);
export type DeltaValuesMode = z.infer<typeof DeltaValuesModeSchema>;

export const DeltaProfileSettingsSchema = z.object({
    // Inputs tab
    anchorMode: DeltaAnchorModeSchema.default('ATTACHED_OPPOSITE_SIDE'),
    syncRowsWithVp: z.boolean().default(true),
    rowsLayout: VolumeProfileRowsLayoutSchema.default('NUMBER_OF_ROWS'),
    rowSize: z.number().min(5).max(2000).default(24),
    deltaMode: DeltaModeSchema.default('NET_DELTA'),
    valueAreaPercent: z.number().min(10).max(99).default(70),
    imbalanceThresholdPct: z.number().min(15).max(95).default(45),
    extendLeft: z.boolean().default(false),
    extendRight: z.boolean().default(false),

    // Style tab
    showDeltaHistogram: z.boolean().default(true),
    placement: VolumeProfilePlacementSchema.default('LEFT'),
    widthPercent: z.number().min(10).max(100).default(30),
    valuesMode: DeltaValuesModeSchema.default('NONE'),
    valuesColor: z.string().default('#D1D4DC'),

    posDeltaColor: z.string().default('#0ECB81'),
    posDeltaOpacity: z.number().min(0).max(100).default(36),
    negDeltaColor: z.string().default('#F6465D'),
    negDeltaOpacity: z.number().min(0).max(100).default(36),

    vaPosDeltaColor: z.string().default('#0ECB81'),
    vaPosDeltaOpacity: z.number().min(0).max(100).default(82),
    vaNegDeltaColor: z.string().default('#F6465D'),
    vaNegDeltaOpacity: z.number().min(0).max(100).default(82),

    showDeltaPoc: z.boolean().default(true),
    deltaPocColor: z.string().default('#F0B90B'),
    deltaPocWidth: z.number().min(1).max(4).default(2),
    deltaPocStyle: VolumeProfileLineStyleSchema.default('SOLID'),
    extendDeltaPocLeft: z.boolean().default(false),
    extendDeltaPocRight: z.boolean().default(true),

    showDeltaVa: z.boolean().default(false),
    deltaVaColor: z.string().default('#38BDF8'),
    deltaVaWidth: z.number().min(1).max(4).default(1),
    deltaVaStyle: VolumeProfileLineStyleSchema.default('DASHED'),

    showImbalances: z.boolean().default(true),
    imbalanceColor: z.string().default('#F0B90B'),

    showZeroSpine: z.boolean().default(true),
    zeroSpineColor: z.string().default('#64748B'),
    zeroSpineWidth: z.number().min(1).max(3).default(1),

    showRangeBox: z.boolean().default(true),
    rangeBoxColor: z.string().default('#0ECB81'),
    rangeBoxOpacity: z.number().min(0).max(100).default(5),

    showPriceLabels: z.boolean().default(true),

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

export type DeltaProfileSettings = z.infer<typeof DeltaProfileSettingsSchema>;

export const DEFAULT_DELTA_PROFILE_SETTINGS: DeltaProfileSettings = DeltaProfileSettingsSchema.parse({});

export const DELTA_SETTINGS_STORAGE_KEY = 'btc-terminal-delta-profile-settings-v1';

export function loadPersistedDeltaProfileSettings(): DeltaProfileSettings {
    if (typeof window === 'undefined' || !window.localStorage) {
        return DEFAULT_DELTA_PROFILE_SETTINGS;
    }
    try {
        const raw = window.localStorage.getItem(DELTA_SETTINGS_STORAGE_KEY);
        if (!raw) return DEFAULT_DELTA_PROFILE_SETTINGS;
        const parsed = DeltaProfileSettingsSchema.safeParse(JSON.parse(raw));
        return parsed.success ? parsed.data : DEFAULT_DELTA_PROFILE_SETTINGS;
    } catch {
        return DEFAULT_DELTA_PROFILE_SETTINGS;
    }
}

export function savePersistedDeltaProfileSettings(settings: DeltaProfileSettings): void {
    if (typeof window === 'undefined' || !window.localStorage) return;
    try {
        window.localStorage.setItem(DELTA_SETTINGS_STORAGE_KEY, JSON.stringify(settings));
    } catch {
        // storage unavailable
    }
}
