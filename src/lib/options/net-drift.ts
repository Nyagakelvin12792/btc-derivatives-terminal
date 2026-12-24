import type { DeribitOptionTrade } from '../deribit/client.server';
import { parseDteFilterDays, type DeribitDteFilter } from '../deribit/dte-filter';

export type NetDriftCoverageStatus = 'MEASURED' | 'NO_TRADES_IN_EXPIRY' | 'UNAVAILABLE';

const DERIBIT_MONTHS: Record<string, number> = {
  JAN: 0,
  FEB: 1,
  MAR: 2,
  APR: 3,
  MAY: 4,
  JUN: 5,
  JUL: 6,
  AUG: 7,
  SEP: 8,
  OCT: 9,
  NOV: 10,
  DEC: 11,
};

/**
 * Parses Deribit expiry strings like '25DEC26' or '4DEC26' into the exact
 * Deribit 08:00:00 UTC settlement epoch timestamp in milliseconds.
 */
export function parseDeribitExpiryToUtcMs(expiryStr: string): number | null {
  const match = /^(\d{1,2})([A-Z]{3})(\d{2})$/i.exec(expiryStr.trim());
  if (!match) return null;
  const day = Number.parseInt(match[1], 10);
  const monthIdx = DERIBIT_MONTHS[match[2].toUpperCase()];
  const year = 2000 + Number.parseInt(match[3], 10);
  if (!Number.isFinite(day) || monthIdx === undefined || !Number.isFinite(year)) {
    return null;
  }
  return Date.UTC(year, monthIdx, day, 8, 0, 0, 0);
}

/**
 * Filters Deribit option trades strictly to the selected DTE bucket (and/or
 * matching chain expiry identifiers) so the Net Drift line matches the active
 * wall filter.
 */
export function filterDeribitOptionTradesByDte(
  trades: readonly DeribitOptionTrade[],
  dteFilter: DeribitDteFilter,
  now: Date,
  allowedExpiries?: ReadonlySet<string>,
): DeribitOptionTrade[] {
  if (dteFilter === 'ALL') return [...trades];

  if (allowedExpiries) {
    const normalizedAllowed = new Set(Array.from(allowedExpiries, (s) => s.toUpperCase()));
    return trades.filter((t) => normalizedAllowed.has(t.expiryStr.toUpperCase()));
  }

  const day = parseDteFilterDays(dteFilter);
  if (day === null) return [...trades];
  const nowMs = now.getTime();
  const msPerDay = 86_400_000;

  if (day === 0) {
    const parsedWithDte = trades
      .map((t) => {
        const expMs = parseDeribitExpiryToUtcMs(t.expiryStr);
        const dte = expMs !== null ? (expMs - nowMs) / msPerDay : -1;
        return { trade: t, dte };
      })
      .filter((x) => x.dte > 0);
    const within1d = parsedWithDte.filter((x) => x.dte <= 1.0);
    const pool = within1d.length > 0 ? within1d : parsedWithDte;
    if (pool.length === 0) return [];
    const minDte = pool.reduce((min, cur) => (cur.dte < min ? cur.dte : min), Infinity);
    const frontExpiry = pool.find((cur) => cur.dte === minDte)?.trade.expiryStr.toUpperCase();
    return frontExpiry
      ? pool.filter((x) => x.trade.expiryStr.toUpperCase() === frontExpiry).map((x) => x.trade)
      : pool.filter((x) => x.dte <= minDte + 0.05).map((x) => x.trade);
  }

  return trades.filter((t) => {
    const expMs = parseDeribitExpiryToUtcMs(t.expiryStr);
    if (expMs === null) return false;
    const dte = (expMs - nowMs) / msPerDay;
    if (day >= 1 && day <= 3) {
      return dte > day && dte <= day + 1.0;
    }
    return dte > 0 && dte <= day;
  });
}

export interface NetDriftPoint {
  timestampMs: number;
  callDriftUsd: number;
  putDriftUsd: number;
  netDriftUsd: number;
  callVolumeUsd: number;
  putVolumeUsd: number;
  tradeCount: number;
  spotPrice: number;
}

