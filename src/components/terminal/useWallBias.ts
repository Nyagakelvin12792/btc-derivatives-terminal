import { useEffect, useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import type { BinanceHistorySnapshot, MarketVenue } from '../../lib/binance/types';
import type { NetDriftSummaryV1 } from '../../lib/options/net-drift';
import type { WallTests } from '../../lib/options/call-walls';
import { gexChange, type WallTrend } from '../../lib/options/wall-trend';
import { validFlow } from '../../lib/options/flow-freshness';
import { closedMinutes, confluence, minute, observeSignals, type Observation } from '../../lib/options/wall-confluence';

type Inputs = {
    enabled: boolean;
    venue: MarketVenue;
    scope: string;
    asOf: number;
    now: number;
    drift: NetDriftSummaryV1 | null;
    trend: WallTrend | null;
    gross: Map<number, number>;
    rows: readonly { strike: number; rank: number }[];
    tests: Map<number, WallTests> | null;
    loadingTests: boolean;
    benchmark?: boolean;
};
export function useWallBias({
    enabled,
    venue,
    scope,
    asOf,
    now,
    drift,
    trend,
    gross,
    rows,
    tests,
    loadingTests,
    benchmark = true,
}: Inputs) {
    const key = 'beatcoin-shadow-v1:' + venue + ':' + scope;
    const [stats, setStats] = useState<{ key: string; log: Observation[]; saved: boolean } | null>(null);
    const prices = useQuery({
        queryKey: ['wall-closed-minutes', venue],
        enabled,
        staleTime: 10000,
        refetchInterval: 15000,
        retry: 1,
        queryFn: async ({ signal }) => {
            const res = await fetch('/api/binance/history?interval=1m&limit=180&venue=' + venue, { signal });
            if (!res.ok) throw Error('Price feed unavailable');
            const page: BinanceHistorySnapshot = await res.json();
            if (
                page.dataMode !== 'LIVE' ||
                page.source !== venue ||
                page.interval !== '1m' ||
                page.symbol !== 'BTCUSDT' ||
                !Array.isArray(page.candles)
            )
                throw Error('Mismatched price feed');
            return page;
        },
    });
    const page = prices.isSuccess ? prices.data : null;
    const quotes = useMemo(() => {
        if (!enabled || !page || !validFlow(page.timestamp, now, true)) return null;
        // Never use a previously forming candle just because the wall clock advanced.
        return closedMinutes(page.candles, Math.min(now, Date.parse(page.timestamp)));
    }, [page, enabled, now]);
    const signals = useMemo(() => {
        const fresh =
            enabled &&
            drift &&
            validFlow(drift.fetchedAt, now, true) &&
            Math.abs(Date.parse(drift.fetchedAt) - asOf) <= 90000;
        const flows =
            fresh && Array.isArray(drift.strikeFlows15m)
                ? new Map(drift.strikeFlows15m.map((row) => [row.strike, row]))
                : null;
        return new Map(
            rows.map(({ strike, rank }) => {
                const flow = flows ? flows.get(strike) : null;
                const change = trend ? gexChange(trend, strike, gross.get(strike)) : null;
                const leaderMinutes = trend && rank === 1 ? (trend.at - trend.since) / minute : null;
                const signal = confluence({
                    strike,
                    flow,
                    change,
                    leaderMinutes,
                    tape: loadingTests ? null : quotes,
                    history: tests?.get(strike),
                });
                return [strike, { ...signal, flow }];
            }),
        );
    }, [rows, asOf, drift, enabled, gross, loadingTests, now, quotes, tests, trend]);
    useEffect(() => {
        if (!enabled || !benchmark || !page || !quotes) return;
        const at = Date.now();
        const candidates: Observation[] = [];
        for (const [strike, signal] of signals) {
            if (signal.baseline)
                candidates.push({
                    strike,
                    at,
                    price: quotes.close,
                    direction: signal.baseline,
                    confirmed: signal.label === signal.baseline,
                });
        }
        try {
            const old: Observation[] = JSON.parse(localStorage.getItem(key) ?? '[]');
            const log = observeSignals(old, candidates, page.candles, Math.min(at, Date.parse(page.timestamp)));
            const serialized = JSON.stringify(log);
            if (serialized !== JSON.stringify(old)) localStorage.setItem(key, serialized);
            setStats((prev) =>
                prev?.key === key && prev.saved && JSON.stringify(prev.log) === serialized
                    ? prev
                    : { key, log, saved: true },
            );
        } catch {
            setStats((prev) => (prev?.key === key && !prev.saved ? prev : { key, log: [], saved: false }));
        }
    }, [key, signals, page, quotes, enabled, benchmark]);
    const end = drift?.wallFlows15m?.end;
    const aligned = enabled && page && end && Number.isFinite(end) && end % minute === 0 &&
        end <= Date.parse(page.timestamp) && end <= now && now - end <= 150000 &&
        validFlow(page.timestamp, now, true) ? closedMinutes(page.candles, end) : null;
    return { aligned, signals, stats: stats?.key === key ? stats : null, delta: quotes?.delta };
}
