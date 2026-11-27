'use client';

import React, { useEffect, useMemo, useState } from 'react';
import {
    Activity,
    ArrowUpRight,
    CheckCircle2,
    Lock,
    Radar,
    RotateCcw,
    ShieldAlert,
    Target,
    X,
} from 'lucide-react';
import { JevReticleIcon } from '../icons/TerminalIcons';
import type { BinanceMarketFeed } from '../../lib/binance/use-market-feed';
import { useUx21Store } from '../../lib/dashboard/store';
import { usePaperLedgerStore } from '../../lib/execution/paper-store';
import { buildAvwapPrefixSums, computeAvwapFromPrefixSums } from '../../lib/indicators/avwap-prefix-sums';
import { calculateCompleteTpoProfiles } from '../../lib/indicators/tpo-profile';
import {
    calculateBarApproximatedVolumeProfile,
    calculateVolumeProfileLevels,
} from '../../lib/indicators/volume-profile';
import type { SvafOptionsHandoffV1 } from '../../lib/macro/svaf-engine';
import { buildIvWallSnapshotFromContract } from '../../lib/options/iv-walls';
import type { TrueFlowSnapshotV1 } from '../../lib/orderflow/true-flow-contracts';
import { evaluateAmtGexSvafUnified } from '../../lib/strategy/amt-gex-svaf';
import { assembleCognitivePacket } from '../../lib/strategy/cognitive-packet';
import type { TerrainDataContractV2 } from '../../lib/terrain/types';
import { createDemoMarketBars, type DemoMarketBar } from '../../lib/ui/market-fixtures';

export interface JevAssistantInspectorProps {
    data: TerrainDataContractV2;
    marketFeed: BinanceMarketFeed;
    trueFlowSnapshot?: TrueFlowSnapshotV1 | null;
    dataMode: 'LIVE' | 'DEMO' | 'DEGRADED';
    onClose: () => void;
}

