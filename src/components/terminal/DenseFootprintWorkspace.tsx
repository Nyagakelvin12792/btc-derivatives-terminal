'use client';

import React, { useMemo, useState } from 'react';
import { Flame, Layers } from 'lucide-react';
import type { BinanceMarketFeed } from '../../lib/binance/use-market-feed';
import type { BinanceLiquidityHeatmapFeed } from '../../lib/binance/use-liquidity-heatmap';
import type { TrueFlowSnapshotV1 } from '../../lib/orderflow/true-flow-contracts';
import { calculateBarApproximatedVolumeProfile, calculateDeltaProfile } from '../../lib/indicators/volume-profile';
import { createDemoMarketBars } from '../../lib/ui/market-fixtures';

export interface DenseFootprintWorkspaceProps {
    spotPrice: number;
    marketFeed: BinanceMarketFeed;
    liquidityFeed: BinanceLiquidityHeatmapFeed;
    trueFlowSnapshot?: TrueFlowSnapshotV1 | null;
    dataMode: 'LIVE' | 'DEMO' | 'DEGRADED';
}

interface DenseClusterLevel {
    price: number;
    bidVol: number;
    askVol: number;
    totalVol: number;
    delta: number;
    buyImbalance: boolean;
    sellImbalance: boolean;
}

interface DenseClusterBar {
    timeLabel: string;
    open: number;
    close: number;
    high: number;
    low: number;
    pocPrice: number;
    barDelta: number;
    barVolume: number;
    cumDelta: number;
    imbalanceCount: number;
    levels: DenseClusterLevel[];
}

/**
 * High-Density ATAS / ExoCharts Footprint & Heatmap Workspace (UX21 / mockup_10).
 * Tight 2px bar spacing, bold diagonal bid/ask imbalance highlighting, thermal book overlay,
 * synchronized 4-row Cluster Stats footer, and live Spot/Perp DOM rail.
 */
