export type MacroBlackoutSeverity = 'CLEAR' | 'ELEVATED_24H' | 'BLACKOUT_2H';

export interface MacroCalendarEvent {
    id: string;
    name: string;
    category: 'FOMC' | 'CPI' | 'NFP';
    timestampMs: number;
    timestampIso: string;
}

export interface MacroBlackoutStatus {
    active: boolean;
    severity: MacroBlackoutSeverity;
    nextEvent: {
        name: string;
        category: 'FOMC' | 'CPI' | 'NFP';
        timestampIso: string;
        hoursAway: number;
    } | null;
    recentOrUpcoming: MacroCalendarEvent[];
}

// Official scheduled Federal Reserve FOMC rate decision dates (2:00 PM ET -> 19:00 UTC in EST / 18:00 UTC in EDT)
const FOMC_DATES_UTC: readonly string[] = [
    // 2025
    '2025-01-29T19:00:00Z',
    '2025-03-19T18:00:00Z',
    '2025-05-07T18:00:00Z',
    '2025-06-18T18:00:00Z',
    '2025-07-30T18:00:00Z',
    '2025-09-17T18:00:00Z',
    '2025-10-29T18:00:00Z',
    '2025-12-17T19:00:00Z',
    // 2026
    '2026-01-28T19:00:00Z',
    '2026-03-18T18:00:00Z',
    '2026-04-29T18:00:00Z',
    '2026-06-17T18:00:00Z',
    '2026-07-29T18:00:00Z',
    '2026-09-16T18:00:00Z',
    '2026-10-28T18:00:00Z',
    '2026-12-09T19:00:00Z',
    // 2027
    '2027-01-27T19:00:00Z',
    '2027-03-17T18:00:00Z',
    '2027-04-28T18:00:00Z',
    '2027-06-16T18:00:00Z',
    '2027-07-28T18:00:00Z',
    '2027-09-15T18:00:00Z',
    '2027-10-27T18:00:00Z',
    '2027-12-08T19:00:00Z',
];

// Official scheduled US CPI release dates (2025-2027, 8:30 AM ET)
const CPI_DATES_UTC: readonly string[] = [
    // 2025
    '2025-01-15T13:30:00Z', '2025-02-12T13:30:00Z', '2025-03-12T12:30:00Z',
    '2025-04-10T12:30:00Z', '2025-05-13T12:30:00Z', '2025-06-11T12:30:00Z',
    '2025-07-15T12:30:00Z', '2025-08-12T12:30:00Z', '2025-09-11T12:30:00Z',
    '2025-10-15T12:30:00Z', '2025-11-13T13:30:00Z', '2025-12-10T13:30:00Z',
    // 2026
    '2026-01-13T13:30:00Z', '2026-02-11T13:30:00Z', '2026-03-11T12:30:00Z',
    '2026-04-10T12:30:00Z', '2026-05-12T12:30:00Z', '2026-06-10T12:30:00Z',
    '2026-07-14T12:30:00Z', '2026-08-12T12:30:00Z', '2026-09-11T12:30:00Z',
    '2026-10-13T12:30:00Z', '2026-11-12T13:30:00Z', '2026-12-10T13:30:00Z',
    // 2027
    '2027-01-13T13:30:00Z', '2027-02-11T13:30:00Z', '2027-03-10T12:30:00Z',
    '2027-04-13T12:30:00Z', '2027-05-12T12:30:00Z', '2027-06-10T12:30:00Z',
    '2027-07-14T12:30:00Z', '2027-08-11T12:30:00Z', '2027-09-14T12:30:00Z',
    '2027-10-13T12:30:00Z', '2027-11-10T13:30:00Z', '2027-12-10T13:30:00Z',
];

function computeNfpDatesUtc(years: readonly number[]): string[] {
    const out: string[] = [];
    for (const year of years) {
        for (let month = 0; month < 12; month++) {
            const firstOfMonth = new Date(Date.UTC(year, month, 1));
            const dayOfWeek = firstOfMonth.getUTCDay();
            const daysUntilFriday = (5 - dayOfWeek + 7) % 7;
            const nfpDate = new Date(Date.UTC(year, month, 1 + daysUntilFriday));
            const isDst = month >= 2 && month <= 10;
            nfpDate.setUTCHours(isDst ? 12 : 13, 30, 0, 0);
            out.push(nfpDate.toISOString());
        }
    }
    return out;
}

const ALL_CALENDAR_EVENTS: MacroCalendarEvent[] = (() => {
    const items: MacroCalendarEvent[] = [];
    for (const iso of FOMC_DATES_UTC) {
        items.push({
            id: `fomc:${iso.slice(0, 10)}`,
            name: `FOMC Rate Decision`,
            category: 'FOMC',
            timestampMs: Date.parse(iso),
            timestampIso: iso,
        });
    }
    for (const iso of CPI_DATES_UTC) {
        items.push({
            id: `cpi:${iso.slice(0, 10)}`,
            name: `US CPI Release`,
            category: 'CPI',
            timestampMs: Date.parse(iso),
            timestampIso: iso,
        });
    }
    for (const iso of computeNfpDatesUtc([2025, 2026, 2027])) {
        items.push({
            id: `nfp:${iso.slice(0, 10)}`,
            name: `US Non-Farm Payrolls`,
            category: 'NFP',
            timestampMs: Date.parse(iso),
            timestampIso: iso,
        });
    }
    return items.sort((a, b) => a.timestampMs - b.timestampMs);
})();

