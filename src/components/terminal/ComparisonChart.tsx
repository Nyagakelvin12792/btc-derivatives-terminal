import { useEffect, useRef, useState } from 'react';
import {
    createChart,
    CandlestickSeries,
    type Logical,
    ColorType,
    type UTCTimestamp,
    type IChartApi,
} from 'lightweight-charts';
import ChartDrawingLayer from './ChartDrawingLayer';
import {
    duplicateDrawing,
    sanitizePersistedDrawings,
    projectDrawing,
    timeToLogicalIndex,
    type DrawingView,
    type DrawingObject,
} from './drawing-model';

type Bar = { time: number; open: number; high: number; low: number; close: number };
interface Props {
    theme: 'light' | 'dark';
    asOf: number;
    tile: number;
    venue: string;
    clipboard: DrawingObject[];
    onCopy: (items: DrawingObject[]) => void;
    bars: readonly Bar[];
    linkTime: boolean;
    followReplay: boolean;
    context: string;
    cursor: number | null;
    main: React.RefObject<IChartApi | null>;
    hover: (time: number | null) => void;
    drawings: DrawingObject[];
    levels: { label: string; price: number }[];
    linkCursor: boolean;
}
export default function ComparisonChart({
    theme,
    asOf,
    tile,
    venue,
    clipboard,
    onCopy,
    bars: source,
    linkTime,
    followReplay,
    context,
    cursor,
    main,
    hover,
    drawings,
    levels,
    linkCursor,
}: Props) {
    const [freeze, setFreeze] = useState<number | null>(null);
    useEffect(() => {
        setFreeze(followReplay ? null : (source.at(-1)?.time ?? null));
    }, [followReplay, context]);
    const bars = followReplay || freeze === null ? source : source.filter((b) => b.time <= freeze);
    const host = useRef<HTMLDivElement>(null);
    const state = useRef<ReturnType<typeof mount> | null>(null);
    function mount(node: HTMLDivElement) {
        const chart = createChart(node, {
            autoSize: true,
            layout: { background: { type: ColorType.Solid, color: '#080d14' }, textColor: '#94a3b8' },
            grid: { vertLines: { visible: false }, horzLines: { color: '#162333' } },
            timeScale: { timeVisible: true },
        });
        const candles = chart.addSeries(CandlestickSeries);
        return { chart, candles };
    }
    useEffect(() => {
        const view = mount(host.current!);
        state.current = view;
        return () => {
            state.current = null;
            view.chart.remove();
        };
    }, []);
    useEffect(() => {
        const light = theme === 'light';
        state.current!.chart.applyOptions({
            layout: { background: { type: ColorType.Solid, color: light ? '#FFFFFF' : '#080d14' },
                textColor: light ? '#0F172A' : '#94a3b8' },
            grid: { horzLines: { color: light ? '#E2E8F0' : '#162333' } },
        });
    }, [theme]);
    useEffect(() => {
        state.current!.candles.setData(
            bars.map((b) => ({ time: b.time as UTCTimestamp, open: b.open, high: b.high, low: b.low, close: b.close })),
        );
    }, [bars]);
    useEffect(() => {
        const { chart } = state.current!;
        const primary = main.current?.timeScale();
        if (!linkTime || !primary || !bars.length || !followReplay) return;
        const scale = chart.timeScale();
        let busy = false;
        const sync = (from: typeof scale, to: typeof scale) => {
            if (busy) return;
            const r = from.getVisibleLogicalRange(),
                old = to.getVisibleLogicalRange();
            if (!r || (old && Math.abs(old.from - r.from) < 0.01 && Math.abs(old.to - r.to) < 0.01)) return;
            busy = true;
            try {
                to.setVisibleLogicalRange(r);
            } finally {
                busy = false;
            }
        };
        const inbound = () => sync(primary, scale),
            outbound = () => sync(scale, primary);
        inbound();
        primary.subscribeVisibleLogicalRangeChange(inbound);
        scale.subscribeVisibleLogicalRangeChange(outbound);
        return () => {
            if (main.current?.timeScale() === primary) primary.unsubscribeVisibleLogicalRangeChange(inbound);
            if (state.current) scale.unsubscribeVisibleLogicalRangeChange(outbound);
        };
    }, [linkTime, main, bars.length, context, followReplay]);
    useEffect(() => {
        if (!linkCursor) return;
        const { chart } = state.current!;
        const move: Parameters<IChartApi['subscribeCrosshairMove']>[0] = (e) => {
            if (e.sourceEvent) hover(e.time ? Number(e.time) : null);
        };
        chart.subscribeCrosshairMove(move);
        return () => {
            if (state.current) chart.unsubscribeCrosshairMove(move);
        };
    }, [hover, linkCursor]);
    useEffect(() => {
        const { chart, candles } = state.current!;
        const b = linkCursor && cursor ? bars.findLast((x) => x.time <= cursor) : null;
        if (b) chart.setCrosshairPosition(b.close, b.time as UTCTimestamp, candles);
        else chart.clearCrosshairPosition();
    }, [cursor, bars, linkCursor]);
    useEffect(() => {
        const { candles } = state.current!;
        const lines = (followReplay ? levels : [])
            .filter((l) => Number.isFinite(l.price))
            .map((l) =>
                candles.createPriceLine({
                    price: l.price,
                    title: l.label,
                    color: '#64748b',
                    lineWidth: 1,
                    axisLabelVisible: false,
                }),
            );
        return () => {
            if (state.current) lines.forEach((l) => candles.removePriceLine(l));
        };
    }, [levels, followReplay]);
    const storage = 'btc-tile-drawings:' + venue + ':' + tile;
    const [local, setLocal] = useState<DrawingObject[]>([]);
    useEffect(() => {
        try {
            setLocal(sanitizePersistedDrawings(JSON.parse(localStorage.getItem(storage) || '[]')));
        } catch {
            setLocal([]);
        }
    }, [storage]);
    function save(items: DrawingObject[]) {
        setLocal(items);
        try {
            localStorage.setItem(storage, JSON.stringify(items));
        } catch {}
    }
    const [views, setViews] = useState<DrawingView[]>([]);
    useEffect(() => {
        if (!drawings.length && !local.length) {
            setViews((old) => (old.length ? [] : old));
            return;
        }
        const { chart, candles } = state.current!;
        const scale = chart.timeScale(),
            times = bars.map((b) => b.time);
        const step = times.length > 1 ? times[1] - times[0] : 3600;
        let frame = 0,
            previous = '';
        function project() {
            frame = requestAnimationFrame(project);
            const range = scale.getVisibleLogicalRange();
            const width = scale.width(),
                height = host.current?.clientHeight ?? 0;
            const key = [
                width,
                height,
                range?.from,
                range?.to,
                candles.coordinateToPrice(0),
                candles.coordinateToPrice(height),
            ].join('/');
            if (key === previous) return;
            previous = key;
            const projector = {
                width,
                height,
                priceToY: (price: number) => candles.priceToCoordinate(price),
                timeToX: (t: number) => {
                    const ix = timeToLogicalIndex(times, t, step);
                    return ix === null ? null : scale.logicalToCoordinate(ix as Logical);
                },
            };
            setViews(
                [...drawings, ...local].flatMap((d) => {
                    if (d.points.some((p) => p.time > asOf)) return [];
                    if (d.hidden || (!followReplay && d.points.some((p) => p.time > (times.at(-1) ?? 0)))) return [];
                    const view = projectDrawing(d, projector);
                    return view ? [view] : [];
                }),
            );
        }
        project();
        return () => cancelAnimationFrame(frame);
    }, [bars, drawings, local, followReplay, asOf]);
    return (
        <div
            className="relative min-h-0 min-w-0 overflow-hidden border border-slate-800"
            aria-label="Comparison chart"
            onMouseLeave={() => {
                if (linkCursor) hover(null);
            }}
        >
            <div ref={host} className="absolute inset-0" />
            <div className="absolute left-2 top-2 z-40 flex gap-2 rounded bg-slate-950/85 px-2 text-xs text-sky-300">
                {clipboard.length > 0 && (
                    <button
                        onClick={() =>
                            save([...local, ...clipboard.map((d) => duplicateDrawing(d, crypto.randomUUID(), 0))])
                        }
                    >
                        Paste into {tile}
                    </button>
                )}
                {local.length > 0 && (
                    <>
                        <button onClick={() => onCopy(local)}>Copy {local.length}</button>
                        <button onClick={() => save(local.slice(0, -1))}>Remove last</button>
                    </>
                )}
            </div>
            <div inert className="pointer-events-none absolute inset-0">
                <ChartDrawingLayer views={views} selectedId={null} onSelect={() => {}} onStartDrag={() => {}} />
            </div>
        </div>
    );
}
