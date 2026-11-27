import {
    TpoPeriodMinutes,
    TpoProfileMode,
    TpoRenderStyle,
    TpoRowsLayout,
    TpoSettings,
    DEFAULT_TPO_SETTINGS,
    TpoAnchorMode,
    TpoSettingsSchema,
    TPO_SETTINGS_STORAGE_KEY,
    loadPersistedTpoSettings,
    savePersistedTpoSettings,
} from './tpo-settings';

/**
 * Complete TPO (Time Price Opportunity / Market Profile) Engine (UX21 / UX21.2).
 *
 * Implements institutional Steidlmayer / Jim Dalton Market Profile mechanics:
 * - Configurable period letters (15m / 30m / 60m / 240m -> A..Z, a..z) per fixed range or UTC day session
 * - Supports NUMBER_OF_ROWS (up to 2,000 rows), TICKS_PER_ROW ($), and AUTO tick sizing
 * - Initial Balance (IB High / IB Low = first 2 periods A & B)
 * - Inclusive TPO Value Area (tpoPoc, tpoVah, tpoVal)
 * - Single Prints, Poor High / Poor Low, and Naked POC tracking (nPOC)
 */

export interface TpoBarInput {
    /** UTC timestamp in seconds (Lightweight Charts style) or ms (auto-detected) */
    time: number;
    open: number;
    high: number;
    low: number;
    close: number;
}

export {
    DEFAULT_TPO_SETTINGS,
    TpoSettingsSchema,
    TPO_SETTINGS_STORAGE_KEY,
    loadPersistedTpoSettings,
    savePersistedTpoSettings,
    type TpoAnchorMode,
    type TpoPeriodMinutes,
    type TpoProfileMode,
    type TpoRenderStyle,
    type TpoRowsLayout,
    type TpoSettings,
};

export const MAX_TPO_ROWS = 2000;

export interface TpoRow {
    price: number;
    low: number;
    high: number;
    letters: string[];
    tpoCount: number;
    isPoc: boolean;
    inValueArea: boolean;
    isSinglePrint: boolean;
}

export interface TpoSessionProfile {
    sessionId: string;
    startTimeSec: number;
    endTimeSec: number;
    tickStepUsd: number;
    rows: TpoRow[];
    tpoPoc: number;
    tpoVah: number;
    tpoVal: number;
    initialBalanceHigh: number;
    initialBalanceLow: number;
    singlePrints: Array<{ low: number; high: number; period: string }>;
    poorHigh: number | null;
    poorLow: number | null;
    isNakedPoc: boolean;
}

export interface TpoCompositeSummary {
    sessions: TpoSessionProfile[];
    activeSession: TpoSessionProfile | null;
    mergedProfile: TpoSessionProfile | null;
    nakedPocs: Array<{ sessionId: string; price: number; startTimeSec: number }>;
}

const TPO_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz';

function toSeconds(time: number): number {
    return time > 1e11 ? Math.floor(time / 1000) : Math.floor(time);
}

function autoTickStep(low: number, high: number): number {
    const span = Math.max(10, high - low);
    const rawStep = span / 26;
    const magnitude = Math.pow(10, Math.floor(Math.log10(rawStep)));
    const normalized = rawStep / magnitude;
    if (normalized <= 1.25) return Math.max(10, magnitude);
    if (normalized <= 2.5) return Math.max(10, 2.5 * magnitude);
    if (normalized <= 5) return Math.max(10, 5 * magnitude);
    return Math.max(10, 10 * magnitude);
}

function resolveTpoGrid(
    sessionLow: number,
    sessionHigh: number,
    tickStepSetting: number | 'AUTO',
    rowsLayout: TpoRowsLayout,
    rowSize: number,
): { low: number; step: number; rowCount: number; exactSpanMode: boolean } {
    if (rowsLayout === 'NUMBER_OF_ROWS') {
        const rowCount = Math.max(5, Math.min(MAX_TPO_ROWS, Math.round(rowSize)));
        const step = Math.max((sessionHigh - sessionLow) / rowCount, Number.EPSILON);
        return { low: sessionLow, step, rowCount, exactSpanMode: true };
    }

    let step =
        rowsLayout === 'TICKS_PER_ROW'
            ? Math.max(1, Math.round(rowSize))
            : tickStepSetting === 'AUTO'
              ? autoTickStep(sessionLow, sessionHigh)
              : Math.max(1, tickStepSetting);

    let baseBin = Math.floor(sessionLow / step);
    let topBin = Math.max(baseBin, Math.ceil(sessionHigh / step));
    let count = topBin - baseBin + 1;

    if (count > MAX_TPO_ROWS) {
        const mult = Math.ceil(count / MAX_TPO_ROWS);
        step = step * mult;
        baseBin = Math.floor(sessionLow / step);
        topBin = Math.max(baseBin, Math.ceil(sessionHigh / step));
        count = Math.min(MAX_TPO_ROWS, topBin - baseBin + 1);
    }

    return {
        low: baseBin * step,
        step,
        rowCount: count,
        exactSpanMode: false,
    };
}

