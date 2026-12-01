'use client';

import React, { useEffect, useMemo, useState } from 'react';
import * as Popover from '@radix-ui/react-popover';
import { CalendarClock, ChevronDown, Clock, Globe2, X } from 'lucide-react';
import {
  GRANULAR_DTE_DAYS,
  QUICK_DTE_FILTERS,
  type DeribitDteFilter,
} from '../../lib/deribit/dte-filter';
import {
  buildExpiryCountdownSummary,
  type ExpiryMarketPhase,
} from '../../lib/deribit/expiry-timer';
import type { TerrainKeyContract } from '../../lib/terrain/types';
import { cn } from '../../lib/ui/cn';

export interface ExpiryCountdownControlProps {
  dteFilter: DeribitDteFilter;
  onSelectDte: (filter: DeribitDteFilter) => void;
  selectedExpiry: string | null;
  onSelectExpiry: (expiry: string | null) => void;
  expirations: readonly string[];
  dtes: readonly number[];
  keyContracts?: readonly TerrainKeyContract[];
}

function phaseBadgeTone(phase: ExpiryMarketPhase): string {
  switch (phase) {
    case 'PIN_WINDOW':
      return 'border-amber-500/45 bg-amber-500/15 text-amber-400';
    case 'PRE_EXPIRY':
      return 'border-sky-500/45 bg-sky-500/15 text-sky-400';
    case 'POST_EXPIRY_UNPIN':
      return 'border-rose-500/45 bg-rose-500/15 text-rose-400';
    case 'NY_REVERSAL_WINDOW':
      return 'border-emerald-500/45 bg-emerald-500/15 text-emerald-400';
    default:
      return 'border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-[var(--text-secondary)]';
  }
}

function sessionToneClass(tone: 'sky' | 'amber' | 'emerald' | 'violet' | 'muted'): string {
  switch (tone) {
    case 'sky':
      return 'text-sky-400';
    case 'amber':
      return 'text-amber-400';
    case 'emerald':
      return 'text-emerald-400';
    case 'violet':
      return 'text-violet-400';
    default:
      return 'text-[var(--text-muted)]';
  }
}

/**
 * Granular 0D–30D DTE Selector + Live Deribit Expiry & London/NY Session Countdown Control.
 * Maintains its own 1-second timer locally so the parent chart never re-renders every second.
 */
