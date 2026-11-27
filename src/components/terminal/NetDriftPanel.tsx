'use client';

import React, { useEffect, useRef, useState } from 'react';
import type {
  NetDriftPoint,
  NetDriftSummaryV1,
  WallDriftVerdict,
} from '../../lib/options/net-drift';

export interface NetDriftPanelProps {
  data: NetDriftSummaryV1 | null;
  loading?: boolean;
  dataMode?: 'LIVE' | 'DEMO' | 'DEGRADED';
  theme?: 'dark' | 'light';
}

function formatUsdSigned(val: number): string {
  const abs = Math.abs(val);
  const sign = val > 0 ? '+' : val < 0 ? '-' : '';
  if (abs >= 1_000_000) return `${sign}$${(abs / 1_000_000).toFixed(2)}M`;
  if (abs >= 1_000) return `${sign}$${(abs / 1_000).toFixed(1)}K`;
  return `${sign}$${abs.toFixed(0)}`;
}

function verdictMeta(verdict: WallDriftVerdict): {
  label: string;
  className: string;
} {
  switch (verdict) {
    case 'HOLDING':
      return {
        label: 'HOLDING',
        className: 'border-emerald-500/45 bg-emerald-500/15 text-emerald-400',
      };
    case 'BREAK_RISK':
      return {
        label: 'BREAK RISK',
        className: 'border-rose-500/45 bg-rose-500/15 text-rose-400',
      };
    case 'SQUEEZE_RISK':
      return {
        label: 'SQUEEZE',
        className: 'border-amber-500/45 bg-amber-500/15 text-amber-400',
      };
    default:
      return {
        label: 'NEUTRAL',
        className:
          'border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-[var(--text-muted)]',
      };
  }
}

/**
 * Interactive Bottom Study Panel for Real-Time Deribit Call/Put/Net Options Drift
 * & Key Wall Hold/Break Confirmation (UX23).
 */