function buildSingleSessionProfile(
    sessionId: string,
    bars: readonly TpoBarInput[],
    periodMinutes: TpoPeriodMinutes,
    tickStepSetting: number | 'AUTO',
    valueAreaPercent: number,
    rowsLayout: TpoRowsLayout = 'AUTO',
    rowSize = 28,
    anchorEpochToMinBar = false,
): TpoSessionProfile | null {
    if (bars.length === 0) return null;

    let sessionLow = Number.POSITIVE_INFINITY;
    let sessionHigh = Number.NEGATIVE_INFINITY;
    let minSec = Number.POSITIVE_INFINITY;
    let maxSec = Number.NEGATIVE_INFINITY;

    for (const b of bars) {
        if (!Number.isFinite(b.low) || !Number.isFinite(b.high)) continue;
        if (b.low < sessionLow) sessionLow = b.low;
        if (b.high > sessionHigh) sessionHigh = b.high;
        const sec = toSeconds(b.time);
        if (sec < minSec) minSec = sec;
        if (sec > maxSec) maxSec = sec;
    }
    if (!Number.isFinite(sessionLow) || !Number.isFinite(sessionHigh)) return null;

    const { low: gridLow, step: tickStep, rowCount, exactSpanMode } = resolveTpoGrid(
        sessionLow,
        sessionHigh,
        tickStepSetting,
        rowsLayout,
        rowSize,
    );

    const periodSeconds = periodMinutes * 60;
    const sessionAnchorStart = anchorEpochToMinBar ? minSec : Math.floor(minSec / 86_400) * 86_400;

    // Track ordered unique letters per price row index [0 .. rowCount - 1]
    const rowLetters: string[][] = Array.from({ length: rowCount }, () => []);
    const lastPeriodAtBin = new Int32Array(rowCount).fill(-1);
    let ibHigh = Number.NEGATIVE_INFINITY;
    let ibLow = Number.POSITIVE_INFINITY;

    for (const bar of bars) {
        const sec = toSeconds(bar.time);
        const periodIdx = Math.max(0, Math.floor((sec - sessionAnchorStart) / periodSeconds));
        const letter = TPO_ALPHABET[periodIdx % TPO_ALPHABET.length];

        if (periodIdx < 2) {
            if (bar.high > ibHigh) ibHigh = bar.high;
            if (bar.low < ibLow) ibLow = bar.low;
        }

        const startBin = Math.max(0, Math.min(rowCount - 1, Math.floor((bar.low - gridLow) / tickStep)));
        const endBin = Math.max(startBin, Math.min(rowCount - 1, Math.floor((bar.high - gridLow) / tickStep)));
        for (let bin = startBin; bin <= endBin; bin++) {
            if (lastPeriodAtBin[bin] === periodIdx) continue;
            lastPeriodAtBin[bin] = periodIdx;
            const arr = rowLetters[bin];
            if (periodIdx < TPO_ALPHABET.length || !arr.includes(letter)) arr.push(letter);
        }
    }

    if (!Number.isFinite(ibHigh) || !Number.isFinite(ibLow)) {
        ibHigh = bars[0].high;
        ibLow = bars[0].low;
    }

    const rawRows: Array<{ price: number; low: number; high: number; letters: string[]; tpoCount: number }> = [];
    for (let idx = 0; idx < rowCount; idx++) {
        const letters = rowLetters[idx];
        const low = gridLow + idx * tickStep;
        const high = exactSpanMode && idx === rowCount - 1 ? sessionHigh : low + tickStep;
        rawRows.push({
            price: (low + high) * 0.5,
            low,
            high,
            letters,
            tpoCount: letters.length,
        });
    }

    if (rawRows.length === 0) return null;

    // 1. TPO POC: highest tpoCount (ties break closest to midpoint of profile)
    const midPrice = (sessionLow + sessionHigh) / 2;
    let pocIdx = 0;
    for (let i = 1; i < rawRows.length; i++) {
        if (rawRows[i].tpoCount > rawRows[pocIdx].tpoCount) {
            pocIdx = i;
        } else if (
            rawRows[i].tpoCount === rawRows[pocIdx].tpoCount &&
            Math.abs(rawRows[i].price - midPrice) < Math.abs(rawRows[pocIdx].price - midPrice)
        ) {
            pocIdx = i;
        }
    }

    // 2. Inclusive 70% TPO Value Area via Dual-Row Expansion
    const totalTpos = rawRows.reduce((s, r) => s + r.tpoCount, 0);
    const target = totalTpos * (Math.max(10, Math.min(99, valueAreaPercent)) / 100);
    let included = rawRows[pocIdx].tpoCount;
    let lowIdx = pocIdx;
    let highIdx = pocIdx;

    while (included < target - 1e-9 && (lowIdx > 0 || highIdx < rawRows.length - 1)) {
        const b1 = lowIdx > 0 ? rawRows[lowIdx - 1].tpoCount : -1;
        const b2 = lowIdx > 1 ? rawRows[lowIdx - 2].tpoCount : 0;
        const a1 = highIdx < rawRows.length - 1 ? rawRows[highIdx + 1].tpoCount : -1;
        const a2 = highIdx < rawRows.length - 2 ? rawRows[highIdx + 2].tpoCount : 0;
        const bPair = b1 < 0 ? -1 : b1 + b2;
        const aPair = a1 < 0 ? -1 : a1 + a2;
        const chooseAbove = aPair > bPair || (aPair === bPair && lowIdx === 0);
        if (chooseAbove && highIdx < rawRows.length - 1) {
            highIdx++;
            included += rawRows[highIdx].tpoCount;
        } else if (lowIdx > 0) {
            lowIdx--;
            included += rawRows[lowIdx].tpoCount;
        } else {
            break;
        }
    }

    // 3. Detect Interior Single Prints (strictly 1 TPO flanked by >= 2 TPOs above and below)
    const singlePrintFlags = new Array<boolean>(rawRows.length).fill(false);
    let lastMultiIdx = -1;
    for (let i = rawRows.length - 1; i >= 0; i--) {
        if (rawRows[i].tpoCount >= 2) {
            lastMultiIdx = i;
            break;
        }
    }
    let hasSeenMultiBelow = false;
    for (let i = 0; i < rawRows.length; i++) {
        if (rawRows[i].tpoCount >= 2) {
            hasSeenMultiBelow = true;
        } else if (rawRows[i].tpoCount === 1 && hasSeenMultiBelow && i < lastMultiIdx) {
            singlePrintFlags[i] = true;
        }
    }

    const singlePrints: Array<{ low: number; high: number; period: string }> = [];
    for (let i = 0; i < rawRows.length; i++) {
        if (!singlePrintFlags[i]) continue;
        const low = rawRows[i].low;
        let high = rawRows[i].high;
        const period = rawRows[i].letters[0] ?? '?';
        while (i + 1 < rawRows.length && singlePrintFlags[i + 1]) {
            i++;
            high = rawRows[i].high;
        }
        singlePrints.push({ low, high, period });
    }

    // 4. Poor High / Poor Low (>= 2 TPOs at top-most or bottom-most populated row)
    const nonEmpty = rawRows.filter((r) => r.tpoCount > 0);
    const lowestRow = nonEmpty[0];
    const highestRow = nonEmpty[nonEmpty.length - 1];
    const poorLow = lowestRow && lowestRow.tpoCount >= 2 ? lowestRow.price : null;
    const poorHigh = highestRow && highestRow.tpoCount >= 2 ? highestRow.price : null;

    const rows: TpoRow[] = rawRows.map((r, i) => ({
        ...r,
        isPoc: i === pocIdx,
        inValueArea: i >= lowIdx && i <= highIdx,
        isSinglePrint: singlePrintFlags[i],
    }));

    return {
        sessionId,
        startTimeSec: minSec,
        endTimeSec: maxSec,
        tickStepUsd: tickStep,
        rows,
        tpoPoc: rawRows[pocIdx].price,
        tpoVah: rawRows[highIdx].price,
        tpoVal: rawRows[lowIdx].price,
        initialBalanceHigh: ibHigh,
        initialBalanceLow: ibLow,
        singlePrints,
        poorHigh,
        poorLow,
        isNakedPoc: false, // computed across sessions below
    };
}

