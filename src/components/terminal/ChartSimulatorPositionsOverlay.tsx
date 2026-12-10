'use client';

import React, { forwardRef, useCallback, useEffect, useImperativeHandle, useMemo, useRef, useState } from 'react';
import {
    computeUnrealizedPnlUsd, estimateDraftEconomics, draftMargin, computeAvailableRiskAndSize, PROP_FIRM_PRESET_10K,
    type SimulatorOrder,
    type SimulatorPosition,
} from '../../lib/simulator/prop-firm-engine';
import { usePropSimulatorStore } from '../../lib/simulator/use-prop-simulator-store';
import BracketConfirmDialog, { type BracketAmendmentProposal } from './BracketConfirmDialog';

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
    hidden?: boolean;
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

function netAtLevel(pos:SimulatorPosition, level:number, stop:boolean) {
    const sign=pos.side==='LONG'?1:-1;
    const costs=PROP_FIRM_PRESET_10K.executionModel;
    const exit=level*(1-sign*(stop?costs.stopSlippageBps:0)/10000);
    const fee=stop?costs.takerFeeBps:costs.makerFeeBps;
    return pos.quantityBtc*(sign*(exit-pos.entryPrice)-exit*fee/10000)-pos.remainingEntryFeeUsd;
}

function confirmAttachment(pos:SimulatorPosition,stop:boolean,price:number|null) {
    const old=stop?pos.stopPrice:pos.targetPrice;
    const describe=(v:number|null)=>v===null?'None':('$'+v.toFixed(1)+' (estimated net '+formatSignedUsd(netAtLevel(pos,v,stop))+')');
    return window.confirm((stop?'Stop loss':'Take profit')+' · '+pos.quantityBtc+' BTC\n'+describe(old)+' → '+describe(price)
        +(stop && price===null?'\nThis removes stop protection.':''));
}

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
            hidden = false,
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
        const [pendingProposal, setPendingProposal] = useState<BracketAmendmentProposal | null>(null);
        const [staleNotice, setStaleNotice] = useState<string | null>(null);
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

        // Cancel pending proposal automatically if switching modes/sessions or original disappears
        useEffect(() => {
            cleanupWindowListenersRef.current?.();
            cleanupWindowListenersRef.current = null;
            latestDragRef.current = null;
            setDragState(null);
            setPendingProposal(null);
            onDraggingChange?.(false);
        }, [onDraggingChange, replayActive, replaySessionId]);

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
        }, [filteredPositions, filteredOrders, dragState, pendingProposal, overlayRevision, chartWidth, chartHeight, hidden, syncCoords]);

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

        const buildProposal = (target: DragTarget, finalPrice: number): BracketAmendmentProposal | null => {
            const fieldLabel =
                target.field === 'targetPrice'
                    ? 'Take Profit'
                    : target.field === 'stopPrice'
                      ? 'Stop Loss'
                      : 'Trigger Price';

            if (target.kind === 'POSITION') {
                const pos = openPositions.find((p) => p.id === target.id);
                if (!pos) return null;
                const oldPrice = target.field === 'targetPrice' ? pos.targetPrice : pos.stopPrice;
                if (oldPrice === null || !Number.isFinite(oldPrice)) return null;
                const estPnl = netAtLevel(pos,finalPrice,target.field==='stopPrice');
                const estPct = pos.entryPrice*pos.quantityBtc>0 ? 100*estPnl/(pos.entryPrice*pos.quantityBtc) : null;
                return {
                    kind: 'POSITION',
                    id: pos.id,
                    field: target.field,
                    fieldLabel,
                    side: pos.side,
                    quantityBtc: pos.quantityBtc,
                    oldPrice,
                    proposedPrice: finalPrice,
                    riskChange:'Previous estimated net '+formatSignedUsd(netAtLevel(pos,oldPrice,target.field==='stopPrice'))+' · Quantity stays fixed',
                    estimatedPnlUsd: estPnl,
                    estimatedPnlPct: estPct,
                    executionMode: pos.executionMode ?? 'LIVE_PAPER',
                };
            }

            const ord = workingOrders.find((o) => o.id === target.id);
            if (!ord) return null;
            const oldPrice =
                target.field === 'limitOrStopPrice'
                    ? ord.limitOrStopPrice
                    : target.field === 'targetPrice'
                      ? ord.targetPrice
                      : ord.stopPrice;
            if (oldPrice === null || !Number.isFinite(oldPrice)) return null;
            const refEntry =
                target.field === 'limitOrStopPrice' ? finalPrice : ord.limitOrStopPrice;
            const stop=target.field==='stopPrice'?finalPrice:ord.stopPrice;
            const tp=target.field==='targetPrice'?finalPrice:ord.targetPrice;
            const prior=estimateDraftEconomics(ord.limitOrStopPrice,ord.stopPrice ?? 0,ord.targetPrice,ord.side,ord.orderType,ord.quantityBtc);
            const next=estimateDraftEconomics(refEntry,stop ?? 0,tp,ord.side,ord.orderType,ord.quantityBtc);
            const estPnl=target.field==='targetPrice'?next.reward:stop===null?null:-next.loss;
            return {
                kind: 'ORDER',
                id: ord.id,
                field: target.field,
                fieldLabel,
                side: ord.side,
                quantityBtc: ord.quantityBtc,
                oldPrice,
                proposedPrice: finalPrice,
                estimatedPnlUsd: estPnl,
                riskChange:stop===null?'No protective stop':('Estimated stop loss $'+prior.loss.toFixed(2)+' → $'+next.loss.toFixed(2)+' · Quantity stays fixed'),
                estimatedPnlPct:null,
                executionMode: ord.executionMode ?? 'LIVE_PAPER',
            };
        };

        const handleConfirmProposal = () => {
            if (!pendingProposal) return;
            const state = usePropSimulatorStore.getState();
            const evalState = state.activeEvaluation;

            const dismiss=(reason:string)=>{setStaleNotice(reason);setPendingProposal(null);};
            if (pendingProposal.kind === 'POSITION') {
                const livePos =
                    evalState.status === 'ACTIVE'
                        ? evalState.openPositions.find((p) => p.id === pendingProposal.id)
                        : undefined;
                if (!livePos) {
                    const fill = [...evalState.fills]
                        .reverse()
                        .find((f) => f.positionId === pendingProposal.id && f.action !== 'OPEN');
                    setStaleNotice(
                        fill
                            ? `Original stop/target already executed (${fill.action} @ $${fill.fillPrice.toFixed(1)}). Amendment dismissed.`
                            : 'Position is no longer open. Amendment dismissed.',
                    );
                    setPendingProposal(null);
                    return;
                }
                const field=pendingProposal.field;
                if(field==='limitOrStopPrice' || livePos[field]!==pendingProposal.oldPrice || livePos.quantityBtc!==pendingProposal.quantityBtc)
                    return dismiss('Position changed. Review the new levels.');
                const direction=(livePos.side==='LONG'?1:-1)*(field==='stopPrice'?-1:1);
                if(!(pendingProposal.proposedPrice>0 && markPrice>0 && direction*(pendingProposal.proposedPrice-markPrice)>0))
                    return dismiss('Proposed level is on the wrong side of the current mark.');
                updatePositionBrackets(livePos.id, {
                    [pendingProposal.field]: pendingProposal.proposedPrice,
                });
                setPendingProposal(null);
                return;
            }

            const liveOrd =
                evalState.status === 'ACTIVE'
                    ? evalState.workingOrders.find((o) => o.id === pendingProposal.id)
                    : undefined;
            if (!liveOrd) {
                const fill = [...evalState.fills]
                    .reverse()
                    .find((f) => f.orderId === pendingProposal.id);
                setStaleNotice(
                    fill
                        ? `Working order already executed @ $${fill.fillPrice.toFixed(1)}. Amendment dismissed.`
                        : 'Working order is no longer active. Amendment dismissed.',
                );
                setPendingProposal(null);
                return;
            }
            if(liveOrd[pendingProposal.field]!==pendingProposal.oldPrice || liveOrd.quantityBtc!==pendingProposal.quantityBtc)
                return dismiss('Pending order changed. Review the new terms.');
            if(liveOrd.requestedRiskPct!==undefined){
                const amended={...liveOrd,[pendingProposal.field]:pendingProposal.proposedPrice};
                const without={...evalState,workingOrders:evalState.workingOrders.filter(o=>o.id!==liveOrd.id)};
                const price=amended.limitOrStopPrice;
                const stop=amended.stopPrice ?? 0;
                const estimate=estimateDraftEconomics(price,stop,amended.targetPrice,amended.side,amended.orderType,amended.quantityBtc);
                const size=computeAvailableRiskAndSize({evalState:without,markPrice,entryPrice:price,stopPrice:stop,
                    requestedRiskPct:amended.requestedRiskPct,side:amended.side,orderType:amended.orderType});
                const margin=draftMargin(without,markPrice,estimate.fill,amended.quantityBtc,amended.leverage ?? 5,estimate.entryFee);
                if(!margin.allowed || amended.quantityBtc>size.recommendedQuantityBtc || estimate.loss>(amended.originalBudgetUsd ?? 0)
                    || (estimate.reward!==null && estimate.reward<=0)
                    || (amended.orderType==='STOP' && (amended.side==='LONG'?price<=markPrice:price>=markPrice)))
                    return dismiss('Change exceeds the approved risk or margin, or invalidates the trigger or target. Review the draft.');
            }
            updateWorkingOrder(liveOrd.id, {
                [pendingProposal.field]: pendingProposal.proposedPrice,
            });
            setPendingProposal(null);
        };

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

            const handleMove = (moveEvent: PointerEvent) => {
                const cur = latestDragRef.current;
                if (!cur) return;
                const nextPrice = computePriceFromClientY(moveEvent.clientY);
                if (nextPrice === null) return;
                const updated = { ...cur, previewPrice: nextPrice };
                latestDragRef.current = updated;
                setDragState(updated);
            };

            const finish = (endEvent?: PointerEvent, cancelled = false) => {
                cleanupWindowListenersRef.current?.();
                cleanupWindowListenersRef.current = null;
                const cur = latestDragRef.current;
                latestDragRef.current = null;
                setDragState(null);
                onDraggingChange?.(false);
                if (cancelled || !cur) return;
                const finalPrice = endEvent
                    ? computePriceFromClientY(endEvent.clientY) ?? cur.previewPrice
                    : cur.previewPrice;
                const proposal = buildProposal(cur, finalPrice);
                if (proposal && Math.abs(proposal.proposedPrice - proposal.oldPrice) >= 0.1) {
                    setPendingProposal(proposal);
                }
            };

            const handleUp = (upEvent: PointerEvent) => finish(upEvent, false);
            const handleCancel = () => finish(undefined, true);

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
        if (hidden || plotWidth <= 0 || (filteredPositions.length === 0 && filteredOrders.length === 0 && !pendingProposal && !staleNotice)) {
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

                    const activeTp = pos.targetPrice;
                    const activeSl = pos.stopPrice;
                    const previewTp =
                        dragState?.kind === 'POSITION' &&
                        dragState.id === pos.id &&
                        dragState.field === 'targetPrice'
                            ? dragState.previewPrice
                            : pendingProposal?.kind === 'POSITION' &&
                                pendingProposal.id === pos.id &&
                                pendingProposal.field === 'targetPrice'
                              ? pendingProposal.proposedPrice
                              : null;
                    const previewSl =
                        dragState?.kind === 'POSITION' &&
                        dragState.id === pos.id &&
                        dragState.field === 'stopPrice'
                            ? dragState.previewPrice
                            : pendingProposal?.kind === 'POSITION' &&
                                pendingProposal.id === pos.id &&
                                pendingProposal.field === 'stopPrice'
                              ? pendingProposal.proposedPrice
                              : null;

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

                    const tpPnl = activeTp !== null ? netAtLevel(pos, activeTp, false) : 0;
                    const tpPct = pos.entryPrice * pos.quantityBtc > 0 ? 100 * tpPnl / (pos.entryPrice * pos.quantityBtc) : 0;
                    const slPnl = activeSl !== null ? netAtLevel(pos, activeSl, true) : 0;
                    const slPct = pos.entryPrice * pos.quantityBtc > 0 ? 100 * slPnl / (pos.entryPrice * pos.quantityBtc) : 0;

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
                                                confirmAttachment(pos,false,roundPrice(pos.entryPrice*(isLong ? 1.015 : 0.985))) && updatePositionBrackets(pos.id, {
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
                                                confirmAttachment(pos,true,roundPrice(pos.entryPrice*(isLong ? 0.992 : 1.008))) && updatePositionBrackets(pos.id, {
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
                                                if(confirmAttachment(pos,false,null)) updatePositionBrackets(pos.id, { targetPrice: null });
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
                                                if(confirmAttachment(pos,true,null)) updatePositionBrackets(pos.id, { stopPrice: null });
                                            }}
                                            className="rounded px-0.5 text-[#94A3B8] hover:text-white cursor-pointer"
                                            title="Clear Stop Loss"
                                        >
                                            ×
                                        </button>
                                    </div>
                                </div>
                            )}

                            {/* Live Preview Line during TP drag or pending confirmation */}
                            {previewTp !== null && (() => {
                                const pY = clampY(priceToY(previewTp));
                                const pPnl = netAtLevel(pos, previewTp, false);
                                return (
                                    <div
                                        data-sim-price={previewTp}
                                        data-testid="chart-sim-bracket-preview"
                                        data-preview-field="targetPrice"
                                        data-preview-price={previewTp}
                                        style={{ top: pY ?? -999, display: pY === null ? 'none' : undefined }}
                                        className="pointer-events-none absolute inset-x-0 z-30 -translate-y-1/2"
                                    >
                                        <div className="w-full border-t-2 border-dotted border-[#F0B90B]" />
                                        <div className="absolute right-3 top-1/2 flex -translate-y-1/2 items-center gap-1.5 rounded border border-[#F0B90B] bg-[#1D1605]/95 px-2 py-0.5 text-[#F0B90B] shadow-lg">
                                            <span className="font-bold">PREVIEW TP</span>
                                            <span className="font-mono font-semibold text-white">${formatPriceTag(previewTp)}</span>
                                            <span>{formatSignedUsd(pPnl)}</span>
                                        </div>
                                    </div>
                                );
                            })()}

                            {/* Live Preview Line during SL drag or pending confirmation */}
                            {previewSl !== null && (() => {
                                const pY = clampY(priceToY(previewSl));
                                const pPnl = netAtLevel(pos, previewSl, true);
                                return (
                                    <div
                                        data-sim-price={previewSl}
                                        data-testid="chart-sim-bracket-preview"
                                        data-preview-field="stopPrice"
                                        data-preview-price={previewSl}
                                        style={{ top: pY ?? -999, display: pY === null ? 'none' : undefined }}
                                        className="pointer-events-none absolute inset-x-0 z-30 -translate-y-1/2"
                                    >
                                        <div className="w-full border-t-2 border-dotted border-[#F0B90B]" />
                                        <div className="absolute right-3 top-1/2 flex -translate-y-1/2 items-center gap-1.5 rounded border border-[#F0B90B] bg-[#1D1605]/95 px-2 py-0.5 text-[#F0B90B] shadow-lg">
                                            <span className="font-bold">PREVIEW SL</span>
                                            <span className="font-mono font-semibold text-white">${formatPriceTag(previewSl)}</span>
                                            <span>{formatSignedUsd(pPnl)}</span>
                                        </div>
                                    </div>
                                );
                            })()}
                        </React.Fragment>
                    );
                })}

                {/* Working Limit / Stop Orders (with draggable trigger, TP, and SL) */}
                {filteredOrders.map((ord) => {
                    const activeTrigger = ord.limitOrStopPrice;
                    const activeOrdTp = ord.targetPrice;
                    const activeOrdSl = ord.stopPrice;
                    const ordPreviewPrice =
                        dragState?.kind === 'ORDER' && dragState.id === ord.id
                            ? dragState.previewPrice
                            : pendingProposal?.kind === 'ORDER' && pendingProposal.id === ord.id
                              ? pendingProposal.proposedPrice
                              : null;
                    const ordPreviewY = ordPreviewPrice !== null ? priceToY(ordPreviewPrice) : null;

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

                            {ordPreviewPrice !== null && (
                                <div
                                    data-sim-price={ordPreviewPrice}
                                    data-testid="chart-sim-bracket-preview"
                                    style={{
                                        top: ordPreviewY ?? -999,
                                        display: ordPreviewY === null ? 'none' : undefined,
                                    }}
                                    className="pointer-events-none absolute inset-x-0 z-30 -translate-y-1/2"
                                >
                                    <div className="w-full border-t-2 border-dotted border-[#F0B90B]" />
                                    <div className="absolute left-4 top-1/2 -translate-y-1/2 rounded border border-[#F0B90B] bg-[#1D1605]/95 px-1.5 py-0.5 text-[10px] font-bold text-[#F0B90B]">
                                        PREVIEW ${formatPriceTag(ordPreviewPrice)}
                                    </div>
                                </div>
                            )}
                        </React.Fragment>
                    );
                })}

                <BracketConfirmDialog
                    proposal={pendingProposal}
                    staleNotice={staleNotice}
                    onConfirm={handleConfirmProposal}
                    onCancel={() => {
                        setPendingProposal(null);
                        setStaleNotice(null);
                    }}
                />
            </div>
        );
    },
);

export default ChartSimulatorPositionsOverlay;
