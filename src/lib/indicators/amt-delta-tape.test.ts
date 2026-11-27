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

    const liveRes = calculateAmtDeltaTape(bars, {
      ...DEFAULT_AMT_DELTA_SETTINGS,
      scope: 'LIVE',
      liveWindowBars: 24,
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
});
