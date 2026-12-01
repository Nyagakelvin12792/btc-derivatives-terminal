import { afterEach, describe, expect, it, vi } from 'vitest';
import {
    DIRECT_VENUE_REST_BASE,
    fetchDirectBinanceDepthSnapshot,
    fetchDirectBinanceHistoryBars,
    fetchDirectBinanceMarketSnapshot,
    fetchDirectBinanceVolumeProfile,
} from '../direct-browser-fallback';

describe('direct browser CORS fallback for Binance Perp and Spot', () => {
    const originalFetch = globalThis.fetch;

    afterEach(() => {
        globalThis.fetch = originalFetch;
        vi.restoreAllMocks();
    });

    it('builds normalized BINANCE_PERP market snapshot from fapi.binance.com CORS endpoints', async () => {
        const calls: string[] = [];
        globalThis.fetch = vi.fn(async (input: RequestInfo | URL) => {
            const url = String(input);
            calls.push(url);
            if (url.includes('/klines')) {
                return new Response(
                    JSON.stringify([
                        [1_700_000_000_000, '90000', '90500', '89800', '90250', '12.5', 1_700_003_599_999, '1128125', 150, '7.0', '631750', '0'],
                    ]),
                    { status: 200, headers: { 'content-type': 'application/json' } },
                );
            }
            if (url.includes('/ticker/24hr')) {
                return new Response(
                    JSON.stringify({
                        lastPrice: '90250',
                        priceChange: '1100',
                        priceChangePercent: '1.25',
                        highPrice: '90500',
                        lowPrice: '89800',
                        volume: '1234',
                        quoteVolume: '110000000',
                        count: 150000,
                        closeTime: 1_700_003_599_999,
                    }),
                    { status: 200, headers: { 'content-type': 'application/json' } },
                );
            }
            return new Response(
                JSON.stringify({ lastUpdateId: 42, bids: [['90249.5', '1.2']], asks: [['90250.5', '0.8']] }),
                { status: 200, headers: { 'content-type': 'application/json' } },
            );
        }) as unknown as typeof fetch;

        const snap = await fetchDirectBinanceMarketSnapshot('4h', 100, 'BINANCE_PERP');
        expect(calls.every((u) => u.startsWith(DIRECT_VENUE_REST_BASE.BINANCE_PERP))).toBe(true);
        expect(snap.venue).toBe('BINANCE_PERP');
        expect(snap.source).toBe('BINANCE_PERP');
        expect(snap.candles).toHaveLength(1);
        expect(snap.candles[0].close).toBe(90250);
    });

    it('fetches history, volume profile, and depth directly for Spot and Perp', async () => {
        const calls: string[] = [];
        globalThis.fetch = vi.fn(async (input: RequestInfo | URL) => {
            const url = String(input);
            calls.push(url);
            if (url.includes('/depth')) {
                return new Response(
                    JSON.stringify({ lastUpdateId: 99, bids: [['90000', '2']], asks: [['90010', '3']] }),
                    { status: 200, headers: { 'content-type': 'application/json' } },
                );
            }
            return new Response(
                JSON.stringify([
                    [1_700_000_000_000, '90000', '90200', '89900', '90100', '10', 1_700_000_899_999, '901000', 80, '5.5', '495550', '0'],
                ]),
                { status: 200, headers: { 'content-type': 'application/json' } },
            );
        }) as unknown as typeof fetch;

        const hist = await fetchDirectBinanceHistoryBars('1h', 500, 1_700_003_600_000, 'BINANCE_PERP');
        const vp = await fetchDirectBinanceVolumeProfile('15m', 1_700_000_000_000, 1_700_003_599_999, 'BINANCE_SPOT');
        const depth = await fetchDirectBinanceDepthSnapshot(500, 'BINANCE_PERP');

        expect(calls[0]).toContain(`${DIRECT_VENUE_REST_BASE.BINANCE_PERP}/klines`);
        expect(calls[1]).toContain(`${DIRECT_VENUE_REST_BASE.BINANCE_SPOT}/klines`);
        expect(calls[2]).toContain(`${DIRECT_VENUE_REST_BASE.BINANCE_PERP}/depth`);
        expect(hist).toHaveLength(1);
        expect(vp.venue).toBe('BINANCE_SPOT');
        expect(depth.book.lastUpdateId).toBe(99);
    });
});
