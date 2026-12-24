import { resolvePermittedDriftAtTime } from './study-pane-settings';
import { FlowDesk, RangePicker, Reading } from './FlowDesk';
import { useContext, useRef, useId, useEffect, useMemo, useState } from 'react';
import { Maximize2, Minimize2, PanelBottom, X } from 'lucide-react';
import type { NetDriftSummaryV1 } from '../../lib/options/net-drift';
import type { LowerStudyStyleSettings as Style } from './study-pane-settings';
import { plotBalances, intervalMs, wallWatch } from './drift-view';
import { FlowLegend, flowFlags, flowColors, premium, priceAt, type PriceTick } from './FlowLegend';

const utc = (ms: number) => new Date(ms).toISOString().slice(11, 16);
const keys = { Calls: 'callDriftUsd', Puts: 'putDriftUsd', Net: 'netDriftUsd' } as const;
const label = (v?: number | null) => (v == null ? '—' : premium.format(v));
export default function DriftWindow({
    data: live,
    unavailable,
    onClose,
    onDock,
    prices,
    venue,
    light,
    style,
    change,
    hover,
    time,
    bounds,
}: {
    data: NetDriftSummaryV1 | null;
    unavailable: string;
    onClose: () => void;
    onDock: () => void;
    prices: readonly PriceTick[];
    venue: string;
    light: boolean;
    style: Style;
    change: (patch: Partial<Style>) => void;
    hover: (sec: number | null) => void;
    time: number | null;
    bounds?: { fromSec: number; toSec: number } | null;
}) {
    const desk = useContext(FlowDesk);
    const data = desk?.days ? (desk.archive ?? null) : live;
    const [large, expand] = useState(false);
    const [relative, setRelative] = useState(false);
    const clip = useId().replace(/:/g, '');
    const [view, setView] = useState({ offset: 0, scale: 1, price: 1, premium: 1 });
    const drag = useRef<{ id: number; x: number; y: number; mode: string; start: typeof view; span: number } | null>(
        null,
    );
    const reset = () => setView({ offset: 0, scale: 1, price: 1, premium: 1 });
    const [minutes, zoom] = useState(240);
    useEffect(reset, [minutes, data?.dteBucket, data?.exactExpiry, desk?.days]);
    useEffect(() => {
        zoom(desk?.days ? 0 : 240);
        setRelative(false);
    }, [desk?.days]);
    const flags = flowFlags(style),
        colors = flowColors(style, light);
    const series = useMemo(() => plotBalances(data), [data]);
    const cadence = intervalMs(data);
    const watch = wallWatch(data, Date.now());
    const sync = minutes === -1 && bounds;
    const latest = sync ? bounds.toSec * 1000 : (data?.requestedEndMs ?? series.at(-1)?.timestampMs ?? 0);
    const start = sync
        ? bounds.fromSec * 1000
        : minutes > 0
          ? latest - minutes * 60000
          : (series[0]?.timestampMs ?? latest - 3600000);
    const last = latest - view.offset;
    const first = last - (latest - start) / view.scale;
    const span = Math.max(1, last - first);
    const visible = useMemo(
        () => series.filter((p) => p.timestampMs >= first && p.timestampMs <= last),
        [series, first, last],
    );
    // Use the first plotted balance as the common reference. Never rebase BTC.
    const base = visible[0];
    const acrossGap = useMemo(
        () => visible.some((p, i) => p.held || i && p.timestampMs - visible[i - 1].timestampMs > cadence),
        [visible, cadence],
    );
    const points = useMemo(
        () =>
            relative && !acrossGap
                ? visible.map((p) => ({
                      ...p,
                      callDriftUsd: p.callDriftUsd - base.callDriftUsd,
                      putDriftUsd: p.putDriftUsd - base.putDriftUsd,
                      netDriftUsd: p.netDriftUsd - base.netDriftUsd,
                  }))
                : visible,
        [base, visible, relative, acrossGap],
    );
    const windowCovered =
        data?.coveredFromMs != null && first >= data.coveredFromMs && last <= (data.requestedEndMs ?? 0);
    const ticks = prices.filter(
        (p) => p.time * 1000 >= first && p.time * 1000 <= Math.min(last, data?.requestedEndMs ?? last),
    );
    const names = useMemo(
        () => (['Calls', 'Puts', 'Net'] as const).filter((k) => flags[k]),
        [flags.Calls, flags.Puts, flags.Net],
    );
    const [lowRaw, highRaw] = useMemo(() => {
        let low = 0,
            high = 0;
        for (const point of points)
            for (const name of names) {
                const value = point[keys[name]];
                low = Math.min(low, value);
                high = Math.max(high, value);
            }
        return [low, high];
    }, [points, names]);
    const pad = ((highRaw - lowRaw) * (1 / view.premium - 1)) / 2;
    const lo = lowRaw - pad,
        hi = highRaw + pad;
    const hasValues = points.length > 0 && names.length > 0;
    const quotes = ticks.map((p) => p.close);
    const bottom = quotes.length ? Math.min(...quotes) : 0,
        top = quotes.length ? Math.max(...quotes) : 0;
    const pricePad = ((top - bottom) * (1 / view.price - 1)) / 2;
    const min = bottom - pricePad,
        max = top + pricePad;
    const W = large ? 810 : 524,
        H = large ? 278 : 178,
        L = flags.Price ? 64 : 8,
        R = W - (names.length ? 65 : 8);
    const x = (ms: number) => L + ((R - L) * (ms - first)) / span;
    const y = (v: number) => (hi === lo ? H / 2 : 14 + ((H - 28) * (hi - v)) / (hi - lo));
    const py = (v: number) => (max === min ? H / 2 : 14 + ((H - 28) * (max - v)) / (max - min));
    const asOf = data?.requestedEndMs ?? last;
    const cursor = time === null ? Math.min(last, asOf) : time * 1000;
    const inside = cursor >= first && cursor <= last;
    const p = inside ? resolvePermittedDriftAtTime(points, cursor).point : null;
    const pt = p && !p.held && cursor <= asOf && ((time === null && !sync) || cursor - p.timestampMs < cadence) ? p : null;
    const quote = inside && cursor <= asOf ? priceAt(ticks, cursor / 1000) : null;
    const stale = data && Date.now() - Date.parse(data.fetchedAt) > 120000;
    const sampled = useMemo(() => {
        if (points.length < W * 3) return points;
        const stride = Math.ceil(points.length / (W * 2));
        return points.filter(
            (p, i) =>
                i % stride === 0 ||
                i === points.length - 1 ||
                p.held !== points[i-1].held ||
                points[i+1].held !== p.held,
        );
    }, [points, W, cadence]);
    const starts = useMemo(
        () => new Set(points.filter((p, i) => !i || p.held !== points[i-1].held)),
        [points, cadence],
    );
    const step = (i: number) => starts.has(sampled[i]);
    return (
        <section
            aria-label="Floating Net Drift"
            className="absolute right-2 top-2 z-40 max-h-[96%] overflow-auto rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] p-3 text-xs tabular-nums text-[var(--text-primary)] shadow-2xl"
            style={{ width: 'min(calc(100% - 16px), ' + (W + 26) + 'px)' }}
        >
            <div className="mb-2 flex flex-wrap items-center gap-3">
                <strong className="mr-auto text-[13px]">
                    Net Drift <span className="text-[11px] font-normal text-[var(--text-secondary)]">· USD</span>
                </strong>
                <button className="flex items-center gap-1" onClick={() => expand(!large)}>
                    {large ? <Minimize2 size={13} /> : <Maximize2 size={13} />}
                    {large ? 'Compact' : 'Expand'}
                </button>
                <button className="flex items-center gap-1" onClick={onDock}>
                    <PanelBottom size={14} />
                    Dock below
                </button>
                <button aria-label="Close floating Net Drift" onClick={onClose}>
                    <X size={16} />
                </button>
            </div>
            {!unavailable && (
                <div className="mb-2 flex flex-wrap items-center gap-2">
                    <RangePicker />
                    <Reading data={data} time={time} price={quote} />
                </div>
            )}
            {unavailable || !data ? (
                <p className="pt-3">
                    {unavailable ||
                        (desk?.days
                            ? 'Waiting for all-expiry data'
                            : 'Deribit flow unavailable. Retrying automatically.')}
                </p>
            ) : (
                <>
                    <FlowLegend {...{ style, change, light, price: quote, point: pt }} />
                    <div className="my-2 flex flex-wrap items-center gap-1">
                        <span className="mr-auto">
                            {new Date(cursor).toISOString().slice(5, 16).replace('T', ' ')} UTC
                        </span>
                        <div className="mr-1 flex border-r border-[var(--border-strong)] pr-1">
                            {['Total', 'Change'].map((name, i) => (
                                <button
                                    key={name}
                                    aria-pressed={relative === Boolean(i)}
                                    className={
                                        'rounded px-2 py-1 ' +
                                        (relative === Boolean(i)
                                            ? 'bg-[var(--bg-canvas)] font-bold text-[var(--flow-blue)]'
                                            : '')
                                    }
                                    onClick={() => setRelative(Boolean(i))}
                                >
                                    {name}
                                </button>
                            ))}
                        </div>
                        {[60, 240, 0, -1].map((n) => (
                            <button
                                key={n}
                                aria-pressed={minutes === n}
                                className={
                                    'rounded px-2 py-1 font-medium ' +
                                    (minutes === n ? 'bg-[var(--accent-soft)] text-[var(--accent)]' : '')
                                }
                                onClick={() => {
                                    reset();
                                    zoom(n);
                                }}
                            >
                                {n < 0 ? 'Chart' : n ? n / 60 + 'h' : 'All'}
                            </button>
                        ))}
                    </div>
                    <div className="flex justify-between gap-2 text-[11px]">
                        <span>Drag axes to zoom · plot to pan</span>
                        <button onClick={reset}>Reset scales</button>
                    </div>
                    <svg
                        role="img"
                        data-time-scale={view.scale}
                        data-premium-scale={view.premium}
                        aria-label="BTC price on left and signed premium on right, aligned by UTC"
                        viewBox={'0 0 ' + W + ' ' + (H + 22)}
                        className="block w-full cursor-crosshair touch-none rounded-lg bg-[var(--bg-canvas)]"
                        onDoubleClick={reset}
                        onPointerDown={(e) => {
                            e.stopPropagation();
                            if (!e.isPrimary || e.button !== 0) return;
                            const r = e.currentTarget.getBoundingClientRect(),
                                x = ((e.clientX - r.left) * W) / r.width,
                                y = ((e.clientY - r.top) * (H + 22)) / r.height;
                            e.currentTarget.setPointerCapture(e.pointerId);
                            drag.current = {
                                id: e.pointerId,
                                x: e.clientX,
                                y: e.clientY,
                                start: view,
                                span,
                                mode: y >= H - 4 ? 'scale' : x < L ? 'price' : x > R ? 'premium' : 'pan',
                            };
                        }}
                        onLostPointerCapture={() => {
                            drag.current = null;
                        }}
                        onPointerLeave={() => hover(null)}
                        onPointerCancel={() => {
                            drag.current = null;
                            hover(null);
                        }}
                        onPointerUp={() => {
                            drag.current = null;
                        }}
                        onPointerMove={(e) => {
                            const d = drag.current;
                            if (d && d.id === e.pointerId) {
                                const dx = e.clientX - d.x,
                                    dy = d.y - e.clientY;
                                const width = (e.currentTarget.getBoundingClientRect().width * (R - L)) / W;
                                if (d.mode === 'pan')
                                    setView({
                                        ...d.start,
                                        offset: Math.max(
                                            0,
                                            Math.min(
                                                Math.max(0, latest - (series[0]?.timestampMs ?? start) - d.span / 2),
                                                d.start.offset + (dx * d.span) / width,
                                            ),
                                        ),
                                    });
                                else {
                                    const k = d.mode as 'price' | 'premium' | 'scale';
                                    setView({
                                        ...d.start,
                                        [k]: Math.max(
                                            0.25,
                                            Math.min(16, d.start[k] * Math.exp((k === 'scale' ? dx : dy) / 110)),
                                        ),
                                    });
                                }
                                return;
                            }
                            const r = e.currentTarget.getBoundingClientRect();
                            hover(
                                (first +
                                    span *
                                        Math.max(
                                            0,
                                            Math.min(1, (((e.clientX - r.left) / r.width) * W - L) / (R - L)),
                                        )) /
                                    1000,
                            );
                        }}
                    >
                        {[0, 0.25, 0.5, 0.75, 1].map((n) => (
                            <g key={n} fontSize={11}>
                                <path
                                    stroke="var(--border-subtle)"
                                    d={
                                        'M' +
                                        L +
                                        ' ' +
                                        (14 + n * (H - 28)) +
                                        'H' +
                                        R +
                                        ' M' +
                                        (L + n * (R - L)) +
                                        ' 8V' +
                                        (H - 6)
                                    }
                                />
                                {flags.Price && quotes.length > 0 && (max !== min || n === 0.5) && (
                                    <text x={L - 7} y={18 + n * (H - 28)} textAnchor="end" fill={colors.Price}>
                                        {(max - n * (max - min)).toFixed(1)}
                                    </text>
                                )}
                                {hasValues && (hi !== lo || n === 0.5) && (
                                    <text x={R + 7} y={18 + n * (H - 28)} fill="var(--text-primary)">
                                        {label(hi - n * (hi - lo))}
                                    </text>
                                )}
                                <text x={L + n * (R - L)} y={H + 13} fill="var(--text-secondary)" textAnchor="middle">
                                    {span > 86400000
                                        ? new Date(first + n * span).toISOString().slice(5, 10)
                                        : utc(first + n * span)}
                                </text>
                            </g>
                        ))}
                        <defs>
                            <clipPath id={clip}>
                                <rect x={L} y={2} width={R - L} height={H - 2} />
                            </clipPath>
                        </defs>
                        <g clipPath={'url(#' + clip + ')'}>
                            {hasValues && (
                                <path
                                    d={'M' + L + ' ' + y(0) + 'H' + R}
                                    stroke="var(--text-muted)"
                                    strokeDasharray="4 5"
                                />
                            )}
                            {flags.Price && (
                                <path
                                    data-series="Price"
                                    stroke={colors.Price}
                                    strokeWidth={1.55}
                                    fill="none"
                                    d={ticks
                                        .map(
                                            (b, i) =>
                                                (!i || b.time - ticks[i - 1].time > (ticks[i - 1].step ?? 60)
                                                    ? 'M'
                                                    : 'L') +
                                                x(b.time * 1000) +
                                                ' ' +
                                                py(b.close),
                                        )
                                        .join(' ')}
                                />
                            )}
                            {names.map((k) => (
                                <g key={k} fill={colors[k]}>
                                    <path
                                        data-series={k}
                                        stroke={colors[k]}
                                        strokeLinejoin="round"
                                        strokeWidth={k === 'Net' ? 2.35 : 1.7}
                                        fill="none"
                                        d={sampled
                                            .map((b, i) =>
                                                !i
                                                    ? 'M' + x(b.timestampMs) + ' ' + y(b[keys[k]])
                                                    : 'H' + x(b.timestampMs) + 'V' + y(b[keys[k]]),
                                            )
                                            .join(' ')}
                                    />
                                    {sampled.map((b, i) =>
                                        i > 0 && step(i) ? (
                                            <circle
                                                key={b.timestampMs}
                                                cx={x(b.timestampMs)}
                                                cy={y(b[keys[k]])}
                                                r="1.8"
                                            />
                                        ) : null,
                                    )}
                                    {pt && (
                                        <circle
                                            cx={x(time === null ? pt.timestampMs : cursor)}
                                            cy={y(pt[keys[k]])}
                                            r="3"
                                        />
                                    )}
                                </g>
                            ))}
                            {inside && time !== null && (
                                <path
                                    d={'M' + x(cursor) + ' 4V' + H}
                                    stroke="var(--text-secondary)"
                                    strokeDasharray="3 3"
                                />
                            )}
                            {inside && quote !== null && flags.Price && (
                                <circle cx={x(cursor)} cy={py(quote)} r="3" fill={colors.Price} />
                            )}
                        </g>
                    </svg>
                    {!names.length && !flags.Price ? (
                        <p>Select a series above.</p>
                    ) : (
                        <>
                            {!!names.length && !points.length && <p>No measured options flow in this window.</p>}
                            {flags.Price && !ticks.length && <p>BTC minute prices unavailable for this window.</p>}
                        </>
                    )}
                    {!desk?.days && (
                        <div className="mt-2 flex flex-wrap gap-x-4 font-semibold">
                            <span>Net 15m {label(data.recent15mDriftUsd)}</span>
                            <span>60m {label(data.recent60mDriftUsd)}</span>
                            {watch && (
                                <strong role="status">
                                    Watch · {watch.level.label} {watch.level.strike.toLocaleString()} · Net rising
                                </strong>
                            )}
                        </div>
                    )}
                    {relative && acrossGap && <p>Showing totals. Change requires continuous coverage.</p>}
                    {relative && !acrossGap && base && (
                        <p className="text-[var(--flow-blue)]">
                            Premium change since {utc(base.timestampMs)} UTC · BTC shown in USD
                        </p>
                    )}
                    {pt?.tradeCount === 0 && (
                        <span className="text-[var(--text-secondary)]">
                            No trades in this interval · balance unchanged
                        </span>
                    )}
                    <p className="mt-1 text-[11px] text-[var(--text-secondary)]">
                        {data.displayOnly ? 'Offline · last balance · ' : stale ? 'Stale · ' : ''}{acrossGap && 'Dots mark missing intervals · balance carried · '}Deribit · {data.dteBucket} ·{' '}
                        {windowCovered ? 'Window covered' : data.historyComplete ? 'Range fetched' : 'Partial flow'} ·{' '}
                        {cadence / 60000}m flow{' '}
                        {flags.Price && ' · ' + venue + (desk?.days ? ' 1h closes + 1m' : ' 1m')} · UTC
                        {flags.Price && ticks.length > 0 && ticks[0].time * 1000 - first > 60000
                            ? ' · Partial price'
                            : ''}
                    </p>
                </>
            )}
        </section>
    );
}