export const ExpiryCountdownControl = React.memo(function ExpiryCountdownControl({
  dteFilter,
  onSelectDte,
  selectedExpiry,
  onSelectExpiry,
  expirations,
  dtes,
  keyContracts = [],
}: ExpiryCountdownControlProps) {
  const [nowMs, setNowMs] = useState<number | null>(null);
  const [dteMenuOpen, setDteMenuOpen] = useState(false);

  useEffect(() => {
    setNowMs(Date.now());
    const timer = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);

  const summary = useMemo(
    () =>
      nowMs === null
        ? null
        : buildExpiryCountdownSummary({
            expirations,
            dtes,
            dteFilter,
            selectedExpiry,
            nowMs,
          }),
    [expirations, dtes, dteFilter, selectedExpiry, nowMs],
  );

  const oiByExpiry = useMemo(() => {
    const map = new Map<string, number>();
    for (const c of keyContracts) {
      const code = String(c.expiryStr ?? '').toUpperCase();
      if (!code) continue;
      map.set(code, (map.get(code) ?? 0) + (c.openInterestBtc ?? c.openInterest ?? 0));
    }
    return map;
  }, [keyContracts]);

  const isQuickSelected = !selectedExpiry && QUICK_DTE_FILTERS.includes(dteFilter);
  const pickerLabel = selectedExpiry
    ? selectedExpiry
    : isQuickSelected
      ? '0–30D'
      : dteFilter === 'ALL'
        ? 'ALL DTE'
        : dteFilter;

  const activeUtcTimeStr = useMemo(() => {
    if (!summary) return '08:00 UTC · London';
    const d = new Date(summary.activeExpiry.expiryUtcMs);
    const localStr = d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    return `${d.toISOString().slice(0, 10)} 08:00 UTC (${localStr} local)`;
  }, [summary]);

  return (
    <div className="ml-auto flex shrink-0 items-center gap-1" data-testid="expiry-dte-toolbar">
      {/* Quick 0D / 1D / 2D / 3D buttons */}
      {QUICK_DTE_FILTERS.map((filter) => {
        const active = !selectedExpiry && dteFilter === filter;
        return (
          <button
            key={filter}
            type="button"
            data-testid={`dte-quick-${filter.toLowerCase()}`}
            onClick={() => onSelectDte(filter)}
            title={
              filter === '0D'
                ? '0DTE only (front expiry settling at 08:00 UTC London Open)'
                : `Isolate ${filter} options bucket`
            }
            className={cn(
              'h-6 min-w-8 shrink-0 rounded border px-1.5 text-[9px] font-bold transition-colors cursor-pointer',
              active
                ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]'
                : 'border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]',
            )}
          >
            {filter}
          </button>
        );
      })}

      {/* Granular 0D–30D + Exact Expiries Popover */}
      <Popover.Root open={dteMenuOpen} onOpenChange={setDteMenuOpen}>
        <Popover.Trigger asChild>
          <button
            type="button"
            data-testid="dte-picker-trigger"
            className={cn(
              'flex h-6 shrink-0 items-center gap-1 rounded border px-2 text-[9px] font-bold transition-colors cursor-pointer',
              !isQuickSelected || selectedExpiry
                ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]'
                : 'border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]',
            )}
            title="Choose any specific DTE (0D–30D, ALL) or exact Deribit expiry"
          >
            <span>{pickerLabel}</span>
            <ChevronDown className="size-3 opacity-75" />
          </button>
        </Popover.Trigger>
        <Popover.Portal>
          <Popover.Content
            sideOffset={6}
            align="end"
            data-testid="dte-picker-popover"
            className="z-[90] w-[330px] rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] p-3 text-[var(--text-primary)] shadow-2xl"
          >
            <div className="mb-2 flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 font-mono text-[10px] font-bold text-[var(--text-secondary)] uppercase">
                <CalendarClock className="size-3.5 text-[var(--accent)]" />
                <span>Days to Expiry (0D – 30D)</span>
              </div>
              <div className="flex items-center gap-1">
                {selectedExpiry && (
                  <button
                    type="button"
                    onClick={() => onSelectExpiry(null)}
                    className="inline-flex items-center gap-0.5 rounded border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-1.5 py-0.5 font-mono text-[8.5px] text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
                    title="Clear pinned expiry"
                  >
                    <X className="size-2.5" /> Clear {selectedExpiry}
                  </button>
                )}
                <button
                  type="button"
                  data-testid="dte-option-all"
                  onClick={() => {
                    onSelectDte('ALL');
                    setDteMenuOpen(false);
                  }}
                  className={cn(
                    'rounded border px-2 py-0.5 font-mono text-[9px] font-bold transition-colors cursor-pointer',
                    !selectedExpiry && dteFilter === 'ALL'
                      ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]'
                      : 'border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]',
                  )}
                >
                  ALL
                </button>
              </div>
            </div>

            <div className="grid grid-cols-8 gap-1">
              {GRANULAR_DTE_DAYS.map((day) => {
                const code = `${day}D` as DeribitDteFilter;
                const active = !selectedExpiry && dteFilter === code;
                const hasListing = summary?.availableDteDays.has(day) ?? false;
                return (
                  <button
                    key={code}
                    type="button"
                    data-testid={`dte-option-${code.toLowerCase()}`}
                    onClick={() => {
                      onSelectDte(code);
                      setDteMenuOpen(false);
                    }}
                    className={cn(
                      'relative flex h-6 items-center justify-center rounded border font-mono text-[9px] font-semibold transition-colors cursor-pointer',
                      active
                        ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)] font-bold'
                        : hasListing
                          ? 'border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-[var(--text-primary)] hover:border-[var(--accent)]/60'
                          : 'border-[var(--border-subtle)]/60 bg-[var(--bg-canvas)]/50 text-[var(--text-muted)] hover:text-[var(--text-primary)]',
                    )}
                    title={
                      hasListing
                        ? `${code} — active Deribit expiry listed`
                        : `${code} — cumulative horizon up to ${day}D`
                    }
                  >
                    <span>{code}</span>
                    {hasListing && (
                      <span className="absolute right-0.5 top-0.5 size-1 rounded-full bg-[var(--bull)]" />
                    )}
                  </button>
                );
              })}
            </div>

            {summary && summary.expiryLadder.length > 0 && (
              <div className="mt-3 border-t border-[var(--border-subtle)] pt-2">
                <div className="mb-1.5 flex items-center justify-between font-mono text-[9px] font-bold uppercase text-[var(--text-muted)]">
                  <span>Exact Deribit Expiries</span>
                  <span>08:00 UTC · London</span>
                </div>
                <div className="max-h-36 space-y-1 overflow-y-auto pr-0.5">
                  {summary.expiryLadder.slice(0, 8).map((item) => {
                    const isPinned = selectedExpiry?.toUpperCase() === item.code;
                    const oi = oiByExpiry.get(item.code) ?? 0;
                    return (
                      <button
                        key={item.code}
                        type="button"
                        data-testid={`exact-expiry-${item.code.toLowerCase()}`}
                        onClick={() => {
                          onSelectExpiry(isPinned ? null : item.code);
                          setDteMenuOpen(false);
                        }}
                        className={cn(
                          'flex w-full items-center justify-between rounded border px-2 py-1 font-mono text-[9px] transition-colors cursor-pointer',
                          isPinned
                            ? 'border-[var(--gold)] bg-[var(--gold-soft)] text-[var(--gold)] font-bold'
                            : 'border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-[var(--text-primary)] hover:border-[var(--border-strong)]',
                        )}
                      >
                        <span className="flex items-center gap-1.5">
                          <span className="font-bold">{item.code}</span>
                          {item.is0Dte && (
                            <span className="rounded bg-[var(--gold-soft)] px-1 text-[8px] font-bold text-[var(--gold)]">
                              0DTE
                            </span>
                          )}
                          {oi > 0 && (
                            <span className="text-[8px] text-[var(--text-muted)]">
                              {Math.round(oi).toLocaleString()} OI
                            </span>
                          )}
                        </span>
                        <span className="tabular-nums text-[var(--text-secondary)]">
                          {item.countdownText}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </Popover.Content>
        </Popover.Portal>
      </Popover.Root>

      {/* Live Expiry & London/NY Session Countdown Pill */}
      <Popover.Root>
        <Popover.Trigger asChild>
          <button
            type="button"
            data-testid="expiry-countdown-pill"
            className="hidden sm:flex h-6 shrink-0 items-center gap-1.5 rounded border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-2 font-mono text-[9px] transition-colors hover:border-[var(--accent)]/60 cursor-pointer"
            title="Live Deribit 08:00 UTC London Expiry & US/NY Session Timing"
          >
            <Clock className="size-3 text-[var(--gold)]" />
            <span className="font-bold text-[var(--text-primary)] tabular-nums">
              {summary
                ? `${summary.activeExpiry.is0Dte ? '0D' : summary.activeExpiry.code} ${summary.activeExpiry.countdownText}`
                : '0D --:--:--'}
            </span>
            <span className="text-[var(--text-muted)]">·</span>
            <span className="font-semibold text-amber-400">LDN 08Z</span>
            {summary && (
              <span
                className={cn(
                  'hidden md:inline rounded border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-1 py-0.2 text-[8px] font-bold',
                  sessionToneClass(summary.currentSession.tone),
                )}
              >
                {summary.currentSession.shortLabel}
              </span>
            )}
          </button>
        </Popover.Trigger>
        <Popover.Portal>
          <Popover.Content
            sideOffset={6}
            align="end"
            data-testid="expiry-session-popover"
            className="z-[90] w-[348px] rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] p-3 text-[var(--text-primary)] shadow-2xl"
          >
            {summary && (
              <>
                <div className="flex items-center justify-between gap-2 border-b border-[var(--border-subtle)] pb-2">
                  <div className="flex items-center gap-1.5 font-mono text-[10px] font-bold">
                    <Globe2 className="size-3.5 text-[var(--accent)]" />
                    <span>EXPIRY &amp; SESSION TIMING</span>
                  </div>
                  <span
                    className={cn(
                      'rounded border px-1.5 py-0.5 font-mono text-[8.5px] font-bold',
                      phaseBadgeTone(summary.phase),
                    )}
                  >
                    {summary.phaseLabel}
                  </span>
                </div>

                <div className="mt-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-2 font-mono text-[9px]">
                  <div className="flex items-center justify-between">
                    <span className="text-[var(--text-muted)]">
                      Active Contract ({summary.activeExpiry.is0Dte ? '0DTE' : `${summary.activeExpiry.dteDayBucket}D`})
                    </span>
                    <span className="font-bold text-[var(--gold)] tabular-nums">
                      {summary.activeExpiry.code} · {summary.activeExpiry.countdownText}
                    </span>
                  </div>
                  <div className="mt-1 flex items-center justify-between text-[8.5px] text-[var(--text-secondary)]">
                    <span>Settlement Window</span>
                    <span>{summary.activeExpiry.sessionTag}</span>
                  </div>
                  <div className="mt-0.5 text-[8.5px] text-[var(--text-muted)]">{activeUtcTimeStr}</div>
                  <p className="mt-1.5 border-t border-[var(--border-subtle)]/70 pt-1.5 font-sans text-[10px] leading-relaxed text-[var(--text-secondary)]">
                    {summary.phaseHint}
                  </p>
                </div>

                <div className="mt-2.5 space-y-1 font-mono text-[9px]">
                  <div className="flex items-center justify-between text-[8.5px] font-bold uppercase text-[var(--text-muted)]">
                    <span>Global Liquidity Handovers</span>
                    <span>Countdown</span>
                  </div>
                  {summary.milestones.map((m) => (
                    <div
                      key={m.id}
                      className="flex items-center justify-between rounded border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-2 py-1.5"
                    >
                      <div>
                        <div className="font-semibold text-[var(--text-primary)]">{m.label}</div>
                        <div className="text-[8px] text-[var(--text-muted)]">
                          {m.sessionTag} · {m.timeLabel}
                        </div>
                      </div>
                      <span className="font-bold tabular-nums text-[var(--accent)]">
                        {m.countdownText}
                      </span>
                    </div>
                  ))}
                </div>
              </>
            )}
          </Popover.Content>
        </Popover.Portal>
      </Popover.Root>
    </div>
  );
});

export default ExpiryCountdownControl;