/**
 * Computes Complete TPO Market Profiles across daily sessions + naked POC tracking.
 */
export function calculateCompleteTpoProfiles(
    bars: readonly TpoBarInput[],
    options?: Partial<Pick<TpoSettings, 'periodMinutes' | 'tickStepUsd' | 'valueAreaPercent' | 'mode' | 'rowsLayout' | 'rowSize'>>,
): TpoCompositeSummary {
    if (bars.length === 0) {
        return { sessions: [], activeSession: null, mergedProfile: null, nakedPocs: [] };
    }

    const periodMinutes = options?.periodMinutes ?? 30;
    const tickStepUsd = options?.tickStepUsd ?? 'AUTO';
    const valueAreaPercent = options?.valueAreaPercent ?? 70;
    const rowsLayout = options?.rowsLayout ?? 'AUTO';
    const rowSize = options?.rowSize ?? 28;

    const sorted = [...bars].sort((a, b) => toSeconds(a.time) - toSeconds(b.time));
    const byDay = new Map<string, TpoBarInput[]>();
    for (const bar of sorted) {
        const d = new Date(toSeconds(bar.time) * 1000).toISOString().slice(0, 10);
        const list = byDay.get(d) ?? [];
        list.push(bar);
        byDay.set(d, list);
    }

    const sessions: TpoSessionProfile[] = [];
    const dayKeys = Array.from(byDay.keys());
    for (const dayKey of dayKeys) {
        const dayBars = byDay.get(dayKey) ?? [];
        const prof = buildSingleSessionProfile(
            dayKey,
            dayBars,
            periodMinutes,
            tickStepUsd,
            valueAreaPercent,
            rowsLayout,
            rowSize,
            false,
        );
        if (prof) sessions.push(prof);
    }

    // Track Naked POCs (nPOC): prior sessions whose tpoPoc wasn't touched by ANY later session
    const nakedPocs: Array<{ sessionId: string; price: number; startTimeSec: number }> = [];
    for (let i = 0; i < sessions.length - 1; i++) {
        const sess = sessions[i];
        let touchedLater = false;
        for (let j = i + 1; j < sessions.length; j++) {
            const laterBars = byDay.get(sessions[j].sessionId) ?? [];
            if (laterBars.some((b) => b.low <= sess.tpoPoc && b.high >= sess.tpoPoc)) {
                touchedLater = true;
                break;
            }
        }
        sess.isNakedPoc = !touchedLater;
        if (!touchedLater) {
            nakedPocs.push({
                sessionId: sess.sessionId,
                price: sess.tpoPoc,
                startTimeSec: sess.startTimeSec,
            });
        }
    }

    const mergedProfile =
        sessions.length > 1
            ? buildSingleSessionProfile(
                  'COMPOSITE',
                  sorted,
                  periodMinutes,
                  tickStepUsd,
                  valueAreaPercent,
                  rowsLayout,
                  rowSize,
                  false,
              )
            : sessions[0] ?? null;

    return {
        sessions,
        activeSession: sessions[sessions.length - 1] ?? null,
        mergedProfile,
        nakedPocs,
    };
}

