'use client';

import React from 'react';
import type { PositionRiskResult } from '../../lib/quant/position-risk';
import type {
    DrawingDragTarget,
    DrawingObject,
    DrawingPoint,
    DrawingView,
} from './drawing-model';

export type { DrawingDragTarget } from './drawing-model';
export type ChartDrawingObject = DrawingObject;
export type ChartDrawingPoint = DrawingPoint;
export type ChartDrawingView = DrawingView;

interface ChartDrawingLayerProps {
    views: DrawingView[];
    selectedId: string | null;
    onSelect: (id: string) => void;
    onStartDrag: (event: React.PointerEvent<SVGElement>, id: string, target: DrawingDragTarget) => void;
    onEditText?: (id: string) => void;
    riskResults?: Record<string, PositionRiskResult | null>;
}

const visibleLine = { strokeLinecap: 'round' as const, vectorEffect: 'non-scaling-stroke' as const };
const hitLine = { stroke: 'transparent', strokeWidth: 16, pointerEvents: 'stroke' as const, cursor: 'move', touchAction: 'none' as const };

function lineDrawing(
    view: DrawingView,
    selected: boolean,
    onSelect: ChartDrawingLayerProps['onSelect'],
    onStartDrag: ChartDrawingLayerProps['onStartDrag'],
) {
    const [first, second = first] = view.points;
    const horizontal = view.drawing.type === 'horizontal';
    const horizontalRay = view.drawing.type === 'horizontal-ray';
    const vertical = view.drawing.type === 'vertical';
    const extend=view.drawing.type==='trendline'&&view.drawing.extend&&first.x!==second.x;
    const right=Math.max(view.plotWidth??0,first.x,second.x);
    const projectedY=extend?first.y+(second.y-first.y)*(right-first.x)/(second.x-first.x):second.y;
    const x1 = horizontal ? 0 : extend?Math.min(first.x,second.x):first.x;
    const x2 = horizontal || horizontalRay ? '100%' : vertical ? first.x : extend?right:second.x;
    const y1 = vertical ? 0 : extend&&second.x<first.x?second.y:first.y;
    const y2 = vertical ? '100%' : horizontal || horizontalRay ? first.y : projectedY;
    const color = view.drawing.color ?? (vertical ? '#a8b6c9' : horizontalRay ? '#38bdf8' : '#79d5ff');
    const dash = horizontal ? '6 4' : horizontalRay ? '8 4' : vertical ? '4 4' : undefined;

    return (
        <g
            key={view.drawing.id}
            data-drawing-id={view.drawing.id}
            data-drawing-type={view.drawing.type}
            data-start-time={view.drawing.points[0]?.time}
            data-start-price={view.drawing.points[0]?.price}
            data-end-time={view.drawing.points[1]?.time}
            data-end-price={view.drawing.points[1]?.price}
            data-locked={view.drawing.locked}
            onClick={(event) => {
                if (view.preview) return;
                event.stopPropagation();
                onSelect(view.drawing.id);
            }}
        >
            <line
                x1={x1}
                y1={y1}
                x2={x2}
                y2={y2}
                stroke={color}
                strokeWidth={selected ? 2.5 : 1.5}
                strokeDasharray={dash}
                opacity={view.preview ? 0.7 : 1}
                {...visibleLine}
            />
            {horizontalRay && view.drawing.points[0] && (
                <text
                    x={first.x + 8}
                    y={first.y - 6}
                    fill="#38bdf8"
                    fontSize="11"
                    fontWeight="600"
                    style={{ pointerEvents: 'none', fontVariantNumeric: 'tabular-nums' }}
                >
                    Ray ${view.drawing.points[0].price.toLocaleString(undefined, { maximumFractionDigits: 1 })}
                </text>
            )}
            {!view.preview && (
                <line
                    x1={x1}
                    y1={y1}
                    x2={x2}
                    y2={y2}
                    style={hitLine}
                    onPointerDown={(event) => {
                        onSelect(view.drawing.id);
                        onStartDrag(event, view.drawing.id, { kind: 'body' });
                    }}
                />
            )}
        </g>
    );
}

