import { z } from 'zod';
import type { DemoMarketBar } from '../ui/market-fixtures';

/**
 * Auction Market Theory (AMT) Live Right-Scale Delta Tape & Range Trace Engine (UX22).
 * Tracks live delta changes (ΔΔ), delta expansion velocity, passive absorption vs
 * aggressive rejection, and buyer/seller interactions across Daily & Weekly ranges.
 */
export const AmtDeltaScopeSchema = z.enum(['LIVE', 'DAILY', 'WEEKLY']);
export type AmtDeltaScope = z.infer<typeof AmtDeltaScopeSchema>;

export const AmtDeltaSettingsSchema = z.object({
  enabled: z.boolean().default(true),
  scope: AmtDeltaScopeSchema.default('LIVE'),
  showDailyRangeTrace: z.boolean().default(false),
  showWeeklyRangeTrace: z.boolean().default(false),
  showAbsorptionBadges: z.boolean().default(false),
  showPushLine: z.boolean().default(true),
  rowCount: z.number().min(12).max(96).default(40),
  liveWindowBars: z.number().min(10).max(240).default(48),
  stripWidthPx: z.number().min(36).max(160).default(54),
});

export type AmtDeltaSettings = z.infer<typeof AmtDeltaSettingsSchema>;

export const DEFAULT_AMT_DELTA_SETTINGS: AmtDeltaSettings = AmtDeltaSettingsSchema.parse({});
export const AMT_DELTA_SETTINGS_STORAGE_KEY = 'btc-terminal-amt-delta-v3';

export type AmtPriceSignalKind =
  | 'NONE'
  | 'ABSORPTION_BID'
  | 'ABSORPTION_ASK'
  | 'REJECTION_HIGH'
  | 'REJECTION_LOW';

export type AmtPushLineState =
  | 'NEUTRAL'
  | 'BUY_EXTREME'
  | 'SELL_EXTREME'
  | 'REVISIT_NEW_MAX'
  | 'REVISIT_NEW_MIN'
  | 'REVISIT_ABSORB_BUY'
  | 'REVISIT_ABSORB_SELL';

export type AmtExpansionState =
  | 'EXPANDING_BUY'
  | 'EXPANDING_SELL'
  | 'ABSORBING_ASK'
  | 'ABSORBING_BID'
  | 'REJECTING_HIGH'
  | 'REJECTING_LOW'
  | 'NEUTRAL';

export interface AmtRangeSummary {
  timeframe: 'DAILY' | 'WEEKLY';
  startSec: number;
  high: number;
  low: number;
  eq: number;
  open: number;
  close: number;
  deltaSum: number;
  totalVolume: number;
  controlSide: 'BUYERS' | 'SELLERS' | 'BALANCED';
}

export interface AmtDeltaHistogramRow {
  index: number;
  priceLow: number;
  priceHigh: number;
  priceMid: number;
  buyVolume: number;
  sellVolume: number;
  netDelta: number;
  recentDeltaChange: number;
  totalVolume: number;
  signal: AmtPriceSignalKind;
  peakPositiveDelta: number;
  peakNegativeDelta: number;
  peakAbsExtent: number;
  visitCount: number;
  pushLineState: AmtPushLineState;
  revisitRetreatRatio: number;
}

export interface AmtRangeTraceEvent {
  id: string;
  timeframe: 'DAILY' | 'WEEKLY';
  levelTag: 'D-H' | 'D-EQ' | 'D-L' | 'W-H' | 'W-EQ' | 'W-L';
  price: number;
  timeSec: number;
  side: 'BUYERS' | 'SELLERS';
  action: 'ABSORPTION' | 'REJECTION' | 'ACCEPTANCE';
  deltaAtEvent: number;
}

