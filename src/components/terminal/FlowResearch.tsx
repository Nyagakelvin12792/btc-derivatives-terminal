'use client';
import { useState, useMemo, useEffect, useRef } from 'react';
import { Activity, X } from 'lucide-react';
import SidePaneResizeDivider from './SidePaneResizeDivider';
import type { ClassifiedTradeV1 as Trade } from '../../lib/orderflow/contracts';
import type { RawDepthTopBookSnapshot as Book } from '../../lib/binance/liquidity-worker-protocol';
import type { MarketVenue } from '../../lib/binance/types';
import { printBar, tapeStats, clusters, type Candle, depthStep } from '../../lib/orderflow/desk-metrics';
import {
    advanceDesk,
    tracker,
    reading,
    divergence,
    evaluateRule,
    type Rule,
    type EventRow,
    type Phase,
    type Level,
    type Context,
} from '../../lib/orderflow/level-desk';
import { tdi } from './Momentum';
import { useTerminalStore } from '../../lib/dashboard/store';
import { useUx21Store } from '../../lib/dashboard/ux21-store';
import { create } from 'zustand';
const money = (x?: number | null) =>
    x == null
        ? '—'
        : x.toLocaleString('en-US', {
              style: 'currency',
              currency: 'USD',
              notation: 'compact',
              maximumFractionDigits: 2,
          });
