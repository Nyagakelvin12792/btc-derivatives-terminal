import type { DemoMarketBar } from '../ui/market-fixtures';
import {
  parseHHMMToMinutes,
  type LuxSessionConfig,
  type LuxSessionId,
  type LuxSessionsSettings,
} from './lux-sessions-settings';

export interface LuxSessionComputedBox {
  id: string;
  sessionId: LuxSessionId;
  label: string;
  color: string;
  dayKey: string;
  startSec: number;
  endSec: number;
  sessionWindowStartSec: number;
  sessionWindowEndSec: number;
  open: number;
  high: number;
  low: number;
  close: number;
  mean: number;
  range: number;
  rangePct: number;
  totalVolume: number;
  deltaVolume: number;
  volatilitySigmaPct: number;
  isActive: boolean;
  showRange: boolean;
  showTrendline: boolean;
  showMean: boolean;
  showVwap: boolean;
  showLabel: boolean;
  vwapPoints: Array<{ timeSec: number; vwap: number }>;
}

export interface LuxDailyDivider {
  dayKey: string;
  timeSec: number;
  weekdayLabel: string;
}

export interface LuxSessionDivider {
  id: string;
  sessionId: LuxSessionId;
  label: string;
  color: string;
  timeSec: number;
}

export interface LuxSessionOverlap {
  id: string;
  startSec: number;
  endSec: number;
  high: number;
  low: number;
  label: string;
}

export interface LuxSessionDashboardRow {
  sessionId: LuxSessionId;
  label: string;
  color: string;
  enabled: boolean;
  status: 'ACTIVE' | 'CLOSED' | 'NEXT';
  statusTimer: string;
  trend: 'BULL' | 'BEAR' | 'FLAT';
  changePct: number;
  volume: number;
  avgVolume: number;
  volatilitySigmaPct: number;
  high: number | null;
  low: number | null;
  mean: number | null;
  rangePct: number | null;
}

export interface LuxSessionsResult {
  boxes: LuxSessionComputedBox[];
  dailyDividers: LuxDailyDivider[];
  sessionDividers: LuxSessionDivider[];
  overlaps: LuxSessionOverlap[];
  dashboardRows: LuxSessionDashboardRow[];
}

const WEEKDAY_SHORT = ['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT'] as const;

function normalizeSec(rawTime: number): number {
  return rawTime > 1e12 ? Math.floor(rawTime / 1000) : Math.floor(rawTime);
}

/**
 * Resolves fixed offset (e.g. 'UTC+3', 'UTC-5') or IANA timezone offset in minutes
 * for a given unix timestamp (seconds).
 */
export function resolveTimezoneOffsetMinutes(timezone: string, unixSec: number): number {
  const tz = timezone.trim();
  if (!tz || tz.toUpperCase() === 'UTC' || tz.toUpperCase() === 'UTC+0' || tz.toUpperCase() === 'UTC-0') {
    return 0;
  }
  const fixedMatch = /^UTC\s*([+-])\s*(\d{1,2})(?::?(\d{2}))?$/i.exec(tz);
  if (fixedMatch) {
    const sign = fixedMatch[1] === '-' ? -1 : 1;
    const hh = Number.parseInt(fixedMatch[2], 10) || 0;
    const mm = Number.parseInt(fixedMatch[3] ?? '0', 10) || 0;
    return sign * (hh * 60 + mm);
  }
  try {
    const dtf = new Intl.DateTimeFormat('en-US', {
      timeZone: tz,
      timeZoneName: 'shortOffset',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    });
    const parts = dtf.formatToParts(new Date(unixSec * 1000));
    const offsetName = parts.find((p) => p.type === 'timeZoneName')?.value ?? 'GMT';
    const gmtMatch = /GMT([+-])(\d{1,2})(?::?(\d{2}))?/i.exec(offsetName);
    if (gmtMatch) {
      const sign = gmtMatch[1] === '-' ? -1 : 1;
      const hh = Number.parseInt(gmtMatch[2], 10) || 0;
      const mm = Number.parseInt(gmtMatch[3] ?? '0', 10) || 0;
      return sign * (hh * 60 + mm);
    }
  } catch {
    // Fallback to UTC on unknown timezone identifiers
  }
  return 0;
}

interface LocalDateParts {
  dayKey: string;
  weekday: number;
  minuteOfDay: number;
  localDayEpochSec: number;
}

