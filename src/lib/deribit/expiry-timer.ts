import type { DeribitDteFilter } from './dte-filter';
import { parseDteFilterDays } from './dte-filter';

const MONTH_MAP: Record<string, number> = {
    JAN: 0,
    FEB: 1,
    MAR: 2,
    APR: 3,
    MAY: 4,
    JUN: 5,
    JUL: 6,
    AUG: 7,
    SEP: 8,
    OCT: 9,
    NOV: 10,
    DEC: 11,
};

export type UtcTradingSessionId = 'ASIA' | 'LONDON' | 'LDN_NY_OVERLAP' | 'NEW_YORK' | 'POST_NY';

export interface UtcTradingSessionInfo {
    id: UtcTradingSessionId;
    label: string;
    shortLabel: string;
    tone: 'sky' | 'amber' | 'emerald' | 'violet' | 'muted';
}

export type ExpiryMarketPhase =
    | 'PIN_WINDOW'
    | 'PRE_EXPIRY'
    | 'POST_EXPIRY_UNPIN'
    | 'NY_REVERSAL_WINDOW'
    | 'STANDARD';

export interface ExpiryLadderItem {
    code: string;
    expiryUtcMs: number;
    remainingMs: number;
    countdownText: string;
    dteDayBucket: number;
    is0Dte: boolean;
    sessionTag: 'LONDON · 08:00 UTC';
}

export interface MarketMilestoneCountdown {
    id: 'DERIBIT_0800_UTC' | 'NY_OPEN_ET' | 'CME_FIX_LDN' | 'IBIT_CLOSE_ET';
    label: string;
    sessionTag: string;
    timeLabel: string;
    targetUtcMs: number;
    remainingMs: number;
    countdownText: string;
}

export interface ExpiryCountdownSummary {
    activeExpiry: ExpiryLadderItem;
    currentSession: UtcTradingSessionInfo;
    phase: ExpiryMarketPhase;
    phaseLabel: string;
    phaseHint: string;
    expiryLadder: ExpiryLadderItem[];
    milestones: MarketMilestoneCountdown[];
    availableDteDays: Set<number>;
}

/**
 * Parses a Deribit expiry code (e.g. "2DEC26") to its exact settlement UTC timestamp (08:00:00 UTC).
 */
export function parseDeribitExpiryCodeUtcMs(code: string): number | null {
    const match = /^(\d{1,2})([A-Z]{3})(\d{2})$/.exec(code.trim().toUpperCase());
    if (!match) return null;
    const day = Number.parseInt(match[1], 10);
    const month = MONTH_MAP[match[2]];
    const year = 2000 + Number.parseInt(match[3], 10);
    if (!Number.isInteger(day) || month === undefined || !Number.isInteger(year)) return null;

    const utcMs = Date.UTC(year, month, day, 8, 0, 0);
    const dt = new Date(utcMs);
    if (
        dt.getUTCFullYear() !== year ||
        dt.getUTCMonth() !== month ||
        dt.getUTCDate() !== day
    ) {
        return null;
    }
    return utcMs;
}

/**
 * Classifies the active global liquidity session strictly by UTC hour.
 */
export function classifyUtcSession(nowMs: number): UtcTradingSessionInfo {
    const hour = new Date(nowMs).getUTCHours();
    if (hour < 8) {
        return {
            id: 'ASIA',
            label: 'Asia Session (Pre-Expiry)',
            shortLabel: 'ASIA',
            tone: 'sky',
        };
    }
    if (hour < 13) {
        return {
            id: 'LONDON',
            label: 'London Session (Post-08:00Z)',
            shortLabel: 'LDN',
            tone: 'amber',
        };
    }
    if (hour < 17) {
        return {
            id: 'LDN_NY_OVERLAP',
            label: 'London / NY Overlap (US Open)',
            shortLabel: 'LDN/US',
            tone: 'emerald',
        };
    }
    if (hour < 21) {
        return {
            id: 'NEW_YORK',
            label: 'New York US Session',
            shortLabel: 'US/NY',
            tone: 'violet',
        };
    }
    return {
        id: 'POST_NY',
        label: 'US Close / Rollover',
        shortLabel: 'POST-NY',
        tone: 'muted',
    };
}

