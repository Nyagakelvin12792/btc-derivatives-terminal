import type { BinanceMarketBar } from '../binance/types';

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
export interface HistoricalReference {
    label: 'PDH' | 'PDL' | 'PWH' | 'PWL';
    price: number;
    periodStartMs: number;
    periodEndMs: number;
}
export interface PreviousExtremesContext {
    references: HistoricalReference[];
    dayComplete: boolean;
    weekComplete: boolean;
    calendar: 'UTC / Monday week';
}

/** Require every completed hourly candle. Never replace missing history with a partial extreme. */
export function buildPreviousExtremes(bars: readonly BinanceMarketBar[], nowMs: number, enabled: boolean): PreviousExtremesContext {
    const result: PreviousExtremesContext = { references: [], dayComplete: false, weekComplete: false, calendar: 'UTC / Monday week' };
    if (!enabled || !Number.isFinite(nowMs)) return result;
    const today = Math.floor(nowMs / DAY) * DAY;
    const week = today - ((new Date(today).getUTCDay() + 6) % 7) * DAY;
    const calculate = (start: number, end: number, highLabel: 'PDH' | 'PWH', lowLabel: 'PDL' | 'PWL') => {
        const period = bars.filter((b) => b.time * 1000 >= start && b.time * 1000 < end);
        const slots = new Map<number, BinanceMarketBar>();
        for (const b of period) {
            const t = Number(b.time) * 1000;
            if (t % HOUR !== 0 || b.closeTime !== t + HOUR - 1 || b.closeTime > nowMs ||
                !Number.isFinite(b.high) || !Number.isFinite(b.low) || b.low <= 0 || b.high < b.low || slots.has(t)) return false;
            slots.set(t, b);
        }
        if (slots.size !== (end - start) / HOUR) return false;
        let high = -Infinity;
        let low = Infinity;
        for (let t = start; t < end; t += HOUR) {
            const b = slots.get(t);
            if (!b) return false;
            high = Math.max(high, b.high);
            low = Math.min(low, b.low);
        }
        result.references.push({ label: highLabel, price: high, periodStartMs: start, periodEndMs: end },
            { label: lowLabel, price: low, periodStartMs: start, periodEndMs: end });
        return true;
    };
    result.dayComplete = calculate(today - DAY, today, 'PDH', 'PDL');
    result.weekComplete = calculate(week - 7 * DAY, week, 'PWH', 'PWL');
    return result;
}

/** Metadata only: no new watch, geometry, vote, target or entry condition. */
export function attachHistoricalReferences<T extends { price: number }>(level: T, context: PreviousExtremesContext): T & { historicalReferences: HistoricalReference[] } {
    return { ...level, historicalReferences: context.references.filter((r) => Math.abs(r.price - level.price) / level.price <= 0.001) };
}

export interface HistoricalContextLabel { labels: string; price: number; distanceBps: number }
export function compactHistoricalLabels(context: PreviousExtremesContext | undefined, price: number | null): HistoricalContextLabel[] {
    if (!context || !price || price <= 0 || !Number.isFinite(price)) return [];
    const groups: HistoricalContextLabel[] = [];
    for (const r of [...context.references].sort((a, b) => Math.abs(a.price - price) - Math.abs(b.price - price))) {
        const distanceBps = Math.abs(r.price - price) / price * 10_000;
        if (distanceBps > 10) continue;
        const same = groups.find((g) => Math.abs(g.price - r.price) < 1e-8);
        if (same) same.labels += ` / ${r.label}`;
        else groups.push({ labels: r.label, price: r.price, distanceBps });
    }
    return groups.slice(0, 2);
}

export function describeHistoricalConfluence(references: readonly HistoricalReference[], reactionType?: string): string {
    if (!references.length) return 'No prior-day/week extreme within 0.10% of this level. This does not weaken or reject the setup.';
    const labels = [...new Set(references.map((r) => r.label))].join(' / ');
    const role = reactionType?.includes('ABSORPTION') ? 'Current absorption is occurring near an earlier range boundary.'
        : reactionType === 'REJECTION' ? 'The observed rejection also tests an earlier range boundary.'
        : reactionType === 'ACCEPTANCE_CONTINUATION' || reactionType === 'PULLBACK_RETEST'
          ? 'Acceptance or a retest is being evaluated near an earlier range boundary.'
          : 'Watch whether price rejects the earlier range or accepts beyond it.';
    return `${labels} overlap: added structural context, not a calibrated probability or an extra entry requirement. ${role} Shared daily/weekly extremes are one related reference family, not independent confirmations.`;
}
