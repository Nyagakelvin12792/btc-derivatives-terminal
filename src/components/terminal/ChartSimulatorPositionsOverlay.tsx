'use client';

import React, { forwardRef, useCallback, useEffect, useImperativeHandle, useMemo, useRef, useState } from 'react';
import {
    computeUnrealizedPnlUsd,
    type SimulatorOrder,
    type SimulatorPosition,
} from '../../lib/simulator/prop-firm-engine';
import { usePropSimulatorStore } from '../../lib/simulator/use-prop-simulator-store';

export interface ChartSimulatorPositionsHandle {
    syncCoords: () => void;
}

export interface ChartSimulatorPositionsOverlayProps {
    priceToY: (price: number) => number | null;
    yToPrice: (yPx: number) => number | null;
    chartWidth: number;
    chartHeight: number;
    rightGutterPx: number;
    markPrice: number;
    replayActive: boolean;
    replayCursorMs?: number;
    replaySessionId?: string;
    overlayRevision: number;
    onDraggingChange?: (dragging: boolean) => void;
}

type DragTarget =
    | {
          kind: 'POSITION';
          id: string;
          field: 'targetPrice' | 'stopPrice';
          previewPrice: number;
      }
    | {
          kind: 'ORDER';
          id: string;
          field: 'limitOrStopPrice' | 'targetPrice' | 'stopPrice';
          previewPrice: number;
      };

function roundPrice(p: number): number {
    return Math.round(p * 10) / 10;
}

function formatPriceTag(p: number): string {
    return p.toLocaleString(undefined, { minimumFractionDigits: 1, maximumFractionDigits: 1 });
}

function formatSignedUsd(v: number): string {
    const abs = Math.abs(v);
    const sign = v >= 0 ? '+' : '-';
    return `${sign}$${abs.toFixed(2)}`;
}

