'use client';

import React, { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react';
import { ChevronDown, ChevronUp } from 'lucide-react';
import type {
  AmtDeltaScope,
  AmtDeltaSettings,
  AmtDeltaTapeResult,
  AmtExpansionState,
  AmtPushLineState,
} from '../../lib/indicators/amt-delta-tape';
import { hexToRgba } from './profile-canvas-utils';

export interface RightScaleAmtDeltaStripHandle {
  draw: () => void;
}

export interface RightScaleAmtDeltaStripProps {
  theme: 'dark' | 'light';
  width: number;
  height: number;
  priceToY: (price: number) => number | null;
  timeToX: (timeSec: number) => number | null;
  amtDataRef: React.MutableRefObject<AmtDeltaTapeResult | null>;
  amtSnapshot: AmtDeltaTapeResult | null;
  settings: AmtDeltaSettings;
  onSettingsChange: (next: AmtDeltaSettings) => void;
  rightGutterPx?: number;
}

function formatCompactSigned(v: number): string {
  const abs = Math.abs(v);
  const sign = v > 0 ? '+' : v < 0 ? '-' : '';
  if (abs >= 1_000_000) return `${sign}${(abs / 1_000_000).toFixed(1)}M`;
  if (abs >= 1_000) return `${sign}${(abs / 1_000).toFixed(1)}K`;
  if (abs >= 100) return `${sign}${abs.toFixed(0)}`;
  if (abs >= 1) return `${sign}${abs.toFixed(1)}`;
  return `${sign}${abs.toFixed(2)}`;
}

function formatStateMeta(state: AmtExpansionState): {
  label: string;
  toneClass: string;
} {
  switch (state) {
    case 'EXPANDING_BUY':
      return { label: 'EXP BUY', toneClass: 'text-emerald-400 bg-emerald-500/15 border-emerald-500/35' };
    case 'EXPANDING_SELL':
      return { label: 'EXP SELL', toneClass: 'text-rose-400 bg-rose-500/15 border-rose-500/35' };
    case 'ABSORBING_BID':
      return { label: 'ABS BID', toneClass: 'text-cyan-400 bg-cyan-500/15 border-cyan-500/35' };
    case 'ABSORBING_ASK':
      return { label: 'ABS ASK', toneClass: 'text-amber-400 bg-amber-500/15 border-amber-500/35' };
    case 'REJECTING_HIGH':
      return { label: 'REJ HIGH', toneClass: 'text-rose-400 bg-rose-500/15 border-rose-500/35' };
    case 'REJECTING_LOW':
      return { label: 'REJ LOW', toneClass: 'text-emerald-400 bg-emerald-500/15 border-emerald-500/35' };
    default:
      return { label: 'BALANCED', toneClass: 'text-[var(--text-secondary)] bg-[var(--bg-elevated)] border-[var(--border-subtle)]' };
  }
}

function resolvePushLineStyle(state: AmtPushLineState, isLight: boolean): {
  color: string;
  width: number;
  isFlip: boolean;
} {
  switch (state) {
    case 'REVISIT_NEW_MAX':
      return { color: isLight ? '#059669' : '#00F5A0', width: 2, isFlip: true };
    case 'REVISIT_NEW_MIN':
      return { color: isLight ? '#DC2626' : '#FF2E5B', width: 2, isFlip: true };
    case 'REVISIT_ABSORB_BUY':
      return { color: '#06B6D4', width: 1.6, isFlip: false };
    case 'REVISIT_ABSORB_SELL':
      return { color: '#F59E0B', width: 1.6, isFlip: false };
    case 'BUY_EXTREME':
      return { color: '#10B981', width: 1.4, isFlip: false };
    case 'SELL_EXTREME':
      return { color: '#F43F5E', width: 1.4, isFlip: false };
    default:
      return { color: 'rgba(148,163,184,0.45)', width: 1.1, isFlip: false };
  }
}

/**
 * Pinned Right-Scale Live AMT Delta Strip + Daily/Weekly Buyer/Seller Trace (UX22).
 * Renders aligned to Lightweight Charts' right price axis with zero-allocation imperative draw loop.
 */
const RightScaleAmtDeltaStrip = forwardRef<
  RightScaleAmtDeltaStripHandle,
  RightScaleAmtDeltaStripProps
>(function RightScaleAmtDeltaStrip(
  {
    theme,
    width,
    height,
    priceToY,
    timeToX,
    amtDataRef,
    amtSnapshot,
    settings,
    onSettingsChange,
    rightGutterPx = 70,
  },
  ref
) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [hudExpanded, setHudExpanded] = useState(false);

  const latestRef = useRef({
    theme,
    width,
    height,
    priceToY,
    timeToX,
    settings,
    rightGutterPx,
  });

  useEffect(() => {
    latestRef.current = {
      theme,
      width,
      height,
      priceToY,
      timeToX,
      settings,
      rightGutterPx,
    };
  });

  const drawCanvas = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const p = latestRef.current;
    const data = amtDataRef.current;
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

    if (!p.settings.enabled || !data || w < 180 || h < 80) return;

    const plotBottom = h - 26;
    const axisRightX = Math.max(180, w - p.rightGutterPx);
    const stripWidth = p.settings.stripWidthPx;

    const bullColor = '#10B981';
    const bearColor = '#F43F5E';
    const guideStroke = p.theme === 'dark' ? 'rgba(148,163,184,0.18)' : 'rgba(15,23,42,0.14)';

    // Vertical spine flush against the price axis
    ctx.strokeStyle = guideStroke;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(axisRightX - 0.5, 4);
    ctx.lineTo(axisRightX - 0.5, plotBottom);
    ctx.stroke();

    // 1. Price-aligned Developing Delta Histogram + Ghost Retraction + Push-Line Contour
    const maxScale = Math.max(1e-6, data.maxPeakExtent || data.maxAbsDelta);
    const usableBarSpan = Math.max(18, stripWidth - 6);
    const pushSegments: Array<{
      yTop: number;
      yBot: number;
      pushX: number;
      state: AmtPushLineState;
      isFlip: boolean;
    }> = [];

    for (let i = 0; i < data.rows.length; i += 1) {
      const row = data.rows[i];
      const yTop = p.priceToY(row.priceHigh);
      const yBot = p.priceToY(row.priceLow);
      if (yTop === null || yBot === null) continue;
      if (yBot < 0 || yTop > plotBottom) continue;

      const rowY = Math.max(0, Math.min(yTop, yBot));
      const rowYBottom = Math.min(plotBottom, Math.max(yTop, yBot));
      const rowH = Math.max(2, Math.abs(rowYBottom - rowY) - 1);

      const barFrac = Math.min(1, Math.abs(row.netDelta) / maxScale);
      const barW = Math.max(2, barFrac * usableBarSpan);
      const barLeftX = axisRightX - 2 - barW;

      const peakFrac = Math.min(1, Math.max(barFrac, row.peakAbsExtent / maxScale));
      const pushW = Math.max(barW, peakFrac * usableBarSpan);
      const pushX = axisRightX - 2 - pushW;

      const isPos = row.netDelta >= 0;
      const baseColor = isPos ? bullColor : bearColor;

      // Ghost retraction trail showing absorbed/retracted orderflow inside pushed peak
      if (p.settings.showPushLine !== false && barLeftX - pushX >= 1.5) {
        const trailColor =
          row.pushLineState === 'REVISIT_ABSORB_BUY' || row.pushLineState === 'SELL_EXTREME'
            ? '#06B6D4'
            : '#F59E0B';
        ctx.fillStyle = hexToRgba(trailColor, p.theme === 'light' ? 0.16 : 0.18);
        ctx.fillRect(pushX, rowY, barLeftX - pushX, rowH);
      }

      // Developing cumulative delta bar
      ctx.fillStyle = hexToRgba(baseColor, p.theme === 'light' ? 0.34 : 0.3);
      ctx.fillRect(barLeftX, rowY, barW, rowH);

      // Live delta-change (ΔΔ) expansion inner core
      if (Math.abs(row.recentDeltaChange) > 0) {
        const pulseFrac = Math.min(1, Math.abs(row.recentDeltaChange) / maxScale);
        const pulseW = Math.max(2, Math.min(barW, pulseFrac * usableBarSpan));
        const pulseColor = row.recentDeltaChange >= 0 ? bullColor : bearColor;
        ctx.fillStyle = hexToRgba(pulseColor, 0.88);
        ctx.fillRect(
          axisRightX - 2 - pulseW,
          rowY + Math.max(0, rowH * 0.22),
          pulseW,
          Math.max(1.5, rowH * 0.56)
        );
      }

      if (p.settings.showPushLine !== false && row.totalVolume > 0) {
        pushSegments.push({
          yTop: rowY,
          yBot: rowYBottom,
          pushX,
          state: row.pushLineState,
          isFlip:
            row.pushLineState === 'REVISIT_NEW_MAX' || row.pushLineState === 'REVISIT_NEW_MIN',
        });
      }

      // Absorption / Rejection callout pill
      if (p.settings.showAbsorptionBadges && row.signal !== 'NONE' && rowH >= 5) {
        const tag =
          row.signal === 'ABSORPTION_BID'
            ? 'ABS+'
            : row.signal === 'ABSORPTION_ASK'
              ? 'ABS-'
              : row.signal === 'REJECTION_HIGH'
                ? 'REJ↑'
                : 'REJ↓';
        const pillColor =
          row.signal === 'ABSORPTION_BID'
            ? '#06B6D4'
            : row.signal === 'ABSORPTION_ASK'
              ? '#F59E0B'
              : row.signal === 'REJECTION_HIGH'
                ? '#F43F5E'
                : '#10B981';

        ctx.font = '600 8.5px "JetBrains Mono", ui-monospace, monospace';
        const pillW = ctx.measureText(tag).width + 6;
        const leftMostEdge = p.settings.showPushLine !== false ? Math.min(barLeftX, pushX) : barLeftX;
        const pillX = Math.max(12, leftMostEdge - pillW - 5);
        const pillY = rowY + rowH / 2 - 6;

        ctx.fillStyle = hexToRgba(pillColor, p.theme === 'dark' ? 0.22 : 0.14);
        ctx.strokeStyle = hexToRgba(pillColor, 0.72);
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.roundRect(pillX, pillY, pillW, 12, 3);
        ctx.fill();
        ctx.stroke();

        ctx.fillStyle = pillColor;
        ctx.textAlign = 'left';
        ctx.textBaseline = 'middle';
        ctx.fillText(tag, pillX + 3, pillY + 6.5);
      }
    }

    // 1b. Draw Continuous Historical Push-Line Contour & Revisit Max/Min Flip Nodes
    if (p.settings.showPushLine !== false && pushSegments.length > 0) {
      pushSegments.sort((a, b) => a.yTop - b.yTop);
      for (let i = 0; i < pushSegments.length; i += 1) {
        const seg = pushSegments[i];
        const prev = i > 0 ? pushSegments[i - 1] : null;
        const style = resolvePushLineStyle(seg.state, p.theme === 'light');

        ctx.save();
        ctx.strokeStyle = style.color;
        ctx.lineWidth = style.width;
        ctx.lineJoin = 'round';
        ctx.lineCap = 'round';
        ctx.beginPath();
        if (prev && Math.abs(seg.yTop - prev.yBot) <= 6) {
          ctx.moveTo(prev.pushX, prev.yBot);
          ctx.lineTo(seg.pushX, seg.yTop);
        } else {
          ctx.moveTo(seg.pushX, seg.yTop);
        }
        ctx.lineTo(seg.pushX, seg.yBot);
        ctx.stroke();

        if (style.isFlip) {
          const midY = (seg.yTop + seg.yBot) / 2;
          ctx.fillStyle = style.color;
          ctx.beginPath();
          ctx.arc(seg.pushX, midY, 1.8, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.restore();
      }
    }

    // 2. Compact Daily & Weekly Range Reference Levels right beside the strip (when enabled)
    const drawRangeLevel = (
      price: number,
      tag: string,
      color: string,
      dashed: number[],
      extentPx: number
    ) => {
      const y = p.priceToY(price);
      if (y === null || y < 8 || y > plotBottom - 8) return;
      const startX = Math.max(16, axisRightX - extentPx);

      ctx.save();
      ctx.strokeStyle = hexToRgba(color, 0.6);
      ctx.lineWidth = 1;
      ctx.setLineDash(dashed);
      ctx.beginPath();
      ctx.moveTo(startX, y);
      ctx.lineTo(axisRightX - 2, y);
      ctx.stroke();
      ctx.restore();

      ctx.font = '600 8px "JetBrains Mono", ui-monospace, monospace';
      const labelW = ctx.measureText(tag).width + 5;
      const labelX = Math.max(12, startX - labelW - 3);
      ctx.fillStyle = p.theme === 'dark' ? 'rgba(13, 18, 28, 0.86)' : 'rgba(255, 255, 255, 0.9)';
      ctx.strokeStyle = hexToRgba(color, 0.5);
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.roundRect(labelX, y - 5.5, labelW, 11, 3);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = color;
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillText(tag, labelX + 2.5, y);
    };

    if (p.settings.showDailyRangeTrace && data.dailyRange) {
      const dExtent = stripWidth + 24;
      drawRangeLevel(data.dailyRange.high, 'D-H', '#38BDF8', [4, 3], dExtent);
      drawRangeLevel(data.dailyRange.eq, 'D-EQ', '#94A3B8', [2, 3], dExtent);
      drawRangeLevel(data.dailyRange.low, 'D-L', '#38BDF8', [4, 3], dExtent);
    }

    if (p.settings.showWeeklyRangeTrace && data.weeklyRange) {
      const wExtent = stripWidth + 36;
      drawRangeLevel(data.weeklyRange.high, 'W-H', '#F59E0B', [2, 2], wExtent);
      drawRangeLevel(data.weeklyRange.eq, 'W-EQ', '#D97706', [1, 3], wExtent);
      drawRangeLevel(data.weeklyRange.low, 'W-L', '#F59E0B', [2, 2], wExtent);
    }

    // 3. Buyer/Seller Range Trace Events on visible candles (when D or W trace enabled)
    if (p.settings.showDailyRangeTrace || p.settings.showWeeklyRangeTrace) {
      for (let i = 0; i < data.rangeTraceEvents.length; i += 1) {
        const ev = data.rangeTraceEvents[i];
        const x = p.timeToX(ev.timeSec);
        const y = p.priceToY(ev.price);
        if (x === null || y === null) continue;
        if (x < 24 || x > axisRightX - 18 || y < 12 || y > plotBottom - 12) continue;

        const evColor = ev.side === 'BUYERS' ? '#10B981' : '#F43F5E';
        ctx.save();
        ctx.translate(x, y);
        ctx.rotate(Math.PI / 4);
        ctx.fillStyle = evColor;
        ctx.strokeStyle = p.theme === 'dark' ? '#090D16' : '#FFFFFF';
        ctx.lineWidth = 1;
        ctx.fillRect(-3, -3, 6, 6);
        ctx.strokeRect(-3, -3, 6, 6);
        ctx.restore();

        if (p.settings.showAbsorptionBadges) {
          const actionShort = ev.action === 'ABSORPTION' ? 'ABS' : ev.action === 'REJECTION' ? 'REJ' : 'ACC';
          const badge = `${ev.levelTag}·${ev.side === 'BUYERS' ? 'B' : 'S'}:${actionShort}`;
          ctx.font = '600 8px "JetBrains Mono", ui-monospace, monospace';
          ctx.fillStyle = evColor;
          ctx.textAlign = 'center';
          ctx.textBaseline = 'bottom';
          ctx.fillText(badge, x, y - 5);
        }
      }
    }

    // 4. Subtle live price spine tick across the strip
    const latestY = p.priceToY(data.latestPrice);
    if (latestY !== null && latestY >= 8 && latestY <= plotBottom - 8) {
      const deltaColor = data.deltaChange >= 0 ? bullColor : bearColor;
      ctx.strokeStyle = hexToRgba(deltaColor, 0.72);
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(Math.max(12, axisRightX - stripWidth), latestY);
      ctx.lineTo(axisRightX - 1, latestY);
      ctx.stroke();
    }
  };

  useImperativeHandle(ref, () => ({
    draw: drawCanvas,
  }));

  useEffect(() => {
    drawCanvas();
  }, [theme, width, height, settings, amtSnapshot]);

  const activeData = amtSnapshot;
  const stateMeta = formatStateMeta(activeData?.expansionState ?? 'NEUTRAL');

  const setScope = (scope: AmtDeltaScope) => {
    onSettingsChange({ ...settings, enabled: true, scope });
  };

  return (
    <>
      <canvas
        ref={canvasRef}
        data-testid="right-scale-amt-canvas"
        className="pointer-events-none absolute inset-0 z-[13]"
      />

      {settings.enabled && (
        <div
          data-testid="amt-right-scale-hud"
          className="pointer-events-auto absolute right-[76px] top-2 z-20 flex flex-col gap-1 select-none"
        >
          <div
            className={`rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)]/86 shadow-sm backdrop-blur-md ${
              hudExpanded ? 'px-2.5 py-1.5' : 'px-2 py-0.5'
            }`}
          >
            <div className="flex items-center justify-between gap-1.5">
              <button
                type="button"
                data-testid="amt-hud-expand-toggle"
                onClick={() => setHudExpanded((v) => !v)}
                className="flex items-center gap-1.5 text-[9.5px] font-semibold tracking-wide text-[var(--text-primary)] cursor-pointer"
                title={hudExpanded ? 'Collapse AMT telemetry' : 'Expand AMT tape controls'}
              >
                <span className="font-mono text-[9px] text-[var(--text-muted)]">AMT</span>
                <span className={`rounded border px-1 py-0.2 font-mono text-[8.5px] font-semibold ${stateMeta.toneClass}`}>
                  {stateMeta.label}
                </span>
                {!hudExpanded && (
                  <span className="font-mono text-[8.5px] text-[var(--text-secondary)]">
                    {settings.scope === 'DAILY' ? 'DAY' : settings.scope === 'WEEKLY' ? 'WK' : 'LIVE'}
                  </span>
                )}
                {hudExpanded ? (
                  <ChevronUp className="h-3 w-3 text-[var(--text-muted)]" />
                ) : (
                  <ChevronDown className="h-3 w-3 text-[var(--text-muted)]" />
                )}
              </button>

              {hudExpanded && (
                <div className="flex items-center rounded border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-0.5 font-mono text-[9px]">
                  {(['LIVE', 'DAILY', 'WEEKLY'] as const).map((sc) => {
                    const active = settings.scope === sc;
                    const lbl = sc === 'DAILY' ? 'DAY' : sc === 'WEEKLY' ? 'WK' : 'LIVE';
                    return (
                      <button
                        key={sc}
                        type="button"
                        data-testid={`amt-scope-${sc.toLowerCase()}`}
                        onClick={() => setScope(sc)}
                        className={`rounded px-1.5 py-0.5 transition cursor-pointer ${
                          active
                            ? 'bg-[var(--accent)] text-white font-semibold'
                            : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                        }`}
                      >
                        {lbl}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            {hudExpanded && activeData && (
              <>
                <div className="mt-1.5 grid grid-cols-3 gap-1.5 font-mono text-[9.5px]">
                  <div className="rounded border border-[var(--border-subtle)]/70 bg-[var(--bg-elevated)]/70 px-1.5 py-0.5">
                    <div className="text-[8.5px] text-[var(--text-muted)]">Bar Δ</div>
                    <div
                      className={`font-semibold ${
                        activeData.latestBarDelta >= 0 ? 'text-emerald-400' : 'text-rose-400'
                      }`}
                    >
                      {formatCompactSigned(activeData.latestBarDelta)}
                    </div>
                  </div>
                  <div className="rounded border border-[var(--border-subtle)]/70 bg-[var(--bg-elevated)]/70 px-1.5 py-0.5">
                    <div className="text-[8.5px] text-[var(--text-muted)]">ΔΔ Change</div>
                    <div
                      className={`font-semibold ${
                        activeData.deltaChange >= 0 ? 'text-emerald-400' : 'text-rose-400'
                      }`}
                    >
                      {formatCompactSigned(activeData.deltaChange)}
                    </div>
                  </div>
                  <div className="rounded border border-[var(--border-subtle)]/70 bg-[var(--bg-elevated)]/70 px-1.5 py-0.5">
                    <div className="text-[8.5px] text-[var(--text-muted)]">Exp %</div>
                    <div className="font-semibold text-[var(--text-primary)]">
                      {activeData.deltaExpansionPct}%
                    </div>
                  </div>
                </div>

                {/* Daily / Weekly Buyer-Seller Trace Toggles */}
                <div className="mt-1.5 flex items-center justify-between gap-1 text-[9px] font-mono">
                  <button
                    type="button"
                    data-testid="amt-toggle-daily-trace"
                    onClick={() =>
                      onSettingsChange({
                        ...settings,
                        showDailyRangeTrace: !settings.showDailyRangeTrace,
                      })
                    }
                    className={`flex items-center gap-1 rounded border px-1.5 py-0.5 transition cursor-pointer ${
                      settings.showDailyRangeTrace
                        ? 'border-sky-500/45 bg-sky-500/12 text-sky-300'
                        : 'border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-[var(--text-muted)]'
                    }`}
                  >
                    <span>D</span>
                    {activeData.dailyRange && (
                      <span
                        className={
                          activeData.dailyRange.controlSide === 'BUYERS'
                            ? 'text-emerald-400'
                            : activeData.dailyRange.controlSide === 'SELLERS'
                              ? 'text-rose-400'
                              : 'text-[var(--text-secondary)]'
                        }
                      >
                        {activeData.dailyRange.controlSide === 'BUYERS'
                          ? 'B'
                          : activeData.dailyRange.controlSide === 'SELLERS'
                            ? 'S'
                            : 'EQ'}
                        {formatCompactSigned(activeData.dailyRange.deltaSum)}
                      </span>
                    )}
                  </button>

                  <button
                    type="button"
                    data-testid="amt-toggle-weekly-trace"
                    onClick={() =>
                      onSettingsChange({
                        ...settings,
                        showWeeklyRangeTrace: !settings.showWeeklyRangeTrace,
                      })
                    }
                    className={`flex items-center gap-1 rounded border px-1.5 py-0.5 transition cursor-pointer ${
                      settings.showWeeklyRangeTrace
                        ? 'border-amber-500/45 bg-amber-500/12 text-amber-300'
                        : 'border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-[var(--text-muted)]'
                    }`}
                  >
                    <span>W</span>
                    {activeData.weeklyRange && (
                      <span
                        className={
                          activeData.weeklyRange.controlSide === 'BUYERS'
                            ? 'text-emerald-400'
                            : activeData.weeklyRange.controlSide === 'SELLERS'
                              ? 'text-rose-400'
                              : 'text-[var(--text-secondary)]'
                        }
                      >
                        {activeData.weeklyRange.controlSide === 'BUYERS'
                          ? 'B'
                          : activeData.weeklyRange.controlSide === 'SELLERS'
                            ? 'S'
                            : 'EQ'}
                        {formatCompactSigned(activeData.weeklyRange.deltaSum)}
                      </span>
                    )}
                  </button>

                  <button
                    type="button"
                    data-testid="amt-toggle-signals"
                    onClick={() =>
                      onSettingsChange({
                        ...settings,
                        showAbsorptionBadges: !settings.showAbsorptionBadges,
                      })
                    }
                    className={`rounded border px-1.5 py-0.5 transition cursor-pointer ${
                      settings.showAbsorptionBadges
                        ? 'border-cyan-500/45 bg-cyan-500/12 text-cyan-300'
                        : 'border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-[var(--text-muted)]'
                    }`}
                  >
                    ABS/REJ
                  </button>

                  <button
                    type="button"
                    data-testid="amt-toggle-push-line"
                    onClick={() =>
                      onSettingsChange({
                        ...settings,
                        showPushLine: settings.showPushLine === false,
                      })
                    }
                    title="Toggle Historical Delta Push-Line Contour"
                    className={`rounded border px-1.5 py-0.5 transition cursor-pointer ${
                      settings.showPushLine !== false
                        ? 'border-emerald-500/45 bg-emerald-500/12 text-emerald-300'
                        : 'border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-[var(--text-muted)]'
                    }`}
                  >
                    PUSH
                  </button>
                </div>

                {settings.showPushLine !== false && (
                  <div
                    data-testid="amt-push-flips-badge"
                    className="mt-1 flex items-center justify-between gap-2 border-t border-[var(--border-subtle)]/55 pt-1 font-mono text-[8.5px] text-[var(--text-muted)]"
                  >
                    <span className="flex items-center gap-1.5">
                      <span className="inline-flex items-center gap-0.5">
                        <span className="h-1.5 w-1.5 rounded-full bg-[#00F5A0]" />Max
                      </span>
                      <span className="inline-flex items-center gap-0.5">
                        <span className="h-1.5 w-1.5 rounded-full bg-[#FF2E5B]" />Min
                      </span>
                      <span className="inline-flex items-center gap-0.5">
                        <span className="h-1.5 w-1.5 rounded-full bg-[#F59E0B]" />Abs
                      </span>
                    </span>
                    <div className="flex items-center gap-1">
                      <span>Flips: {activeData.revisitFlipCount}</span>
                      <div className="ml-1 flex items-center rounded border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-0.5 text-[8px]">
                        {([
                          { lbl: 'S', px: 42 },
                          { lbl: 'M', px: 54 },
                          { lbl: 'L', px: 88 },
                        ] as const).map((wOpt) => (
                          <button
                            key={wOpt.lbl}
                            type="button"
                            data-testid={`amt-width-${wOpt.lbl.toLowerCase()}`}
                            onClick={() =>
                              onSettingsChange({ ...settings, stripWidthPx: wOpt.px })
                            }
                            className={`rounded px-1 py-0.2 cursor-pointer ${
                              settings.stripWidthPx === wOpt.px
                                ? 'bg-[var(--accent)] text-white font-semibold'
                                : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                            }`}
                          >
                            {wOpt.lbl}
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>
                )}
              </>
            )}
          </div>
        </div>
      )}
    </>
  );
});

export default RightScaleAmtDeltaStrip;
