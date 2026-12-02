import type { BinanceInterval, BinanceMarketBar } from './types';

function finite(value: unknown): number | null {
    const parsed = typeof value === 'number' ? value : typeof value === 'string' ? Number(value) : Number.NaN;
    return Number.isFinite(parsed) ? parsed : null;
}

export function parseKlineEvent(payload: unknown, interval: BinanceInterval): BinanceMarketBar | null {
    if (!payload || typeof payload !== 'object') return null;
    const event = payload as Record<string, unknown>;
    if (event.e !== 'kline' || event.s !== 'BTCUSDT' || (event.st !== undefined && event.st !== 1)) return null;
    const kline = event.k;
    if (!kline || typeof kline !== 'object') return null;
    const bar = kline as Record<string, unknown>;
    if (bar.s !== 'BTCUSDT' || bar.i !== interval) return null;
    const openTime = finite(bar.t);
    const closeTime = finite(bar.T);
    const open = finite(bar.o);
    const high = finite(bar.h);
    const low = finite(bar.l);
    const close = finite(bar.c);
    const volume = finite(bar.v);
    const quoteVolume = finite(bar.q);
    const trades = finite(bar.n);
    const takerBuyVolume = finite(bar.V);
    if ([openTime, closeTime, open, high, low, close, volume, quoteVolume, trades, takerBuyVolume].some((value) => value === null)) return null;
    if (openTime! < 0 || closeTime! < openTime! || open! <= 0 || low! <= 0 || close! <= 0 || high! < Math.max(open!, close!, low!) || low! > Math.min(open!, close!) || volume! < 0 || quoteVolume! < 0 || !Number.isSafeInteger(trades) || trades! < 0 || takerBuyVolume! < 0 || takerBuyVolume! > volume!) return null;
    const takerSellVolume = Math.max(0, volume! - takerBuyVolume!);
    return {
        time: Math.floor(openTime! / 1000), closeTime: closeTime!, open: open!, high: high!, low: low!, close: close!,
        volume: volume!, quoteVolume: quoteVolume!, trades: trades!, takerBuyVolume: takerBuyVolume!, takerSellVolume,
        delta: takerBuyVolume! - takerSellVolume,
    };
}

export function parseCombinedMessage(raw: string): { stream: string; data: unknown; eventTime: number | null } | null {
    try {
        const parsed = JSON.parse(raw) as Record<string, unknown>;
        if (typeof parsed.stream !== 'string' || !('data' in parsed)) return null;
        const data = parsed.data as Record<string, unknown> | null;
        return { stream: parsed.stream, data: parsed.data, eventTime: data ? finite(data.E) : null };
    } catch {
        return null;
    }
}