const ChartSimulatorPositionsOverlay = forwardRef<ChartSimulatorPositionsHandle, ChartSimulatorPositionsOverlayProps>(
    function ChartSimulatorPositionsOverlay(
        {
            priceToY,
            yToPrice,
            chartWidth,
            chartHeight,
            rightGutterPx,
            markPrice,
            replayActive,
            replayCursorMs,
            replaySessionId,
            overlayRevision,
            onDraggingChange,
        },
        ref,
    ) {
        const openPositions = usePropSimulatorStore((s) => s.activeEvaluation.openPositions);
        const workingOrders = usePropSimulatorStore((s) => s.activeEvaluation.workingOrders);
        const updatePositionBrackets = usePropSimulatorStore((s) => s.updatePositionBrackets);
        const updateWorkingOrder = usePropSimulatorStore((s) => s.updateWorkingOrder);
        const closePosition = usePropSimulatorStore((s) => s.closePosition);
        const cancelOrder = usePropSimulatorStore((s) => s.cancelOrder);

        const rootRef = useRef<HTMLDivElement | null>(null);
        const [dragState, setDragState] = useState<DragTarget | null>(null);
        const latestDragRef = useRef<DragTarget | null>(null);
        const cleanupWindowListenersRef = useRef<(() => void) | null>(null);
        const priceToYRef = useRef(priceToY);
        const yToPriceRef = useRef(yToPrice);
        priceToYRef.current = priceToY;
        yToPriceRef.current = yToPrice;

        const filteredPositions = useMemo<SimulatorPosition[]>(() => {
            return openPositions.filter((pos) => {
                const mode = pos.executionMode ?? 'LIVE_PAPER';
                if (!replayActive) return mode === 'LIVE_PAPER';
                if (mode !== 'REPLAY') return false;
                return !replaySessionId || !pos.sessionId || pos.sessionId === replaySessionId;
            });
        }, [openPositions, replayActive, replaySessionId]);

        const filteredOrders = useMemo<SimulatorOrder[]>(() => {
            return workingOrders.filter((ord) => {
                const mode = ord.executionMode ?? 'LIVE_PAPER';
                if (!replayActive) return mode === 'LIVE_PAPER';
                if (mode !== 'REPLAY') return false;
                return !replaySessionId || !ord.sessionId || ord.sessionId === replaySessionId;
            });
        }, [workingOrders, replayActive, replaySessionId]);

        const syncCoords = useCallback(() => {
            const root = rootRef.current;
            if (!root) return;
            const liveHeight = root.clientHeight > 40 ? root.clientHeight : chartHeight;
            const minTop = 12;
            const maxTop = Math.max(40, liveHeight - 30);
            const rows = root.querySelectorAll<HTMLElement>('[data-sim-price]');
            rows.forEach((row) => {
                const rawPrice = Number(row.dataset.simPrice);
                if (!Number.isFinite(rawPrice) || rawPrice <= 0) {
                    row.style.display = 'none';
                    return;
                }
                const y = priceToYRef.current(rawPrice);
                if (y === null || !Number.isFinite(y)) {
                    row.style.display = 'none';
                    return;
                }
                const clampedY = Math.max(minTop, Math.min(maxTop, y));
                row.style.display = '';
                row.style.top = `${Math.round(clampedY * 2) / 2}px`;
            });
        }, [chartHeight]);

        useImperativeHandle(ref, () => ({ syncCoords }), [syncCoords]);

        useEffect(() => {
            syncCoords();
            let raf2 = 0;
            const raf1 = requestAnimationFrame(() => {
                syncCoords();
                raf2 = requestAnimationFrame(() => syncCoords());
            });
            return () => {
                cancelAnimationFrame(raf1);
                if (raf2) cancelAnimationFrame(raf2);
            };
        }, [filteredPositions, filteredOrders, dragState, overlayRevision, chartWidth, chartHeight, syncCoords]);

        useEffect(() => {
            const el = rootRef.current;
            if (!el || typeof ResizeObserver === 'undefined') return;
            const ro = new ResizeObserver(() => syncCoords());
            ro.observe(el);
            return () => ro.disconnect();
        }, [filteredPositions.length, filteredOrders.length, syncCoords]);

        useEffect(() => {
            return () => {
                cleanupWindowListenersRef.current?.();
                onDraggingChange?.(false);
            };
        }, [onDraggingChange]);

        const startBracketDrag = (
            event: React.PointerEvent<HTMLElement>,
            initial: DragTarget,
        ) => {
            if (event.button !== 0) return;
            event.preventDefault();
            event.stopPropagation();
            cleanupWindowListenersRef.current?.();

            onDraggingChange?.(true);
            latestDragRef.current = initial;
            setDragState(initial);

            const computePriceFromClientY = (clientY: number): number | null => {
                const root = rootRef.current;
                if (!root) return null;
                const rect = root.getBoundingClientRect();
                const localY = Math.max(6, Math.min(Math.max(8, rect.height - 30), clientY - rect.top));
                const resolved = yToPriceRef.current(localY);
                if (resolved === null || !Number.isFinite(resolved) || resolved <= 0) return null;
                return roundPrice(resolved);
            };

            const applyCommit = (target: DragTarget, nextPrice: number) => {
                if (target.kind === 'POSITION') {
                    updatePositionBrackets(target.id, { [target.field]: nextPrice });
                } else {
                    updateWorkingOrder(target.id, { [target.field]: nextPrice });
                }
            };

            const handleMove = (moveEvent: PointerEvent) => {
                const cur = latestDragRef.current;
                if (!cur) return;
                const nextPrice = computePriceFromClientY(moveEvent.clientY);
                if (nextPrice === null) return;
                const updated = { ...cur, previewPrice: nextPrice };
                latestDragRef.current = updated;
                setDragState(updated);
                applyCommit(updated, nextPrice);
            };

            const finish = (endEvent?: PointerEvent) => {
                cleanupWindowListenersRef.current?.();
                cleanupWindowListenersRef.current = null;
                const cur = latestDragRef.current;
                if (cur && endEvent) {
                    const finalPrice = computePriceFromClientY(endEvent.clientY);
                    if (finalPrice !== null) {
                        applyCommit(cur, finalPrice);
                    }
                }
                latestDragRef.current = null;
                setDragState(null);
                onDraggingChange?.(false);
            };

            const handleUp = (upEvent: PointerEvent) => finish(upEvent);
            const handleCancel = () => finish();

            window.addEventListener('pointermove', handleMove);
            window.addEventListener('pointerup', handleUp, { once: true });
            window.addEventListener('pointercancel', handleCancel, { once: true });

            cleanupWindowListenersRef.current = () => {
                window.removeEventListener('pointermove', handleMove);
                window.removeEventListener('pointerup', handleUp);
                window.removeEventListener('pointercancel', handleCancel);
            };
        };

        const plotWidth = Math.max(0, chartWidth - Math.max(48, rightGutterPx));
        if (plotWidth <= 0 || (filteredPositions.length === 0 && filteredOrders.length === 0)) {
            return null;
        }

        const effectiveMark = markPrice > 0 ? markPrice : filteredPositions[0]?.entryPrice ?? 0;

        return (
            <div
                ref={rootRef}
                data-testid="chart-simulator-positions-overlay"
                style={{ width: plotWidth }}
                className="pointer-events-none absolute inset-y-0 left-0 z-[35] overflow-hidden font-sans text-[11px] tabular-nums select-none"
            >
                {filteredPositions.map((pos) => {
                    const isLong = pos.side === 'LONG';
                    const entryColor = isLong ? '#38BDF8' : '#F59E0B';
                    const clampY = (rawY: number | null) => {
                        if (rawY === null || !Number.isFinite(rawY)) return null;
                        const maxTop = Math.max(40, (rootRef.current?.clientHeight || chartHeight) - 30);
                        return Math.round(Math.max(12, Math.min(maxTop, rawY)) * 2) / 2;
                    };
                    const entryY = clampY(priceToY(pos.entryPrice));
                    const uPnl = computeUnrealizedPnlUsd(pos, effectiveMark);

                    const activeTp =
                        dragState?.kind === 'POSITION' &&
                        dragState.id === pos.id &&
                        dragState.field === 'targetPrice'
                            ? dragState.previewPrice
                            : pos.targetPrice;
                    const activeSl =
                        dragState?.kind === 'POSITION' &&
                        dragState.id === pos.id &&
                        dragState.field === 'stopPrice'
                            ? dragState.previewPrice
                            : pos.stopPrice;

                    const tpY = activeTp !== null ? clampY(priceToY(activeTp)) : null;
                    const slY = activeSl !== null ? clampY(priceToY(activeSl)) : null;
                    const tpNearEntry = entryY !== null && tpY !== null && Math.abs(tpY - entryY) < 28;
                    const slNearEntry = entryY !== null && slY !== null && Math.abs(slY - entryY) < 28;
                    const slNearTp = tpY !== null && slY !== null && Math.abs(slY - tpY) < 28;
                    const tpRightClass = tpNearEntry ? 'right-[248px]' : 'right-3';
                    const slRightClass =
                        slNearEntry && slNearTp
                            ? 'right-[456px]'
                            : slNearEntry || (slNearTp && !tpNearEntry)
                              ? 'right-[248px]'
                              : 'right-3';

                    const tpPnl = activeTp !== null ? computeUnrealizedPnlUsd(pos, activeTp) : 0;
                    const tpPct =
                        activeTp !== null && pos.entryPrice > 0
                            ? ((isLong ? activeTp - pos.entryPrice : pos.entryPrice - activeTp) / pos.entryPrice) * 100
                            : 0;
                    const slPnl = activeSl !== null ? computeUnrealizedPnlUsd(pos, activeSl) : 0;
                    const slPct =
                        activeSl !== null && pos.entryPrice > 0
                            ? ((isLong ? activeSl - pos.entryPrice : pos.entryPrice - activeSl) / pos.entryPrice) * 100
                            : 0;

                    return (
                        <React.Fragment key={pos.id}>
                            {/* Entry Price Line + Badge */}
                            <div
                                data-sim-price={pos.entryPrice}
                                style={{
                                    top: entryY ?? -999,
                                    display: entryY === null ? 'none' : undefined,
                                }}
                                className="pointer-events-none absolute inset-x-0 z-20 -translate-y-1/2"
                            >
                                <div
                                    className="h-[1.5px] w-full"
                                    style={{ backgroundColor: entryColor, opacity: 0.9 }}
                                />
                                <div
                                    data-testid="chart-sim-position-entry"
                                    data-position-id={pos.id}
                                    data-price={pos.entryPrice}
                                    onPointerDown={(e) => e.stopPropagation()}
                                    className="pointer-events-auto absolute right-3 top-1/2 flex -translate-y-1/2 items-center gap-1.5 rounded border bg-[#0B0E11]/95 px-2 py-0.5 shadow-md backdrop-blur-sm"
                                    style={{ borderColor: entryColor }}
                                >
                                    <span
                                        className="font-bold tracking-wide"
                                        style={{ color: entryColor }}
                                    >
                                        {pos.side} {pos.quantityBtc}
                                    </span>
                                    <span className="text-[#94A3B8]">
                                        @{formatPriceTag(pos.entryPrice)}
                                    </span>
                                    <span
                                        className={`font-semibold ${
                                            uPnl >= 0 ? 'text-[#0ECB81]' : 'text-[#F6465D]'
                                        }`}
                                    >
                                        {formatSignedUsd(uPnl)}
                                    </span>
                                    {pos.targetPrice === null && (
                                        <button
                                            type="button"
                                            data-testid="chart-sim-attach-tp"
                                            onPointerDown={(e) => e.stopPropagation()}
                                            onClick={() =>
                                                updatePositionBrackets(pos.id, {
                                                    targetPrice: roundPrice(
                                                        pos.entryPrice * (isLong ? 1.015 : 0.985),
                                                    ),
                                                })
                                            }
                                            className="rounded border border-[#0ECB81]/50 bg-[#0ECB81]/15 px-1 py-px text-[10px] font-semibold text-[#0ECB81] hover:bg-[#0ECB81]/25 cursor-pointer"
                                            title="Attach draggable Take Profit"
                                        >
                                            +TP
                                        </button>
                                    )}
                                    {pos.stopPrice === null && (
                                        <button
                                            type="button"
                                            data-testid="chart-sim-attach-sl"
                                            onPointerDown={(e) => e.stopPropagation()}
                                            onClick={() =>
                                                updatePositionBrackets(pos.id, {
                                                    stopPrice: roundPrice(
                                                        pos.entryPrice * (isLong ? 0.992 : 1.008),
                                                    ),
                                                })
                                            }
                                            className="rounded border border-[#F6465D]/50 bg-[#F6465D]/15 px-1 py-px text-[10px] font-semibold text-[#F6465D] hover:bg-[#F6465D]/25 cursor-pointer"
                                            title="Attach draggable Stop Loss"
                                        >
                                            +SL
                                        </button>
                                    )}
                                    <button
                                        type="button"
                                        data-testid="chart-sim-position-close"
                                        aria-label={`Close ${pos.side} position`}
                                        onPointerDown={(e) => e.stopPropagation()}
                                        onClick={() =>
                                            closePosition(
                                                pos.id,
                                                effectiveMark,
                                                undefined,
                                                replayActive ? replayCursorMs : undefined,
                                            )
                                        }
                                        className="ml-0.5 rounded px-1 font-bold text-[#94A3B8] hover:bg-[#F6465D]/20 hover:text-[#F6465D] cursor-pointer"
                                        title="Close position at market"
                                    >
                                        ×
                                    </button>
                                </div>
                            </div>

                            {/* Draggable Take Profit Line & Pill */}
                            {activeTp !== null && (
                                <div
                                    data-sim-price={activeTp}
                                    data-testid="chart-sim-position-tp-hit"
                                    onPointerDown={(e) =>
                                        startBracketDrag(e, {
                                            kind: 'POSITION',
                                            id: pos.id,
                                            field: 'targetPrice',
                                            previewPrice: activeTp,
                                        })
                                    }
                                    style={{
                                        top: tpY ?? -999,
                                        display: tpY === null ? 'none' : undefined,
                                        touchAction: 'none',
                                    }}
                                    className="pointer-events-auto absolute inset-x-0 z-10 h-[14px] -translate-y-1/2 cursor-ns-resize flex items-center"
                                >
                                    <div className="w-full border-t-[1.5px] border-dashed border-[#0ECB81]" />
                                    <div
                                        data-testid="chart-sim-position-tp"
                                        data-position-id={pos.id}
                                        data-price={activeTp}
                                        className={`absolute ${tpRightClass} top-1/2 flex -translate-y-1/2 items-center gap-1.5 rounded border border-[#0ECB81] bg-[#081F18]/95 px-2 py-0.5 text-[#0ECB81] shadow-md cursor-ns-resize`}
                                    >
                                        <span className="font-bold">TP</span>
                                        <span className="font-semibold text-[#EAECEF]">
                                            ${formatPriceTag(activeTp)}
                                        </span>
                                        <span>
                                            {formatSignedUsd(tpPnl)} ({tpPct >= 0 ? '+' : ''}
                                            {tpPct.toFixed(2)}%)
                                        </span>
                                        <button
                                            type="button"
                                            data-testid="chart-sim-position-tp-clear"
                                            aria-label="Remove Take Profit"
                                            onPointerDown={(e) => e.stopPropagation()}
                                            onClick={(e) => {
                                                e.stopPropagation();
                                                updatePositionBrackets(pos.id, { targetPrice: null });
                                            }}
                                            className="rounded px-0.5 text-[#94A3B8] hover:text-white cursor-pointer"
                                            title="Clear Take Profit"
                                        >
                                            ×
                                        </button>
                                    </div>
                                </div>
                            )}

                            {/* Draggable Stop Loss Line & Pill */}
                            {activeSl !== null && (
                                <div
                                    data-sim-price={activeSl}
                                    data-testid="chart-sim-position-sl-hit"
                                    onPointerDown={(e) =>
                                        startBracketDrag(e, {
                                            kind: 'POSITION',
                                            id: pos.id,
                                            field: 'stopPrice',
                                            previewPrice: activeSl,
                                        })
                                    }
                                    style={{
                                        top: slY ?? -999,
                                        display: slY === null ? 'none' : undefined,
                                        touchAction: 'none',
                                    }}
                                    className="pointer-events-auto absolute inset-x-0 z-10 h-[14px] -translate-y-1/2 cursor-ns-resize flex items-center"
                                >
                                    <div className="w-full border-t-[1.5px] border-dashed border-[#F6465D]" />
                                    <div
                                        data-testid="chart-sim-position-sl"
                                        data-position-id={pos.id}
                                        data-price={activeSl}
                                        className={`absolute ${slRightClass} top-1/2 flex -translate-y-1/2 items-center gap-1.5 rounded border border-[#F6465D] bg-[#240B10]/95 px-2 py-0.5 text-[#F6465D] shadow-md cursor-ns-resize`}
                                    >
                                        <span className="font-bold">SL</span>
                                        <span className="font-semibold text-[#EAECEF]">
                                            ${formatPriceTag(activeSl)}
                                        </span>
                                        <span>
                                            {formatSignedUsd(slPnl)} ({slPct >= 0 ? '+' : ''}
                                            {slPct.toFixed(2)}%)
                                        </span>
                                        <button
                                            type="button"
                                            data-testid="chart-sim-position-sl-clear"
                                            aria-label="Remove Stop Loss"
                                            onPointerDown={(e) => e.stopPropagation()}
                                            onClick={(e) => {
                                                e.stopPropagation();
                                                updatePositionBrackets(pos.id, { stopPrice: null });
                                            }}
                                            className="rounded px-0.5 text-[#94A3B8] hover:text-white cursor-pointer"
                                            title="Clear Stop Loss"
                                        >
                                            ×
                                        </button>
                                    </div>
                                </div>
                            )}
                        </React.Fragment>
                    );
                })}

                {/* Working Limit / Stop Orders (with draggable trigger, TP, and SL) */}
                {filteredOrders.map((ord) => {
                    const activeTrigger =
                        dragState?.kind === 'ORDER' &&
                        dragState.id === ord.id &&
                        dragState.field === 'limitOrStopPrice'
                            ? dragState.previewPrice
                            : ord.limitOrStopPrice;
                    const activeOrdTp =
                        dragState?.kind === 'ORDER' &&
                        dragState.id === ord.id &&
                        dragState.field === 'targetPrice'
                            ? dragState.previewPrice
                            : ord.targetPrice;
                    const activeOrdSl =
                        dragState?.kind === 'ORDER' &&
                        dragState.id === ord.id &&
                        dragState.field === 'stopPrice'
                            ? dragState.previewPrice
                            : ord.stopPrice;

                    const trigY = priceToY(activeTrigger);
                    const ordTpY = activeOrdTp !== null ? priceToY(activeOrdTp) : null;
                    const ordSlY = activeOrdSl !== null ? priceToY(activeOrdSl) : null;
                    const accent = ord.side === 'LONG' ? '#0ECB81' : '#F6465D';

                    return (
                        <React.Fragment key={ord.id}>
                            <div
                                data-sim-price={activeTrigger}
                                onPointerDown={(e) =>
                                    startBracketDrag(e, {
                                        kind: 'ORDER',
                                        id: ord.id,
                                        field: 'limitOrStopPrice',
                                        previewPrice: activeTrigger,
                                    })
                                }
                                style={{
                                    top: trigY ?? -999,
                                    display: trigY === null ? 'none' : undefined,
                                    touchAction: 'none',
                                }}
                                className="pointer-events-auto absolute inset-x-0 h-[14px] -translate-y-1/2 cursor-ns-resize flex items-center"
                            >
                                <div
                                    className="w-full border-t border-dotted"
                                    style={{ borderColor: accent }}
                                />
                                <div
                                    data-testid="chart-sim-working-order"
                                    data-order-id={ord.id}
                                    data-price={activeTrigger}
                                    className="absolute left-4 top-1/2 flex -translate-y-1/2 items-center gap-1.5 rounded border bg-[#0B0E11]/92 px-2 py-0.5 shadow-md cursor-ns-resize"
                                    style={{ borderColor: accent }}
                                >
                                    <span className="font-bold" style={{ color: accent }}>
                                        {ord.orderType} {ord.side}
                                    </span>
                                    <span className="text-[#EAECEF]">
                                        {ord.quantityBtc} @ ${formatPriceTag(activeTrigger)}
                                    </span>
                                    <button
                                        type="button"
                                        aria-label="Cancel working order"
                                        onPointerDown={(e) => e.stopPropagation()}
                                        onClick={(e) => {
                                            e.stopPropagation();
                                            cancelOrder(ord.id);
                                        }}
                                        className="rounded px-1 font-bold text-[#94A3B8] hover:text-[#F6465D] cursor-pointer"
                                        title="Cancel working order"
                                    >
                                        ×
                                    </button>
                                </div>
                            </div>

                            {activeOrdTp !== null && (
                                <div
                                    data-sim-price={activeOrdTp}
                                    onPointerDown={(e) =>
                                        startBracketDrag(e, {
                                            kind: 'ORDER',
                                            id: ord.id,
                                            field: 'targetPrice',
                                            previewPrice: activeOrdTp,
                                        })
                                    }
                                    style={{
                                        top: ordTpY ?? -999,
                                        display: ordTpY === null ? 'none' : undefined,
                                        touchAction: 'none',
                                    }}
                                    className="pointer-events-auto absolute inset-x-0 h-[12px] -translate-y-1/2 cursor-ns-resize flex items-center"
                                >
                                    <div className="w-full border-t border-dashed border-[#0ECB81]/65" />
                                    <div className="absolute left-4 top-1/2 -translate-y-1/2 rounded border border-[#0ECB81]/70 bg-[#081F18]/90 px-1.5 py-0.5 text-[10px] font-medium text-[#0ECB81]">
                                        Ord TP ${formatPriceTag(activeOrdTp)}
                                    </div>
                                </div>
                            )}

                            {activeOrdSl !== null && (
                                <div
                                    data-sim-price={activeOrdSl}
                                    onPointerDown={(e) =>
                                        startBracketDrag(e, {
                                            kind: 'ORDER',
                                            id: ord.id,
                                            field: 'stopPrice',
                                            previewPrice: activeOrdSl,
                                        })
                                    }
                                    style={{
                                        top: ordSlY ?? -999,
                                        display: ordSlY === null ? 'none' : undefined,
                                        touchAction: 'none',
                                    }}
                                    className="pointer-events-auto absolute inset-x-0 h-[12px] -translate-y-1/2 cursor-ns-resize flex items-center"
                                >
                                    <div className="w-full border-t border-dashed border-[#F6465D]/65" />
                                    <div className="absolute left-4 top-1/2 -translate-y-1/2 rounded border border-[#F6465D]/70 bg-[#240B10]/90 px-1.5 py-0.5 text-[10px] font-medium text-[#F6465D]">
                                        Ord SL ${formatPriceTag(activeOrdSl)}
                                    </div>
                                </div>
                            )}
                        </React.Fragment>
                    );
                })}
            </div>
        );
    },
);

export default ChartSimulatorPositionsOverlay;