export type WallDriftLevelRole =
  | 'CALL_WALL'
  | 'PUT_WALL'
  | 'GAMMA_FLIP'
  | 'UPPER_1SIGMA'
  | 'LOWER_1SIGMA';

export type WallDriftVerdict = 'HOLDING' | 'BREAK_RISK' | 'SQUEEZE_RISK' | 'NEUTRAL';

export interface WallDriftKeyLevel {
  id: WallDriftLevelRole;
  label: string;
  strike: number;
  distancePct: number;
  callBuyUsd: number;
  callSellUsd: number;
  putBuyUsd: number;
  putSellUsd: number;
  netCallDriftUsd: number;
  netPutDriftUsd: number;
  wallNetDriftUsd: number;
  totalPremiumUsd: number;
  tradeCount: number;
  verdict: WallDriftVerdict;
  reason: string;
}

export interface NetDriftRecentPrint {
  tradeId: string;
  timestampMs: number;
  instrumentName: string;
  strike: number;
  optionType: 'call' | 'put';
  direction: 'buy' | 'sell';
  amountBtc: number;
  premiumUsd: number;
  ivPct: number;
  signedDriftUsd: number;
}

export interface NetDriftSummaryV1 {
  wallFlows15m?: ReturnType<typeof import('./major-walls').wallFlows> | null;
  strikeFlows15m?:import('./wall-confluence').StrikeFlow[] | null;
  exactExpiry?:string|null;
  audit?:ReturnType<typeof reconcile> & {duplicates:number;rejected:number;conflicts:number;verified:boolean};
  requestedStartMs?: number;
  requestedEndMs?: number;
  historyComplete?: boolean;
  coveredFromMs?: number | null;
  bucketMs?: number;
  historyRange?: string;
  dteBucket: string;
  fetchedAt: string;
  spotPrice: number;
  tradeCount: number;
  windowMinutes: number;
  coverageStatus: NetDriftCoverageStatus;
  sampleStartMs: number | null;
  sampleEndMs: number | null;
  recent15mDriftUsd: number | null;
  recent15mTradeCount: number;
  recent60mDriftUsd?: number | null;
  callDriftUsd: number;
  putDriftUsd: number;
  netDriftUsd: number;
  callBuyUsd: number;
  callSellUsd: number;
  putBuyUsd: number;
  putSellUsd: number;
  bias: 'BULLISH_DRIFT' | 'BEARISH_DRIFT' | 'BALANCED';
  series: NetDriftPoint[];
  wallLevels: WallDriftKeyLevel[];
  recentPrints: NetDriftRecentPrint[];
}

export interface NetDriftKeyLevelsInput {
  spotPrice: number;
  callWall: number;
  putWall: number;
  gammaFlip: number;
  upper1Sigma?: number;
  lower1Sigma?: number;
}

export interface ComputeNetDriftOptions {
  bucketMs?: 60000 | 300000;
  tradesUnavailable?: boolean;
  unfilteredTradeCount?: number;
  anchorEndMs?: number;
}

/**
 * Computes real-time cumulative Call Drift, Put Drift, Net Drift (Call - Put),
 * recent 15m flow (strictly from trades inside the 15m interval so shifting
 * sample boundaries never create false changes), and wall confirmation verdicts.
 */
