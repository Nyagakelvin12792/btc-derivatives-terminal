import type { DemoMarketBar } from '../ui/market-fixtures';
import { estimateBarDelta } from './amt-delta-tape';

export type AoiLevelKind =
    | 'CALL_WALL'
    | 'PUT_WALL'
    | 'IV_UPPER'
    | 'IV_LOWER'
    | 'VAH'
    | 'VAL';

export type AoiSignalKind = 'ABSORPTION' | 'REJECTION' | 'EXHAUSTION';

export interface AoiLevelInput {
    id: AoiLevelKind;
    label: string;
    shortTag: string;
    price: number;
    side: 'RESISTANCE' | 'SUPPORT';
}

export interface AoiOrderflowSignal {
    id: string;
    timeSec: number;
    price: number;
    aoiId: AoiLevelKind;
    aoiLabel: string;
    aoiShortTag: string;
    aoiPrice: number;
    kind: AoiSignalKind;
    bias: 'BULLISH' | 'BEARISH';
    strength: number;
    volumeRatio: number;
    deltaRatio: number;
    isLiveDeveloping: boolean;
    reason: string;
    badgeText: string;
}

export interface AoiOrderflowSummaryV1 {
    liveSignal: AoiOrderflowSignal | null;
    recentSignals: AoiOrderflowSignal[];
    monitoredLevels: AoiLevelInput[];
    nearestAoi: {
        level: AoiLevelInput;
        distancePct: number;
        insideZone: boolean;
    } | null;
}

function normalizeSec(rawTime: number): number {
    return rawTime > 1e12 ? Math.floor(rawTime / 1000) : Math.floor(rawTime);
}

/**
 * Builds deduplicated structural Areas of Interest (Call/Put Wall, +-1 sigma IV, VAH/VAL).
 * Levels within 0.15% on the same market side are collapsed into a unified label (e.g. "CW/+1σ")
 * so overlapping markers never clutter candles.
 */
export function buildDeduplicatedAoiLevels(params: {
    callWall?: number;
    putWall?: number;
    upper1Sigma?: number;
    lower1Sigma?: number;
    vah?: number;
    val?: number;
    spot: number;
}): AoiLevelInput[] {
    const raw: AoiLevelInput[] = [];
    const addIfValid = (item: AoiLevelInput | null) => {
        if (!item) return;
        if (!Number.isFinite(item.price) || item.price <= 0) return;
        raw.push(item);
    };

    addIfValid(
        params.callWall
            ? { id: 'CALL_WALL', label: 'Call Wall', shortTag: 'CW', price: params.callWall, side: 'RESISTANCE' }
            : null,
    );
    addIfValid(
        params.upper1Sigma
            ? { id: 'IV_UPPER', label: '+1σ IV Wall', shortTag: '+1σ', price: params.upper1Sigma, side: 'RESISTANCE' }
            : null,
    );
    addIfValid(
        params.vah
            ? { id: 'VAH', label: 'Value Area High', shortTag: 'VAH', price: params.vah, side: 'RESISTANCE' }
            : null,
    );
    addIfValid(
        params.putWall
            ? { id: 'PUT_WALL', label: 'Put Wall', shortTag: 'PW', price: params.putWall, side: 'SUPPORT' }
            : null,
    );
    addIfValid(
        params.lower1Sigma
            ? { id: 'IV_LOWER', label: '-1σ IV Wall', shortTag: '-1σ', price: params.lower1Sigma, side: 'SUPPORT' }
            : null,
    );
    addIfValid(
        params.val
            ? { id: 'VAL', label: 'Value Area Low', shortTag: 'VAL', price: params.val, side: 'SUPPORT' }
            : null,
    );

    const merged: AoiLevelInput[] = [];
    for (const candidate of raw) {
        const existing = merged.find(
            (m) =>
                m.side === candidate.side &&
                Math.abs(m.price - candidate.price) / Math.max(1, m.price) <= 0.0015,
        );
        if (existing) {
            if (!existing.shortTag.split('/').includes(candidate.shortTag)) {
                existing.shortTag = `${existing.shortTag}/${candidate.shortTag}`;
                existing.label = `${existing.label} / ${candidate.label}`;
            }
        } else {
            merged.push({ ...candidate });
        }
    }

    return merged.sort(
        (a, b) => Math.abs(a.price - params.spot) - Math.abs(b.price - params.spot),
    );
}