function parallelChannelDrawing(
    view: DrawingView,
    selected: boolean,
    onSelect: ChartDrawingLayerProps['onSelect'],
    onStartDrag: ChartDrawingLayerProps['onStartDrag'],
) {
    const [p0, p1 = p0, p2] = view.points;
    const dx = p1.x - p0.x;
    const dyBase = p2
        ? Math.abs(dx) < 1e-6
            ? p2.y - p1.y
            : p2.y - (p0.y + ((p2.x - p0.x) * (p1.y - p0.y)) / dx)
        : -42;
    const polyPoints = `${p0.x},${p0.y} ${p1.x},${p1.y} ${p1.x},${p1.y + dyBase} ${p0.x},${p0.y + dyBase}`;

    return (
        <g
            key={view.drawing.id}
            data-drawing-id={view.drawing.id}
            data-drawing-type={view.drawing.type}
            data-start-time={view.drawing.points[0]?.time}
            data-start-price={view.drawing.points[0]?.price}
            data-end-time={view.drawing.points[1]?.time}
            data-end-price={view.drawing.points[1]?.price}
            data-locked={view.drawing.locked}
            onClick={(event) => {
                if (view.preview) return;
                event.stopPropagation();
                onSelect(view.drawing.id);
            }}
        >
            <polygon points={polyPoints} fill="#38bdf8" fillOpacity={view.preview ? 0.06 : 0.1} />
            <line x1={p0.x} y1={p0.y} x2={p1.x} y2={p1.y} stroke="#38bdf8" strokeWidth={selected ? 2 : 1.5} {...visibleLine} />
            <line x1={p0.x} y1={p0.y + dyBase} x2={p1.x} y2={p1.y + dyBase} stroke="#38bdf8" strokeWidth={selected ? 2 : 1.5} {...visibleLine} />
            <line
                x1={p0.x}
                y1={p0.y + dyBase * 0.5}
                x2={p1.x}
                y2={p1.y + dyBase * 0.5}
                stroke="#38bdf8"
                strokeOpacity={0.6}
                strokeWidth={1}
                strokeDasharray="4 4"
                {...visibleLine}
            />
            {!view.preview && !view.drawing.locked && (
                <polygon
                    points={polyPoints}
                    fill="transparent"
                    style={{ pointerEvents: 'all', cursor: 'move', touchAction: 'none' }}
                    onPointerDown={(event) => {
                        onSelect(view.drawing.id);
                        onStartDrag(event, view.drawing.id, { kind: 'body' });
                    }}
                />
            )}
        </g>
    );
}

function priceTimeRangeDrawing(
    view: DrawingView,
    selected: boolean,
    onSelect: ChartDrawingLayerProps['onSelect'],
    onStartDrag: ChartDrawingLayerProps['onStartDrag'],
) {
    const [p0, p1 = p0] = view.points;
    const pt0 = view.drawing.points[0];
    const pt1 = view.drawing.points[1] ?? pt0;
    const left = Math.min(p0.x, p1.x);
    const top = Math.min(p0.y, p1.y);
    const width = Math.max(2, Math.abs(p1.x - p0.x));
    const height = Math.max(2, Math.abs(p1.y - p0.y));
    const priceDiff = pt1 && pt0 ? pt1.price - pt0.price : 0;
    const pctDiff = pt0 && pt0.price > 0 ? (priceDiff / pt0.price) * 100 : 0;
    const secs = pt1 && pt0 ? Math.abs(pt1.time - pt0.time) : 0;
    const durLabel =
        secs >= 86_400
            ? `${(secs / 86_400).toFixed(1)}d`
            : secs >= 3_600
              ? `${(secs / 3_600).toFixed(1)}h`
              : `${Math.round(secs / 60)}m`;
    const isUp = priceDiff >= 0;
    const accent = isUp ? '#0ECB81' : '#F6465D';

    return (
        <g
            key={view.drawing.id}
            data-drawing-id={view.drawing.id}
            data-drawing-type={view.drawing.type}
            data-start-time={pt0?.time}
            data-start-price={pt0?.price}
            data-end-time={pt1?.time}
            data-end-price={pt1?.price}
            data-locked={view.drawing.locked}
            onClick={(event) => {
                if (view.preview) return;
                event.stopPropagation();
                onSelect(view.drawing.id);
            }}
        >
            <rect
                x={left}
                y={top}
                width={width}
                height={height}
                fill={accent}
                fillOpacity={view.preview ? 0.08 : 0.14}
                stroke={accent}
                strokeWidth={selected ? 2 : 1.2}
                strokeDasharray="4 3"
            />
            <line
                x1={p0.x}
                y1={p0.y}
                x2={p1.x}
                y2={p1.y}
                stroke={accent}
                strokeWidth={1.5}
                {...visibleLine}
            />
            <g transform={`translate(${left + 6}, ${Math.max(12, top + 6)})`} style={{ pointerEvents: 'none' }}>
                <rect x={0} y={0} width={186} height={24} rx={4} fill="rgba(11, 14, 17, 0.9)" stroke={accent} strokeWidth={1} />
                <text
                    data-testid="price-time-range-readout"
                    x={8}
                    y={16}
                    fill="#EAECEF"
                    fontSize="11"
                    fontWeight="600"
                    style={{ fontVariantNumeric: 'tabular-nums' }}
                >
                    {isUp ? '+' : ''}${priceDiff.toFixed(1)} ({isUp ? '+' : ''}{pctDiff.toFixed(2)}%) · {durLabel}
                </text>
            </g>
            {!view.preview && !view.drawing.locked && (
                <rect
                    x={left}
                    y={top}
                    width={width}
                    height={height}
                    fill="transparent"
                    style={{ pointerEvents: 'all', cursor: 'move', touchAction: 'none' }}
                    onPointerDown={(event) => {
                        onSelect(view.drawing.id);
                        onStartDrag(event, view.drawing.id, { kind: 'body' });
                    }}
                />
            )}
        </g>
    );
}

