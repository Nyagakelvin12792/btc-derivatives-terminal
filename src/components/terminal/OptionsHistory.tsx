import { useEffect, useState } from 'react';
import type { Observation } from '../../lib/options/options-lab';
import type { dailyRank, explain } from '../../lib/options/wall-history';
const stamp = (t: number) => new Date(t).toISOString().slice(0, 16).replace('T', ' ');
const usd = (n: number) =>
    n.toLocaleString('en-US', {
        style: 'currency',
        currency: 'USD',
        maximumFractionDigits: 1,
        notation: 'compact',
        signDisplay: 'exceptZero',
    });
export function Breakdown({ value: v }: { value?: ReturnType<typeof explain> }) {
    if (!v) return null;
    return (
        <details className="mt-2 border-t border-[var(--border-strong)] pt-1">
            <summary className="cursor-pointer font-semibold">Why the gap changed · {usd(v.end - v.start)}</summary>
            <p>
                {v.k.toLocaleString('en-US')} less {v.rival.toLocaleString('en-US')} · exposure per 1% move since{' '}
                {stamp(v.from)} UTC
            </p>
            <p>
                {usd(v.start)} → {usd(v.end)}
            </p>
            {Object.entries({ ...v.parts, residual: v.residual }).map(([key, n]) => (
                <div key={key} className="flex justify-between">
                    <span>
                        {
                            (
                                {
                                    oi: 'Open interest',
                                    iv: 'Implied volatility',
                                    basis: 'Forward basis',
                                    composition: 'Added / missing contracts',
                                    expired: 'Expired contracts',
                                    time: 'Time decay',
                                    spot: 'Spot',
                                    residual: 'Residual',
                                } as Record<string, string>
                            )[key]
                        }
                    </span>
                    <span>{usd(n)}</span>
                </div>
            ))}
            {v.crossed && <p>Spot crossed a strike. Directional eligibility changed.</p>}
            {v.changedRule && <p>Ranking rule changed. Both scores use the latest rule.</p>}
            <p>Sequential repricing in displayed order. Interactions depend on order. No proof of dealer trades.</p>
        </details>
    );
}
export function DvolHistory() {
    const [data, set] = useState<ReturnType<typeof dailyRank> | undefined>(undefined);
    useEffect(() => {
        const c = new AbortController();
        fetch('/api/options/vol-history', { signal: c.signal })
            .then((r) => (r.ok ? r.json() : null))
            .then(set)
            .catch(() => set(null));
        return () => c.abort();
    }, []);
    if (!data) return <p>{data === null ? 'Daily DVOL history unavailable' : 'Loading closed days…'}</p>;
    const high = Math.max(...data.points.map((p) => p[1])),
        low = Math.min(...data.points.map((p) => p[1]));
    return (
        <section
            className="rounded-lg border border-[var(--border-strong)] p-3"
            title="Deribit BTC volatility index. Percent of prior observed daily closes at or below the last completed UTC close. Missing days are excluded."
        >
            <b>
                BTC DVOL · {data.value.toFixed(2)}% ·{' '}
                {data.percentile == null ? 'Insufficient history' : data.percentile.toFixed(1) + ' percentile'}
            </b>
            <svg
                viewBox="0 0 366 40"
                role="img"
                aria-label="Daily BTC DVOL, trailing year"
                className="my-2 w-full text-[var(--accent)]"
            >
                {data.points.map(([ms, v]) => (
                    <line
                        key={ms}
                        x1={366 - (data.at - ms) / 86400000}
                        x2={366 - (data.at - ms) / 86400000}
                        y1={38 - (36 * (v - low)) / (high - low || 1)}
                        y2={40}
                        stroke="currentColor"
                        strokeWidth=".8"
                    >
                        <title>
                            {stamp(ms).slice(0, 10)} · {v}%
                        </title>
                    </line>
                ))}
            </svg>
            <p>
                Closed {stamp(data.at)} UTC · {data.count} prior days · {data.missing} missing · range {low}–{high}%.
                Index IV is separate from front-expiry IV.
            </p>
        </section>
    );
}
export function Archive({ hours, scope }: { hours: Observation[]; scope: string }) {
    const [moved, setMoved] = useState(false);
    const [month, setMonth] = useState(() => new Date().toISOString().slice(0, 7));
    const [remote, setRemote] = useState<Observation[] | null>(null);
    const [source, setSource] = useState('Device');
    useEffect(() => {
        setRemote(null);
        if (source === 'Device' || !/^\d{4}-\d{2}$/.test(month)) return;
        const c = new AbortController();
        fetch('/api/options/wall-archive?month=' + month + '&dte=' + scope, { signal: c.signal })
            .then((r) => (r.ok ? r.json() : []))
            .then((rows) => {
                if (!c.signal.aborted) setRemote(rows);
            })
            .catch(() => {
                if (!c.signal.aborted) setRemote([]);
            });
        return () => c.abort();
    }, [month, scope, source]);
    const data = source === 'Device' ? hours.filter((r) => stamp(r.at).startsWith(month)) : (remote ?? []);
    const rows = data
        .map((x, i) => ({ x, p: data[i - 1] }))
        .filter(
            ({ x, p }) =>
                !moved || (p && (['put', 'call'] as const).some((k) => x[k]?.leader.strike !== p[k]?.leader.strike)),
        )
        .reverse();
    return (
        <section className="space-y-2">
            <div className="flex items-center flex-wrap gap-3">
                <select
                    aria-label="Archive source"
                    value={source}
                    className="bg-[var(--bg-surface)]"
                    onChange={(e) => setSource(e.target.value)}
                >
                    <option>Device</option>
                    {['ALL', '0D', '7D', '14D', '30D'].includes(scope) && <option>Shared</option>}
                </select>
                <input
                    aria-label="Archive month"
                    type="month"
                    value={month}
                    max={stamp(Date.now()).slice(0, 7)}
                    onChange={(e) => setMonth(e.target.value)}
                />
                <label>
                    <input type="checkbox" checked={moved} onChange={(e) => setMoved(e.target.checked)} /> Moves only
                </label>
                <button
                    disabled={!data.length}
                    onClick={() => {
                        const link = document.createElement('a');
                        link.href = URL.createObjectURL(
                            new Blob([JSON.stringify({ scope, source, rows: data })], { type: 'application/json' }),
                        );
                        link.download = 'BTC-' + scope + '-' + month + '.json';
                        link.click();
                        setTimeout(() => URL.revokeObjectURL(link.href), 1000);
                    }}
                >
                    Export JSON
                </button>
            </div>
            <p>
                {data.length} hourly observations · UTC ·{' '}
                {source === 'Device'
                    ? 'Last 8,784 observed hours while open.'
                    : 'Scheduled samples. Missing hours remain unknown.'}{' '}
                Expand a row for competing strikes. A move between samples has no exact time.
            </p>
            {!rows.length && (
                <p>
                    {source === 'Shared' && !remote
                        ? 'Checking archive…'
                        : data.length
                          ? 'No recorded changes'
                          : 'No observations available for this month'}
                </p>
            )}
            {rows.map(({ x, p }) => (
                <details key={x.at} className="border-t border-[var(--border-strong)] py-1">
                    <summary className="cursor-pointer">
                        {stamp(x.at)} · Put {x.put?.leader.strike ?? '—'} · Call {x.call?.leader.strike ?? '—'} · ATM{' '}
                        {x.atm?.toFixed(2) ?? '—'}%{' '}
                        {p && Math.floor(x.at / 3600000) - Math.floor(p.at / 3600000) > 1 ? ' · Gap' : ''}
                    </summary>
                    <p>
                        Spot {x.spot} · Front {x.expiry} {p && p.expiry !== x.expiry ? ' · Roll' : ''}
                    </p>
                    {(['put', 'call'] as const).map((k) => (
                        <p key={k}>
                            {k} · previous {p?.[k]?.leader.strike ?? '—'} · leader OI {x[k]?.leader.oi ?? '—'} BTC ·
                            runner {x[k]?.runner?.strike ?? '—'} · gap {x[k]?.margin?.toFixed(2) ?? '—'}%
                        </p>
                    ))}
                </details>
            ))}
        </section>
    );
}
