import type { ChartTool } from './types';

/**
 * Pure drawing model for the Market Structure chart.
 *
 * Every drawing is persisted with semantic time (UTC seconds) and price
 * anchors only. Pixel coordinates are derived on demand through a
 * `ChartProjector`, so drawings stay attached through pan, zoom, resize,
 * timeframe changes, history loading, and lower-pane collapse/expand.
 */

export type DrawingType = Exclude<ChartTool, 'cursor'>;
export type PositionDrawingType = 'long-position' | 'short-position';
export type DrawingLineStyle = 'solid' | 'dashed' | 'dotted';

export interface DrawingPoint {
    time: number;
    price: number;
}

export interface FibonacciLevelSetting {
    value: number;
    enabled: boolean;
    color: string;
}

export interface FibonacciSettings {
    levels: FibonacciLevelSetting[];
    opacity: number;
    lineStyle: DrawingLineStyle;
    showLabels: boolean;
    showPrices: boolean;
    reverse: boolean;
    extendLeft: boolean;
    extendRight: boolean;
}

export interface PositionPrices {
    entry: number;
    stop: number;
    target: number;
}

export interface RectangleSettings {
    borderColor: string;
    fillColor: string;
    fillOpacity: number;
    lineStyle: DrawingLineStyle;
    label: string;
    showLabel: boolean;
}

export interface TextSettings {
    content: string;
    fontSize: number;
    color: string;
    background: string;
}

export interface PositionDisplaySettings {
    showDetailsWhenUnselected?: boolean;
    showQuantity?: boolean;
    showPnl?: boolean;
    showPercent?: boolean;
}

export interface DrawingObject {
    onlyTf?: string;
    name?: string;
    color?: string;
    favorite?: boolean;
    extend?:boolean;
    invalidate?:'above'|'below'|'';
    id: string;
    type: DrawingType;
    points: DrawingPoint[];
    locked: boolean;
    hidden: boolean;
    fibonacci?: FibonacciSettings;
    position?: PositionPrices;
    rectangle?: RectangleSettings;
    text?: TextSettings;
    positionDisplay?: PositionDisplaySettings;
}

export function createDefaultRectangleSettings(): RectangleSettings {
    return {
        borderColor: '#38bdf8',
        fillColor: '#38bdf8',
        fillOpacity: 0.1,
        lineStyle: 'solid',
        label: '',
        showLabel: true,
    };
}

export function createDefaultTextSettings(content = 'Text note'): TextSettings {
    return {
        content,
        fontSize: 12,
        color: '#EAECEF',
        background: 'rgba(24, 26, 32, 0.88)',
    };
}

export const PREVIEW_DRAWING_ID = 'drawing-preview';
export const DEFAULT_FIBONACCI_RATIOS = [0, 0.236, 0.382, 0.5, 0.618, 0.786, 1] as const;
export const FIBONACCI_EXTENSION_RATIOS = [1.272, 1.618] as const;
export const POSITION_DEFAULT_STOP_PERCENT = 1;
export const POSITION_DEFAULT_TARGET_PERCENT = 2;
export const POSITION_DEFAULT_EXTENT_BARS = 24;
export const HISTORY_LIMIT = 100;

const FIB_COLORS: Record<string, string> = {
    '0': '#9aa7b8',
    '0.236': '#ef6277',
    '0.382': '#f2a43a',
    '0.5': '#4fd1a5',
    '0.618': '#31c5a0',
    '0.786': '#49c1ff',
    '1': '#9aa7b8',
    '1.272': '#b58cff',
    '1.618': '#f07ad8',
};

export function fibonacciColor(value: number): string {
    return FIB_COLORS[String(value)] ?? '#8ddcff';
}

export function createDefaultFibonacciSettings(): FibonacciSettings {
    return {
        levels: [
            ...DEFAULT_FIBONACCI_RATIOS.map((value) => ({ value, enabled: true, color: fibonacciColor(value) })),
            ...FIBONACCI_EXTENSION_RATIOS.map((value) => ({ value, enabled: false, color: fibonacciColor(value) })),
        ],
        opacity: 0.85,
        lineStyle: 'solid',
        showLabels: true,
        showPrices: true,
        reverse: false,
        extendLeft: false,
        extendRight: false,
    };
}

export function isPositionType(type: DrawingType): type is PositionDrawingType {
    return type === 'long-position' || type === 'short-position';
}