function rectangleDrawing(
    view: DrawingView,
    selected: boolean,
    onSelect: ChartDrawingLayerProps['onSelect'],
    onStartDrag: ChartDrawingLayerProps['onStartDrag'],
) {
    const [first, second = first] = view.points;
    const left = Math.min(first.x, second.x);
    const right = Math.max(first.x, second.x);
    const top = Math.min(first.y, second.y);
    const bottom = Math.max(first.y, second.y);
    const width = Math.abs(second.x - first.x);
    const height = Math.abs(second.y - first.y);
    const rectSettings = view.drawing.rectangle;
    const borderColor = rectSettings?.borderColor ?? '#38bdf8';
    const fillColor = rectSettings?.fillColor ?? '#38bdf8';
    const fillOpacity = rectSettings?.fillOpacity ?? 0.1;
    const lineDash = rectSettings?.lineStyle === 'dashed' ? '6 4' : rectSettings?.lineStyle === 'dotted' ? '2 2' : undefined;
    const corners: Array<{ corner: 'nw' | 'ne' | 'sw' | 'se'; x: number; y: number; cursor: string }> = [
        { corner: 'nw', x: left, y: top, cursor: 'nwse-resize' },
        { corner: 'ne', x: right, y: top, cursor: 'nesw-resize' },
        { corner: 'sw', x: left, y: bottom, cursor: 'nesw-resize' },
        { corner: 'se', x: right, y: bottom, cursor: 'nwse-resize' },
    ];

    return (
        <g
            key={view.drawing.id}
            data-drawing-id={view.drawing.id}
            data-drawing-type={view.drawing.type}
            data-start-time={view.drawing.points[0]?.time}
            data-start-price={view.drawing.points[0]?.price}
            data-end-time={view.drawing.points[1]?.time}
            data-end-price={view.drawing.points[1]?.price}
            data-locked={view.drawing.locked}
            onClick={(event) => {
                if (view.preview) return;
                event.stopPropagation();
                onSelect(view.drawing.id);
            }}
        >
            <rect
                x={left}
                y={top}
                width={Math.max(1,view.drawing.extend?(view.plotWidth??right)-left:width)}
                height={Math.max(1, height)}
                fill={fillColor}
                fillOpacity={view.preview ? fillOpacity * 0.7 : fillOpacity}
                stroke={borderColor}
                strokeWidth={selected ? 2 : 1.5}
                strokeDasharray={lineDash}
                opacity={view.preview ? 0.75 : 1}
                vectorEffect="non-scaling-stroke"
            />
            {rectSettings?.showLabel !== false && rectSettings?.label && (
                <text
                    x={left + 6}
                    y={top + 14}
                    fill={borderColor}
                    fontSize="11"
                    fontWeight="600"
                    style={{ pointerEvents: 'none' }}
                >
                    {rectSettings.label}
                </text>
            )}
            {!view.preview && !view.drawing.locked && (
                <rect
                    data-testid="rectangle-hit-body"
                    x={left}
                    y={top}
                    width={Math.max(8, width)}
                    height={Math.max(8, height)}
                    fill="transparent"
                    stroke="transparent"
                    strokeWidth={10}
                    style={{ pointerEvents: 'all', cursor: 'move', touchAction: 'none' }}
                    onPointerDown={(event) => {
                        onSelect(view.drawing.id);
                        onStartDrag(event, view.drawing.id, { kind: 'body' });
                    }}
                />
            )}
            {selected && !view.preview && !view.drawing.locked && corners.map((c) => (
                <g key={c.corner}>
                    <circle
                        cx={c.x}
                        cy={c.y}
                        r={4}
                        fill="#0B0E11"
                        stroke={borderColor}
                        strokeWidth={2}
                        style={{ pointerEvents: 'none' }}
                    />
                    <circle
                        data-testid={`rectangle-handle-${c.corner}`}
                        cx={c.x}
                        cy={c.y}
                        r={12}
                        fill="transparent"
                        style={{ pointerEvents: 'all', cursor: c.cursor, touchAction: 'none' }}
                        onPointerDown={(event) => onStartDrag(event, view.drawing.id, { kind: 'rect-corner', corner: c.corner })}
                    />
                </g>
            ))}
        </g>
    );
}

