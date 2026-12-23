'use client';

import { useEffect, useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Activity, ArrowUpRight, ChartBar, ChartCandlestick, PanelRight, X } from 'lucide-react';
import { useUx21Store, type TopWorkspaceTab } from '../../lib/dashboard/ux21-store';
import type { DeribitDteFilter } from '../../lib/deribit/dte-filter';
import type { IndependentRankingsResult, Lab } from '../../lib/options/options-lab';
import { gexChange, type WallTrend } from '../../lib/options/wall-trend';
import { callWallRows, observedCallTests } from '../../lib/options/call-walls';
import { validFlow } from '../../lib/options/flow-freshness';

export function DeskNav({
    active,
    go,
    wallPanel,
    flow,
    onToggleWalls,
    onFlow,
}: {
    active: TopWorkspaceTab;
    go: (id: TopWorkspaceTab) => void;
    wallPanel: boolean;
    flow: boolean;
    onToggleWalls: () => void;
    onFlow: () => void;
}) {
    return (
        <nav className="v2-nav" aria-label="Terminal views">
            <button type="button" aria-current={active === 'CHART' ? 'page' : undefined} onClick={() => go('CHART')}>
                <ChartCandlestick />
                Chart
            </button>
            <button
                type="button"
                aria-current={active === 'CALL_WALLS' ? 'page' : undefined}
                onClick={() => go('CALL_WALLS')}
            >
                <ChartBar />
                Call Walls
            </button>
            <span />
            <button
                type="button"
                aria-label="Toggle call walls beside chart"
                title="Call walls beside chart"
                aria-pressed={wallPanel}
                onClick={onToggleWalls}
            >
                <PanelRight />
            </button>
            <button type="button" title="Order flow" aria-label="Order flow panel" aria-pressed={flow} onClick={onFlow}>
                <Activity />
            </button>
        </nav>
    );
}

const number = new Intl.NumberFormat('en-US', { maximumFractionDigits: 1 });
const dollars = new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'USD',
    notation: 'compact',
    maximumFractionDigits: 2,
});
const labels = { GROSS_SIDE_GEX: 'Call GEX', NET_GEX: 'Net GEX', OI: 'Call OI' };
type Props = {
    trend: WallTrend | null;
    lab: Lab | null | undefined;
    rankings: IndependentRankingsResult | null;
    dteFilter: DeribitDteFilter;
    exactExpiry: string | null;
    mode: 'LIVE' | 'DEMO' | 'OFFLINE' | 'Replay';
} & ({ compact: true; close: () => void; expand: () => void } | { compact?: false });

function strengthLabel(n: number) {
    if (n < 0.1) return '<0.1';
    if (n > 99.9 && n < 100) return '>99.9';
    return number.format(n);
}

