import type { DeribitOptionTrade } from '../deribit/client.server';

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
  dteBucket: string;
  fetchedAt: string;
  spotPrice: number;
  tradeCount: number;
  windowMinutes: number;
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

/**
 * Computes real-time cumulative Call Drift, Put Drift, Net Drift (Call - Put),
 * and key-level wall confirmation verdicts from live Deribit option trades.
 */
export function computeNetDrift(
  trades: readonly DeribitOptionTrade[],
  levels: NetDriftKeyLevelsInput,
  dteBucket = 'ALL',
  nowIso = new Date().toISOString()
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
  const bucketMs = spanMs > 6 * 3_600_000 ? 300_000 : 60_000;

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

  return {
    dteBucket,
    fetchedAt: nowIso,
    spotPrice: Number(spotPrice.toFixed(2)),
    tradeCount: sorted.length,
    windowMinutes,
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