function fibonacciDrawing(
    view: DrawingView,
    selected: boolean,
    onSelect: ChartDrawingLayerProps['onSelect'],
    onStartDrag: ChartDrawingLayerProps['onStartDrag'],
) {
    const [first, second = first] = view.points;
    const fib = view.fibonacci;
    if (!fib) return null;

    const leftX = fib.leftX;
    const rightX = fib.rightX;
    const settings = view.drawing.fibonacci;
    const lineDash = settings?.lineStyle === 'dashed' ? '5 3' : settings?.lineStyle === 'dotted' ? '2 2' : undefined;

    return (
        <g
            key={view.drawing.id}
            data-drawing-id={view.drawing.id}
            data-drawing-type="fibonacci"
            data-start-time={view.drawing.points[0]?.time}
            data-start-price={view.drawing.points[0]?.price}
            data-locked={view.drawing.locked}
            onClick={(event) => {
                if (view.preview) return;
                event.stopPropagation();
                onSelect(view.drawing.id);
            }}
        >
            {/* Trend/Baseline vector connecting anchors */}
            <line
                x1={first.x}
                y1={first.y}
                x2={second.x}
                y2={second.y}
                stroke="#8ddcff"
                strokeWidth={selected ? 1.5 : 1}
                strokeDasharray="3 3"
                opacity={0.6}
                vectorEffect="non-scaling-stroke"
            />

            {/* Shaded bands between consecutive visible levels */}
            {fib.levels.map((level, idx) => {
                if (idx === 0) return null;
                const prev = fib.levels[idx - 1];
                const top = Math.min(prev.y, level.y);
                const height = Math.abs(prev.y - level.y);
                return (
                    <rect
                        key={`band-${idx}`}
                        x={leftX}
                        y={top}
                        width={Math.max(1, rightX - leftX)}
                        height={Math.max(1, height)}
                        fill={prev.color}
                        opacity={0.06}
                        vectorEffect="non-scaling-stroke"
                    />
                );
            })}

            {/* Individual horizontal level lines and labels */}
            {fib.levels.map((level) => (
                <g key={`level-${level.value}`}>
                    <line
                        x1={leftX}
                        y1={level.y}
                        x2={rightX}
                        y2={level.y}
                        stroke={level.color}
                        strokeWidth={selected ? 2 : 1}
                        strokeDasharray={lineDash}
                        opacity={settings?.opacity ?? 0.85}
                        vectorEffect="non-scaling-stroke"
                    />
                    {settings?.showLabels !== false && (
                        <text
                            x={leftX + 6}
                            y={level.y - 4}
                            fill={level.color}
                            fontSize="9"
                            fontFamily="var(--font-geist-mono), monospace"
                            fontWeight="600"
                        >
                            {level.value}
                            {settings?.showPrices !== false && ` (${level.price.toFixed(1)})`}
                        </text>
                    )}
                </g>
            ))}

            {/* Invisible wide hit region along trendline and levels */}
            {!view.preview && (
                <>
                    <line
                        x1={first.x}
                        y1={first.y}
                        x2={second.x}
                        y2={second.y}
                        style={hitLine}
                        onPointerDown={(event) => {
                            onSelect(view.drawing.id);
                            onStartDrag(event, view.drawing.id, { kind: 'body' });
                        }}
                    />
                    {fib.levels.map((level) => (
                        <line
                            key={`hit-${level.value}`}
                            x1={leftX}
                            y1={level.y}
                            x2={rightX}
                            y2={level.y}
                            style={hitLine}
                            onPointerDown={(event) => {
                                onSelect(view.drawing.id);
                                onStartDrag(event, view.drawing.id, { kind: 'body' });
                            }}
                        />
                    ))}
                </>
            )}
        </g>
    );
}