export interface AmtDeltaTapeResult {
  scope: AmtDeltaScope;
  priceMin: number;
  priceMax: number;
  latestPrice: number;
  latestBarDelta: number;
  prevBarDelta: number;
  deltaChange: number;
  cumulativeDelta: number;
  deltaExpansionPct: number;
  expansionState: AmtExpansionState;
  rows: AmtDeltaHistogramRow[];
  maxAbsDelta: number;
  maxPeakExtent: number;
  revisitFlipCount: number;
  dailyRange: AmtRangeSummary | null;
  weeklyRange: AmtRangeSummary | null;
  rangeTraceEvents: AmtRangeTraceEvent[];
}

function normalizeSec(rawTime: number): number {
  return rawTime > 1e12 ? Math.floor(rawTime / 1000) : Math.floor(rawTime);
}

/**
 * Estimates signed taker delta for an OHLCV candle cleanly using close position within range
 * weighted by body displacement so both absorption wicks and impulse closes are represented.
 */
export function estimateBarDelta(bar: DemoMarketBar): {
  buyVolume: number;
  sellVolume: number;
  netDelta: number;
} {
  const volume = Math.max(0, Number(bar.volume) || 0);
  if (volume <= 0) {
    return { buyVolume: 0, sellVolume: 0, netDelta: 0 };
  }
  const range = Math.max(0, bar.high - bar.low);
  let buyRatio = 0.5;
  if (range > 0) {
    const closePos = (bar.close - bar.low) / range; // 0..1
    const bodyRatio = (bar.close - bar.open) / range; // -1..1
    buyRatio = Math.max(0.08, Math.min(0.92, 0.5 + (closePos - 0.5) * 0.55 + bodyRatio * 0.25));
  } else if (bar.close > bar.open) {
    buyRatio = 0.65;
  } else if (bar.close < bar.open) {
    buyRatio = 0.35;
  }
  const buyVolume = volume * buyRatio;
  const sellVolume = volume - buyVolume;
  return {
    buyVolume,
    sellVolume,
    netDelta: buyVolume - sellVolume,
  };
}

function computePeriodRange(
  bars: DemoMarketBar[],
  startSec: number,
  timeframe: 'DAILY' | 'WEEKLY'
): AmtRangeSummary | null {
  let high = -Infinity;
  let low = Infinity;
  let open = 0;
  let close = 0;
  let deltaSum = 0;
  let totalVolume = 0;
  let count = 0;

  for (let i = 0; i < bars.length; i += 1) {
    const b = bars[i];
    const sec = normalizeSec(Number(b.time));
    if (sec < startSec) continue;
    if (count === 0) open = b.open;
    if (b.high > high) high = b.high;
    if (b.low < low) low = b.low;
    close = b.close;
    totalVolume += Math.max(0, b.volume || 0);
    deltaSum += estimateBarDelta(b).netDelta;
    count += 1;
  }

  if (count === 0 || !Number.isFinite(high) || !Number.isFinite(low)) {
    return null;
  }

  const eq = (high + low) / 2;
  const threshold = Math.max(1e-6, totalVolume * 0.03);
  const controlSide: 'BUYERS' | 'SELLERS' | 'BALANCED' =
    deltaSum > threshold ? 'BUYERS' : deltaSum < -threshold ? 'SELLERS' : 'BALANCED';

  return {
    timeframe,
    startSec,
    high,
    low,
    eq,
    open,
    close,
    deltaSum,
    totalVolume,
    controlSide,
  };
}

