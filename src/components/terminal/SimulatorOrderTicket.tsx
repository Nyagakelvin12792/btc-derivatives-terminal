'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { RefreshCw, RotateCcw, Shield, Volume2, VolumeX, X } from 'lucide-react';
import {
    activeLossFloorUsd,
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
    const [riskPct, setRiskPct] = useState<number>(PROP_FIRM_PRESET_10K.defaultRiskPct);
    const [triggerPrice, setTriggerPrice] = useState<string>('');
    const [stopPrice, setStopPrice] = useState<string>('');
    const [targetPrice, setTargetPrice] = useState<string>('');
    const [customQty, setCustomQty] = useState<string>('');
    const [bracketOnChart, setBracketOnChart] = useState<boolean>(true);
    const [queuePausedReplayMarket, setQueuePausedReplayMarket] = useState<boolean>(true);
    const [amtEventTag, setAmtEventTag] = useState<string>('MANUAL');
    const [levelSourceTag, setLevelSourceTag] = useState<string>('NONE');
    const [driftConfirmationTag, setDriftConfirmationTag] = useState<DriftConfirmationStatus>('NONE');

    const bracketRatios = useMemo(() => {
        if (timeframe === '1m') return { sl: 0.0025, tp: 0.005 };
        if (timeframe === '5m') return { sl: 0.004, tp: 0.008 };
        if (timeframe === '15m') return { sl: 0.006, tp: 0.012 };
        if (timeframe === '4H' || timeframe === '1D') return { sl: 0.015, tp: 0.03 };
        return { sl: 0.009, tp: 0.018 }; // 1H
    }, [timeframe]);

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
    const effectiveStop = Number(stopPrice) > 0 ? Number(stopPrice) : defaultStop;
    const effectiveTarget =
        Number(targetPrice) > 0
            ? Number(targetPrice)
            : bracketOnChart
              ? defaultTarget
              : null;
    const submittedStop =
        Number(stopPrice) > 0
            ? Number(stopPrice)
            : bracketOnChart
              ? defaultStop
              : null;

    const sizing = useMemo(
        () =>
            computeAvailableRiskAndSize({
                evalState: activeEval,
                markPrice: marketPrice,
                entryPrice: effectiveEntry,
                stopPrice: effectiveStop,
                requestedRiskPct: riskPct,
            }),
        [activeEval, effectiveEntry, effectiveStop, marketPrice, riskPct],
    );

    const equity = computeMarkEquityUsd(activeEval, marketPrice);
    const floor = activeLossFloorUsd(activeEval);
    const targetProgressPct = Math.max(
        0,
        Math.min(100, ((equity - PROP_FIRM_PRESET_10K.startingBalanceUsd) / (PROP_FIRM_PRESET_10K.profitTargetUsd - PROP_FIRM_PRESET_10K.startingBalanceUsd)) * 100),
    );
    const qtyToSubmit = Number(customQty) > 0 ? Number(customQty) : sizing.recommendedQuantityBtc;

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
        setCustomQty('');
        clearError();
    }, [clearError, selectedDrawing]);

    const handleLoadFromDrawing = () => {
        if (!selectedDrawing || !isPositionType(selectedDrawing.type) || !selectedDrawing.position) return;
        setSide(selectedDrawing.type === 'long-position' ? 'LONG' : 'SHORT');
        setOrderType('LIMIT');
        setTriggerPrice(selectedDrawing.position.entry.toFixed(1));
        setStopPrice(selectedDrawing.position.stop.toFixed(1));
        setTargetPrice(selectedDrawing.position.target.toFixed(1));
        setCustomQty('');
        clearError();
    };

    const handleSubmit = (e: React.FormEvent) => {
        e.preventDefault();
        if (marketPrice <= 0) return;
        const receipt = placeOrder({
            orderType,
            side,
            quantityBtc: qtyToSubmit,
            marketPrice,
            limitOrStopPrice: orderType === 'MARKET' ? undefined : effectiveEntry,
            stopPrice: submittedStop,
            targetPrice: effectiveTarget,
            plannedRiskUsd: sizing.effectiveRiskUsd,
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

                <form onSubmit={handleSubmit} className="space-y-2.5">
                    {/* Side Switcher */}
                    <div className="grid grid-cols-2 gap-1 rounded border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-0.5">
                        <button
                            type="button"
                            onClick={() => setSide('LONG')}
                            className={`h-8 rounded text-[13px] font-semibold transition-colors ${
                                side === 'LONG' ? 'bg-[var(--bull)] text-[#0B0E11]' : 'text-[var(--text-secondary)]'
                            }`}
                        >
                            Long / Buy
                        </button>
                        <button
                            type="button"
                            onClick={() => setSide('SHORT')}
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
                            <span className="text-[11px] text-[var(--text-secondary)]">Risk % (Capped)</span>
                            <input
                                type="number"
                                min="0.1"
                                max="3"
                                step="any"
                                value={riskPct}
                                onChange={(e) => setRiskPct(Number(e.target.value) || 1)}
                                className="mt-1 h-8 w-full rounded border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-2 text-xs"
                            />
                        </label>
                        <label className="block">
                            <span className="text-[11px] text-[var(--text-secondary)]">Qty (BTC)</span>
                            <input
                                type="number"
                                data-testid="sim-qty-input"
                                min="0.001"
                                step="0.001"
                                value={customQty}
                                placeholder={String(sizing.recommendedQuantityBtc)}
                                onChange={(e) => setCustomQty(e.target.value)}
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
                                placeholder={defaultStop.toFixed(1)}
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
                                placeholder={bracketOnChart ? defaultTarget.toFixed(1) : 'Optional'}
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

                    {lastError && (
                        <div className="rounded border border-[var(--bear)]/40 bg-[var(--bear-soft)] px-2 py-1.5 text-[11px] text-[var(--bear)]">
                            {lastError}
                        </div>
                    )}

                    <button
                        type="submit"
                        data-testid="submit-sim-order-btn"
                        disabled={isLocked || qtyToSubmit <= 0}
                        className={`h-9 w-full rounded text-[13px] font-semibold transition-colors disabled:opacity-45 ${
                            side === 'LONG' ? 'bg-[var(--bull)] text-[#0B0E11]' : 'bg-[var(--bear)] text-white'
                        }`}
                    >
                        Place Simulated {side} ({orderType})
                    </button>
                </form>
            </div>
        </aside>
    );
}
