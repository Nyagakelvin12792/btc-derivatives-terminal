'use client';

import { useEffect, useRef, useState } from 'react';
import { binanceStreamUrl } from './stream-endpoints';
import { DEFAULT_MARKET_VENUE, type MarketVenue } from './types';

export interface VenueLastPriceState {
    price: number | null;
    timestampMs: number | null;
    tradeId: string | null;
    stale: boolean;
    connected: boolean;
    /** Present only when window.__BTC_SIM_VALUATION_OVERRIDE__ is explicitly injected (E2E/QA). */
    overrideQuote: {
        price: number;
        timestampMs: number;
        tradeId?: string;
        stale?: boolean;
    } | null;
}

const STALE_TIMEOUT_MS = 10_000;
const MAX_RECONNECT_DELAY_MS = 12_000;
const FLUSH_INTERVAL_MS = 250;

declare global {
    interface Window {
        __BTC_SIM_VALUATION_OVERRIDE__?: {
            price: number;
            timestampMs?: number;
            tradeId?: string;
            stale?: boolean;
        } | null;
    }
}

export const SIM_VALUATION_OVERRIDE_EVENT = 'btc-sim-valuation-override';

function readWindowOverride(): VenueLastPriceState['overrideQuote'] {
    if (typeof window === 'undefined') return null;
    const raw = window.__BTC_SIM_VALUATION_OVERRIDE__;
    if (!raw || !Number.isFinite(raw.price) || raw.price <= 0) return null;
    return {
        price: raw.price,
        timestampMs: raw.timestampMs ?? Date.now(),
        tradeId: raw.tradeId,
        stale: raw.stale,
    };
}

function aggTradeWsUrl(venue: MarketVenue): string {
    return binanceStreamUrl(venue, 'btcusdt@aggTrade', 'market', false);
}

/**
 * Maintains an instrument- & venue-scoped last-traded BTCUSDT price stream
 * using `@aggTrade`, completely independent of the chart's active timeframe.
 */
export function useVenueLastPrice(
    venue: MarketVenue = DEFAULT_MARKET_VENUE,
    enabled = true,
): VenueLastPriceState {
    const [state, setState] = useState<VenueLastPriceState>(() => ({
        price: null,
        timestampMs: null,
        tradeId: null,
        stale: false,
        connected: false,
        overrideQuote: readWindowOverride(),
    }));

    const pendingRef = useRef<{
        price: number;
        timestampMs: number;
        tradeId: string;
        dirty: boolean;
    } | null>(null);
    const lastValidByVenueRef = useRef<Partial<Record<MarketVenue, { price: number; timestampMs: number; tradeId: string }>>>({});

    useEffect(() => {
        if (typeof window === 'undefined') return;
        const syncOverride = () => {
            const nextOverride = readWindowOverride();
            setState((prev) => ({
                ...prev,
                overrideQuote: nextOverride,
            }));
        };
        window.addEventListener(SIM_VALUATION_OVERRIDE_EVENT, syncOverride);
        return () => window.removeEventListener(SIM_VALUATION_OVERRIDE_EVENT, syncOverride);
    }, []);

    useEffect(() => {
        const cached = lastValidByVenueRef.current[venue];
        setState((prev) => ({
            price: cached?.price ?? null,
            timestampMs: cached?.timestampMs ?? null,
            tradeId: cached?.tradeId ?? null,
            stale: !enabled || !cached,
            connected: false,
            overrideQuote: prev.overrideQuote,
        }));
        if (!enabled || typeof window === 'undefined') return;

        let stopped = false;
        let ws: WebSocket | null = null;
        let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
        let flushTimer: ReturnType<typeof setTimeout> | null = null;
        let lastFlushAt = 0;
        let attempt = 0;

        const flush = () => {
            flushTimer = null;
            const p = pendingRef.current;
            if (!p || !p.dirty || stopped) return;
            p.dirty = false;
            lastFlushAt = Date.now();
            lastValidByVenueRef.current[venue] = {
                price: p.price,
                timestampMs: p.timestampMs,
                tradeId: p.tradeId,
            };
            setState((prev) => {
                if (
                    prev.price === p.price &&
                    prev.connected &&
                    !prev.stale &&
                    Math.abs((prev.timestampMs ?? 0) - p.timestampMs) < 1_000
                ) {
                    return prev;
                }
                return {
                    ...prev,
                    price: p.price,
                    timestampMs: p.timestampMs,
                    tradeId: p.tradeId,
                    stale: false,
                    connected: true,
                };
            });
        };

        const scheduleFlush = () => {
            if (stopped || flushTimer !== null) return;
            const delay = lastFlushAt === 0 ? 0 : Math.max(0, FLUSH_INTERVAL_MS - (Date.now() - lastFlushAt));
            flushTimer = setTimeout(flush, delay);
        };

        const connect = () => {
            if (stopped) return;
            try {
                ws = new WebSocket(aggTradeWsUrl(venue));
            } catch {
                return;
            }
            ws.onopen = () => {
                if (stopped) return;
                attempt = 0;
                setState((prev) => ({ ...prev, connected: true }));
            };
            ws.onmessage = (event) => {
                if (stopped) return;
                try {
                    const data = JSON.parse(String(event.data)) as Record<string, unknown>;
                    const p = Number(data.p);
                    const ts = Number(data.T ?? data.E ?? Date.now());
                    const tid = String(data.a ?? data.t ?? `${ts}-${p}`);
                    if (!Number.isFinite(p) || p <= 0) return;
                    pendingRef.current = {
                        price: p,
                        timestampMs: Number.isFinite(ts) ? ts : Date.now(),
                        tradeId: tid,
                        dirty: true,
                    };
                    scheduleFlush();
                } catch {
                    // Ignore malformed frame
                }
            };
            ws.onerror = () => {
                if (stopped) return;
                setState((prev) => ({ ...prev, stale: true, connected: false }));
            };
            ws.onclose = () => {
                if (stopped) return;
                setState((prev) => ({ ...prev, stale: true, connected: false }));
                const delay = Math.min(MAX_RECONNECT_DELAY_MS, 1000 * 2 ** attempt);
                attempt += 1;
                reconnectTimer = setTimeout(connect, delay);
            };
        };

        connect();

        const staleInterval = window.setInterval(() => {
            setState((prev) => {
                if (prev.timestampMs === null) return prev;
                const isStale = Date.now() - prev.timestampMs > STALE_TIMEOUT_MS;
                return isStale === prev.stale ? prev : { ...prev, stale: isStale };
            });
        }, 2_000);

        return () => {
            stopped = true;
            if (flushTimer !== null) clearTimeout(flushTimer);
            if (reconnectTimer !== null) clearTimeout(reconnectTimer);
            window.clearInterval(staleInterval);
            ws?.close();
        };
    }, [enabled, venue]);

    return state;
}
