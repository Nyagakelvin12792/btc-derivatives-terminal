export type JevTimeframe = '1m' | '5m' | '15m' | '1H' | '4H' | '1D' | '1W';

export const JEV_TIMEFRAMES: readonly JevTimeframe[] = [
  '1W',
  '1D',
  '4H',
  '1H',
  '15m',
  '5m',
  '1m',
] as const;

export type JevClockState =
  | 'BULLISH'
  | 'BEARISH'
  | 'NEUTRAL'
  | 'WEAKENING_BEARISH'
  | 'WEAKENING_BULLISH'
  | 'UNAVAILABLE';

export type JevClockDirection =
  | 'UP'
  | 'DOWN'
  | 'FLAT'
  | 'UP_WEAKENING'
  | 'DOWN_WEAKENING'
  | 'UNAVAILABLE';

export interface JevClockSpec {
  readonly tf: JevTimeframe;
  readonly durationMs: number;
  readonly role: string;
  readonly summary: string;
}

/**
 * F.02: Seven independent timeframe clocks ordered top-down from HTF to LTF.
 * Each clock owns a distinct analytical responsibility and never changes state
 * based on whichever chart timeframe the user is currently viewing.
 */
export const JEV_CLOCK_SPECS: readonly JevClockSpec[] = [
  {
    tf: '1W',
    durationMs: 604_800_000,
    role: 'structure & positioning',
    summary: 'Weekly market structure and macro positioning.',
  },
  {
    tf: '1D',
    durationMs: 86_400_000,
    role: 'direction & liquidity',
    summary: 'Daily directional bias and major liquidity pools.',
  },
  {
    tf: '4H',
    durationMs: 14_400_000,
    role: 'regime & auction',
    summary: 'Four-hour volatility regime and auction state.',
  },
  {
    tf: '1H',
    durationMs: 3_600_000,
    role: 'location & anchors',
    summary: 'Hourly location relative to value and VWAP anchors.',
  },
  {
    tf: '15m',
    durationMs: 900_000,
    role: 'confirmation',
    summary: 'Fifteen-minute structural confirmation.',
  },
  {
    tf: '5m',
    durationMs: 300_000,
    role: 'retest & refinement',
    summary: 'Five-minute retest and entry zone refinement.',
  },
  {
    tf: '1m',
    durationMs: 60_000,
    role: 'aggression & absorption',
    summary: 'One-minute aggression and absorption evidence.',
  },
] as const;

export interface JevRawRoutingInput {
  readonly asOfMs?: number | null;
  readonly venue?: string | null;
  readonly viewedChartTf?: JevTimeframe | string | null;
  readonly price?: unknown;
  readonly structure?: unknown;
  readonly profiles?: unknown;
  readonly vwap?: unknown;
  readonly options?: unknown;
  readonly gamma?: unknown;
  readonly orderFlow?: unknown;
  readonly depth?: unknown;
  readonly cvd?: unknown;
  readonly netDrift?: unknown;
  readonly [extraKey: string]: unknown;
}

export interface JevContextBundle {
  readonly price: unknown;
  readonly structure: unknown;
  readonly profiles: unknown;
  readonly vwap: unknown;
  readonly options: unknown;
  readonly gamma: unknown;
}

export interface JevExecutionEvidenceBundle {
  readonly orderFlow: unknown;
  readonly depth: unknown;
  readonly cvd: unknown;
  readonly netDrift: unknown;
}

export interface JevRoutedEvidence {
  readonly schemaVersion: 'F01-v1';
  readonly asOfMs: number | null;
  readonly venue: string | null;
  readonly viewedChartTf: JevTimeframe | null;
  readonly context: JevContextBundle;
  readonly executionEvidence: JevExecutionEvidenceBundle;
}

export interface JevOhlcvBar {
  readonly openTimeMs: number;
  readonly closeTimeMs: number;
  readonly open: number;
  readonly high: number;
  readonly low: number;
  readonly close: number;
  readonly volume: number;
}

export type JevBarsByTimeframe = Partial<
  Record<JevTimeframe, readonly JevOhlcvBar[] | null | undefined>
>;