export function positionSide(type: PositionDrawingType): 'long' | 'short' {
    return type === 'long-position' ? 'long' : 'short';
}

export function isOneClickTool(tool: DrawingType): boolean {
    return tool === 'horizontal' || tool === 'horizontal-ray' || tool === 'vertical' || tool === 'text' || isPositionType(tool);
}

export function drawingLabel(type: DrawingType): string {
    switch (type) {
        case 'trendline': return 'Trend line';
        case 'horizontal': return 'Horizontal line';
        case 'horizontal-ray': return 'Horizontal ray';
        case 'vertical': return 'Vertical line';
        case 'parallel-channel': return 'Parallel channel';
        case 'price-time-range': return 'Price & date range';
        case 'rectangle': return 'Rectangle';
        case 'fibonacci': return 'Fibonacci retracement';
        case 'long-position': return 'Long position';
        case 'short-position': return 'Short position';
        case 'text': return 'Text note';
    }
}

/**
 * Creates a Long/Short planning object with default distances.
 * The default geometry is always valid for its side; later edits are never
 * silently re-ordered, so invalid geometry is surfaced by the risk engine.
 */
export function createPositionDrawing(
    id: string,
    type: PositionDrawingType,
    entryPoint: DrawingPoint,
    rightTime: number,
): DrawingObject {
    const entry = entryPoint.price;
    const stopOffset = entry * (POSITION_DEFAULT_STOP_PERCENT / 100);
    const targetOffset = entry * (POSITION_DEFAULT_TARGET_PERCENT / 100);
    const long = type === 'long-position';
    return {
        id,
        type,
        points: [
            { time: entryPoint.time, price: entry },
            { time: Math.max(rightTime, entryPoint.time + 1), price: entry },
        ],
        locked: false,
        hidden: false,
        position: {
            entry,
            stop: long ? entry - stopOffset : entry + stopOffset,
            target: long ? entry + targetOffset : entry - targetOffset,
        },
    };
}

export function createDrawing(id: string, type: DrawingType, points: DrawingPoint[]): DrawingObject {
    return {
        id,
        type,
        points: points.map((point) => ({ ...point })),
        locked: false,
        hidden: false,
        ...(type === 'fibonacci' ? { fibonacci: createDefaultFibonacciSettings() } : {}),
        ...(type === 'rectangle' ? { rectangle: createDefaultRectangleSettings() } : {}),
        ...(type === 'text' ? { text: createDefaultTextSettings() } : {}),
    };
}

export function cloneDrawing(drawing: DrawingObject): DrawingObject {
    return {
        ...drawing,
        points: drawing.points.map((point) => ({ ...point })),
        ...(drawing.fibonacci ? { fibonacci: { ...drawing.fibonacci, levels: drawing.fibonacci.levels.map((level) => ({ ...level })) } } : {}),
        ...(drawing.position ? { position: { ...drawing.position } } : {}),
        ...(drawing.rectangle ? { rectangle: { ...drawing.rectangle } } : {}),
        ...(drawing.text ? { text: { ...drawing.text } } : {}),
        ...(drawing.positionDisplay ? { positionDisplay: { ...drawing.positionDisplay } } : {}),
    };
}

export function duplicateDrawing(drawing: DrawingObject, newId: string, timeOffsetSeconds = 0): DrawingObject {
    const copy = cloneDrawing(drawing);
    copy.id = newId;
    copy.locked = false;
    copy.points = copy.points.map((pt) => ({ ...pt, time: pt.time + timeOffsetSeconds }));
    return copy;
}

export interface FibonacciLevelPrice {
    value: number;
    price: number;
    color: string;
}

/**
 * Linear Fibonacci levels between two anchors. Level `0` sits on the second
 * anchor and level `1` on the first anchor; `reverse` swaps that orientation.
 */
export function fibonacciLevelPrices(points: DrawingPoint[], settings: FibonacciSettings): FibonacciLevelPrice[] {
    const [first, second = first] = points;
    if (!first) return [];
    const start = settings.reverse ? second.price : first.price;
    const end = settings.reverse ? first.price : second.price;
    return settings.levels
        .filter((level) => level.enabled && Number.isFinite(level.value))
        .map((level) => ({ value: level.value, price: end + (start - end) * level.value, color: level.color }))
        .sort((left, right) => left.value - right.value);
}

