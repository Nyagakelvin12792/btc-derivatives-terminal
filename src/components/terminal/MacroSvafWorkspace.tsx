'use client';

import React, { useEffect, useState } from 'react';
import { Activity, AlertTriangle, Calendar, CheckCircle2, RefreshCw, ShieldAlert } from 'lucide-react';
import type { MacroMetricStatus, MetricViewV1, SvafOptionsHandoffV1 } from '../../lib/macro/svaf-engine';
import type { MacroGroup } from '../../lib/macro/catalog';

interface MacroSvafApiResponse {
    snapshot: MetricViewV1[];
    assessment: SvafOptionsHandoffV1;
    healthCounts: { usable: number; total: number; stale: number; unavailable: number };
    fetchedAt: string;
    sourceErrors?: Record<string, string>;
}

const GROUPS: readonly MacroGroup[] = [
    'Liquidity',
    'Rates & credit',
    'Demand',
    'Fundamentals',
    'Positioning',
];

function MiniSparkline({ points, positive }: { points: { date: string; value: number }[]; positive: boolean }) {
    if (points.length < 2) {
        return <div className="h-8 flex items-center text-[10px] text-[var(--text-muted)] font-mono">No series</div>;
    }
    const vals = points.map((p) => p.value);
    const min = Math.min(...vals);
    const max = Math.max(...vals);
    const span = Math.max(1e-9, max - min);
    const coords = points
        .map((p, idx) => {
            const x = (idx / (points.length - 1)) * 120;
            const y = 28 - ((p.value - min) / span) * 24;
            return `${x.toFixed(1)},${y.toFixed(1)}`;
        })
        .join(' ');
    return (
        <svg viewBox="0 0 120 32" className="w-full h-8 overflow-visible">
            <polyline
                fill="none"
                stroke={positive ? 'var(--bull)' : 'var(--bear)'}
                strokeWidth="1.75"
                strokeLinecap="round"
                strokeLinejoin="round"
                points={coords}
            />
        </svg>
    );
}

function statusPill(status: MacroMetricStatus): { label: string; cls: string } {
    switch (status) {
        case 'PRIMARY_VALIDATED':
            return { label: 'LIVE', cls: 'bg-[var(--bull-soft)] text-[var(--bull)]' };
        case 'DERIVED':
            return { label: 'DERIVED', cls: 'bg-sky-500/15 text-sky-400' };
        case 'STALE':
            return { label: 'STALE', cls: 'bg-[var(--gold-soft)] text-[var(--gold)]' };
        case 'ERROR':
            return { label: 'ERR', cls: 'bg-[var(--bear-soft)] text-[var(--bear)]' };
        default:
            return { label: 'GATED', cls: 'bg-[var(--bg-elevated)] text-[var(--text-muted)]' };
    }
}

function formatMetricVal(val: number, unit: string): string {
    if (unit === '$B') return `$${val.toLocaleString(undefined, { maximumFractionDigits: 1 })}B`;
    if (unit === '$M') return `${val >= 0 ? '+' : ''}$${val.toFixed(1)}M`;
    if (unit === 'bps') return `${val >= 0 ? '+' : ''}${val.toFixed(1)} bps`;
    if (unit === 'USD') return `$${Math.round(val).toLocaleString()}`;
    if (unit === 'TH/s') return `${(val / 1e6).toFixed(1)} EH/s`;
    if (unit === '%/8h') return `${val.toFixed(4)}%`;
    return `${val.toLocaleString(undefined, { maximumFractionDigits: 2 })}${unit && unit !== 'ratio' ? ` ${unit}` : ''}`;
}

