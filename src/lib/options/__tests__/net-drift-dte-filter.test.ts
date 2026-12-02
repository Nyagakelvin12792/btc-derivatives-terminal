import { describe, expect, it } from 'vitest';
import type { DeribitOptionTrade } from '../../deribit/client.server';
import { computeNetDrift, filterDeribitOptionTradesByDte } from '../net-drift';

function makeTrade(overrides: Partial<DeribitOptionTrade>): DeribitOptionTrade {
    return {
        tradeId: `tr-${Math.random()}`,
        timestampMs: Date.UTC(2026, 11, 2, 10, 0, 0),
        instrumentName: 'BTC-3DEC26-60000-C',
        strike: 60_000,
        optionType: 'call',
        expiryStr: '3DEC26',
        direction: 'buy',
        amountBtc: 10,
        priceBtc: 0.02,
        indexPriceUsd: 60_000,
        premiumUsd: 12_000,
        ivPct: 50,
        ...overrides,
    };
}

describe('Net Drift Expiry Filtering, Missing Coverage, 15m Slope, & Worked Example', () => {
    it('isolates opposite flows between two expiries and distinguishes missing coverage from zero', () => {
        const now = new Date('2026-12-02T10:00:00Z');
        // 3DEC26 is 0.92 days away -> 0D bucket (bullish: call buying)
        // 10DEC26 is 7.92 days away -> >3D/30D bucket (bearish: put buying)
        const mixedTrades: DeribitOptionTrade[] = [
            makeTrade({
                tradeId: 'front-bull',
                instrumentName: 'BTC-3DEC26-62000-C',
                expiryStr: '3DEC26',
                optionType: 'call',
                direction: 'buy',
                premiumUsd: 80_000,
                timestampMs: now.getTime() - 2 * 60_000,
            }),
            makeTrade({
                tradeId: 'weekly-bear',
                instrumentName: 'BTC-10DEC26-58000-P',
                expiryStr: '10DEC26',
                optionType: 'put',
                direction: 'buy',
                premiumUsd: 120_000,
                timestampMs: now.getTime() - 60_000,
            }),
        ];

        const zeroDteTrades = filterDeribitOptionTradesByDte(mixedTrades, '0D', now);
        const sevenToTenDteTrades = filterDeribitOptionTradesByDte(mixedTrades, '10D', now);
        const twoDteEmptyTrades = filterDeribitOptionTradesByDte(mixedTrades, '2D', now);

        const zeroDrift = computeNetDrift(zeroDteTrades, {
            spotPrice: 60_000,
            callWall: 62_000,
            putWall: 58_000,
            gammaFlip: 60_000,
        }, '0D', now.toISOString(), { unfilteredTradeCount: mixedTrades.length });
        expect(zeroDrift.netDriftUsd).toBe(80_000);
        expect(zeroDrift.coverageStatus).toBe('MEASURED');

        const tenDrift = computeNetDrift(sevenToTenDteTrades, {
            spotPrice: 60_000,
            callWall: 62_000,
            putWall: 58_000,
            gammaFlip: 60_000,
        }, '10D', now.toISOString(), { unfilteredTradeCount: mixedTrades.length });
        // 10D includes <=10D (both +80k and -120k) -> net -$40k; isolate 10DEC26 explicitly via allowedExpiries
        expect(tenDrift.netDriftUsd).toBe(-40_000);

        const onlyTenExpiryTrades = filterDeribitOptionTradesByDte(
            mixedTrades,
            '7D',
            now,
            new Set(['10DEC26']),
        );
        const onlyTenDrift = computeNetDrift(onlyTenExpiryTrades, {
            spotPrice: 60_000,
            callWall: 62_000,
            putWall: 58_000,
            gammaFlip: 60_000,
        }, '7D', now.toISOString(), { unfilteredTradeCount: mixedTrades.length });
        expect(onlyTenDrift.netDriftUsd).toBe(-120_000);

        const emptyBucketDrift = computeNetDrift(twoDteEmptyTrades, {
            spotPrice: 60_000,
            callWall: 62_000,
            putWall: 58_000,
            gammaFlip: 60_000,
        }, '2D', now.toISOString(), { unfilteredTradeCount: mixedTrades.length });
        expect(emptyBucketDrift.coverageStatus).toBe('NO_TRADES_IN_EXPIRY');
        expect(emptyBucketDrift.recent15mDriftUsd).toBeNull();
    });

    it('matches the worked example (+$70k call, +$30k put => +$40k net, and -$30k 15m flow invariant to earlier sample trimming)', () => {
        const anchorMs = Date.UTC(2026, 11, 2, 10, 30, 0);
        const earlyTrades: DeribitOptionTrade[] = [
            // Cumulative before last 15m: +$120k call buy, -$50k call sell = +$70k; +$50k put buy, -$50k put sell = $0 -> net +$70k
            makeTrade({
                tradeId: 'earlier-call-buy',
                optionType: 'call',
                direction: 'buy',
                premiumUsd: 120_000,
                timestampMs: anchorMs - 40 * 60_000,
            }),
            makeTrade({
                tradeId: 'earlier-call-sell',
                optionType: 'call',
                direction: 'sell',
                premiumUsd: 50_000,
                timestampMs: anchorMs - 30 * 60_000,
            }),
            makeTrade({
                tradeId: 'earlier-put-buy',
                optionType: 'put',
                direction: 'buy',
                premiumUsd: 50_000,
                timestampMs: anchorMs - 25 * 60_000,
            }),
            makeTrade({
                tradeId: 'earlier-put-sell',
                optionType: 'put',
                direction: 'sell',
                premiumUsd: 50_000,
                timestampMs: anchorMs - 20 * 60_000,
            }),
        ];
        const recent15mTrades: DeribitOptionTrade[] = [
            // Inside last 15m: put buying +$30,000 => adds +$30k to put drift, subtracts $30k from net drift
            makeTrade({
                tradeId: 'recent-put-buy',
                optionType: 'put',
                direction: 'buy',
                premiumUsd: 30_000,
                timestampMs: anchorMs - 5 * 60_000,
            }),
        ];

        const fullSummary = computeNetDrift(
            [...earlyTrades, ...recent15mTrades],
            { spotPrice: 60_000, callWall: 65_000, putWall: 55_000, gammaFlip: 60_000 },
            'ALL',
            new Date(anchorMs).toISOString(),
            { anchorEndMs: anchorMs },
        );
        expect(fullSummary.callDriftUsd).toBe(70_000);
        expect(fullSummary.putDriftUsd).toBe(30_000);
        expect(fullSummary.netDriftUsd).toBe(40_000);
        expect(fullSummary.recent15mDriftUsd).toBe(-30_000);
        expect(fullSummary.recent15mTradeCount).toBe(1);

        // Trim oldest trade (changing sample start!): 15m flow must stay exactly -$30,000!
        const trimmedSummary = computeNetDrift(
            [...earlyTrades.slice(1), ...recent15mTrades],
            { spotPrice: 60_000, callWall: 65_000, putWall: 55_000, gammaFlip: 60_000 },
            'ALL',
            new Date(anchorMs).toISOString(),
            { anchorEndMs: anchorMs },
        );
        expect(trimmedSummary.recent15mDriftUsd).toBe(-30_000);
    });
});