/**
 * Computes an Independent Fixed-Range TPO Market Profile across `[startIndex, endIndex]` (UX21.2).
 * Anchors period letter A to the first bar in the range and supports up to 2,000 rows.
 */
export function calculateFixedRangeTpoProfile(
    bars: readonly TpoBarInput[],
    startIndex: number,
    endIndex: number,
    options?: Partial<Pick<TpoSettings, 'periodMinutes' | 'tickStepUsd' | 'valueAreaPercent' | 'rowsLayout' | 'rowSize'>>,
): TpoSessionProfile | null {
    if (!bars.length) return null;
    const loIdx = Math.max(0, Math.min(bars.length - 1, Math.min(startIndex, endIndex)));
    const hiIdx = Math.max(loIdx, Math.min(bars.length - 1, Math.max(startIndex, endIndex)));
    const sliced = bars.slice(loIdx, hiIdx + 1).sort((a, b) => toSeconds(a.time) - toSeconds(b.time));
    if (!sliced.length) return null;

    return buildSingleSessionProfile(
        'FIXED_RANGE',
        sliced,
        options?.periodMinutes ?? 30,
        options?.tickStepUsd ?? 'AUTO',
        options?.valueAreaPercent ?? 70,
        options?.rowsLayout ?? 'NUMBER_OF_ROWS',
        options?.rowSize ?? 28,
        true,
    );
}
