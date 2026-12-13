import { syncCrosshair } from '../../lib/chart-coordination/sync-crosshair';
import { useMemo } from 'react';
import { useBinanceMarketFeed } from '../../lib/binance/use-market-feed';
import { createDemoMarketBars } from '../../lib/ui/market-fixtures';
import { TIMEFRAME_SECONDS, type ChartTimeframe } from './types';
import { translateRange } from './workspace-grid';
import { candleSamples } from './chart-reactions';
import { LineSeries, type ISeriesApi, type LineData, type LineSeriesOptions } from 'lightweight-charts';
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
export type TileLine = { options: Partial<LineSeriesOptions>; points: LineData<UTCTimestamp>[]; cvd?: boolean };
export type TileProjection = {
    chartRef: React.RefObject<IChartApi | null>;
    priceSeriesRef: React.RefObject<ISeriesApi<'Candlestick'> | null>;
    bars: readonly Bar[];
    times: number[];
    tf: ChartTimeframe;
    register: (id: string, ref: { draw: () => void } | null) => void;
};
interface Props {
    primaryTf: ChartTimeframe;
    interval?: ChartTimeframe;
    setIntervalForTile: (tf?: ChartTimeframe) => void;
    demo: boolean;
    studyCount: number;
    pasteStudies: () => void;
    lines: TileLine[];
    renderProfiles: (view: TileProjection) => React.ReactNode;
    theme: 'light' | 'dark';
    asOf: number;
    tile: number;
    venue: NonNullable<Parameters<typeof useBinanceMarketFeed>[2]>;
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
    bars: primaryBars,
    primaryTf,
    interval,
    setIntervalForTile,
    demo,
    studyCount,
    pasteStudies,
    lines,
    renderProfiles,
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
    const replay = Number.isFinite(asOf);
    // A replay fixture has a single clock. Never query a live interval during replay.
    const tf = replay ? primaryTf : (interval ?? primaryTf);
    const step = TIMEFRAME_SECONDS[tf];
    const feed = useBinanceMarketFeed(
        tf.toLowerCase() as Parameters<typeof useBinanceMarketFeed>[0],
        !demo && !replay && tf !== primaryTf,
        venue,
    );
    const demoSpot = primaryBars.at(-1)?.close;
    const demoSeries = useMemo(
        () => (demo && tf !== primaryTf && demoSpot ? createDemoMarketBars(demoSpot, 1200, step) : []),
        [demo, demoSpot, step, tf, primaryTf],
    );
    const source = tf === primaryTf ? primaryBars : demo ? demoSeries : feed.candles;
    const chartRef = useRef<IChartApi | null>(null);
    const priceSeriesRef = useRef<ISeriesApi<'Candlestick'> | null>(null);
    const profiles = useRef(new Map<string, { draw: () => void }>());
    const [freeze, setFreeze] = useState<number | null>(null);
    useEffect(() => {
        setFreeze(followReplay ? null : (source.at(-1)?.time ?? null));
    }, [followReplay, context]);
    const bars = useMemo(
        () => source.filter((b) => b.time <= asOf && (followReplay || freeze === null || b.time <= freeze)),
        [source, asOf, freeze, followReplay],
    );
    const times = useMemo(() => bars.map((b) => Number(b.time)), [bars]);
    const primaryTimes = useMemo(() => primaryBars.map((b) => Number(b.time)), [primaryBars]);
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
        chartRef.current = view.chart;
        priceSeriesRef.current = view.candles;
        let frame = 0,
            last = '';
        const refresh = () => {
            frame = requestAnimationFrame(refresh);
            if (!profiles.current.size) return;
            const scale = view.chart.timeScale(),
                r = scale.getVisibleLogicalRange();
            const key = [
                r?.from,
                r?.to,
                scale.width(),
                view.candles.coordinateToPrice(0),
                view.candles.coordinateToPrice(100),
            ].join('/');
            if (key !== last) {
                last = key;
                profiles.current.forEach((p) => p.draw());
            }
        };
        refresh();
        return () => {
            cancelAnimationFrame(frame);
            priceSeriesRef.current = null;
            chartRef.current = null;
            state.current = null;
            view.chart.remove();
        };
    }, []);
    useEffect(() => {
        const light = theme === 'light';
        state.current!.chart.applyOptions({
            layout: {
                background: { type: ColorType.Solid, color: light ? '#FFFFFF' : '#080d14' },
                textColor: light ? '#0F172A' : '#94a3b8',
            },
            grid: { horzLines: { color: light ? '#E2E8F0' : '#162333' } },
        });
    }, [theme]);
    useEffect(() => {
        state.current!.candles.setData(
            bars.map((b) => ({ time: b.time as UTCTimestamp, open: b.open, high: b.high, low: b.low, close: b.close })),
        );
    }, [bars]);
    const ready = bars.length > 0;
    useEffect(() => {
        if (!ready) return;
        const { chart, candles } = state.current!;
        const hostNode = host.current!;
        const price = candles.priceScale(),
            time = chart.timeScale();
        const key = 'btc-tile-scale:' + venue + ':' + (demo ? 'demo' : 'live') + ':' + tile + ':' + tf;
        price.setAutoScale(true);
        if (replay) return;
        try {
            const saved = JSON.parse(localStorage.getItem(key) ?? 'null');
            if (saved?.price?.from > 0 && saved.price.to > saved.price.from && Number.isFinite(saved.price.to)) {
                price.setAutoScale(false);
                price.setVisibleRange(saved.price);
            }
            if (
                !linkTime &&
                saved?.time?.from > 0 &&
                saved.time.to > saved.time.from &&
                Number.isFinite(saved.time.to)
            ) {
                time.setVisibleRange(saved.time);
            }
        } catch {}
        let timer = 0;
        const save = () => {
            try {
                const old = JSON.parse(localStorage.getItem(key) ?? 'null');
                localStorage.setItem(
                    key,
                    JSON.stringify({
                        price: price.options().autoScale ? null : price.getVisibleRange(),
                        time: linkTime ? old?.time : time.getVisibleRange(),
                    }),
                );
            } catch {}
        };
        const queue = () => {
            window.clearTimeout(timer);
            timer = window.setTimeout(save, 150);
        };
        hostNode.addEventListener('pointerup', queue, true);
        hostNode.addEventListener('dblclick', queue, true);
        hostNode.addEventListener('wheel', queue, true);
        return () => {
            window.clearTimeout(timer);
            hostNode.removeEventListener('pointerup', queue, true);
            hostNode.removeEventListener('dblclick', queue, true);
            hostNode.removeEventListener('wheel', queue, true);
        };
    }, [ready, tf, linkTime, venue, tile, replay, demo]);
    useEffect(() => {
        const { chart } = state.current!;
        const primary = main.current?.timeScale();
        if (!linkTime || !primary || !bars.length || !followReplay) return;
        const scale = chart.timeScale();
        let driving = false;
        const hostNode = host.current!;
        let wheelTimer = 0;
        const focus = () => {
            driving = true;
        };
        const blur = () => {
            driving = false;
        };
        const wheel = () => {
            focus();
            window.clearTimeout(wheelTimer);
            wheelTimer = window.setTimeout(blur, 180);
        };
        hostNode.addEventListener('pointerdown', focus);
        hostNode.addEventListener('wheel', wheel);
        hostNode.addEventListener('pointerleave', blur);
        window.addEventListener('pointerup', blur);
        const sync = (from: typeof scale, to: typeof scale, forward: boolean) => {
            const range = from.getVisibleLogicalRange();
            if (!range) return;
            const r =
                tf === primaryTf
                    ? range
                    : forward
                      ? translateRange(range, primaryTimes, times, TIMEFRAME_SECONDS[primaryTf], step)
                      : translateRange(range, times, primaryTimes, step, TIMEFRAME_SECONDS[primaryTf]);
            const old = to.getVisibleLogicalRange();
            if (
                !r ||
                r.to - r.from < 1 ||
                (old && Math.abs(old.from - r.from) < 0.01 && Math.abs(old.to - r.to) < 0.01)
            )
                return;
            to.setVisibleLogicalRange(r);
        };
        const inbound = () => {
            if (!driving) sync(primary, scale, true);
        };
        const outbound = () => {
            if (driving) sync(scale, primary, false);
        };
        inbound();
        primary.subscribeVisibleLogicalRangeChange(inbound);
        scale.subscribeVisibleLogicalRangeChange(outbound);
        return () => {
            window.clearTimeout(wheelTimer);
            hostNode.removeEventListener('pointerdown', focus);
            hostNode.removeEventListener('wheel', wheel);
            hostNode.removeEventListener('pointerleave', blur);
            window.removeEventListener('pointerup', blur);
            if (main.current?.timeScale() === primary) primary.unsubscribeVisibleLogicalRangeChange(inbound);
            if (state.current) scale.unsubscribeVisibleLogicalRangeChange(outbound);
        };
    }, [linkTime, main, times, primaryTimes, tf, primaryTf, step, context, followReplay]);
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
        const b = linkCursor && cursor ? bars.findLast((x) => x.time <= cursor && cursor < x.time + step) : null;
        if (b) syncCrosshair(chart, b.close, b.time as UTCTimestamp, candles);
        else chart.clearCrosshairPosition();
    }, [cursor, bars, linkCursor, step]);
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
    useEffect(() => {
        const { chart } = state.current!;
        if (!followReplay) return;
        const series = lines.map(({ points, options, cvd }) => {
            const line = chart.addSeries(LineSeries, {
                ...options,
                priceLineVisible: false,
                lastValueVisible: false,
                ...(cvd ? { priceScaleId: 'bar-cvd' } : {}),
            });
            if (cvd) line.priceScale().applyOptions({ scaleMargins: { top: 0.78, bottom: 0.02 } });
            line.setData(candleSamples(points, times, step, asOf));
            return line;
        });
        return () => {
            if (state.current) series.forEach((l) => chart.removeSeries(l));
        };
    }, [lines, times, step, asOf, followReplay]);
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
                    if (d.onlyTf && d.onlyTf !== tf) return [];
                    if (d.points.some((p) => p.time > asOf)) return [];
                    if (d.hidden || (!followReplay && d.points.some((p) => p.time > (times.at(-1) ?? 0)))) return [];
                    const view = projectDrawing(d, projector);
                    return view ? [view] : [];
                }),
            );
        }
        project();
        return () => cancelAnimationFrame(frame);
    }, [bars, drawings, local, followReplay, asOf, tf]);
    return (
        <div
            className="relative min-h-0 min-w-0 overflow-hidden border border-slate-800"
            aria-label="Comparison chart"
            data-interval={tf}
            data-bars={bars.length}
            data-lines={followReplay ? lines.length : 0}
            onMouseLeave={() => {
                if (linkCursor) hover(null);
            }}
        >
            <div ref={host} className="absolute inset-0" />
            <div className="absolute left-2 top-2 z-40 flex gap-2 rounded bg-slate-950/85 px-2 text-xs text-sky-300">
                <select
                    className="bg-slate-950"
                    aria-label={'Chart ' + tile + ' timeframe'}
                    disabled={replay}
                    value={replay ? '' : (interval ?? '')}
                    onChange={(e) => setIntervalForTile((e.target.value as ChartTimeframe) || undefined)}
                >
                    <option value="">
                        {replay ? 'Replay' : 'Main'} · {primaryTf}
                    </option>
                    {Object.keys(TIMEFRAME_SECONDS).map((k) => (
                        <option key={k}>{k}</option>
                    ))}
                </select>
                {!bars.length && <span>No candles</span>}
                {studyCount > 0 && <button onClick={pasteStudies}>Paste studies ({studyCount})</button>}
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
            {followReplay &&
                bars.length > 0 &&
                renderProfiles({
                    chartRef,
                    priceSeriesRef,
                    bars,
                    times,
                    tf,
                    register: (id, ref) => {
                        if (ref) profiles.current.set(id, ref);
                        else profiles.current.delete(id);
                    },
                })}
            <div inert className="pointer-events-none absolute inset-0">
                <ChartDrawingLayer views={views} selectedId={null} onSelect={() => {}} onStartDrag={() => {}} />
            </div>
        </div>
    );
}
