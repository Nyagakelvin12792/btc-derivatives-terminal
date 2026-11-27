import { describe, expect, it } from 'vitest';
import { createDemoMarketBars, type DemoMarketBar } from '../ui/market-fixtures';
import { DEFAULT_LUX_SESSIONS_SETTINGS } from './lux-sessions-settings';
import {
  calculateLuxSessions,
  calculateTradingSessions,
  resolveTimezoneOffsetMinutes,
} from './trading-sessions';

describe('LuxAlgo Sessions Engine & Timezone Resolution (UX22)', () => {
  it('resolves fixed UTC offsets and IANA DST offsets accurately', () => {
    expect(resolveTimezoneOffsetMinutes('UTC', Date.UTC(2026, 6, 1) / 1000)).toBe(0);
    expect(resolveTimezoneOffsetMinutes('UTC+3', Date.UTC(2026, 6, 1) / 1000)).toBe(180);
    expect(resolveTimezoneOffsetMinutes('UTC-5', Date.UTC(2026, 6, 1) / 1000)).toBe(-300);

    const summerNy = resolveTimezoneOffsetMinutes(
      'America/New_York',
      Date.UTC(2026, 6, 15, 14, 0, 0) / 1000
    );
    const winterNy = resolveTimezoneOffsetMinutes(
      'America/New_York',
      Date.UTC(2026, 0, 15, 14, 0, 0) / 1000
    );
    expect(summerNy).toBe(-240);
    expect(winterNy).toBe(-300);
  });

  it('computes NY/London/Tokyo sessions, midnight-wrapping Sydney, 50% mean, VWAP & daily dividers', () => {
    // 48h of 1h candles starting 2026-11-24 00:00 UTC -> spans 2 full days including 21:00->06:00 Sydney wrap
    const t0 = Date.UTC(2026, 10, 24, 0, 0, 0) / 1000;
    const bars: DemoMarketBar[] = Array.from({ length: 48 }, (_, i) => ({
      time: (t0 + i * 3600) as DemoMarketBar['time'],
      open: 68_000 + i * 20,
      high: 68_200 + i * 20,
      low: 67_850 + i * 20,
      close: 68_100 + i * 20,
      volume: 150 + (i % 6) * 25,
    }));

    const settings = {
      ...DEFAULT_LUX_SESSIONS_SETTINGS,
      sydney: { ...DEFAULT_LUX_SESSIONS_SETTINGS.sydney, enabled: true },
      newYork: { ...DEFAULT_LUX_SESSIONS_SETTINGS.newYork, showVwap: true },
    };

    const result = calculateLuxSessions(bars, settings);
    expect(result.boxes.length).toBeGreaterThan(0);
    expect(result.dailyDividers.length).toBeGreaterThanOrEqual(2);
    expect(result.overlaps.length).toBeGreaterThan(0); // London 07..16 & NY 13..22 overlap 13..16

    const sydneyBoxes = result.boxes.filter((b) => b.sessionId === 'SYDNEY');
    expect(sydneyBoxes.length).toBeGreaterThanOrEqual(1);
    const fullSydney = sydneyBoxes.find((b) => b.startSec === t0 + 21 * 3600);
    expect(fullSydney).toBeDefined();
    expect(fullSydney!.endSec).toBe(t0 + 29 * 3600); // 21:00..05:00 bars unified inside single box

    const ny = result.boxes.find((b) => b.sessionId === 'NEW_YORK')!;
    expect(ny.mean).toBe((ny.high + ny.low) / 2);
    expect(ny.vwapPoints.length).toBeGreaterThan(2);
    expect(result.dashboardRows.length).toBe(4);
    expect(result.dashboardRows.filter((r) => r.enabled).length).toBe(4);
  });

  it('preserves legacy calculateTradingSessions contract untouched', () => {
    const demoBars = createDemoMarketBars(68_000, 288, 300);
    const legacy = calculateTradingSessions(demoBars);
    expect(legacy.some((s) => s.session === 'NEW_YORK')).toBe(true);
  });
});
