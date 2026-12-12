'use client';

import type { OrderDraft } from './OrderDraftOverlay';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { RefreshCw, RotateCcw, Shield, Volume2, VolumeX, X } from 'lucide-react';
import {
    activeLossFloorUsd, draftMargin, estimateDraftEconomics,
    computeAvailableRiskAndSize,
    computeMarkEquityUsd,
    PROP_FIRM_PRESET_10K,
    type DriftConfirmationStatus,
    type OrderSubmissionReceipt,
    type SimulatorOrderType,
    type SimulatorSide,
} from '../../lib/simulator/prop-firm-engine';
import { formatValuationSourceBadge, type SimulatorValuationQuote } from '../../lib/simulator/valuation-quote';
import { playOrderConfirmationSound } from '../../lib/simulator/order-sound';
import { useUx21Store } from '../../lib/dashboard/ux21-store';
import { usePropSimulatorStore } from '../../lib/simulator/use-prop-simulator-store';
import type { DrawingObject } from './drawing-model';
import { isPositionType } from './drawing-model';

export interface SimulatorOrderTicketProps {
    onDraft?: (draft:OrderDraft|null)=>void;
    marketPrice: number;
    valuationQuote?: SimulatorValuationQuote;
    timeframe: string;
    selectedDrawing: DrawingObject | null;
    ruleVersion?: string;
    replayActive?: boolean;
    replayPaused?: boolean;
    replayCursorMs?: number;
    replaySessionId?: string;
    onOrderSubmitted?: (receipt: OrderSubmissionReceipt) => void;
    onClose?: () => void;
}