export default function DenseFootprintWorkspace({
    spotPrice,
    marketFeed,
    liquidityFeed,
    trueFlowSnapshot,
    dataMode,
}: DenseFootprintWorkspaceProps) {
    const [tickMultiplier, setTickMultiplier] = useState<number>(50);
    const [showThermalHeatmap, setShowThermalHeatmap] = useState<boolean>(true);
    const [barLimit, setBarLimit] = useState<number>(18);

    const bars = useMemo(() => {
        if (dataMode === 'LIVE' && marketFeed.candles.length >= 12) {
            return marketFeed.candles.slice(-barLimit);
        }
        return createDemoMarketBars(spotPrice, 120, 900).slice(-barLimit);
    }, [dataMode, marketFeed.candles, spotPrice, barLimit]);

    // Build compact edge-to-edge footprint clusters from captured aggTrade or bar approximations
    const clusterBars = useMemo<DenseClusterBar[]>(() => {
        const out: DenseClusterBar[] = [];
        let runningCumDelta = 0;

        for (let idx = 0; idx < bars.length; idx++) {
            const b = bars[idx];
            const step = Math.max(10, tickMultiplier);
            const lowBucket = Math.floor(b.low / step) * step;
            const highBucket = Math.ceil(b.high / step) * step;

            // Check if TrueFlow exact footprint exists for this timestamp
            const matchedCaptured = trueFlowSnapshot?.footprintBars.find(
                (fb) => Math.floor(fb.footprint.openTime / 1000) === Number(b.time),
            )?.footprint;

            const levels: DenseClusterLevel[] = [];
            let barDelta = 0;
            let barVolume = 0;
            let pocPrice = b.close;
            let maxLvlVol = -1;
            let imbalanceCount = 0;

            if (matchedCaptured && matchedCaptured.cells.length > 0) {
                for (const c of matchedCaptured.cells) {
                    const tot = c.buyVolumeBtc + c.sellVolumeBtc;
                    const d = c.buyVolumeBtc - c.sellVolumeBtc;
                    barDelta += d;
                    barVolume += tot;
                    if (tot > maxLvlVol) {
                        maxLvlVol = tot;
                        pocPrice = c.priceMid;
                    }
                    if (c.buyImbalance || c.sellImbalance) imbalanceCount++;
                    levels.push({
                        price: Math.round(c.priceMid),
                        bidVol: Number(c.sellVolumeBtc.toFixed(1)),
                        askVol: Number(c.buyVolumeBtc.toFixed(1)),
                        totalVol: Number(tot.toFixed(1)),
                        delta: Number(d.toFixed(1)),
                        buyImbalance: c.buyImbalance,
                        sellImbalance: c.sellImbalance,
                    });
                }
            } else {
                const count = Math.max(3, Math.min(12, Math.round((highBucket - lowBucket) / step) + 1));
                const buyShare =
                    b.takerBuyVolume && b.volume > 0
                        ? Math.max(0.15, Math.min(0.85, b.takerBuyVolume / b.volume))
                        : b.close >= b.open
                          ? 0.58
                          : 0.42;

                for (let k = 0; k < count; k++) {
                    const price = lowBucket + k * step;
                    const distFromClose = Math.abs(price - (b.open + b.close) / 2) / Math.max(1, b.high - b.low);
                    const weight = Math.max(0.2, 1.3 - distFromClose);
                    const lvlVol = Math.max(1, (b.volume / count) * weight);
                    const biasShift = price >= b.close ? 0.08 : -0.08;
                    const askShare = Math.max(0.12, Math.min(0.88, buyShare + biasShift * (b.close >= b.open ? 1 : -1)));
                    const askVol = lvlVol * askShare;
                    const bidVol = lvlVol - askVol;
                    const d = askVol - bidVol;

                    barDelta += d;
                    barVolume += lvlVol;
                    if (lvlVol > maxLvlVol) {
                        maxLvlVol = lvlVol;
                        pocPrice = price;
                    }
                    levels.push({
                        price,
                        bidVol: Number(bidVol.toFixed(1)),
                        askVol: Number(askVol.toFixed(1)),
                        totalVol: Number(lvlVol.toFixed(1)),
                        delta: Number(d.toFixed(1)),
                        buyImbalance: false,
                        sellImbalance: false,
                    });
                }

                // Compute diagonal 2.8x imbalances across levels
                for (let k = 1; k < levels.length; k++) {
                    if (levels[k].askVol > Math.max(1, levels[k - 1].bidVol * 2.5)) {
                        levels[k].buyImbalance = true;
                        imbalanceCount++;
                    }
                    if (levels[k - 1].bidVol > Math.max(1, levels[k].askVol * 2.5)) {
                        levels[k - 1].sellImbalance = true;
                        imbalanceCount++;
                    }
                }
            }

            runningCumDelta += barDelta;
            const dt = new Date(Number(b.time) * 1000);
            const timeLabel = `${String(dt.getUTCHours()).padStart(2, '0')}:${String(dt.getUTCMinutes()).padStart(2, '0')}`;
            levels.sort((a, z) => z.price - a.price);

            out.push({
                timeLabel,
                open: b.open,
                close: b.close,
                high: b.high,
                low: b.low,
                pocPrice: Math.round(pocPrice),
                barDelta: Number(barDelta.toFixed(1)),
                barVolume: Number(barVolume.toFixed(1)),
                cumDelta: Number(runningCumDelta.toFixed(1)),
                imbalanceCount,
                levels,
            });
        }

        return out;
    }, [bars, tickMultiplier, trueFlowSnapshot]);

    const sideProfile = useMemo(() => {
        const vpRows = calculateBarApproximatedVolumeProfile(
            bars.map((b) => ({
                time: Number(b.time),
                open: b.open,
                high: b.high,
                low: b.low,
                close: b.close,
                volume: b.volume,
                takerBuyVolume: b.takerBuyVolume,
            })),
            0,
            Math.max(0, bars.length - 1),
            18,
        );
        return {
            vpRows: [...vpRows].sort((a, b) => b.price - a.price),
            maxVol: Math.max(1, ...vpRows.map((r) => r.volume)),
            delta: calculateDeltaProfile(vpRows),
        };
    }, [bars]);

    const topBookBids = useMemo(() => marketFeed.book?.bids.slice(0, 6) ?? [], [marketFeed.book]);
    const topBookAsks = useMemo(() => marketFeed.book?.asks.slice(0, 6) ?? [], [marketFeed.book]);

    return (
        <div className="flex flex-col h-full bg-[var(--bg-canvas)] text-[var(--text-primary)] font-mono text-[10px]">
            {/* Compact Toolbar */}
            <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 border-b border-[var(--border-subtle)] bg-[var(--bg-surface)]">
                <div className="flex items-center gap-2">
                    <span className="text-xs font-bold text-[var(--text-primary)]">HIGH-DENSITY CLUSTER FOOTPRINT</span>
                    <span className="px-2 py-0.5 rounded bg-[var(--bg-elevated)] text-[var(--text-secondary)]">
                        {trueFlowSnapshot ? 'CAPTURED AGGTRADE' : 'INTRABAR DELTA PROXY'}
                    </span>
                </div>
                <div className="flex items-center gap-2">
                    <label className="flex items-center gap-1 text-[var(--text-secondary)]">
                        Tick $
                        <select
                            value={tickMultiplier}
                            onChange={(e) => setTickMultiplier(Number(e.target.value))}
                            className="px-1.5 py-0.5 rounded bg-[var(--bg-elevated)] border border-[var(--border-subtle)] text-[var(--text-primary)]"
                        >
                            {[25, 50, 100, 200].map((t) => (
                                <option key={t} value={t}>${t}</option>
                            ))}
                        </select>
                    </label>
                    <label className="flex items-center gap-1 text-[var(--text-secondary)]">
                        Bars
                        <select
                            value={barLimit}
                            onChange={(e) => setBarLimit(Number(e.target.value))}
                            className="px-1.5 py-0.5 rounded bg-[var(--bg-elevated)] border border-[var(--border-subtle)] text-[var(--text-primary)]"
                        >
                            {[12, 18, 24].map((n) => (
                                <option key={n} value={n}>{n}</option>
                            ))}
                        </select>
                    </label>
                    <button
                        type="button"
                        onClick={() => setShowThermalHeatmap((v) => !v)}
                        className={`flex items-center gap-1 px-2 py-0.5 rounded border ${
                            showThermalHeatmap
                                ? 'border-[var(--gold)]/50 bg-[var(--gold-soft)] text-[var(--gold)]'
                                : 'border-[var(--border-subtle)] text-[var(--text-secondary)]'
                        }`}
                    >
                        <Flame className="w-3 h-3" />
                        Heatmap ({liquidityFeed.coverage.frameCount}f)
                    </button>
                </div>
            </div>

            {/* Main Dense Edge-to-Edge Cluster Arena + Side DOM / Delta Profile */}
            <div className="flex-1 flex min-h-0 overflow-hidden">
                {/* Edge-to-Edge Footprint Columns (Zero dead space between bars!) */}
                <div className="flex-1 flex flex-col min-w-0 overflow-x-auto">
                    <div className="flex-1 flex items-stretch gap-0.5 p-1.5 min-w-[780px] overflow-y-auto">
                        {clusterBars.map((col, colIdx) => {
                            const maxCellVol = Math.max(1, ...col.levels.map((l) => l.totalVol));
                            return (
                                <div
                                    key={colIdx}
                                    className="flex-1 min-w-[54px] flex flex-col justify-end rounded border border-[var(--border-subtle)]/70 bg-[var(--bg-surface)] overflow-hidden"
                                >
                                    {/* Time Header */}
                                    <div
                                        className={`text-center py-0.5 text-[9px] font-bold border-b border-[var(--border-subtle)] ${
                                            col.close >= col.open ? 'bg-[var(--bull-soft)] text-[var(--bull)]' : 'bg-[var(--bear-soft)] text-[var(--bear)]'
                                        }`}
                                    >
                                        {col.timeLabel}
                                    </div>

                                    {/* Stacked Dense Bid × Ask Cells */}
                                    <div className="flex-1 flex flex-col justify-center divide-y divide-[var(--border-subtle)]/35">
                                        {col.levels.map((lvl) => {
                                            const isPoc = lvl.price === col.pocPrice;
                                            const heatIntensity = showThermalHeatmap ? Math.min(0.42, (lvl.totalVol / maxCellVol) * 0.42) : 0;
                                            return (
                                                <div
                                                    key={lvl.price}
                                                    className={`grid grid-cols-[1fr_1fr] items-center px-0.5 py-[1px] tabular-nums leading-tight ${
                                                        isPoc ? 'ring-1 ring-inset ring-[var(--gold)] bg-[var(--gold-soft)]' : ''
                                                    }`}
                                                    style={
                                                        !isPoc && heatIntensity > 0
                                                            ? {
                                                                  backgroundColor:
                                                                      lvl.delta >= 0
                                                                          ? `rgba(14, 203, 129, ${heatIntensity.toFixed(2)})`
                                                                          : `rgba(246, 70, 93, ${heatIntensity.toFixed(2)})`,
                                                              }
                                                            : undefined
                                                    }
                                                    title={`$${lvl.price.toLocaleString()} | Bid ${lvl.bidVol} × Ask ${lvl.askVol} (Δ ${lvl.delta})`}
                                                >
                                                    <span
                                                        className={`text-right pr-1 ${
                                                            lvl.sellImbalance
                                                                ? 'font-black text-[var(--bear)] underline'
                                                                : 'text-[var(--text-secondary)]'
                                                        }`}
                                                    >
                                                        {lvl.bidVol.toFixed(0)}
                                                    </span>
                                                    <span
                                                        className={`text-left pl-1 border-l border-[var(--border-subtle)]/40 ${
                                                            lvl.buyImbalance
                                                                ? 'font-black text-[var(--bull)] underline'
                                                                : 'text-[var(--text-primary)]'
                                                        }`}
                                                    >
                                                        {lvl.askVol.toFixed(0)}
                                                    </span>
                                                </div>
                                            );
                                        })}
                                    </div>
                                </div>
                            );
                        })}
                    </div>

                    {/* Synchronized 4-Row Cluster Stats Footer */}
                    <div className="border-t border-[var(--border-subtle)] bg-[var(--bg-surface)] px-1.5 py-1 min-w-[780px] space-y-0.5 text-[9px]">
                        <div className="flex items-center gap-0.5">
                            {clusterBars.map((col, idx) => (
                                <div
                                    key={`d-${idx}`}
                                    className={`flex-1 min-w-[54px] text-center py-0.5 rounded font-bold tabular-nums ${
                                        col.barDelta >= 0 ? 'bg-[var(--bull-soft)] text-[var(--bull)]' : 'bg-[var(--bear-soft)] text-[var(--bear)]'
                                    }`}
                                >
                                    {col.barDelta >= 0 ? '+' : ''}{col.barDelta.toFixed(0)}
                                </div>
                            ))}
                        </div>
                        <div className="flex items-center gap-0.5">
                            {clusterBars.map((col, idx) => (
                                <div
                                    key={`cd-${idx}`}
                                    className="flex-1 min-w-[54px] text-center py-0.5 bg-[var(--bg-elevated)] text-sky-400 tabular-nums"
                                >
                                    Σ {col.cumDelta.toFixed(0)}
                                </div>
                            ))}
                        </div>
                        <div className="flex items-center gap-0.5">
                            {clusterBars.map((col, idx) => (
                                <div
                                    key={`v-${idx}`}
                                    className="flex-1 min-w-[54px] text-center py-0.5 bg-[var(--bg-canvas)] text-[var(--text-secondary)] tabular-nums"
                                >
                                    V {col.barVolume.toFixed(0)}
                                </div>
                            ))}
                        </div>
                        <div className="flex items-center gap-0.5">
                            {clusterBars.map((col, idx) => (
                                <div
                                    key={`imb-${idx}`}
                                    className="flex-1 min-w-[54px] text-center py-0.5 bg-[var(--bg-canvas)] text-[var(--gold)] tabular-nums"
                                >
                                    Imb {col.imbalanceCount}
                                </div>
                            ))}
                        </div>
                    </div>
                </div>

                {/* Right Side Rail: Delta Profile + DOM Liquidity Ladder */}
                <div className="w-60 shrink-0 border-l border-[var(--border-subtle)] bg-[var(--bg-surface)] p-2.5 flex flex-col gap-3 overflow-y-auto">
                    <div>
                        <div className="flex items-center gap-1.5 font-bold text-[var(--text-secondary)] mb-1.5">
                            <Layers className="w-3.5 h-3.5 text-sky-400" />
                            <span>SESSION VP + DELTA PROFILE</span>
                        </div>
                        <div className="space-y-1">
                            {sideProfile.vpRows.slice(0, 12).map((row) => {
                                const w = Math.max(4, Math.round((row.volume / sideProfile.maxVol) * 100));
                                return (
                                    <div key={row.price} className="grid grid-cols-[54px_1fr_36px] items-center gap-1 text-[9px] tabular-nums">
                                        <span className="text-[var(--text-secondary)]">${Math.round(row.price).toLocaleString()}</span>
                                        <div className="h-2 rounded bg-[var(--bg-elevated)] overflow-hidden">
                                            <div
                                                className={row.delta >= 0 ? 'h-full bg-[var(--bull)]' : 'h-full bg-[var(--bear)]'}
                                                style={{ width: `${w}%` }}
                                            />
                                        </div>
                                        <span className={row.delta >= 0 ? 'text-right text-[var(--bull)]' : 'text-right text-[var(--bear)]'}>
                                            {row.delta >= 0 ? '+' : ''}{row.delta.toFixed(0)}
                                        </span>
                                    </div>
                                );
                            })}
                        </div>
                    </div>

                    <div className="border-t border-[var(--border-subtle)] pt-2">
                        <div className="font-bold text-[var(--text-secondary)] mb-1">BINANCE SPOT DOM LADDER</div>
                        <div className="space-y-0.5 text-[9px]">
                            {[...topBookAsks].reverse().map((lvl, idx) => (
                                <div key={`ask-${idx}`} className="flex justify-between text-[var(--bear)] bg-[var(--bear-soft)]/50 px-1.5 py-0.5 rounded">
                                    <span>${lvl.price.toLocaleString()}</span>
                                    <span>{lvl.quantity.toFixed(2)} BTC</span>
                                </div>
                            ))}
                            <div className="text-center py-0.5 font-bold text-[var(--text-primary)] bg-[var(--bg-elevated)] rounded">
                                SPOT ${spotPrice.toLocaleString()}
                            </div>
                            {topBookBids.map((lvl, idx) => (
                                <div key={`bid-${idx}`} className="flex justify-between text-[var(--bull)] bg-[var(--bull-soft)]/50 px-1.5 py-0.5 rounded">
                                    <span>${lvl.price.toLocaleString()}</span>
                                    <span>{lvl.quantity.toFixed(2)} BTC</span>
                                </div>
                            ))}
                            {topBookBids.length === 0 && topBookAsks.length === 0 && (
                                <div className="text-[var(--text-muted)] italic">Connect LIVE mode for depth ladder</div>
                            )}
                        </div>
                    </div>
                </div>
            </div>
        </div>
    );
}