export function CallWalls(props: Props) {
    const { lab, rankings, dteFilter, exactExpiry, mode, compact } = props;
    const metric = useUx21Store((s) => s.optionsWallMetric);
    const count = useUx21Store((s) => s.optionsCallWallCount);
    const [all, setAll] = useState(false);
    const [now, setNow] = useState(() => Date.now());
    useEffect(() => {
        if (mode !== 'LIVE') return;
        const timer = window.setInterval(() => setNow(Date.now()), 5000);
        return () => window.clearInterval(timer);
    }, [mode]);
    const time = new Date(lab?.asOf ?? NaN);
    const stale =
        mode === 'LIVE' && (!Number.isFinite(+time) || !validFlow(time.toISOString(), Math.max(now, Date.now()), true));
    const spot = lab?.spot ?? 0;
    const rows = useMemo(() => callWallRows(rankings, metric, spot), [rankings, metric, spot]);
    const scope =
        mode === 'DEMO' ? 'All expiries' : (exactExpiry ?? (dteFilter === 'ALL' ? 'All expiries' : dteFilter + ' DTE'));
    const message =
        mode === 'Replay'
            ? 'Call walls are unavailable in replay.'
            : mode === 'OFFLINE' || !lab
              ? 'Waiting for options data.'
              : stale
                ? 'Options data is stale. Waiting for a fresh snapshot.'
                : !count
                  ? 'Call walls are off. Choose a call wall count in Options.'
                  : !rows.length
                    ? 'No ranked calls for this expiry.'
                    : null;
    const canCompare = !compact && !message && !exactExpiry && mode === 'LIVE';
    const history = useQuery({
        queryKey: ['call-wall-tests', dteFilter],
        enabled: canCompare,
        staleTime: 60_000,
        refetchInterval: 300_000,
        retry: 1,
        queryFn: async ({ signal }) => {
            const res = await fetch(
                '/api/options/iv-walls/history?dte=' + encodeURIComponent(dteFilter) + '&limit=168',
                { signal },
            );
            if (!res.ok) throw new Error('Wall history unavailable');
            const result = await res.json();
            if (result.dteBucket !== dteFilter || !Array.isArray(result.reactions?.events))
                throw new Error('No matching history');
            return result.reactions.events;
        },
    });
    const tests = useMemo(
        () => (canCompare && history.isSuccess ? observedCallTests(history.data, lab?.asOf ?? 0) : null),
        [canCompare, history.data, history.isSuccess, lab?.asOf],
    );
    const limit = compact ? count : 8;
    const visible = all && !compact ? rows : rows.slice(0, limit);
    const { trend } = props;
    const gross = useMemo(
        () => new Map(rankings?.call.grossSideGex.ranked.map((r) => [r.strike, r.value])),
        [rankings],
    );
    const minutes = trend ? Math.floor((trend.at - trend.since) / 60000) : 0;
    const duration =
        minutes < 1 ? '<1m' : minutes < 60 ? minutes + 'm' : Math.floor(minutes / 60) + 'h ' + (minutes % 60) + 'm';
    const scopeText = (
        <p className="wall-meta">
            {scope}
            {!message && Number.isFinite(+time) && (
                <>
                    {' '}
                    · BTC ${number.format(spot)} · {time.toISOString().slice(11, 16)} UTC
                </>
            )}
        </p>
    );
    const heading = (
        <header>
            <h2>Call Walls</h2>
            <span className="v2-mode">{stale ? 'Stale' : mode}</span>
            {compact && (
                <button type="button" aria-label="Close call wall panel" onClick={props.close}>
                    <X size={16} />
                </button>
            )}
        </header>
    );
    const value = (v: number) => (metric === 'OI' ? number.format(v) + ' BTC' : dollars.format(v));
    const distance = (v: number) => (v > 0 ? '+' : '') + v.toFixed(2) + '%';
    const bar = (v: number) => (
        <div className="wall-meter">
            <span aria-hidden="true">
                <i style={{ width: v + '%' }} />
            </span>
            <b>{strengthLabel(v)}</b>
        </div>
    );
    const note = (
        <p className="wall-note">
            Strength compares {labels[metric]} across strikes. The largest has a score of 100.
            {metric === 'NET_GEX' && ' Net GEX assumes positive calls and negative puts.'} This score does not predict
            whether a wall will hold.
            {mode === 'LIVE' && ' Open interest can lag the price feed.'}
        </p>
    );

    if (compact)
        return (
            <aside className="v2-insights wall-panel" aria-label="Call walls beside chart">
                {heading}
                {scopeText}
                {message ? (
                    <p role="status">{message}</p>
                ) : (
                    <>
                        {visible.map((r) => (
                            <section key={r.strike}>
                                <div className="wall-pair">
                                    <strong>${number.format(r.strike)}</strong>
                                    <span>{distance(r.distance)}</span>
                                </div>
                                <div className="wall-pair">
                                    <span>{labels[metric]}</span>
                                    <span>{value(r.value)}</span>
                                </div>
                                {bar(r.strength)}
                            </section>
                        ))}
                        <button className="wall-link" type="button" onClick={props.expand}>
                            Compare all strikes <ArrowUpRight size={15} />
                        </button>
                        {note}
                    </>
                )}
            </aside>
        );

    return (
        <section className="wall-page" aria-label="Call wall comparison">
            <div className="wall-table">
                {heading}
                {scopeText}
                {message ? (
                    <p role="status">{message}</p>
                ) : (
                    <>
                        <table aria-label="Call wall strength">
                            <thead>
                                <tr>
                                    <th>Strike</th>
                                    <th className="wall-distance">From spot</th>
                                    <th>
                                        {labels[metric]}
                                        {mode === 'LIVE' && <span className="wall-detail">Δ GEX · 15m</span>}
                                    </th>
                                    <th>
                                        Strength <small>/ 100</small>
                                    </th>
                                    {canCompare && (
                                        <th>
                                            Held <small>· 7d</small>
                                        </th>
                                    )}
                                </tr>
                            </thead>
                            <tbody>
                                {visible.map((r) => {
                                    const test = tests?.get(r.strike);
                                    const change = trend ? gexChange(trend, r.strike, gross.get(r.strike)) : null;
                                    const direction =
                                        change === null || Math.abs(change) < 0.05
                                            ? 'flat'
                                            : change > 0
                                              ? 'up'
                                              : 'down';
                                    return (
                                        <tr key={r.strike}>
                                            <th scope="row">
                                                <span className="wall-rank">C{r.rank}</span> ${number.format(r.strike)}
                                                <small>{distance(r.distance)}</small>
                                                {trend && r.rank === 1 && (
                                                    <span className="wall-detail">Lead {duration}</span>
                                                )}
                                            </th>
                                            <td className="wall-distance">{distance(r.distance)}</td>
                                            <td>
                                                {value(r.value)}
                                                {mode === 'LIVE' && (
                                                    <span className="wall-detail" data-move={direction}>
                                                        {change === null
                                                            ? '—'
                                                            : direction === 'flat'
                                                              ? '0.0%'
                                                              : (direction === 'up' ? '↑ ' : '↓ ') +
                                                                Math.abs(change).toFixed(1) +
                                                                '%'}
                                                    </span>
                                                )}
                                            </td>
                                            <td>{bar(r.strength)}</td>
                                            {canCompare && (
                                                <td>
                                                    {test ? (
                                                        <>
                                                            {number.format((100 * test.held) / test.tests)}%
                                                            <span className="wall-detail">
                                                                {test.held} of {test.tests}
                                                            </span>
                                                        </>
                                                    ) : history.isPending ? (
                                                        '…'
                                                    ) : (
                                                        '—'
                                                    )}
                                                </td>
                                            )}
                                        </tr>
                                    );
                                })}
                            </tbody>
                        </table>
                        {rows.length > limit && (
                            <button className="wall-link" type="button" onClick={() => setAll(!all)}>
                                {all ? 'Show top ' + limit : 'Show all ' + rows.length + ' strikes'}
                            </button>
                        )}
                        {note}
                        {mode === 'LIVE' && (
                            <details className="wall-note">
                                <summary>How to read these figures</summary>Δ GEX compares gross call gamma exposure at
                                the same strike with about 15 minutes ago. Lead measures time observed at rank one.
                                Tracking starts in this tab and resets after a data gap over 90 seconds, a scope or
                                metric change, or daily settlement. A dash means insufficient data.
                            </details>
                        )}
                        <p className="wall-note">
                            {mode === 'DEMO'
                                ? 'Demo uses simulated options. Hold history is available with live data.'
                                : exactExpiry
                                  ? 'Hold history is available for expiry buckets only.'
                                  : history.isError
                                    ? 'Hold history is unavailable.'
                                    : 'Held shows how often BTC closed below the strike on an hourly test and closed at or below it two hours later. A dash means no matching test was recorded in the last 7 days.'}
                        </p>
                    </>
                )}
            </div>
        </section>
    );
}
