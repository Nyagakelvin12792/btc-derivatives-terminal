'use client';

import React, { useMemo, useState } from 'react';
import type { TerrainDataContractV2 } from '../../lib/terrain/types';
import { formatGex } from '../../lib/dashboard/adapters';

export interface OptionsExpirySliceChartProps {
    data: TerrainDataContractV2;
    selectedExpiry: string | null;
    onSelectExpiry: (expiry: string) => void;
}

interface SliceStrikeRow {
    strike: number;
    dte: number;
    iv: number | null;
    callIv: number | null;
    putIv: number | null;
    gexExposure: number;
    openInterestBtc: number;
    callOiBtc: number;
    putOiBtc: number;
}

export default function OptionsExpirySliceChart({
    data,
    selectedExpiry,
    onSelectExpiry,
}: OptionsExpirySliceChartProps) {
    const [hoveredStrike, setHoveredStrike] = useState<number | null>(null);

    const activeExpiry = useMemo(() => {
        if (selectedExpiry && data.expirations.includes(selectedExpiry)) return selectedExpiry;
        return data.expirations[0] ?? '';
    }, [data.expirations, selectedExpiry]);

    const expiryDtes = useMemo(() => {
        const map = new Map<string, number>();
        for (const c of data.keyContracts) {
            if (!map.has(c.expiryStr)) map.set(c.expiryStr, c.dte);
        }
        for (const row of data.surfaceGrid) {
            const firstObserved = row.find((cell) => cell.observed);
            if (firstObserved && !map.has(firstObserved.expiry)) {
                map.set(firstObserved.expiry, firstObserved.dte);
            }
        }
        return map;
    }, [data.keyContracts, data.surfaceGrid]);

    const sliceRows = useMemo<SliceStrikeRow[]>(() => {
        if (!activeExpiry) return [];
        const byStrike = new Map<number, SliceStrikeRow>();

        for (const row of data.surfaceGrid) {
            for (const cell of row) {
                if (!cell.observed || cell.expiry !== activeExpiry) continue;
                byStrike.set(cell.strike, {
                    strike: cell.strike,
                    dte: cell.dte,
                    iv: cell.iv,
                    callIv: null,
                    putIv: null,
                    gexExposure: cell.gexExposure,
                    openInterestBtc: cell.openInterestBtc,
                    callOiBtc: 0,
                    putOiBtc: 0,
                });
            }
        }

        for (const c of data.keyContracts) {
            if (c.expiryStr !== activeExpiry) continue;
            const existing = byStrike.get(c.strike) ?? {
                strike: c.strike,
                dte: c.dte,
                iv: null,
                callIv: null,
                putIv: null,
                gexExposure: 0,
                openInterestBtc: 0,
                callOiBtc: 0,
                putOiBtc: 0,
            };
            const contractIvPct = c.iv > 2 ? c.iv : c.iv * 100;
            if (c.type === 'call') {
                existing.callIv = contractIvPct;
                existing.callOiBtc += c.openInterestBtc;
            } else {
                existing.putIv = contractIvPct;
                existing.putOiBtc += c.openInterestBtc;
            }
            if (existing.iv === null) {
                existing.iv = contractIvPct;
            }
            if (!byStrike.has(c.strike)) {
                existing.gexExposure += c.gexExposure;
                existing.openInterestBtc += c.openInterestBtc;
                byStrike.set(c.strike, existing);
            }
        }

        return [...byStrike.values()].sort((a, b) => a.strike - b.strike);
    }, [activeExpiry, data.keyContracts, data.surfaceGrid]);

    const hoveredRow = useMemo(
        () => sliceRows.find((r) => r.strike === hoveredStrike) ?? null,
        [hoveredStrike, sliceRows],
    );

    const chartMetrics = useMemo(() => {
        if (sliceRows.length === 0) return null;
        const minStrike = sliceRows[0].strike;
        const maxStrike = sliceRows[sliceRows.length - 1].strike;
        const strikeSpan = Math.max(1, maxStrike - minStrike);
        const ivs = sliceRows.map((r) => r.iv).filter((v): v is number => v !== null && Number.isFinite(v) && v > 0);
        const minIv = ivs.length ? Math.max(0, Math.floor(Math.min(...ivs) - 3)) : 0;
        const maxIv = ivs.length ? Math.ceil(Math.max(...ivs) + 3) : 100;
        const ivSpan = Math.max(5, maxIv - minIv);
        const maxAbsGex = Math.max(1, ...sliceRows.map((r) => Math.abs(r.gexExposure)));

        const toX = (strike: number) => 44 + ((strike - minStrike) / strikeSpan) * 630;
        const toIvY = (iv: number) => 136 - ((iv - minIv) / ivSpan) * 114;

        const smilePoints = sliceRows
            .filter((r): r is SliceStrikeRow & { iv: number } => r.iv !== null && r.iv > 0)
            .map((r) => `${toX(r.strike).toFixed(1)},${toIvY(r.iv).toFixed(1)}`)
            .join(' ');

        return {
            minStrike,
            maxStrike,
            minIv,
            maxIv,
            maxAbsGex,
            toX,
            toIvY,
            smilePoints,
        };
    }, [sliceRows]);

    const activeDte = expiryDtes.get(activeExpiry);

    return (
        <div
            data-testid="options-2d-expiry-slice"
            className="border-t border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-3 text-[11px]"
        >
            <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                <div>
                    <span className="text-xs font-semibold text-[var(--text-primary)]">
                        2D Single-Expiry Observed Slice
                    </span>
                    <span className="ml-2 text-[10px] text-[var(--text-secondary)]">
                        Exact observed contract strikes for {activeExpiry || 'N/A'}
                        {activeDte !== undefined ? ` (${activeDte.toFixed(1)}D)` : ''} — no cross-expiry interpolation
                    </span>
                </div>
                <div className="flex flex-wrap items-center gap-1">
                    {data.expirations.slice(0, 8).map((exp) => {
                        const dte = expiryDtes.get(exp);
                        const active = exp === activeExpiry;
                        return (
                            <button
                                key={exp}
                                type="button"
                                data-testid={`expiry-slice-btn-${exp}`}
                                onClick={() => onSelectExpiry(exp)}
                                className={`rounded border px-2 py-0.5 text-[10px] font-medium tabular-nums transition-colors ${
                                    active
                                        ? 'border-[var(--gold)] bg-[var(--gold-soft)] text-[var(--gold)]'
                                        : 'border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                                }`}
                            >
                                {exp}
                                {dte !== undefined ? ` (${Math.round(dte)}d)` : ''}
                            </button>
                        );
                    })}
                </div>
            </div>

            {chartMetrics ? (
                <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
                    <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-2.5">
                        <div className="mb-1 flex items-center justify-between text-[10px] text-[var(--text-secondary)]">
                            <span className="font-semibold">IV Smile (%) by Strike</span>
                            <span className="tabular-nums">
                                Range: {chartMetrics.minIv.toFixed(0)}%–{chartMetrics.maxIv.toFixed(0)}%
                            </span>
                        </div>
                        <svg viewBox="0 0 700 156" className="h-40 w-full">
                            {[0, 0.5, 1].map((frac) => {
                                const val = chartMetrics.minIv + frac * (chartMetrics.maxIv - chartMetrics.minIv);
                                const y = chartMetrics.toIvY(val);
                                return (
                                    <g key={frac}>
                                        <line x1={44} y1={y} x2={674} y2={y} stroke="var(--border-subtle)" strokeDasharray="2 3" />
                                        <text x={38} y={y + 3} textAnchor="end" fontSize="9" fill="var(--text-muted)">
                                            {val.toFixed(0)}%
                                        </text>
                                    </g>
                                );
                            })}
                            {data.spotPrice >= chartMetrics.minStrike && data.spotPrice <= chartMetrics.maxStrike && (
                                <line
                                    x1={chartMetrics.toX(data.spotPrice)}
                                    y1={14}
                                    x2={chartMetrics.toX(data.spotPrice)}
                                    y2={138}
                                    stroke="var(--gold)"
                                    strokeDasharray="4 2"
                                />
                            )}
                            {chartMetrics.smilePoints && (
                                <polyline
                                    fill="none"
                                    stroke="#38bdf8"
                                    strokeWidth="2"
                                    points={chartMetrics.smilePoints}
                                />
                            )}
                            {sliceRows.map((r) => {
                                const cx = chartMetrics.toX(r.strike);
                                const cy = r.iv !== null ? chartMetrics.toIvY(r.iv) : 136;
                                const active = hoveredStrike === r.strike;
                                return (
                                    <g
                                        key={r.strike}
                                        onMouseEnter={() => setHoveredStrike(r.strike)}
                                        onMouseLeave={() => setHoveredStrike(null)}
                                        className="cursor-pointer"
                                    >
                                        <circle
                                            cx={cx}
                                            cy={cy}
                                            r={active ? 5 : 3}
                                            fill={active ? 'var(--gold)' : '#38bdf8'}
                                        />
                                        <rect x={cx - 8} y={14} width={16} height={126} fill="transparent" />
                                    </g>
                                );
                            })}
                            <text x={44} y={150} fontSize="9" fill="var(--text-muted)">
                                ${Math.round(chartMetrics.minStrike).toLocaleString()}
                            </text>
                            <text x={674} y={150} textAnchor="end" fontSize="9" fill="var(--text-muted)">
                                ${Math.round(chartMetrics.maxStrike).toLocaleString()}
                            </text>
                        </svg>
                    </div>

                    <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-2.5 flex flex-col justify-between">
                        <div className="mb-1 flex items-center justify-between text-[10px] text-[var(--text-secondary)]">
                            <span className="font-semibold">Observed Net GEX &amp; OI ({sliceRows.length} strikes)</span>
                            {hoveredRow ? (
                                <span className="tabular-nums text-[var(--text-primary)]">
                                    ${hoveredRow.strike.toLocaleString()} · IV {hoveredRow.iv?.toFixed(1) ?? 'N/A'}% · GEX {formatGex(hoveredRow.gexExposure)} · OI {hoveredRow.openInterestBtc.toFixed(1)} BTC
                                </span>
                            ) : (
                                <span>Hover a strike node to inspect exact values</span>
                            )}
                        </div>
                        <div className="max-h-40 overflow-y-auto space-y-1 pr-1">
                            {sliceRows.map((row) => {
                                const pct = Math.min(100, Math.round((Math.abs(row.gexExposure) / chartMetrics.maxAbsGex) * 100));
                                return (
                                    <div
                                        key={row.strike}
                                        onMouseEnter={() => setHoveredStrike(row.strike)}
                                        onMouseLeave={() => setHoveredStrike(null)}
                                        className={`grid grid-cols-[66px_1fr_72px_52px_58px] items-center gap-2 rounded px-1 py-0.5 text-[10px] tabular-nums ${
                                            hoveredStrike === row.strike ? 'bg-[var(--bg-elevated)]' : ''
                                        }`}
                                    >
                                        <span className="font-medium text-[var(--text-primary)]">
                                            ${row.strike.toLocaleString()}
                                        </span>
                                        <div className="h-2 rounded bg-[var(--bg-canvas)] overflow-hidden">
                                            <div
                                                className={row.gexExposure >= 0 ? 'h-full bg-[var(--bull)]' : 'h-full bg-[var(--bear)]'}
                                                style={{ width: `${pct}%` }}
                                            />
                                        </div>
                                        <span className={`text-right ${row.gexExposure >= 0 ? 'text-[var(--bull)]' : 'text-[var(--bear)]'}`}>
                                            {formatGex(row.gexExposure)}
                                        </span>
                                        <span className="text-right text-[var(--gold)]">
                                            {row.iv !== null ? `${row.iv.toFixed(1)}%` : 'N/A'}
                                        </span>
                                        <span className="text-right text-[var(--text-secondary)]">
                                            {row.openInterestBtc.toFixed(0)} BTC
                                        </span>
                                    </div>
                                );
                            })}
                        </div>
                    </div>
                </div>
            ) : (
                <div className="rounded border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4 text-center text-[11px] text-[var(--text-muted)]">
                    No observed contract strikes available for expiry {activeExpiry || 'selection'}.
                </div>
            )}
        </div>
    );
}
