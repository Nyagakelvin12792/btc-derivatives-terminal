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
                {data.length} {source==='Device'?'hourly':'scheduled'} observations · UTC ·{' '}
                {source === 'Device'
                    ? 'Last 8,784 observed hours while open.'
                    : 'Target every 15 minutes. Older samples were hourly. Missing intervals remain unknown.'}{' '}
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
                        {p && x.at-p.at>(source==='Device'?5400000:1350000) ? ' · Gap' : ''}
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

import { portfolio } from '../../lib/options/portfolio-check';
import type { Lab } from '../../lib/options/options-lab';
export function Scenarios({ lab, flips }: { lab: Lab; flips: readonly number[] }) {
    const result = portfolio(lab, [...flips]);
    if (!result) return <p>Contract breakdown unavailable.</p>;
    return (
        <section className="space-y-2 rounded-lg border border-[var(--border-strong)] p-3">
            <p title="Gross sums absolute contract exposures. Local sums signed exposure at strikes within 2.5% of spot.">
                Gross GEX {usd(result.gross)} · Within ±2.5% {usd(result.local)} · Vega {usd(result.vega)} / IV point
            </p>
            <details>
                <summary className="cursor-pointer font-semibold">Gamma by expiry and spot range</summary>
                {result.intervals.map((i) => (
                    <p key={i.start}>
                        {Math.round(i.start)} to {Math.round(i.end)} · midpoint{' '}
                        {!i.gross
                            ? 'unknown'
                            : Math.abs(i.net) < i.gross * 1e-6
                              ? 'near zero'
                              : i.net > 0
                                ? 'positive'
                                : 'negative'}{' '}
                        · {usd(i.net)}
                    </p>
                ))}
                <p>Midpoints use fixed IV and OI. A finite scan risks missing narrow crossings.</p>
                {result.expiries.map(([t, g]) => (
                    <p key={t}>
                        {stamp(t)} UTC · {usd(g)}
                    </p>
                ))}
            </details>
            <details>
                <summary className="cursor-pointer font-semibold">Repriced delta vs linear estimate</summary>
                <table className="w-full text-right">
                    <thead>
                        <tr>
                            <th className="text-left">Spot / IV pts / days</th>
                            <th>Repriced</th>
                            <th>Linear</th>
                            <th>Expired</th>
                        </tr>
                    </thead>
                    <tbody>
                        {result.shocks.map((x) => (
                            <tr key={x.ratio}>
                                <td className="text-left">
                                    {Math.round((x.ratio - 1) * 100)}% / {Math.round(x.iv * 100)} / {x.days}
                                </td>
                                <td>{usd(x.delta)}</td>
                                <td>{usd(x.linear)}</td>
                                <td>{x.expired}</td>
                            </tr>
                        ))}
                    </tbody>
                </table>
                <p>
                    Change in modeled delta valued at initial spot. A neutralizing hedge has the opposite sign. Expired
                    positions drop to zero. Linear estimates use starting gamma, vanna and charm and ignore settlement.
                </p>
            </details>
        </section>
    );
}

export function WallTrail({
    rows,
    scope,
    onPick,
}: {
    rows: Observation[];
    scope: string;
    onPick: (n: number) => void;
}) {
    const key = 'btc-wall-pin:' + scope;
    const [pin, set] = useState<Observation | null>(() => {
        try {
            return JSON.parse(localStorage.getItem(key) ?? 'null');
        } catch {
            return null;
        }
    });
    const [failed, fail] = useState(false);
    const first = rows[0],
        last = rows.at(-1)!;
    const ref = pin && pin.at <= last.at ? pin : first;
    const events = rows.filter(
        (r, i) => !i || (['put', 'call'] as const).some((k) => r[k]?.leader.strike !== rows[i - 1][k]?.leader.strike),
    );
    const start = first.at,
        span = Math.max(1, last.at - start);
    return (
        <details className="rounded-lg border border-[var(--border-strong)] p-2">
            <summary className="cursor-pointer font-semibold">
                Strike trail · {events.length - 1} changes · {pin && ref === pin ? 'Pinned' : 'Original'}{' '}
                {stamp(ref.at)} UTC
            </summary>
            <p>Amber marks your reference. Each step starts when observed. Blank intervals exceed two minutes.</p>
            {(['put', 'call'] as const).map((k) => {
                const base = ref[k]?.leader.strike;
                const strikes = rows.map((r) => r[k]?.leader.strike).filter((v): v is number => !!v);
                if (!strikes.length) return null;
                const min = Math.min(...strikes, base ?? Infinity),
                    max = Math.max(...strikes, base ?? -Infinity);
                const x = (r: Observation) => 5 + (590 * (r.at - start)) / span,
                    y = (n: number) => (max === min ? 22 : 40 - (36 * (n - min)) / (max - min));
                return (
                    <div key={k}>
                        <b>
                            {k} · reference {base ?? '—'} · latest {last[k]?.leader.strike ?? '—'}
                        </b>
                        <svg
                            className="w-full bg-[var(--bg-canvas)]"
                            viewBox="0 0 600 45"
                            aria-label={k + ' strike history'}
                        >
                            {base && (
                                <path
                                    d={'M5 ' + y(base) + 'H595'}
                                    stroke="#ca8a04"
                                    strokeWidth="2"
                                    strokeDasharray="5 4"
                                />
                            )}
                            {rows.map((r, i) => {
                                const n = r[k]?.leader.strike,
                                    p = rows[i - 1],
                                    prev = p?.[k]?.leader.strike;
                                if (!n) return null;
                                return (
                                    <g key={r.at} className="cursor-pointer" onClick={() => onPick(r.at)}>
                                        <title>
                                            {new Date(r.at).toISOString()} · {n}
                                        </title>
                                        {prev && r.at - p.at <= 120000 && (
                                            <path
                                                d={'M' + x(p) + ' ' + y(prev) + 'H' + x(r) + 'V' + y(n)}
                                                fill="none"
                                                stroke="currentColor"
                                            />
                                        )}
                                        <circle cx={x(r)} cy={y(n)} r="2" fill="currentColor" />
                                    </g>
                                );
                            })}
                        </svg>
                    </div>
                );
            })}
            <button
                className="font-semibold text-[var(--accent)]"
                onClick={() => {
                    try {
                        localStorage.setItem(key, JSON.stringify(last));
                        set(last);
                        fail(false);
                    } catch {
                        fail(true);
                    }
                }}
            >
                Pin selected pair
            </button>
            {failed && <span>Pin storage unavailable</span>}
            <div className="max-h-32 overflow-auto">
                {events
                    .slice()
                    .reverse()
                    .map((r) => (
                        <button key={r.at} className="block" onClick={() => onPick(r.at)}>
                            {new Date(r.at).toISOString().slice(5, 19).replace('T', ' ')} UTC · P{' '}
                            {r.put?.leader.strike ?? '—'} · C {r.call?.leader.strike ?? '—'}
                        </button>
                    ))}
            </div>
        </details>
    );
}