export interface JevClockReading {
  readonly tf: JevTimeframe;
  readonly role: string;
  readonly state: JevClockState;
  readonly direction: JevClockDirection;
  readonly confirmedBarCount: number;
  readonly rejectedBarCount: number;
  readonly excludedFutureBarCount: number;
  readonly lastConfirmedOpenTimeMs: number | null;
  readonly lastConfirmedCloseTimeMs: number | null;
  readonly lastConfirmedClose: number | null;
  readonly lastConfirmedAgeMs: number | null;
  readonly stale: boolean;
  readonly inProgressBar: JevOhlcvBar | null;
  readonly reason: string;
}

export interface JevMultiTimeframeClockSnapshot {
  readonly schemaVersion: 'F02-v1';
  readonly nowMs: number | null;
  readonly viewedChartTf: JevTimeframe | null;
  readonly probabilitiesHidden: true;
  readonly probabilities: null;
  readonly clocks: readonly JevClockReading[];
  readonly clocksByTf: Readonly<Record<JevTimeframe, JevClockReading>>;
}

function isValidTimeframe(value: unknown): value is JevTimeframe {
  return (
    typeof value === 'string' &&
    (JEV_TIMEFRAMES as readonly string[]).includes(value)
  );
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return false;
  }
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

function canonicalClone(value: unknown, seen: WeakSet<object>): unknown {
  if (value === null || value === undefined) {
    return null;
  }

  switch (typeof value) {
    case 'boolean':
    case 'string':
      return value;
    case 'number':
      if (!Number.isFinite(value)) {
        return null;
      }
      return Object.is(value, -0) ? 0 : value;
    case 'bigint':
    case 'function':
    case 'symbol':
      return null;
    case 'object':
      break;
  }

  if (seen.has(value)) {
    throw new TypeError('Circular reference detected while routing JEV input');
  }

  seen.add(value);
  try {
    if (Array.isArray(value)) {
      return value.map((item) => canonicalClone(item, seen));
    }

    if (value instanceof Date) {
      const ms = value.getTime();
      return Number.isFinite(ms) ? value.toISOString() : null;
    }

    if (!isPlainObject(value)) {
      return null;
    }

    const sortedKeys = Object.keys(value).sort((a, b) =>
      a < b ? -1 : a > b ? 1 : 0,
    );
    const out: Record<string, unknown> = {};
    for (const key of sortedKeys) {
      const prop = value[key];
      if (prop === undefined) {
        continue;
      }
      out[key] = canonicalClone(prop, seen);
    }
    return out;
  } finally {
    seen.delete(value);
  }
}

function normalizeNullableFiniteNumber(value: unknown): number | null {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return null;
  }
  return Object.is(value, -0) ? 0 : value;
}