export default function NetDriftPanel({
  data,
  loading = false,
  dataMode = 'LIVE',
  theme = 'dark',
}: NetDriftPanelProps) {
  const canvasHostRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [size, setSize] = useState<{ w: number; h: number }>({ w: 600, h: 140 });
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);

  useEffect(() => {
    const el = canvasHostRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() => {
      const rect = el.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        setSize({ w: Math.floor(rect.width), h: Math.floor(rect.height) });
      }
    });
    ro.observe(el);
    const rect = el.getBoundingClientRect();
    if (rect.width > 0 && rect.height > 0) {
      setSize({ w: Math.floor(rect.width), h: Math.floor(rect.height) });
    }
    return () => ro.disconnect();
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const w = Math.max(120, size.w);
    const h = Math.max(80, size.h);
    const dpr = typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1;
    canvas.width = Math.floor(w * dpr);
    canvas.height = Math.floor(h * dpr);
    canvas.style.width = `${w}px`;
    canvas.style.height = `${h}px`;

    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);

    const pts = data?.series ?? [];
    if (pts.length === 0) return;

    const isLight = theme === 'light';
    const padLeft = 10;
    const padRight = 56;
    const padTop = 14;
    const padBottom = 18;
    const plotW = Math.max(40, w - padLeft - padRight);
    const plotH = Math.max(30, h - padTop - padBottom);

    let minVal = 0;
    let maxVal = 0;
    for (let i = 0; i < pts.length; i += 1) {
      const p = pts[i];
      minVal = Math.min(minVal, p.callDriftUsd, p.putDriftUsd, p.netDriftUsd);
      maxVal = Math.max(maxVal, p.callDriftUsd, p.putDriftUsd, p.netDriftUsd);
    }
    const span = Math.max(1000, maxVal - minVal);
    minVal -= span * 0.1;
    maxVal += span * 0.1;
    const domainSpan = Math.max(1, maxVal - minVal);

    const yForVal = (val: number) =>
      padTop + ((maxVal - val) / domainSpan) * plotH;
    const xForIdx = (idx: number) =>
      pts.length <= 1
        ? padLeft + plotW * 0.5
        : padLeft + (idx / (pts.length - 1)) * plotW;

    // Zero baseline
    const yZero = yForVal(0);
    ctx.save();
    ctx.strokeStyle = isLight ? 'rgba(15, 23, 42, 0.22)' : 'rgba(148, 163, 184, 0.24)';
    ctx.lineWidth = 1;
    ctx.setLineDash([3, 3]);
    ctx.beginPath();
    ctx.moveTo(padLeft, yZero);
    ctx.lineTo(padLeft + plotW, yZero);
    ctx.stroke();
    ctx.restore();

    // Soft Net Drift area fill around zero baseline
    if (pts.length >= 2) {
      ctx.beginPath();
      ctx.moveTo(xForIdx(0), yZero);
      for (let i = 0; i < pts.length; i += 1) {
        ctx.lineTo(xForIdx(i), yForVal(pts[i].netDriftUsd));
      }
      ctx.lineTo(xForIdx(pts.length - 1), yZero);
      ctx.closePath();
      const latestNet = pts[pts.length - 1].netDriftUsd;
      ctx.fillStyle =
        latestNet >= 0 ? 'rgba(240, 185, 11, 0.12)' : 'rgba(244, 63, 94, 0.12)';
      ctx.fill();
    }

    const drawSeries = (
      getter: (pt: NetDriftPoint) => number,
      color: string,
      widthPx: number
    ) => {
      ctx.save();
      ctx.strokeStyle = color;
      ctx.lineWidth = widthPx;
      ctx.lineJoin = 'round';
      ctx.lineCap = 'round';
      ctx.beginPath();
      for (let i = 0; i < pts.length; i += 1) {
        const x = xForIdx(i);
        const y = yForVal(getter(pts[i]));
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      if (pts.length === 1) {
        const x = xForIdx(0);
        const y = yForVal(getter(pts[0]));
        ctx.arc(x, y, 2.5, 0, Math.PI * 2);
      }
      ctx.stroke();
      ctx.restore();
    };

    // Call Drift (#10B981), Put Drift (#F43F5E), Net Drift (#F0B90B)
    drawSeries((p) => p.callDriftUsd, '#10B981', 1.4);
    drawSeries((p) => p.putDriftUsd, '#F43F5E', 1.4);
    drawSeries((p) => p.netDriftUsd, isLight ? '#D97706' : '#F0B90B', 2.2);

    // Right scale labels
    ctx.font = '600 9px "JetBrains Mono", ui-monospace, monospace';
    ctx.fillStyle = isLight ? '#475569' : '#94A3B8';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(formatUsdSigned(maxVal), padLeft + plotW + 6, padTop + 4);
    ctx.fillText('$0', padLeft + plotW + 6, yZero);
    ctx.fillText(formatUsdSigned(minVal), padLeft + plotW + 6, padTop + plotH - 4);

    // Hover crosshair + markers
    if (hoverIdx !== null && pts[hoverIdx]) {
      const pt = pts[hoverIdx];
      const hx = xForIdx(hoverIdx);
      ctx.save();
      ctx.strokeStyle = isLight ? 'rgba(15, 23, 42, 0.35)' : 'rgba(226, 232, 240, 0.35)';
      ctx.lineWidth = 1;
      ctx.setLineDash([2, 2]);
      ctx.beginPath();
      ctx.moveTo(hx, padTop);
      ctx.lineTo(hx, padTop + plotH);
      ctx.stroke();
      ctx.restore();

      const dot = (y: number, col: string) => {
        ctx.fillStyle = col;
        ctx.beginPath();
        ctx.arc(hx, y, 3.2, 0, Math.PI * 2);
        ctx.fill();
      };
      dot(yForVal(pt.callDriftUsd), '#10B981');
      dot(yForVal(pt.putDriftUsd), '#F43F5E');
      dot(yForVal(pt.netDriftUsd), isLight ? '#D97706' : '#F0B90B');
    }

    // Bottom time ticks
    if (pts.length >= 2) {
      const firstT = new Date(pts[0].timestampMs).toISOString().slice(11, 16);
      const midT = new Date(pts[Math.floor(pts.length / 2)].timestampMs)
        .toISOString()
        .slice(11, 16);
      const lastT = new Date(pts[pts.length - 1].timestampMs).toISOString().slice(11, 16);
      ctx.font = '500 8.5px "JetBrains Mono", ui-monospace, monospace';
      ctx.fillStyle = isLight ? '#64748B' : '#64748B';
      ctx.textBaseline = 'bottom';
      ctx.textAlign = 'left';
      ctx.fillText(firstT, padLeft, h - 2);
      ctx.textAlign = 'center';
      ctx.fillText(midT, padLeft + plotW / 2, h - 2);
      ctx.textAlign = 'right';
      ctx.fillText(lastT, padLeft + plotW, h - 2);
    }
  }, [data, size, hoverIdx, theme]);

  if (dataMode === 'DEMO') {
    return (
      <div
        data-testid="net-drift-panel"
        className="flex h-full min-h-0 items-center justify-center px-4 text-center font-mono text-[10px] text-[var(--text-secondary)]"
      >
        Deribit Live Options Net Drift requires LIVE mode (no synthetic options flow is substituted in Demo mode).
      </div>
    );
  }

  if (!data && loading) {
    return (
      <div
        data-testid="net-drift-panel"
        className="flex h-full min-h-0 items-center justify-center px-4 font-mono text-[10px] text-[var(--text-secondary)]"
      >
        Streaming live Deribit BTC option trades…
      </div>
    );
  }

  const pts = data?.series ?? [];
  const activePt = hoverIdx !== null && pts[hoverIdx] ? pts[hoverIdx] : pts[pts.length - 1] ?? null;

  return (
    <div
      data-testid="net-drift-panel"
      className="grid h-full min-h-0 grid-cols-1 divide-y divide-[var(--border-subtle)] bg-[var(--bg-canvas)] md:grid-cols-[1.45fr_1fr] md:divide-x md:divide-y-0"
    >
      {/* Left: Time-Series Cumulative Call, Put & Net Drift Chart */}
      <div className="relative flex min-h-0 flex-col overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-subtle)]/70 px-2.5 py-1 font-mono text-[9.5px]">
          <div className="flex items-center gap-3">
            <span className="inline-flex items-center gap-1 text-emerald-400">
              <span className="h-2 w-2 rounded-full bg-emerald-400" />
              Call Drift {activePt ? formatUsdSigned(activePt.callDriftUsd) : '—'}
            </span>
            <span className="inline-flex items-center gap-1 text-rose-400">
              <span className="h-2 w-2 rounded-full bg-rose-400" />
              Put Drift {activePt ? formatUsdSigned(activePt.putDriftUsd) : '—'}
            </span>
            <span className="inline-flex items-center gap-1 font-bold text-amber-400">
              <span className="h-2 w-2 rounded-full bg-amber-400" />
              Net Drift {activePt ? formatUsdSigned(activePt.netDriftUsd) : '—'}
            </span>
          </div>
          <span className="text-[var(--text-muted)]">
            {data ? `${data.tradeCount} prints · ${data.windowMinutes}m` : 'No trades'}
          </span>
        </div>

        <div
          ref={canvasHostRef}
          className="relative min-h-0 flex-1"
          onPointerMove={(e) => {
            if (!pts.length) return;
            const rect = e.currentTarget.getBoundingClientRect();
            const relX = Math.max(0, Math.min(1, (e.clientX - rect.left - 10) / Math.max(40, rect.width - 66)));
            setHoverIdx(Math.min(pts.length - 1, Math.max(0, Math.round(relX * (pts.length - 1)))));
          }}
          onPointerLeave={() => setHoverIdx(null)}
        >
          <canvas ref={canvasRef} className="block size-full" />
        </div>
      </div>

      {/* Right: Key Level Wall Flow & Hold/Break Confirmation Table */}
      <div
        data-testid="net-drift-wall-table"
        className="flex min-h-0 flex-col overflow-y-auto px-2.5 py-1.5 font-mono text-[9.5px]"
      >
        <div className="mb-1 flex items-center justify-between text-[8.5px] uppercase tracking-wider text-[var(--text-muted)]">
          <span>Wall Options Flow Confirmation</span>
          <span>Hold vs Break</span>
        </div>

        <table className="w-full border-collapse tabular-nums">
          <thead>
            <tr className="border-b border-[var(--border-subtle)]/70 text-left text-[8.5px] text-[var(--text-muted)]">
              <th className="pb-1 pr-2 font-medium">Level</th>
              <th className="pb-1 pr-2 text-right font-medium">Call Δ</th>
              <th className="pb-1 pr-2 text-right font-medium">Put Δ</th>
              <th className="pb-1 text-right font-medium">Status</th>
            </tr>
          </thead>
          <tbody>
            {(data?.wallLevels ?? []).map((wl) => {
              const badge = verdictMeta(wl.verdict);
              return (
                <tr
                  key={wl.id}
                  title={wl.reason}
                  className="border-b border-[var(--border-subtle)]/40 text-[var(--text-primary)] last:border-b-0"
                >
                  <td className="py-1 pr-2">
                    <div className="font-sans text-[9.5px] font-semibold">{wl.label}</div>
                    <div className="text-[8.5px] text-[var(--text-muted)]">
                      ${wl.strike.toLocaleString()} ({wl.distancePct >= 0 ? '+' : ''}
                      {wl.distancePct}%)
                    </div>
                  </td>
                  <td
                    className={`py-1 pr-2 text-right font-semibold ${
                      wl.netCallDriftUsd >= 0 ? 'text-emerald-400' : 'text-rose-400'
                    }`}
                  >
                    {wl.tradeCount > 0 ? formatUsdSigned(wl.netCallDriftUsd) : '—'}
                  </td>
                  <td
                    className={`py-1 pr-2 text-right font-semibold ${
                      wl.netPutDriftUsd >= 0 ? 'text-rose-400' : 'text-emerald-400'
                    }`}
                  >
                    {wl.tradeCount > 0 ? formatUsdSigned(wl.netPutDriftUsd) : '—'}
                  </td>
                  <td className="py-1 text-right">
                    <span
                      className={`inline-block rounded border px-1.5 py-0.5 text-[8px] font-bold ${badge.className}`}
                    >
                      {badge.label}
                    </span>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