/**
 * Formats remaining milliseconds compactly as HH:MM:SS (< 24h) or Xd Yh Zm (>= 24h).
 */
export function formatCountdownMs(ms: number): string {
    if (!Number.isFinite(ms) || ms <= 0) return '00:00:00';
    const totalSec = Math.floor(ms / 1000);
    if (totalSec < 86_400) {
        const hrs = Math.floor(totalSec / 3600);
        const mins = Math.floor((totalSec % 3600) / 60);
        const secs = totalSec % 60;
        return `${String(hrs).padStart(2, '0')}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
    }
    const days = Math.floor(totalSec / 86_400);
    const hrs = Math.floor((totalSec % 86_400) / 3600);
    const mins = Math.floor((totalSec % 3600) / 60);
    return `${days}d ${hrs}h ${String(mins).padStart(2, '0')}m`;
}

function getZonedDateParts(utcMs: number, timeZone: string): {
    year: number;
    month: number;
    day: number;
    hour: number;
    minute: number;
    weekday: number;
} | null {
    try {
        const dtf = new Intl.DateTimeFormat('en-US', {
            timeZone,
            year: 'numeric',
            month: '2-digit',
            day: '2-digit',
            hour: '2-digit',
            minute: '2-digit',
            hour12: false,
            weekday: 'short',
        });
        const parts = dtf.formatToParts(new Date(utcMs));
        const map = new Map(parts.map((p) => [p.type, p.value]));
        const wdMap: Record<string, number> = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };
        const rawHour = Number.parseInt(map.get('hour') ?? '0', 10);
        return {
            year: Number.parseInt(map.get('year') ?? '1970', 10),
            month: Number.parseInt(map.get('month') ?? '1', 10),
            day: Number.parseInt(map.get('day') ?? '1', 10),
            hour: rawHour === 24 ? 0 : rawHour,
            minute: Number.parseInt(map.get('minute') ?? '0', 10),
            weekday: wdMap[map.get('weekday') ?? 'Mon'] ?? 1,
        };
    } catch {
        return null;
    }
}

/**
 * Resolves the next occurrence >= nowMs of a target weekday wall-clock hour/minute in a timezone.
 */
function nextWeekdayZonedTargetUtcMs(
    nowMs: number,
    timeZone: string,
    targetHour: number,
    targetMinute: number,
    fallbackUtcHour: number,
    fallbackUtcMinute: number,
): number {
    const startParts = getZonedDateParts(nowMs, timeZone);
    if (!startParts) {
        // Environment fallback in pure UTC
        const d = new Date(nowMs);
        let candidate = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), fallbackUtcHour, fallbackUtcMinute, 0);
        if (candidate <= nowMs) candidate += 86_400_000;
        while ([0, 6].includes(new Date(candidate).getUTCDay())) {
            candidate += 86_400_000;
        }
        return candidate;
    }

    // Iterate day offsets 0..4 and solve exact UTC timestamp corresponding to zone wall clock
    for (let dayOffset = 0; dayOffset <= 4; dayOffset += 1) {
        const approxUtc = nowMs + dayOffset * 86_400_000;
        const p = getZonedDateParts(approxUtc, timeZone);
        if (!p || p.weekday === 0 || p.weekday === 6) continue;

        // First guess assuming approximate UTC offset from Intl date parts
        const naiveUtc = Date.UTC(p.year, p.month - 1, p.day, targetHour, targetMinute, 0);
        const zonedAtApprox = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, 0);
        const approxDate = new Date(approxUtc);
        const approxUtcWall = Date.UTC(
            approxDate.getUTCFullYear(),
            approxDate.getUTCMonth(),
            approxDate.getUTCDate(),
            approxDate.getUTCHours(),
            approxDate.getUTCMinutes(),
            0,
        );
        const offsetMs = zonedAtApprox - approxUtcWall;
        let candidate = naiveUtc - offsetMs;

        // Refine once around DST boundaries
        const check = getZonedDateParts(candidate, timeZone);
        if (check) {
            const checkWall = Date.UTC(check.year, check.month - 1, check.day, check.hour, check.minute, 0);
            const desiredWall = Date.UTC(p.year, p.month - 1, p.day, targetHour, targetMinute, 0);
            candidate += desiredWall - checkWall;
        }

        if (candidate > nowMs) {
            return candidate;
        }
    }

    return nowMs + 86_400_000;
}

export function computeNextMarketMilestones(nowMs: number): MarketMilestoneCountdown[] {
    const dt = new Date(nowMs);
    let nextDeribitUtc = Date.UTC(dt.getUTCFullYear(), dt.getUTCMonth(), dt.getUTCDate(), 8, 0, 0);
    if (nextDeribitUtc <= nowMs) nextDeribitUtc += 86_400_000;

    const nextNyOpenMs = nextWeekdayZonedTargetUtcMs(nowMs, 'America/New_York', 9, 30, 14, 30);
    const nextCmeFixMs = nextWeekdayZonedTargetUtcMs(nowMs, 'Europe/London', 16, 0, 16, 0);
    const nextIbitCloseMs = nextWeekdayZonedTargetUtcMs(nowMs, 'America/New_York', 16, 0, 21, 0);

    return [
        {
            id: 'DERIBIT_0800_UTC',
            label: 'Deribit 0DTE Expiry',
            sessionTag: 'LONDON',
            timeLabel: '08:00 UTC',
            targetUtcMs: nextDeribitUtc,
            remainingMs: Math.max(0, nextDeribitUtc - nowMs),
            countdownText: formatCountdownMs(nextDeribitUtc - nowMs),
        },
        {
            id: 'NY_OPEN_ET',
            label: 'US / NY Cash Open',
            sessionTag: 'US SESSION',
            timeLabel: '09:30 ET',
            targetUtcMs: nextNyOpenMs,
            remainingMs: Math.max(0, nextNyOpenMs - nowMs),
            countdownText: formatCountdownMs(nextNyOpenMs - nowMs),
        },
        {
            id: 'CME_FIX_LDN',
            label: 'CME BTC Reference Fix',
            sessionTag: 'LDN/US',
            timeLabel: '16:00 LDN',
            targetUtcMs: nextCmeFixMs,
            remainingMs: Math.max(0, nextCmeFixMs - nowMs),
            countdownText: formatCountdownMs(nextCmeFixMs - nowMs),
        },
        {
            id: 'IBIT_CLOSE_ET',
            label: 'IBIT ETF Options Close',
            sessionTag: 'US CLOSE',
            timeLabel: '16:00 ET',
            targetUtcMs: nextIbitCloseMs,
            remainingMs: Math.max(0, nextIbitCloseMs - nowMs),
            countdownText: formatCountdownMs(nextIbitCloseMs - nowMs),
        },
    ];
}

function formatUtcExpiryCode(utcMs: number): string {
    const months = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];
    const d = new Date(utcMs);
    const day = d.getUTCDate();
    const mon = months[d.getUTCMonth()] ?? 'JAN';
    const yr = String(d.getUTCFullYear()).slice(-2);
    return `${day}${mon}${yr}`;
}

export function buildExpiryCountdownSummary(params: {
    expirations: readonly string[];
    dtes: readonly number[];
    dteFilter: DeribitDteFilter;
    selectedExpiry?: string | null;
    nowMs: number;
}): ExpiryCountdownSummary {
    const { expirations, dtes, dteFilter, selectedExpiry, nowMs } = params;
    const milestones = computeNextMarketMilestones(nowMs);
    const nextDaily0800Ms = milestones[0].targetUtcMs;

    const expiryLadder: ExpiryLadderItem[] = [];
    const seen = new Set<string>();
    const availableDteDays = new Set<number>([0]);

    for (let i = 0; i < expirations.length; i += 1) {
        const rawCode = String(expirations[i] ?? '').trim().toUpperCase();
        if (!rawCode || seen.has(rawCode)) continue;
        seen.add(rawCode);

        const parsedMs = parseDeribitExpiryCodeUtcMs(rawCode);
        const isoMs = parsedMs === null && /^\d{4}-\d{2}-\d{2}/.test(rawCode) ? Date.parse(rawCode) : Number.NaN;
        const resolvedParsedMs = parsedMs ?? (Number.isFinite(isoMs) ? isoMs : null);
        // Never treat historical/expired fixture dates as valid future expiries
        if (resolvedParsedMs !== null && resolvedParsedMs <= nowMs) continue;
        const fallbackDte = Number.isFinite(dtes[i]) ? dtes[i] : 0;
        const expiryUtcMs = resolvedParsedMs ?? (nowMs + Math.max(0.01, fallbackDte) * 86_400_000);
        const remainingMs = Math.max(0, expiryUtcMs - nowMs);
        if (remainingMs <= 0) continue;

        const dteDays = remainingMs / 86_400_000;
        const dteDayBucket = dteDays <= 1.0 ? 0 : Math.min(365, Math.floor(dteDays));
        if (dteDayBucket <= 30) availableDteDays.add(dteDayBucket);

        expiryLadder.push({
            code: rawCode,
            expiryUtcMs,
            remainingMs,
            countdownText: formatCountdownMs(remainingMs),
            dteDayBucket,
            is0Dte: dteDays <= 1.0,
            sessionTag: 'LONDON · 08:00 UTC',
        });
    }

    expiryLadder.sort((a, b) => a.expiryUtcMs - b.expiryUtcMs);

    const syntheticDailyItem: ExpiryLadderItem = {
        code: formatUtcExpiryCode(nextDaily0800Ms),
        expiryUtcMs: nextDaily0800Ms,
        remainingMs: Math.max(0, nextDaily0800Ms - nowMs),
        countdownText: formatCountdownMs(nextDaily0800Ms - nowMs),
        dteDayBucket: 0,
        is0Dte: true,
        sessionTag: 'LONDON · 08:00 UTC',
    };

    const filterDay = parseDteFilterDays(dteFilter);
    let activeExpiry: ExpiryLadderItem | undefined;

    if (selectedExpiry) {
        const normSel = selectedExpiry.trim().toUpperCase();
        activeExpiry = expiryLadder.find((e) => e.code === normSel);
    }
    if (!activeExpiry && filterDay !== null) {
        if (filterDay === 0) {
            activeExpiry = expiryLadder.find((e) => e.is0Dte) ?? expiryLadder[0] ?? syntheticDailyItem;
        } else {
            activeExpiry =
                expiryLadder.find((e) => e.dteDayBucket === filterDay) ??
                expiryLadder.find((e) => Math.ceil(e.remainingMs / 86_400_000) <= filterDay) ??
                expiryLadder[0] ??
                syntheticDailyItem;
        }
    }
    if (!activeExpiry) {
        activeExpiry = expiryLadder[0] ?? syntheticDailyItem;
    }

    const currentSession = classifyUtcSession(nowMs);
    const utcHour = new Date(nowMs).getUTCHours();

    let phase: ExpiryMarketPhase = 'STANDARD';
    let phaseLabel = 'STANDARD';
    let phaseHint = 'Normal dealer gamma & IV wall posture between expiry windows.';

    if (activeExpiry.is0Dte && activeExpiry.remainingMs <= 2 * 3_600_000) {
        phase = 'PIN_WINDOW';
        phaseLabel = '0DTE PIN WINDOW';
        phaseHint = 'Peak 0DTE gamma/charm into 08:00 UTC London Open — spot tends to pin toward heavy OI / Max Pain before instantaneous unpin.';
    } else if (activeExpiry.is0Dte && activeExpiry.remainingMs <= 6 * 3_600_000) {
        phase = 'PRE_EXPIRY';
        phaseLabel = 'PRE-08:00Z EXPIRY';
        phaseHint = 'Approaching Deribit 08:00 UTC London Open settlement; watch shifting 0DTE walls & fading momentum outside ±1σ IV.';
    } else if (utcHour >= 8 && utcHour <= 9) {
        phase = 'POST_EXPIRY_UNPIN';
        phaseLabel = 'LONDON UNPIN';
        phaseHint = '08:00 UTC contracts just settled — dealer pin released; watch for post-expiry sweep/headfake before real direction sets.';
    } else if (utcHour >= 13 && utcHour <= 16) {
        phase = 'NY_REVERSAL_WINDOW';
        phaseLabel = 'US / NY REVERSAL';
        phaseHint = 'NY Cash Open + IBIT ETF flows + 16:00 LDN CME Fix — prime window for US desk reversal against morning London extension.';
    }

    return {
        activeExpiry,
        currentSession,
        phase,
        phaseLabel,
        phaseHint,
        expiryLadder,
        milestones,
        availableDteDays,
    };
}
