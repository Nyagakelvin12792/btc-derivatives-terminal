'use client';

import React, { useMemo, useState } from 'react';
import { RotateCcw } from 'lucide-react';
import { PROP_FIRM_PRESET_10K, type SimulatorExecutionMode } from '../../lib/simulator/prop-firm-engine';
import {
    collectAllJournalEntries,
    filterJournalEntries,
    summarizeSimulatorPerformance,
} from '../../lib/simulator/simulator-analytics';
import { usePropSimulatorStore } from '../../lib/simulator/use-prop-simulator-store';

export default function SimulatorPerformanceView() {
    const activeEvaluation = usePropSimulatorStore((s) => s.activeEvaluation);
    const archivedEvaluations = usePropSimulatorStore((s) => s.archivedEvaluations);
    const idSeq = usePropSimulatorStore((s) => s.idSeq);
    const startNewEvaluation = usePropSimulatorStore((s) => s.startNewEvaluation);
    const clearAllHistory = usePropSimulatorStore((s) => s.clearAllHistory);
    const [confirmClear, setConfirmClear] = useState(false);

    const [selectedEvalId, setSelectedEvalId] = useState<string>('ALL');
    const [amtEventFilter, setAmtEventFilter] = useState<string>('ALL');
    const [levelFilter, setLevelFilter] = useState<string>('ALL');
    const [directionFilter, setDirectionFilter] = useState<'ALL' | 'LONG' | 'SHORT'>('ALL');
    const [timeframeFilter, setTimeframeFilter] = useState<string>('ALL');
    const [ruleVersionFilter, setRuleVersionFilter] = useState<string>('ALL');
    const [modeFilter, setModeFilter] = useState<'ALL' | SimulatorExecutionMode>('ALL');
    const [sessionFilter, setSessionFilter] = useState<string>('ALL');

    const allEvaluations = useMemo(
        () => [activeEvaluation, ...archivedEvaluations],
        [activeEvaluation, archivedEvaluations],
    );

    const allJournal = useMemo(
        () => collectAllJournalEntries({ activeEvaluation, archivedEvaluations, idSeq }),
        [activeEvaluation, archivedEvaluations, idSeq],
    );

    const sessionOptions = useMemo(() => {
        const set = new Set<string>();
        for (const entry of allJournal) set.add(entry.sessionId ?? 'live-paper');
        return Array.from(set);
    }, [allJournal]);

    const filteredEntries = useMemo(
        () =>
            filterJournalEntries(allJournal, {
                evaluationId: selectedEvalId,
                amtEventType: amtEventFilter,
                levelSource: levelFilter,
                direction: directionFilter,
                timeframe: timeframeFilter,
                ruleVersion: ruleVersionFilter,
                executionMode: modeFilter,
                sessionId: sessionFilter,
            }),
        [allJournal, amtEventFilter, directionFilter, levelFilter, modeFilter, ruleVersionFilter, selectedEvalId, sessionFilter, timeframeFilter],
    );

    const targetEval =
        allEvaluations.find((e) => e.evaluationId === selectedEvalId) ?? activeEvaluation;
    const summary = useMemo(
        () => summarizeSimulatorPerformance(filteredEntries, targetEval),
        [filteredEntries, targetEval],
    );

    const equityCurve = useMemo(() => {
        const sorted = [...filteredEntries].sort((a, b) => a.closedAtMs - b.closedAtMs);
        let running: number = PROP_FIRM_PRESET_10K.startingBalanceUsd;
        const pts: number[] = [running];
        for (const entry of sorted) {
            running += entry.netPnlUsd;
            pts.push(running);
        }
        return pts;
    }, [filteredEntries]);

    const minEq = Math.min(...equityCurve, PROP_FIRM_PRESET_10K.staticLossFloorUsd);
    const maxEq = Math.max(...equityCurve, PROP_FIRM_PRESET_10K.profitTargetUsd);
    const eqSpan = Math.max(100, maxEq - minEq);
    const svgPoints = equityCurve
        .map((val, idx) => {
            const x = equityCurve.length > 1 ? (idx / (equityCurve.length - 1)) * 580 + 10 : 10;
            const y = 130 - ((val - minEq) / eqSpan) * 110;
            return `${x.toFixed(1)},${y.toFixed(1)}`;
        })
        .join(' ');

    return (
        <div
            data-testid="simulator-performance-view"
            className="flex-1 overflow-y-auto bg-[var(--bg-canvas)] p-4 text-[var(--text-primary)] space-y-4"
        >
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4">
                <div>
                    <h1 className="text-base font-semibold">Prop-Firm Evaluation Performance &amp; Journal</h1>
                    <p className="mt-0.5 text-xs text-[var(--text-secondary)]">
                        $10,000 Evaluation · 3% Daily Loss Floor (00:00 UTC rollover) · 5% Static Max Loss ($9,500) · 12% Target ($11,200 Net Closed)
                    </p>
                </div>
                <div className="flex items-center gap-2">
                    <button
                        type="button"
                        data-testid="perf-clear-history-btn"
                        onClick={() => {
                            if (!confirmClear) {
                                setConfirmClear(true);
                                window.setTimeout(() => setConfirmClear(false), 4000);
                                return;
                            }
                            clearAllHistory();
                            setConfirmClear(false);
                        }}
                        className={`inline-flex h-8 items-center rounded border px-3 text-xs font-semibold transition-colors ${
                            confirmClear
                                ? 'border-[var(--bear)] bg-[var(--bear-soft)] text-[var(--bear)]'
                                : 'border-[var(--border-subtle)] text-[var(--text-secondary)] hover:border-[var(--bear)]/50 hover:text-[var(--bear)]'
                        }`}
                    >
                        {confirmClear ? 'Confirm Clear All?' : 'Clear All History'}
                    </button>
                    <button
                        type="button"
                        onClick={startNewEvaluation}
                        className="inline-flex h-8 items-center gap-1.5 rounded bg-[var(--gold)] px-3 text-xs font-semibold text-[#0B0E11] hover:opacity-90"
                    >
                        <RotateCcw className="h-3.5 w-3.5" />
                        New $10,000 Evaluation
                    </button>
                </div>
            </div>

            <div className="grid grid-cols-2 gap-3 lg:grid-cols-4 tabular-nums">
                <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-3">
                    <div className="text-[12px] text-[var(--text-secondary)]">Win Rate</div>
                    <div className="mt-1 text-lg font-bold">{summary.winRatePct}% ({summary.wins}/{summary.totalTrades})</div>
                    <div className="mt-1 text-[11px] text-[var(--text-muted)]">{summary.definitions.winRate}</div>
                </div>
                <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-3">
                    <div className="text-[12px] text-[var(--text-secondary)]">Expectancy</div>
                    <div className="mt-1 text-lg font-bold">${summary.expectancyUsd.toFixed(2)}</div>
                    <div className="mt-1 text-[11px] text-[var(--text-muted)]">{summary.definitions.expectancy}</div>
                </div>
                <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-3">
                    <div className="text-[12px] text-[var(--text-secondary)]">Average Realized R</div>
                    <div className="mt-1 text-lg font-bold">{summary.averageRealizedR !== null ? `${summary.averageRealizedR}R` : '—'}</div>
                    <div className="mt-1 text-[11px] text-[var(--text-muted)]">{summary.definitions.averageRealizedR}</div>
                </div>
                <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-3">
                    <div className="text-[12px] text-[var(--text-secondary)]">Max Drawdown</div>
                    <div className="mt-1 text-lg font-bold text-[var(--bear)]">${summary.maxDrawdownUsd.toFixed(2)} ({summary.maxDrawdownPct}%)</div>
                    <div className="mt-1 text-[11px] text-[var(--text-muted)]">{summary.definitions.maxDrawdown}</div>
                </div>
            </div>

            {/* Equity Curve */}
            <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-3">
                <div className="mb-2 flex items-center justify-between text-xs text-[var(--text-secondary)]">
                    <span>Closed Equity Curve ({filteredEntries.length} trades)</span>
                    <span>Total Fees Paid: ${summary.totalFeesUsd.toFixed(2)} · Net PnL: ${summary.netPnlUsd.toFixed(2)}</span>
                </div>
                <svg viewBox="0 0 600 150" className="h-36 w-full">
                    <polyline fill="none" stroke="#F0B90B" strokeWidth="2" points={svgPoints} />
                </svg>
            </div>

            {/* Filters & Journal */}
            <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-3 space-y-3">
                <div className="flex flex-wrap gap-2">
                    <select value={selectedEvalId} onChange={(e) => setSelectedEvalId(e.target.value)} className="h-8 rounded border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-2 text-xs">
                        <option value="ALL">All Evaluations ({allEvaluations.length})</option>
                        {allEvaluations.map((ev) => (
                            <option key={ev.evaluationId} value={ev.evaluationId}>
                                Evaluation #{ev.evaluationNumber} ({ev.status})
                            </option>
                        ))}
                    </select>
                    <select value={amtEventFilter} onChange={(e) => setAmtEventFilter(e.target.value)} className="h-8 rounded border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-2 text-xs">
                        <option value="ALL">All AMT Events</option>
                        <option value="MANUAL">Manual</option>
                        <option value="CANDIDATE_SELL_ABSORPTION">Sell Absorption</option>
                        <option value="CANDIDATE_BUY_ABSORPTION">Buy Absorption</option>
                        <option value="REJECTION">Rejection</option>
                        <option value="ACCEPTANCE_CONTINUATION">Acceptance</option>
                        <option value="PULLBACK_RETEST">Pullback Retest</option>
                    </select>
                    <select value={levelFilter} onChange={(e) => setLevelFilter(e.target.value)} className="h-8 rounded border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-2 text-xs">
                        <option value="ALL">All Levels</option>
                        <option value="HVN">HVN</option>
                        <option value="POC">POC</option>
                        <option value="VAH">VAH</option>
                        <option value="VAL">VAL</option>
                        <option value="AVWAP">AVWAP</option>
                        <option value="USER">User</option>
                    </select>
                    <select value={directionFilter} onChange={(e) => setDirectionFilter(e.target.value as 'ALL' | 'LONG' | 'SHORT')} className="h-8 rounded border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-2 text-xs">
                        <option value="ALL">All Directions</option>
                        <option value="LONG">Long</option>
                        <option value="SHORT">Short</option>
                    </select>
                    <select value={timeframeFilter} onChange={(e) => setTimeframeFilter(e.target.value)} className="h-8 rounded border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-2 text-xs">
                        <option value="ALL">All Timeframes</option>
                        <option value="1m">1m</option>
                        <option value="5m">5m</option>
                        <option value="15m">15m</option>
                        <option value="1H">1H</option>
                        <option value="4H">4H</option>
                        <option value="1D">1D</option>
                    </select>
                    <select value={ruleVersionFilter} onChange={(e) => setRuleVersionFilter(e.target.value)} className="h-8 rounded border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-2 text-xs">
                        <option value="ALL">All Rule Versions</option>
                        <option value="AMT-GEX-SVAF-v1">AMT-GEX-SVAF-v1</option>
                        <option value="1.0.0-hypothesis">1.0.0-hypothesis</option>
                        <option value="manual">manual</option>
                    </select>
                    <select value={modeFilter} onChange={(e) => setModeFilter(e.target.value as 'ALL' | SimulatorExecutionMode)} className="h-8 rounded border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-2 text-xs">
                        <option value="ALL">All Execution Modes</option>
                        <option value="LIVE_PAPER">Live Paper</option>
                        <option value="REPLAY">Historical Replay</option>
                    </select>
                    <select value={sessionFilter} onChange={(e) => setSessionFilter(e.target.value)} className="h-8 rounded border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-2 text-xs">
                        <option value="ALL">All Sessions</option>
                        {sessionOptions.map((sid) => (
                            <option key={sid} value={sid}>{sid}</option>
                        ))}
                    </select>
                </div>

                {filteredEntries.length === 0 ? (
                    <div className="py-6 text-center text-xs text-[var(--text-secondary)]">No recorded simulator trades match the current filters.</div>
                ) : (
                    <table className="w-full text-left text-xs tabular-nums">
                        <thead className="border-b border-[var(--border-subtle)] text-[var(--text-secondary)]">
                            <tr>
                                <th className="py-1.5">Eval</th>
                                <th>Mode / Session</th>
                                <th>Side / TF</th>
                                <th>AMT Event · Level</th>
                                <th>Rule / Fill</th>
                                <th>Entry → Exit</th>
                                <th>Fees</th>
                                <th>Net PnL (R)</th>
                            </tr>
                        </thead>
                        <tbody>
                            {filteredEntries.map((j) => (
                                <tr key={j.id} className="border-b border-[var(--border-subtle)]/40">
                                    <td className="py-1.5">{j.evaluationId.split('-').slice(0, 2).join('-')}</td>
                                    <td>
                                        <span className={(j.executionMode ?? 'LIVE_PAPER') === 'REPLAY' ? 'text-amber-300 font-semibold' : 'text-sky-300'}>
                                            {(j.executionMode ?? 'LIVE_PAPER') === 'REPLAY' ? 'REPLAY' : 'LIVE'}
                                        </span>{' '}
                                        <span className="text-[11px] text-[var(--text-muted)]">{j.sessionId ?? 'live-paper'}</span>
                                    </td>
                                    <td>{j.side} · {j.timeframe}</td>
                                    <td>{j.amtEventType} ({j.levelSource})</td>
                                    <td>{j.ruleVersion}{j.fillAssumption ? ` · ${j.fillAssumption}` : ''}</td>
                                    <td>${j.entryPrice.toFixed(1)} → ${j.exitPrice.toFixed(1)}</td>
                                    <td>${j.totalFeesUsd.toFixed(2)}</td>
                                    <td className={j.netPnlUsd >= 0 ? 'text-[var(--bull)]' : 'text-[var(--bear)]'}>
                                        ${j.netPnlUsd.toFixed(2)} {j.realizedR !== null ? `(${j.realizedR}R)` : ''}
                                    </td>
                                </tr>
                            ))}
                        </tbody>
                    </table>
                )}
            </div>
        </div>
    );
}