export default function JevAssistantInspector({
    data,
    marketFeed,
    trueFlowSnapshot,
    dataMode,
    onClose,
}: JevAssistantInspectorProps) {
    const setStrategyMarkers = useUx21Store((s) => s.setStrategyMarkers);
    const setShowStrategyMarkers = useUx21Store((s) => s.setShowStrategyMarkers);

    const paperSnapshot = usePaperLedgerStore((s) => s.snapshot);
    const lastActionMessage = usePaperLedgerStore((s) => s.lastActionMessage);
    const openPosition = usePaperLedgerStore((s) => s.openPosition);
    const closePositionAtMarket = usePaperLedgerStore((s) => s.closePositionAtMarket);
    const moveStopToBreakeven = usePaperLedgerStore((s) => s.moveStopToBreakeven);
    const resetAccount = usePaperLedgerStore((s) => s.resetAccount);

    const [macroHandoff, setMacroHandoff] = useState<SvafOptionsHandoffV1 | null>(null);
    const [tab, setTab] = useState<'ASSISTANT' | 'ZONES' | 'PAPER'>('ASSISTANT');

    useEffect(() => {
        let active = true;
        fetch('/api/macro/svaf')
            .then((r) => (r.ok ? r.json() : null))
            .then((json: { assessment?: SvafOptionsHandoffV1 } | null) => {
                if (active && json?.assessment) setMacroHandoff(json.assessment);
            })
            .catch(() => {});
        return () => {
            active = false;
        };
    }, []);

    const latestCandleClose = marketFeed.candles.at(-1)?.close ?? 0;
    const spot =
        dataMode === 'LIVE' && marketFeed.ticker && marketFeed.ticker.lastPrice > 0
            ? marketFeed.ticker.lastPrice
            : dataMode === 'LIVE' && latestCandleClose > 0
              ? latestCandleClose
              : data.spotPrice > 0
                ? data.spotPrice
                : 68_000;
    const bars = useMemo<DemoMarketBar[]>(() => {
        if (dataMode === 'LIVE' && marketFeed.candles.length >= 24) {
            return marketFeed.candles.slice(-120).map((b) => ({
                ...b,
                time: b.time as DemoMarketBar['time'],
            }));
        }
        return createDemoMarketBars(spot, 120, 3_600);
    }, [dataMode, marketFeed.candles, spot]);

    const evaluation = useMemo(() => {
        const ivSnap = buildIvWallSnapshotFromContract(data, 'ALL');
        const vpRows = calculateBarApproximatedVolumeProfile(bars, Math.max(0, bars.length - 72), bars.length - 1, 24);
        const vpLevels = calculateVolumeProfileLevels(vpRows, 0.7);
        const poc = vpLevels?.poc && Number.isFinite(vpLevels.poc) ? vpLevels.poc : spot;
        const vah = vpLevels?.vah && Number.isFinite(vpLevels.vah) ? vpLevels.vah : spot * 1.015;
        const val = vpLevels?.val && Number.isFinite(vpLevels.val) ? vpLevels.val : spot * 0.985;

        const tpo = calculateCompleteTpoProfiles(
            bars.map((b) => ({ time: Number(b.time), open: b.open, high: b.high, low: b.low, close: b.close })),
        );

        const prefixSums = buildAvwapPrefixSums(bars, 'HLC3');
        const anchorIdx = Math.max(0, bars.length - 36);
        const avwap = computeAvwapFromPrefixSums(prefixSums, anchorIdx, bars, 1, 'STD_DEV');
        const avwapLast = avwap.center.at(-1)?.value ?? spot;
        const avwapUp1 = avwap.upper.at(-1)?.value ?? spot * 1.012;
        const avwapDn1 = avwap.lower.at(-1)?.value ?? spot * 0.988;

        // Wilder / SMMA-14 ATR proxy
        let atrSum = 0;
        const atrCount = Math.min(14, Math.max(1, bars.length - 1));
        for (let i = Math.max(1, bars.length - atrCount); i < bars.length; i++) {
            const tr = Math.max(
                bars[i].high - bars[i].low,
                Math.abs(bars[i].high - bars[i - 1].close),
                Math.abs(bars[i].low - bars[i - 1].close),
            );
            atrSum += tr;
        }
        const atr14 = Math.max(120, atrSum / atrCount);

        const lastBar = bars.at(-1);
        const prevBar = bars.at(-2);
        const recentCvdDiff =
            lastBar && prevBar
                ? (lastBar.close - lastBar.open) + (prevBar.close - prevBar.open)
                : 0;
        const cvdSlope = recentCvdDiff > atr14 * 0.15 ? 'RISING' : recentCvdDiff < -atr14 * 0.15 ? 'FALLING' : 'FLAT';
        const rawBarDelta = trueFlowSnapshot
            ? trueFlowSnapshot.totals.deltaNotionalUsd
            : lastBar
              ? ((lastBar.close - lastBar.open) / Math.max(1, lastBar.high - lastBar.low)) * lastBar.volume * spot * 0.5
              : 0;
        const barDeltaUsd = Number.isFinite(rawBarDelta) ? rawBarDelta : 0;

        const packet = assembleCognitivePacket({
            capturedAtMs: Date.now(),
            spotPrice: spot,
            ivSnapshot: ivSnap,
            gexCallWall: data?.keyLevels?.callWall?.strike ?? ivSnap.callIvWall,
            gexPutWall: data?.keyLevels?.putWall?.strike ?? ivSnap.putIvWall,
            localSpotGexUsd: data?.summary?.localSpotGex ?? 0,
            charmHedgeFlowUsdPerDay:
                data?.summary?.charmHedgeFlowUsdPerDay ?? -(data?.summary?.totalCharmExposure ?? 0),
            macroHandoff,
            amt: {
                poc,
                vah,
                val,
                tpoPoc: tpo.activeSession?.tpoPoc,
                tpoVah: tpo.activeSession?.tpoVah,
                tpoVal: tpo.activeSession?.tpoVal,
                ibHigh: tpo.activeSession?.initialBalanceHigh,
                ibLow: tpo.activeSession?.initialBalanceLow,
                nakedPocs: tpo.nakedPocs.map((n) => n.price),
                avwapSession: avwapLast,
                avwapStd1Up: avwapUp1,
                avwapStd1Down: avwapDn1,
                atr14,
            },
            orderflow: {
                cvdSlope,
                barDeltaUsd,
                absorptionDetected: Boolean(lastBar && (lastBar.high - lastBar.low) > atr14 * 0.9),
                trappedSide:
                    lastBar && lastBar.low < val && lastBar.close > val
                        ? 'SHORTS'
                        : lastBar && lastBar.high > vah && lastBar.close < vah
                          ? 'LONGS'
                          : 'NONE',
            },
        });

        return {
            packet,
            result: evaluateAmtGexSvafUnified(packet),
        };
    }, [bars, data, macroHandoff, spot, trueFlowSnapshot]);

    const { result } = evaluation;

    const handleStagePlotMarker = () => {
        if (!result.chartMarker) return;
        setShowStrategyMarkers(true);
        setStrategyMarkers([
            {
                time: Math.floor(result.chartMarker.timeMs / 1000),
                price: result.chartMarker.price,
                type: result.chartMarker.kind,
                label: result.chartMarker.label,
            },
        ]);
    };

    const handlePlacePaperFromPlan = () => {
        if (!result.tradePlan) return;
        openPosition({
            side: result.tradePlan.direction,
            entryPrice: result.tradePlan.entryPrice,
            stopPrice: result.tradePlan.stopLoss,
            tp1Price: result.tradePlan.tp1,
            targetPrice: result.tradePlan.tp2,
            strategyId: 'AMT_GEX_SVAF_UNIFIED_V1',
            executionSource: 'MANUAL',
            regimeTag: result.activeMode,
            riskFraction: (result.tradePlan.suggestedRiskPct || 0.5) / 100,
        });
    };

    const handleQuickDemoPaper = (side: 'LONG' | 'SHORT') => {
        const stopDist = Math.max(250, evaluation.packet.amt.atr14 * 1.25);
        openPosition({
            side,
            entryPrice: spot,
            stopPrice: side === 'LONG' ? spot - stopDist : spot + stopDist,
            tp1Price: side === 'LONG' ? spot + stopDist * 1.3 : spot - stopDist * 1.3,
            targetPrice: side === 'LONG' ? spot + stopDist * 2.4 : spot - stopDist * 2.4,
            strategyId: 'MANUAL_SPOT_TICKET',
            executionSource: 'MANUAL',
            regimeTag: evaluation.packet.options.gexRegime,
            riskFraction: 0.005,
        });
    };

    return (
        <aside className="w-full lg:w-[340px] shrink-0 h-full border-l border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-primary)] flex flex-col font-sans overflow-hidden">
            {/* Header */}
            <div className="flex items-center justify-between px-3 py-2.5 border-b border-[var(--border-subtle)] bg-[var(--bg-elevated)]">
                <div className="flex items-center gap-2">
                    <JevReticleIcon className="w-4 h-4 text-[var(--gold)]" />
                    <div>
                        <div className="text-xs font-bold">Jev Assistant</div>
                        <div className="text-[10px] font-mono text-[var(--text-muted)]">AMT-GEX-SVAF Unified v1</div>
                    </div>
                </div>
                <div className="flex items-center gap-1.5">
                    <span className="px-2 py-0.5 rounded text-[9px] font-mono font-bold bg-[var(--bg-canvas)] border border-[var(--border-subtle)] text-[var(--text-secondary)]">
                        {result.activeMode === 'MODE_A_MEAN_REVERSION' ? 'MODE A' : result.activeMode === 'MODE_B_MOMENTUM_BREAKOUT' ? 'MODE B' : 'HALTED'}
                    </span>
                    <button
                        type="button"
                        onClick={onClose}
                        className="p-1 rounded hover:bg-[var(--bg-hover)] text-[var(--text-secondary)]"
                        aria-label="Close Jev Assistant"
                    >
                        <X className="w-4 h-4" />
                    </button>
                </div>
            </div>

            {/* Sub-Tabs */}
            <div className="grid grid-cols-3 border-b border-[var(--border-subtle)] text-[11px] font-semibold">
                {([
                    { id: 'ASSISTANT', label: 'Cognitive' },
                    { id: 'ZONES', label: `Zones (${result.watchZones.length})` },
                    { id: 'PAPER', label: 'Paper Risk' },
                ] as const).map((t) => (
                    <button
                        key={t.id}
                        type="button"
                        onClick={() => setTab(t.id)}
                        className={`py-2 border-b-2 transition-colors ${
                            tab === t.id
                                ? 'border-[var(--accent)] text-[var(--text-primary)] bg-[var(--bg-canvas)]/40'
                                : 'border-transparent text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                        }`}
                    >
                        {t.label}
                    </button>
                ))}
            </div>

            {/* Body */}
            <div className="flex-1 overflow-y-auto p-3 space-y-3 text-xs">
                {tab === 'ASSISTANT' && (
                    <>
                        {/* Verdict Box */}
                        <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-3 space-y-2">
                            <div className="flex items-center justify-between">
                                <span
                                    className={`px-2.5 py-1 rounded-md text-xs font-mono font-bold ${
                                        result.verdict === 'LONG_SETUP'
                                            ? 'bg-[var(--bull-soft)] text-[var(--bull)]'
                                            : result.verdict === 'SHORT_SETUP'
                                              ? 'bg-[var(--bear-soft)] text-[var(--bear)]'
                                              : result.verdict === 'STAND_DOWN'
                                                ? 'bg-[var(--bear-soft)] text-[var(--bear)]'
                                                : 'bg-[var(--gold-soft)] text-[var(--gold)]'
                                    }`}
                                >
                                    {result.verdict.replace('_', ' ')}
                                </span>
                                <span className="font-mono text-xs font-bold tabular-nums text-[var(--text-secondary)]">
                                    L {result.longScore} / S {result.shortScore}
                                </span>
                            </div>
                            <p className="text-[11px] leading-relaxed text-[var(--text-secondary)]">{result.assistantNarrative}</p>
                        </div>

                        {/* Observable Numerical Gates Table */}
                        <div className="space-y-1.5">
                            <div className="text-[10px] font-mono font-bold uppercase text-[var(--text-muted)]">
                                Pure Observable Gate Telemetry
                            </div>
                            <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] divide-y divide-[var(--border-subtle)] font-mono text-[10px]">
                                {result.observableValues.map((row) => (
                                    <div key={row.key} className="p-2 flex items-start justify-between gap-2">
                                        <div>
                                            <div className="font-semibold text-[var(--text-primary)]">{row.label}</div>
                                            <div className="text-[9px] text-[var(--text-muted)]">Rule: {row.thresholdText}</div>
                                        </div>
                                        <span
                                            className={`text-right font-bold ${
                                                row.status === 'BULL'
                                                    ? 'text-[var(--bull)]'
                                                    : row.status === 'BEAR' || row.status === 'BLOCK'
                                                      ? 'text-[var(--bear)]'
                                                      : 'text-[var(--text-secondary)]'
                                            }`}
                                        >
                                            {row.valueText}
                                        </span>
                                    </div>
                                ))}
                            </div>
                        </div>

                        {/* Actionable Trade Plan (when qualified) */}
                        {result.tradePlan && (
                            <div className="rounded-xl border border-[var(--accent)]/40 bg-[var(--accent-soft)] p-3 space-y-2 font-mono text-[11px]">
                                <div className="flex items-center justify-between font-bold">
                                    <span className="flex items-center gap-1">
                                        <Target className="w-3.5 h-3.5 text-[var(--accent)]" />
                                        {result.tradePlan.modeLabel}
                                    </span>
                                    <span>R:R {result.tradePlan.riskRewardTp2.toFixed(1)}</span>
                                </div>
                                <div className="grid grid-cols-2 gap-1.5 text-[10px]">
                                    <div>Entry: <strong>${result.tradePlan.entryPrice.toLocaleString()}</strong></div>
                                    <div className="text-[var(--bear)]">Stop: <strong>${result.tradePlan.stopLoss.toLocaleString()}</strong></div>
                                    <div className="text-[var(--bull)]">TP1: <strong>${result.tradePlan.tp1.toLocaleString()}</strong></div>
                                    <div className="text-[var(--bull)]">TP2: <strong>${result.tradePlan.tp2.toLocaleString()}</strong></div>
                                </div>
                                <div className="grid grid-cols-2 gap-1.5 pt-1">
                                    <button
                                        type="button"
                                        onClick={handleStagePlotMarker}
                                        className="py-1.5 rounded bg-[var(--bg-canvas)] border border-[var(--border-subtle)] text-[10px] font-bold flex items-center justify-center gap-1"
                                    >
                                        <ArrowUpRight className="w-3 h-3" />
                                        Plot Marker
                                    </button>
                                    <button
                                        type="button"
                                        onClick={handlePlacePaperFromPlan}
                                        className="py-1.5 rounded bg-[var(--bull)] text-black text-[10px] font-bold"
                                    >
                                        Stage Paper Order
                                    </button>
                                </div>
                            </div>
                        )}
                    </>
                )}

                {tab === 'ZONES' && (
                    <div className="space-y-2">
                        <div className="flex items-center gap-1.5 text-[10px] font-mono uppercase text-[var(--text-muted)]">
                            <Radar className="w-3.5 h-3.5 text-sky-400" />
                            <span>Areas to Watch & Expected Reactions</span>
                        </div>
                        {result.watchZones.map((zone) => (
                            <div
                                key={zone.id}
                                className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-2.5 space-y-1 text-[11px]"
                            >
                                <div className="flex items-center justify-between gap-2">
                                    <span className="font-bold text-[var(--text-primary)]">{zone.label}</span>
                                    <span
                                        className={`px-1.5 py-0.5 rounded text-[9px] font-mono font-bold ${
                                            zone.side === 'DEMAND_LONG'
                                                ? 'bg-[var(--bull-soft)] text-[var(--bull)]'
                                                : zone.side === 'SUPPLY_SHORT'
                                                  ? 'bg-[var(--bear-soft)] text-[var(--bear)]'
                                                  : 'bg-[var(--bg-elevated)] text-sky-400'
                                        }`}
                                    >
                                        {zone.sourcePillar}
                                    </span>
                                </div>
                                <div className="font-mono text-[10px] text-[var(--gold)]">
                                    Zone: ${Math.round(zone.priceLow).toLocaleString()} – ${Math.round(zone.priceHigh).toLocaleString()} (Inv: ${Math.round(zone.invalidationLevel).toLocaleString()})
                                </div>
                                <p className="text-[10px] text-[var(--text-secondary)]">{zone.expectedReaction}</p>
                                <div className="text-[9px] font-mono text-[var(--text-muted)]">Trigger: {zone.triggerCondition}</div>
                            </div>
                        ))}
                    </div>
                )}

                {tab === 'PAPER' && (
                    <div className="space-y-3 font-mono text-[11px]">
                        {/* Graduation Lock Banner */}
                        <div className="p-2.5 rounded-xl bg-[var(--bg-canvas)] border border-[var(--border-subtle)] flex items-center justify-between">
                            <div className="flex items-center gap-1.5">
                                <Lock className="w-3.5 h-3.5 text-[var(--gold)]" />
                                <span>Jev Auto-Paper Execution</span>
                            </div>
                            <span className="px-2 py-0.5 rounded bg-[var(--gold-soft)] text-[var(--gold)] text-[9px] font-bold">
                                LOCKED OFF
                            </span>
                        </div>

                        {/* Unified Equity Card */}
                        <div className="grid grid-cols-2 gap-2">
                            <div className="p-2 rounded-lg bg-[var(--bg-canvas)] border border-[var(--border-subtle)]">
                                <div className="text-[9px] text-[var(--text-muted)]">Paper Equity</div>
                                <div className="text-sm font-bold">${paperSnapshot.equityUsdt.toLocaleString(undefined, { maximumFractionDigits: 2 })}</div>
                            </div>
                            <div className="p-2 rounded-lg bg-[var(--bg-canvas)] border border-[var(--border-subtle)]">
                                <div className="text-[9px] text-[var(--text-muted)]">Weekly Risk Lock (1.5%)</div>
                                <div className={`text-sm font-bold ${paperSnapshot.weeklyLossLocked ? 'text-[var(--bear)]' : 'text-[var(--bull)]'}`}>
                                    {paperSnapshot.weeklyLossLocked ? 'LOCKED' : `${paperSnapshot.weeklyLossPct.toFixed(2)}%`}
                                </div>
                            </div>
                        </div>

                        {/* Active Open Position */}
                        {paperSnapshot.openPosition ? (
                            <div className="p-3 rounded-xl bg-[var(--bg-canvas)] border border-[var(--accent)]/40 space-y-2">
                                <div className="flex items-center justify-between font-bold">
                                    <span className={paperSnapshot.openPosition.side === 'LONG' ? 'text-[var(--bull)]' : 'text-[var(--bear)]'}>
                                        {paperSnapshot.openPosition.side} {paperSnapshot.openPosition.quantityBtc} BTC
                                    </span>
                                    <span>@ ${paperSnapshot.openPosition.avgEntryPrice.toFixed(1)}</span>
                                </div>
                                <div className="text-[10px] text-[var(--text-secondary)]">
                                    SL ${paperSnapshot.openPosition.stopPrice.toFixed(1)} · TP ${paperSnapshot.openPosition.targetPrice.toFixed(1)}
                                </div>
                                <div className="grid grid-cols-2 gap-2">
                                    <button
                                        type="button"
                                        onClick={moveStopToBreakeven}
                                        className="py-1.5 rounded bg-[var(--bg-elevated)] border border-[var(--border-subtle)] text-[10px] font-bold"
                                    >
                                        Move SL → BE
                                    </button>
                                    <button
                                        type="button"
                                        onClick={() => closePositionAtMarket(spot)}
                                        className="py-1.5 rounded bg-[var(--bear)] text-white text-[10px] font-bold"
                                    >
                                        Close @ Market
                                    </button>
                                </div>
                            </div>
                        ) : (
                            <div className="grid grid-cols-2 gap-2">
                                <button
                                    type="button"
                                    onClick={() => handleQuickDemoPaper('LONG')}
                                    className="py-2 rounded-lg bg-[var(--bull)] text-black font-bold text-xs"
                                >
                                    Paper Long @ Spot
                                </button>
                                <button
                                    type="button"
                                    onClick={() => handleQuickDemoPaper('SHORT')}
                                    className="py-2 rounded-lg bg-[var(--bear)] text-white font-bold text-xs"
                                >
                                    Paper Short @ Spot
                                </button>
                            </div>
                        )}

                        {lastActionMessage && (
                            <div className="p-2 rounded bg-[var(--bg-elevated)] text-[10px] text-[var(--text-secondary)] flex items-center gap-1.5">
                                <CheckCircle2 className="w-3.5 h-3.5 text-[var(--bull)] shrink-0" />
                                <span>{lastActionMessage}</span>
                            </div>
                        )}

                        {/* Paper Journal Count & Reset */}
                        <div className="flex items-center justify-between pt-2 border-t border-[var(--border-subtle)] text-[10px] text-[var(--text-muted)]">
                            <span>Closed Paper Trades: {paperSnapshot.journal.length}</span>
                            <button
                                type="button"
                                onClick={resetAccount}
                                className="flex items-center gap-1 hover:text-[var(--text-primary)]"
                            >
                                <RotateCcw className="w-3 h-3" />
                                Reset 10K Paper
                            </button>
                        </div>
                    </div>
                )}
            </div>

            {/* Footer Disclaimer */}
            <div className="px-3 py-2 border-t border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-[9px] font-mono text-[var(--text-muted)] flex items-center justify-between">
                <span>100% PAPER / SIMULATED ADVISORY</span>
                <span className="flex items-center gap-1">
                    {evaluation.packet.macro.layer0Status === 'HALT' ? <ShieldAlert className="w-3 h-3 text-[var(--bear)]" /> : <Activity className="w-3 h-3 text-[var(--bull)]" />}
                    {evaluation.packet.macro.layer0Status}
                </span>
            </div>
        </aside>
    );
}
