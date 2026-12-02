'use client';

import React, { useEffect, useState } from 'react';
import type { ChartTimeframe } from './types';
import { BAR_TIMEFRAME_SECONDS, computeCandleCloseCountdown } from '../../lib/binance/candle-countdown';
import { cn } from '../../lib/ui/cn';

export interface BarCloseCountdownBadgeProps {
    timeframe: ChartTimeframe;
    replayActive: boolean;
    replayCursorMs?: number | null;
    lastBarOpenSec: number | null;
    topPx: number;
    widthPx: number;
    isBull: boolean;
}

function readBarClockOverride(): number | null {
    if (typeof window === 'undefined') return null;
    const raw = (window as unknown as { __BTC_BAR_CLOCK_OVERRIDE_MS__?: number }).__BTC_BAR_CLOCK_OVERRIDE_MS__;
    return typeof raw === 'number' && Number.isFinite(raw) ? raw : null;
}

const BarCloseCountdownBadge = React.memo(function BarCloseCountdownBadge({
    timeframe,
    replayActive,
    replayCursorMs,
    lastBarOpenSec,
    topPx,
    widthPx,
    isBull,
}: BarCloseCountdownBadgeProps) {
    const [liveClockMs, setLiveClockMs] = useState<number>(() => Date.now());
    const intervalSec = BAR_TIMEFRAME_SECONDS[timeframe];

    useEffect(() => {
        if (typeof window === 'undefined' || replayActive) return;

        const syncClock = () => {
            const overrideMs = readBarClockOverride();
            const nextNow = overrideMs ?? Date.now();
            setLiveClockMs((prev) => {
                if (prev === nextNow) return prev;
                const prevFormatted = computeCandleCloseCountdown({
                    nowMs: prev,
                    intervalSec,
                    barOpenSec: lastBarOpenSec,
                }).formatted;
                const nextFormatted = computeCandleCloseCountdown({
                    nowMs: nextNow,
                    intervalSec,
                    barOpenSec: lastBarOpenSec,
                }).formatted;
                return prevFormatted === nextFormatted && overrideMs === null ? prev : nextNow;
            });
        };

        syncClock();
        const timer = window.setInterval(syncClock, 500);
        window.addEventListener('btc-bar-clock-override', syncClock);
        return () => {
            window.clearInterval(timer);
            window.removeEventListener('btc-bar-clock-override', syncClock);
        };
    }, [intervalSec, lastBarOpenSec, replayActive]);

    const clockMs = replayActive ? (replayCursorMs ?? Date.now()) : liveClockMs;
    const countdown = computeCandleCloseCountdown({
        nowMs: clockMs,
        intervalSec,
        barOpenSec: lastBarOpenSec,
    });

    return (
        <div
            data-testid="price-scale-bar-countdown"
            style={{
                top: topPx,
                width: widthPx,
                right: 3,
            }}
            className={cn(
                'pointer-events-none absolute z-[38] flex items-center justify-center rounded px-1 py-px font-mono text-[10px] font-bold tabular-nums shadow-sm',
                isBull
                    ? 'bg-[#084431] text-[#0ECB81] border border-[#0ECB81]/45'
                    : 'bg-[#491521] text-[#F6465D] border border-[#F6465D]/45',
            )}
            title={`Time left until ${timeframe} candle closes (${replayActive ? 'Replay clock' : 'UTC exchange clock'})`}
        >
            {countdown.formatted}
        </div>
    );
});

export default BarCloseCountdownBadge;