export function parseFibonacciLevels(text: string): number[] | null {
    const parts = text.split(/[\s,;]+/).filter(Boolean);
    if (!parts.length) return null;
    const values = parts.map(Number);
    if (values.some((value) => !Number.isFinite(value) || value < -10 || value > 10)) return null;
    return Array.from(new Set(values)).sort((left, right) => left - right);
}

/* ----------------------------------------------------------------------- */
/* Projection                                                              */
/* ----------------------------------------------------------------------- */

export interface ChartProjector {
    timeToX: (time: number) => number | null;
    priceToY: (price: number) => number | null;
    width: number;
    height: number;
}

function medianBarStep(barTimes: readonly number[], fallbackIntervalSeconds: number): number {
    if (barTimes.length < 2) return Math.max(1, fallbackIntervalSeconds);
    const diffs: number[] = [];
    const start = Math.max(1, barTimes.length - 30);
    for (let i = start; i < barTimes.length; i++) {
        const diff = barTimes[i] - barTimes[i - 1];
        if (Number.isFinite(diff) && diff > 0) diffs.push(diff);
    }
    if (!diffs.length) return Math.max(1, fallbackIntervalSeconds);
    diffs.sort((a, b) => a - b);
    return diffs[Math.floor(diffs.length / 2)];
}

/**
 * Maps a UTC time to a fractional logical bar index. Times inside the loaded
 * series are interpolated; times outside are extrapolated with the median bar
 * step so anchors remain exact across timeframe reloads and history gaps.
 */
export function timeToLogicalIndex(barTimes: readonly number[], time: number, fallbackIntervalSeconds: number): number | null {
    if (!barTimes.length || !Number.isFinite(time)) return null;
    const lastIndex = barTimes.length - 1;
    if (time <= barTimes[0]) return (time - barTimes[0]) / medianBarStep(barTimes, fallbackIntervalSeconds);
    if (time >= barTimes[lastIndex]) return lastIndex + (time - barTimes[lastIndex]) / medianBarStep(barTimes, fallbackIntervalSeconds);
    let low = 0;
    let high = lastIndex;
    while (high - low > 1) {
        const middle = (low + high) >> 1;
        if (barTimes[middle] <= time) low = middle;
        else high = middle;
    }
    const span = barTimes[high] - barTimes[low];
    return span > 0 ? low + (time - barTimes[low]) / span : low;
}

/**
 * Inverse of `timeToLogicalIndex`: converts a fractional logical bar index from
 * Lightweight Charts back into an exact UTC timestamp in seconds.
 */
export function logicalIndexToTime(barTimes: readonly number[], logicalIndex: number, fallbackIntervalSeconds: number): number | null {
    if (!barTimes.length || !Number.isFinite(logicalIndex)) return null;
    const lastIndex = barTimes.length - 1;
    const interval = medianBarStep(barTimes, fallbackIntervalSeconds);
    if (logicalIndex <= 0) return Math.round(barTimes[0] + logicalIndex * interval);
    if (logicalIndex >= lastIndex) return Math.round(barTimes[lastIndex] + (logicalIndex - lastIndex) * interval);
    const low = Math.floor(logicalIndex);
    const high = Math.min(lastIndex, low + 1);
    const frac = logicalIndex - low;
    return Math.round(barTimes[low] + (barTimes[high] - barTimes[low]) * frac);
}

export interface ProjectedPoint {
    x: number;
    y: number;
}

export interface DrawingView {
    plotWidth?: number;
    drawing: DrawingObject;
    preview: boolean;
    points: ProjectedPoint[];
    fibonacci?: {
        leftX: number;
        rightX: number;
        levels: Array<FibonacciLevelPrice & { y: number }>;
    };
    position?: {
        leftX: number;
        rightX: number;
        entryY: number;
        stopY: number;
        targetY: number;
    };
}