export default function MacroSvafWorkspace() {
    const [data, setData] = useState<MacroSvafApiResponse | null>(null);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState<string | null>(null);

    const loadMacro = async (refresh = false) => {
        setLoading(true);
        setError(null);
        try {
            const res = await fetch(`/api/macro/svaf${refresh ? '?refresh=1' : ''}`);
            if (!res.ok) throw new Error(`HTTP ${res.status}`);
            const json = (await res.json()) as MacroSvafApiResponse;
            setData(json);
        } catch (err) {
            setError(err instanceof Error ? err.message : 'Failed to load macro telemetry');
        } finally {
            setLoading(false);
        }
    };

    useEffect(() => {
        void loadMacro(false);
    }, []);

    if (loading && !data) {
        return (
            <div className="p-6 space-y-4 bg-[var(--bg-canvas)] text-[var(--text-secondary)] font-mono text-xs">
                <div className="h-20 rounded-xl bg-[var(--bg-surface)] animate-pulse border border-[var(--border-subtle)]" />
                <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                    {[1, 2, 3, 4, 5, 6].map((i) => (
                        <div key={i} className="h-32 rounded-xl bg-[var(--bg-surface)] animate-pulse border border-[var(--border-subtle)]" />
                    ))}
                </div>
            </div>
        );
    }

    if (error && !data) {
        return (
            <div className="p-6 rounded-xl border border-[var(--bear)]/40 bg-[var(--bear-soft)] text-[var(--bear)] font-mono text-xs">
                Failed to load SVAF Macro Telemetry: {error}
            </div>
        );
    }

    const handoff = data?.assessment;
    const views = data?.snapshot ?? [];
    const l0 = handoff?.layer0;

    return (
        <div className="p-4 lg:p-6 space-y-5 bg-[var(--bg-canvas)] text-[var(--text-primary)] overflow-y-auto h-full">
            {/* Top SVAF Regime & Layer 0 Circuit Breaker Header */}
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
                {/* Layer 0 Breaker + Overall Regime */}
                <div className="lg:col-span-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4 flex flex-col justify-between gap-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2.5">
                            {l0?.status === 'HALT' ? (
                                <ShieldAlert className="w-5 h-5 text-[var(--bear)]" />
                            ) : l0?.status === 'CAUTION' ? (
                                <AlertTriangle className="w-5 h-5 text-[var(--gold)]" />
                            ) : (
                                <CheckCircle2 className="w-5 h-5 text-[var(--bull)]" />
                            )}
                            <div>
                                <div className="text-xs font-mono text-[var(--text-secondary)] uppercase">
                                    BTC-MACROS SVAF · LAYER 0–2 REGIME HANDOFF
                                </div>
                                <div className="text-lg font-bold flex items-center gap-2">
                                    <span
                                        className={
                                            handoff?.overall === 'SUPPORTIVE'
                                                ? 'text-[var(--bull)]'
                                                : handoff?.overall === 'MANUAL_RISK_VETO' || handoff?.overall === 'RESTRICTIVE'
                                                  ? 'text-[var(--bear)]'
                                                  : 'text-[var(--gold)]'
                                        }
                                    >
                                        {handoff?.overall ?? 'MIXED'}
                                    </span>
                                    <span className="text-xs font-mono px-2 py-0.5 rounded bg-[var(--bg-elevated)] border border-[var(--border-subtle)]">
                                        Bias {handoff ? `${handoff.biasScore >= 0 ? '+' : ''}${handoff.biasScore}` : '0'} · Size {l0?.sizeMultiplier ?? 1}x
                                    </span>
                                </div>
                            </div>
                        </div>

                        <button
                            type="button"
                            onClick={() => void loadMacro(true)}
                            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] text-xs font-mono"
                        >
                            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
                            Refresh
                        </button>
                    </div>

                    <p className="text-xs text-[var(--text-secondary)] leading-relaxed">{handoff?.summary}</p>

                    <div className="flex flex-wrap gap-2 text-[11px] font-mono">
                        <span className="px-2.5 py-1 rounded bg-[var(--bg-elevated)] border border-[var(--border-subtle)]">
                            Macro: <strong>{handoff?.macro}</strong>
                        </span>
                        <span className="px-2.5 py-1 rounded bg-[var(--bg-elevated)] border border-[var(--border-subtle)]">
                            On-Chain: <strong>{handoff?.fundamentals}</strong>
                        </span>
                        <span className="px-2.5 py-1 rounded bg-[var(--bg-elevated)] border border-[var(--border-subtle)]">
                            Positioning: <strong>{handoff?.positioning}</strong>
                        </span>
                        <span className="px-2.5 py-1 rounded bg-[var(--bg-elevated)] border border-[var(--border-subtle)]">
                            CB Prem: <strong className={(handoff?.coinbasePremiumBps ?? 0) >= 0 ? 'text-[var(--bull)]' : 'text-[var(--bear)]'}>
                                {handoff?.coinbasePremiumBps !== null && handoff?.coinbasePremiumBps !== undefined
                                    ? `${handoff.coinbasePremiumBps >= 0 ? '+' : ''}${handoff.coinbasePremiumBps.toFixed(1)} bps`
                                    : 'N/A'}
                            </strong>
                        </span>
                        <span className="px-2.5 py-1 rounded bg-[var(--bg-elevated)] border border-[var(--border-subtle)]">
                            Usable Streams: <strong>{data?.healthCounts.usable ?? 0}/{data?.healthCounts.total ?? 0}</strong>
                        </span>
                    </div>

                    {l0 && l0.breakers.length > 0 && (
                        <div className="p-2.5 rounded-lg bg-[var(--bear-soft)] border border-[var(--bear)]/30 text-xs font-mono text-[var(--bear)] space-y-1">
                            {l0.breakers.map((b) => (
                                <div key={b.id}>
                                    [{b.severity}] {b.message}
                                </div>
                            ))}
                        </div>
                    )}
                </div>

                {/* Tier-1 Catalyst Calendar (FOMC / CPI / NFP) */}
                <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4 flex flex-col justify-between gap-2">
                    <div className="flex items-center justify-between">
                        <div className="flex items-center gap-1.5 text-xs font-bold uppercase text-[var(--text-secondary)] font-mono">
                            <Calendar className="w-4 h-4 text-[var(--gold)]" />
                            <span>US Macro Catalyst Blackout</span>
                        </div>
                        <span
                            className={`text-[10px] font-mono font-bold px-2 py-0.5 rounded ${
                                l0?.blackout.severity === 'BLACKOUT_2H'
                                    ? 'bg-[var(--bear-soft)] text-[var(--bear)]'
                                    : l0?.blackout.severity === 'ELEVATED_24H'
                                      ? 'bg-[var(--gold-soft)] text-[var(--gold)]'
                                      : 'bg-[var(--bull-soft)] text-[var(--bull)]'
                            }`}
                        >
                            {l0?.blackout.severity ?? 'CLEAR'}
                        </span>
                    </div>

                    {l0?.blackout.nextEvent && (
                        <div className="p-2.5 rounded-lg bg-[var(--bg-elevated)] border border-[var(--border-subtle)] text-xs font-mono">
                            <div className="font-bold text-[var(--text-primary)]">{l0.blackout.nextEvent.name}</div>
                            <div className="text-[11px] text-[var(--text-secondary)]">
                                {l0.blackout.nextEvent.timestampIso.replace('T', ' ').slice(0, 16)} UTC ({l0.blackout.nextEvent.hoursAway}h away)
                            </div>
                        </div>
                    )}

                    <div className="space-y-1 text-[11px] font-mono">
                        {(l0?.blackout.recentOrUpcoming ?? []).slice(0, 4).map((ev) => (
                            <div key={ev.id} className="flex items-center justify-between text-[var(--text-secondary)]">
                                <span>{ev.category} · {ev.name.replace('US ', '')}</span>
                                <span className="tabular-nums">{ev.timestampIso.slice(0, 10)}</span>
                            </div>
                        ))}
                    </div>
                </div>
            </div>

            {/* Grouped Institutional Cards */}
            {GROUPS.map((group) => {
                const items = views.filter((v) => v.definition.group === group);
                if (!items.length) return null;
                return (
                    <section key={group} className="space-y-2.5">
                        <div className="flex items-center justify-between border-b border-[var(--border-subtle)] pb-1.5">
                            <h3 className="text-xs font-bold uppercase tracking-wider text-[var(--text-secondary)] font-mono flex items-center gap-2">
                                <Activity className="w-3.5 h-3.5 text-[var(--accent)]" />
                                {group}
                            </h3>
                            <span className="text-[10px] font-mono text-[var(--text-muted)]">{items.length} indicators</span>
                        </div>
                        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-3">
                            {items.map((view) => {
                                const pill = statusPill(view.status);
                                const deltaText =
                                    view.change28?.percent !== null && view.change28?.percent !== undefined
                                        ? `${view.change28.percent >= 0 ? '+' : ''}${view.change28.percent.toFixed(1)}% (28d)`
                                        : view.change90?.percent !== null && view.change90?.percent !== undefined
                                          ? `${view.change90.percent >= 0 ? '+' : ''}${view.change90.percent.toFixed(1)}% (90d)`
                                          : null;
                                const positiveTrend = (view.change28?.absolute ?? view.change90?.absolute ?? 0) >= 0;
                                return (
                                    <div
                                        key={view.definition.id}
                                        data-testid="macro-metric-card"
                                        className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-3.5 flex flex-col justify-between gap-2 hover:border-[var(--border-strong)] transition-colors"
                                        title={view.reason}
                                    >
                                        <div className="flex items-start justify-between gap-2">
                                            <div>
                                                <div className="text-xs font-semibold text-[var(--text-primary)]">{view.definition.name}</div>
                                                <div className="text-[10px] font-mono text-[var(--text-muted)]">
                                                    Source: {view.definition.provider.toUpperCase()}
                                                    {view.definition.series ? ` (${view.definition.series})` : ''}
                                                </div>
                                            </div>
                                            <span className={`px-1.5 py-0.5 rounded text-[9px] font-mono font-bold ${pill.cls}`}>
                                                {pill.label}
                                            </span>
                                        </div>

                                        <div className="flex items-baseline justify-between gap-2">
                                            <div className="text-lg font-mono font-bold tabular-nums">
                                                {view.latest ? formatMetricVal(view.latest.value, view.definition.unit) : 'N/A'}
                                            </div>
                                            {deltaText && (
                                                <div className={`text-[11px] font-mono tabular-nums ${positiveTrend ? 'text-[var(--bull)]' : 'text-[var(--bear)]'}`}>
                                                    {deltaText}
                                                </div>
                                            )}
                                        </div>

                                        <div className="grid grid-cols-3 gap-1 rounded bg-[var(--bg-canvas)] px-2 py-1 text-[9px] font-mono text-[var(--text-secondary)]">
                                            <div>
                                                <span className="block text-[8px] text-[var(--text-muted)]">UNITS</span>
                                                <span className="truncate block">{view.definition.unit || 'index'}</span>
                                            </div>
                                            <div>
                                                <span className="block text-[8px] text-[var(--text-muted)]">OBS TIME (UTC)</span>
                                                <span className="tabular-nums truncate block">{view.latest?.asOf ?? 'N/A'}</span>
                                            </div>
                                            <div>
                                                <span className="block text-[8px] text-[var(--text-muted)]">REFRESH</span>
                                                <span className="uppercase truncate block">{view.definition.cadence}</span>
                                            </div>
                                        </div>

                                        <MiniSparkline points={view.trend} positive={positiveTrend} />

                                        <div className="text-[10px] text-[var(--text-muted)] line-clamp-2 leading-snug">
                                            {view.definition.reading}
                                        </div>
                                    </div>
                                );
                            })}
                        </div>
                    </section>
                );
            })}
        </div>
    );
}
