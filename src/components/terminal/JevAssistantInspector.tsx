'use client';

import { JevFlowHint } from './FlowResearch';
import React, { useEffect, useRef, useState } from 'react';
import { ChevronDown, ChevronRight, X } from 'lucide-react';
import MetricTooltip from './MetricTooltip';
import JevStrategyFPanel from './JevStrategyFPanel';
import type { BinanceMarketBar } from '../../lib/binance/types';
import type { BinanceMarketFeed } from '../../lib/binance/use-market-feed';
import type { DeribitDteFilter } from '../../lib/deribit/dte-filter';
import { useTerminalStore } from '../../lib/dashboard/store';
import { useJevClock } from '../../lib/amt/use-jev-clock';
import { useJevLevelStore } from '../../lib/amt/jev-level-store';
import { describeJevOptionsContext } from '../../lib/amt/jev-options-context';
import { compactHistoricalLabels, describeHistoricalConfluence } from '../../lib/amt/previous-extremes';
import { evaluateJevLevelCard } from '../../lib/amt/jev-level-watch';
import type { NetDriftSummaryV1 } from '../../lib/options/net-drift';
import type { TrueFlowSnapshotV1 } from '../../lib/orderflow/true-flow-contracts';
import type { TerrainDataContractV2 } from '../../lib/terrain/types';

export interface JevAssistantInspectorProps {
    data: TerrainDataContractV2;
    marketFeed: BinanceMarketFeed;
    trueFlowSnapshot?: TrueFlowSnapshotV1 | null;
    netDrift?: NetDriftSummaryV1 | null;
    dteFilter?: DeribitDteFilter;
    dataMode: 'LIVE' | 'DEMO' | 'DEGRADED';
    replayActive?: boolean;
    replayPaused?: boolean;
    replayBars?: BinanceMarketBar[];
    replayCursorMs?: number;
    replaySessionId?: string;
    onOpenSimulatorTicket?: () => void;
    onClose: () => void;
}

const price = (n: number | null | undefined) => n != null && Number.isFinite(n)
    ? `$${n.toLocaleString(undefined, { maximumFractionDigits: 2 })}` : 'Unavailable';
const time = (sec: number | null | undefined) => sec ? new Date(sec * 1000).toISOString() : 'Unavailable';

