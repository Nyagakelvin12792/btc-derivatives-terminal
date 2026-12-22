'use client';

import React, { forwardRef, useEffect, useImperativeHandle, useRef } from 'react';
import { Settings2 } from 'lucide-react';
import { type TradingSessionBox } from '../../lib/orderflow/trading-sessions';
import type { LuxSessionsResult } from '../../lib/orderflow/lux-sessions';
import type { LuxOutlineStyle, LuxSessionsSettings } from '../../lib/orderflow/lux-sessions-settings';
import { hexToRgba } from './profile-canvas-utils';

export interface TradingSessionsOverlayHandle {
  draw: () => void;
}

export interface TradingSessionsOverlayProps {
  sessions: TradingSessionBox[];
  luxResult?: LuxSessionsResult | null;
  luxSettings?: LuxSessionsSettings;
  theme?: 'dark' | 'light';
  onOpenSettings?: () => void;
  timeToX: (timeSec: number) => number | null;
  priceToY: (price: number) => number | null;
  lastBarX?: number | null;
  showHighLowLines?: boolean;
  showOpeningRange?: boolean;
  width: number;
  height: number;
  visible?: boolean;
  isInteracting?: boolean;
}

function dashForOutline(style: LuxOutlineStyle): number[] {
  switch (style) {
    case 'DASHED':
      return [5, 4];
    case 'DOTTED':
      return [1.5, 3];
    default:
      return [];
  }
}

function formatCompactSessionVol(vol: number): string {
  if (!Number.isFinite(vol) || vol <= 0) return '0';
  if (vol >= 1_000_000) return `${(vol / 1_000_000).toFixed(1)}M`;
  if (vol >= 1_000) return `${(vol / 1_000).toFixed(1)}K`;
  return vol.toFixed(0);
}

/**
 * LuxAlgo-style minimalist Sessions renderer + Statistical Dashboard (UX22).
 * Keeps legacy `sessions` fallback intact for unit tests and backward compatibility.
 */
const TradingSessionsOverlay = forwardRef<
  TradingSessionsOverlayHandle,
  TradingSessionsOverlayProps