function normalizeVenue(value: unknown): string | null {
  if (typeof value !== 'string') {
    return null;
  }
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

/**
 * F.01: Deterministically routes serializable inputs strictly into separate
 * `context` and `executionEvidence` bundles without mutating input objects.
 * Identical timestamped inputs produce byte-identical JSON output regardless
 * of property insertion order.
 */
export function routeContextAndExecutionEvidence(
  rawInput: JevRawRoutingInput | null | undefined,
): JevRoutedEvidence {
  const safeInput = isPlainObject(rawInput) ? rawInput : {};
  const seen = new WeakSet<object>();

  const context: JevContextBundle = {
    price: canonicalClone(safeInput.price, seen),
    structure: canonicalClone(safeInput.structure, seen),
    profiles: canonicalClone(safeInput.profiles, seen),
    vwap: canonicalClone(safeInput.vwap, seen),
    options: canonicalClone(safeInput.options, seen),
    gamma: canonicalClone(safeInput.gamma, seen),
  };

  const executionEvidence: JevExecutionEvidenceBundle = {
    orderFlow: canonicalClone(safeInput.orderFlow, seen),
    depth: canonicalClone(safeInput.depth, seen),
    cvd: canonicalClone(safeInput.cvd, seen),
    netDrift: canonicalClone(safeInput.netDrift, seen),
  };

  return {
    schemaVersion: 'F01-v1',
    asOfMs: normalizeNullableFiniteNumber(safeInput.asOfMs),
    venue: normalizeVenue(safeInput.venue),
    viewedChartTf: isValidTimeframe(safeInput.viewedChartTf)
      ? safeInput.viewedChartTf
      : null,
    context,
    executionEvidence,
  };
}

function isValidOhlcvBar(candidate: unknown): candidate is JevOhlcvBar {
  if (!isPlainObject(candidate)) {
    return false;
  }
  const { openTimeMs, closeTimeMs, open, high, low, close, volume } = candidate;
  if (
    typeof openTimeMs !== 'number' ||
    typeof closeTimeMs !== 'number' ||
    typeof open !== 'number' ||
    typeof high !== 'number' ||
    typeof low !== 'number' ||
    typeof close !== 'number' ||
    typeof volume !== 'number'
  ) {
    return false;
  }
  if (
    !Number.isFinite(openTimeMs) ||
    !Number.isFinite(closeTimeMs) ||
    !Number.isFinite(open) ||
    !Number.isFinite(high) ||
    !Number.isFinite(low) ||
    !Number.isFinite(close) ||
    !Number.isFinite(volume)
  ) {
    return false;
  }
  if (openTimeMs < 0 || closeTimeMs <= openTimeMs) {
    return false;
  }
  if (open <= 0 || high <= 0 || low <= 0 || close <= 0 || volume < 0) {
    return false;
  }
  if (high < Math.max(open, close, low) || low > Math.min(open, close, high)) {
    return false;
  }
  return true;
}

function cloneBar(bar: JevOhlcvBar): JevOhlcvBar {
  return {
    openTimeMs: Object.is(bar.openTimeMs, -0) ? 0 : bar.openTimeMs,
    closeTimeMs: Object.is(bar.closeTimeMs, -0) ? 0 : bar.closeTimeMs,
    open: Object.is(bar.open, -0) ? 0 : bar.open,
    high: Object.is(bar.high, -0) ? 0 : bar.high,
    low: Object.is(bar.low, -0) ? 0 : bar.low,
    close: Object.is(bar.close, -0) ? 0 : bar.close,
    volume: Object.is(bar.volume, -0) ? 0 : bar.volume,
  };
}

function compareBarsChronologically(a: JevOhlcvBar, b: JevOhlcvBar): number {
  if (a.closeTimeMs !== b.closeTimeMs) {
    return a.closeTimeMs - b.closeTimeMs;
  }
  if (a.openTimeMs !== b.openTimeMs) {
    return a.openTimeMs - b.openTimeMs;
  }
  if (a.close !== b.close) {
    return a.close - b.close;
  }
  return a.volume - b.volume;
}

function mapStateToDirection(state: JevClockState): JevClockDirection {
  switch (state) {
    case 'BULLISH':
      return 'UP';
    case 'WEAKENING_BULLISH':
      return 'UP_WEAKENING';
    case 'BEARISH':
      return 'DOWN';
    case 'WEAKENING_BEARISH':
      return 'DOWN_WEAKENING';
    case 'NEUTRAL':
      return 'FLAT';
    case 'UNAVAILABLE':
      return 'UNAVAILABLE';
  }
}

function classifyConfirmedBars(
  confirmedBars: readonly JevOhlcvBar[],
): { readonly state: JevClockState; readonly reason: string } {
  if (confirmedBars.length === 0) {
    return {
      state: 'UNAVAILABLE',
      reason: 'No completed bars closed at or before nowMs.',
    };
  }

  const last = confirmedBars[confirmedBars.length - 1];
  const lastRange = last.high - last.low;
  const lastBody = last.close - last.open;
  const bodyRatio = lastRange > 0 ? Math.abs(lastBody) / lastRange : 0;

  if (confirmedBars.length === 1) {
    if (lastBody > 0 && bodyRatio >= 0.2) {
      return {
        state: 'BULLISH',
        reason: 'Single confirmed bar closed up with directional body.',
      };
    }
    if (lastBody < 0 && bodyRatio >= 0.2) {
      return {
        state: 'BEARISH',
        reason: 'Single confirmed bar closed down with directional body.',
      };
    }
    return {
      state: 'NEUTRAL',
      reason: 'Single confirmed bar closed balanced without directional impulse.',
    };
  }

  const prev = confirmedBars[confirmedBars.length - 2];
  const prevBody = prev.close - prev.open;
  const windowStart = Math.max(0, confirmedBars.length - 5);
  const windowBars = confirmedBars.slice(windowStart);

  let windowHigh = -Infinity;
  let windowLow = Infinity;
  for (const bar of windowBars) {
    if (bar.high > windowHigh) windowHigh = bar.high;
    if (bar.low < windowLow) windowLow = bar.low;
  }

  const windowRange = windowHigh - windowLow;
  const netChange = last.close - windowBars[0].open;
  const trendRatio = windowRange > 0 ? netChange / windowRange : 0;

  const lastLowerWick = Math.min(last.open, last.close) - last.low;
  const lastUpperWick = last.high - Math.max(last.open, last.close);

  if (netChange < 0 && trendRatio <= -0.15) {
    const higherLowRecovery =
      last.low >= prev.low &&
      (last.close > prev.close ||
        last.close > last.open ||
        lastLowerWick > Math.abs(lastBody) * 1.2);
    const shrinkingDownImpulse =
      prevBody < 0 &&
      lastBody <= 0 &&
      Math.abs(lastBody) < Math.abs(prevBody) * 0.5 &&
      last.low >= prev.low;

    if (higherLowRecovery || shrinkingDownImpulse) {
      return {
        state: 'WEAKENING_BEARISH',
        reason:
          'Confirmed downward trend shows weakening downside follow-through.',
      };
    }
    return {
      state: 'BEARISH',
      reason: 'Confirmed bars maintain downward displacement.',
    };
  }

  if (netChange > 0 && trendRatio >= 0.15) {
    const lowerHighFade =
      last.high <= prev.high &&
      (last.close < prev.close ||
        last.close < last.open ||
        lastUpperWick > Math.abs(lastBody) * 1.2);
    const shrinkingUpImpulse =
      prevBody > 0 &&
      lastBody >= 0 &&
      Math.abs(lastBody) < Math.abs(prevBody) * 0.5 &&
      last.high <= prev.high;

    if (lowerHighFade || shrinkingUpImpulse) {
      return {
        state: 'WEAKENING_BULLISH',
        reason:
          'Confirmed upward trend shows weakening upside follow-through.',
      };
    }
    return {
      state: 'BULLISH',
      reason: 'Confirmed bars maintain upward displacement.',
    };
  }

  if (lastBody > 0 && bodyRatio >= 0.35 && last.close > prev.high) {
    return {
      state: 'BULLISH',
      reason: 'Latest confirmed bar broke above prior confirmed high.',
    };
  }
  if (lastBody < 0 && bodyRatio >= 0.35 && last.close < prev.low) {
    return {
      state: 'BEARISH',
      reason: 'Latest confirmed bar broke below prior confirmed low.',
    };
  }
  return {
    state: 'NEUTRAL',
    reason: 'Confirmed bars show balanced two-way trade.',
  };
}

function evaluateSingleClock(
  spec: JevClockSpec,
  rawBars: readonly JevOhlcvBar[] | null | undefined,
  nowMs: number | null,
): JevClockReading {
  if (nowMs === null) {
    return {
      tf: spec.tf,
      role: spec.role,
      state: 'UNAVAILABLE',
      direction: 'UNAVAILABLE',
      confirmedBarCount: 0,
      rejectedBarCount: 0,
      excludedFutureBarCount: 0,
      lastConfirmedOpenTimeMs: null,
      lastConfirmedCloseTimeMs: null,
      lastConfirmedClose: null,
      lastConfirmedAgeMs: null,
      stale: false,
      inProgressBar: null,
      reason: 'Invalid or missing evaluation timestamp (nowMs).',
    };
  }

  const inputList = Array.isArray(rawBars) ? rawBars : [];
  const confirmed: JevOhlcvBar[] = [];
  const inProgress: JevOhlcvBar[] = [];
  let rejectedBarCount = 0;
  let excludedFutureBarCount = 0;

  for (const rawBar of inputList) {
    if (!isValidOhlcvBar(rawBar)) {
      rejectedBarCount += 1;
      continue;
    }
    const bar = cloneBar(rawBar);
    if (bar.closeTimeMs <= nowMs) {
      confirmed.push(bar);
    } else if (bar.openTimeMs <= nowMs) {
      inProgress.push(bar);
    } else {
      // Strictly exclude bars that have not even opened as of nowMs.
      excludedFutureBarCount += 1;
    }
  }

  confirmed.sort(compareBarsChronologically);

  // Deduplicate identical closeTimeMs deterministically by keeping the last sorted entry.
  const dedupedConfirmed: JevOhlcvBar[] = [];
  for (const bar of confirmed) {
    const prev = dedupedConfirmed[dedupedConfirmed.length - 1];
    if (prev && prev.closeTimeMs === bar.closeTimeMs) {
      dedupedConfirmed[dedupedConfirmed.length - 1] = bar;
    } else {
      dedupedConfirmed.push(bar);
    }
  }

  inProgress.sort((a, b) =>
    a.openTimeMs !== b.openTimeMs
      ? a.openTimeMs - b.openTimeMs
      : compareBarsChronologically(a, b),
  );
  const inProgressBar =
    inProgress.length > 0 ? cloneBar(inProgress[inProgress.length - 1]) : null;

  const { state, reason } = classifyConfirmedBars(dedupedConfirmed);
  const lastConfirmed =
    dedupedConfirmed.length > 0
      ? dedupedConfirmed[dedupedConfirmed.length - 1]
      : null;
  const lastConfirmedAgeMs = lastConfirmed
    ? nowMs - lastConfirmed.closeTimeMs
    : null;
  const stale =
    lastConfirmedAgeMs !== null && lastConfirmedAgeMs > spec.durationMs * 2;

  return {
    tf: spec.tf,
    role: spec.role,
    state,
    direction: mapStateToDirection(state),
    confirmedBarCount: dedupedConfirmed.length,
    rejectedBarCount,
    excludedFutureBarCount,
    lastConfirmedOpenTimeMs: lastConfirmed ? lastConfirmed.openTimeMs : null,
    lastConfirmedCloseTimeMs: lastConfirmed ? lastConfirmed.closeTimeMs : null,
    lastConfirmedClose: lastConfirmed ? lastConfirmed.close : null,
    lastConfirmedAgeMs,
    stale,
    inProgressBar,
    reason,
  };
}

/**
 * F.02: Evaluates all seven independent timeframe clocks strictly causally.
 * Only bars with `closeTimeMs <= nowMs` may confirm clock state; unclosed bars
 * (`openTimeMs <= nowMs < closeTimeMs`) are exposed strictly as `inProgressBar`.
 * `viewedChartTf` is stored only as top-level metadata and never influences any
 * clock calculation.
 */
export function evaluateMultiTimeframeClocks(
  barsByTf: JevBarsByTimeframe | null | undefined,
  nowMs: number,
  viewedChartTf: JevTimeframe,
): JevMultiTimeframeClockSnapshot {
  const safeNowMs = normalizeNullableFiniteNumber(nowMs);
  const safeBarsByTf = isPlainObject(barsByTf) ? barsByTf : {};
  const clocks: JevClockReading[] = [];
  const clocksByTf = {} as Record<JevTimeframe, JevClockReading>;

  for (const spec of JEV_CLOCK_SPECS) {
    const reading = evaluateSingleClock(
      spec,
      safeBarsByTf[spec.tf] as readonly JevOhlcvBar[] | null | undefined,
      safeNowMs,
    );
    clocks.push(reading);
    clocksByTf[spec.tf] = {
      ...reading,
      inProgressBar: reading.inProgressBar
        ? cloneBar(reading.inProgressBar)
        : null,
    };
  }

  return {
    schemaVersion: 'F02-v1',
    nowMs: safeNowMs,
    viewedChartTf: isValidTimeframe(viewedChartTf) ? viewedChartTf : null,
    probabilitiesHidden: true,
    probabilities: null,
    clocks,
    clocksByTf,
  };
}