export function projectDrawing(drawing: DrawingObject, projector: ChartProjector, preview = false): DrawingView | null {
    const points: ProjectedPoint[] = [];
    for (const point of drawing.points) {
        const y = projector.priceToY(point.price);
        const x = drawing.type === 'horizontal' ? 0 : projector.timeToX(point.time);
        if (x === null || y === null || !Number.isFinite(x) || !Number.isFinite(y)) return null;
        points.push({ x, y });
    }
    if (!points.length) return null;
    const view: DrawingView = { drawing, preview, points, plotWidth: projector.width };

    if (drawing.type === 'fibonacci' && drawing.fibonacci) {
        const settings = drawing.fibonacci;
        const xs = points.map((point) => point.x);
        const levels = fibonacciLevelPrices(drawing.points, settings).flatMap((level) => {
            const y = projector.priceToY(level.price);
            return y === null || !Number.isFinite(y) ? [] : [{ ...level, y }];
        });
        view.fibonacci = {
            leftX: settings.extendLeft ? 0 : Math.min(...xs),
            rightX: settings.extendRight ? projector.width : Math.max(...xs),
            levels,
        };
    }

    if (isPositionType(drawing.type) && drawing.position) {
        const entryY = projector.priceToY(drawing.position.entry);
        const stopY = projector.priceToY(drawing.position.stop);
        const targetY = projector.priceToY(drawing.position.target);
        if (entryY === null || stopY === null || targetY === null) return null;
        if (![entryY, stopY, targetY].every(Number.isFinite)) return null;
        const xs = points.map((point) => point.x);
        view.position = { leftX: Math.min(...xs), rightX: Math.max(...xs), entryY, stopY, targetY };
    }
    return view;
}

/* ----------------------------------------------------------------------- */
/* Drag / edit operations                                                  */
/* ----------------------------------------------------------------------- */

export type PositionLine = 'entry' | 'stop' | 'target';

export type RectCorner = 'nw' | 'ne' | 'sw' | 'se';

export type DrawingDragTarget =
    | { kind: 'body' }
    | { kind: 'anchor'; pointIndex: number }
    | { kind: 'rect-corner'; corner: RectCorner }
    | { kind: 'position-line'; line: PositionLine }
    | { kind: 'position-extent'; edge?: 'left' | 'right' };

export function dragTargetMode(target: DrawingDragTarget): 'moving' | 'resizing' {
    return target.kind === 'body' ? 'moving' : 'resizing';
}

export interface DragDelta {
    current: DrawingPoint;
    priceDelta: number;
    /** Shifts a stored anchor time by the dragged number of bars. */
    shiftTime: (time: number) => number;
}

/**
 * Applies a drag gesture to the original (pre-drag) drawing. Locked
 * drawings are returned unchanged. Position lines move independently and are
 * never re-ordered, so crossing lines produces an explicit invalid state.
 */
export function applyDrawingDrag(original: DrawingObject, target: DrawingDragTarget, delta: DragDelta): DrawingObject {
    if (original.locked) return original;
    const next = cloneDrawing(original);
    if (target.kind === 'body') {
        next.points = original.points.map((point) => ({ time: delta.shiftTime(point.time), price: point.price + delta.priceDelta }));
        if (original.position) {
            next.position = {
                entry: original.position.entry + delta.priceDelta,
                stop: original.position.stop + delta.priceDelta,
                target: original.position.target + delta.priceDelta,
            };
        }
        return next;
    }
    if (target.kind === 'anchor') {
        next.points = original.points.map((point, index) => index === target.pointIndex ? { ...delta.current } : { ...point });
        return next;
    }
    if (target.kind === 'rect-corner' && original.points.length >= 2) {
        const minTime = Math.min(original.points[0].time, original.points[1].time);
        const maxTime = Math.max(original.points[0].time, original.points[1].time);
        const minPrice = Math.min(original.points[0].price, original.points[1].price);
        const maxPrice = Math.max(original.points[0].price, original.points[1].price);
        // Anchors are stored as two opposite corners so corner drag cleanly moves one vertical + one horizontal bound.
        let fixedTime = minTime;
        let fixedPrice = minPrice;
        switch (target.corner) {
            case 'nw':
                fixedTime = maxTime;
                fixedPrice = minPrice;
                break;
            case 'ne':
                fixedTime = minTime;
                fixedPrice = minPrice;
                break;
            case 'sw':
                fixedTime = maxTime;
                fixedPrice = maxPrice;
                break;
            case 'se':
                fixedTime = minTime;
                fixedPrice = maxPrice;
                break;
        }
        next.points = [
            { time: fixedTime, price: fixedPrice },
            { time: delta.current.time, price: delta.current.price },
        ];
        return next;
    }
    if (target.kind === 'position-line' && original.position) {
        const price = delta.current.price;
        next.position = { ...original.position, [target.line]: price };
        if (target.line === 'entry') next.points = original.points.map((point) => ({ ...point, price }));
        return next;
    }
    if (target.kind === 'position-extent' && original.points.length >= 2) {
        const edge = target.edge ?? 'right';
        if (edge === 'left') {
            next.points = [
                { ...original.points[0], time: delta.current.time },
                { ...original.points[1] },
            ];
        } else {
            next.points = [
                { ...original.points[0] },
                { ...original.points[1], time: delta.current.time },
            ];
        }
        return next;
    }
    return next;
}