export default function JevAssistantInspector({ data, trueFlowSnapshot, netDrift, dataMode,
    replayActive = false, replayCursorMs, replaySessionId, onOpenSimulatorTicket, onClose }: JevAssistantInspectorProps) {
    const frame = useJevLevelStore((s) => s.frame);
    const selectedId = useTerminalStore((s) => s.selectedAmtLevelId);
    const selectLevel = useTerminalStore((s) => s.setSelectedAmtLevelId);
    const venue = useTerminalStore((s) => s.marketVenue);
    const nowMs = useJevClock();
    const asideRef = useRef<HTMLElement>(null);
    const [evidenceExpanded, setEvidenceExpanded] = useState(false);
    const [showTips, setShowTips] = useState(false);

    useEffect(() => {
        asideRef.current?.focus();
    }, []);
    const contextKey = `${venue}:${replayActive ? `REPLAY:${replaySessionId ?? 'default'}` : dataMode}`;
    const matchingFrame = frame?.contextKey === contextKey ? frame : null;
    const watchable = matchingFrame?.levels.filter(l => l.source === 'OPTIONS_CALL' || l.source === 'OPTIONS_PUT') ?? [];
    const wallId = watchable.some(l => l.id === selectedId) ? selectedId : null;
    const card = evaluateJevLevelCard(matchingFrame, wallId, replayActive ? replayCursorMs ?? 0 : nowMs, contextKey);
    const selected = watchable.find((l) => l.id === selectedId);
    const historicalReferences = card.event
        ? card.event.contributingLevels.flatMap((l) => l.historicalReferences ?? [])
        : selected?.historicalReferences ?? [];
    const historicalLabels = compactHistoricalLabels(matchingFrame?.previousExtremes, card.reference ?? selected?.price ?? matchingFrame?.spot ?? null);
    const rows = [
        ['Location', selected ? `${selected.label} at ${price(card.event?.anchorPrice ?? selected.price)}` : 'Choose a call or put wall.'],
        ['Price', price(matchingFrame?.spot)],
        ['Level context', historicalReferences.length || matchingFrame?.previousExtremes?.dayComplete || matchingFrame?.previousExtremes?.weekComplete
            ? describeHistoricalConfluence(historicalReferences, card.event?.type) : 'Prior-range history unavailable. No strength inference is made.'],
        ['Reaction', card.reaction],
        ['Confirmation', card.confirmation],
        ['Visit delta', card.event ? `${card.event.currentVisit.aggressiveBuyBtc.toFixed(2)} BTC aggressive buys, ${card.event.currentVisit.aggressiveSellBtc.toFixed(2)} BTC aggressive sells. Recent delta ${card.event.currentVisit.recentDeltaBtc.toFixed(2)} BTC. This is venue-specific flow.` : 'Waiting for an observed visit.'],
        ['Options and Net Drift context', describeJevOptionsContext(matchingFrame?.marketContext, card.direction ?? (card.event?.direction === 'BULLISH' ? 'LONG' : card.event?.direction === 'BEARISH' ? 'SHORT' : null), card.reference)],
        ['Invalidation', price(card.invalidation)],
        ['Target', price(card.target)],
        ['Reward / risk', card.rewardRisk === null ? 'Unavailable' : `${card.rewardRisk.toFixed(2)}R at current price. Assumes 0.06% per side for fees and slippage.`],
    ];
    return (
        <aside
            ref={asideRef}
            tabIndex={-1}
            aria-label="JEV level assistant"
            onKeyDown={(e) => {
                if (e.key === 'Escape') {
                    e.stopPropagation();
                    onClose();
                }
            }}
            className="w-full lg:w-[348px] shrink-0 h-full border-l border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-primary)] flex flex-col overflow-hidden outline-none tabular-nums"
        >
            {!replayActive&&dataMode==='LIVE'&&<JevFlowHint venue={venue} now={nowMs}/>}
            <div className="flex items-center justify-between gap-2 p-3 border-b border-[var(--border-subtle)]">
                <div>
                    <div className="flex items-center gap-1.5">
                        <h2 className="font-semibold">JEV Setup Card</h2>
                        <MetricTooltip metricId="ABSORPTION" />
                    </div>
                    <p className="text-xs text-[var(--text-muted)]">Study basis 1H · Confirmation 15m · Manual paper review</p>
                    <p className="text-xs">Deribit OI delayed 8h · Modeled GEX</p>
                </div>
                <button
                    type="button"
                    onClick={onClose}
                    aria-label="Close Jev Assistant"
                    className="rounded p-1 text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] cursor-pointer"
                >
                    <X className="w-4 h-4" />
                </button>
            </div>
            <div className="overflow-y-auto p-3 space-y-2.5 text-xs">
                <label className="block" htmlFor="jev-watch-level">Watch a call or put wall</label>
                <select id="jev-watch-level" className="w-full p-2 rounded bg-[var(--bg-canvas)] border border-[var(--border-subtle)]"
                    value={selected ? selectedId ?? '' : ''} onChange={(e) => selectLevel(e.target.value || null)}>
                    <option value="">Select a level</option>
                    {watchable.map((l) => <option key={l.id} value={l.id}>{l.label} · {price(l.price)}</option>)}
                </select>
                <div className="rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-2.5 space-y-2">
                    <div className="flex items-center justify-between gap-2">
                        <div data-testid="jev-verdict-badge" role="status" className="font-mono font-bold text-[var(--gold)]">{card.state.replaceAll('_', ' ')}</div>
                        <span className="text-[11px] text-[var(--text-secondary)]">Spot {price(matchingFrame?.spot)}</span>
                    </div>
                    <div className="grid grid-cols-3 gap-1.5 text-[11px]">
                        <div>
                            <div className="text-[var(--text-muted)]">Reference</div>
                            <div className="font-semibold truncate">{selected ? price(card.event?.anchorPrice ?? selected.price) : 'None'}</div>
                        </div>
                        <div>
                            <div className="text-[var(--text-muted)]">Invalidation</div>
                            <div className="font-semibold truncate">{price(card.invalidation)}</div>
                        </div>
                        <div>
                            <div className="text-[var(--text-muted)]">Target</div>
                            <div className="font-semibold truncate">{price(card.target)}</div>
                        </div>
                    </div>
                </div>
                <div data-testid="jev-prior-extremes" className="space-y-1">
                    <div className="flex flex-wrap gap-1" aria-label="Current prior-range context">{historicalLabels.map((l) =>
                        <span key={l.labels} className="rounded border border-[var(--border-subtle)] px-2 py-1 text-[var(--text-secondary)]"
                            title={`${l.distanceBps.toFixed(1)} basis points from the reference. UTC completed periods. Context only.`}>
                            {l.labels} {price(l.price)}
                        </span>)}</div>
                    <details className="text-[var(--text-muted)]"><summary className="cursor-pointer">Prior ranges (UTC)</summary>
                        <p>Day: {matchingFrame?.previousExtremes?.dayComplete ? 'complete' : 'history unavailable'}. Week: {matchingFrame?.previousExtremes?.weekComplete ? 'complete' : 'history unavailable'}. Monday week.</p>
                        {(matchingFrame?.previousExtremes?.references ?? []).map((r) => <p key={r.label}>{r.label}: {price(r.price)}</p>)}
                        <p>Background context only. No chart lines or additional watch decisions.</p>
                    </details>
                </div>

                <div className="rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)]">
                    <button
                        type="button"
                        data-testid="jev-evidence-toggle"
                        aria-expanded={evidenceExpanded}
                        onClick={() => setEvidenceExpanded((v) => !v)}
                        className="flex w-full items-center justify-between px-2.5 py-2 text-left font-semibold text-[var(--text-primary)] hover:bg-[var(--bg-hover)] cursor-pointer"
                    >
                        <span>Evidence &amp; context</span>
                        {evidenceExpanded ? <ChevronDown className="size-3.5" /> : <ChevronRight className="size-3.5" />}
                    </button>
                    {evidenceExpanded && (
                        <div data-testid="jev-evidence-panel" className="border-t border-[var(--border-subtle)] p-2.5 space-y-2.5">
                            <dl className="space-y-2.5">{rows.map(([label, value]) => <div key={label}><dt className="font-semibold">{label}</dt><dd className="mt-0.5 text-[var(--text-secondary)]">{value}</dd></div>)}</dl>
                            <p className="text-[var(--text-muted)]">VWAP anchor: {time(matchingFrame?.anchorTimeSec)}<br />Profile: {time(matchingFrame?.profileStartSec)} to {time(matchingFrame?.profileEndSec)}<br />Profile volume at price is bar approximated. Live order flow uses executed trades.</p>
                            {card.event ? <p>Observed {new Date(card.event.triggeredAtMs).toISOString()}. Frozen zone {price(card.event.frozenZoneLow)} to {price(card.event.frozenZoneHigh)}.</p> : null}
                        </div>
                    )}
                </div>

                <JevStrategyFPanel
                    data={data}
                    frame={matchingFrame}
                    trueFlowSnapshot={trueFlowSnapshot}
                    netDrift={netDrift}
                    dataMode={dataMode}
                    replayActive={replayActive}
                    nowMs={replayActive ? replayCursorMs ?? 0 : nowMs}
                    timeframeLabel={useTerminalStore.getState().timeframe}
                />

                <button type="button" aria-expanded={showTips} onClick={() => setShowTips((v) => !v)} className="underline">Tips: how to use this card</button>
                {showTips ? <div className="space-y-2 text-[var(--text-secondary)]">
                    <p>Choose a call or put wall. Other chart levels remain available as context and potential targets.</p>
                    <p>Possible bid absorption: aggressive sellers transact but downside progress stays limited. Possible ask absorption: aggressive buyers transact but upside progress stays limited.</p>
                    <p>Call and put walls are selectable watches when observed data is current. Their values freeze for an active visit. An expiry change restarts observation. Net Drift adds signed premium-flow context, never an entry trigger or a vote counted twice with the same options data.</p>
                    <p>PDH/PDL and PWH/PWL use completed UTC days and Monday-to-Monday weeks on the selected venue. Nearby extremes add structural context to your selected level and observed reaction. They never create an entry, alter the stop or target, or add a confidence score. At most two nearby labels appear here. Expand Prior ranges for all four. Missing hourly history produces no guessed extremes.</p>
                    <p>Exhaustion means declining aggressive participation, not merely CVD divergence. Developing observations require price confirmation. A confirmed acceptance still needs a pullback retest.</p>
                    <p>Visit boundaries freeze at first contact. A moved level does not rewrite an active visit. No historical signals are reconstructed from current levels. Observation restarts after reload or a trade-stream gap.</p>
                    <p>Thresholds are uncalibrated research hypotheses. This card runs while the chart is open. Replay qualification is unavailable until fixed-timeframe historical inputs are supplied. No automatic execution.</p>
                </div> : null}
                <button type="button" disabled={card.state !== 'CONFIRMED' || !onOpenSimulatorTicket}
                    onClick={onOpenSimulatorTicket} className="w-full p-2 rounded border border-[var(--border-subtle)] disabled:opacity-40">Open manual paper ticket</button>
            </div>
        </aside>
    );
}
