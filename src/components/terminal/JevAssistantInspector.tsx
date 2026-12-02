'use client';

import React, { useEffect, useState } from 'react';
import { X } from 'lucide-react';
import type { BinanceMarketBar } from '../../lib/binance/types';
import type { BinanceMarketFeed } from '../../lib/binance/use-market-feed';
import type { DeribitDteFilter } from '../../lib/deribit/dte-filter';
import { useTerminalStore } from '../../lib/dashboard/store';
import { useJevLevelStore } from '../../lib/amt/jev-level-store';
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

export default function JevAssistantInspector({ data, netDrift, dteFilter = 'ALL', dataMode,
    replayActive = false, replayCursorMs, replaySessionId, onOpenSimulatorTicket, onClose }: JevAssistantInspectorProps) {
    const frame = useJevLevelStore((s) => s.frame);
    const selectedId = useTerminalStore((s) => s.selectedAmtLevelId);
    const selectLevel = useTerminalStore((s) => s.setSelectedAmtLevelId);
    const venue = useTerminalStore((s) => s.marketVenue);
    const [nowMs, setNowMs] = useState(() => Date.now());
    const [showTips, setShowTips] = useState(false);
    useEffect(() => {
        const timer = setInterval(() => setNowMs(Date.now()), 1000);
        return () => clearInterval(timer);
    }, []);
    const contextKey = `${venue}:${replayActive ? `REPLAY:${replaySessionId ?? 'default'}` : dataMode}`;
    const matchingFrame = frame?.contextKey === contextKey ? frame : null;
    const card = evaluateJevLevelCard(matchingFrame, selectedId, replayActive ? replayCursorMs ?? 0 : nowMs, contextKey);
    const optionsAge = nowMs - Date.parse(data.timestamp);
    const optionsReady = !replayActive && dataMode === 'LIVE' && data.dataMode === 'LIVE' && optionsAge >= 0 && optionsAge <= 120_000;
    const selected = matchingFrame?.levels.find((l) => l.id === selectedId);
    const rows = [
        ['Location', selected ? `${selected.label} at ${price(card.event?.anchorPrice ?? selected.price)}` : 'Choose a level from your chart studies.'],
        ['Price', price(matchingFrame?.spot)],
        ['Reaction', card.reaction],
        ['Confirmation', card.confirmation],
        ['Visit delta', card.event ? `${card.event.currentVisit.aggressiveBuyBtc.toFixed(2)} BTC aggressive buys, ${card.event.currentVisit.aggressiveSellBtc.toFixed(2)} BTC aggressive sells. Recent delta ${card.event.currentVisit.recentDeltaBtc.toFixed(2)} BTC. This is venue-specific flow.` : 'Waiting for an observed visit.'],
        ['Options context', optionsReady
            ? `Expiry ${dteFilter}. Call concentration ${price(data.keyLevels?.callWall?.strike)}. Put concentration ${price(data.keyLevels?.putWall?.strike)}. OI-derived estimates, not observed dealer positions. OI is delayed.`
            : 'Unavailable or stale. Options context does not manufacture confirmation.'],
        ['Invalidation', price(card.invalidation)],
        ['Target', price(card.target)],
        ['Reward / risk', card.rewardRisk === null ? 'Unavailable' : `${card.rewardRisk.toFixed(2)}R at current price. Assumes 0.06% per side for fees and slippage.`],
    ];
    return (
        <aside aria-label="JEV level assistant" className="w-full lg:w-[348px] shrink-0 h-full border-l border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-primary)] flex flex-col overflow-hidden">
            <div className="flex items-center justify-between p-3 border-b border-[var(--border-subtle)]">
                <div><h2 className="font-semibold">JEV Setup Card</h2><p className="text-xs text-[var(--text-muted)]">Study basis 1H · Confirmation 15m · Manual paper review</p></div>
                <button type="button" onClick={onClose} aria-label="Close Jev Assistant"><X className="w-4 h-4" /></button>
            </div>
            <div className="overflow-y-auto p-3 space-y-3 text-xs">
                <label className="block" htmlFor="jev-watch-level">Watch a chart level</label>
                <select id="jev-watch-level" className="w-full p-2 rounded bg-[var(--bg-canvas)] border border-[var(--border-subtle)]"
                    value={selected ? selectedId ?? '' : ''} onChange={(e) => selectLevel(e.target.value || null)}>
                    <option value="">Select a level</option>
                    {(matchingFrame?.levels ?? []).map((l) => <option key={l.id} value={l.id}>{l.label} · {price(l.price)}</option>)}
                </select>
                <div data-testid="jev-verdict-badge" role="status" className="font-mono font-bold text-[var(--gold)]">{card.state.replaceAll('_', ' ')}</div>
                <dl className="space-y-3">{rows.map(([label, value]) => <div key={label}><dt className="font-semibold">{label}</dt><dd className="mt-1 text-[var(--text-secondary)]">{value}</dd></div>)}</dl>
                <p className="text-[var(--text-muted)]">VWAP anchor: {time(matchingFrame?.anchorTimeSec)}<br />Profile: {time(matchingFrame?.profileStartSec)} to {time(matchingFrame?.profileEndSec)}<br />Profile volume at price is bar approximated. Live order flow uses executed trades.</p>
                <p className="text-[var(--text-muted)]">Net Drift: {netDrift ? price(netDrift.netDriftUsd) + ' signed premium flow, context only.' : 'Unavailable.'}</p>
                {card.event ? <p>Observed {new Date(card.event.triggeredAtMs).toISOString()}. Frozen zone {price(card.event.frozenZoneLow)} to {price(card.event.frozenZoneHigh)}.</p> : null}
                <button type="button" aria-expanded={showTips} onClick={() => setShowTips((v) => !v)} className="underline">Tips: how to use this card</button>
                {showTips ? <div className="space-y-2 text-[var(--text-secondary)]">
                    <p>Anchor VWAP and choose your profile range on the one-hour chart. Select the level to review. A display timeframe change does not change the one-hour VWAP calculation basis.</p>
                    <p>Possible bid absorption: aggressive sellers transact but downside progress stays limited. Possible ask absorption: aggressive buyers transact but upside progress stays limited.</p>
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
