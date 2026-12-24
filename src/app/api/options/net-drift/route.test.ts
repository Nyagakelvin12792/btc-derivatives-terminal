import { expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { GET } from './route';
import { normalizeBookSummaryPayload, normalizeDeribitOptions } from '../../../../lib/deribit/normalization';
const chain = vi.hoisted(() => vi.fn());
const tape = vi.hoisted(() => vi.fn());
vi.mock('../../../../lib/deribit/client.server', () => ({
    fetchDeribitOptionChain: chain,
    fetchDeribitOptionTradeHistory: tape,
}));
it('does not mix exact expiries or silently widen an unavailable filter', async () => {
    const codes = ['1JAN37', '2JAN37'];
    const options = normalizeDeribitOptions(
        normalizeBookSummaryPayload({
            result: codes.map((expiry) => ({
                instrument_name: 'BTC-' + expiry + '-50000-C',
                mark_iv: 55,
                open_interest: 2,
                volume: 1,
            })),
        }),
        new Date('2036-12-31T23:59Z'),
    );
    const trades = codes.map((expiryStr, i) => ({
        expiryStr,
        tradeId: String(i),
        optionType: 'call',
        strike: 50000,
        instrumentName: 'BTC-' + expiryStr + '-50000-C',
        priceBtc: 0.01,
        indexPriceUsd: 50000,
        amountBtc: 1,
        premiumUsd: 500,
        direction: 'buy',
        ivPct: 55,
        timestampMs: Date.now() - 90000,
    }));
    chain.mockResolvedValue({ spotPrice: 50000, options });
    tape.mockResolvedValue({ trades, verified: true, complete: false, coveredFromMs: Date.now() - 1000000 });
    const get = (code: string) =>
        GET(new NextRequest('http://localhost/api/options/net-drift?range=24h&dte=ALL&expiry=' + code));
    expect(await (await get(codes[1])).json()).toMatchObject({
        tradeCount: 1,
        netDriftUsd: 500,
        strikeFlows15m: [{ strike: 50000, netUsd: 500, trades: 1 }],
        wallFlows15m: {
            expiries: [codes[1]],
            rows: [{ strike: 50000, trades: 1, matched: 1, deltaUsd: expect.any(Number), net: 500 }],
        },
        exactExpiry: codes[1],
        historyComplete: false,
        audit: { matched: true, unique: 1 },
    });
    expect(await (await get('3JAN37')).json()).toMatchObject({ tradeCount: 0, wallLevels: [] });
    tape.mockResolvedValueOnce({ trades, verified: true, coveredFromMs: Date.now() - 1000 });
    expect(await (await get(codes[1])).json()).toMatchObject({strikeFlows15m:null, wallFlows15m:null});
    chain.mockRejectedValueOnce(Error('offline'));
    expect((await get(codes[0])).status).toBe(503);
});
