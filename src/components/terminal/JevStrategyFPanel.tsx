'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { Bell, ChevronDown, ChevronRight } from 'lucide-react';
import { buildLiveJevStrategyDecision } from '../../lib/jev/build-live-jev-decision';
import { buildOutcomePanelModel } from '../../lib/execution/calibration-gate';
import {
    OPEN_CHART_DELIVERY_NOTICE,
    clearStrategyAlerts,
    createStrategyAlertState,
    deserializeStrategyAlerts,
    dismissStrategyAlert,
    evaluateStrategyAlertCandidate,
    pruneExpiredStrategyAlerts,
    serializeStrategyAlerts,
    type StrategyAlertState,
} from '../../lib/jev/strategy-alerts';
import type { JevLevelFrame } from '../../lib/amt/jev-level-watch';
import type { NetDriftSummaryV1 } from '../../lib/options/net-drift';
import type { TrueFlowSnapshotV1 } from '../../lib/orderflow/true-flow-contracts';
import type { TerrainDataContractV2 } from '../../lib/terrain/types';

export interface JevStrategyFPanelProps {
    data: TerrainDataContractV2;
    frame: JevLevelFrame | null;
    trueFlowSnapshot?: TrueFlowSnapshotV1 | null;
    netDrift?: NetDriftSummaryV1 | null;
    dataMode: 'LIVE' | 'DEMO' | 'DEGRADED';
    replayActive: boolean;
    nowMs: number;
    timeframeLabel: string;
}

const STRATEGY_ALERTS_STORAGE_KEY = 'btc-jev-strategy-alerts-v1';

