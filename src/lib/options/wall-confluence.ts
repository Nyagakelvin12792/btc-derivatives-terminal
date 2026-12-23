import type { DeribitOptionTrade } from '../deribit/client.server';
import type { BinanceMarketBar } from '../binance/types';
import type { WallTests } from './call-walls';

export const minute = 60000;
export type StrikeFlow = {
    strike: number;
    netUsd: number;
    grossUsd: number;
    trades: number;
    comboUsd: number;
};

// Input is already deduplicated and reconciled by the options tape. Match the
// active chain even for ALL, which can otherwise include expired instruments.
export function strikeFlows(trades: readonly DeribitOptionTrade[], expiries: ReadonlySet<string>, end: number) {
    const rows = new Map<number, StrikeFlow>();
    for (const t of trades) {
        if (t.timestampMs <= end - 15 * minute || t.timestampMs > end || !expiries.has(t.expiryStr.toUpperCase()))
            continue;
        const row = rows.get(t.strike) ?? { strike: t.strike, netUsd: 0, grossUsd: 0, trades: 0, comboUsd: 0 };
        row.netUsd += (t.direction === 'buy' ? 1 : -1) * (t.optionType === 'call' ? 1 : -1) * t.premiumUsd;
        row.grossUsd += t.premiumUsd;
        row.trades++;
        if (t.combo) row.comboUsd += t.premiumUsd;
        rows.set(t.strike, row);
    }
    return Array.from(rows.values()).sort((a, b) => a.strike - b.strike);
}

export function closedMinutes(bars: readonly BinanceMarketBar[], at: number) {
    const end = Math.floor(at / minute) * minute;
    const closed = bars.filter((b) => b.closeTime < end && b.time * 1000 >= end - 15 * minute);
    if (
        closed.length !== 15 ||
        closed.some(
            (b, i) =>
                b.time * 1000 !== end - (15 - i) * minute ||
                b.closeTime !== b.time * 1000 + minute - 1 ||
                ![b.close, b.high, b.low, b.delta, b.volume].every(Number.isFinite) ||
                b.low <= 0 ||
                b.low > b.close ||
                b.high < b.close ||
                Math.abs(b.delta) > b.volume + 1e-8,
        )
    )
        return null;
    return { bars: closed, delta: closed.reduce((sum, b) => sum + b.delta, 0), close: closed[14].close };
}

type Inputs = {
    strike: number;
    flow: StrikeFlow | null | undefined; // null: missing coverage, undefined: covered but no prints
    tape: ReturnType<typeof closedMinutes>;
    change: number | null;
    leaderMinutes: number | null;
    history?: WallTests;
};
export type Direction = 'Breakout' | 'Rejection';
export type WallSignal = {
    label: Direction | 'Mixed' | 'Flow ↑' | 'Flow ↓' | 'Neutral' | 'Thin' | 'No trades' | 'Offline' | 'Pending';
    reason: string;
    baseline?: Direction;
};

// Frozen experimental rule v1. Only closes known at the observation time are used.
export function confluence({ strike, flow, tape, change, leaderMinutes, history }: Inputs): WallSignal {
    if (flow === null || (flow && flow.strike !== strike))
        return { label: 'Offline', reason: 'A fresh, verified 15-minute options window is unavailable.' };
    if (!flow)
        return { label: 'No trades', reason: 'No trades at this strike in the selected expiries over 15 minutes.' };
    if (flow.trades < 3 || flow.grossUsd <= 0 || flow.comboUsd >= flow.grossUsd / 2)
        return {
            label: 'Thin',
            reason: 'Fewer than three trades, no premium or at least half of premium in combination trades.',
        };
    const ratio = flow.netUsd / flow.grossUsd;
    if (Math.abs(ratio) < 0.2) return { label: 'Neutral', reason: 'Net Drift is below 20% of traded premium.' };
    const positive = ratio > 0;
    const flowOnly: WallSignal = {
        label: positive ? 'Flow ↑' : 'Flow ↓',
        reason: 'Signed premium only. No recent test of this strike from below.',
    };
    if (!tape) return { ...flowOnly, reason: 'Flow only. Waiting for 15 complete one-minute price and volume bars.' };
    const { bars, delta } = tape;
    const touched = bars.some(
        (b, i) =>
            i >= 10 && i <= 13 && bars[i - 1].close < strike && b.high >= strike * 0.999 && b.low <= strike * 1.001,
    );
    if (!touched) return flowOnly;
    if (change === null || !Number.isFinite(change))
        return { label: 'Pending', reason: 'Waiting for a comparable 15-minute GEX sample.' };
    const above = bars.slice(-2).every((b) => b.close > strike * 1.001);
    const below = bars.slice(-2).every((b) => b.close < strike * 0.999);
    const baseline =
        above && delta > 0 && change <= -2 ? 'Breakout' : below && delta < 0 && change >= 2 ? 'Rejection' : undefined;
    if (!baseline)
        return {
            label: 'Mixed',
            reason: 'Two closes, 15-minute volume delta and GEX change do not confirm the same outcome.',
        };
    if (leaderMinutes !== null && leaderMinutes < 5)
        return { label: 'Mixed', reason: 'This strike has led the ranking for less than five minutes.' };
    if (history && history.tests >= 5) {
        const held = history.held / history.tests;
        if ((above && held >= 0.7) || (below && held <= 0.3))
            return { label: 'Mixed', reason: 'Prior observed holds conflict with the current test.' };
    }
    if (above !== positive)
        return { label: 'Mixed', reason: 'Exact-strike premium flow disagrees with price, delta and GEX.', baseline };
    return {
        label: baseline,
        baseline,
        reason: above
            ? 'Two closes above the wall, positive volume delta and Net Drift, and falling GEX.'
            : 'Two closes below the wall, negative volume delta and Net Drift, and rising GEX.',
    };
}

export type Observation = {
    strike: number;
    at: number;
    price: number;
    direction: Direction;
    confirmed: boolean;
    outcome?: 'hit' | 'miss' | 'missing';
};
export function observeSignals(
    log: Observation[],
    candidates: Observation[],
    bars: readonly BinanceMarketBar[],
    now: number,
) {
    const closed = new Map(
        bars
            .filter(
                (b) =>
                    b.closeTime < now &&
                    b.closeTime === b.time * 1000 + minute - 1 &&
                    Number.isFinite(b.close) &&
                    b.close > 0,
            )
            .map((b) => [b.closeTime + 1, b.close]),
    );
    const next = log
        .filter((row) => row.at >= now - 30 * 86400000)
        .map((row) => {
            const due = Math.ceil(row.at / minute) * minute + 60 * minute;
            if (row.outcome || now < due) return row;
            const price = closed.get(due);
            if (price == null) return now > due + 5 * minute ? { ...row, outcome: 'missing' as const } : row;
            const hit =
                row.direction === 'Breakout'
                    ? price > Math.max(row.strike, row.price)
                    : price < Math.min(row.strike, row.price);
            return { ...row, outcome: hit ? ('hit' as const) : ('miss' as const) };
        });
    for (const candidate of candidates) {
        if (!next.some((row) => row.strike === candidate.strike && row.at + 65 * minute > candidate.at))
            next.push(candidate);
    }
    return next.slice(-1000);
}