const fmt = (x?: number | null) => (x == null ? '—' : x.toLocaleString('en-US', { maximumFractionDigits: 3 }));
const time = (ms: number) => new Date(ms).toISOString().slice(5, 19).replace('T', ' ');
const diff = (a: number | null, b: number | null) => (a == null || b == null ? null : a - b);
const button = 'rounded border border-[var(--border-strong)] px-2 py-1 hover:text-[var(--accent)]';
const input = 'rounded bg-[var(--bg-canvas)] px-1 py-1 max-w-full';
const card = 'rounded-lg border border-[var(--border-strong)] p-2 space-y-1';
const phases: Phase[] = [
    'Approach',
    'Touch',
    'Sweep',
    'Reclaim',
    'Hold',
    'Acceptance',
    'Invalidated',
    'Moved',
    'Gap',
    'Feed lost',
    'Recovered',
];
const blank: Trade[] = [];
type Props = {
    flow?: import('./FlowLayers').FlowControls;
    inspectPrint: { time: number } | null;
    candlesLive: boolean;
    live: boolean;
    venue: MarketVenue;
    scope: string;
    tf: string;
    step: number;
    now: number;
    bars: readonly Candle[];
    trades: readonly Trade[];
    healthy: boolean;
    gap: number;
    book: Book | null;
    depthGap: number;
    levels: Level[];
    ctx: Context;
    showFoot: boolean;
    showDepth: boolean;
    toggle: (k: 'footprint' | 'liquidityHeatmap') => void;
    host: () => HTMLDivElement | null;
    xy: (t: number, p: number) => [number | null, number | null];
    price: (y: number) => number | null;
    go: (t: number) => void;
    externalOpen?: boolean;
    onOpenChange?: (open: boolean) => void;
    sidebarWidth?: number;
    onResizeSidebarWidth?: (width: number) => void;
};
type Snapshot = ReturnType<typeof depthStep>;
const useSignal = create<{ key: string; hint: string; at: number }>(() => ({ key: '', hint: '', at: 0 }));
export function JevFlowHint({ venue, now }: { venue: string; now: number }) {
    const s = useSignal();
    return s.key === venue && s.hint && now - s.at < 60000 ? (
        <p className="px-3 py-2 text-xs text-[var(--accent)]">{s.hint}</p>
    ) : null;
}
function read<T>(key: string, fallback: T): T {
    try {
        const v = JSON.parse(localStorage.getItem(key) ?? 'null');
        return Array.isArray(v) === Array.isArray(fallback) && v != null ? v : fallback;
    } catch {
        return fallback;
    }
}
function Ladder({ p }: { p: Props }) {
    const [offset, select] = useState(1),
        [tick, step] = useState(5),
        [min, size] = useState(50000);
    const [fixed, lock] = useState<number | null>(p.inspectPrint?.time ?? null);
    useEffect(() => {
        if (p.inspectPrint) lock(p.inspectPrint.time);
    }, [p.inspectPrint]);
    const bar = fixed
        ? p.bars.find((x) => x.time === fixed)
        : offset
          ? p.bars.findLast((b) => (b.time + p.step) * 1000 <= p.now)
          : p.bars.at(-1);
    const [remote, set] = useState<{ t: number; rows: Trade[]; message: string } | null>(null);
    const from = bar ? bar.time * 1000 : 0,
        end = from + p.step * 1000;
    const local = useMemo(
        () => (bar ? printBar(p.trades, bar, p.step, p.now, tick, min) : null),
        [p.trades, bar, p.step, p.now, tick, min],
    );
    const data = useMemo(
        () =>
            bar && remote?.t === from && remote.rows.length && !local?.complete
                ? printBar(remote.rows, bar, p.step, p.now, tick, min)
                : local,
        [remote, from, bar, p.step, p.now, local, tick, min],
    );
    const [filter, filterSet] = useState(false);
    useEffect(() => {
        if (!p.live || !from || p.step > 3600 || local?.complete || end > p.now) return;
        const c = new AbortController();
        set({ t: from, rows: [], message: 'Checking historical prints…' });
        fetch(
            '/api/binance/agg-trades?venue=' +
                p.venue +
                '&startTime=' +
                from +
                '&endTime=' +
                (end - 1) +
                '&maxChunks=4',
            { signal: c.signal },
        )
            .then((r) => (r.ok ? r.json() : null))
            .then((x) => {
                if (!c.signal.aborted)
                    set({
                        t: from,
                        rows: x?.venue === p.venue ? (x.trades ?? []) : [],
                        message: x?.unavailableReason ?? (x?.trades?.length ? 'Historical tape' : 'No historical tape'),
                    });
            })
            .catch(() => {
                if (!c.signal.aborted) set({ t: from, rows: [], message: 'History unavailable' });
            });
        return () => c.abort();
    }, [from, end, p.live, p.step, p.venue, local?.complete]);
    return (
        <div className="space-y-2">
            <button className={button} aria-pressed={p.showFoot} onClick={() => p.toggle('footprint')}>
                {p.showFoot ? 'Hide' : 'Show'} chart footprint
            </button>
            <p>
                Zoom in for cells. Live chart cells show captured trades only. The ladder checks a closed candle against
                exchange volume.
            </p>
            <select
                className={input}
                aria-label="Footprint candle"
                value={fixed ?? -offset}
                onChange={(e) => {
                    const n = +e.target.value;
                    lock(n > 0 ? n : null);
                    if (n <= 0) select(-n);
                }}
            >
                <option value={-1}>Latest closed candle</option>
                <option value={0}>Forming candle</option>
                {fixed && bar && !p.bars.slice(-100).includes(bar) && (
                    <option value={fixed}>{time(fixed * 1000)} UTC</option>
                )}
                {p.bars
                    .slice(-100)
                    .reverse()
                    .map((x) => (
                        <option key={x.time} value={x.time}>
                            {time(x.time * 1000)} UTC
                        </option>
                    ))}
            </select>
            <div className="flex flex-wrap gap-2">
                <label>
                    Row ${' '}
                    <select className={input} value={tick} onChange={(e) => step(+e.target.value)}>
                        {[1, 5, 10, 25, 50, 100].map((n) => (
                            <option key={n}>{n}</option>
                        ))}
                    </select>
                </label>
                <label>
                    Min USD{' '}
                    <select className={input} value={min} onChange={(e) => size(+e.target.value)}>
                        {[0, 10000, 50000, 100000, 250000].map((n) => (
                            <option key={n}>{n}</option>
                        ))}
                    </select>
                </label>
                <label>
                    <input type="checkbox" checked={filter} onChange={(e) => filterSet(e.target.checked)} /> Filter rows
                </label>
            </div>
            {bar && data ? (
                <>
                    <div className={card}>
                        <b>
                            {time(from)} ·{' '}
                            {data.complete
                                ? 'Reconciled'
                                : end > p.now
                                  ? 'Forming · unconfirmed'
                                  : 'Incomplete · no confirmation'}
                        </b>
                        <p>
                            {fmt(data.volume)} / {fmt(bar.volume)} BTC · {data.count} prints ·{' '}
                            {remote?.t === from && !local?.complete ? remote.message : 'Session tape'}
                        </p>
                        <p>
                            Δ {money(data.delta)} · min {money(data.low)} · max {money(data.high)}
                        </p>
                        <p>
                            POC {fmt(data.poc)} · Unfinished{' '}
                            {data.complete
                                ? [data.unfinishedHigh ? 'high' : '', data.unfinishedLow ? 'low' : '']
                                      .filter(Boolean)
                                      .join(' & ') || 'neither'
                                : 'unknown'}
                        </p>
                        {!data.complete && (
                            <p>
                                Missing volume or taker mismatch. Historical repair covers up to 4,000 prints for
                                candles up to 1h.
                            </p>
                        )}
                    </div>
                    <p>
                        USD · 3× diagonal, $25k difference · ◆ three adjacent rows. Unfinished means both sides traded
                        in the extreme price bin.
                    </p>
                    <div className="max-h-72 overflow-auto">
                        <table className="w-full text-right">
                            <thead>
                                <tr>
                                    <th>Price</th>
                                    <th>Bid ×</th>
                                    <th>Ask</th>
                                    <th>Delta</th>
                                </tr>
                            </thead>
                            <tbody>
                                {data.rows
                                    .slice()
                                    .reverse()
                                    .filter((r) => !filter || r.bid + r.ask >= min)
                                    .map((r) => (
                                        <tr
                                            key={r.price}
                                            className={r.price === data.poc ? 'bg-[var(--accent-soft)] font-bold' : ''}
                                        >
                                            <td>
                                                {r.stack ? '◆ ' : ''}
                                                {r.price}
                                            </td>
                                            <td className={r.sell ? 'text-rose-500 font-bold' : ''}>{money(r.bid)}</td>
                                            <td className={r.buy ? 'text-teal-500 font-bold' : ''}>{money(r.ask)}</td>
                                            <td>{money(r.ask - r.bid)}</td>
                                        </tr>
                                    ))}
                            </tbody>
                        </table>
                    </div>
                </>
            ) : (
                <p>No candle selected</p>
            )}
        </div>
    );
}
function Depth({ history, p }: { history: Snapshot[]; p: Props }) {
    const [at, choose] = useState(0);
    const x = at ? history.find((v) => v.at === at) : history.at(-1);
    return (
        <div className="space-y-2">
            <button className={button} aria-pressed={p.showDepth} onClick={() => p.toggle('liquidityHeatmap')}>
                {p.showDepth ? 'Hide' : 'Show'} depth heatmap
            </button>
            <select className={input} aria-label="Book snapshot" value={at} onChange={(e) => choose(+e.target.value)}>
                <option value={0}>Latest</option>
                {history
                    .slice()
                    .reverse()
                    .map((v) => (
                        <option key={v.at} value={v.at}>
                            {time(v.at)} UTC
                        </option>
                    ))}
            </select>
            {!x || (!at && !p.book) ? (
                <p>Depth unavailable. Waiting for a synchronized book.</p>
            ) : (
                <>
                    <div className={card}>
                        <b>Top 50 per side · USD · {time(x.at)}</b>
                        <p>
                            Bid {money(x.bid)} · Ask {money(x.ask)}
                        </p>
                        <p>
                            Net {money(x.bid - x.ask)} · Imbalance{' '}
                            {x.imbalance == null ? '—' : fmt(100 * x.imbalance) + '%'}
                        </p>
                        {x.sweep && <b>Possible sweep · {x.sweep}</b>}
                    </div>
                    <p>
                        Added and removed show net visible changes. Trades are separate. R suggests possible
                        replenishment. Disappearance alone does not identify cancellation or intent.
                    </p>
                    <table className="w-full text-right">
                        <thead>
                            <tr>
                                <th>Price</th>
                                <th>Rest</th>
                                <th>Added</th>
                                <th>Removed</th>
                                <th>Traded</th>
                                <th>Age</th>
                            </tr>
                        </thead>
                        <tbody>
                            {x.rows
                                .slice()
                                .sort((a, b) => b.price - a.price)
                                .map((r) => {
                                    let i = history.indexOf(x);
                                    while (
                                        i > 0 &&
                                        history[i].continuous &&
                                        history[i - 1].rows.some(
                                            (q) => q.price === r.price && q.side === r.side && q.rest > 0,
                                        )
                                    )
                                        i--;
                                    return (
                                        <tr key={r.side + r.price}>
                                            <td className={r.side === 'asks' ? 'text-rose-500' : 'text-teal-500'}>
                                                {r.refill ? 'R ' : ''}
                                                {r.price}
                                            </td>
                                            <td>{money(r.rest)}</td>
                                            <td>{money(r.change == null ? null : Math.max(0, r.change))}</td>
                                            <td>{money(r.change == null ? null : Math.max(0, -r.change))}</td>
                                            <td>{money(r.executed)}</td>
                                            <td>{r.rest ? Math.floor((x.at - history[i].at) / 1000) + 's' : '—'}</td>
                                        </tr>
                                    );
                                })}
                        </tbody>
                    </table>
                </>
            )}
        </div>
    );
}
function Evidence({ e }: { e: EventRow }) {
    const v = e.visit;
    return (
        <div className={card}>
            <b>
                {e.kind} · {e.level.label} {fmt(e.level.price)}
            </b>
            <p>
                {time(e.at)} UTC · {fmt(e.price)} · {e.closed ? 'Close confirmed' : 'Observed'}
            </p>
            <p>{e.note}</p>
            {v && (
                <>
                    <p>
                        Frozen {fmt(v.low)}–{fmt(v.high)} · {v.from > 0 ? 'from above' : 'from below'} · extreme{' '}
                        {fmt(v.extreme)}
                    </p>
                    {v.touch && (
                        <>
                            <p>
                                Touch {time(v.touch)} · {Math.round((e.at - v.touch) / 1000)}s · {v.count} prints ·{' '}
                                {v.retests} retests
                            </p>
                            <p>
                                Volume {money(v.volume)} · Δ CVD {money(v.delta)} · response{' '}
                                {fmt(e.price - v.level.price)}
                            </p>
                            <p>
                                Δ rolling drift {money(diff(e.context.drift, v.entry.drift))} · Δ skew{' '}
                                {fmt(e.context.expiry === v.entry.expiry ? diff(e.context.skew, v.entry.skew) : null)}{' '}
                                pts · Δ net depth {money(diff(e.context.liquidity, v.entry.liquidity))}
                            </p>
                            <p>
                                Front skew {e.context.expiry || 'unavailable'} · snapshot{' '}
                                {e.context.observed ? time(e.context.observed) : '—'} · drift print{' '}
                                {e.context.driftAt ? time(e.context.driftAt) : '—'}
                            </p>
                            <p>
                                Invalidation · close {v.from > 0 ? 'below ' + fmt(v.low) : 'above ' + fmt(v.high)}.{' '}
                                {v.delta * v.from < 0 ? 'Aggressive flow opposes a hold.' : ''}
                            </p>
                        </>
                    )}
                </>
            )}
            <p>{e.tdi || 'No confirmed TDI divergence in use.'} Missing values mean unknown.</p>
        </div>
    );
}
function keyForTdi(p: Props) {
    return 'btc-flow-d1:' + p.venue + ':' + p.scope + ':' + p.tf + 'tdi';
}
function AlertEditor({
    p,
    levels,
    initial,
    rules,
    save,
    bps,
    setBps,
    sound,
    setSound,
    notify,
    setNotify,
}: {
    p: Props;
    levels: Level[];
    initial: string;
    rules: Rule[];
    save: (v: Rule[]) => void;
    bps: number;
    setBps: (v: number) => void;
    sound: boolean;
    setSound: (v: boolean) => void;
    notify: boolean;
    setNotify: (v: boolean) => void;
}) {
    const [level, target] = useState(initial || '*'),
        [first, start] = useState<Rule['first']>('Any'),
        [then, end] = useState<Phase>('Touch'),
        [condition, require] = useState<Rule['condition']>('Any'),
        [cool, wait] = useState(5),
        [hours, duration] = useState(24),
        [error, message] = useState('');
    const health = then === 'Feed lost' || then === 'Recovered',
        closed = ['Hold', 'Reclaim', 'Invalidated', 'Acceptance'].includes(then);
    const create = () => {
        const at = Date.now();
        if (!health && level !== '*' && !levels.some((x) => x.id === level)) return message('Choose a current level');
        if (
            first !== 'Any' &&
            (((first === 'Hold' || first === 'Reclaim') && !['Invalidated', 'Gap'].includes(then)) ||
                (first === 'Sweep' && ['Hold', 'Touch'].includes(then)) ||
                first === then ||
                then === 'Approach' ||
                then === 'Moved' ||
                health ||
                (then === 'Touch' && first !== 'Approach'))
        )
            return message('Choose a sequence within a visit.');
        if (condition !== 'Any' && (health || then === 'Moved' || then === 'Approach' || then === 'Touch'))
            return message('Choose a later visit event for evidence.');
        if (condition === 'TDI' && !read(keyForTdi(p), false))
            return message('Enable confirmed TDI divergence in Visits first.');
        save([
            ...rules,
            {
                id: crypto.randomUUID(),
                level: health ? 'feed' : level,
                label: health ? 'Tape' : (levels.find((x) => x.id === level)?.label ?? 'Any level'),
                first,
                then,
                tf: p.tf,
                condition,
                close: closed,
                cooldown: cool * 60000,
                expiry: at + hours * 3600000,
                created: at,
            },
        ]);
        message('Saved for ' + p.tf);
    };
    return (
        <div className="space-y-2">
            <p>
                Active while this chart is open on {p.tf}. Timeframe, venue and expiry filters are isolated. No
                automatic orders.
            </p>
            <label className="block">
                Watch{' '}
                <select
                    aria-label="Watch level"
                    className={input}
                    disabled={health}
                    value={level}
                    onChange={(e) => target(e.target.value)}
                >
                    <option value="*">Any level</option>
                    {levels.map((x) => (
                        <option key={x.id} value={x.id}>
                            {x.label} · {fmt(x.price)}
                        </option>
                    ))}
                </select>
            </label>
            <div className="flex flex-wrap gap-2">
                <label>
                    First{' '}
                    <select className={input} value={first} onChange={(e) => start(e.target.value as Rule['first'])}>
                        {['Any', 'Approach', 'Touch', 'Sweep', 'Hold', 'Reclaim'].map((x) => (
                            <option key={x}>{x}</option>
                        ))}
                    </select>
                </label>
                <label>
                    Then{' '}
                    <select className={input} value={then} onChange={(e) => end(e.target.value as Phase)}>
                        {phases.map((x) => (
                            <option key={x}>{x}</option>
                        ))}
                    </select>
                </label>
                <label>
                    And{' '}
                    <select
                        className={input}
                        value={condition}
                        onChange={(e) => require(e.target.value as Rule['condition'])}
                    >
                        {['Any', 'Delta +', 'Delta −', 'Drift rising', 'TDI'].map((x) => (
                            <option key={x}>{x}</option>
                        ))}
                    </select>
                </label>
                <label>
                    Zone ±bp{' '}
                    <select className={input} value={bps} onChange={(e) => setBps(+e.target.value)}>
                        {[1, 2, 5, 10, 20].map((n) => (
                            <option key={n}>{n}</option>
                        ))}
                    </select>
                </label>
                <label>
                    Cooldown min{' '}
                    <select className={input} value={cool} onChange={(e) => wait(+e.target.value)}>
                        {[0, 1, 5, 15, 60].map((n) => (
                            <option key={n}>{n}</option>
                        ))}
                    </select>
                </label>
                <label>
                    Expires h{' '}
                    <select className={input} value={hours} onChange={(e) => duration(+e.target.value)}>
                        {[1, 4, 12, 24, 168].map((n) => (
                            <option key={n}>{n}</option>
                        ))}
                    </select>
                </label>
            </div>
            <p>
                {closed ? 'Closed candle' : 'Intrabar'} · Zone width applies to new point visits. Drawn zones keep their
                bounds.
            </p>
            <div className="flex gap-3 items-center">
                <button className={button} onClick={create}>
                    Create alert
                </button>
                <label>
                    <input type="checkbox" checked={sound} onChange={(e) => setSound(e.target.checked)} /> Sound
                </label>
                <label>
                    <input
                        type="checkbox"
                        checked={notify}
                        onChange={async (e) => {
                            if (!e.target.checked) return setNotify(false);
                            if (!('Notification' in window)) return message('Browser notifications unavailable');
                            try {
                                const granted = (await Notification.requestPermission()) === 'granted';
                                setNotify(granted);
                                if (!granted) message('Permission denied');
                            } catch {
                                message('Browser notifications unavailable');
                            }
                        }}
                    />{' '}
                    Browser
                </label>
            </div>
            {error && <p role="status">{error}</p>}
            {rules.map((r) => (
                <div key={r.id} className={card}>
                    <button className="float-right" onClick={() => save(rules.filter((x) => x.id !== r.id))}>
                        Remove
                    </button>
                    <b>
                        {r.label} · {r.first} → {r.then}
                    </b>
                    <p>
                        {r.condition} · {r.tf} · {r.expiry <= p.now ? 'Expired' : 'Until ' + time(r.expiry) + ' UTC'} ·{' '}
                        {r.cooldown / 60000}m
                    </p>
                </div>
            ))}
        </div>
    );
}
function readyVisits(active: Map<string, import('../../lib/orderflow/level-desk').Visit>, healthy: boolean) {
    return healthy ? [...active.values()].filter((v) => v.touch).slice(0, 5) : [];
}
export default function FlowResearch(p: Props) {
    const key = 'btc-flow-d1:' + p.venue + ':' + p.scope + ':' + p.tf;
    const [internalOpen, setInternalOpen] = useState(false);
    const open = p.externalOpen ?? internalOpen;
    const toggle = (next: boolean) => {
        if (p.externalOpen === undefined) setInternalOpen(next);
        p.onOpenChange?.(next);
    };
    const [tab, select] = useState('Footprint'),
        [query, search] = useState(''),
        [focus, pick] = useState<EventRow | null>(null);
    const [target, setTarget] = useState(''),
        [custom, mark] = useState<Level[]>(() => read(key + 'levels', []));
    const [events, log] = useState<EventRow[]>(() => read(key + 'events', [])),
        [rules, update] = useState<Rule[]>(() => read(key + 'rules', []));
    const [sound, setSound] = useState(false),
        [notify, setNotify] = useState(false),
        [bps, setBps] = useState<number>(() => read(key + 'bps', 2)),
        [useTdi, enableTdi] = useState<boolean>(() => read(key + 'tdi', false));
    const [toast, announce] = useState<EventRow | null>(null),
        [error, fail] = useState(false);
    const [localBubbles, setLocalBubbles] = useState(false);
    const bubbles = p.flow?.bubbles ?? localBubbles, overlay = p.flow?.setBubbles ?? setLocalBubbles;
    const minUsd = p.flow?.minUsd ?? 0;
    const liquidations = p.flow?.liquidations ?? [];
    const [side, filter] = useState('Both'),
        [percent, cut] = useState(95),
        [span, period] = useState(60),
        [ms, bucket] = useState(1000),
        [anchor, setAnchor] = useState(0);
    const [chosen, inspect] = useState<ReturnType<typeof clusters>[number] | null>(null);
    const [history, setHistory] = useState<Snapshot[]>([]);
    const last = useRef<{ book: Book; prior: Book | null; gap: number } | null>(null);
    const engine = useRef(tracker());
    const audio = useRef<AudioContext | null>(null);
    const store = (suffix: string, value: unknown) => {
        try {
            localStorage.setItem(key + suffix, JSON.stringify(value));
        } catch {
            fail(true);
        }
    };
    useEffect(() => {
        store('bps', bps);
        store('tdi', useTdi);
    }, [bps, useTdi]);
    const save = (rs: Rule[]) => {
        update(rs);
        store('rules', rs);
    };
    const levels = [...p.levels, ...custom].filter(
        (x, i, a) => Number.isFinite(x.price) && x.price > 0 && a.findIndex((y) => y.id === x.id) === i,
    );
    const stats = useMemo(
        () => tapeStats(p.live ? p.trades : blank, p.now, anchor || p.now - span * 1000),
        [p.trades, p.live, p.now, anchor, span],
    );
    const groups = useMemo(() => {
        if (!p.live || (!bubbles && (!open || tab !== 'Tape'))) return [];
        const list = clusters(
            stats.rows.filter((x) => x.tradeTime >= p.now - span * 1000),
            ms,
        );
        const sorted = list.map((x) => x.usd).sort((a, b) => a - b);
        const min = sorted[Math.floor((sorted.length * percent) / 100)] ?? 0;
        return list.filter((x) => x.usd >= Math.max(min,minUsd) && (side === 'Both' || side === x.side)).reverse();
    }, [stats.rows, span, ms, percent, minUsd, side, p.now, bubbles, open, tab, p.live]);
    useEffect(() => {
        if (p.inspectPrint) {
            select('Footprint');
            toggle(true);
        }
    }, [p.inspectPrint]);
    const newest = p.bars.at(-1);
    const closed =
        p.candlesLive &&
        newest &&
        newest.time * 1000 <= p.now &&
        (newest.time + p.step) * 1000 > p.now &&
        p.bars.at(-2)?.time === newest.time - p.step
            ? p.bars.at(-2)
            : undefined;
    const signal = useMemo(() => {
        if (!useTdi || !closed) return '';
        const bars = p.bars.filter((b) => b.time <= closed.time).slice(-200);
        const d = divergence(
            bars,
            tdi(bars).map((x) => x.v[0]),
            p.step,
        );
        return d
            ? d.side + ' TDI · pivot ' + time(d.pivot * 1000) + ' · confirmed ' + time(d.confirmed * 1000) + ' UTC'
            : '';
    }, [useTdi, closed?.time, p.step]);
    useEffect(() => {
        if (!p.live || !p.book) {
            last.current = null;
            return;
        }
        const a = last.current;
        if (a?.book.lastUpdateId === p.book.lastUpdateId && a.gap === p.depthGap) return;
        const b = p.book;
        const next = depthStep(a && a.gap === p.depthGap ? a.book : null, b, stats.rows, p.healthy);
        const corrected =
            a && a.prior && a.gap === p.depthGap && p.healthy ? depthStep(a.prior, a.book, stats.rows, true) : null;
        last.current = { book: b, prior: a && a.gap === p.depthGap && p.healthy ? a.book : null, gap: p.depthGap };
        setHistory((h) => [
            ...h
                .filter((r) => r.at < b.eventTime)
                .slice(-119)
                .map((r) => (corrected && corrected.at === r.at ? corrected : r)),
            next,
        ]);
    }, [p.book, p.live, p.depthGap, p.healthy, stats.rows]);
    const frame = history.at(-1);
    useEffect(() => {
        if (!p.live) {
            engine.current = tracker();
            return;
        }
        const ctx = {
            ...p.ctx,
            liquidity: p.book && frame && p.now >= frame.at && p.now - frame.at < 3500 ? frame.bid - frame.ask : null,
        };
        const incoming = advanceDesk(engine.current, {
            at: p.now,
            levels,
            context: ctx,
            trades: p.trades,
            healthy: p.healthy,
            gap: p.gap,
            price: p.bars.at(-1)?.close ?? 0,
            closed,
            end: closed ? (closed.time + p.step) * 1000 : 0,
            baseline: stats.baseUsd,
            tdi: signal,
            tf: p.tf,
            step: p.step,
            proximity: bps,
        });
        if (!incoming.length) return;
        const next = rules.map((r) => ({ ...r, armed: { ...r.armed } }));
        for (const e of incoming) {
            const hits = next.filter((r) => evaluateRule(r, e, p.tf));
            if (hits.length) {
                e.alert = hits.map((r) => r.id).join(',');
                announce(e);
                if (sound && audio.current) {
                    const ac = audio.current;
                    const osc = ac.createOscillator(),
                        gain = ac.createGain();
                    gain.gain.value = 0.04;
                    osc.connect(gain);
                    gain.connect(ac.destination);
                    osc.start();
                    osc.stop(ac.currentTime + 0.15);
                }
                if (notify && 'Notification' in window && Notification.permission === 'granted')
                    try {
                        new Notification('BTC · ' + p.tf, {
                            body: e.level.label + ' · ' + e.kind + ' ' + fmt(e.price),
                            tag: e.id,
                        });
                    } catch {
                        setNotify(false);
                    }
            }
        }
        const all = [...incoming.reverse(), ...events].slice(0, 400);
        log(all);
        store('events', all);
        save(next);
    }, [p.now, p.live]);
    useEffect(() => {
        if (!toast) return;
        const id = setTimeout(() => announce(null), 9000);
        return () => clearTimeout(id);
    }, [toast]);
    useEffect(
        () => () => {
            void audio.current?.close();
            useSignal.setState({ hint: '', at: 0 });
        },
        [],
    );
    const latest = events[0];
    const watching = readyVisits(engine.current.active, p.healthy);

    useEffect(() => {
        const liveVisit = [...engine.current.active.values()].find(
            (v) => v.touch && v.phase !== 'Hold' && v.phase !== 'Reclaim',
        );
        const hint = !p.live
            ? ''
            : !p.healthy
              ? 'Tape unavailable · flow confirmation paused'
              : liveVisit
                ? liveVisit.level.label +
                  ' · ' +
                  liveVisit.phase +
                  ' · ' +
                  reading(liveVisit) +
                  ' · ' +
                  (closed ? 'await close' : 'candle feed pending') +
                  ' ' +
                  signal
                : latest && p.now - latest.at < 60000
                  ? latest.level.label + ' · ' + latest.kind + ' · ' + latest.note + ' ' + signal
                  : signal;
        useSignal.setState({ key: p.venue, hint, at: p.now });
    }, [p.live, p.healthy, p.venue, p.now, latest, signal]);
    const show = (e: EventRow) => {
        pick(e);
        select('Visits');
        toggle(true);
        search('');
    };
    const alertFor = (l: Level) => {
        setTarget(l.id);
        select('Alerts');
        toggle(true);
    };
    const config = useRef({ p, levels, custom });
    config.current = { p, levels, custom };
    useEffect(() => {
        const root = p.host()?.parentElement;
        if (!root) return;
        function menu(e: MouseEvent) {
            const { p, levels, custom } = config.current;
            if (
                !p.live ||
                !(e.target instanceof Element) ||
                e.target.closest('button,details,input,select,aside,dialog,[data-flow-research]')
            )
                return;
            const host = p.host();
            if (!host) return;
            const rect = host.getBoundingClientRect(),
                y = e.clientY - rect.top;
            if (y < 0 || y > rect.height || e.clientX < rect.left || e.clientX > rect.right) return;
            const price = p.price(y);
            if (!price || price <= 0) return;
            e.preventDefault();
            const nearest = levels
                .filter(
                    (l) =>
                        (price >= (l.bandLow ?? Infinity) && price <= (l.bandHigh ?? -Infinity)) ||
                        Math.abs((p.xy(0, l.price)[1] ?? -999) - y) <= 8,
                )
                .sort((a, b) => Math.abs(a.price - price) - Math.abs(b.price - price))[0];
            if (nearest) return alertFor(nearest);
            const level = {
                price: +price.toFixed(2),
                id: 'fixed-' + price.toFixed(2),
                label: 'Chart ' + price.toFixed(2),
            };
            const list = [level, ...custom.filter((r) => r.id !== level.id)].slice(0, 50);
            mark(list);
            store('levels', list);
            alertFor(level);
        }
        root.addEventListener('contextmenu', menu, true);
        return () => root.removeEventListener('contextmenu', menu, true);
    }, [p.live]);
    const layer = useRef<HTMLDivElement>(null);
    useEffect(() => {
        if (!p.live || (!bubbles && !events.length && !liquidations.length)) return;
        let id = 0;
        const draw = () => {
            if (layer.current)
                for (const node of layer.current.querySelectorAll<HTMLElement>('[data-point]')) {
                    const [x, y] = config.current.p.xy(Number(node.dataset.point), Number(node.dataset.price));
                    const transform =
                        x == null || y == null
                            ? 'translate(-100px,-100px)'
                            : 'translate(' + x + 'px,' + y + 'px) translate(-50%,-50%)';
                    if (node.style.transform !== transform) node.style.transform = transform;
                }
            id = requestAnimationFrame(draw);
        };
        draw();
        return () => cancelAnimationFrame(id);
    }, [p.live, bubbles, events.length, liquidations.length]);
    const barTime = (at: number) => Math.floor(at / (1000 * p.step)) * p.step;
    const markers = events
        .slice(0, 100)
        .filter(
            (e, i, a) =>
                e.visit &&
                a.findIndex((r) => r.visit && barTime(e.at) === barTime(r.at) && r.level.id === e.level.id) === i,
        )
        .slice(0, 18);
    const ready = p.live && p.healthy;
    return (
        <>
            <div
                ref={layer}
                className="col-start-1 row-span-full relative z-20 pointer-events-none overflow-hidden"
                data-flow-research=""
            >
                {p.live && liquidations.slice(0,100).map(row => {
                    const size = Math.min(32, 7 + Math.sqrt(row.usd/4000));
                    return <button type="button" key={row.id} data-point={row.at/1000} data-price={row.price}
                        title={time(row.at)+' · '+row.side+' liquidation · '+money(row.usd)}
                        data-testid="liquidation-marker" className="pointer-events-auto absolute left-0 top-0 z-10"
                        onClick={()=>{select('Tape');toggle(true);}}
                        style={{width:size,height:size,clipPath:'polygon(50% 0,100% 50%,50% 100%,0 50%)',
                            background:row.side==='Long'?'#ffb64b':'#ae85ff'}}/>;
                })}
                {ready &&
                    bubbles &&
                    groups.slice(0, 60).map((g) => {
                        const d = Math.min(40, 5 + Math.sqrt(g.usd / 2500));
                        return (
                            <button
                                key={g.time + g.side}
                                data-point={g.time / 1000}
                                data-testid="big-trade"
                                data-price={g.price}
                                title={time(g.time) + ' ' + g.side + ' ' + money(g.usd)}
                                className="pointer-events-auto absolute left-0 top-0 rounded-full border"
                                style={{
                                    width: d,
                                    height: d,
                                    background: g.side === 'BUY' ? '#10b98155' : '#f43f5e55',
                                    borderColor: g.side === 'BUY' ? '#10b981' : '#f43f5e',
                                }}
                                onClick={() => {
                                    inspect(g);
                                    select('Tape');
                                    toggle(true);
                                }}
                            />
                        );
                    })}
                {p.live &&
                    markers.map((e) => (
                        <button
                            key={e.id}
                            data-point={barTime(e.at)}
                            data-price={e.level.price}
                            className="absolute top-0 left-0 pointer-events-auto rounded-full bg-[var(--bg-surface)] px-1 text-[11px] text-[var(--accent)]"
                            title={e.kind + ' · ' + e.level.label + ' · ' + time(e.at)}
                            onClick={() => show(e)}
                        >
                            {e.kind === 'Approach'
                                ? '◌'
                                : e.kind === 'Sweep'
                                  ? '◇'
                                  : e.kind === 'Touch'
                                    ? '◎'
                                    : e.kind === 'Reclaim' || e.kind === 'Hold'
                                      ? e.visit!.from > 0
                                          ? '▲'
                                          : '▼'
                                      : e.kind === 'Acceptance'
                                        ? '◆'
                                        : '×'}
                        </button>
                    ))}
            </div>
            <button
                type="button"
                data-flow-research=""
                data-testid="right-rail-order-flow-btn"
                aria-label="Order flow"
                aria-expanded={open}
                title="Order flow (Footprint · Tape · Depth · Visits · Alerts)"
                className={
                    'col-start-3 row-start-1 justify-self-center self-start mt-2 z-30 flex h-8 w-8 items-center justify-center rounded-[var(--radius-sm)] border transition-colors cursor-pointer ' +
                    (open
                        ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]'
                        : 'border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:border-[var(--border-strong)]')
                }
                onClick={() => toggle(!open)}
            >
                <Activity className="size-4" aria-hidden="true" />
            </button>
            {toast && (
                <button
                    type="button"
                    className="col-start-1 row-start-1 justify-self-start self-start ml-2 mt-12 z-50 rounded-lg bg-[var(--bg-surface)] p-2 text-xs text-[var(--accent)]"
                    onClick={() => {
                        show(toast);
                        announce(null);
                    }}
                    role="status"
                >
                    {toast.kind} · {toast.level.label} · {fmt(toast.price)} ↗
                </button>
            )}
            {open && (
                <div
                    className="col-start-2 row-span-full flex min-h-0 h-full max-md:fixed max-md:inset-0 max-md:z-50 max-md:w-full max-md:bg-[var(--bg-surface)]"
                    data-testid="right-sidebar-order-flow-wrap"
                    style={{ ['--right-sidebar-w' as string]: `${p.sidebarWidth ?? 360}px` }}
                >
                    <div className="hidden md:flex">
                        <SidePaneResizeDivider
                            paneLabel="Order flow"
                            width={p.sidebarWidth ?? 360}
                            onChangeWidth={(w) => p.onResizeSidebarWidth?.(w)}
                        />
                    </div>
                    <aside
                        data-flow-research=""
                        aria-label="Order flow research"
                        onKeyDown={(e) => {
                            if (e.key === 'Escape') {
                                e.stopPropagation();
                                toggle(false);
                            }
                        }}
                        className="flex h-full min-h-0 w-full md:w-[var(--right-sidebar-w)] flex-col overflow-auto border-l border-[var(--border-strong)] bg-[var(--bg-surface)] p-3 text-xs leading-5 text-[var(--text-primary)] tabular-nums"
                        onWheel={(e) => e.stopPropagation()}
                    >
                        <div className="mb-1 flex items-center justify-between gap-2">
                            <b>
                                BTC · {p.venue === 'BINANCE_PERP' ? 'Binance perpetual' : 'Binance spot'} · {p.tf} · UTC
                            </b>
                            <button
                                type="button"
                                aria-label="Close order flow"
                                onClick={() => toggle(false)}
                                className="rounded p-1 text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] cursor-pointer"
                            >
                                <X className="size-3.5" aria-hidden="true" />
                            </button>
                        </div>
                    <div className="my-2 flex flex-wrap gap-2 border-b border-[var(--border-strong)]">
                        {['Footprint', 'Tape', 'Depth', 'Visits', 'Alerts'].map((k) => (
                            <button
                                key={k}
                                aria-pressed={tab === k}
                                className={
                                    'pb-1 ' +
                                    (tab === k ? 'border-b-2 border-current text-[var(--accent)] font-semibold' : '')
                                }
                                onClick={() => select(k)}
                            >
                                {k}
                            </button>
                        ))}
                    </div>
                    {!p.live ? (
                        <p>
                            Switch to live mode for observed order flow. Replay and demo do not receive live evidence.
                        </p>
                    ) : (
                        <>
                            {!ready && (
                                <p>
                                    Trade feed unavailable, stale or recovering. Live confirmations paused. Last print{' '}
                                    {p.trades.length ? time(p.trades.at(-1)!.tradeTime) : 'unknown'}.
                                </p>
                            )}
                            {!closed && <p>Waiting for consecutive chart candles. Close signals and TDI paused.</p>}
                            {error && <p>Browser storage unavailable. Changes are temporary.</p>}
                            {tab === 'Footprint' && <Ladder p={p} />}
                            {tab === 'Depth' && <Depth p={p} history={history} />}
                            {tab === 'Tape' && (
                                <div className="space-y-2">
                                    {p.flow && <label className="flex items-center justify-between">Big trade minimum USD
                                        <input type="number" min="0" step="10000" className={input+' w-28'} value={minUsd}
                                            onChange={e=>p.flow?.setMinUsd(Math.max(0,Number(e.target.value)))}/>
                                    </label>}
                                    {liquidations.length>0 && <div className="max-h-32 overflow-auto">
                                        <strong>Sampled liquidations · UTC</strong>
                                        {liquidations.map(r=><div key={r.id} className="flex justify-between font-mono">
                                            <span>{time(r.at).slice(-8)}</span><span style={{color:r.side==='Long'?'#ffb64b':'#ae85ff'}}>{r.side}</span>
                                            <span>{r.price.toFixed(1)}</span><span>{money(r.usd)}</span></div>)}
                                    </div>}
                                    <div className="flex flex-wrap gap-2">
                                        <button
                                            aria-pressed={bubbles}
                                            className={button}
                                            onClick={() => overlay(!bubbles)}
                                        >
                                            {bubbles ? 'Hide' : 'Show'} bubbles
                                        </button>
                                        <select
                                            className={input}
                                            aria-label="Aggressor"
                                            value={side}
                                            onChange={(e) => filter(e.target.value)}
                                        >
                                            {['Both', 'BUY', 'SELL'].map((x) => (
                                                <option key={x}>{x}</option>
                                            ))}
                                        </select>
                                        <select
                                            className={input}
                                            aria-label="Minimum percentile"
                                            value={percent}
                                            onChange={(e) => cut(+e.target.value)}
                                        >
                                            {[0, 50, 75, 90, 95, 99].map((n) => (
                                                <option key={n} value={n}>
                                                    P{n}+
                                                </option>
                                            ))}
                                        </select>
                                        <select
                                            className={input}
                                            aria-label="Tape window"
                                            value={span}
                                            onChange={(e) => period(+e.target.value)}
                                        >
                                            {[10, 60, 300, 900].map((n) => (
                                                <option key={n} value={n}>
                                                    {n}s
                                                </option>
                                            ))}
                                        </select>
                                        <select
                                            className={input}
                                            aria-label="Bubble interval"
                                            value={ms}
                                            onChange={(e) => bucket(+e.target.value)}
                                        >
                                            {[100, 500, 1000, 5000].map((n) => (
                                                <option key={n} value={n}>
                                                    {n}ms
                                                </option>
                                            ))}
                                        </select>
                                    </div>
                                    <p>
                                        Venue follows chart. Each print is a Binance aggregate. Click a group to inspect
                                        IDs. Latest 60 qualifying groups appear on chart.
                                    </p>
                                    {chosen && (
                                        <div className={card}>
                                            <button className="float-right" onClick={() => inspect(null)}>
                                                Dismiss
                                            </button>
                                            <b>
                                                {time(chosen.time)} · {chosen.side} · {money(chosen.usd)}
                                            </b>
                                            {chosen.prints.map((x) => (
                                                <p key={x.aggregateTradeId}>
                                                    #{x.aggregateTradeId} · {x.quantityBtc} BTC @ {x.price}
                                                </p>
                                            ))}
                                        </div>
                                    )}
                                    {ready && (
                                        <>
                                            <div className={card}>
                                                <b>
                                                    10s speed ·{' '}
                                                    {stats.full
                                                        ? fmt(stats.rate) + ' prints/s · ' + money(stats.usdRate) + '/s'
                                                        : 'warming up'}
                                                </b>
                                                <p>
                                                    Prior {Math.max(0, Math.floor(stats.seconds))}s ·{' '}
                                                    {fmt(stats.baseRate)} prints/s · {money(stats.baseUsd)}/s
                                                </p>
                                                <p>
                                                    10s Δ {money(stats.full ? stats.delta : null)} · price change per
                                                    $1M {money(stats.full ? stats.impact : null)}
                                                </p>
                                                <p>
                                                    Impact needs ≥20 prints and $100k. Speed baseline needs 30 prior
                                                    seconds.
                                                </p>
                                                <button
                                                    className={button}
                                                    onClick={() => setAnchor(anchor ? 0 : p.now)}
                                                >
                                                    {anchor ? 'Reset CVD' : 'Anchor CVD now'}
                                                </button>{' '}
                                                {money(stats.cvd)} · {anchor ? time(anchor) : span + 's'}{' '}
                                                {stats.covered ? '' : '· partial'}
                                                <p>
                                                    {groups.length} groups ·{' '}
                                                    {money(groups.reduce((n, g) => n + g.usd, 0))} shown
                                                </p>
                                            </div>
                                            {groups.slice(0, 100).map((g) => (
                                                <details key={g.time + g.side}>
                                                    <summary className="cursor-pointer">
                                                        {time(g.time)} · {g.side} · {money(g.usd)} @ {fmt(g.price)} ·{' '}
                                                        {g.prints.length}
                                                    </summary>
                                                    {g.prints.map((x) => (
                                                        <p key={x.aggregateTradeId}>
                                                            #{x.aggregateTradeId} · {x.firstTradeId}–{x.lastTradeId} ·{' '}
                                                            {x.quantityBtc} BTC @ {x.price}
                                                        </p>
                                                    ))}
                                                </details>
                                            ))}
                                        </>
                                    )}
                                </div>
                            )}
                            {tab === 'Visits' && (
                                <div className="space-y-2">
                                    <label>
                                        <input
                                            type="checkbox"
                                            checked={useTdi}
                                            onChange={(e) => enableTdi(e.target.checked)}
                                        />{' '}
                                        Confirmed TDI divergence · two closed bars each side
                                    </label>
                                    <p>
                                        {signal || 'No active divergence'} · Observations since opening. Signals are
                                        context only.
                                    </p>
                                    <input
                                        className={'w-full ' + input}
                                        placeholder="Search level, phase or alert"
                                        value={query}
                                        onChange={(e) => search(e.target.value)}
                                    />
                                    {watching.map((v) => (
                                        <div key={v.id} className={card}>
                                            {v.level.label} · {v.phase} · {reading(v)}
                                            <p>
                                                Δ {money(v.delta)} · {v.count} prints · {v.retests} retests ·{' '}
                                                {v.from > 0
                                                    ? 'watch above ' + fmt(v.high)
                                                    : 'watch below ' + fmt(v.low)}
                                            </p>
                                        </div>
                                    ))}
                                    {focus && (
                                        <>
                                            <Evidence e={focus} />
                                            <button
                                                className={button}
                                                onClick={() => {
                                                    p.go(barTime(focus.at));
                                                    toggle(false);
                                                }}
                                            >
                                                Locate candle
                                            </button>{' '}
                                            <button className={button} onClick={() => alertFor(focus.level)}>
                                                Alert here
                                            </button>{' '}
                                            <button
                                                className={button}
                                                onClick={() => {
                                                    useTerminalStore.getState().setSelectedAmtLevelId(focus.level.id);
                                                    useUx21Store.getState().setJevDrawerOpen(true);
                                                }}
                                            >
                                                Live JEV
                                            </button>
                                        </>
                                    )}
                                    {!events.length && (
                                        <p>
                                            Waiting for a live visit. Right-click a chart price or level to monitor it.
                                        </p>
                                    )}
                                    {events
                                        .filter((e) =>
                                            (
                                                e.kind +
                                                ' ' +
                                                e.level.label +
                                                ' ' +
                                                e.level.price +
                                                ' ' +
                                                e.note +
                                                (e.alert ? ' alert' : '')
                                            )
                                                .toLowerCase()
                                                .includes(query.toLowerCase()),
                                        )
                                        .map((e) => (
                                            <button
                                                key={e.id}
                                                className="block w-full border-b border-[var(--border-strong)] py-1 text-left"
                                                onClick={() => pick(e)}
                                            >
                                                {time(e.at)} · {e.alert ? '● ' : ''}
                                                {e.kind} · {e.level.label} {fmt(e.level.price)}
                                            </button>
                                        ))}
                                </div>
                            )}
                            {tab === 'Alerts' && (
                                <>
                                    <AlertEditor
                                        key={target}
                                        {...{
                                            p,
                                            levels,
                                            initial: target,
                                            rules,
                                            save,
                                            bps,
                                            setBps,
                                            sound,
                                            setSound: (v: boolean) => {
                                                if (v)
                                                    try {
                                                        audio.current ??= new AudioContext();
                                                        void audio.current.resume();
                                                    } catch {
                                                        fail(true);
                                                        return;
                                                    }
                                                setSound(v);
                                            },
                                            notify,
                                            setNotify,
                                        }}
                                    />
                                    <button
                                        className={button}
                                        onClick={() => {
                                            select('Visits');
                                            search('alert');
                                            pick(null);
                                        }}
                                    >
                                        Alert history
                                    </button>
                                    {custom.map((l) => (
                                        <p key={l.id}>
                                            {l.label}{' '}
                                            <button
                                                onClick={() => {
                                                    const rest = custom.filter((x) => x.id !== l.id);
                                                    mark(rest);
                                                    store('levels', rest);
                                                    save(rules.filter((r) => r.level !== l.id));
                                                }}
                                            >
                                                Remove level and rules
                                            </button>
                                        </p>
                                    ))}
                                </>
                            )}
                        </>
                    )}
                </aside>
                </div>
            )}
        </>
    );
}
