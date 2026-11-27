import { z } from 'zod';

/**
 * LuxAlgo-Style TradingView Sessions Indicator Settings Schema (UX22).
 * Mirrors Inputs, Style, and Visibility tabs of LuxAlgo Sessions on TradingView.
 */
export const LuxSessionIdSchema = z.enum(['NEW_YORK', 'LONDON', 'TOKYO', 'SYDNEY']);
export type LuxSessionId = z.infer<typeof LuxSessionIdSchema>;

export const LuxOutlineStyleSchema = z.enum(['SOLID', 'DASHED', 'DOTTED']);
export type LuxOutlineStyle = z.infer<typeof LuxOutlineStyleSchema>;

export const LuxDashboardModeSchema = z.enum(['NONE', 'COMPACT', 'ADVANCED']);
export type LuxDashboardMode = z.infer<typeof LuxDashboardModeSchema>;

export const LuxDashboardPositionSchema = z.enum([
  'TOP_RIGHT',
  'TOP_LEFT',
  'BOTTOM_RIGHT',
  'BOTTOM_LEFT',
]);
export type LuxDashboardPosition = z.infer<typeof LuxDashboardPositionSchema>;

export const LuxSessionConfigSchema = z.object({
  id: LuxSessionIdSchema,
  enabled: z.boolean().default(true),
  label: z.string().min(1).max(24),
  startHHMM: z
    .string()
    .regex(/^\d{4}$/)
    .default('0800'),
  endHHMM: z
    .string()
    .regex(/^\d{4}$/)
    .default('1700'),
  color: z.string().default('#FF5D00'),
  showRange: z.boolean().default(true),
  showTrendline: z.boolean().default(true),
  showMean: z.boolean().default(true),
  showVwap: z.boolean().default(false),
  showLabel: z.boolean().default(true),
});

export type LuxSessionConfig = z.infer<typeof LuxSessionConfigSchema>;

export const LuxSessionsSettingsSchema = z.object({
  enabled: z.boolean().default(true),
  timezone: z.string().default('UTC'),
  lookbackSessions: z.number().min(2).max(60).default(12),

  // Session A..D matching TradingView LuxAlgo Sessions defaults
  newYork: LuxSessionConfigSchema.default({
    id: 'NEW_YORK',
    enabled: true,
    label: 'New York',
    startHHMM: '1300',
    endHHMM: '2200',
    color: '#FF5D00',
    showRange: true,
    showTrendline: true,
    showMean: true,
    showVwap: false,
    showLabel: true,
  }),
  london: LuxSessionConfigSchema.default({
    id: 'LONDON',
    enabled: true,
    label: 'London',
    startHHMM: '0700',
    endHHMM: '1600',
    color: '#2962FF',
    showRange: true,
    showTrendline: true,
    showMean: true,
    showVwap: false,
    showLabel: true,
  }),
  tokyo: LuxSessionConfigSchema.default({
    id: 'TOKYO',
    enabled: true,
    label: 'Tokyo',
    startHHMM: '0000',
    endHHMM: '0900',
    color: '#089981',
    showRange: true,
    showTrendline: false,
    showMean: true,
    showVwap: false,
    showLabel: true,
  }),
  sydney: LuxSessionConfigSchema.default({
    id: 'SYDNEY',
    enabled: false,
    label: 'Sydney',
    startHHMM: '2100',
    endHHMM: '0600',
    color: '#E91E63',
    showRange: true,
    showTrendline: false,
    showMean: false,
    showVwap: false,
    showLabel: true,
  }),

  // Style tab controls
  showFill: z.boolean().default(true),
  fillOpacity: z.number().min(0).max(50).default(10),
  showBorder: z.boolean().default(true),
  borderWidth: z.number().min(1).max(3).default(1),
  rangeOutlineStyle: LuxOutlineStyleSchema.default('SOLID'),
  showSessionDividers: z.boolean().default(true),
  showDailyDividers: z.boolean().default(true),
  showOverlapHighlight: z.boolean().default(true),
  showOpenRangeLine: z.boolean().default(false),
  dashboardMode: LuxDashboardModeSchema.default('COMPACT'),
  dashboardPosition: LuxDashboardPositionSchema.default('BOTTOM_LEFT'),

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
      '1d': false,
    }),
});

export type LuxSessionsSettings = z.infer<typeof LuxSessionsSettingsSchema>;

export const DEFAULT_LUX_SESSIONS_SETTINGS: LuxSessionsSettings = LuxSessionsSettingsSchema.parse({});

export const LUX_SESSIONS_SETTINGS_STORAGE_KEY = 'btc-terminal-lux-sessions-v1';

export const LUX_TIMEZONE_PRESETS = [
  { value: 'UTC', label: 'UTC (Exchange / 24x7)' },
  { value: 'America/New_York', label: 'America/New_York (EST/EDT)' },
  { value: 'Europe/London', label: 'Europe/London (GMT/BST)' },
  { value: 'Asia/Tokyo', label: 'Asia/Tokyo (JST UTC+9)' },
  { value: 'Australia/Sydney', label: 'Australia/Sydney (AEST/AEDT)' },
  { value: 'UTC+1', label: 'UTC+1 (CET)' },
  { value: 'UTC+3', label: 'UTC+3 (MSK/EAT)' },
  { value: 'UTC+8', label: 'UTC+8 (SGT/HKT)' },
  { value: 'UTC-4', label: 'UTC-4 (EDT)' },
  { value: 'UTC-5', label: 'UTC-5 (EST)' },
] as const;

export function parseHHMMToMinutes(hhmm: string): number {
  const clean = hhmm.replace(/\D/g, '').padStart(4, '0').slice(0, 4);
  const hh = Math.min(23, Math.max(0, Number.parseInt(clean.slice(0, 2), 10) || 0));
  const mm = Math.min(59, Math.max(0, Number.parseInt(clean.slice(2, 4), 10) || 0));
  return hh * 60 + mm;
}

export function formatMinutesToHHMM(minutes: number): string {
  const norm = ((Math.round(minutes) % 1440) + 1440) % 1440;
  const hh = Math.floor(norm / 60);
  const mm = norm % 60;
  return `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
}

export function loadPersistedLuxSessionsSettings(): LuxSessionsSettings {
  if (typeof window === 'undefined' || !window.localStorage) {
    return DEFAULT_LUX_SESSIONS_SETTINGS;
  }
  try {
    const raw = window.localStorage.getItem(LUX_SESSIONS_SETTINGS_STORAGE_KEY);
    if (!raw) return DEFAULT_LUX_SESSIONS_SETTINGS;
    const parsed = LuxSessionsSettingsSchema.safeParse(JSON.parse(raw));
    return parsed.success ? parsed.data : DEFAULT_LUX_SESSIONS_SETTINGS;
  } catch {
    return DEFAULT_LUX_SESSIONS_SETTINGS;
  }
}

export function savePersistedLuxSessionsSettings(settings: LuxSessionsSettings): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    window.localStorage.setItem(LUX_SESSIONS_SETTINGS_STORAGE_KEY, JSON.stringify(settings));
  } catch {
    // storage unavailable
  }
}