function getLocalParts(unixSec: number, offsetMinutes: number): LocalDateParts {
  const shiftedMs = (unixSec + offsetMinutes * 60) * 1000;
  const d = new Date(shiftedMs);
  const year = d.getUTCFullYear();
  const month = d.getUTCMonth() + 1;
  const day = d.getUTCDate();
  const hh = d.getUTCHours();
  const mm = d.getUTCMinutes();
  const dayKey = `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
  const localDayEpochSec = Math.floor(Date.UTC(year, month - 1, day) / 1000) - offsetMinutes * 60;
  return {
    dayKey,
    weekday: d.getUTCDay(),
    minuteOfDay: hh * 60 + mm,
    localDayEpochSec,
  };
}

function prevDayKey(dayKey: string): string {
  const [y, m, d] = dayKey.split('-').map((n) => Number.parseInt(n, 10));
  const dt = new Date(Date.UTC(y, m - 1, d) - 86400 * 1000);
  return `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, '0')}-${String(dt.getUTCDate()).padStart(2, '0')}`;
}

function formatDurationMinutes(totalMinutes: number): string {
  const clamped = Math.max(0, Math.round(totalMinutes));
  const h = Math.floor(clamped / 60);
  const m = clamped % 60;
  if (h <= 0) return `${m}m`;
  return `${h}h ${String(m).padStart(2, '0')}m`;
}

function isMinuteInsideWindow(minuteOfDay: number, startMin: number, endMin: number): {
  inside: boolean;
  usePrevDay: boolean;
} {
  if (startMin === endMin) {
    return { inside: true, usePrevDay: false };
  }
  if (startMin < endMin) {
    return {
      inside: minuteOfDay >= startMin && minuteOfDay < endMin,
      usePrevDay: false,
    };
  }
  // Overnight session wrapping past midnight (e.g. Sydney 21:00 -> 06:00)
  if (minuteOfDay >= startMin) {
    return { inside: true, usePrevDay: false };
  }
  if (minuteOfDay < endMin) {
    return { inside: true, usePrevDay: true };
  }
  return { inside: false, usePrevDay: false };
}

/**
 * Computes LuxAlgo-style sessions, open->close trendlines, 50% mean lines,
 * intra-session resetting VWAP, daily/session dividers, overlaps, and dashboard stats.
 */
export function calculateLuxSessions(
  bars: DemoMarketBar[],
  settings: LuxSessionsSettings,
  nowSecOverride?: number
): LuxSessionsResult {
  if (!settings.enabled || bars.length === 0) {
    return {
      boxes: [],
      dailyDividers: [],
      sessionDividers: [],
      overlaps: [],
      dashboardRows: [],
    };
  }

  const sessionConfigs: LuxSessionConfig[] = [
    settings.newYork,
    settings.london,
    settings.tokyo,
    settings.sydney,
  ];
  const enabledSessions = sessionConfigs.filter((s) => s.enabled);

  // Cache timezone offset per 6-hour bucket for fast scanning across thousands of bars
  const tzOffsetCache = new Map<number, number>();
  const getCachedOffset = (unixSec: number): number => {
    const bucket = Math.floor(unixSec / 21600);
    let offset = tzOffsetCache.get(bucket);
    if (offset === undefined) {
      offset = resolveTimezoneOffsetMinutes(settings.timezone, unixSec);
      tzOffsetCache.set(bucket, offset);
    }
    return offset;
  };

  interface Accumulator {
    session: LuxSessionConfig;
    instanceKey: string;
    dayKey: string;
    startSec: number;
    endSec: number;
    windowStartSec: number;
    windowEndSec: number;
    open: number;
    high: number;
    low: number;
    close: number;
    totalVolume: number;
    deltaVolume: number;
    cumPV: number;
    cumV: number;
    vwapPoints: Array<{ timeSec: number; vwap: number }>;
    logReturns: number[];
    prevClose: number | null;
  }

  const accumulators = new Map<string, Accumulator>();
  const dailyDividersMap = new Map<string, LuxDailyDivider>();

  const maxLookbackPerSession = Math.max(2, settings.lookbackSessions);

  for (let i = 0; i < bars.length; i += 1) {
    const bar = bars[i];
    const sec = normalizeSec(Number(bar.time));
    const offsetMin = getCachedOffset(sec);
    const parts = getLocalParts(sec, offsetMin);

    if (!dailyDividersMap.has(parts.dayKey)) {
      dailyDividersMap.set(parts.dayKey, {
        dayKey: parts.dayKey,
        timeSec: parts.localDayEpochSec,
        weekdayLabel: WEEKDAY_SHORT[parts.weekday],
      });
    }

    const barRange = Math.max(0, bar.high - bar.low);
    const directionalBias =
      barRange > 0
        ? Math.max(-1, Math.min(1, ((bar.close - bar.low) / barRange) * 2 - 1))
        : bar.close >= bar.open
          ? 0.35
          : -0.35;
    const barDelta = (bar.volume || 0) * directionalBias;
    const typicalPrice = (bar.high + bar.low + bar.close) / 3;

    for (let sIdx = 0; sIdx < enabledSessions.length; sIdx += 1) {
      const cfg = enabledSessions[sIdx];
      const startMin = parseHHMMToMinutes(cfg.startHHMM);
      const endMin = parseHHMMToMinutes(cfg.endHHMM);
      const match = isMinuteInsideWindow(parts.minuteOfDay, startMin, endMin);
      if (!match.inside) continue;

      const anchorDayKey = match.usePrevDay ? prevDayKey(parts.dayKey) : parts.dayKey;
      const instanceKey = `${cfg.id}:${anchorDayKey}`;
      let acc = accumulators.get(instanceKey);

      if (!acc) {
        const baseLocalMidnightSec = parts.localDayEpochSec - (match.usePrevDay ? 86400 : 0);
        const windowStartSec = baseLocalMidnightSec + startMin * 60;
        const durationMin =
          endMin > startMin ? endMin - startMin : 1440 - startMin + endMin;
        const windowEndSec = windowStartSec + durationMin * 60;

        acc = {
          session: cfg,
          instanceKey,
          dayKey: anchorDayKey,
          startSec: sec,
          endSec: sec,
          windowStartSec,
          windowEndSec,
          open: bar.open,
          high: bar.high,
          low: bar.low,
          close: bar.close,
          totalVolume: bar.volume,
          deltaVolume: barDelta,
          cumPV: typicalPrice * bar.volume,
          cumV: bar.volume,
          vwapPoints: [
            {
              timeSec: sec,
              vwap: bar.volume > 0 ? typicalPrice : bar.close,
            },
          ],
          logReturns: [],
          prevClose: bar.close,
        };
        accumulators.set(instanceKey, acc);
      } else {
        acc.endSec = sec;
        if (bar.high > acc.high) acc.high = bar.high;
        if (bar.low < acc.low) acc.low = bar.low;
        acc.close = bar.close;
        acc.totalVolume += bar.volume;
        acc.deltaVolume += barDelta;
        acc.cumPV += typicalPrice * bar.volume;
        acc.cumV += bar.volume;
        const vwap = acc.cumV > 0 ? acc.cumPV / acc.cumV : bar.close;
        acc.vwapPoints.push({ timeSec: sec, vwap });
        if (acc.prevClose && acc.prevClose > 0 && bar.close > 0) {
          acc.logReturns.push(Math.log(bar.close / acc.prevClose));
        }
        acc.prevClose = bar.close;
      }
    }
  }

  const lastBarSec = normalizeSec(Number(bars[bars.length - 1].time));
  const referenceNowSec = nowSecOverride ?? lastBarSec;

  // Keep up to `lookbackSessions` most recent instances per session
  const boxesBySession = new Map<LuxSessionId, LuxSessionComputedBox[]>();
  for (const cfg of sessionConfigs) {
    boxesBySession.set(cfg.id, []);
  }

  const sortedAccumulators = Array.from(accumulators.values()).sort(
    (a, b) => a.startSec - b.startSec
  );

  for (const acc of sortedAccumulators) {
    let sigmaPct = 0;
    if (acc.logReturns.length >= 2) {
      const meanRet =
        acc.logReturns.reduce((sum, val) => sum + val, 0) / acc.logReturns.length;
      const variance =
        acc.logReturns.reduce((sum, val) => sum + (val - meanRet) ** 2, 0) /
        acc.logReturns.length;
      sigmaPct = Math.sqrt(variance) * 100;
    } else if (acc.open > 0) {
      sigmaPct = ((acc.high - acc.low) / acc.open) * 50;
    }

    const isActive =
      referenceNowSec >= acc.windowStartSec && referenceNowSec < acc.windowEndSec;
    const mean = (acc.high + acc.low) / 2;
    const range = acc.high - acc.low;
    const rangePct = acc.open > 0 ? (range / acc.open) * 100 : 0;

    const box: LuxSessionComputedBox = {
      id: acc.instanceKey,
      sessionId: acc.session.id,
      label: acc.session.label,
      color: acc.session.color,
      dayKey: acc.dayKey,
      startSec: acc.startSec,
      endSec: isActive ? Math.max(acc.endSec, acc.startSec) : acc.endSec,
      sessionWindowStartSec: acc.windowStartSec,
      sessionWindowEndSec: acc.windowEndSec,
      open: acc.open,
      high: acc.high,
      low: acc.low,
      close: acc.close,
      mean,
      range,
      rangePct,
      totalVolume: acc.totalVolume,
      deltaVolume: acc.deltaVolume,
      volatilitySigmaPct: Number(sigmaPct.toFixed(3)),
      isActive,
      showRange: acc.session.showRange,
      showTrendline: acc.session.showTrendline,
      showMean: acc.session.showMean,
      showVwap: acc.session.showVwap,
      showLabel: acc.session.showLabel,
      vwapPoints: acc.vwapPoints,
    };

    const arr = boxesBySession.get(acc.session.id);
    if (arr) arr.push(box);
  }

  const trimmedBoxes: LuxSessionComputedBox[] = [];
  for (const [, arr] of boxesBySession) {
    const slice = arr.slice(-maxLookbackPerSession);
    trimmedBoxes.push(...slice);
  }
  trimmedBoxes.sort((a, b) => a.startSec - b.startSec);

  const sessionDividers: LuxSessionDivider[] = settings.showSessionDividers
    ? trimmedBoxes.map((box) => ({
        id: `div-${box.id}`,
        sessionId: box.sessionId,
        label: box.label,
        color: box.color,
        timeSec: box.startSec,
      }))
    : [];

  // Compute session overlaps (e.g. London & New York Killzone overlap)
  const overlaps: LuxSessionOverlap[] = [];
  if (settings.showOverlapHighlight) {
    const lonBoxes = trimmedBoxes.filter((b) => b.sessionId === 'LONDON');
    const nyBoxes = trimmedBoxes.filter((b) => b.sessionId === 'NEW_YORK');
    for (const lon of lonBoxes) {
      for (const ny of nyBoxes) {
        const startSec = Math.max(lon.startSec, ny.startSec);
        const endSec = Math.min(lon.endSec, ny.endSec);
        if (endSec > startSec) {
          overlaps.push({
            id: `ov-${lon.dayKey}-${ny.dayKey}`,
            startSec,
            endSec,
            high: Math.min(lon.high, ny.high),
            low: Math.max(lon.low, ny.low),
            label: 'LON+NY',
          });
        }
      }
    }
  }

  // Daily dividers pruned to range around trimmed boxes (or last N days)
  const minBoxStartSec =
    trimmedBoxes.length > 0 ? trimmedBoxes[0].startSec : lastBarSec - 86400 * 7;
  const dailyDividers: LuxDailyDivider[] = settings.showDailyDividers
    ? Array.from(dailyDividersMap.values())
        .filter((d) => d.timeSec >= minBoxStartSec - 86400)
        .sort((a, b) => a.timeSec - b.timeSec)
    : [];

  // Build dashboard rows for all configured sessions
  const nowOffsetMin = getCachedOffset(referenceNowSec);
  const nowParts = getLocalParts(referenceNowSec, nowOffsetMin);

  const dashboardRows: LuxSessionDashboardRow[] = sessionConfigs.map((cfg) => {
    const startMin = parseHHMMToMinutes(cfg.startHHMM);
    const endMin = parseHHMMToMinutes(cfg.endHHMM);
    const matchNow = isMinuteInsideWindow(nowParts.minuteOfDay, startMin, endMin);
    const sessionBoxes = boxesBySession.get(cfg.id) ?? [];
    const latest = sessionBoxes.length > 0 ? sessionBoxes[sessionBoxes.length - 1] : null;
    const avgVolume =
      sessionBoxes.length > 0
        ? sessionBoxes.reduce((sum, b) => sum + b.totalVolume, 0) / sessionBoxes.length
        : 0;

    let status: 'ACTIVE' | 'CLOSED' | 'NEXT' = 'CLOSED';
    let statusTimer = 'Inactive';
    if (cfg.enabled) {
      if (matchNow.inside) {
        status = 'ACTIVE';
        const remainingMin =
          endMin > nowParts.minuteOfDay
            ? endMin - nowParts.minuteOfDay
            : 1440 - nowParts.minuteOfDay + endMin;
        statusTimer = `Ends ${formatDurationMinutes(remainingMin)}`;
      } else {
        const untilMin =
          startMin > nowParts.minuteOfDay
            ? startMin - nowParts.minuteOfDay
            : 1440 - nowParts.minuteOfDay + startMin;
        status = untilMin <= 360 ? 'NEXT' : 'CLOSED';
        statusTimer = `In ${formatDurationMinutes(untilMin)}`;
      }
    }

    const changePct =
      latest && latest.open > 0
        ? ((latest.close - latest.open) / latest.open) * 100
        : 0;
    const trend: 'BULL' | 'BEAR' | 'FLAT' =
      changePct > 0.05 ? 'BULL' : changePct < -0.05 ? 'BEAR' : 'FLAT';

    return {
      sessionId: cfg.id,
      label: cfg.label,
      color: cfg.color,
      enabled: cfg.enabled,
      status,
      statusTimer,
      trend,
      changePct,
      volume: latest?.totalVolume ?? 0,
      avgVolume,
      volatilitySigmaPct: latest?.volatilitySigmaPct ?? 0,
      high: latest?.high ?? null,
      low: latest?.low ?? null,
      mean: latest?.mean ?? null,
      rangePct: latest?.rangePct ?? null,
    };
  });

  return {
    boxes: trimmedBoxes,
    dailyDividers,
    sessionDividers,
    overlaps,
    dashboardRows,
  };
}
