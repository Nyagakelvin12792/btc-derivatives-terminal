'use client';

import React, { useMemo, useRef, useState } from 'react';
import { ChevronDown, ChevronUp } from 'lucide-react';
import {
    computeUnrealizedPnlUsd,
    type DriftConfirmationStatus,
    type SimulatorExecutionMode,
} from '../../lib/simulator/prop-firm-engine';
import { formatValuationSourceBadge, type SimulatorValuationQuote } from '../../lib/simulator/valuation-quote';
import { collectAllJournalEntries, filterJournalEntries } from '../../lib/simulator/simulator-analytics';
import { usePropSimulatorStore } from '../../lib/simulator/use-prop-simulator-store';

export type TradingBottomTab = 'POSITIONS' | 'ORDERS' | 'FILLS' | 'HISTORY' | 'JOURNAL';

export interface TradingBottomDrawerProps {
    marketPrice: number;
    valuationQuote?: SimulatorValuationQuote;
    open: boolean;
    onToggleOpen: (open: boolean) => void;
    activeTab: TradingBottomTab;
    onSelectTab: (tab: TradingBottomTab) => void;
    heightPx?: number;
    onChangeHeightPx?: (height: number) => void;
    replayActive?: boolean;
    replayCursorMs?: number;
}

export default function TradingBottomDrawer({
    marketPrice,
    valuationQuote,
    open,
    onToggleOpen,
    activeTab,
    onSelectTab,
    heightPx = 220,
    onChangeHeightPx,
    replayActive = false,
    replayCursorMs,
}: TradingBottomDrawerProps) {
    const activeEvaluation = usePropSimulatorStore((s) => s.activeEvaluation);
    const archivedEvaluations = usePropSimulatorStore((s) => s.archivedEvaluations);
    const idSeq = usePropSimulatorStore((s) => s.idSeq);
    const closePosition = usePropSimulatorStore((s) => s.closePosition);
    const cancelOrder = usePropSimulatorStore((s) => s.cancelOrder);
    const updateJournalNote = usePropSimulatorStore((s) => s.updateJournalNote);
    const clearAllHistory = usePropSimulatorStore((s) => s.clearAllHistory);
    const [confirmClear, setConfirmClear] = useState(false);

    const [amtFilter, setAmtFilter] = useState<string>('ALL');
    const [levelFilter, setLevelFilter] = useState<string>('ALL');
    const [dirFilter, setDirFilter] = useState<'ALL' | 'LONG' | 'SHORT'>('ALL');
    const [tfFilter, setTfFilter] = useState<string>('ALL');
    const [modeFilter, setModeFilter] = useState<'ALL' | SimulatorExecutionMode>('ALL');
    const [sessionFilter, setSessionFilter] = useState<string>('ALL');
    const [driftFilter, setDriftFilter] = useState<'ALL' | DriftConfirmationStatus>('ALL');
    const dragHeightRef = useRef<{ startY: number; startH: number } | null>(null);

    const allJournal = useMemo(
        () => collectAllJournalEntries({ activeEvaluation, archivedEvaluations, idSeq }),
        [activeEvaluation, archivedEvaluations, idSeq],
    );

    const sessionOptions = useMemo(() => {
        const set = new Set<string>();
        for (const j of allJournal) {
            set.add(j.sessionId ?? 'live-paper');
        }
        return Array.from(set);
    }, [allJournal]);

    const filteredJournal = useMemo(
        () =>
            filterJournalEntries(allJournal, {
                amtEventType: amtFilter,
                levelSource: levelFilter,
                direction: dirFilter,
                timeframe: tfFilter,
                executionMode: modeFilter,
                sessionId: sessionFilter,
                driftConfirmation: driftFilter,
            }),
        [allJournal, amtFilter, dirFilter, driftFilter, levelFilter, modeFilter, sessionFilter, tfFilter],
    );

    const activeExecutionMode: SimulatorExecutionMode = replayActive ? 'REPLAY' : 'LIVE_PAPER';
    const visibleOpenPositions = useMemo(
        () =>
            activeEvaluation.openPositions.filter(
                (pos) => (pos.executionMode ?? 'LIVE_PAPER') === activeExecutionMode,
            ),
        [activeEvaluation.openPositions, activeExecutionMode],
    );
    const visibleWorkingOrders = useMemo(
        () =>
            activeEvaluation.workingOrders.filter(
                (order) => (order.executionMode ?? 'LIVE_PAPER') === activeExecutionMode,
            ),
        [activeEvaluation.workingOrders, activeExecutionMode],
    );

    const tabs: Array<{ id: TradingBottomTab; label: string; count: number }> = [
        { id: 'POSITIONS', label: 'Positions', count: visibleOpenPositions.length },
        { id: 'ORDERS', label: 'Orders', count: visibleWorkingOrders.length },
        { id: 'FILLS', label: 'Fills', count: activeEvaluation.fills.length },
        { id: 'HISTORY', label: 'History', count: allJournal.length },
        { id: 'JOURNAL', label: 'Journal', count: allJournal.length },
    ];

    if (!open) {
        return null;
    }

    const beginDrawerResize = (event: React.PointerEvent<HTMLDivElement>) => {
        if (!onChangeHeightPx || event.button !== 0) return;
        event.preventDefault();
        event.stopPropagation();
        dragHeightRef.current = { startY: event.clientY, startH: heightPx };
        const onMove = (moveEv: PointerEvent) => {
            const st = dragHeightRef.current;
            if (!st) return;
            const deltaY = st.startY - moveEv.clientY;
            onChangeHeightPx(Math.max(140, Math.min(420, Math.round(st.startH + deltaY))));
        };
        const onUp = () => {
            dragHeightRef.current = null;
            window.removeEventListener('pointermove', onMove);
            window.removeEventListener('pointerup', onUp);
            window.removeEventListener('pointercancel', onUp);
        };
        window.addEventListener('pointermove', onMove);
        window.addEventListener('pointerup', onUp);
        window.addEventListener('pointercancel', onUp);
    };

    const handleDrawerResizeKey = (event: React.KeyboardEvent<HTMLDivElement>) => {
        if (!onChangeHeightPx) return;
        if (event.key === 'ArrowUp') {
            event.preventDefault();
            onChangeHeightPx(Math.min(420, heightPx + 20));
        } else if (event.key === 'ArrowDown') {
            event.preventDefault();
            onChangeHeightPx(Math.max(140, heightPx - 20));
        }
    };

    return (
        <section
            data-testid="trading-bottom-drawer"
            style={{ height: heightPx }}
            className="flex shrink-0 flex-col border-t border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-primary)]"
        >
            <div
                role="separator"
                tabIndex={0}
                aria-orientation="horizontal"
                aria-label="Resize trading panel height"
                aria-valuemin={140}
                aria-valuemax={420}
                aria-valuenow={heightPx}
                data-testid="trading-drawer-resize-handle"
                onPointerDown={beginDrawerResize}
                onKeyDown={handleDrawerResizeKey}
                className="relative h-[3px] w-full shrink-0 cursor-row-resize bg-transparent hover:bg-[var(--gold)]/35 focus-visible:bg-[var(--gold)]/50 focus-visible:outline-none"
                title="Drag or press ArrowUp/ArrowDown to resize trading panel"
            />
            <div className="flex h-9 shrink-0 items-center justify-between gap-2 px-2">
                <div className="flex min-w-0 flex-1 items-center gap-1 overflow-x-auto">
                    {tabs.map((tab) => {
                        const selected = open && activeTab === tab.id;
                        return (
                            <button
                                key={tab.id}
                                type="button"
                                onClick={() => {
                                    if (!open) {
                                        onSelectTab(tab.id);
                                        onToggleOpen(true);
                                    } else if (activeTab === tab.id) {
                                        onToggleOpen(false);
                                    } else {
                                        onSelectTab(tab.id);
                                    }
                                }}
                                className={`flex h-7 items-center gap-1.5 rounded px-2.5 text-[12px] font-medium transition-colors ${
                                    selected
                                        ? 'bg-[var(--bg-elevated)] text-[var(--gold)]'
                                        : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                                }`}
                            >
                                <span>{tab.label}</span>
                                <span className="rounded bg-[var(--bg-canvas)] px-1 text-[11px] tabular-nums">{tab.count}</span>
                            </button>
                        );
                    })}
                    {valuationQuote && (
                        <span
                            data-testid="trading-drawer-valuation-badge"
                            className="ml-1 hidden md:inline-flex shrink-0 items-center gap-1 rounded border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-2 py-0.5 text-[11px] text-[var(--text-secondary)] tabular-nums"
                        >
                            <span>Mark ${valuationQuote.price.toFixed(1)}</span>
                            <span>· {formatValuationSourceBadge(valuationQuote)}</span>
                            <span className="font-mono">
                                {valuationQuote.stale ? (
                                    <span className="text-amber-300 font-semibold">STALE</span>
                                ) : (
                                    `${new Date(valuationQuote.timestampMs).toISOString().slice(11, 19)}Z`
                                )}
                            </span>
                        </span>
                    )}
                </div>
                    <button
                        type="button"
                        data-testid="clear-simulator-history-btn"
                        onClick={() => {
                            if (!confirmClear) {
                                setConfirmClear(true);
                                window.setTimeout(() => setConfirmClear(false), 4000);
                                return;
                            }
                            clearAllHistory();
                            setConfirmClear(false);
                        }}
                        className={`flex h-7 shrink-0 whitespace-nowrap items-center gap-1 rounded border px-2 text-[11px] font-medium transition-colors cursor-pointer ${
                            confirmClear
                                ? 'border-[var(--bear)] bg-[var(--bear-soft)] text-[var(--bear)]'
                                : 'border-[var(--border-subtle)] text-[var(--text-secondary)] hover:border-[var(--bear)]/50 hover:text-[var(--bear)]'
                        }`}
                        title="Clear all simulator positions, orders, fills, evaluations, and journal entries"
                    >
                        {confirmClear ? 'Confirm Clear?' : 'Clear History'}
                    </button>
                    <button
                        type="button"
                        onClick={() => onToggleOpen(!open)}
                        className="flex h-7 shrink-0 whitespace-nowrap items-center gap-1 rounded border border-[var(--border-subtle)] px-2 text-[11px] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                    >
                        <span>Prop: ${activeEvaluation.closedBalanceUsd.toLocaleString(undefined, { minimumFractionDigits: 2 })}</span>
                        {open ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronUp className="h-3.5 w-3.5" />}
                    </button>
                </div>

            {open && (
                <div className="min-h-0 flex-1 overflow-auto border-t border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-2.5 text-[13px] tabular-nums">
                    {activeTab === 'POSITIONS' && (
                        visibleOpenPositions.length === 0 ? (
                            <div className="py-4 text-center text-[12px] text-[var(--text-secondary)]">No open simulated positions in {replayActive ? 'Replay' : 'Live Paper'}.</div>
                        ) : (
                            <table className="w-full text-left text-[12px]">
                                <thead className="border-b border-[var(--border-subtle)] text-[11px] text-[var(--text-secondary)]">
                                    <tr>
                                        <th className="py-1">Side</th>
                                        <th>Qty</th>
                                        <th>Entry</th>
                                        <th>Stop / Target</th>
                                        <th>Unrealized</th>
                                        <th className="text-right">Actions</th>
                                    </tr>
                                </thead>
                                <tbody>
                                    {visibleOpenPositions.map((pos) => {
                                        const uPnl = computeUnrealizedPnlUsd(pos, marketPrice);
                                        return (
                                            <tr key={pos.id} className="border-b border-[var(--border-subtle)]/50">
                                                <td className={`py-1.5 font-semibold ${pos.side === 'LONG' ? 'text-[var(--bull)]' : 'text-[var(--bear)]'}`}>
                                                    {pos.side}
                                                    <span className="ml-1.5 rounded bg-[var(--bg-elevated)] px-1 py-0.5 text-[10px] font-normal text-[var(--text-secondary)]">
                                                        {(pos.executionMode ?? 'LIVE_PAPER') === 'REPLAY' ? 'REPLAY' : 'LIVE'}
                                                    </span>
                                                </td>
                                                <td>{pos.quantityBtc} BTC</td>
                                                <td>${pos.entryPrice.toFixed(1)}</td>
                                                <td>{pos.stopPrice?.toFixed(1) ?? '—'} / {pos.targetPrice?.toFixed(1) ?? '—'}</td>
                                                <td className={uPnl >= 0 ? 'text-[var(--bull)]' : 'text-[var(--bear)]'}>
                                                    {uPnl >= 0 ? `+$${uPnl.toFixed(2)}` : `-$${Math.abs(uPnl).toFixed(2)}`}
                                                </td>
                                                <td className="space-x-1 py-1 text-right">
                                                    <button
                                                        type="button"
                                                        onClick={() =>
                                                            closePosition(
                                                                pos.id,
                                                                marketPrice,
                                                                pos.quantityBtc * 0.5,
                                                                replayActive ? replayCursorMs : undefined,
                                                            )
                                                        }
                                                        className="rounded border border-[var(--border-subtle)] px-1.5 py-0.5 text-[11px] hover:bg-[var(--bg-hover)]"
                                                    >
                                                        Close 50%
                                                    </button>
                                                    <button
                                                        type="button"
                                                        onClick={() =>
                                                            closePosition(
                                                                pos.id,
                                                                marketPrice,
                                                                undefined,
                                                                replayActive ? replayCursorMs : undefined,
                                                            )
                                                        }
                                                        className="rounded border border-[var(--bear)]/50 px-1.5 py-0.5 text-[11px] text-[var(--bear)] hover:bg-[var(--bear-soft)]"
                                                    >
                                                        Close
                                                    </button>
                                                </td>
                                            </tr>
                                        );
                                    })}
                                </tbody>
                            </table>
                        )
                    )}

                    {activeTab === 'ORDERS' && (
                        visibleWorkingOrders.length === 0 ? (
                            <div className="py-4 text-center text-[12px] text-[var(--text-secondary)]">No working limit/stop orders in {replayActive ? 'Replay' : 'Live Paper'}.</div>
                        ) : (
                            <table className="w-full text-left text-[12px]">
                                <thead className="border-b border-[var(--border-subtle)] text-[11px] text-[var(--text-secondary)]">
                                    <tr>
                                        <th className="py-1">Type</th>
                                        <th>Side</th>
                                        <th>Trigger</th>
                                        <th>Qty</th>
                                        <th className="text-right">Action</th>
                                    </tr>
                                </thead>
                                <tbody>
                                    {visibleWorkingOrders.map((o) => (
                                        <tr key={o.id} className="border-b border-[var(--border-subtle)]/50">
                                            <td className="py-1.5">
                                                {o.orderType}
                                                {o.queuedUntilNextTick && (
                                                    <span className="ml-1.5 rounded bg-amber-500/20 px-1 py-0.5 text-[10px] text-amber-300">
                                                        Queued (Replay)
                                                    </span>
                                                )}
                                            </td>
                                            <td className={o.side === 'LONG' ? 'text-[var(--bull)]' : 'text-[var(--bear)]'}>{o.side}</td>
                                            <td>${o.limitOrStopPrice.toFixed(1)}</td>
                                            <td>{o.quantityBtc} BTC</td>
                                            <td className="text-right">
                                                <button
                                                    type="button"
                                                    onClick={() => cancelOrder(o.id)}
                                                    className="rounded border border-[var(--border-subtle)] px-2 py-0.5 text-[11px] hover:bg-[var(--bg-hover)]"
                                                >
                                                    Cancel
                                                </button>
                                            </td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                        )
                    )}

                    {activeTab === 'FILLS' && (
                        activeEvaluation.fills.length === 0 ? (
                            <div className="py-4 text-center text-[12px] text-[var(--text-secondary)]">No simulated fills recorded yet.</div>
                        ) : (
                            <table className="w-full text-left text-[12px]">
                                <thead className="border-b border-[var(--border-subtle)] text-[11px] text-[var(--text-secondary)]">
                                    <tr>
                                        <th className="py-1">Time (UTC)</th>
                                        <th>Action</th>
                                        <th>Side</th>
                                        <th>Qty</th>
                                        <th>Fill</th>
                                        <th>Fee</th>
                                        <th>Net PnL</th>
                                    </tr>
                                </thead>
                                <tbody>
                                    {[...activeEvaluation.fills].reverse().slice(0, 40).map((f) => (
                                        <tr key={f.id} className="border-b border-[var(--border-subtle)]/50">
                                            <td className="py-1">{new Date(f.timestampMs).toISOString().slice(11, 19)}Z</td>
                                            <td>{f.action}</td>
                                            <td>{f.side}</td>
                                            <td>{f.quantityBtc}</td>
                                            <td>${f.fillPrice.toFixed(1)}</td>
                                            <td>${f.feeUsd.toFixed(2)}</td>
                                            <td>${f.realizedPnlNetUsd.toFixed(2)}</td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                        )
                    )}

                    {activeTab === 'HISTORY' && (
                        allJournal.length === 0 && archivedEvaluations.length === 0 ? (
                            <div className="py-4 text-center text-[12px] text-[var(--text-secondary)]">No closed trades or archived evaluations yet.</div>
                        ) : (
                            <div className="space-y-3">
                                {allJournal.length > 0 && (
                                    <table className="w-full text-left text-[12px]">
                                        <thead className="border-b border-[var(--border-subtle)] text-[11px] text-[var(--text-secondary)]">
                                            <tr>
                                                <th className="py-1">Closed (UTC)</th>
                                                <th>Side · TF</th>
                                                <th>Mode</th>
                                                <th>Qty</th>
                                                <th>Entry → Exit</th>
                                                <th>Reason</th>
                                                <th className="text-right">Net PnL (R)</th>
                                            </tr>
                                        </thead>
                                        <tbody>
                                            {[...allJournal].reverse().slice(0, 60).map((j) => (
                                                <tr key={j.id} className="border-b border-[var(--border-subtle)]/50">
                                                    <td className="py-1">{new Date(j.closedAtMs).toISOString().slice(11, 19)}Z</td>
                                                    <td className={j.side === 'LONG' ? 'font-semibold text-[var(--bull)]' : 'font-semibold text-[var(--bear)]'}>
                                                        {j.side} · {j.timeframe}
                                                    </td>
                                                    <td className="text-[11px] text-[var(--text-secondary)]">
                                                        {(j.executionMode ?? 'LIVE_PAPER') === 'REPLAY' ? 'REPLAY' : 'LIVE'}
                                                    </td>
                                                    <td>{j.quantityBtc} BTC</td>
                                                    <td>${j.entryPrice.toFixed(1)} → ${j.exitPrice.toFixed(1)}</td>
                                                    <td className="text-[11px] text-[var(--text-secondary)]">{j.exitReason}</td>
                                                    <td className={`text-right font-semibold ${j.netPnlUsd >= 0 ? 'text-[var(--bull)]' : 'text-[var(--bear)]'}`}>
                                                        {j.netPnlUsd >= 0 ? `+$${j.netPnlUsd.toFixed(2)}` : `-$${Math.abs(j.netPnlUsd).toFixed(2)}`}
                                                        {j.realizedR !== null ? ` (${j.realizedR}R)` : ''}
                                                    </td>
                                                </tr>
                                            ))}
                                        </tbody>
                                    </table>
                                )}
                                {archivedEvaluations.length > 0 && (
                                    <div className="space-y-1.5 border-t border-[var(--border-subtle)] pt-2">
                                        {archivedEvaluations.map((ev) => (
                                            <div key={ev.evaluationId} className="flex items-center justify-between rounded border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 py-1.5 text-[12px]">
                                                <span>Evaluation #{ev.evaluationNumber} · <b>{ev.status}</b> ({ev.journal.length} trades)</span>
                                                <span>Final Balance: <b>${ev.closedBalanceUsd.toFixed(2)}</b></span>
                                            </div>
                                        ))}
                                    </div>
                                )}
                            </div>
                        )
                    )}

                    {activeTab === 'JOURNAL' && (
                        <div className="space-y-2">
                            <div className="flex flex-wrap gap-2">
                                <select value={amtFilter} onChange={(e) => setAmtFilter(e.target.value)} className="h-7 rounded border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2 text-[11px]">
                                    <option value="ALL">All AMT Events</option>
                                    <option value="MANUAL">Manual</option>
                                    <option value="CANDIDATE_SELL_ABSORPTION">Sell Absorption</option>
                                    <option value="CANDIDATE_BUY_ABSORPTION">Buy Absorption</option>
                                    <option value="REJECTION">Rejection</option>
                                    <option value="ACCEPTANCE_CONTINUATION">Acceptance</option>
                                    <option value="PULLBACK_RETEST">Pullback Retest</option>
                                </select>
                                <select value={levelFilter} onChange={(e) => setLevelFilter(e.target.value)} className="h-7 rounded border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2 text-[11px]">
                                    <option value="ALL">All Levels</option>
                                    <option value="HVN">HVN</option>
                                    <option value="POC">POC</option>
                                    <option value="VAH">VAH</option>
                                    <option value="VAL">VAL</option>
                                    <option value="AVWAP">AVWAP</option>
                                    <option value="USER">User</option>
                                </select>
                                <select value={dirFilter} onChange={(e) => setDirFilter(e.target.value as 'ALL' | 'LONG' | 'SHORT')} className="h-7 rounded border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2 text-[11px]">
                                    <option value="ALL">All Directions</option>
                                    <option value="LONG">Long</option>
                                    <option value="SHORT">Short</option>
                                </select>
                                <select value={tfFilter} onChange={(e) => setTfFilter(e.target.value)} className="h-7 rounded border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2 text-[11px]">
                                    <option value="ALL">All Timeframes</option>
                                    <option value="1m">1m</option>
                                    <option value="5m">5m</option>
                                    <option value="15m">15m</option>
                                    <option value="1H">1H</option>
                                    <option value="4H">4H</option>
                                    <option value="1D">1D</option>
                                </select>
                                <select
                                    aria-label="Filter journal by execution mode"
                                    value={modeFilter}
                                    onChange={(e) => setModeFilter(e.target.value as 'ALL' | SimulatorExecutionMode)}
                                    className="h-7 rounded border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2 text-[11px]"
                                >
                                    <option value="ALL">All Modes</option>
                                    <option value="LIVE_PAPER">Live Paper</option>
                                    <option value="REPLAY">Historical Replay</option>
                                </select>
                                <select
                                    aria-label="Filter journal by session ID"
                                    value={sessionFilter}
                                    onChange={(e) => setSessionFilter(e.target.value)}
                                    className="h-7 rounded border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2 text-[11px]"
                                >
                                    <option value="ALL">All Sessions</option>
                                    {sessionOptions.map((sid) => (
                                        <option key={sid} value={sid}>
                                            {sid}
                                        </option>
                                    ))}
                                </select>
                                <select
                                    aria-label="Filter journal by Net Drift confirmation"
                                    value={driftFilter}
                                    onChange={(e) => setDriftFilter(e.target.value as 'ALL' | DriftConfirmationStatus)}
                                    className="h-7 rounded border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2 text-[11px]"
                                >
                                    <option value="ALL">All Drift Tags</option>
                                    <option value="ALIGNED">Drift Aligned</option>
                                    <option value="DISAGREES">Drift Disagrees</option>
                                    <option value="UNAVAILABLE">Options Unavailable</option>
                                    <option value="NONE">Untagged</option>
                                </select>
                            </div>
                            {filteredJournal.length === 0 ? (
                                <div className="py-3 text-center text-[12px] text-[var(--text-secondary)]">No matching trade journal entries.</div>
                            ) : (
                                <table className="w-full text-left text-[12px]">
                                    <thead className="border-b border-[var(--border-subtle)] text-[11px] text-[var(--text-secondary)]">
                                        <tr>
                                            <th className="py-1">Dir / TF</th>
                                            <th>Mode / Session</th>
                                            <th>AMT Event · Drift</th>
                                            <th>Entry → Exit</th>
                                            <th>Net PnL (R)</th>
                                            <th>Rule v</th>
                                            <th>Note</th>
                                        </tr>
                                    </thead>
                                    <tbody>
                                        {filteredJournal.map((j) => (
                                            <tr key={j.id} className="border-b border-[var(--border-subtle)]/50">
                                                <td className="py-1.5">{j.side} · {j.timeframe}</td>
                                                <td className="text-[11px]">
                                                    <span className={(j.executionMode ?? 'LIVE_PAPER') === 'REPLAY' ? 'text-amber-300 font-medium' : 'text-sky-300'}>
                                                        {(j.executionMode ?? 'LIVE_PAPER') === 'REPLAY' ? 'REPLAY' : 'LIVE'}
                                                    </span>
                                                    <span className="ml-1 text-[var(--text-muted)]">{j.sessionId ?? 'live-paper'}</span>
                                                </td>
                                                <td>
                                                    <span>{j.amtEventType} ({j.levelSource})</span>
                                                    {j.driftConfirmation && j.driftConfirmation !== 'NONE' && (
                                                        <span className={`ml-1.5 rounded px-1 py-0.5 text-[10px] font-medium ${
                                                            j.driftConfirmation === 'ALIGNED'
                                                                ? 'bg-emerald-500/15 text-[var(--bull)]'
                                                                : j.driftConfirmation === 'DISAGREES'
                                                                  ? 'bg-amber-500/15 text-amber-300'
                                                                  : 'bg-[var(--bg-elevated)] text-[var(--text-muted)]'
                                                        }`}>
                                                            {j.driftConfirmation}
                                                        </span>
                                                    )}
                                                </td>
                                                <td>${j.entryPrice.toFixed(1)} → ${j.exitPrice.toFixed(1)}</td>
                                                <td className={j.netPnlUsd >= 0 ? 'text-[var(--bull)]' : 'text-[var(--bear)]'}>
                                                    ${j.netPnlUsd.toFixed(2)} {j.realizedR !== null ? `(${j.realizedR}R)` : ''}
                                                </td>
                                                <td>{j.ruleVersion}</td>
                                                <td>
                                                    <input
                                                        type="text"
                                                        value={j.note}
                                                        placeholder="Add note..."
                                                        onChange={(e) => updateJournalNote(j.id, e.target.value)}
                                                        className="h-6 w-36 rounded border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-1.5 text-[11px]"
                                                    />
                                                </td>
                                            </tr>
                                        ))}
                                    </tbody>
                                </table>
                            )}
                        </div>
                    )}
                </div>
            )}
        </section>
    );
}
