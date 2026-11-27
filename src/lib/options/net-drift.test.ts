import { describe, expect, it } from 'vitest';
import type { DeribitOptionTrade } from '../deribit/client.server';
import { computeNetDrift } from './net-drift';

describe('Real-Time Deribit Options Net Drift & Wall Flow Confirmation (UX23)', () => {
  const baseTs = Date.UTC(2026, 10, 27, 15, 0, 0);

  it('accumulates Call Drift, Put Drift, Net Drift (Call - Put), and time-series buckets accurately', () => {
    const trades: DeribitOptionTrade[] = [
      {
        tradeId: 't1',
        timestampMs: baseTs,
        instrumentName: 'BTC-29NOV26-68000-C',
        strike: 68_000,
        optionType: 'call',
        expiryStr: '29NOV26',
        direction: 'buy',
        amountBtc: 5,
        priceBtc: 0.01,
        indexPriceUsd: 60_000,
        premiumUsd: 3_000,
        ivPct: 50,
      },
      {
        tradeId: 't2',
        timestampMs: baseTs + 60_000,
        instrumentName: 'BTC-29NOV26-58000-P',
        strike: 58_000,
        optionType: 'put',
        expiryStr: '29NOV26',
        direction: 'sell',
        amountBtc: 4,
        priceBtc: 0.005,
        indexPriceUsd: 60_100,
        premiumUsd: 1_202,
        ivPct: 52,
      },
    ];

    const summary = computeNetDrift(trades, {
      spotPrice: 60_100,
      callWall: 68_000,
      putWall: 58_000,
      gammaFlip: 63_400,
      upper1Sigma: 63_500,
      lower1Sigma: 57_300,
    });

    expect(summary.tradeCount).toBe(2);
    expect(summary.callDriftUsd).toBe(3_000);
    expect(summary.putDriftUsd).toBe(-1_202);
    expect(summary.netDriftUsd).toBe(4_202);
    expect(summary.series).toHaveLength(2);
    expect(summary.series[0].netDriftUsd).toBe(3_000);
    expect(summary.series[1].netDriftUsd).toBe(4_202);
    expect(summary.recentPrints[0].tradeId).toBe('t2');
  });

  it('confirms HOLDING vs BREAK_RISK verdicts around Call Wall and Put Wall', () => {
    const trades: DeribitOptionTrade[] = [
      // Heavy aggressive Call SELLING at Call Wall ($68k) -> ceiling HOLDING
      {
        tradeId: 'cw-sell',
        timestampMs: baseTs,
        instrumentName: 'BTC-4DEC26-68000-C',
        strike: 68_000,
        optionType: 'call',
        expiryStr: '4DEC26',
        direction: 'sell',
        amountBtc: 25,
        priceBtc: 0.02,
        indexPriceUsd: 60_000,
        premiumUsd: 30_000,
        ivPct: 48,
      },
      // Heavy aggressive Put BUYING at Put Wall ($58k) -> floor BREAK_RISK
      {
        tradeId: 'pw-buy',
        timestampMs: baseTs + 30_000,
        instrumentName: 'BTC-4DEC26-58000-P',
        strike: 58_000,
        optionType: 'put',
        expiryStr: '4DEC26',
        direction: 'buy',
        amountBtc: 30,
        priceBtc: 0.015,
        indexPriceUsd: 60_000,
        premiumUsd: 27_000,
        ivPct: 54,
      },
    ];

    const summary = computeNetDrift(trades, {
      spotPrice: 60_000,
      callWall: 68_000,
      putWall: 58_000,
      gammaFlip: 63_400,
    });

    const cw = summary.wallLevels.find((w) => w.id === 'CALL_WALL')!;
    const pw = summary.wallLevels.find((w) => w.id === 'PUT_WALL')!;

    expect(cw.verdict).toBe('HOLDING');
    expect(cw.netCallDriftUsd).toBe(-30_000);

    expect(pw.verdict).toBe('BREAK_RISK');
    expect(pw.netPutDriftUsd).toBe(27_000);
  });
});