function positionDrawing(
    view: DrawingView,
    selected: boolean,
    onSelect: ChartDrawingLayerProps['onSelect'],
    onStartDrag: ChartDrawingLayerProps['onStartDrag'],
    riskResult?: PositionRiskResult | null,
) {
    const pos = view.position;
    if (!pos || !view.drawing.position) return null;

    const isLong = view.drawing.type === 'long-position';
    const leftX = pos.leftX;
    const rightX = pos.rightX;
    const width = Math.max(8, rightX - leftX);

    const entryY = pos.entryY;
    const stopY = pos.stopY;
    const targetY = pos.targetY;

    const profitTop = Math.min(entryY, targetY);
    const profitHeight = Math.abs(entryY - targetY);

    const lossTop = Math.min(entryY, stopY);
    const lossHeight = Math.abs(entryY - stopY);

    const isReady = riskResult?.status === 'ready';
    const isInvalid = riskResult?.status === 'invalid';
    const isBlocked = riskResult?.status === 'blocked';

    const profitColor = '#0ECB81';
    const lossColor = '#F6465D';
    const entryColor = '#B7BDC6';
    const showDetails = selected || Boolean(view.drawing.positionDisplay?.showDetailsWhenUnselected);
    const targetHandleX = Math.abs(targetY - entryY) < 12 ? Math.max(leftX + 14, rightX - 18) : rightX;
    const stopHandleX = Math.abs(stopY - entryY) < 12 ? Math.max(leftX + 14, rightX - 18) : rightX;
    const rawStopDist = Math.abs(view.drawing.position.entry - view.drawing.position.stop);
    const rawTargetDist = Math.abs(view.drawing.position.target - view.drawing.position.entry);
    const rawRr = rawStopDist > 0 ? rawTargetDist / rawStopDist : 0;
    const displayedRr = riskResult?.metrics ? riskResult.metrics.rewardToRisk : rawRr;
    const rrLabel = `${isLong ? 'L' : 'S'} 1:${displayedRr.toFixed(2)}`;
    const compactPillWidth = Math.max(58, rrLabel.length * 7 + 14);

    return (
        <g
            key={view.drawing.id}
            data-drawing-id={view.drawing.id}
            data-drawing-type={view.drawing.type}
            data-start-time={view.drawing.points[0]?.time}
            data-start-price={view.drawing.points[0]?.price}
            data-end-time={view.drawing.points[1]?.time}
            data-end-price={view.drawing.points[1]?.price}
            data-position-entry={view.drawing.position?.entry}
            data-position-stop={view.drawing.position?.stop}
            data-position-target={view.drawing.position?.target}
            data-position-status={riskResult?.status ?? 'evaluating'}
            data-position-quantity={riskResult?.metrics ? riskResult.metrics.quantity.toFixed(riskResult.metrics.quantityPrecision) : undefined}
            data-position-loss={riskResult?.metrics ? riskResult.metrics.lossAtStopUsd.toFixed(2) : undefined}
            data-position-profit={riskResult?.metrics ? riskResult.metrics.profitAtTargetUsd.toFixed(2) : undefined}
            data-position-rr={displayedRr.toFixed(2)}
            data-position-notional={riskResult?.metrics ? riskResult.metrics.notionalUsd.toFixed(2) : undefined}
            data-locked={view.drawing.locked}
            onClick={(event) => {
                if (view.preview) return;
                event.stopPropagation();
                onSelect(view.drawing.id);
            }}
        >
            {/* Target / Profit Zone Shading */}
            <rect
                x={leftX}
                y={profitTop}
                width={width}
                height={Math.max(1, profitHeight)}
                fill="rgba(14, 203, 129, 0.10)"
                stroke={profitColor}
                strokeWidth={selected ? 1.5 : 0.8}
                strokeOpacity={selected ? 0.9 : 0.45}
                vectorEffect="non-scaling-stroke"
            />

            {/* Stop / Loss Zone Shading */}
            <rect
                x={leftX}
                y={lossTop}
                width={width}
                height={Math.max(1, lossHeight)}
                fill="rgba(246, 70, 93, 0.10)"
                stroke={lossColor}
                strokeWidth={selected ? 1.5 : 0.8}
                strokeOpacity={selected ? 0.9 : 0.45}
                vectorEffect="non-scaling-stroke"
            />

            {/* Target Price Line */}
            <line
                x1={leftX}
                y1={targetY}
                x2={rightX}
                y2={targetY}
                stroke={profitColor}
                strokeWidth={selected ? 2 : 1.4}
                vectorEffect="non-scaling-stroke"
            />

            {/* Entry Price Line */}
            <line
                x1={leftX}
                y1={entryY}
                x2={rightX}
                y2={entryY}
                stroke={entryColor}
                strokeWidth={selected ? 1.8 : 1.2}
                strokeDasharray="3 3"
                vectorEffect="non-scaling-stroke"
            />

            {/* Stop Price Line */}
            <line
                x1={leftX}
                y1={stopY}
                x2={rightX}
                y2={stopY}
                stroke={lossColor}
                strokeWidth={selected ? 2 : 1.4}
                vectorEffect="non-scaling-stroke"
            />

            {/* Whole Object Drag Area (rendered beneath handles & lines) */}
            {!view.preview && !view.drawing.locked && (
                <rect
                    data-testid="position-hit-body"
                    x={leftX}
                    y={Math.min(profitTop, lossTop)}
                    width={width}
                    height={Math.max(8, profitHeight + lossHeight)}
                    fill="transparent"
                    stroke="transparent"
                    style={{ pointerEvents: 'all', cursor: 'move', touchAction: 'none' }}
                    onPointerDown={(event) => {
                        onSelect(view.drawing.id);
                        onStartDrag(event, view.drawing.id, { kind: 'body' });
                    }}
                />
            )}

            {/* Draggable Price Line Hit Areas rendered ABOVE body hit area */}
            {!view.preview && !view.drawing.locked && (
                <>
                    <line
                        data-testid="position-hit-entry"
                        x1={leftX}
                        y1={entryY}
                        x2={rightX}
                        y2={entryY}
                        style={{ stroke: 'transparent', strokeWidth: 14, pointerEvents: 'stroke', cursor: 'ns-resize', touchAction: 'none' }}
                        onPointerDown={(event) => {
                            onSelect(view.drawing.id);
                            onStartDrag(event, view.drawing.id, { kind: 'position-line', line: 'entry' });
                        }}
                    />
                    <line
                        data-testid="position-hit-stop"
                        x1={leftX}
                        y1={stopY}
                        x2={rightX}
                        y2={stopY}
                        style={{ stroke: 'transparent', strokeWidth: 14, pointerEvents: 'stroke', cursor: 'ns-resize', touchAction: 'none' }}
                        onPointerDown={(event) => {
                            onSelect(view.drawing.id);
                            onStartDrag(event, view.drawing.id, { kind: 'position-line', line: 'stop' });
                        }}
                    />
                    <line
                        data-testid="position-hit-target"
                        x1={leftX}
                        y1={targetY}
                        x2={rightX}
                        y2={targetY}
                        style={{ stroke: 'transparent', strokeWidth: 14, pointerEvents: 'stroke', cursor: 'ns-resize', touchAction: 'none' }}
                        onPointerDown={(event) => {
                            onSelect(view.drawing.id);
                            onStartDrag(event, view.drawing.id, { kind: 'position-line', line: 'target' });
                        }}
                    />

                    {/* TradingView-style Handles (visible r=4 dot inside r=12 transparent hit target, separated on overlap) */}
                    {selected && (
                        <>
                            <circle cx={leftX} cy={entryY} r={4} fill="#0B0E11" stroke="#EAECEF" strokeWidth={2} style={{ pointerEvents: 'none' }} />
                            <circle
                                data-testid="position-handle-left"
                                cx={leftX}
                                cy={entryY}
                                r={12}
                                fill="transparent"
                                style={{ pointerEvents: 'all', cursor: 'ew-resize', touchAction: 'none' }}
                                onPointerDown={(event) => onStartDrag(event, view.drawing.id, { kind: 'position-extent', edge: 'left' })}
                            />
                            <circle cx={rightX} cy={entryY} r={4} fill="#0B0E11" stroke="#EAECEF" strokeWidth={2} style={{ pointerEvents: 'none' }} />
                            <circle
                                data-testid="position-handle-right"
                                cx={rightX}
                                cy={entryY}
                                r={12}
                                fill="transparent"
                                style={{ pointerEvents: 'all', cursor: 'ew-resize', touchAction: 'none' }}
                                onPointerDown={(event) => onStartDrag(event, view.drawing.id, { kind: 'position-extent', edge: 'right' })}
                            />
                            <circle cx={targetHandleX} cy={targetY} r={4} fill="#0B0E11" stroke={profitColor} strokeWidth={2} style={{ pointerEvents: 'none' }} />
                            <circle
                                data-testid="position-handle-target"
                                cx={targetHandleX}
                                cy={targetY}
                                r={12}
                                fill="transparent"
                                style={{ pointerEvents: 'all', cursor: 'ns-resize', touchAction: 'none' }}
                                onPointerDown={(event) => onStartDrag(event, view.drawing.id, { kind: 'position-line', line: 'target' })}
                            />
                            <circle cx={stopHandleX} cy={stopY} r={4} fill="#0B0E11" stroke={lossColor} strokeWidth={2} style={{ pointerEvents: 'none' }} />
                            <circle
                                data-testid="position-handle-stop"
                                cx={stopHandleX}
                                cy={stopY}
                                r={12}
                                fill="transparent"
                                style={{ pointerEvents: 'all', cursor: 'ns-resize', touchAction: 'none' }}
                                onPointerDown={(event) => onStartDrag(event, view.drawing.id, { kind: 'position-line', line: 'stop' })}
                            />
                        </>
                    )}
                </>
            )}

            {/* Minimal Default R:R Pill when unselected; rich metrics only when selected or toggled in settings */}
            {!showDetails ? (
                <g transform={`translate(${leftX + 4}, ${entryY - 9})`} style={{ pointerEvents: 'none' }}>
                    <rect
                        x={0}
                        y={-9}
                        width={compactPillWidth}
                        height={18}
                        rx={3}
                        fill="#181A20"
                        fillOpacity={0.9}
                        stroke={isInvalid ? lossColor : '#2B3139'}
                        strokeWidth={1}
                    />
                    <text
                        x={7}
                        y={3}
                        fill={isInvalid ? lossColor : '#EAECEF'}
                        fontSize="10"
                        fontWeight="600"
                        style={{ fontVariantNumeric: 'tabular-nums' }}
                        data-testid="position-hud-status"
                    >
                        {isInvalid ? 'INVALID' : rrLabel}
                    </text>
                </g>
            ) : (
                <g transform={`translate(${leftX + 6}, ${profitTop + 14})`} style={{ pointerEvents: 'none' }}>
                    <rect
                        x={0}
                        y={-10}
                        width={205}
                        height={isReady ? 62 : 42}
                        rx={4}
                        fill="#181A20"
                        fillOpacity={0.95}
                        stroke={isReady ? profitColor : isInvalid ? lossColor : '#F0B90B'}
                        strokeWidth={1}
                    />
                    <text
                        x={7}
                        y={2}
                        fill="#EAECEF"
                        fontSize="10"
                        fontWeight="700"
                        style={{ fontVariantNumeric: 'tabular-nums' }}
                        data-testid="position-hud-status"
                    >
                        {isLong ? 'LONG' : 'SHORT'} · {riskResult?.status.toUpperCase() ?? 'EVAL'} · 1:{displayedRr.toFixed(2)}
                    </text>
                    <text
                        x={7}
                        y={15}
                        fill="#848E9C"
                        fontSize="9"
                        style={{ fontVariantNumeric: 'tabular-nums' }}
                    >
                        {riskResult?.metrics
                            ? `Qty: ${riskResult.metrics.quantity} BTC · Risk: $${Math.round(riskResult.metrics.lossAtStopUsd).toLocaleString()}`
                            : isInvalid
                              ? 'Invalid Geometry (Check Stop / Target)'
                              : isBlocked
                                ? 'Capacity Blocked'
                                : 'Evaluating...'}
                    </text>
                    {isReady && riskResult.metrics && (
                        <>
                            <text x={7} y={28} fill={profitColor} fontSize="9" style={{ fontVariantNumeric: 'tabular-nums' }}>
                                Target: +${Math.round(riskResult.metrics.profitAtTargetUsd).toLocaleString()} ({riskResult.metrics.targetDistancePercent.toFixed(2)}%)
                            </text>
                            <text x={7} y={40} fill={lossColor} fontSize="9" style={{ fontVariantNumeric: 'tabular-nums' }}>
                                Stop: -${Math.round(riskResult.metrics.lossAtStopUsd).toLocaleString()} ({riskResult.metrics.stopDistancePercent.toFixed(2)}%)
                            </text>
                            <text x={7} y={50} fill="#B7BDC6" fontSize="8.5" style={{ fontVariantNumeric: 'tabular-nums' }}>
                                Notional: ${Math.round(riskResult.metrics.notionalUsd).toLocaleString()} · {riskResult.metrics.limitedBy}
                            </text>
                        </>
                    )}
                </g>
            )}
        </g>
    );
}

