import type { ChartTimeframe } from '../../components/terminal/types';

export const BAR_TIMEFRAME_SECONDS: Record<ChartTimeframe, number> = {
    '1m': 60,
    '5m': 300,
    '15m': 900,
    '1H': 3600,
    '4H': 14400,
    '1D': 86400,
};

export interface CandleCountdownResult {
    remainingSec: number;
    nextCloseMs: number;
    formatted: string;
}

/**
 * Formats seconds remaining as MM:SS (< 1 hour) or HH:MM:SS (>= 1 hour).
 */
export function formatCountdownSeconds(totalSeconds: number): string {
    const safeSec = Math.max(0, Math.floor(totalSeconds));
    const hours = Math.floor(safeSec / 3600);
    const mins = Math.floor((safeSec % 3600) / 60);
    const secs = safeSec % 60;
    const pad2 = (n: number) => String(n).padStart(2, '0');
    if (hours > 0) {
        return `${pad2(hours)}:${pad2(mins)}:${pad2(secs)}`;
    }
    return `${pad2(mins)}:${pad2(secs)}`;
}

/**
 * Computes exchange-aligned UTC bar close countdown for any chart interval.
 * Example at 10:07:30 UTC:
 * - 1m (60s) -> 00:30
 * - 15m (900s) -> 07:30
 * - 1H (3600s) -> 52:30
 */
export function computeCandleCloseCountdown(params: {
    nowMs: number;
    intervalSec: number;
    barOpenSec?: number | null;
}): CandleCountdownResult {
    const intervalMs = Math.max(1_000, params.intervalSec * 1000);
    const safeNowMs = Number.isFinite(params.nowMs) ? params.nowMs : Date.now();

    let nextCloseMs = (Math.floor(safeNowMs / intervalMs) + 1) * intervalMs;
    if (
        params.barOpenSec !== undefined &&
        params.barOpenSec !== null &&
        Number.isFinite(params.barOpenSec)
    ) {
        const barCloseMs = params.barOpenSec * 1000 + intervalMs;
        if (barCloseMs > safeNowMs && barCloseMs <= safeNowMs + intervalMs) {
            nextCloseMs = barCloseMs;
        }
    }

    const remainingSec = Math.max(0, Math.ceil((nextCloseMs - safeNowMs) / 1000));
    return {
        remainingSec,
        nextCloseMs,
        formatted: formatCountdownSeconds(remainingSec),
    };
}