export function nudgeDrawing(drawing: DrawingObject, priceDelta: number, shiftTime: (time: number) => number): DrawingObject {
    return applyDrawingDrag(drawing, { kind: 'body' }, { current: drawing.points[0], priceDelta, shiftTime });
}

export function drawingsEqual(left: readonly DrawingObject[], right: readonly DrawingObject[]): boolean {
    return JSON.stringify(left) === JSON.stringify(right);
}

/* ----------------------------------------------------------------------- */
/* History                                                                 */
/* ----------------------------------------------------------------------- */

export interface DrawingHistory {
    past: DrawingObject[][];
    future: DrawingObject[][];
}

export const EMPTY_HISTORY: DrawingHistory = { past: [], future: [] };

export function pushHistory(history: DrawingHistory, snapshot: DrawingObject[]): DrawingHistory {
    return { past: [...history.past, snapshot].slice(-HISTORY_LIMIT), future: [] };
}

export function undoHistory(history: DrawingHistory, current: DrawingObject[]): { history: DrawingHistory; drawings: DrawingObject[] } | null {
    const previous = history.past.at(-1);
    if (!previous) return null;
    return {
        history: { past: history.past.slice(0, -1), future: [current, ...history.future].slice(0, HISTORY_LIMIT) },
        drawings: previous,
    };
}

export function redoHistory(history: DrawingHistory, current: DrawingObject[]): { history: DrawingHistory; drawings: DrawingObject[] } | null {
    const next = history.future[0];
    if (!next) return null;
    return {
        history: { past: [...history.past, current].slice(-HISTORY_LIMIT), future: history.future.slice(1) },
        drawings: next,
    };
}

/* ----------------------------------------------------------------------- */
/* Interaction state                                                       */
/* ----------------------------------------------------------------------- */

export type DrawingInteractionState =
    | 'idle'
    | 'armed'
    | 'creating'
    | 'selected'
    | 'moving'
    | 'resizing'
    | 'locked'
    | 'hidden';

export function deriveInteractionState(input: {
    activeTool: ChartTool;
    hasDraft: boolean;
    dragMode: 'moving' | 'resizing' | null;
    selected: DrawingObject | null;
}): DrawingInteractionState {
    if (input.hasDraft) return 'creating';
    if (input.activeTool !== 'cursor') return 'armed';
    if (input.dragMode) return input.dragMode;
    if (!input.selected) return 'idle';
    if (input.selected.hidden) return 'hidden';
    if (input.selected.locked) return 'locked';
    return 'selected';
}

/* ----------------------------------------------------------------------- */
/* Persistence                                                             */
/* ----------------------------------------------------------------------- */

const DRAWING_TYPES: readonly DrawingType[] = [
    'trendline',
    'horizontal',
    'horizontal-ray',
    'vertical',
    'parallel-channel',
    'price-time-range',
    'rectangle',
    'fibonacci',
    'long-position',
    'short-position',
    'text',
];

function isFinitePoint(value: unknown): value is DrawingPoint {
    if (!value || typeof value !== 'object') return false;
    const point = value as Record<string, unknown>;
    return typeof point.time === 'number' && Number.isFinite(point.time) && typeof point.price === 'number' && Number.isFinite(point.price);
}