export default function ChartDrawingLayer({
    views,
    selectedId,
    onSelect,
    onStartDrag,
    onEditText,
    riskResults,
}: ChartDrawingLayerProps) {
    return (
        <svg
            className="pointer-events-none absolute inset-0 z-30 size-full overflow-visible"
            aria-hidden="true"
        >
            {views.map((view) => {
                if (view.drawing.hidden) return null;
                const selected = view.drawing.id === selectedId && !view.preview;
                let shape: React.ReactNode;

                if (
                    view.drawing.type === 'horizontal' ||
                    view.drawing.type === 'horizontal-ray' ||
                    view.drawing.type === 'vertical' ||
                    view.drawing.type === 'trendline'
                ) {
                    shape = lineDrawing(view, selected, onSelect, onStartDrag);
                } else if (view.drawing.type === 'parallel-channel') {
                    shape = parallelChannelDrawing(view, selected, onSelect, onStartDrag);
                } else if (view.drawing.type === 'price-time-range') {
                    shape = priceTimeRangeDrawing(view, selected, onSelect, onStartDrag);
                } else if (view.drawing.type === 'rectangle') {
                    shape = rectangleDrawing(view, selected, onSelect, onStartDrag);
                } else if (view.drawing.type === 'fibonacci') {
                    shape = fibonacciDrawing(view, selected, onSelect, onStartDrag);
                } else if (view.drawing.type === 'long-position' || view.drawing.type === 'short-position') {
                    shape = positionDrawing(
                        view,
                        selected,
                        onSelect,
                        onStartDrag,
                        riskResults?.[view.drawing.id],
                    );
                } else {
                    const point = view.points[0];
                    if (!point) return null;
                    const textCfg = view.drawing.text;
                    const content = textCfg?.content ?? 'Text note';
                    const fontSize = textCfg?.fontSize ?? 12;
                    const textColor = textCfg?.color ?? '#EAECEF';
                    const bgColor = textCfg?.background ?? 'rgba(24, 26, 32, 0.88)';
                    const boxWidth = Math.max(64, content.length * (fontSize * 0.62) + 16);
                    const boxHeight = fontSize + 12;
                    shape = (
                        <g
                            key={view.drawing.id}
                            data-drawing-id={view.drawing.id}
                            data-drawing-type={view.drawing.type}
                            data-start-time={view.drawing.points[0]?.time}
                            data-start-price={view.drawing.points[0]?.price}
                            data-locked={view.drawing.locked}
                            onClick={(event) => {
                                if (view.preview) return;
                                event.stopPropagation();
                                onSelect(view.drawing.id);
                            }}
                            onDoubleClick={(event) => {
                                if (view.preview || view.drawing.locked) return;
                                event.stopPropagation();
                                onEditText?.(view.drawing.id);
                            }}
                        >
                            <rect
                                x={point.x - 4}
                                y={point.y - fontSize - 4}
                                width={boxWidth}
                                height={boxHeight}
                                rx={4}
                                fill={bgColor}
                                stroke={selected ? '#F0B90B' : '#2B3139'}
                                strokeWidth={selected ? 1.5 : 1}
                            />
                            <text
                                x={point.x + 4}
                                y={point.y - 1}
                                fill={textColor}
                                fontSize={fontSize}
                                fontWeight="600"
                            >
                                {content}
                            </text>
                            {!view.preview && (
                                <rect
                                    data-testid="text-hit-body"
                                    x={point.x - 4}
                                    y={point.y - fontSize - 4}
                                    width={boxWidth}
                                    height={boxHeight}
                                    fill="transparent"
                                    style={{ pointerEvents: 'all', cursor: 'move', touchAction: 'none' }}
                                    onPointerDown={(event) => {
                                        onSelect(view.drawing.id);
                                        onStartDrag(event, view.drawing.id, { kind: 'body' });
                                    }}
                                />
                            )}
                        </g>
                    );
                }

                return (
                    <React.Fragment key={view.drawing.id}>
                        {shape}
                        {selected &&
                            !view.drawing.locked &&
                            view.drawing.type !== 'long-position' &&
                            view.drawing.type !== 'short-position' &&
                            view.drawing.type !== 'rectangle' &&
                            view.points.map((point, pointIndex) => (
                                <g key={`${view.drawing.id}-anchor-${pointIndex}`}>
                                    <circle
                                        cx={point.x}
                                        cy={point.y}
                                        r={4}
                                        fill="#0B0E11"
                                        stroke="#8ddcff"
                                        strokeWidth={2}
                                        style={{ pointerEvents: 'none' }}
                                    />
                                    <circle
                                        cx={point.x}
                                        cy={point.y}
                                        r={12}
                                        fill="transparent"
                                        style={{ pointerEvents: 'all', cursor: 'crosshair', touchAction: 'none' }}
                                        onPointerDown={(event) =>
                                            onStartDrag(event, view.drawing.id, { kind: 'anchor', pointIndex })
                                        }
                                    />
                                </g>
                            ))}
                    </React.Fragment>
                );
            })}
        </svg>
    );
}