/**
 * Real-time AOI Orderflow Engine:
 * Evaluates trailing 60 bars (including the live developing bar with optional true aggTrade delta)
 * to detect institutional Absorption, Rejection, and Exhaustion at key Areas of Interest.
 */
export function detectAoiOrderflowSignals(
    bars: readonly DemoMarketBar[],
    levels: readonly AoiLevelInput[],
    liveTrueFlowDeltaBtc?: number,
): AoiOrderflowSummaryV1 {
    if (bars.length < 4 || levels.length === 0) {
        return {
            liveSignal: null,
            recentSignals: [],
            monitoredLevels: [...levels],
            nearestAoi: null,
        };
    }

    const lastBar = bars[bars.length - 1];
    const spot = lastBar.close > 0 ? lastBar.close : 68_000;

    // 14-bar ATR proxy
    let atrSum = 0;
    const atrBars = Math.min(14, bars.length - 1);
    for (let i = Math.max(1, bars.length - atrBars); i < bars.length; i += 1) {
        const cur = bars[i];
        const prev = bars[i - 1];
        const tr = Math.max(
            cur.high - cur.low,
            Math.abs(cur.high - prev.close),
            Math.abs(cur.low - prev.close),
        );
        atrSum += tr;
    }
    const atr14 = Math.max(spot * 0.001, atrSum / Math.max(1, atrBars));
    const tol = Math.max(spot * 0.0022, atr14 * 0.35);

    // Precompute bar volume & signed delta across trailing window (extra lookback for 20-bar averages)
    const scanStart = Math.max(0, bars.length - 60);
    const windowStart = Math.max(0, scanStart - 20);
    const barStats: Array<{
        vol: number;
        netDelta: number;
        absDelta: number;
        range: number;
        upperWick: number;
        lowerWick: number;
        closePos: number;
        bodyRatio: number;
    }> = [];

    for (let i = windowStart; i < bars.length; i += 1) {
        const b = bars[i];
        const vol = Math.max(0, Number(b.volume) || 0);
        const isFinalBar = i === bars.length - 1;
        const est = estimateBarDelta(b);
        const netDelta =
            isFinalBar && liveTrueFlowDeltaBtc !== undefined && Number.isFinite(liveTrueFlowDeltaBtc) && Math.abs(liveTrueFlowDeltaBtc) > 0
                ? (Math.abs(liveTrueFlowDeltaBtc) >= Math.abs(est.netDelta) * 0.25 ? liveTrueFlowDeltaBtc : est.netDelta)
                : est.netDelta;
        const range = Math.max(1e-6, b.high - b.low);
        const upperWick = (b.high - Math.max(b.open, b.close)) / range;
        const lowerWick = (Math.min(b.open, b.close) - b.low) / range;
        const closePos = (b.close - b.low) / range;
        const bodyRatio = Math.abs(b.close - b.open) / range;

        barStats.push({
            vol,
            netDelta,
            absDelta: Math.abs(netDelta),
            range,
            upperWick,
            lowerWick,
            closePos,
            bodyRatio,
        });
    }

    const lastBarIdxByAoi = new Map<AoiLevelKind, number>();
    const detected: AoiOrderflowSignal[] = [];

    for (let i = scanStart; i < bars.length; i += 1) {
        const b = bars[i];
        const sIdx = i - windowStart;
        const st = barStats[sIdx];
        if (!st || st.vol <= 0) continue;

        // Rolling 20-bar baseline excluding current bar
        const baseStart = Math.max(0, sIdx - 20);
        let volSum = 0;
        let absDeltaSum = 0;
        let count = 0;
        for (let k = baseStart; k < sIdx; k += 1) {
            volSum += barStats[k].vol;
            absDeltaSum += barStats[k].absDelta;
            count += 1;
        }
        const avgVol = count > 0 ? Math.max(1e-6, volSum / count) : st.vol;
        const avgAbsDelta = count > 0 ? Math.max(1e-6, absDeltaSum / count) : Math.max(1e-6, st.absDelta);

        const volRatio = st.vol / avgVol;
        const deltaRatio = st.absDelta / avgAbsDelta;
        const isLiveDeveloping = i === bars.length - 1;
        const timeSec = normalizeSec(Number(b.time));

        for (const aoi of levels) {
            const lastHit = lastBarIdxByAoi.get(aoi.id);
            if (lastHit !== undefined && i - lastHit < 4) continue;

            const touched = b.low <= aoi.price + tol && b.high >= aoi.price - tol;
            if (!touched) continue;

            let matched: Omit<AoiOrderflowSignal, 'id' | 'timeSec' | 'aoiId' | 'aoiLabel' | 'aoiShortTag' | 'aoiPrice' | 'volumeRatio' | 'deltaRatio' | 'isLiveDeveloping'> | null = null;

            if (aoi.side === 'SUPPORT') {
                // 1. Rejection: sweep beneath/into support + strong lower wick & close reclaim above AOI on healthy participation
                if (
                    b.low <= aoi.price + tol * 0.45 &&
                    b.low < aoi.price * 1.001 &&
                    b.close > aoi.price &&
                    volRatio >= 0.8 &&
                    st.lowerWick >= 0.42 &&
                    st.closePos >= 0.56 &&
                    st.netDelta >= -0.35 * avgAbsDelta
                ) {
                    matched = {
                        price: b.low,
                        kind: 'REJECTION',
                        bias: 'BULLISH',
                        strength: Math.min(100, Math.round(55 + st.lowerWick * 40 + volRatio * 10)),
                        reason: `Downside sweep of ${aoi.shortTag} ($${Math.round(aoi.price).toLocaleString()}) rejected cleanly (${(st.lowerWick * 100).toFixed(0)}% lower wick, close reclaimed).`,
                        badgeText: `REJ↓ ${aoi.shortTag}`,
                    };
                }
                // 2. Real-time Bid Absorption: heavy aggressive selling on elevated volume fails to break support
                else if (
                    st.netDelta < -1.15 * avgAbsDelta &&
                    volRatio >= 1.3 &&
                    b.close >= aoi.price - tol * 0.35 &&
                    (st.lowerWick >= 0.28 || st.closePos >= 0.44 || b.close >= b.open - st.range * 0.25)
                ) {
                    matched = {
                        price: Math.min(b.close, aoi.price),
                        kind: 'ABSORPTION',
                        bias: 'BULLISH',
                        strength: Math.min(100, Math.round(58 + deltaRatio * 14 + volRatio * 10)),
                        reason: `Heavy taker sell delta (${deltaRatio.toFixed(1)}x) on ${volRatio.toFixed(1)}x volume absorbed at ${aoi.shortTag} without breakdown.`,
                        badgeText: `ABS+ ${aoi.shortTag}`,
                    };
                }
                // 3. Downside Exhaustion: sharp 2-3 bar flush into support followed by drying volume & delta
                else if (sIdx >= 3) {
                    const prevSt = barStats[sIdx - 1];
                    const thrustStart = bars[Math.max(0, i - 3)];
                    const thrust = thrustStart.high - b.low;
                    if (
                        thrust >= atr14 * 0.9 &&
                        b.close <= thrustStart.close &&
                        st.vol <= prevSt.vol * 0.72 &&
                        st.absDelta <= prevSt.absDelta * 0.6 &&
                        st.bodyRatio <= 0.38
                    ) {
                        matched = {
                            price: b.low,
                            kind: 'EXHAUSTION',
                            bias: 'BULLISH',
                            strength: Math.min(95, Math.round(54 + (1 - st.vol / Math.max(1e-6, prevSt.vol)) * 40)),
                            reason: `Sell thrust into ${aoi.shortTag} stalled as volume (${Math.round((st.vol / Math.max(1e-6, prevSt.vol)) * 100)}%) & delta dried up.`,
                            badgeText: `EXH↓ ${aoi.shortTag}`,
                        };
                    }
                }
            } else {
                // RESISTANCE AOI (Call Wall / +1σ IV / VAH)
                // 1. Rejection: sweep above/into ceiling + strong upper wick & close back under AOI on healthy participation
                if (
                    b.high >= aoi.price - tol * 0.45 &&
                    b.high > aoi.price * 0.999 &&
                    b.close < aoi.price &&
                    volRatio >= 0.8 &&
                    st.upperWick >= 0.42 &&
                    st.closePos <= 0.44 &&
                    st.netDelta <= 0.35 * avgAbsDelta
                ) {
                    matched = {
                        price: b.high,
                        kind: 'REJECTION',
                        bias: 'BEARISH',
                        strength: Math.min(100, Math.round(55 + st.upperWick * 40 + volRatio * 10)),
                        reason: `Upside sweep of ${aoi.shortTag} ($${Math.round(aoi.price).toLocaleString()}) rejected cleanly (${(st.upperWick * 100).toFixed(0)}% upper wick, close back inside).`,
                        badgeText: `REJ↑ ${aoi.shortTag}`,
                    };
                }
                // 2. Real-time Ask Absorption: heavy aggressive buying on elevated volume stalls at resistance
                else if (
                    st.netDelta > 1.15 * avgAbsDelta &&
                    volRatio >= 1.3 &&
                    b.close <= aoi.price + tol * 0.35 &&
                    (st.upperWick >= 0.28 || st.closePos <= 0.56 || b.close <= b.open + st.range * 0.25)
                ) {
                    matched = {
                        price: Math.max(b.close, aoi.price),
                        kind: 'ABSORPTION',
                        bias: 'BEARISH',
                        strength: Math.min(100, Math.round(58 + deltaRatio * 14 + volRatio * 10)),
                        reason: `Heavy taker buy delta (${deltaRatio.toFixed(1)}x) on ${volRatio.toFixed(1)}x volume absorbed by passive asks at ${aoi.shortTag}.`,
                        badgeText: `ABS- ${aoi.shortTag}`,
                    };
                }
                // 3. Upside Exhaustion: sharp 2-3 bar rally into resistance followed by drying volume & delta
                else if (sIdx >= 3) {
                    const prevSt = barStats[sIdx - 1];
                    const thrustStart = bars[Math.max(0, i - 3)];
                    const thrust = b.high - thrustStart.low;
                    if (
                        thrust >= atr14 * 0.9 &&
                        b.close >= thrustStart.close &&
                        st.vol <= prevSt.vol * 0.72 &&
                        st.absDelta <= prevSt.absDelta * 0.6 &&
                        st.bodyRatio <= 0.38
                    ) {
                        matched = {
                            price: b.high,
                            kind: 'EXHAUSTION',
                            bias: 'BEARISH',
                            strength: Math.min(95, Math.round(54 + (1 - st.vol / Math.max(1e-6, prevSt.vol)) * 40)),
                            reason: `Buy thrust into ${aoi.shortTag} stalled as volume (${Math.round((st.vol / Math.max(1e-6, prevSt.vol)) * 100)}%) & delta dried up.`,
                            badgeText: `EXH↑ ${aoi.shortTag}`,
                        };
                    }
                }
            }

            if (matched) {
                lastBarIdxByAoi.set(aoi.id, i);
                detected.push({
                    id: `${aoi.id}-${matched.kind}-${timeSec}`,
                    timeSec,
                    aoiId: aoi.id,
                    aoiLabel: aoi.label,
                    aoiShortTag: aoi.shortTag,
                    aoiPrice: aoi.price,
                    volumeRatio: Number(volRatio.toFixed(2)),
                    deltaRatio: Number(deltaRatio.toFixed(2)),
                    isLiveDeveloping,
                    ...matched,
                });
            }
        }
    }

    const recentSignals = detected.slice(-6).sort((a, b) => a.timeSec - b.timeSec);
    const liveSignal =
        [...recentSignals].reverse().find((s) => s.isLiveDeveloping) ?? null;

    let nearestAoi: AoiOrderflowSummaryV1['nearestAoi'] = null;
    if (levels.length > 0) {
        const sortedNearest = [...levels].sort(
            (a, b) => Math.abs(a.price - spot) - Math.abs(b.price - spot),
        );
        const top = sortedNearest[0];
        const dist = spot > 0 ? ((spot - top.price) / top.price) * 100 : 0;
        nearestAoi = {
            level: top,
            distancePct: Number(dist.toFixed(2)),
            insideZone: Math.abs(spot - top.price) <= tol,
        };
    }

    return {
        liveSignal,
        recentSignals,
        monitoredLevels: [...levels],
        nearestAoi,
    };
}