>(function TradingSessionsOverlay(props, ref) {
  const {
    sessions,
    luxResult,
    luxSettings,
    theme = 'dark',
    onOpenSettings,
    timeToX,
    priceToY,
    width,
    height,
    visible = true,
  } = props;

  const [expanded, setExpanded] = React.useState<boolean | undefined>();
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const latestPropsRef = useRef(props);

  useEffect(() => {
    latestPropsRef.current = props;
  });

  const drawSessions = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const p = latestPropsRef.current;
    const w = Math.max(1, Math.floor(p.width));
    const h = Math.max(1, Math.floor(p.height));
    const dpr = typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1;

    const targetW = Math.floor(w * dpr);
    const targetH = Math.floor(h * dpr);
    if (canvas.width !== targetW || canvas.height !== targetH) {
      canvas.width = targetW;
      canvas.height = targetH;
      canvas.style.width = `${w}px`;
      canvas.style.height = `${h}px`;
    }

    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);

    const cfg = p.luxSettings;
    if (!p.visible || (cfg && !cfg.enabled) || w < 100 || h < 60) return;

    const plotBottom = h - 26;
    const isLight = p.theme === 'light';

    // Prefer LuxAlgo computed result whenever supplied
    if (p.luxResult && cfg) {
      const res = p.luxResult;

      // 1. Daily Dividers (minimalist vertical dashed lines + weekday badges)
      if (cfg.showDailyDividers) {
        for (let i = 0; i < res.dailyDividers.length; i += 1) {
          const div = res.dailyDividers[i];
          const x = p.timeToX(div.timeSec);
          if (x === null || x < 4 || x > w - 72) continue;

          ctx.save();
          ctx.strokeStyle = isLight ? 'rgba(15, 23, 42, 0.14)' : 'rgba(148, 163, 184, 0.16)';
          ctx.lineWidth = 1;
          ctx.setLineDash([3, 4]);
          ctx.beginPath();
          ctx.moveTo(x, 6);
          ctx.lineTo(x, plotBottom);
          ctx.stroke();
          ctx.restore();

          ctx.font = '600 9px "JetBrains Mono", ui-monospace, monospace';
          ctx.fillStyle = isLight ? 'rgba(51, 65, 85, 0.72)' : 'rgba(148, 163, 184, 0.65)';
          ctx.textAlign = 'left';
          ctx.textBaseline = 'bottom';
          ctx.fillText(div.weekdayLabel, x + 4, plotBottom - 4);
        }
      }

      // 2. Session Start Dividers
      if (cfg.showSessionDividers) {
        for (let i = 0; i < res.sessionDividers.length; i += 1) {
          const div = res.sessionDividers[i];
          const x = p.timeToX(div.timeSec);
          if (x === null || x < 4 || x > w - 72) continue;

          ctx.save();
          ctx.strokeStyle = hexToRgba(div.color, isLight ? 0.24 : 0.28);
          ctx.lineWidth = 1;
          ctx.setLineDash([2, 3]);
          ctx.beginPath();
          ctx.moveTo(x, 8);
          ctx.lineTo(x, plotBottom);
          ctx.stroke();
          ctx.restore();
        }
      }

      // 3. London + New York Overlap Killzone highlight
      if (cfg.showOverlapHighlight) {
        for (let i = 0; i < res.overlaps.length; i += 1) {
          const ov = res.overlaps[i];
          const x1 = p.timeToX(ov.startSec);
          const x2 = p.timeToX(ov.endSec);
          const yHigh = p.priceToY(ov.high);
          const yLow = p.priceToY(ov.low);
          if (x1 === null || x2 === null || yHigh === null || yLow === null) continue;
          const left = Math.min(x1, x2);
          const right = Math.max(x1, x2);
          if (right < 0 || left > w - 70 || right - left < 4) continue;
          const top = Math.min(yHigh, yLow);
          const boxH = Math.max(2, Math.abs(yLow - yHigh));

          ctx.fillStyle = isLight ? 'rgba(139, 92, 246, 0.08)' : 'rgba(139, 92, 246, 0.09)';
          ctx.fillRect(left, top, right - left, boxH);
        }
      }

      // 4. LuxAlgo Minimalist Session Range Boxes + Trendlines + Mean + VWAP
      const dash = dashForOutline(cfg.rangeOutlineStyle);
      const fillAlpha = Math.max(0, Math.min(0.5, cfg.fillOpacity / 100));
      const placedHeaders: Array<{ x1: number; x2: number; y: number }> = [];

      for (let i = 0; i < res.boxes.length; i += 1) {
        const box = res.boxes[i];
        const x1 = p.timeToX(box.startSec);
        const x2 = p.timeToX(box.endSec);
        const yTop = p.priceToY(box.high);
        const yBot = p.priceToY(box.low);
        if (x1 === null || x2 === null || yTop === null || yBot === null) continue;

        const left = Math.min(x1, x2);
        const right = Math.max(left + 4, Math.max(x1, x2));
        if (right < 0 || left > w - 68) continue;

        const top = Math.min(yTop, yBot);
        const boxH = Math.max(3, Math.abs(yBot - yTop));
        const boxW = right - left;

        if (box.showRange) {
          if (cfg.showFill && fillAlpha > 0) {
            ctx.fillStyle = hexToRgba(box.color, fillAlpha);
            ctx.fillRect(left, top, boxW, boxH);
          }

          if (cfg.showBorder) {
            ctx.save();
            ctx.strokeStyle = hexToRgba(box.color, isLight ? 0.65 : 0.72);
            ctx.lineWidth = cfg.borderWidth;
            ctx.setLineDash(dash);
            ctx.strokeRect(left + 0.5, top + 0.5, Math.max(1, boxW - 1), Math.max(1, boxH - 1));
            ctx.restore();
          }
        }

        // Open price reference line
        if (cfg.showOpenRangeLine) {
          const yOpen = p.priceToY(box.open);
          if (yOpen !== null) {
            ctx.save();
            ctx.strokeStyle = hexToRgba(box.color, 0.45);
            ctx.lineWidth = 1;
            ctx.setLineDash([1.5, 2.5]);
            ctx.beginPath();
            ctx.moveTo(left, yOpen);
            ctx.lineTo(right, yOpen);
            ctx.stroke();
            ctx.restore();
          }
        }

        // 50% Mean / Equilibrium dashed line
        if (box.showMean) {
          const yMean = p.priceToY(box.mean);
          if (yMean !== null) {
            ctx.save();
            ctx.strokeStyle = hexToRgba(box.color, isLight ? 0.55 : 0.5);
            ctx.lineWidth = 1;
            ctx.setLineDash([4, 3]);
            ctx.beginPath();
            ctx.moveTo(left, yMean);
            ctx.lineTo(right, yMean);
            ctx.stroke();
            ctx.restore();
          }
        }

        // Open -> Close Trendline
        if (box.showTrendline) {
          const yOpen = p.priceToY(box.open);
          const yClose = p.priceToY(box.close);
          if (yOpen !== null && yClose !== null) {
            ctx.save();
            ctx.strokeStyle = hexToRgba(box.color, 0.85);
            ctx.lineWidth = 1.25;
            ctx.setLineDash([2, 2]);
            ctx.beginPath();
            ctx.moveTo(left, yOpen);
            ctx.lineTo(right, yClose);
            ctx.stroke();
            ctx.restore();
          }
        }

        // Intra-session resetting VWAP curve
        if (box.showVwap && box.vwapPoints.length >= 2) {
          ctx.save();
          ctx.strokeStyle = hexToRgba(box.color, 0.92);
          ctx.lineWidth = 1.4;
          ctx.beginPath();
          let started = false;
          for (let v = 0; v < box.vwapPoints.length; v += 1) {
            const pt = box.vwapPoints[v];
            const vx = p.timeToX(pt.timeSec);
            const vy = p.priceToY(pt.vwap);
            if (vx === null || vy === null) continue;
            if (!started) {
              ctx.moveTo(vx, vy);
              started = true;
            } else {
              ctx.lineTo(vx, vy);
            }
          }
          if (started) ctx.stroke();
          ctx.restore();
        }

        // Minimalist LuxAlgo inline header pill above the session range
        if (box.showLabel && boxW >= 34 && top >= 14) {
          const pctDelta =
            box.open > 0 ? ((box.close - box.open) / box.open) * 100 : 0;
          const shortCode =
            box.sessionId === 'NEW_YORK'
              ? 'NY'
              : box.sessionId === 'LONDON'
                ? 'LON'
                : box.sessionId === 'TOKYO'
                  ? 'TKY'
                  : 'SYD';
          const baseName = boxW >= 96 ? box.label : shortCode;
          const labelText =
            boxW >= 110
              ? `${baseName} ${pctDelta >= 0 ? '+' : ''}${pctDelta.toFixed(2)}%`
              : baseName;

          ctx.font = '600 9.5px "Inter", system-ui, sans-serif';
          const textW = ctx.measureText(labelText).width;
          const headerRight = left + textW + 12;
          let labelY = Math.max(10, top - 4);
          const collides = (candidateY: number) =>
            placedHeaders.some(
              (h) => Math.abs(h.y - candidateY) < 12 && left < h.x2 + 6 && headerRight > h.x1 - 4
            );
          if (collides(labelY) || (box.sessionId === 'NEW_YORK' && collides(top - 4))) {
            labelY = top + 12;
          }

          if (headerRight < w - 68 && !collides(labelY)) {
            placedHeaders.push({ x1: left, x2: headerRight, y: labelY });

            ctx.fillStyle = box.color;
            ctx.beginPath();
            ctx.arc(left + 4, labelY - 4, 2.3, 0, Math.PI * 2);
            ctx.fill();

            ctx.fillStyle = isLight ? 'rgba(15, 23, 42, 0.88)' : hexToRgba(box.color, 0.95);
            ctx.textAlign = 'left';
            ctx.textBaseline = 'bottom';
            ctx.fillText(labelText, left + 9, labelY);
          }
        }
      }
      return;
    }

    // Legacy fallback renderer (preserved for unit test / direct calls)
    for (let i = 0; i < p.sessions.length; i += 1) {
      const box = p.sessions[i];
      const x1 = p.timeToX(box.startTime);
      const x2 = p.timeToX(box.endTime);
      const y1 = p.priceToY(box.high);
      const y2 = p.priceToY(box.low);
      if (x1 === null || x2 === null || y1 === null || y2 === null) continue;
      const left = Math.min(x1, x2);
      const right = Math.max(left + 4, Math.max(x1, x2));
      if (right < 0 || left > w - 64) continue;
      const top = Math.min(y1, y2);
      const boxH = Math.max(3, Math.abs(y2 - y1));

      ctx.fillStyle = box.fillColor;
      ctx.fillRect(left, top, right - left, boxH);
      ctx.save();
      ctx.strokeStyle = box.borderColor;
      ctx.lineWidth = 1;
      ctx.setLineDash([3, 3]);
      ctx.strokeRect(left + 0.5, top + 0.5, Math.max(1, right - left - 1), Math.max(1, boxH - 1));
      ctx.restore();

      ctx.font = '600 9px "Inter", sans-serif';
      ctx.fillStyle = box.tagColor;
      ctx.textAlign = 'left';
      ctx.textBaseline = 'bottom';
      ctx.fillText(box.label, left + 4, Math.max(10, top - 2));
    }
  };

  useImperativeHandle(ref, () => ({
    draw: drawSessions,
  }));

  useEffect(() => {
    drawSessions();
  }, [sessions, luxResult, luxSettings, theme, width, height, visible]);

  const showDashboard =
    Boolean(visible) &&
    Boolean(luxSettings?.enabled) &&
    luxSettings?.dashboardMode !== 'NONE' &&
    Boolean(luxResult && luxResult.dashboardRows.length > 0);

  const posClass =
    luxSettings?.dashboardPosition === 'TOP_RIGHT'
      ? 'right-[185px] top-[34px]'
      : luxSettings?.dashboardPosition === 'TOP_LEFT'
        ? 'left-[284px] top-[34px]'
        : luxSettings?.dashboardPosition === 'BOTTOM_RIGHT'
          ? 'right-[185px] bottom-9'
          : 'left-3 bottom-[68px]';

  return (
    <div
      data-testid="trading-sessions-overlay"
      className="pointer-events-none absolute inset-0 z-[10]"
    >
      <canvas ref={canvasRef} className="pointer-events-none absolute inset-0" />

      {showDashboard && luxResult && luxSettings && (
        <div
          data-testid="lux-sessions-dashboard" data-expanded={expanded}
          className={`pointer-events-auto absolute ${posClass} z-[21] rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)]/86 px-2.5 py-1.5 text-[10px] shadow-md backdrop-blur-md select-none`}
        >
          <div className="mb-1 flex items-center justify-between gap-4 border-b border-[var(--border-subtle)]/70 pb-1">
            <button type="button" aria-label="Expand or collapse sessions" className="font-mono text-[9.5px] font-semibold tracking-wider text-[var(--text-secondary)] uppercase"
              onClick={()=>setExpanded(prev=>!(prev ?? window.matchMedia('(min-width: 768px)').matches))}>
              Lux Sessions · {luxSettings.timezone} ⌄
            </button>
            {onOpenSettings && (
              <button
                type="button"
                data-testid="lux-dashboard-settings-btn"
                onClick={onOpenSettings}
                title="LuxAlgo Session Settings"
                className="rounded p-0.5 text-[var(--text-muted)] hover:bg-[var(--bg-elevated)] hover:text-[var(--accent)] cursor-pointer"
              >
                <Settings2 className="h-3 w-3" />
              </button>
            )}
          </div>

          <table className="w-full border-collapse font-mono text-[9.5px]">
            <thead>
              <tr className="text-left text-[8.5px] text-[var(--text-muted)]">
                <th className="pr-3 pb-0.5 font-medium">Session</th>
                <th className="pr-3 pb-0.5 font-medium">Status</th>
                <th className="pr-3 pb-0.5 font-medium">Trend</th>
                <th className="pb-0.5 text-right font-medium">Vol σ</th>
                {luxSettings.dashboardMode === 'ADVANCED' && (
                  <>
                    <th className="pl-3 pb-0.5 text-right font-medium">Vol</th>
                    <th className="pl-3 pb-0.5 text-right font-medium">Mean</th>
                  </>
                )}
              </tr>
            </thead>
            <tbody>
              {luxResult.dashboardRows
                .filter((r) => r.enabled)
                .map((row) => (
                  <tr
                    key={row.sessionId}
                    className="border-t border-[var(--border-subtle)]/35 text-[var(--text-primary)]"
                  >
                    <td className="py-0.5 pr-3">
                      <span className="inline-flex items-center gap-1.5">
                        <span
                          className="h-1.5 w-1.5 rounded-full"
                          style={{ backgroundColor: row.color }}
                        />
                        <span className="font-sans text-[10px] font-medium">{row.label}</span>
                      </span>
                    </td>
                    <td className="py-0.5 pr-3 text-[var(--text-secondary)]">
                      <span
                        className={
                          row.status === 'ACTIVE'
                            ? 'text-emerald-400 font-semibold'
                            : row.status === 'NEXT'
                              ? 'text-amber-400'
                              : 'text-[var(--text-muted)]'
                        }
                      >
                        {row.status === 'ACTIVE' ? 'Live' : row.statusTimer}
                      </span>
                    </td>
                    <td
                      className={`py-0.5 pr-3 font-semibold ${
                        row.trend === 'BULL'
                          ? 'text-emerald-400'
                          : row.trend === 'BEAR'
                            ? 'text-rose-400'
                            : 'text-[var(--text-muted)]'
                      }`}
                    >
                      {row.changePct >= 0 ? '▲' : '▼'} {Math.abs(row.changePct).toFixed(2)}%
                    </td>
                    <td className="py-0.5 text-right text-[var(--text-secondary)]">
                      {row.volatilitySigmaPct.toFixed(2)}%
                    </td>
                    {luxSettings.dashboardMode === 'ADVANCED' && (
                      <>
                        <td className="py-0.5 pl-3 text-right text-[var(--text-secondary)]">
                          {formatCompactSessionVol(row.volume)}
                        </td>
                        <td className="py-0.5 pl-3 text-right text-[var(--text-secondary)]">
                          {row.mean !== null ? `$${Math.round(row.mean).toLocaleString()}` : '—'}
                        </td>
                      </>
                    )}
                  </tr>
                ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
});

export default TradingSessionsOverlay;
