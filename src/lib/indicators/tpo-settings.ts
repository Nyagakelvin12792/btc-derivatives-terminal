import { z } from 'zod';
import {
    VolumeProfileLineStyleSchema,
    VolumeProfilePlacementSchema,
} from './volume-profile-settings';

/**
 * TradingView-Parity 4-Tab Independent TPO Market Profile Settings Schema (UX21.2).
 * Supports both Independent Fixed Range anchoring (draggable/editable coordinates)
 * and Auto Daily Sessions, with up to 2,000 horizontal rows.
 */
export const TpoAnchorModeSchema = z.enum(['FIXED_RANGE', 'AUTO_SESSIONS']);
export type TpoAnchorMode = z.infer<typeof TpoAnchorModeSchema>;

export const TpoRowsLayoutSchema = z.enum(['AUTO', 'NUMBER_OF_ROWS', 'TICKS_PER_ROW']);
export type TpoRowsLayout = z.infer<typeof TpoRowsLayoutSchema>;

export const TpoProfileModeSchema = z.enum(['SPLIT', 'MERGED']);
export type TpoProfileMode = z.infer<typeof TpoProfileModeSchema>;

export const TpoRenderStyleSchema = z.enum(['LETTERS', 'BLOCKS']);
export type TpoRenderStyle = z.infer<typeof TpoRenderStyleSchema>;

export const TpoPeriodMinutesSchema = z.union([
    z.literal(15),
    z.literal(30),
    z.literal(60),
    z.literal(240),
]);
export type TpoPeriodMinutes = z.infer<typeof TpoPeriodMinutesSchema>;

export const TpoSettingsSchema = z.object({
    // Inputs tab
    enabled: z.boolean().default(false),
    anchorMode: TpoAnchorModeSchema.default('FIXED_RANGE'),
    mode: TpoProfileModeSchema.default('SPLIT'),
    renderStyle: TpoRenderStyleSchema.default('LETTERS'),
    periodMinutes: TpoPeriodMinutesSchema.default(30),
    rowsLayout: TpoRowsLayoutSchema.default('NUMBER_OF_ROWS'),
    rowSize: z.number().min(5).max(2000).default(28),
    tickStepUsd: z.union([z.number().min(1), z.literal('AUTO')]).default('AUTO'),
    valueAreaPercent: z.number().min(10).max(99).default(70),
    extendLeft: z.boolean().default(false),
    extendRight: z.boolean().default(false),

    // Style tab
    placement: VolumeProfilePlacementSchema.default('LEFT'),
    widthPercent: z.number().min(10).max(100).default(35),
    vaColor: z.string().default('#38BDF8'),
    vaOpacity: z.number().min(0).max(100).default(86),
    outsideVaColor: z.string().default('#94A3B8'),
    outsideVaOpacity: z.number().min(0).max(100).default(55),

    showPoc: z.boolean().default(true),
    pocColor: z.string().default('#F0B90B'),
    pocWidth: z.number().min(1).max(4).default(2),
    pocStyle: VolumeProfileLineStyleSchema.default('SOLID'),
    extendPocLeft: z.boolean().default(false),
    extendPocRight: z.boolean().default(true),

    showVah: z.boolean().default(true),
    vahColor: z.string().default('#38BDF8'),
    vahWidth: z.number().min(1).max(4).default(1),
    vahStyle: VolumeProfileLineStyleSchema.default('DASHED'),

    showVal: z.boolean().default(true),
    valColor: z.string().default('#38BDF8'),
    valWidth: z.number().min(1).max(4).default(1),
    valStyle: VolumeProfileLineStyleSchema.default('DASHED'),
    extendVaRight: z.boolean().default(false),

    showInitialBalance: z.boolean().default(true),
    ibColor: z.string().default('#F0B90B'),
    ibWidth: z.number().min(1).max(4).default(2),

    showSinglePrints: z.boolean().default(true),
    singlePrintColor: z.string().default('#A855F7'),
    singlePrintOpacity: z.number().min(0).max(100).default(18),

    showPoorExtremes: z.boolean().default(true),
    poorHighColor: z.string().default('#F6465D'),
    poorLowColor: z.string().default('#0ECB81'),

    showNakedPocs: z.boolean().default(true),
    nakedPocColor: z.string().default('#F0B90B'),

    showHistogramBox: z.boolean().default(true),
    histogramBoxColor: z.string().default('#38BDF8'),
    histogramBoxOpacity: z.number().min(0).max(100).default(5),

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

export type TpoSettings = z.infer<typeof TpoSettingsSchema>;

export const DEFAULT_TPO_SETTINGS: TpoSettings = TpoSettingsSchema.parse({});

export const TPO_SETTINGS_STORAGE_KEY = 'btc-terminal-tpo-settings-v2';

export function loadPersistedTpoSettings(): TpoSettings {
    if (typeof window === 'undefined' || !window.localStorage) {
        return DEFAULT_TPO_SETTINGS;
    }
    try {
        const raw = window.localStorage.getItem(TPO_SETTINGS_STORAGE_KEY);
        if (!raw) return DEFAULT_TPO_SETTINGS;
        const parsed = TpoSettingsSchema.safeParse(JSON.parse(raw));
        return parsed.success ? parsed.data : DEFAULT_TPO_SETTINGS;
    } catch {
        return DEFAULT_TPO_SETTINGS;
    }
}

export function savePersistedTpoSettings(settings: TpoSettings): void {
    if (typeof window === 'undefined' || !window.localStorage) return;
    try {
        window.localStorage.setItem(TPO_SETTINGS_STORAGE_KEY, JSON.stringify(settings));
    } catch {
        // storage unavailable
    }
}
