'use client';

import React from 'react';
import { WifiOff } from 'lucide-react';

export interface TerminalChartLoaderProps {
  feedState?: string;
  isOffline?: boolean;
  onOpenDemo?: () => void;
  title?: string;
  exiting?: boolean;
  historyLoadedCount?: number;
}

export function TerminalChartLoader({
  feedState,
  isOffline = false,
  onOpenDemo,
  title,
  exiting = false,
  historyLoadedCount = 0,
}: TerminalChartLoaderProps) {
  const headline =
    title ?? (isOffline ? 'MARKET FEED OFFLINE' : 'CALIBRATING BTC TERMINAL WORKSPACE');

  const subtitle = isOffline
    ? 'Live exchange feeds could not be reached. Open the local Demo workspace or wait for reconnect.'
    : feedState === 'CONNECTING'
      ? 'Opening WebSocket stream & hydrating OHLCV + orderflow buffers…'
      : 'Aligning price scale, session boundaries & Deribit IV walls…';

  return (
    <div
      data-testid="terminal-chart-loader"
      data-exiting={exiting ? 'true' : 'false'}
      className={`absolute inset-0 z-20 flex flex-col items-center justify-center overflow-hidden bg-[var(--bg-canvas)]/92 backdrop-blur-[6px] select-none transition-opacity duration-300 ${
        exiting ? 'ux22-loader-exit opacity-0 pointer-events-none' : 'opacity-100'
      }`}
    >
      {/* Subtle architectural grid backdrop */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 opacity-[0.07]"
        style={{
          backgroundImage:
            'linear-gradient(to right, var(--border-strong) 1px, transparent 1px), linear-gradient(to bottom, var(--border-strong) 1px, transparent 1px)',
          backgroundSize: '44px 44px',
        }}
      />

      <div className="relative z-10 flex w-full max-w-[372px] flex-col items-center rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)]/92 px-7 py-6 shadow-2xl shadow-black/25 backdrop-blur-md">
        {/* Minimalist 3-bar breathing emblem with clean ₿ monogram */}
        <div className="mb-4 flex items-center gap-2.5">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)]">
            {isOffline ? (
              <WifiOff className="h-4.5 w-4.5 text-[var(--bear)]" />
            ) : (
              <svg
                width="22"
                height="22"
                viewBox="0 0 24 24"
                fill="none"
                aria-hidden="true"
                className="text-[var(--accent)]"
              >
                <rect
                  x="3.5"
                  y="7"
                  width="3.5"
                  height="11"
                  rx="1.2"
                  fill="currentColor"
                  style={{
                    transformOrigin: '5.25px 18px',
                    animation: 'ux22-bar-breathe 1.15s ease-in-out 0ms infinite',
                  }}
                />
                <rect
                  x="10.25"
                  y="4"
                  width="3.5"
                  height="14"
                  rx="1.2"
                  fill="var(--bull)"
                  style={{
                    transformOrigin: '12px 18px',
                    animation: 'ux22-bar-breathe 1.15s ease-in-out 160ms infinite',
                  }}
                />
                <rect
                  x="17"
                  y="9"
                  width="3.5"
                  height="9"
                  rx="1.2"
                  fill="currentColor"
                  style={{
                    transformOrigin: '18.75px 18px',
                    animation: 'ux22-bar-breathe 1.15s ease-in-out 320ms infinite',
                  }}
                />
                <line
                  x1="2"
                  y1="20"
                  x2="22"
                  y2="20"
                  stroke="var(--border-strong)"
                  strokeWidth="1.2"
                  strokeLinecap="round"
                />
              </svg>
            )}
          </div>
          <span className="flex h-10 w-10 items-center justify-center rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] font-mono text-[15px] font-semibold text-[var(--gold)]">
            ₿
          </span>
        </div>

        <div className="text-center font-mono text-[11px] font-semibold tracking-[0.14em] text-[var(--text-primary)]">
          {headline}
        </div>
        <div className="mt-1.5 text-center text-[11px] leading-relaxed text-[var(--text-secondary)]">
          {subtitle}
        </div>

        {/* Sleek hairline indeterminate sweep */}
        {!isOffline && (
          <div className="mt-4 w-full">
            <div className="h-[2px] w-full overflow-hidden rounded-full bg-[var(--border-subtle)]">
              <div
                className="h-full w-2/5 rounded-full bg-gradient-to-r from-transparent via-[var(--accent)] to-[var(--bull)]"
                style={{
                  animation: 'ux22-progress-sweep 1.25s cubic-bezier(0.4, 0, 0.2, 1) infinite',
                }}
              />
            </div>
            <div className="mt-2.5 flex items-center justify-between text-[10px] font-mono text-[var(--text-muted)]">
              <span>{feedState || 'INITIALIZING'}</span>
              <span>
                {historyLoadedCount > 0
                  ? `${historyLoadedCount.toLocaleString()} bars ready`
                  : 'Zoom-to-fit armed'}
              </span>
            </div>
          </div>
        )}

        {/* Institutional pipeline badges */}
        <div className="mt-4 flex flex-wrap items-center justify-center gap-1.5 text-[9.5px] font-medium tracking-wide text-[var(--text-muted)]">
          <span className="rounded border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2 py-0.5">
            BINANCE SPOT
          </span>
          <span className="rounded border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2 py-0.5">
            DERIBIT IV + DVOL
          </span>
          <span className="rounded border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2 py-0.5">
            AMT ORDERFLOW
          </span>
        </div>

        {isOffline && onOpenDemo && (
          <button
            type="button"
            onClick={onOpenDemo}
            className="mt-4 rounded-lg border border-[var(--accent)]/40 bg-[var(--accent)]/15 px-4 py-1.5 text-[11px] font-semibold text-[var(--text-primary)] transition hover:bg-[var(--accent)]/25 cursor-pointer"
          >
            Open Offline Demo Mode
          </button>
        )}
      </div>
    </div>
  );
}

export default TerminalChartLoader;
