import { afterEach, describe, expect, it, vi } from 'vitest';
import { binanceStreamUrl } from './stream-endpoints';
import { ValidatedBinanceStream, type StreamSocket } from './validated-stream';
import { parseCombinedMessage, parseKlineEvent } from './stream-messages';
import { normalizeBinanceOrderBook } from './normalization';
import { createLiquidityWorkerConfig } from './liquidity-worker-protocol';
import { createAggregateTradeWorkerConfig } from '../orderflow/aggregate-trade-worker-protocol';

const kline = {
    e: 'kline', E: 1796227776790, s: 'BTCUSDT', k: {
        t: 1796227200000, T: 1796228099999, s: 'BTCUSDT', i: '15m',
        o: '59667.10', c: '59729.90', h: '59730.00', l: '59566.80', v: '1075.274',
        n: 36556, q: '64142910.97830', V: '499.939',
    },
};
function message(data = kline, stream = 'btcusdt@kline_15m') { return JSON.stringify({ stream, data }); }
class Socket implements StreamSocket {
    onopen: (() => void) | null = null;
    onmessage: ((e: { data: unknown }) => void) | null = null;
    onclose: (() => void) | null = null;
    onerror: (() => void) | null = null;
    close = vi.fn();
}

afterEach(() => vi.useRealTimers());
describe('Binance routed-stream migration', () => {
    it('routes futures trades/candles to market and both depth consumers to public, preserving Spot', () => {
        expect(createAggregateTradeWorkerConfig({ venue: 'BINANCE_PERP' }).streamUrl).toBe('wss://fstream.binance.com/market/stream?streams=btcusdt@aggTrade');
        expect(createLiquidityWorkerConfig({ venue: 'BINANCE_PERP' }).streamUrl).toBe('wss://fstream.binance.com/public/ws/btcusdt@depth@100ms');
        expect(binanceStreamUrl('BINANCE_PERP', 'btcusdt@kline_15m', 'market')).toContain('/market/stream?streams=');
        expect(binanceStreamUrl('BINANCE_PERP', 'btcusdt@depth20@100ms', 'public')).toContain('/public/stream?streams=');
        expect(binanceStreamUrl('BINANCE_SPOT', 'btcusdt@kline_1m', 'market')).toBe('wss://stream.binance.com:9443/stream?streams=btcusdt@kline_1m');
    });

    it('normalizes a captured migrated candle and rejects wrong instruments, intervals and impossible bars', () => {
        expect(parseKlineEvent(kline, '15m')).toEqual(expect.objectContaining({ close: 59729.9, volume: 1075.274, delta: expect.closeTo(-75.396) }));
        expect(parseKlineEvent(kline, '1h')).toBeNull();
        expect(parseKlineEvent({ ...kline, s: 'ETHUSDT' }, '15m')).toBeNull();
        expect(parseKlineEvent({ ...kline, st: 2 }, '15m')).toBeNull();
        for (const patch of [{ c: 'NaN' }, { v: '-1' }, { V: '999999' }, { h: '1' }, { n: 1.5 }]) {
            expect(parseKlineEvent({ ...kline, k: { ...kline.k, ...patch } }, '15m')).toBeNull();
        }
    });

    it('accepts futures partial book b/a/u and Spot REST bids/asks without changing BTC units', () => {
        const levels = { bids: [['59729.9', '2']], asks: [['59730', '3']] };
        const rest = normalizeBinanceOrderBook({ ...levels, lastUpdateId: 12308926756287 });
        const futures = normalizeBinanceOrderBook({ e: 'depthUpdate', s: 'BTCUSDT', ps: 'BTCUSDT', st: 1, u: 12308926756287, b: levels.bids, a: levels.asks });
        expect(futures).toEqual(rest);
        expect(futures.bidDepthUsd).toBe(59729.9 * 2);
        expect(() => normalizeBinanceOrderBook({ st: 2, u: 1, b: levels.bids, a: levels.asks })).toThrow();
    });

    it('keeps candles CONNECTING through handshakes, depth, malformed data and wrong intervals', () => {
        vi.useFakeTimers();
        const sockets: Socket[] = [];
        const states: string[] = [];
        const stream = new ValidatedBinanceStream({
            url: 'wss://example.test', state: (s) => states.push(s),
            createSocket: () => { const s = new Socket(); sockets.push(s); return s; },
            accept: (raw) => {
                const m = typeof raw === 'string' ? parseCombinedMessage(raw) : null;
                return Boolean(m && m.stream === 'btcusdt@kline_15m' && parseKlineEvent(m.data, '15m'));
            },
        });
        stream.start();
        sockets[0].onopen?.();
        sockets[0].onmessage?.({ data: '{broken' });
        sockets[0].onmessage?.({ data: message(kline, 'btcusdt@depth20@100ms') });
        sockets[0].onmessage?.({ data: message({ ...kline, k: { ...kline.k, i: '1h' } }) });
        expect(states).toEqual(['CONNECTING']);
        sockets[0].onmessage?.({ data: message() });
        expect(states.at(-1)).toBe('LIVE');
        stream.stop();
        expect(vi.getTimerCount()).toBe(0);
    });

    it('reconnects silent and stalled streams and isolates candle health from public depth', () => {
        vi.useFakeTimers();
        const sockets: Socket[] = [];
        const states: string[] = [];
        const recovery = vi.fn();
        const stream = new ValidatedBinanceStream({
            url: 'wss://example.test', state: (s) => states.push(s), accept: (raw) => raw === 'valid', onRecovery: recovery,
            createSocket: () => { const s = new Socket(); sockets.push(s); return s; },
        });
        const depth = new ValidatedBinanceStream({ url: 'wss://depth.test', state: () => {}, accept: () => true, createSocket: () => new Socket() });
        stream.start(); depth.start(); sockets[0].onopen?.();
        vi.advanceTimersByTime(11_000);
        expect(states.at(-1)).toBe('STALE');
        const late = sockets[0].onmessage;
        vi.advanceTimersByTime(1_000);
        expect(sockets).toHaveLength(2);
        late?.({ data: 'valid' });
        expect(states.at(-1)).toBe('CONNECTING');
        sockets[1].onmessage?.({ data: 'valid' });
        expect(states.at(-1)).toBe('LIVE');
        vi.advanceTimersByTime(11_000);
        expect(states.at(-1)).toBe('STALE');
        vi.advanceTimersByTime(1_000);
        sockets[2].onmessage?.({ data: 'valid' });
        expect(recovery).toHaveBeenCalledOnce();
        stream.stop(); depth.stop();
        expect(vi.getTimerCount()).toBe(0);
    });
});