// Major US market holidays where ETF / CME bond desks are closed (2024-2027)
const HOLIDAYS_BY_YEAR: Record<number, readonly string[]> = {
    2024: ['01-01', '01-15', '02-19', '03-29', '05-27', '06-19', '07-04', '09-02', '11-28', '12-25'],
    2025: ['01-01', '01-09', '01-20', '02-17', '04-18', '05-26', '06-19', '07-04', '09-01', '11-27', '12-25'],
    2026: ['01-01', '01-19', '02-16', '04-03', '05-25', '06-19', '07-03', '09-07', '11-26', '12-25'],
    2027: ['01-01', '01-18', '02-15', '03-26', '05-31', '06-18', '07-05', '09-06', '11-25', '12-24'],
};

export function sessionDates(endDateIso: string, count: number): string[] | null {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(endDateIso) || count < 1 || count > 60) {
        return null;
    }
    let cursorMs = Date.parse(`${endDateIso}T00:00:00Z`);
    if (!Number.isFinite(cursorMs)) return null;

    const dates: string[] = [];
    let guard = 0;
    while (dates.length < count && guard < 180) {
        guard++;
        const dt = new Date(cursorMs);
        const year = dt.getUTCFullYear();
        const holidays = HOLIDAYS_BY_YEAR[year];
        if (!holidays) return null;
        const iso = dt.toISOString().slice(0, 10);
        const day = dt.getUTCDay();
        if (day !== 0 && day !== 6 && !holidays.includes(iso.slice(5))) {
            dates.unshift(iso);
        }
        cursorMs -= 86_400_000;
    }
    return dates.length === count ? dates : null;
}

/**
 * Evaluates whether current timestamp falls inside a high-volatility Tier-1 US macro blackout
 * window (±2 hours around FOMC, CPI, or NFP) or an elevated 24-hour pre-event window.
 */
export function evaluateMacroBlackout(nowMs = Date.now()): MacroBlackoutStatus {
    const TWO_HOURS_MS = 2 * 3_600_000;
    const TWENTY_FOUR_HOURS_MS = 24 * 3_600_000;

    let closestImmediate: MacroCalendarEvent | null = null;
    let minAbsDiff = Number.POSITIVE_INFINITY;
    let nextUpcoming: MacroCalendarEvent | null = null;

    for (const ev of ALL_CALENDAR_EVENTS) {
        const diff = ev.timestampMs - nowMs;
        const absDiff = Math.abs(diff);
        if (absDiff < minAbsDiff) {
            minAbsDiff = absDiff;
            closestImmediate = ev;
        }
        if (diff >= -TWO_HOURS_MS && !nextUpcoming) {
            nextUpcoming = ev;
        }
    }

    const recentOrUpcoming = ALL_CALENDAR_EVENTS.filter(
        (ev) => ev.timestampMs >= nowMs - 3 * 86_400_000 && ev.timestampMs <= nowMs + 21 * 86_400_000,
    ).slice(0, 6);

    if (closestImmediate && minAbsDiff <= TWO_HOURS_MS) {
        const hoursAway = Number(((closestImmediate.timestampMs - nowMs) / 3_600_000).toFixed(2));
        return {
            active: true,
            severity: 'BLACKOUT_2H',
            nextEvent: {
                name: closestImmediate.name,
                category: closestImmediate.category,
                timestampIso: closestImmediate.timestampIso,
                hoursAway,
            },
            recentOrUpcoming,
        };
    }

    if (nextUpcoming && nextUpcoming.timestampMs - nowMs <= TWENTY_FOUR_HOURS_MS) {
        const hoursAway = Number(((nextUpcoming.timestampMs - nowMs) / 3_600_000).toFixed(2));
        return {
            active: false,
            severity: 'ELEVATED_24H',
            nextEvent: {
                name: nextUpcoming.name,
                category: nextUpcoming.category,
                timestampIso: nextUpcoming.timestampIso,
                hoursAway,
            },
            recentOrUpcoming,
        };
    }

    return {
        active: false,
        severity: 'CLEAR',
        nextEvent: nextUpcoming
            ? {
                  name: nextUpcoming.name,
                  category: nextUpcoming.category,
                  timestampIso: nextUpcoming.timestampIso,
                  hoursAway: Number(((nextUpcoming.timestampMs - nowMs) / 3_600_000).toFixed(1)),
              }
            : null,
        recentOrUpcoming,
    };
}
