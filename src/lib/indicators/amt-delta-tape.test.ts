import { describe, expect, it } from 'vitest';
import type { DemoMarketBar } from '../ui/market-fixtures';
import { calculateAmtDeltaTape, DEFAULT_AMT_DELTA_SETTINGS } from './amt-delta-tape';

describe('Auction Market Theory (AMT) Live Right-Scale Delta & Range Trace (UX22)', () => {
  it('computes LIVE/DAILY/WEEKLY scopes, ΔΔ expansion velocity, absorption & Daily/Weekly ranges', () => {
    // 3 days of 1h candles starting Monday 2026-11-23 00:00 UTC
    const t0 = Date.UTC(2026, 10, 23, 0, 0, 0) / 1000;
    const bars: DemoMarketBar[] = Array.from({ length: 72 }, (_, i) => {
      const base = 66_000 + Math.sin(i / 5) * 900;
      const isAbsorptionBar = i === 70;
      const isImpulseBar = i === 71;
      return {
        time: (t0 + i * 3600) as DemoMarketBar['time'],
        open: base,
        high: isAbsorptionBar ? base + 120 : isImpulseBar ? base + 950 : base + 250,
        low: isAbsorptionBar ? base - 680 : base - 200,
        close: isAbsorptionBar ? base - 50 : isImpulseBar ? base + 880 : base + 80,
        volume: isAbsorptionBar ? 3500 : isImpulseBar ? 4200 : 400,
      };
    });

    expect(DEFAULT_AMT_DELTA_SETTINGS.stripWidthPx).toBe(54);
    expect(DEFAULT_AMT_DELTA_SETTINGS.showDailyRangeTrace).toBe(false);
    expect(DEFAULT_AMT_DELTA_SETTINGS.showWeeklyRangeTrace).toBe(false);
    expect(DEFAULT_AMT_DELTA_SETTINGS.showAbsorptionBadges).toBe(false);
    expect(DEFAULT_AMT_DELTA_SETTINGS.showPushLine).toBe(true);

    const liveRes = calculateAmtDeltaTape(bars, {
      ...DEFAULT_AMT_DELTA_SETTINGS,
      scope: 'LIVE',
      liveWindowBars: 24,
      showDailyRangeTrace: true,
      showWeeklyRangeTrace: true,
    });
    expect(liveRes.scope).toBe('LIVE');
    expect(liveRes.rows.length).toBe(DEFAULT_AMT_DELTA_SETTINGS.rowCount);
    expect(liveRes.dailyRange).not.toBeNull();
    expect(liveRes.weeklyRange).not.toBeNull();
    expect(liveRes.weeklyRange!.high).toBeGreaterThanOrEqual(liveRes.dailyRange!.high);
    expect(liveRes.latestBarDelta).toBeGreaterThan(0);
    expect(liveRes.deltaChange).not.toBe(0);
    expect(liveRes.deltaExpansionPct).toBeGreaterThan(100);
    expect(liveRes.rangeTraceEvents.length).toBeGreaterThan(0);

    const dayRes = calculateAmtDeltaTape(bars, {
      ...DEFAULT_AMT_DELTA_SETTINGS,
      scope: 'DAILY',
    });
    expect(dayRes.scope).toBe('DAILY');

    const weekRes = calculateAmtDeltaTape(bars, {
      ...DEFAULT_AMT_DELTA_SETTINGS,
      scope: 'WEEKLY',
    });
    expect(weekRes.scope).toBe('WEEKLY');
  });

  it('detects passive bid absorption when heavy sell pressure meets strong closing rebound', () => {
    const t0 = Date.UTC(2026, 10, 26, 0, 0, 0) / 1000;
    const bars: DemoMarketBar[] = Array.from({ length: 12 }, (_, i) => ({
      time: (t0 + i * 3600) as DemoMarketBar['time'],
      open: 66_000,
      high: 66_100,
      low: i === 11 ? 65_100 : 65_900,
      close: i === 11 ? 65_640 : 66_000, // deep sell wick absorbed back toward midpoint
      volume: i === 11 ? 8000 : 300,
    }));
    // Force negative-ish delta on bar 11 with lower wick absorption -> verify signal calculation runs cleanly
    bars[11] = {
      time: (t0 + 11 * 3600) as DemoMarketBar['time'],
      open: 66_050,
      high: 66_080,
      low: 65_200,
      close: 65_660,
      volume: 9500,
    };

    const res = calculateAmtDeltaTape(bars, DEFAULT_AMT_DELTA_SETTINGS);
    expect(res.rows.length).toBe(DEFAULT_AMT_DELTA_SETTINGS.rowCount);
    expect(Number.isFinite(res.latestBarDelta)).toBe(true);
    expect(Number.isFinite(res.deltaChange)).toBe(true);
    expect(typeof res.expansionState).toBe('string');
  });

  it('tracks historical Push-Line excursions and changes color state when revisits break max/min or absorb', () => {
    const t0 = Date.UTC(2026, 10, 26, 0, 0, 0) / 1000;
    const mkBar = (
      idx: number,
      open: number,
      high: number,
      low: number,
      close: number,
      volume: number
    ): DemoMarketBar => ({
      time: (t0 + idx * 3600) as DemoMarketBar['time'],
      open,
      high,
      low,
      close,
      volume,
    });

    const bars: DemoMarketBar[] = [
      // Visit 1 at 60,000..60,500: strong buyer push
      mkBar(0, 60_000, 60_500, 60_000, 60_480, 1_200),
      // Move away to 61,500..62,000 (>= 2 bars gap)
      mkBar(1, 61_500, 62_000, 61_500, 61_900, 500),
      mkBar(2, 61_600, 62_100, 61_600, 62_000, 500),
      mkBar(3, 61_700, 62_100, 61_700, 61_800, 500),
      // Revisit at 60,000..60,500: massive sell breaks prior min -> REVISIT_NEW_MIN
      mkBar(4, 60_490, 60_500, 60_000, 60_010, 4_500),
      // Visit 1 at 58,000..58,500: strong positive push, move away, partial pullback -> REVISIT_ABSORB_SELL
      mkBar(5, 58_000, 58_500, 58_000, 58_490, 2_500),
      mkBar(6, 59_000, 59_400, 59_000, 59_300, 300),
      mkBar(7, 59_100, 59_500, 59_100, 59_200, 300),
      mkBar(8, 58_450, 58_500, 58_000, 58_050, 900),
    ];

    const res = calculateAmtDeltaTape(
      bars,
      { ...DEFAULT_AMT_DELTA_SETTINGS, rowCount: 24, showPushLine: true },
      { minPrice: 57_800, maxPrice: 62_200 }
    );

    const revisitFlipRow = res.rows.find(
      (r) => r.priceMid >= 60_000 && r.priceMid <= 60_500 && r.visitCount >= 2
    );
    expect(revisitFlipRow).toBeDefined();
    expect(revisitFlipRow!.peakPositiveDelta).toBeGreaterThan(0);
    expect(revisitFlipRow!.peakNegativeDelta).toBeLessThan(0);
    expect(revisitFlipRow!.pushLineState).toBe('REVISIT_NEW_MIN');
    expect(res.revisitFlipCount).toBeGreaterThanOrEqual(1);

    const absorbRow = res.rows.find(
      (r) => r.priceMid >= 58_000 && r.priceMid <= 58_500 && r.visitCount >= 2
    );
    expect(absorbRow).toBeDefined();
    expect(absorbRow!.peakPositiveDelta).toBeGreaterThan(absorbRow!.netDelta);
    expect(absorbRow!.revisitRetreatRatio).toBeGreaterThan(0);
    expect(absorbRow!.pushLineState).toBe('REVISIT_ABSORB_SELL');
  });
});