export function computeNetDrift(
  trades: readonly DeribitOptionTrade[],
  levels: NetDriftKeyLevelsInput,
  dteBucket = 'ALL',
  nowIso = new Date().toISOString(),
  options: ComputeNetDriftOptions = {},
): NetDriftSummaryV1 {
  const sorted = [...trades].sort((a, b) => a.timestampMs - b.timestampMs);
  const spotPrice =
    levels.spotPrice > 0
      ? levels.spotPrice
      : sorted.length > 0
        ? sorted[sorted.length - 1].indexPriceUsd
        : 0;

  let callBuyUsd = 0;
  let callSellUsd = 0;
  let putBuyUsd = 0;
  let putSellUsd = 0;

  for (let i = 0; i < sorted.length; i += 1) {
    const t = sorted[i];
    if (t.optionType === 'call') {
      if (t.direction === 'buy') callBuyUsd += t.premiumUsd;
      else callSellUsd += t.premiumUsd;
    } else {
      if (t.direction === 'buy') putBuyUsd += t.premiumUsd;
      else putSellUsd += t.premiumUsd;
    }
  }

  const callDriftUsd = callBuyUsd - callSellUsd;
  const putDriftUsd = putBuyUsd - putSellUsd;
  const netDriftUsd = callDriftUsd - putDriftUsd;

  const firstTs = sorted.length > 0 ? sorted[0].timestampMs : Date.now();
  const lastTs = sorted.length > 0 ? sorted[sorted.length - 1].timestampMs : firstTs;
  const spanMs = Math.max(60_000, lastTs - firstTs);
  const windowMinutes = Math.max(1, Math.round(spanMs / 60_000));
  const bucketMs = options.bucketMs ?? (spanMs > 6 * 3_600_000 ? 300_000 : 60_000);

  const buckets = new Map<
    number,
    {
      timestampMs: number;
      callDelta: number;
      putDelta: number;
      callVol: number;
      putVol: number;
      count: number;
      spotPrice: number;
    }
  >();

  for (let i = 0; i < sorted.length; i += 1) {
    const t = sorted[i];
    const bTs = Math.floor(t.timestampMs / bucketMs) * bucketMs;
    const sign = t.direction === 'buy' ? 1 : -1;
    let b = buckets.get(bTs);
    if (!b) {
      b = {
        timestampMs: bTs,
        callDelta: 0,
        putDelta: 0,
        callVol: 0,
        putVol: 0,
        count: 0,
        spotPrice: t.indexPriceUsd,
      };
      buckets.set(bTs, b);
    }
    if (t.optionType === 'call') {
      b.callDelta += sign * t.premiumUsd;
      b.callVol += t.premiumUsd;
    } else {
      b.putDelta += sign * t.premiumUsd;
      b.putVol += t.premiumUsd;
    }
    b.count += 1;
    b.spotPrice = t.indexPriceUsd;
  }

  const sortedBuckets = Array.from(buckets.values()).sort(
    (a, b) => a.timestampMs - b.timestampMs
  );
  const series: NetDriftPoint[] = [];
  let runningCall = 0;
  let runningPut = 0;

  for (let i = 0; i < sortedBuckets.length; i += 1) {
    const b = sortedBuckets[i];
    runningCall += b.callDelta;
    runningPut += b.putDelta;
    series.push({
      timestampMs: b.timestampMs,
      callDriftUsd: Number(runningCall.toFixed(2)),
      putDriftUsd: Number(runningPut.toFixed(2)),
      netDriftUsd: Number((runningCall - runningPut).toFixed(2)),
      callVolumeUsd: Number(b.callVol.toFixed(2)),
      putVolumeUsd: Number(b.putVol.toFixed(2)),
      tradeCount: b.count,
      spotPrice: Number(b.spotPrice.toFixed(2)),
    });
  }

  const candidateLevels: Array<{ id: WallDriftLevelRole; label: string; strike: number }> = [
    { id: 'CALL_WALL', label: 'Call Wall', strike: levels.callWall },
    { id: 'PUT_WALL', label: 'Put Wall', strike: levels.putWall },
    { id: 'GAMMA_FLIP', label: 'Gamma Flip', strike: levels.gammaFlip },
  ];
  if (levels.upper1Sigma && Number.isFinite(levels.upper1Sigma)) {
    candidateLevels.push({
      id: 'UPPER_1SIGMA',
      label: '+1σ IV Wall',
      strike: levels.upper1Sigma,
    });
  }
  if (levels.lower1Sigma && Number.isFinite(levels.lower1Sigma)) {
    candidateLevels.push({
      id: 'LOWER_1SIGMA',
      label: '−1σ IV Wall',
      strike: levels.lower1Sigma,
    });
  }

  const wallLevels: WallDriftKeyLevel[] = candidateLevels
    .filter((lvl) => Number.isFinite(lvl.strike) && lvl.strike > 0)
    .map((lvl) => {
      const tol = Math.max(1_000, lvl.strike * 0.032);
      let lcBuy = 0;
      let lcSell = 0;
      let lpBuy = 0;
      let lpSell = 0;
      let count = 0;

      for (let i = 0; i < sorted.length; i += 1) {
        const t = sorted[i];
        if (Math.abs(t.strike - lvl.strike) <= tol) {
          count += 1;
          if (t.optionType === 'call') {
            if (t.direction === 'buy') lcBuy += t.premiumUsd;
            else lcSell += t.premiumUsd;
          } else {
            if (t.direction === 'buy') lpBuy += t.premiumUsd;
            else lpSell += t.premiumUsd;
          }
        }
      }

      const netCall = lcBuy - lcSell;
      const netPut = lpBuy - lpSell;
      const wallNet = netCall - netPut;
      const totalPrem = lcBuy + lcSell + lpBuy + lpSell;
      const minThreshold = Math.max(5_000, totalPrem * 0.12);

      let verdict: WallDriftVerdict = 'NEUTRAL';
      let reason = 'Light / balanced option flow around strike';

      if (lvl.id === 'CALL_WALL' || lvl.id === 'UPPER_1SIGMA') {
        if (netCall > minThreshold && wallNet > 0) {
          verdict = 'BREAK_RISK';
          reason = 'Aggressive call buying attacking ceiling';
        } else if (netCall < -minThreshold || wallNet < -minThreshold) {
          verdict = 'HOLDING';
          reason =
            netCall < -minThreshold
              ? 'Call overwriting / selling capping ceiling'
              : 'Net put hedging / supply defending resistance';
        }
      } else if (lvl.id === 'PUT_WALL' || lvl.id === 'LOWER_1SIGMA') {
        if (netPut > minThreshold && wallNet < 0) {
          verdict = 'BREAK_RISK';
          reason = 'Aggressive put buying pressuring floor';
        } else if (netPut < -minThreshold || wallNet > minThreshold) {
          verdict = 'HOLDING';
          reason =
            netPut < -minThreshold
              ? 'Aggressive put selling defending floor'
              : 'Call accumulation supporting downside floor';
        }
      } else {
        if (wallNet > minThreshold) {
          verdict = 'SQUEEZE_RISK';
          reason = 'Bullish call drift lifting through Gamma Flip';
        } else if (wallNet < -minThreshold) {
          verdict = 'BREAK_RISK';
          reason = 'Bearish put drift accelerating across Flip';
        }
      }

      const distPct = spotPrice > 0 ? ((lvl.strike - spotPrice) / spotPrice) * 100 : 0;

      return {
        id: lvl.id,
        label: lvl.label,
        strike: Math.round(lvl.strike),
        distancePct: Number(distPct.toFixed(2)),
        callBuyUsd: Number(lcBuy.toFixed(2)),
        callSellUsd: Number(lcSell.toFixed(2)),
        putBuyUsd: Number(lpBuy.toFixed(2)),
        putSellUsd: Number(lpSell.toFixed(2)),
        netCallDriftUsd: Number(netCall.toFixed(2)),
        netPutDriftUsd: Number(netPut.toFixed(2)),
        wallNetDriftUsd: Number(wallNet.toFixed(2)),
        totalPremiumUsd: Number(totalPrem.toFixed(2)),
        tradeCount: count,
        verdict,
        reason,
      };
    });

  const totalTurnover = callBuyUsd + callSellUsd + putBuyUsd + putSellUsd;
  const biasThreshold = Math.max(10_000, totalTurnover * 0.08);
  const bias: NetDriftSummaryV1['bias'] =
    netDriftUsd > biasThreshold
      ? 'BULLISH_DRIFT'
      : netDriftUsd < -biasThreshold
        ? 'BEARISH_DRIFT'
        : 'BALANCED';

  const recentPrints: NetDriftRecentPrint[] = sorted
    .slice(-24)
    .reverse()
    .map((t) => {
      const sign = t.direction === 'buy' ? 1 : -1;
      const signedDriftUsd =
        t.optionType === 'call' ? sign * t.premiumUsd : -sign * t.premiumUsd;
      return {
        tradeId: t.tradeId,
        timestampMs: t.timestampMs,
        instrumentName: t.instrumentName,
        strike: t.strike,
        optionType: t.optionType,
        direction: t.direction,
        amountBtc: t.amountBtc,
        premiumUsd: Number(t.premiumUsd.toFixed(2)),
        ivPct: t.ivPct,
        signedDriftUsd: Number(signedDriftUsd.toFixed(2)),
      };
    });

  const parsedNowMs = Date.parse(nowIso);
  const anchorEndMs =
    options.anchorEndMs ??
    (sorted.length > 0
      ? sorted[sorted.length - 1].timestampMs
      : Number.isFinite(parsedNowMs)
        ? parsedNowMs
        : Date.now());
  const window15mStartMs = anchorEndMs - 15 * 60_000;
  let recent15mDriftSum = 0;
  let recent15mTradeCount = 0;
  for (let i = 0; i < sorted.length; i += 1) {
    const t = sorted[i];
    if (t.timestampMs > window15mStartMs && t.timestampMs <= anchorEndMs) {
      recent15mTradeCount += 1;
      const sign = t.direction === 'buy' ? 1 : -1;
      recent15mDriftSum += t.optionType === 'call' ? sign * t.premiumUsd : -sign * t.premiumUsd;
    }
  }

  const coverageStatus: NetDriftCoverageStatus = options.tradesUnavailable
    ? 'UNAVAILABLE'
    : sorted.length === 0 && (options.unfilteredTradeCount ?? 0) > 0
      ? 'NO_TRADES_IN_EXPIRY'
      : sorted.length === 0
        ? 'UNAVAILABLE'
        : 'MEASURED';

  return {
    dteBucket,
    fetchedAt: nowIso,
    spotPrice: Number(spotPrice.toFixed(2)),
    tradeCount: sorted.length,
    windowMinutes,
    bucketMs,
    coverageStatus,
    sampleStartMs: sorted.length > 0 ? sorted[0].timestampMs : null,
    sampleEndMs: sorted.length > 0 ? sorted[sorted.length - 1].timestampMs : null,
    recent15mDriftUsd: coverageStatus === 'MEASURED' ? Number(recent15mDriftSum.toFixed(2)) : null,
    recent15mTradeCount,
    recent60mDriftUsd: coverageStatus === 'MEASURED' ? sorted.filter(t => t.timestampMs > anchorEndMs - 60 * 60_000 && t.timestampMs <= anchorEndMs).reduce((sum,t) => sum + (t.direction === 'buy' ? 1 : -1) * (t.optionType === 'call' ? 1 : -1) * t.premiumUsd, 0) : null,
    callDriftUsd: Number(callDriftUsd.toFixed(2)),
    putDriftUsd: Number(putDriftUsd.toFixed(2)),
    netDriftUsd: Number(netDriftUsd.toFixed(2)),
    callBuyUsd: Number(callBuyUsd.toFixed(2)),
    callSellUsd: Number(callSellUsd.toFixed(2)),
    putBuyUsd: Number(putBuyUsd.toFixed(2)),
    putSellUsd: Number(putSellUsd.toFixed(2)),
    bias,
    series,
    wallLevels,
    recentPrints,
  };
}

// Independent recomputation from exchange fields, without using premiumUsd.
export function reconcile(trades:readonly DeribitOptionTrade[],summary:NetDriftSummaryV1){
  let calls=0,puts=0,combos=0;
  const ids=new Set<string>();
  for(const t of trades){
    ids.add(t.tradeId);
    if(t.combo)combos++;
    const value=t.priceBtc*t.indexPriceUsd*t.amountBtc*(t.direction==='buy'?1:-1);
    if(t.optionType==='call')calls+=value;else puts+=value;
  }
  const net=calls-puts;
  const matched=ids.size===trades.length&&ids.size===summary.tradeCount&&
    Math.abs(calls-summary.callDriftUsd)<.005001&&Math.abs(puts-summary.putDriftUsd)<.005001&&
    Math.abs(net-summary.netDriftUsd)<.005001&&Math.abs(net-(summary.series.at(-1)?.netDriftUsd??0))<.005001;
  return {matched,unique:ids.size,combos,net:Number(net.toFixed(2))};
}