/** Drops malformed persisted drawings instead of rendering partial objects. */
export function sanitizePersistedDrawings(value: unknown): DrawingObject[] {
    if (!Array.isArray(value)) return [];
    return value.flatMap((candidate): DrawingObject[] => {
        if (!candidate || typeof candidate !== 'object') return [];
        const raw = candidate as Record<string, unknown>;
        if (typeof raw.id !== 'string' || !DRAWING_TYPES.includes(raw.type as DrawingType)) return [];
        if (!Array.isArray(raw.points) || !raw.points.length || !raw.points.every(isFinitePoint)) return [];
        const type = raw.type as DrawingType;
        const drawing: DrawingObject = {
            id: raw.id,
            name: typeof raw.name==="string"?raw.name.slice(0,80):undefined,
            color: typeof raw.color==="string"&&/^#[0-9a-f]{6}$/i.test(raw.color)?raw.color:undefined,
            favorite: raw.favorite===true,
            extend:raw.extend===true,
            invalidate:raw.invalidate==='above'||raw.invalidate==='below'?raw.invalidate:undefined,
            type,
            points: (raw.points as DrawingPoint[]).map((point) => ({ time: point.time, price: point.price })),
            locked: raw.locked === true,
            hidden: raw.hidden === true,
            onlyTf:typeof raw.onlyTf==="string" && /^(1m|5m|15m|1H|4H|1D)$/.test(raw.onlyTf)?raw.onlyTf:undefined,
        };
        if (type === 'fibonacci') {
            const defaults = createDefaultFibonacciSettings();
            const settings = raw.fibonacci as Partial<FibonacciSettings> | undefined;
            const levels = Array.isArray(settings?.levels)
                ? settings.levels.filter((level) => level && typeof level.value === 'number' && Number.isFinite(level.value))
                    .map((level) => ({ value: level.value, enabled: level.enabled !== false, color: typeof level.color === 'string' ? level.color : fibonacciColor(level.value) }))
                : defaults.levels;
            drawing.fibonacci = { ...defaults, ...settings, levels: levels.length ? levels : defaults.levels };
        }
        if (isPositionType(type)) {
            const position = raw.position as Partial<PositionPrices> | undefined;
            if (!position || ![position.entry, position.stop, position.target].every((price) => typeof price === 'number' && Number.isFinite(price))) return [];
            if (drawing.points.length < 2) return [];
            drawing.position = { entry: position.entry as number, stop: position.stop as number, target: position.target as number };
            if (raw.positionDisplay && typeof raw.positionDisplay === 'object') {
                const pd = raw.positionDisplay as Partial<PositionDisplaySettings>;
                drawing.positionDisplay = {
                    showDetailsWhenUnselected: pd.showDetailsWhenUnselected === true,
                    showQuantity: pd.showQuantity !== false,
                    showPnl: pd.showPnl !== false,
                    showPercent: pd.showPercent !== false,
                };
            }
        }
        if (type === 'rectangle') {
            const defaults = createDefaultRectangleSettings();
            const r = raw.rectangle as Partial<RectangleSettings> | undefined;
            drawing.rectangle = {
                borderColor: typeof r?.borderColor === 'string' ? r.borderColor : defaults.borderColor,
                fillColor: typeof r?.fillColor === 'string' ? r.fillColor : defaults.fillColor,
                fillOpacity: typeof r?.fillOpacity === 'number' && Number.isFinite(r.fillOpacity) ? Math.max(0, Math.min(0.8, r.fillOpacity)) : defaults.fillOpacity,
                lineStyle: r?.lineStyle === 'dashed' || r?.lineStyle === 'dotted' ? r.lineStyle : 'solid',
                label: typeof r?.label === 'string' ? r.label.slice(0, 64) : defaults.label,
                showLabel: r?.showLabel !== false,
            };
        }
        if (type === 'text') {
            const defaults = createDefaultTextSettings();
            const t = raw.text as Partial<TextSettings> | undefined;
            drawing.text = {
                content: typeof t?.content === 'string' && t.content.trim().length > 0 ? t.content.slice(0, 240) : defaults.content,
                fontSize: typeof t?.fontSize === 'number' && Number.isFinite(t.fontSize) ? Math.max(10, Math.min(24, t.fontSize)) : defaults.fontSize,
                color: typeof t?.color === 'string' ? t.color : defaults.color,
                background: typeof t?.background === 'string' ? t.background : defaults.background,
            };
        }
        return [drawing];
    });
}

// The last bar is forming. Only a subsequent bar establishes closure.
export function drawingInvalidated(d:DrawingObject,bars:readonly {time:number,close:number}[]){
    if(!d.invalidate||!d.points.length)return false;
    const [a,b=a]=d.points;
    const high=d.invalidate==='above';
    const end=Math.max(a.time,b.time);
    if(!bars.length||bars[0].time>end)return false;
    for(let i=0;i<bars.length-1;i++){
        const bar=bars[i];
        if(bar.time<=end)continue;
        const threshold=d.type==='trendline'&&a.time!==b.time
            ? a.price+(b.price-a.price)*(bar.time-a.time)/(b.time-a.time)
            : high?Math.max(a.price,b.price):Math.min(a.price,b.price);
        if(high?bar.close>threshold:bar.close<threshold)return true;
    }
    return false;
}