export function calculateAmtDeltaTape(
  bars: DemoMarketBar[],
  settings: AmtDeltaSettings,
  visiblePriceRange?: { minPrice: number; maxPrice: number } | null
): AmtDeltaTapeResult {
  if (bars.length === 0) {
    return {
      scope: settings.scope,
      priceMin: 0,
      priceMax: 1,
      latestPrice: 0,
      latestBarDelta: 0,
      prevBarDelta: 0,
      deltaChange: 0,
      cumulativeDelta: 0,
      deltaExpansionPct: 0,
      expansionState: 'NEUTRAL',
      rows: [],
      maxAbsDelta: 1,
      maxPeakExtent: 1,
      revisitFlipCount: 0,
      dailyRange: null,
      weeklyRange: null,
      rangeTraceEvents: [],
    };
  }

  const lastBar = bars[bars.length - 1];
  const lastSec = normalizeSec(Number(lastBar.time));
  const lastDate = new Date(lastSec * 1000);

  const utcDayStartSec = Math.floor(
    Date.UTC(lastDate.getUTCFullYear(), lastDate.getUTCMonth(), lastDate.getUTCDate()) / 1000
  );
  const dayOfWeekMon0 = (lastDate.getUTCDay() + 6) % 7;
  const utcWeekStartSec = utcDayStartSec - dayOfWeekMon0 * 86400;

  const dailyRange = computePeriodRange(bars, utcDayStartSec, 'DAILY');
  const weeklyRange = computePeriodRange(bars, utcWeekStartSec, 'WEEKLY');

  let scopeBars: DemoMarketBar[];
  if (settings.scope === 'DAILY') {
    const filtered = bars.filter((b) => normalizeSec(Number(b.time)) >= utcDayStartSec);
    scopeBars = filtered.length > 0 ? filtered : bars.slice(-Math.min(bars.length, settings.liveWindowBars));
  } else if (settings.scope === 'WEEKLY') {
    const filtered = bars.filter((b) => normalizeSec(Number(b.time)) >= utcWeekStartSec);
    scopeBars = filtered.length > 0 ? filtered : bars.slice(-Math.min(bars.length, settings.liveWindowBars));
  } else {
    scopeBars = bars.slice(-Math.min(bars.length, settings.liveWindowBars));
  }

  // Determine vertical price domain for rows
  let priceMin = visiblePriceRange?.minPrice ?? Infinity;
  let priceMax = visiblePriceRange?.maxPrice ?? -Infinity;
  if (!visiblePriceRange || !Number.isFinite(priceMin) || !Number.isFinite(priceMax) || priceMax <= priceMin) {
    priceMin = Infinity;
    priceMax = -Infinity;
    for (const b of scopeBars) {
      if (b.low < priceMin) priceMin = b.low;
      if (b.high > priceMax) priceMax = b.high;
    }
    const pad = Math.max(1, (priceMax - priceMin) * 0.08);
    priceMin -= pad;
    priceMax += pad;
  }

  const rowCount = Math.max(12, Math.min(96, Math.round(settings.rowCount)));
  const span = Math.max(1e-6, priceMax - priceMin);
  const step = span / rowCount;

  const rowBuys = new Float64Array(rowCount);
  const rowSells = new Float64Array(rowCount);
  const rowRecentDelta = new Float64Array(rowCount);
  const rowUpperWickRejection = new Float64Array(rowCount);
  const rowLowerWickRejection = new Float64Array(rowCount);
  const rowRunningDelta = new Float64Array(rowCount);
  const rowPeakPositive = new Float64Array(rowCount);
  const rowPeakNegative = new Float64Array(rowCount);
  const rowPrevTouchedBar = new Int32Array(rowCount).fill(-1);
  const rowVisitCount = new Int32Array(rowCount);
  const rowPushStates: AmtPushLineState[] = new Array(rowCount).fill('NEUTRAL');

  let cumulativeDelta = 0;
  let absDeltaSum = 0;
  let latestBarDelta = 0;
  let prevBarDelta = 0;
  let latestLowerWickRatio = 0;
  let latestUpperWickRatio = 0;
  let latestClosePos = 0.5;

  const recentThresholdIdx = Math.max(0, scopeBars.length - 3);

  for (let i = 0; i < scopeBars.length; i += 1) {
    const b = scopeBars[i];
    const { buyVolume, sellVolume, netDelta } = estimateBarDelta(b);
    cumulativeDelta += netDelta;
    absDeltaSum += Math.abs(netDelta);

    if (i === scopeBars.length - 2) prevBarDelta = netDelta;
    if (i === scopeBars.length - 1) {
      latestBarDelta = netDelta;
      const r = Math.max(1e-6, b.high - b.low);
      latestLowerWickRatio = (Math.min(b.open, b.close) - b.low) / r;
      latestUpperWickRatio = (b.high - Math.max(b.open, b.close)) / r;
      latestClosePos = (b.close - b.low) / r;
    }

    const rLow = Math.max(0, Math.min(rowCount - 1, Math.floor((b.low - priceMin) / step)));
    const rHigh = Math.max(0, Math.min(rowCount - 1, Math.floor((b.high - priceMin) / step)));
    const touched = Math.max(1, rHigh - rLow + 1);
    const buySlice = buyVolume / touched;
    const sellSlice = sellVolume / touched;
    const deltaSlice = netDelta / touched;

    const barRange = Math.max(1e-6, b.high - b.low);
    const upperWick = (b.high - Math.max(b.open, b.close)) / barRange;
    const lowerWick = (Math.min(b.open, b.close) - b.low) / barRange;

    for (let r = rLow; r <= rHigh; r += 1) {
      rowBuys[r] += buySlice;
      rowSells[r] += sellSlice;

      if (rowPrevTouchedBar[r] === -1 || i - rowPrevTouchedBar[r] >= 2) {
        rowVisitCount[r] += 1;
      }
      rowPrevTouchedBar[r] = i;

      rowRunningDelta[r] += deltaSlice;
      const curDelta = rowRunningDelta[r];
      const peakPos = rowPeakPositive[r];
      const peakNeg = rowPeakNegative[r];

      if (rowVisitCount[r] <= 1) {
        rowPushStates[r] = curDelta >= 0 ? 'BUY_EXTREME' : 'SELL_EXTREME';
      } else {
        if (curDelta > peakPos && curDelta > 0) {
          rowPushStates[r] = 'REVISIT_NEW_MAX';
        } else if (curDelta < peakNeg && curDelta < 0) {
          rowPushStates[r] = 'REVISIT_NEW_MIN';
        } else if (peakPos >= Math.abs(peakNeg) && peakPos > 0 && curDelta < peakPos * 0.75) {
          rowPushStates[r] = curDelta < 0 ? 'REVISIT_NEW_MIN' : 'REVISIT_ABSORB_SELL';
        } else if (Math.abs(peakNeg) > peakPos && curDelta > peakNeg * 0.75) {
          rowPushStates[r] = curDelta > 0 ? 'REVISIT_NEW_MAX' : 'REVISIT_ABSORB_BUY';
        }
      }

      if (curDelta > rowPeakPositive[r]) rowPeakPositive[r] = curDelta;
      if (curDelta < rowPeakNegative[r]) rowPeakNegative[r] = curDelta;

      if (i >= recentThresholdIdx) {
        rowRecentDelta[r] += deltaSlice;
      }
      if (r === rHigh && upperWick >= 0.42) {
        rowUpperWickRejection[r] += Math.abs(netDelta);
      }
      if (r === rLow && lowerWick >= 0.42) {
        rowLowerWickRejection[r] += Math.abs(netDelta);
      }
    }
  }

  const avgAbsBarDelta = absDeltaSum / Math.max(1, scopeBars.length);
  const deltaChange = latestBarDelta - prevBarDelta;
  const deltaExpansionPct =
    avgAbsBarDelta > 0 ? Math.min(500, Math.round((Math.abs(latestBarDelta) / avgAbsBarDelta) * 100)) : 0;

  let expansionState: AmtExpansionState = 'NEUTRAL';
  if (latestBarDelta > avgAbsBarDelta * 1.15 && deltaChange > 0 && latestClosePos >= 0.58) {
    expansionState = 'EXPANDING_BUY';
  } else if (latestBarDelta < -avgAbsBarDelta * 1.15 && deltaChange < 0 && latestClosePos <= 0.42) {
    expansionState = 'EXPANDING_SELL';
  } else if (latestBarDelta < -avgAbsBarDelta * 0.9 && (latestLowerWickRatio > 0.35 || latestClosePos > 0.52)) {
    expansionState = 'ABSORBING_BID';
  } else if (latestBarDelta > avgAbsBarDelta * 0.9 && (latestUpperWickRatio > 0.35 || latestClosePos < 0.48)) {
    expansionState = 'ABSORBING_ASK';
  } else if (latestUpperWickRatio >= 0.45 && deltaChange < 0) {
    expansionState = 'REJECTING_HIGH';
  } else if (latestLowerWickRatio >= 0.45 && deltaChange > 0) {
    expansionState = 'REJECTING_LOW';
  }

  let totalAbsRowDelta = 0;
  let activeRowCount = 0;
  let maxAbsDelta = 1;
  for (let r = 0; r < rowCount; r += 1) {
    const net = rowBuys[r] - rowSells[r];
    const absNet = Math.abs(net);
    if (rowBuys[r] + rowSells[r] > 0) {
      totalAbsRowDelta += absNet;
      activeRowCount += 1;
    }
    if (absNet > maxAbsDelta) maxAbsDelta = absNet;
  }

  const meanAbsRowDelta = activeRowCount > 0 ? totalAbsRowDelta / activeRowCount : 0;
  const rows: AmtDeltaHistogramRow[] = [];
  let maxPeakExtent = Math.max(1e-6, maxAbsDelta);
  let revisitFlipCount = 0;

  for (let r = 0; r < rowCount; r += 1) {
    const priceLow = priceMin + r * step;
    const priceHigh = priceLow + step;
    const priceMid = (priceLow + priceHigh) / 2;
    const buyVolume = rowBuys[r];
    const sellVolume = rowSells[r];
    const netDelta = buyVolume - sellVolume;
    const recentDelta = rowRecentDelta[r];
    const totalVolume = buyVolume + sellVolume;

    const peakPositiveDelta = rowPeakPositive[r];
    const peakNegativeDelta = rowPeakNegative[r];
    const peakAbsExtent = Math.max(
      Math.abs(netDelta),
      peakPositiveDelta,
      Math.abs(peakNegativeDelta)
    );
    if (peakAbsExtent > maxPeakExtent) maxPeakExtent = peakAbsExtent;
    const pushLineState = rowPushStates[r];
    if (pushLineState === 'REVISIT_NEW_MAX' || pushLineState === 'REVISIT_NEW_MIN') {
      revisitFlipCount += 1;
    }
    const revisitRetreatRatio =
      peakAbsExtent > 0
        ? Math.max(0, Math.min(1, (peakAbsExtent - Math.abs(netDelta)) / peakAbsExtent))
        : 0;

    let signal: AmtPriceSignalKind = 'NONE';
    if (settings.showAbsorptionBadges && meanAbsRowDelta > 0) {
      if (rowUpperWickRejection[r] > meanAbsRowDelta * 1.1 && recentDelta <= 0) {
        signal = 'REJECTION_HIGH';
      } else if (rowLowerWickRejection[r] > meanAbsRowDelta * 1.1 && recentDelta >= 0) {
        signal = 'REJECTION_LOW';
      } else if (netDelta <= -meanAbsRowDelta * 1.35 && lastBar.close >= priceMid) {
        signal = 'ABSORPTION_BID';
      } else if (netDelta >= meanAbsRowDelta * 1.35 && lastBar.close <= priceMid) {
        signal = 'ABSORPTION_ASK';
      }
    }

    rows.push({
      index: r,
      priceLow,
      priceHigh,
      priceMid,
      buyVolume,
      sellVolume,
      netDelta,
      recentDeltaChange: recentDelta,
      totalVolume,
      signal,
      peakPositiveDelta,
      peakNegativeDelta,
      peakAbsExtent,
      visitCount: rowVisitCount[r],
      pushLineState,
      revisitRetreatRatio,
    });
  }

  // Buyer/Seller interactions at Daily & Weekly Range levels (High / EQ / Low)
  const rangeTraceEvents: AmtRangeTraceEvent[] = [];
  const levelsToTrace: Array<{
    timeframe: 'DAILY' | 'WEEKLY';
    levelTag: 'D-H' | 'D-EQ' | 'D-L' | 'W-H' | 'W-EQ' | 'W-L';
    price: number;
  }> = [];

  if (settings.showDailyRangeTrace && dailyRange) {
    levelsToTrace.push(
      { timeframe: 'DAILY', levelTag: 'D-H', price: dailyRange.high },
      { timeframe: 'DAILY', levelTag: 'D-EQ', price: dailyRange.eq },
      { timeframe: 'DAILY', levelTag: 'D-L', price: dailyRange.low }
    );
  }
  if (settings.showWeeklyRangeTrace && weeklyRange) {
    levelsToTrace.push(
      { timeframe: 'WEEKLY', levelTag: 'W-H', price: weeklyRange.high },
      { timeframe: 'WEEKLY', levelTag: 'W-EQ', price: weeklyRange.eq },
      { timeframe: 'WEEKLY', levelTag: 'W-L', price: weeklyRange.low }
    );
  }

  for (const lvl of levelsToTrace) {
    const tol = Math.max(5, lvl.price * 0.0012);
    // Find the most recent significant interaction in scopeBars
    for (let i = scopeBars.length - 1; i >= 0; i -= 1) {
      const b = scopeBars[i];
      if (b.low <= lvl.price + tol && b.high >= lvl.price - tol) {
        const { netDelta } = estimateBarDelta(b);
        const r = Math.max(1e-6, b.high - b.low);
        const closePos = (b.close - b.low) / r;
        let action: 'ABSORPTION' | 'REJECTION' | 'ACCEPTANCE' = 'ACCEPTANCE';
        let side: 'BUYERS' | 'SELLERS' = netDelta >= 0 ? 'BUYERS' : 'SELLERS';

        if (b.high >= lvl.price && b.close < lvl.price && closePos < 0.42) {
          action = netDelta > 0 ? 'ABSORPTION' : 'REJECTION';
          side = 'SELLERS';
        } else if (b.low <= lvl.price && b.close > lvl.price && closePos > 0.58) {
          action = netDelta < 0 ? 'ABSORPTION' : 'REJECTION';
          side = 'BUYERS';
        }

        rangeTraceEvents.push({
          id: `${lvl.levelTag}-${normalizeSec(Number(b.time))}`,
          timeframe: lvl.timeframe,
          levelTag: lvl.levelTag,
          price: lvl.price,
          timeSec: normalizeSec(Number(b.time)),
          side,
          action,
          deltaAtEvent: netDelta,
        });
        break;
      }
    }
  }

  return {
    scope: settings.scope,
    priceMin,
    priceMax,
    latestPrice: lastBar.close,
    latestBarDelta,
    prevBarDelta,
    deltaChange,
    cumulativeDelta,
    deltaExpansionPct,
    expansionState,
    rows,
    maxAbsDelta,
    maxPeakExtent,
    revisitFlipCount,
    dailyRange,
    weeklyRange,
    rangeTraceEvents,
  };
}

export function loadPersistedAmtDeltaSettings(): AmtDeltaSettings {
  if (typeof window === 'undefined' || !window.localStorage) {
    return DEFAULT_AMT_DELTA_SETTINGS;
  }
  try {
    const raw = window.localStorage.getItem(AMT_DELTA_SETTINGS_STORAGE_KEY);
    if (!raw) return DEFAULT_AMT_DELTA_SETTINGS;
    const parsed = AmtDeltaSettingsSchema.safeParse(JSON.parse(raw));
    return parsed.success ? parsed.data : DEFAULT_AMT_DELTA_SETTINGS;
  } catch {
    return DEFAULT_AMT_DELTA_SETTINGS;
  }
}

export function savePersistedAmtDeltaSettings(settings: AmtDeltaSettings): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    window.localStorage.setItem(AMT_DELTA_SETTINGS_STORAGE_KEY, JSON.stringify(settings));
  } catch {
    // storage unavailable
  }
}
