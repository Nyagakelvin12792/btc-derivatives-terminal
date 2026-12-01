import type { NormalizedDeribitOption } from './types';

export const GRANULAR_DTE_DAYS = [
    0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10,
    11, 12, 13, 14, 15, 16, 17, 18, 19, 20,
    21, 22, 23, 24, 25, 26, 27, 28, 29, 30,
] as const;

export type GranularDteFilter = `${(typeof GRANULAR_DTE_DAYS)[number]}D`;

export const DERIBIT_DTE_FILTERS: readonly (GranularDteFilter | 'ALL')[] = [
    ...GRANULAR_DTE_DAYS.map((d) => `${d}D` as GranularDteFilter),
    'ALL',
];

export type DeribitDteFilter = (typeof DERIBIT_DTE_FILTERS)[number];

export const QUICK_DTE_FILTERS: readonly DeribitDteFilter[] = ['0D', '1D', '2D', '3D'];

export function normalizeLegacyDteQueryParam(value: string | null): string | null {
    if (value === null) return null;
    const upper = value.trim().toUpperCase();
    if (!upper) return null;
    if (upper === '0-2D') return '0D';
    return upper;
}

export function normalizeDeribitDteFilter(value: string | null | undefined): DeribitDteFilter {
    const normalized = normalizeLegacyDteQueryParam(value ?? null);
    if (normalized && isDeribitDteFilter(normalized)) {
        return normalized;
    }
    return 'ALL';
}

export function isDeribitDteFilter(value: string | null): value is DeribitDteFilter {
    return value !== null && DERIBIT_DTE_FILTERS.includes(value as DeribitDteFilter);
}

export function parseDteFilterDays(filter: DeribitDteFilter): number | null {
    if (filter === 'ALL') return null;
    const match = /^(\d+)D$/.exec(filter);
    return match ? Number.parseInt(match[1], 10) : null;
}

function hasActiveOpenInterest(option: NormalizedDeribitOption): boolean {
    return option.openInterest === undefined || option.openInterest > 0;
}

export function filterDeribitOptionsByDte(
    options: readonly NormalizedDeribitOption[],
    filter: DeribitDteFilter,
): readonly NormalizedDeribitOption[] {
    if (filter === 'ALL') return options;
    const day = parseDteFilterDays(filter);
    if (day === null) return options;

    if (day === 0) {
        const strictlyZeroDte = options.filter((option) => option.dte > 0 && option.dte <= 1.0);
        if (strictlyZeroDte.length > 0) {
            // Isolate only the nearest front expiry when multiple timestamps sit under 1.0d
            const minDte = strictlyZeroDte.reduce((min, opt) => (opt.dte < min ? opt.dte : min), Infinity);
            const front = strictlyZeroDte.find((opt) => opt.dte === minDte);
            if (front?.expiryStr) {
                const sameExpiry = strictlyZeroDte.filter((opt) => opt.expiryStr === front.expiryStr);
                if (sameExpiry.length > 0) return sameExpiry;
            }
            return strictlyZeroDte;
        }
        // Rollover edge safeguard: isolate ONLY the single nearest upcoming expiry
        const positive = options.filter((option) => option.dte > 0);
        if (positive.length === 0) return options;
        const minDte = positive.reduce((min, opt) => (opt.dte < min ? opt.dte : min), Infinity);
        const front = positive.find((opt) => opt.dte === minDte);
        return front?.expiryStr
            ? positive.filter((opt) => opt.expiryStr === front.expiryStr)
            : positive.filter((opt) => opt.dte <= minDte + 0.05);
    }

    if (day >= 1 && day <= 3) {
        const exactDayBucket = options.filter((option) => option.dte > day && option.dte <= day + 1.0);
        if (exactDayBucket.some(hasActiveOpenInterest)) {
            return exactDayBucket;
        }
        const cumulativeUpper = options.filter((option) => option.dte <= day + 1.0);
        if (cumulativeUpper.some(hasActiveOpenInterest)) {
            return cumulativeUpper;
        }
        const cumulativeAtDay = options.filter((option) => option.dte <= day);
        if (cumulativeAtDay.length > 0) return cumulativeAtDay;
        return exactDayBucket;
    }

    return options.filter((option) => option.dte <= day);
}

/**
 * Filters Deribit options by an exact expiry identifier (either Deribit expiry code like '25DEC26'
 * or ISO UTC timestamp string like '2026-12-25T08:00:00.000Z').
 */
export function filterDeribitOptionsByExactExpiry(
    options: readonly NormalizedDeribitOption[],
    exactExpiry: string | null | undefined,
): readonly NormalizedDeribitOption[] {
    const trimmed = exactExpiry?.trim();
    if (!trimmed || trimmed === 'ALL' || isDeribitDteFilter(trimmed)) {
        return options;
    }
    const upper = trimmed.toUpperCase();
    return options.filter((opt) => {
        if (String(opt.expiryStr).toUpperCase() === upper) return true;
        if (opt.expiryDate instanceof Date && opt.expiryDate.toISOString() === trimmed) return true;
        return false;
    });
}

export function filterDeribitOptionsByDteOrExpiry(
    options: readonly NormalizedDeribitOption[],
    dteFilter: DeribitDteFilter,
    exactExpiry?: string | null,
): readonly NormalizedDeribitOption[] {
    if (exactExpiry && exactExpiry.trim().length > 0 && exactExpiry !== 'ALL' && !isDeribitDteFilter(exactExpiry)) {
        return filterDeribitOptionsByExactExpiry(options, exactExpiry);
    }
    return filterDeribitOptionsByDte(options, dteFilter);
}