export default function JevStrategyFPanel({
    data,
    frame,
    trueFlowSnapshot,
    netDrift,
    dataMode,
    replayActive,
    nowMs,
    timeframeLabel,
}: JevStrategyFPanelProps) {
    const [expanded, setExpanded] = useState(false);
    const [alertState, setAlertState] = useState<StrategyAlertState>(() => {
        if (typeof window === 'undefined') return createStrategyAlertState();
        try {
            const raw = window.localStorage.getItem(STRATEGY_ALERTS_STORAGE_KEY);
            return raw ? deserializeStrategyAlerts(raw) : createStrategyAlertState();
        } catch {
            return createStrategyAlertState();
        }
    });

    const decision = useMemo(
        () =>
            buildLiveJevStrategyDecision({
                data,
                frame,
                trueFlowSnapshot,
                netDrift,
                dataMode,
                replayActive,
                nowMs,
                timeframeLabel,
            }),
        [data, dataMode, frame, netDrift, nowMs, replayActive, timeframeLabel, trueFlowSnapshot],
    );

    const { explanation, details } = decision;
    const feedAvailable = dataMode === 'LIVE' && !replayActive && details.staleNotices.length === 0;
    const outcomePanel = useMemo(
        () =>
            buildOutcomePanelModel({
                horizonLabel: `${timeframeLabel} setup horizon`,
                calibrationPeriodLabel: 'Uncalibrated',
                sampleCount: 0,
                uncertaintyLabel: 'Unavailable (uncalibrated / sparse evidence)',
            }),
        [timeframeLabel],
    );

    useEffect(() => {
        if (typeof window === 'undefined') return;
        try {
            window.localStorage.setItem(STRATEGY_ALERTS_STORAGE_KEY, serializeStrategyAlerts(alertState));
        } catch {
            // Ignore storage quota failures cleanly
        }
    }, [alertState]);

    useEffect(() => {
        setAlertState((prev) => {
            const pruned = pruneExpiredStrategyAlerts(prev, nowMs);
            if (!feedAvailable || explanation.state === 'NO_TRADE' || explanation.state === 'MONITORING') {
                return pruned;
            }
            const candidate = evaluateStrategyAlertCandidate(
                pruned,
                {
                    kind: 'STATE_CHANGE',
                    zoneId: decision.selectedZoneLabel,
                    triggerSignature: `${explanation.state}:${explanation.location}`,
                    state: explanation.state as
                        | 'DEVELOPING'
                        | 'CONFIRMED_REACTION'
                        | 'AWAITING_RETEST'
                        | 'ENTRY_CANDIDATE'
                        | 'INVALIDATED'
                        | 'EXPIRED',
                    message: `${explanation.state.replaceAll('_', ' ')} at ${decision.selectedZoneLabel}`,
                    targetPrice: details.spotPrice,
                    feedAvailable,
                },
                nowMs,
            );
            return candidate.state;
        });
    }, [decision.selectedZoneLabel, details.spotPrice, explanation.location, explanation.state, feedAvailable, nowMs]);

    const visibleAlerts = alertState.alerts.filter((a) => !a.dismissed);

    return (
        <section
            data-testid="jev-strategy-f-card"
            aria-label="JEV strategy engine summary"
            className="rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-xs"
        >
            <div className="space-y-2 p-2.5">
                <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-[var(--text-primary)]">Strategy Engine (F)</span>
                    <span
                        data-testid="jev-strategy-f-state"
                        className="rounded bg-[var(--bg-elevated)] px-1.5 py-0.5 text-[11px] font-semibold text-[var(--text-secondary)]"
                    >
                        {explanation.state.replaceAll('_', ' ')}
                    </span>
                </div>

                <div className="grid grid-cols-2 gap-1.5 text-[11px]">
                    <div>
                        <div className="text-[var(--text-muted)]">Regime</div>
                        <div className="truncate font-medium text-[var(--text-primary)]" title={explanation.regime}>
                            {explanation.regime}
                        </div>
                    </div>
                    <div>
                        <div className="text-[var(--text-muted)]">Location</div>
                        <div className="truncate font-medium text-[var(--text-primary)]" title={decision.selectedZoneLabel}>
                            {decision.selectedZoneLabel}
                        </div>
                    </div>
                    <div>
                        <div className="text-[var(--text-muted)]">Directional / Local bias</div>
                        <div className="font-medium text-[var(--text-primary)]">
                            {explanation.directionalBias} / {explanation.localBias}
                        </div>
                    </div>
                    <div>
                        <div className="text-[var(--text-muted)]">Outcome category</div>
                        <div className="font-medium text-[var(--text-primary)]">
                            {explanation.outcomeCategory.replaceAll('_', ' ')}
                        </div>
                    </div>
                </div>

                <div className="space-y-1 text-[11px]">
                    <div>
                        <span className="font-semibold text-[var(--text-primary)]">Reaction: </span>
                        <span className="text-[var(--text-secondary)]">{explanation.reaction}</span>
                    </div>
                    {explanation.supportingEvidence.length > 0 && (
                        <div>
                            <span className="font-semibold text-emerald-400">Supporting: </span>
                            <span className="text-[var(--text-secondary)]">
                                {explanation.supportingEvidence.slice(0, 2).join('; ')}
                            </span>
                        </div>
                    )}
                    {explanation.opposingEvidence.length > 0 && (
                        <div>
                            <span className="font-semibold text-rose-400">Opposing: </span>
                            <span className="text-[var(--text-secondary)]">
                                {explanation.opposingEvidence.slice(0, 2).join('; ')}
                            </span>
                        </div>
                    )}
                    {explanation.missingConfirmations.length > 0 && (
                        <div>
                            <span className="font-semibold text-amber-400">Missing: </span>
                            <span className="text-[var(--text-secondary)]">
                                {explanation.missingConfirmations.slice(0, 3).join(', ')}
                            </span>
                        </div>
                    )}
                    <div>
                        <span className="font-semibold text-[var(--text-primary)]">Next: </span>
                        <span className="text-[var(--text-secondary)]">{explanation.nextCondition}</span>
                    </div>
                    <div>
                        <span className="font-semibold text-[var(--text-primary)]">Invalidation: </span>
                        <span className="text-[var(--text-secondary)]">{explanation.invalidationCondition}</span>
                    </div>
                </div>

                <p className="text-[11px] text-[var(--text-muted)]">
                    Probabilities hidden (uncalibrated). Independent MTF clocks unaffected by viewed chart timeframe.
                </p>
            </div>

            <button
                type="button"
                data-testid="jev-strategy-f-details-toggle"
                aria-expanded={expanded}
                onClick={() => setExpanded((v) => !v)}
                className="flex w-full cursor-pointer items-center justify-between border-t border-[var(--border-subtle)] px-2.5 py-2 text-left font-semibold text-[var(--text-primary)] hover:bg-[var(--bg-hover)]"
            >
                <span>Options, flow &amp; timestamps</span>
                {expanded ? <ChevronDown className="size-3.5" /> : <ChevronRight className="size-3.5" />}
            </button>

            {expanded && (
                <dl
                    data-testid="jev-strategy-f-details-panel"
                    className="space-y-1.5 border-t border-[var(--border-subtle)] p-2.5 text-[11px] tabular-nums"
                >
                    <div className="flex justify-between gap-2">
                        <dt className="text-[var(--text-muted)]">GEX (modeled)</dt>
                        <dd className="text-right text-[var(--text-primary)]">{details.netGexFormatted}</dd>
                    </div>
                    <div className="flex justify-between gap-2">
                        <dt className="text-[var(--text-muted)]">Walls</dt>
                        <dd className="text-right text-[var(--text-primary)]">{details.topWallSummary}</dd>
                    </div>
                    <div className="flex justify-between gap-2">
                        <dt className="text-[var(--text-muted)]">Concentration</dt>
                        <dd className="text-right text-[var(--text-primary)]">{details.concentrationSummary}</dd>
                    </div>
                    <div className="flex justify-between gap-2">
                        <dt className="text-[var(--text-muted)]">Competition</dt>
                        <dd className="text-right text-[var(--text-primary)]">{details.competitionSummary}</dd>
                    </div>
                    <div className="flex justify-between gap-2">
                        <dt className="text-[var(--text-muted)]">Skew</dt>
                        <dd className="text-right text-[var(--text-primary)]">{details.skewSummary}</dd>
                    </div>
                    <div className="flex justify-between gap-2">
                        <dt className="text-[var(--text-muted)]">IV vs RV</dt>
                        <dd className="text-right text-[var(--text-primary)]">{details.ivVsRvSummary}</dd>
                    </div>
                    <div className="flex justify-between gap-2">
                        <dt className="text-[var(--text-muted)]">Net Drift</dt>
                        <dd className="text-right text-[var(--text-primary)]">{details.driftSummary}</dd>
                    </div>
                    <div className="flex justify-between gap-2">
                        <dt className="text-[var(--text-muted)]">TDI</dt>
                        <dd className="text-right text-[var(--text-primary)]">{details.tdiSummary}</dd>
                    </div>
                    <div className="flex justify-between gap-2">
                        <dt className="text-[var(--text-muted)]">Depth / replenishment</dt>
                        <dd className="text-right text-[var(--text-primary)]">{details.depthSummary}</dd>
                    </div>
                    <div className="border-t border-[var(--border-subtle)] pt-1 text-[var(--text-muted)]">
                        <div>Options time: {details.optionsTimestampIso ?? 'Unavailable'}</div>
                        <div>Drift time: {details.driftTimestampIso ?? 'Unavailable'}</div>
                        <div>{details.oiDelayNotice}</div>
                        {details.staleNotices.map((msg) => (
                            <div key={msg} className="text-amber-400">
                                {msg}
                            </div>
                        ))}
                    </div>
                </dl>
            )}

            <div
                data-testid="jev-outcome-panel"
                className="space-y-1.5 border-t border-[var(--border-subtle)] p-2.5 text-[11px]"
            >
                <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-[var(--text-primary)]">Outcome Panel</span>
                    <span className="rounded bg-[var(--bg-elevated)] px-1.5 py-0.5 text-[10px] font-semibold text-[var(--text-secondary)]">
                        {outcomePanel.status}
                    </span>
                </div>
                <div className="grid grid-cols-2 gap-1.5 tabular-nums">
                    <div>
                        <div className="text-[var(--text-muted)]">Horizon</div>
                        <div className="truncate text-[var(--text-primary)]" title={outcomePanel.horizonLabel}>
                            {outcomePanel.horizonLabel}
                        </div>
                    </div>
                    <div>
                        <div className="text-[var(--text-muted)]">Calibration period</div>
                        <div className="truncate text-[var(--text-primary)]" title={outcomePanel.calibrationPeriodLabel}>
                            {outcomePanel.calibrationPeriodLabel}
                        </div>
                    </div>
                    <div>
                        <div className="text-[var(--text-muted)]">Sample count</div>
                        <div className="text-[var(--text-primary)]">{outcomePanel.sampleCount}</div>
                    </div>
                    <div>
                        <div className="text-[var(--text-muted)]">Uncertainty</div>
                        <div className="truncate text-[var(--text-primary)]" title={outcomePanel.uncertaintyLabel}>
                            {outcomePanel.uncertaintyLabel}
                        </div>
                    </div>
                </div>
                <p className="text-[var(--text-muted)]">{outcomePanel.reason}</p>
            </div>

            <div
                data-testid="jev-strategy-alerts-section"
                className="space-y-1.5 border-t border-[var(--border-subtle)] p-2.5 text-[11px]"
            >
                <div className="flex items-center justify-between gap-2">
                    <span className="flex items-center gap-1 font-semibold text-[var(--text-primary)]">
                        <Bell className="size-3" />
                        Strategy Alerts ({visibleAlerts.length})
                    </span>
                    {visibleAlerts.length > 0 && (
                        <button
                            type="button"
                            onClick={() => setAlertState((prev) => clearStrategyAlerts(prev))}
                            className="text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
                        >
                            Clear
                        </button>
                    )}
                </div>
                {!feedAvailable ? (
                    <p data-testid="jev-alerts-suppressed" className="text-amber-400">
                        Alerts suppressed: live feed unavailable, stale, or in demo/replay mode.
                    </p>
                ) : visibleAlerts.length === 0 ? (
                    <p className="text-[var(--text-muted)]">No active zone or state-change alerts.</p>
                ) : (
                    <ul className="space-y-1">
                        {visibleAlerts.slice(-3).reverse().map((alert) => (
                            <li
                                key={alert.id}
                                className="flex items-start justify-between gap-2 rounded border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2 py-1"
                            >
                                <span className="text-[var(--text-secondary)]">{alert.message}</span>
                                <button
                                    type="button"
                                    aria-label={`Dismiss alert ${alert.id}`}
                                    onClick={() => setAlertState((prev) => dismissStrategyAlert(prev, alert.id))}
                                    className="text-[var(--text-muted)] hover:text-rose-400 cursor-pointer"
                                >
                                    ×
                                </button>
                            </li>
                        ))}
                    </ul>
                )}
                <p data-testid="jev-alerts-delivery-notice" className="text-[10px] text-[var(--text-muted)]">
                    {OPEN_CHART_DELIVERY_NOTICE}
                </p>
            </div>
        </section>
    );
}