export default function SimulatorOrderTicket({
    onDraft,
    marketPrice,
    valuationQuote,
    timeframe,
    selectedDrawing,
    ruleVersion = 'AMT-GEX-SVAF-v1',
    replayActive = false,
    replayPaused = false,
    replayCursorMs,
    replaySessionId,
    onOrderSubmitted,
    onClose,
}: SimulatorOrderTicketProps) {
    const activeEval = usePropSimulatorStore((s) => s.activeEvaluation);
    const lastError = usePropSimulatorStore((s) => s.lastError);
    const placeOrder = usePropSimulatorStore((s) => s.placeOrder);
    const startNewEvaluation = usePropSimulatorStore((s) => s.startNewEvaluation);
    const clearError = usePropSimulatorStore((s) => s.clearError);
    const orderSoundEnabled = useUx21Store((s) => s.orderSoundEnabled);
    const setOrderSoundEnabled = useUx21Store((s) => s.setOrderSoundEnabled);

    const [side, setSide] = useState<SimulatorSide>('LONG');
    const [orderType, setOrderType] = useState<SimulatorOrderType>('MARKET');
    const riskKey = 'beatcoin.sim.risk.' + activeEval.evaluationId;
    const [leverage,setLeverage] = useState(5);
    const [riskPct,setRiskPct] = useState(0);
    useEffect(()=>{
        try { setRiskPct(Number(localStorage.getItem(riskKey)) || 0); }
        catch { setRiskPct(0); }
    },[riskKey]);
    const [triggerPrice, setTriggerPrice] = useState<string>('');
    const [stopPrice, setStopPrice] = useState<string>('');
    const [targetPrice, setTargetPrice] = useState<string>('');
    const [draftTimeframe] = useState(timeframe);
    const submitted = useRef(false);
    const [placed,setPlaced] = useState(false);
    const [bracketOnChart, setBracketOnChart] = useState<boolean>(true);
    const [queuePausedReplayMarket, setQueuePausedReplayMarket] = useState<boolean>(true);
    const [amtEventTag, setAmtEventTag] = useState<string>('MANUAL');
    const [levelSourceTag, setLevelSourceTag] = useState<string>('NONE');
    const [driftConfirmationTag, setDriftConfirmationTag] = useState<DriftConfirmationStatus>('NONE');

    const bracketRatios = useMemo(() => {
        if (draftTimeframe === '1m') return { sl: 0.0025, tp: 0.005 };
        if (draftTimeframe === '5m') return { sl: 0.004, tp: 0.008 };
        if (draftTimeframe === '15m') return { sl: 0.006, tp: 0.012 };
        if (draftTimeframe === '4H' || draftTimeframe === '1D') return { sl: 0.015, tp: 0.03 };
        return { sl: 0.009, tp: 0.018 }; // 1H
    }, [draftTimeframe]);

    const effectiveEntry =
        orderType === 'MARKET'
            ? marketPrice
            : Number(triggerPrice) > 0
              ? Number(triggerPrice)
              : marketPrice;
    const defaultStop =
        Math.round((side === 'LONG' ? effectiveEntry * (1 - bracketRatios.sl) : effectiveEntry * (1 + bracketRatios.sl)) * 10) / 10;
    const defaultTarget =
        Math.round((side === 'LONG' ? effectiveEntry * (1 + bracketRatios.tp) : effectiveEntry * (1 - bracketRatios.tp)) * 10) / 10;
    // Freeze suggested levels once per side and entry reference. Live market ticks
    // update quantity without moving the chosen invalidation.
    const [seed,setSeed]=useState<{side:SimulatorSide,kind:SimulatorOrderType,entry:string,stop:number,target:number}|null>(null);
    const sameSeed=seed && seed.side===side && seed.kind===orderType && seed.entry===triggerPrice;
    useEffect(()=>{
        if(!sameSeed && effectiveEntry>0) setSeed({side,kind:orderType,entry:triggerPrice,stop:defaultStop,target:defaultTarget});
    },[sameSeed,effectiveEntry,side,orderType,triggerPrice,defaultStop,defaultTarget]);
    const suggestedStop=sameSeed ? seed.stop : defaultStop;
    const suggestedTarget=sameSeed ? seed.target : defaultTarget;
    const effectiveStop = Number(stopPrice) > 0 ? Number(stopPrice) : suggestedStop;
    const effectiveTarget =
        Number(targetPrice) > 0
            ? Number(targetPrice)
            : bracketOnChart
              ? suggestedTarget
              : null;
    const submittedStop =
        Number(stopPrice) > 0
            ? Number(stopPrice)
            : bracketOnChart
              ? suggestedStop
              : null;

    const sizing = useMemo(
        () =>
            computeAvailableRiskAndSize({
                evalState: activeEval,
                markPrice: marketPrice,
                entryPrice: effectiveEntry,
                stopPrice: effectiveStop,
                requestedRiskPct: riskPct, side, orderType,
            }),
        [activeEval, effectiveEntry, effectiveStop, marketPrice, riskPct, side, orderType],
    );

    const equity = computeMarkEquityUsd(activeEval, marketPrice);
    const floor = activeLossFloorUsd(activeEval);
    const targetProgressPct = Math.max(
        0,
        Math.min(100, ((equity - PROP_FIRM_PRESET_10K.startingBalanceUsd) / (PROP_FIRM_PRESET_10K.profitTargetUsd - PROP_FIRM_PRESET_10K.startingBalanceUsd)) * 100),
    );
    const qtyToSubmit = sizing.recommendedQuantityBtc;

    const lastAutoDrawingIdRef = useRef<string | null>(null);
    useEffect(() => {
        if (!selectedDrawing || !isPositionType(selectedDrawing.type) || !selectedDrawing.position) return;
        if (lastAutoDrawingIdRef.current === selectedDrawing.id) return;
        lastAutoDrawingIdRef.current = selectedDrawing.id;
        setSide(selectedDrawing.type === 'long-position' ? 'LONG' : 'SHORT');
        setOrderType('LIMIT');
        setTriggerPrice(selectedDrawing.position.entry.toFixed(1));
        setStopPrice(selectedDrawing.position.stop.toFixed(1));
        setTargetPrice(selectedDrawing.position.target.toFixed(1));

        clearError();
    }, [clearError, selectedDrawing]);

    const handleLoadFromDrawing = () => {
        if (!selectedDrawing || !isPositionType(selectedDrawing.type) || !selectedDrawing.position) return;
        setSide(selectedDrawing.type === 'long-position' ? 'LONG' : 'SHORT');
        setOrderType('LIMIT');
        setTriggerPrice(selectedDrawing.position.entry.toFixed(1));
        setStopPrice(selectedDrawing.position.stop.toFixed(1));
        setTargetPrice(selectedDrawing.position.target.toFixed(1));

        clearError();
    };

    const trigger = Number(triggerPrice);
    const triggerInvalid = orderType !== 'MARKET' && (!(trigger > 0) ||
        (orderType === 'STOP' && (side === 'LONG' ? trigger <= marketPrice : trigger >= marketPrice)));
    const estimate = estimateDraftEconomics(effectiveEntry,effectiveStop,effectiveTarget,side,orderType,qtyToSubmit);
    const margin = draftMargin(activeEval,marketPrice,estimate.fill,qtyToSubmit,leverage,estimate.entryFee);
    const problem = placed ? 'Submitted. Close and reopen for another draft.'
        : !replayActive && valuationQuote?.stale ? 'Waiting for a fresh quote.'
        : !(riskPct>0 && riskPct<=3) ? 'Set risk above zero and up to 3% of equity.'
        : triggerInvalid ? 'Set a valid entry or stop trigger.'
        : !submittedStop || (stopPrice !== '' && !(Number(stopPrice)>0)) ? 'Set a protective stop.'
        : effectiveTarget !== null && (side === 'LONG' ? effectiveTarget <= effectiveEntry : effectiveTarget >= effectiveEntry)
            ? 'Move the target to the profit side.'
        : !margin.allowed ? 'Insufficient margin or invalid leverage. Reduce risk or review simulated leverage.'
        : qtyToSubmit && estimate.reward !== null && !(estimate.reward>0) ? 'Target must cover estimated costs.'
        : !qtyToSubmit ? 'Check stop direction, risk percentage and remaining loss allowance.' : '';
    useEffect(() => {
        onDraft?.(placed ? null : {
            Entry:effectiveEntry, Stop:submittedStop ?? 0, Target:effectiveTarget ?? 0,
            market:orderType==='MARKET', quantity:problem ? 0 : qtyToSubmit,
            move:(key,value)=> {
                if(key==='Entry') setTriggerPrice(value);
                if(key==='Stop') setStopPrice(value);
                if(key==='Target') setTargetPrice(value);
            }
        });
    },[onDraft,placed,effectiveEntry,submittedStop,effectiveTarget,orderType,problem,qtyToSubmit]);
    useEffect(()=>()=>onDraft?.(null),[onDraft]);

    const terms=JSON.stringify([activeEval.evaluationId,side,orderType,triggerPrice,submittedStop,effectiveTarget,riskPct,leverage,replaySessionId,replayActive]);
    const [review,setReview]=useState<{terms:string,entry:number,qty:number,loss:number}|null>(null);
    const reviewed=review && review.terms===terms && Math.abs(estimate.fill-review.entry)<=review.entry*0.0001
        && Math.abs(qtyToSubmit-review.qty)<=review.qty*0.01 && sizing.plannedLossUsd<=review.loss;
    const handleSubmit = (e: React.FormEvent) => {
        e.preventDefault();
        if (marketPrice <= 0 || problem || submitted.current) return;
        if(!reviewed){
            setReview({terms,entry:estimate.fill,qty:qtyToSubmit,loss:sizing.plannedLossUsd});
            return;
        }
        setReview(null);
        submitted.current=true;
        const receipt = placeOrder({
            orderType,
            side,
            quantityBtc: qtyToSubmit,
            marketPrice,
            limitOrStopPrice: orderType === 'MARKET' ? undefined : effectiveEntry,
            stopPrice: submittedStop,
            targetPrice: effectiveTarget,
            plannedRiskUsd: sizing.plannedLossUsd, requestedRiskPct:riskPct, leverage,
            timeframe,
            executionMode: replayActive ? 'REPLAY' : 'LIVE_PAPER',
            sessionId: replayActive ? (replaySessionId ?? 'replay-default') : 'live-paper',
            timestampMs: replayActive && replayCursorMs !== undefined ? replayCursorMs : Date.now(),
            replayPaused: replayActive && replayPaused,
            queueUntilNextTick:
                replayActive && replayPaused && orderType === 'MARKET' ? queuePausedReplayMarket : false,
            amtContext: {
                amtEventType: amtEventTag,
                levelSource: levelSourceTag,
                levelLabel: levelSourceTag === 'NONE' ? 'Manual Order' : levelSourceTag,
                ruleVersion: amtEventTag === 'MANUAL' ? 'manual' : ruleVersion,
                timeframe,
                driftConfirmation: driftConfirmationTag,
            },
        });
        if (orderSoundEnabled && receipt.status !== 'REJECTED') {
            playOrderConfirmationSound();
        }
        submitted.current=receipt.status!=='REJECTED';
        setPlaced(submitted.current);
        onOrderSubmitted?.(receipt);
    };

    const isLocked = activeEval.status !== 'ACTIVE';

    return (
        <aside
            data-testid="simulator-order-ticket"
            className="flex h-full w-full flex-col bg-[var(--bg-surface)] text-[var(--text-primary)]"
        >
            <div className="flex h-10 shrink-0 items-center justify-between border-b border-[var(--border-subtle)] px-3">
                <div className="flex items-center gap-2">
                    <Shield className="h-4 w-4 text-[var(--gold)]" />
                    <span className="text-[13px] font-semibold">Prop Simulator Ticket</span>
                    <span className="rounded bg-[var(--bg-elevated)] px-1.5 py-0.5 text-[11px] font-semibold text-[var(--gold)] tabular-nums">
                        #E{activeEval.evaluationNumber}
                    </span>
                </div>
                <div className="flex items-center gap-1">
                    <button
                        type="button"
                        data-testid="sim-order-sound-toggle"
                        aria-label="Order confirmation sound"
                        aria-pressed={orderSoundEnabled}
                        onClick={() => setOrderSoundEnabled(!orderSoundEnabled)}
                        className="rounded p-1 text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
                        title={orderSoundEnabled ? 'Order confirmation chime ON' : 'Order confirmation chime muted'}
                    >
                        {orderSoundEnabled ? <Volume2 className="h-3.5 w-3.5 text-[var(--gold)]" /> : <VolumeX className="h-3.5 w-3.5" />}
                    </button>
                    {onClose && (
                        <button
                            type="button"
                            onClick={onClose}
                            aria-label="Close Order Ticket"
                            className="rounded p-1 text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
                        >
                            <X className="h-4 w-4" />
                        </button>
                    )}
                </div>
            </div>

            <div className="flex-1 overflow-y-auto p-3 space-y-3 font-sans text-[13px] tabular-nums">
                {/* Account Status & Valuation Provenance */}
                <div className="rounded border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-2.5 space-y-2">
                    <div className="flex items-center justify-between gap-2">
                        <span
                            data-testid="sim-ticket-mode-badge"
                            className={`rounded px-1.5 py-0.5 text-[11px] font-semibold ${
                                replayActive
                                    ? 'bg-amber-500/20 text-amber-300 border border-amber-500/40'
                                    : 'bg-sky-500/15 text-sky-300 border border-sky-500/30'
                            }`}
                        >
                            {replayActive
                                ? replayPaused
                                    ? queuePausedReplayMarket && orderType === 'MARKET'
                                        ? 'REPLAY · PAUSED (QUEUE)'
                                        : 'REPLAY · INSTANT AT CURSOR'
                                    : 'REPLAY ACTIVE'
                                : 'LIVE PAPER'}
                        </span>
                        <span className="text-[11px] text-[var(--text-secondary)]">
                            $10K Eval #{activeEval.evaluationNumber}
                        </span>
                    </div>
                    {valuationQuote && (
                        <div
                            data-testid="sim-ticket-valuation-source"
                            className="flex items-center justify-between gap-1 text-[10.5px] text-[var(--text-secondary)]"
                        >
                            <span className="truncate">
                                Mark: <b className="text-[var(--text-primary)]">${valuationQuote.price.toFixed(1)}</b> · {formatValuationSourceBadge(valuationQuote)}
                            </span>
                            <span className="shrink-0 font-mono">
                                {valuationQuote.stale ? (
                                    <span className="rounded bg-amber-500/20 px-1 text-amber-300 font-semibold">STALE</span>
                                ) : (
                                    `${new Date(valuationQuote.timestampMs).toISOString().slice(11, 19)}Z`
                                )}
                            </span>
                        </div>
                    )}
                    <div className="flex items-center justify-between">
                        <span className="text-[12px] text-[var(--text-secondary)]">Account Equity</span>
                        <span className="text-sm font-bold">${equity.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span>
                    </div>
                    <div className="h-1.5 w-full overflow-hidden rounded-full bg-[var(--bg-elevated)]">
                        <div
                            className="h-full transition-all"
                            style={{
                                width: `${targetProgressPct}%`,
                                background: activeEval.status.startsWith('FAILED') ? '#F6465D' : '#0ECB81',
                            }}
                        />
                    </div>
                    <div className="grid grid-cols-2 gap-1.5 text-[11px]">
                        <div className="flex justify-between">
                            <span className="text-[var(--text-secondary)]">Daily Floor (3%)</span>
                            <span>${activeEval.dailyLossFloorUsd.toLocaleString(undefined, { minimumFractionDigits: 2 })}</span>
                        </div>
                        <div className="flex justify-between">
                            <span className="text-[var(--text-secondary)]">Max Floor (5%)</span>
                            <span>${activeEval.staticLossFloorUsd.toLocaleString()}</span>
                        </div>
                        <div className="flex justify-between">
                            <span className="text-[var(--text-secondary)]">Target (12%)</span>
                            <span className="text-[var(--bull)]">${activeEval.profitTargetUsd.toLocaleString()}</span>
                        </div>
                        <div className="flex justify-between">
                            <span className="text-[var(--text-secondary)]">Buffer Left</span>
                            <span className="text-[var(--gold)]">${Math.max(0, equity - floor).toFixed(2)}</span>
                        </div>
                    </div>
                </div>

                {isLocked && (
                    <div className="rounded border border-[var(--gold)]/40 bg-[var(--gold-soft)] p-2.5 space-y-2">
                        <div className="text-[12px] font-semibold">
                            Evaluation {activeEval.status.replace(/_/g, ' ')}
                        </div>
                        {activeEval.breachReason && <div className="text-[11px]">{activeEval.breachReason}</div>}
                        <button
                            type="button"
                            data-testid="start-new-evaluation-btn"
                            onClick={startNewEvaluation}
                            className="flex h-8 w-full items-center justify-center gap-1.5 rounded bg-[var(--gold)] text-[12px] font-semibold text-[#0B0E11] hover:opacity-90"
                        >
                            <RotateCcw className="h-3.5 w-3.5" />
                            Start Fresh $10,000 Evaluation
                        </button>
                    </div>
                )}

                {/* Manual Load from Chart Position Drawing */}
                {selectedDrawing && isPositionType(selectedDrawing.type) && selectedDrawing.position && (
                    <button
                        type="button"
                        onClick={handleLoadFromDrawing}
                        className="flex h-8 w-full items-center justify-center gap-1.5 rounded border border-[var(--border-strong)] bg-[var(--bg-elevated)] text-[12px] font-medium hover:bg-[var(--bg-hover)]"
                    >
                        <RefreshCw className="h-3.5 w-3.5 text-[var(--gold)]" />
                        Load Levels From Selected Position Drawing
                    </button>
                )}

                <form onKeyDown={e=>{if(e.key==='Enter' && e.target instanceof HTMLInputElement) e.preventDefault();}} onSubmit={handleSubmit} className="space-y-2.5">
                    {/* Side Switcher */}
                    <div className="grid grid-cols-2 gap-1 rounded border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-0.5">
                        <button
                            type="button"
                            onClick={() => { if(side!=='LONG'){ setSide('LONG'); setStopPrice(''); setTargetPrice(''); } }}
                            className={`h-8 rounded text-[13px] font-semibold transition-colors ${
                                side === 'LONG' ? 'bg-[var(--bull)] text-[#0B0E11]' : 'text-[var(--text-secondary)]'
                            }`}
                        >
                            Long / Buy
                        </button>
                        <button
                            type="button"
                            onClick={() => { if(side!=='SHORT'){ setSide('SHORT'); setStopPrice(''); setTargetPrice(''); } }}
                            className={`h-8 rounded text-[13px] font-semibold transition-colors ${
                                side === 'SHORT' ? 'bg-[var(--bear)] text-white' : 'text-[var(--text-secondary)]'
                            }`}
                        >
                            Short / Sell
                        </button>
                    </div>

                    {/* Order Type Tabs */}
                    <div className="grid grid-cols-3 gap-1">
                        {(['MARKET', 'LIMIT', 'STOP'] as const).map((t) => (
                            <button
                                key={t}
                                type="button"
                                onClick={() => setOrderType(t)}
                                className={`h-7 rounded border text-[12px] font-medium ${
                                    orderType === t
                                        ? 'border-[var(--gold)] bg-[var(--gold-soft)] text-[var(--gold)]'
                                        : 'border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-[var(--text-secondary)]'
                                }`}
                            >
                                {t}
                            </button>
                        ))}
                    </div>

                    {orderType !== 'MARKET' && (
                        <label className="block">
                            <span className="text-[11px] text-[var(--text-secondary)]">
                                {orderType === 'LIMIT' ? 'Limit Price ($)' : 'Stop Trigger ($)'}
                            </span>
                            <input
                                type="number"
                                step="0.1"
                                value={triggerPrice}
                                placeholder={marketPrice.toFixed(1)}
                                onChange={(e) => setTriggerPrice(e.target.value)}
                                className="mt-1 h-8 w-full rounded border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-2 text-xs"
                            />
                        </label>
                    )}

                    <div className="grid grid-cols-2 gap-2">
                        <label className="block">
                            <span className="text-[11px] text-[var(--text-secondary)]">Risk % of equity</span>
                            <input
                                type="number"
                                min="0.1"
                                max="3"
                                step="any"
                                value={riskPct || ''}
                                placeholder="Set risk once"
                                onChange={(e) => {
                                    const value=Number(e.target.value);
                                    setRiskPct(value);
                                    try { localStorage.setItem(riskKey,String(value)); } catch { /* session only */ }
                                }}
                                className="mt-1 h-8 w-full rounded border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-2 text-xs"
                            />
                        </label>
                        <label className="block">
                            <span className="text-[11px] text-[var(--text-secondary)]">Auto qty (BTC)</span>
                            <input
                                type="number"
                                data-testid="sim-qty-input"
                                readOnly
                                value={problem ? 0 : qtyToSubmit}
                                className="mt-1 h-8 w-full rounded border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-2 text-xs"
                            />
                        </label>
                    </div>

                    <div className="grid grid-cols-2 gap-2">
                        <label className="block">
                            <span className="text-[11px] text-[var(--text-secondary)]">Stop Loss ($)</span>
                            <input
                                type="number"
                                data-testid="sim-sl-input"
                                step="0.1"
                                value={stopPrice}
                                placeholder={suggestedStop.toFixed(1)}
                                onChange={(e) => setStopPrice(e.target.value)}
                                className="mt-1 h-8 w-full rounded border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-2 text-xs"
                            />
                        </label>
                        <label className="block">
                            <span className="text-[11px] text-[var(--text-secondary)]">Take Profit ($)</span>
                            <input
                                type="number"
                                data-testid="sim-tp-input"
                                step="0.1"
                                value={targetPrice}
                                placeholder={bracketOnChart ? suggestedTarget.toFixed(1) : 'Optional'}
                                onChange={(e) => setTargetPrice(e.target.value)}
                                className="mt-1 h-8 w-full rounded border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-2 text-xs"
                            />
                        </label>
                    </div>

                    <label className="flex items-center justify-between rounded border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-2.5 py-1.5 text-[11px] cursor-pointer">
                        <span className="text-[var(--text-secondary)]">Attach draggable TP &amp; SL brackets on chart</span>
                        <input
                            type="checkbox"
                            data-testid="sim-attach-brackets-toggle"
                            checked={bracketOnChart}
                            onChange={(e) => setBracketOnChart(e.target.checked)}
                            className="accent-[var(--gold)]"
                        />
                    </label>

                    {replayActive && replayPaused && orderType === 'MARKET' && (
                        <label className="flex items-center justify-between rounded border border-amber-500/35 bg-amber-500/10 px-2.5 py-1.5 text-[11px] cursor-pointer">
                            <span className="text-amber-200">Queue for next replay event (when paused)</span>
                            <input
                                type="checkbox"
                                data-testid="sim-queue-paused-replay-toggle"
                                checked={queuePausedReplayMarket}
                                onChange={(e) => setQueuePausedReplayMarket(e.target.checked)}
                                className="accent-[var(--gold)]"
                            />
                        </label>
                    )}

                    <div className="grid grid-cols-2 gap-2">
                        <label className="block">
                            <span className="text-[11px] text-[var(--text-secondary)]">AMT Setup Tag</span>
                            <select
                                value={amtEventTag}
                                onChange={(e) => setAmtEventTag(e.target.value)}
                                className="mt-1 h-8 w-full rounded border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-1.5 text-[11px]"
                            >
                                <option value="MANUAL">Manual</option>
                                <option value="CANDIDATE_SELL_ABSORPTION">Sell Absorption</option>
                                <option value="CANDIDATE_BUY_ABSORPTION">Buy Absorption</option>
                                <option value="REJECTION">Rejection</option>
                                <option value="ACCEPTANCE_CONTINUATION">Acceptance</option>
                                <option value="PULLBACK_RETEST">Pullback Retest</option>
                            </select>
                        </label>
                        <label className="block">
                            <span className="text-[11px] text-[var(--text-secondary)]">Level Tag</span>
                            <select
                                value={levelSourceTag}
                                onChange={(e) => setLevelSourceTag(e.target.value)}
                                className="mt-1 h-8 w-full rounded border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-1.5 text-[11px]"
                            >
                                <option value="NONE">None</option>
                                <option value="HVN">HVN</option>
                                <option value="POC">POC</option>
                                <option value="VAH">VAH</option>
                                <option value="VAL">VAL</option>
                                <option value="AVWAP">AVWAP</option>
                                <option value="USER">User Level</option>
                            </select>
                        </label>
                    </div>

                    <label className="block">
                        <span className="text-[11px] text-[var(--text-secondary)]">15m Net Drift Confirmation Tag</span>
                        <select
                            data-testid="sim-drift-confirmation-select"
                            value={driftConfirmationTag}
                            onChange={(e) => setDriftConfirmationTag(e.target.value as DriftConfirmationStatus)}
                            className="mt-1 h-8 w-full rounded border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-1.5 text-[11px]"
                        >
                            <option value="NONE">Untagged / Standalone</option>
                            <option value="ALIGNED">Drift Aligned (15m Options Flow Confirms)</option>
                            <option value="DISAGREES">Drift Disagrees (Counter-Flow / Divergence)</option>
                            <option value="UNAVAILABLE">Options Flow Unavailable</option>
                        </select>
                    </label>

                    <div className="rounded border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-2 text-[11px] text-[var(--text-secondary)]">
                        <div className="flex justify-between text-[var(--text-primary)]">
                            <span>Allowed Risk:</span>
                            <span>${sizing.effectiveRiskUsd.toFixed(2)}{sizing.cappedByFloor ? ' (floor capped)' : ''}</span>
                        </div>
                        <div className="mt-1 text-[10.5px] leading-snug">
                            {PROP_FIRM_PRESET_10K.executionModel.summary}
                        </div>
                    </div>

                    {activeEval.riskCancellations?.slice(-1).map(item=>(
                        <div key={item.orderId} role="status" className="text-xs text-amber-300">
                            Last simulated cancellation · {item.orderId} · {new Date(item.timestampMs).toISOString()} · {item.reason}
                        </div>
                    ))}
                    {lastError && (
                        <div className="rounded border border-[var(--bear)]/40 bg-[var(--bear-soft)] px-2 py-1.5 text-[11px] text-[var(--bear)]">
                            {lastError}
                        </div>
                    )}

                    <label className="flex items-center justify-between text-xs">
                        Simulated leverage
                        <input aria-label="Simulated leverage" type="number" min={1} max={100} step={1}
                            className="w-20 rounded bg-transparent border px-2 py-1" value={leverage || ''}
                            onChange={e=>setLeverage(Number(e.target.value))}/>
                    </label>
                    <dl className="grid grid-cols-2 gap-y-1 rounded bg-black/15 p-3 text-xs tabular-nums">
                        <dt>Estimated fill</dt><dd>${estimate.fill.toFixed(2)}</dd>
                        <dt>Notional</dt><dd>${(qtyToSubmit*estimate.fill).toFixed(2)}</dd>
                        <dt>Initial margin</dt><dd>{Number.isFinite(margin.required) ? '$'+margin.required.toFixed(2) : 'Unavailable'}</dd>
                        <dt>Free margin</dt><dd>${margin.free.toFixed(2)}</dd>
                        <dt>Reserved risk</dt><dd>{Number.isFinite(sizing.reservedRiskUsd) ? '$'+sizing.reservedRiskUsd.toFixed(2) : 'Unprotected exposure'}</dd>
                        <dt>Costs at stop</dt><dd>${estimate.stopCosts.toFixed(2)}</dd>
                        <dt>Planned loss</dt><dd>${sizing.plannedLossUsd.toFixed(2)}</dd>
                        <dt>Net reward</dt><dd>{estimate.reward===null ? 'No target' : '$'+estimate.reward.toFixed(2)}</dd>
                        <dt>Reward / risk</dt><dd>{estimate.ratio===null ? 'Unavailable' : estimate.ratio.toFixed(2)+'R'}</dd>
                    </dl>
                    <p role="status" className="text-xs">{problem || 'Simulated fees and slippage included. Gaps may increase loss.'}</p>
                    <button
                        type="submit"
                        data-testid="submit-sim-order-btn"
                        disabled={isLocked || !!problem}
                        className={`h-9 w-full rounded text-[13px] font-semibold transition-colors disabled:opacity-45 ${
                            side === 'LONG' ? 'bg-[var(--bull)] text-[#0B0E11]' : 'bg-[var(--bear)] text-white'
                        }`}
                    >
                        {reviewed ? 'Place' : review ? 'Review changed' : 'Review'} {side === 'LONG' ? 'Long' : 'Short'} · Simulated ({orderType})
                    </button>
                </form>
            </div>
        </aside>
    );
}
