import { afterEach, expect, it, vi } from 'vitest';
import { normalizeBookSummaryPayload, normalizeDeribitOptions } from '../../../../lib/deribit/normalization';
import { GET, POST } from './route';

const { rpc, chain, bars, tape, prints } = vi.hoisted(() => ({
    rpc: vi.fn(), chain: vi.fn(), bars: vi.fn(), tape: vi.fn(), prints: vi.fn(),
}));
vi.mock('../../../../lib/supabase/client.server', () => ({ wallRpc: rpc }));
vi.mock('../../../../lib/deribit/client.server', () => ({
    fetchDeribitOptionChain: chain, fetchDeribitOptionTradeHistory: tape,
}));
vi.mock('../../../../lib/binance/client.server', () => ({
    fetchBinanceDepthSnapshot: async () => undefined, fetchBinanceHistoryPage: bars, fetchBinanceHistoricalAggTrades: prints,
}));
const url = 'https://example.test/api/cron/wall-validation';
const token = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
const post = () => POST(new Request(url, { method: 'POST', headers: { authorization: 'Bearer ' + token } }));
afterEach(() => { vi.resetAllMocks(); vi.useRealTimers(); });

it('refuses missing and unissued tickets before market access', async () => {
    expect((await POST(new Request(url, {method: 'POST'}))).status).toBe(401);
    expect(rpc).not.toHaveBeenCalled();
    rpc.mockResolvedValue(null);
    expect((await post()).status).toBe(403);
    expect(chain).not.toHaveBeenCalled();
});

it('serves only committed reports and rejects invalid page boundaries', async () => {
    expect((await GET(new Request(url + '?before=bad'))).status).toBe(400);
    rpc.mockResolvedValueOnce({ last: null, events: [] });
    expect((await GET(new Request(url))).status).toBe(503);
    rpc.mockResolvedValueOnce({ scope: 'ALL', last: 123, events: [] });
    expect((await GET(new Request(url))).status).toBe(503);
    rpc.mockResolvedValueOnce({ scope: '0D', last: 123, events: [] });
    expect(await (await GET(new Request(url))).json()).toEqual({scope: '0D', last: 123, events: []});
});

it('writes the closed minute once, skips unrelated aggressor prints and fails closed on demo data', async () => {
    const slot = Date.UTC(2026, 11, 24, 12);
    vi.useFakeTimers().setSystemTime(slot + 6000);
    const options = normalizeDeribitOptions(normalizeBookSummaryPayload({
        result: ['C', 'P'].map(side => ({
            instrument_name: 'BTC-25DEC26-50000-' + side, mark_iv: 55, open_interest: 100, volume: 5,
        })),
    }), new Date());
    const page = {
        source: 'BINANCE_PERP', symbol: 'BTCUSDT', interval: '1m', dataMode: 'LIVE',
        candles: Array.from({ length: 15 }, (_, i) => ({
            time: slot / 1000 - (15-i)*60, closeTime: slot - (14-i)*60000 - 1,
            high: 49910, low: 49890, close: 49900, delta: 4, volume: 10,
        })),
    };
    const next = normalizeDeribitOptions(normalizeBookSummaryPayload({
        result: ['C', 'P'].map(side => ({
            instrument_name: 'BTC-26DEC26-50000-' + side, mark_iv: 55, open_interest: 50000, volume: 5,
        })),
    }), new Date());
    chain.mockResolvedValue({ spotPrice: 49900, options: [...next, ...options] });
    bars.mockResolvedValue(page);
    tape.mockResolvedValue({ verified: true, coveredFromMs: slot - 900000, trades: [] });
    rpc.mockResolvedValueOnce({slot, state: {}, history: [], events: []}).mockResolvedValueOnce(true);
    expect((await post()).status).toBe(204);
    expect(tape).toHaveBeenCalledWith(slot-900000, slot-1);
    expect(prints).not.toHaveBeenCalled();
    expect(rpc.mock.calls[1][1].payload).toMatchObject({
        flow: true, observation: {cvd: 60, close: 49900}, state: {last: slot}, events: [],
    });
    const saved = rpc.mock.calls[1][1].payload;
    expect(saved.frame.scope).toBe('0D');
    expect(saved.frame.levels['call/50000'].oi).toBe(100);
    expect(saved.observation.expiry).toBe(Date.UTC(2026, 11, 25, 8));
    chain.mockResolvedValueOnce({spotPrice: 49900, options: next});
    rpc.mockResolvedValueOnce({slot, state: {}, history: [], events: []});
    expect((await post()).status).toBe(503);
    bars.mockResolvedValue({...page, dataMode: 'DEMO'});
    rpc.mockResolvedValueOnce({slot, state: {}, history: [], events: []});
    expect((await post()).status).toBe(503);
    expect(rpc).toHaveBeenCalledTimes(4);
});
