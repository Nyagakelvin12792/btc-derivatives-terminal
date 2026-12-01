import type { TerrainDataContractV2, TerrainKeyContract, TerrainSurfaceCell } from '../terrain/types';

export interface IvWallSnapshotV1 {
    timestampMs: number;
    dteBucket: string;
    spotPrice: number;
    forwardPrice: number;
    atmIvPct: number;
    callIvWall: number;
    putIvWall: number;
    gammaFlip: number;
    expectedMove1SigmaUsd: number;
    expectedMove2SigmaUsd: number;
    upper1Sigma: number;
    lower1Sigma: number;
    upper2Sigma: number;
    lower2Sigma: number;
    netGex: number;
    netVanna: number;
    netCharm: number;
    skew25dPct: number;
    termStructurePct: number;
    maxPain: number;
    totalOiBtc: number;
    callWallOiBtc: number;
    putWallOiBtc: number;
    source: 'DERIBIT_LIVE' | 'DEMO' | 'DEGRADED';
}

export type IvWallReactionType = 'BOUNCE' | 'SWEEP_RECLAIM' | 'BREAKOUT_CLOSE';

export interface IvWallReactionEventV1 {
    timestampMs: number;
    wallType: 'CALL_IV_WALL' | 'PUT_IV_WALL';
    wallStrike: number;
    reaction: IvWallReactionType;
    movePct: number;
    source?: 'OBSERVED_OI' | 'DVOL_CORRIDOR';
}

export interface HistoricalDvolPoint {
    timestampMs: number;
    dvolPct: number;
    referenceSpot: number;
    upper1Sigma: number;
    lower1Sigma: number;
    horizonDays: number;
}

export interface IvWallShiftEventV1 {
    timestampMs: number;
    wallType: 'CALL_IV_WALL' | 'PUT_IV_WALL';
    prevStrike: number;
    nextStrike: number;
    deltaStrike: number;
}

export interface IvWallHistoricalAnalysisV1 {
    events: IvWallReactionEventV1[];
    totalTests: number;
    heldCount: number;
    wallHoldRatePct: number;
    observedTests?: number;
    observedHoldRatePct?: number;
    dvolTests?: number;
    dvolHoldRatePct?: number;
    reactionsSource?: 'OBSERVED_OI' | 'HYBRID_DVOL' | 'DVOL_CORRIDOR' | 'NONE';
}

/**
 * Extracts ATM IV, OI-weighted IV Wall strikes, 25-delta skew, term structure,
 * and 1σ/2σ expected move envelope from a TerrainDataContractV2 (UX21 / M-6).
 */
export function buildIvWallSnapshotFromContract(
    contract: TerrainDataContractV2,
    dteBucket = '14D',
    anchorPrice?: number,
): IvWallSnapshotV1 {
    const spot = Math.max(1, contract?.spotPrice || 68000);
    const refPrice = anchorPrice && Number.isFinite(anchorPrice) && anchorPrice > 0 ? anchorPrice : spot;
    const flatCells = (contract?.surfaceGrid ?? []).flat().filter((c) => c && c.observed);
    const contracts: readonly TerrainKeyContract[] = contract?.keyContracts ?? [];

    // ATM IV = true OI-weighted average IV across observed strikes nearest spot
    const nearSpotCells = [...flatCells]
        .sort((a, b) => Math.abs(a.strike - spot) - Math.abs(b.strike - spot))
        .slice(0, 10)
        .filter((c) => c.iv !== null && Number.isFinite(c.iv));

    const positiveOiTotal = nearSpotCells.reduce(
        (sum, c) => sum + (Number.isFinite(c.openInterestBtc) && c.openInterestBtc > 0 ? c.openInterestBtc : 0),
        0,
    );
    let ivWeightedSum = 0;
    let ivWeightSum = 0;
    for (const c of nearSpotCells) {
        const w = positiveOiTotal > 0 ? Math.max(0, c.openInterestBtc) : 1;
        if (w <= 0) continue;
        ivWeightedSum += (c.iv ?? 55) * w;
        ivWeightSum += w;
    }
    const atmIvPct = ivWeightSum > 0 ? Number((ivWeightedSum / ivWeightSum).toFixed(2)) : 55;

    // 25Δ skew approximation from key contracts or OTM put vs call cells
    const call25 = contracts
        .filter((c) => c.type === 'call' && c.rawDelta >= 0.15 && c.rawDelta <= 0.35)
        .sort((a, b) => Math.abs(a.rawDelta - 0.25) - Math.abs(b.rawDelta - 0.25))[0];
    const put25 = contracts
        .filter((c) => c.type === 'put' && c.rawDelta <= -0.15 && c.rawDelta >= -0.35)
        .sort((a, b) => Math.abs(Math.abs(a.rawDelta) - 0.25) - Math.abs(Math.abs(b.rawDelta) - 0.25))[0];

    let skew25dPct = 0;
    if (call25 && put25) {
        skew25dPct = Number((call25.iv - put25.iv).toFixed(2));
    } else {
        const otmCalls = flatCells.filter((c) => c.strike > spot * 1.03 && c.iv !== null);
        const otmPuts = flatCells.filter((c) => c.strike < spot * 0.97 && c.iv !== null);
        const avgCallIv = otmCalls.length
            ? otmCalls.reduce((s, c) => s + (c.iv ?? atmIvPct), 0) / otmCalls.length
            : atmIvPct;
        const avgPutIv = otmPuts.length
            ? otmPuts.reduce((s, c) => s + (c.iv ?? atmIvPct), 0) / otmPuts.length
            : atmIvPct;
        skew25dPct = Number((avgCallIv - avgPutIv).toFixed(2));
    }

    // Term structure (far DTE IV - near DTE IV)
    const shortCells = flatCells.filter((c) => c.dte <= 10 && c.iv !== null && Math.abs(c.strike - spot) < spot * 0.08);
    const farCells = flatCells.filter((c) => c.dte >= 25 && c.iv !== null && Math.abs(c.strike - spot) < spot * 0.08);
    const shortIv = shortCells.length
        ? shortCells.reduce((s, c) => s + (c.iv ?? atmIvPct), 0) / shortCells.length
        : atmIvPct;
    const farIv = farCells.length
        ? farCells.reduce((s, c) => s + (c.iv ?? atmIvPct), 0) / farCells.length
        : atmIvPct;
    const termStructurePct = Number((farIv - shortIv).toFixed(2));

    // Dominant Call / Put IV Walls = strike maximizing GEX magnitude + OI weight
    const targetDteDays = resolveDteHorizonDays(dteBucket);
    const expectedMove1SigmaUsd = Number((refPrice * (atmIvPct / 100) * Math.sqrt(targetDteDays / 365)).toFixed(2));
    const expectedMove2SigmaUsd = Number((expectedMove1SigmaUsd * 2).toFixed(2));

    const callWallStrike =
        contract?.keyLevels?.callWall?.strike ||
        contract?.summary?.topPositiveGexStrike ||
        Math.round((refPrice + expectedMove1SigmaUsd) / 500) * 500;
    const putWallStrike =
        contract?.keyLevels?.putWall?.strike ||
        contract?.summary?.topNegativeGexStrike ||
        Math.round((refPrice - expectedMove1SigmaUsd) / 500) * 500;

    const callWallOiBtc = flatCells
        .filter((c: TerrainSurfaceCell) => c.strike === callWallStrike)
        .reduce((s, c) => s + c.openInterestBtc, 0);
    const putWallOiBtc = flatCells
        .filter((c: TerrainSurfaceCell) => c.strike === putWallStrike)
        .reduce((s, c) => s + c.openInterestBtc, 0);

    const parsedTs = Date.parse(contract?.timestamp ?? '');
    return {
        timestampMs: Number.isFinite(parsedTs) ? parsedTs : Date.now(),
        dteBucket,
        spotPrice: spot,
        forwardPrice: refPrice,
        atmIvPct,
        callIvWall: callWallStrike,
        putIvWall: putWallStrike,
        gammaFlip: contract?.keyLevels?.gammaFlip?.strike || contract?.summary?.gammaFlip || spot,
        expectedMove1SigmaUsd,
        expectedMove2SigmaUsd,
        upper1Sigma: Number((refPrice + expectedMove1SigmaUsd).toFixed(2)),
        lower1Sigma: Number((refPrice - expectedMove1SigmaUsd).toFixed(2)),
        upper2Sigma: Number((refPrice + expectedMove2SigmaUsd).toFixed(2)),
        lower2Sigma: Number((refPrice - expectedMove2SigmaUsd).toFixed(2)),
        netGex: contract?.summary?.netGex ?? 0,
        netVanna: contract?.summary?.totalVannaExposure ?? 0,
        netCharm: contract?.summary?.totalCharmExposure ?? 0,
        skew25dPct,
        termStructurePct,
        maxPain: contract?.keyLevels?.primaryMaxPain?.strike ?? contract?.summary?.maxPainStrike ?? spot,
        totalOiBtc: contract?.summary?.totalOpenInterest ?? 0,
        callWallOiBtc: Number(callWallOiBtc.toFixed(2)),
        putWallOiBtc: Number(putWallOiBtc.toFixed(2)),
        source:
            contract?.dataMode === 'LIVE'
                ? 'DERIBIT_LIVE'
                : contract?.dataMode === 'DEMO'
                  ? 'DEMO'
                  : 'DEGRADED',
    };
}

export function resolveDteHorizonDays(dteBucket: string): number {
    const upper = dteBucket.trim().toUpperCase();
    if (upper === '0-2D') return 2;
    if (upper === '0DTE' || upper === '0D' || upper === '1D') return 1;
    if (upper === 'ALL' || !upper) return 2;
    const match = /^(\d+)D$/.exec(upper);
    if (match) {
        const parsed = Number.parseInt(match[1], 10);
        return Number.isFinite(parsed) && parsed > 0 ? parsed : 1;
    }
    return 2;
}

/**
 * Combines historical Binance spot bars with Deribit DVOL hourly closes (zero lookahead)
 * to produce a continuous historical +-1 sigma implied volatility corridor.
 */
export function buildHistoricalDvolCorridor(
    bars: readonly { time: number; open: number; high: number; low: number; close: number }[],
    dvolCandles: readonly { timestampMs: number; close: number }[],
    dteBucket = 'ALL',
): HistoricalDvolPoint[] {
    if (bars.length === 0 || dvolCandles.length === 0) return [];

    const sortedDvol = [...dvolCandles]
        .filter((d) => Number.isFinite(d.timestampMs) && Number.isFinite(d.close) && d.close > 0)
        .sort((a, b) => a.timestampMs - b.timestampMs);
    if (sortedDvol.length === 0) return [];

    const horizonDays = resolveDteHorizonDays(dteBucket);
    const sqrtTimeFactor = Math.sqrt(horizonDays / 365);

    const corridor: HistoricalDvolPoint[] = [];
    let dIdx = 0;
    let currentDayKey = '';
    let dailyOpenAnchor = bars[0].open || bars[0].close;

    for (let i = 0; i < bars.length; i++) {
        const bar = bars[i];
        const barMs = bar.time > 1e11 ? bar.time : bar.time * 1000;
        const dt = new Date(barMs);
        const dayKey = `${dt.getUTCFullYear()}-${dt.getUTCMonth()}-${dt.getUTCDate()}`;
        if (dayKey !== currentDayKey) {
            currentDayKey = dayKey;
            dailyOpenAnchor = bar.open > 0 ? bar.open : bar.close;
        }

        while (dIdx + 1 < sortedDvol.length && sortedDvol[dIdx + 1].timestampMs <= barMs) {
            dIdx++;
        }
        const dvolPct = sortedDvol[dIdx].close;
        const expectedMove = dailyOpenAnchor * (dvolPct / 100) * sqrtTimeFactor;

        corridor.push({
            timestampMs: barMs,
            dvolPct: Number(dvolPct.toFixed(2)),
            referenceSpot: Number(dailyOpenAnchor.toFixed(2)),
            upper1Sigma: Number((dailyOpenAnchor + expectedMove).toFixed(2)),
            lower1Sigma: Number((dailyOpenAnchor - expectedMove).toFixed(2)),
            horizonDays,
        });
    }

    return corridor;
}

/**
 * Calibrates a 30D historical Deribit DVOL +-1 sigma corridor onto the active DTE bucket's
 * term-structure IV regime and locks the current UTC day's corridor boundaries identically
 * to the live `upper1Sigma` / `lower1Sigma` levels so historical and current IV lines converge.
 */
export function calibrateHistoricalDvolCorridorToLive(
    corridor: readonly HistoricalDvolPoint[],
    liveSnapshot: Pick<IvWallSnapshotV1, 'atmIvPct' | 'upper1Sigma' | 'lower1Sigma' | 'spotPrice' | 'dteBucket'>,
    latestBarMs?: number,
): HistoricalDvolPoint[] {
    if (corridor.length === 0) return [];
    const latestDvol = corridor[corridor.length - 1]?.dvolPct ?? 0;
    const rawRatio = latestDvol > 0 && liveSnapshot.atmIvPct > 0 ? liveSnapshot.atmIvPct / latestDvol : 1;
    const volRatio = Math.min(2.0, Math.max(0.5, rawRatio));

    const targetTs = latestBarMs && Number.isFinite(latestBarMs)
        ? latestBarMs
        : corridor[corridor.length - 1].timestampMs;
    const dtCurrent = new Date(targetTs);
    const currentDayKey = `${dtCurrent.getUTCFullYear()}-${dtCurrent.getUTCMonth()}-${dtCurrent.getUTCDate()}`;

    const calibrated: HistoricalDvolPoint[] = corridor.map((pt) => {
        const dt = new Date(pt.timestampMs);
        const dayKey = `${dt.getUTCFullYear()}-${dt.getUTCMonth()}-${dt.getUTCDate()}`;
        if (dayKey === currentDayKey) {
            return {
                ...pt,
                dvolPct: Number((pt.dvolPct * volRatio).toFixed(2)),
                upper1Sigma: liveSnapshot.upper1Sigma,
                lower1Sigma: liveSnapshot.lower1Sigma,
            };
        }
        const rawEm = Math.max(0, pt.upper1Sigma - pt.referenceSpot);
        const scaledEm = rawEm * volRatio;
        return {
            ...pt,
            dvolPct: Number((pt.dvolPct * volRatio).toFixed(2)),
            upper1Sigma: Number((pt.referenceSpot + scaledEm).toFixed(2)),
            lower1Sigma: Number((pt.referenceSpot - scaledEm).toFixed(2)),
        };
    });

    const lastPt = calibrated[calibrated.length - 1];
    if (latestBarMs && Number.isFinite(latestBarMs) && lastPt && latestBarMs > lastPt.timestampMs) {
        calibrated.push({
            timestampMs: latestBarMs,
            dvolPct: Number((liveSnapshot.atmIvPct || lastPt.dvolPct).toFixed(2)),
            referenceSpot: lastPt.referenceSpot,
            upper1Sigma: liveSnapshot.upper1Sigma,
            lower1Sigma: liveSnapshot.lower1Sigma,
            horizonDays: lastPt.horizonDays,
        });
    }

    return calibrated;
}

/**
 * Detects discrete Call/Put OI wall strike migrations across recorded snapshots.
 */
export function detectObservedWallShifts(
    snapshots: readonly Pick<IvWallSnapshotV1, 'timestampMs' | 'callIvWall' | 'putIvWall'>[],
): IvWallShiftEventV1[] {
    if (snapshots.length < 2) return [];
    const sorted = [...snapshots].sort((a, b) => a.timestampMs - b.timestampMs);
    const shifts: IvWallShiftEventV1[] = [];
    const MAX_CONTIGUOUS_GAP_MS = 12 * 3_600_000;

    for (let i = 1; i < sorted.length; i++) {
        const prev = sorted[i - 1];
        const curr = sorted[i];
        if (curr.timestampMs - prev.timestampMs > MAX_CONTIGUOUS_GAP_MS) continue;
        if (curr.callIvWall > 0 && prev.callIvWall > 0 && curr.callIvWall !== prev.callIvWall) {
            shifts.push({
                timestampMs: curr.timestampMs,
                wallType: 'CALL_IV_WALL',
                prevStrike: prev.callIvWall,
                nextStrike: curr.callIvWall,
                deltaStrike: curr.callIvWall - prev.callIvWall,
            });
        }
        if (curr.putIvWall > 0 && prev.putIvWall > 0 && curr.putIvWall !== prev.putIvWall) {
            shifts.push({
                timestampMs: curr.timestampMs,
                wallType: 'PUT_IV_WALL',
                prevStrike: prev.putIvWall,
                nextStrike: curr.putIvWall,
                deltaStrike: curr.putIvWall - prev.putIvWall,
            });
        }
    }

    return shifts;
}

/**
 * Evaluates historical candle interactions with observed Call/Put IV Walls (from recorded timestamp forward)
 * and optionally fills older bars with Deribit DVOL +-1 sigma implied corridor boundary tests.
 */
export function analyzeIvWallReactions(
    bars: readonly { time: number; open: number; high: number; low: number; close: number }[],
    snapshots: readonly Pick<IvWallSnapshotV1, 'timestampMs' | 'callIvWall' | 'putIvWall'>[],
    dvolCorridor?: readonly HistoricalDvolPoint[],
): IvWallHistoricalAnalysisV1 {
    const hasDvol = Boolean(dvolCorridor && dvolCorridor.length > 0);
    if (bars.length < 3 || (snapshots.length === 0 && !hasDvol)) {
        return {
            events: [],
            totalTests: 0,
            heldCount: 0,
            wallHoldRatePct: 0,
            observedTests: 0,
            observedHoldRatePct: 0,
            dvolTests: 0,
            dvolHoldRatePct: 0,
            reactionsSource: 'NONE',
        };
    }

    const sortedSnaps = [...snapshots].sort((a, b) => a.timestampMs - b.timestampMs);
    const sortedDvol = hasDvol
        ? [...(dvolCorridor ?? [])].sort((a, b) => a.timestampMs - b.timestampMs)
        : [];

    const events: IvWallReactionEventV1[] = [];
    let heldCount = 0;
    let observedTests = 0;
    let observedHeld = 0;
    let dvolTests = 0;
    let dvolHeld = 0;

    let snapIdx = 0;
    let dvolIdx = 0;
    let lastCallEventBar = -10;
    let lastPutEventBar = -10;
    const MAX_OBSERVED_SNAPSHOT_STALENESS_MS = 12 * 3_600_000;
    const MIN_EVENT_COOLDOWN_BARS = 6;

    for (let i = 0; i < bars.length - 2; i++) {
        const bar = bars[i];
        const barMs = bar.time > 1e11 ? bar.time : bar.time * 1000;
        const nextClose = bars[i + 2].close;

        while (snapIdx + 1 < sortedSnaps.length && sortedSnaps[snapIdx + 1].timestampMs <= barMs) {
            snapIdx++;
        }
        const activeSnap = sortedSnaps[snapIdx];
        const hasObservedSnapForBar = Boolean(
            activeSnap &&
                activeSnap.timestampMs <= barMs &&
                barMs - activeSnap.timestampMs <= MAX_OBSERVED_SNAPSHOT_STALENESS_MS,
        );

        while (dvolIdx + 1 < sortedDvol.length && sortedDvol[dvolIdx + 1].timestampMs <= barMs) {
            dvolIdx++;
        }
        const activeDvol = sortedDvol[dvolIdx];
        const hasDvolForBar = Boolean(activeDvol && activeDvol.timestampMs <= barMs);

        if (hasObservedSnapForBar && activeSnap) {
            if (activeSnap.callIvWall > 0 && bar.high >= activeSnap.callIvWall * 0.999 && i - lastCallEventBar >= MIN_EVENT_COOLDOWN_BARS) {
                const held = bar.close < activeSnap.callIvWall && nextClose <= activeSnap.callIvWall;
                const swept = bar.high > activeSnap.callIvWall && bar.close < activeSnap.callIvWall;
                const reaction: IvWallReactionType = held
                    ? swept
                        ? 'SWEEP_RECLAIM'
                        : 'BOUNCE'
                    : 'BREAKOUT_CLOSE';
                if (held) {
                    heldCount++;
                    observedHeld++;
                }
                observedTests++;
                lastCallEventBar = i;
                events.push({
                    timestampMs: barMs,
                    wallType: 'CALL_IV_WALL',
                    wallStrike: activeSnap.callIvWall,
                    reaction,
                    movePct: Number((((nextClose - activeSnap.callIvWall) / activeSnap.callIvWall) * 100).toFixed(2)),
                    source: 'OBSERVED_OI',
                });
            } else if (activeSnap.putIvWall > 0 && bar.low <= activeSnap.putIvWall * 1.001 && i - lastPutEventBar >= MIN_EVENT_COOLDOWN_BARS) {
                const held = bar.close > activeSnap.putIvWall && nextClose >= activeSnap.putIvWall;
                const swept = bar.low < activeSnap.putIvWall && bar.close > activeSnap.putIvWall;
                const reaction: IvWallReactionType = held
                    ? swept
                        ? 'SWEEP_RECLAIM'
                        : 'BOUNCE'
                    : 'BREAKOUT_CLOSE';
                if (held) {
                    heldCount++;
                    observedHeld++;
                }
                observedTests++;
                lastPutEventBar = i;
                events.push({
                    timestampMs: barMs,
                    wallType: 'PUT_IV_WALL',
                    wallStrike: activeSnap.putIvWall,
                    reaction,
                    movePct: Number((((nextClose - activeSnap.putIvWall) / activeSnap.putIvWall) * 100).toFixed(2)),
                    source: 'OBSERVED_OI',
                });
            }
        } else if (hasDvolForBar && activeDvol) {
            if (activeDvol.upper1Sigma > 0 && bar.high >= activeDvol.upper1Sigma * 0.9985 && i - lastCallEventBar >= MIN_EVENT_COOLDOWN_BARS) {
                const held = bar.close < activeDvol.upper1Sigma && nextClose <= activeDvol.upper1Sigma;
                const swept = bar.high > activeDvol.upper1Sigma && bar.close < activeDvol.upper1Sigma;
                const reaction: IvWallReactionType = held
                    ? swept
                        ? 'SWEEP_RECLAIM'
                        : 'BOUNCE'
                    : 'BREAKOUT_CLOSE';
                if (held) {
                    heldCount++;
                    dvolHeld++;
                }
                dvolTests++;
                lastCallEventBar = i;
                events.push({
                    timestampMs: barMs,
                    wallType: 'CALL_IV_WALL',
                    wallStrike: activeDvol.upper1Sigma,
                    reaction,
                    movePct: Number((((nextClose - activeDvol.upper1Sigma) / activeDvol.upper1Sigma) * 100).toFixed(2)),
                    source: 'DVOL_CORRIDOR',
                });
            } else if (activeDvol.lower1Sigma > 0 && bar.low <= activeDvol.lower1Sigma * 1.0015 && i - lastPutEventBar >= MIN_EVENT_COOLDOWN_BARS) {
                const held = bar.close > activeDvol.lower1Sigma && nextClose >= activeDvol.lower1Sigma;
                const swept = bar.low < activeDvol.lower1Sigma && bar.close > activeDvol.lower1Sigma;
                const reaction: IvWallReactionType = held
                    ? swept
                        ? 'SWEEP_RECLAIM'
                        : 'BOUNCE'
                    : 'BREAKOUT_CLOSE';
                if (held) {
                    heldCount++;
                    dvolHeld++;
                }
                dvolTests++;
                lastPutEventBar = i;
                events.push({
                    timestampMs: barMs,
                    wallType: 'PUT_IV_WALL',
                    wallStrike: activeDvol.lower1Sigma,
                    reaction,
                    movePct: Number((((nextClose - activeDvol.lower1Sigma) / activeDvol.lower1Sigma) * 100).toFixed(2)),
                    source: 'DVOL_CORRIDOR',
                });
            }
        }
    }

    const totalTests = events.length;
    const reactionsSource: IvWallHistoricalAnalysisV1['reactionsSource'] =
        observedTests > 0 && dvolTests > 0
            ? 'HYBRID_DVOL'
            : observedTests > 0
              ? 'OBSERVED_OI'
              : dvolTests > 0
                ? 'DVOL_CORRIDOR'
                : 'NONE';

    return {
        events,
        totalTests,
        heldCount,
        wallHoldRatePct: totalTests > 0 ? Number(((heldCount / totalTests) * 100).toFixed(1)) : 0,
        observedTests,
        observedHoldRatePct: observedTests > 0 ? Number(((observedHeld / observedTests) * 100).toFixed(1)) : 0,
        dvolTests,
        dvolHoldRatePct: dvolTests > 0 ? Number(((dvolHeld / dvolTests) * 100).toFixed(1)) : 0,
        reactionsSource,
    };
}

export type FrozenIvLevelState =
    | 'UNTOUCHED'
    | 'TOUCHED'
    | 'REJECTED'
    | 'CONTINUATION_CONFIRMED'
    | 'FAILED_HOLD';

export type IvCrossDriftReason = 'NONE' | 'PRICE_CROSSING' | 'RECALCULATION_DRIFT';

export interface FrozenIvBarInput {
    timestampMs: number;
    open: number;
    high: number;
    low: number;
    close: number;
    recomputedUpper1Sigma?: number;
    recomputedLower1Sigma?: number;
}

export interface FrozenIvLevelTestResult {
    frozenAtTimestampMs: number;
    frozenAtSpot: number;
    frozenUpper1Sigma: number;
    frozenLower1Sigma: number;
    state: FrozenIvLevelState;
    sideTested: 'UPPER_1SIGMA' | 'LOWER_1SIGMA' | 'NONE';
    driftReason: IvCrossDriftReason;
    touchCount: number;
    consecutiveOutsideCloses: number;
    firstTouchTimestampMs: number | null;
    confirmedAtTimestampMs: number | null;
    failedAtTimestampMs: number | null;
    summary: string;
}

/**
 * Evaluates a frozen +1σ / -1σ implied-volatility corridor without retroactively shifting
 * historical touch/rejection/continuation levels as spot or ATM IV recomputes forward.
 */
export function evaluateFrozenIvLevelTest(params: {
    frozenAtTimestampMs: number;
    frozenAtSpot: number;
    frozenUpper1Sigma: number;
    frozenLower1Sigma: number;
    bars: readonly FrozenIvBarInput[];
    requiredConsecutiveCloses?: number;
    touchToleranceRatio?: number;
}): FrozenIvLevelTestResult {
    const requiredCloses = Math.max(1, params.requiredConsecutiveCloses ?? 2);
    const tol = Math.max(0, params.touchToleranceRatio ?? 0.0005);

    let state: FrozenIvLevelState = 'UNTOUCHED';
    let sideTested: FrozenIvLevelTestResult['sideTested'] = 'NONE';
    let touchCount = 0;
    let consecutiveOutsideCloses = 0;
    let firstTouchTimestampMs: number | null = null;
    let confirmedAtTimestampMs: number | null = null;
    let failedAtTimestampMs: number | null = null;

    const upperTouchFloor = params.frozenUpper1Sigma * (1 - tol);
    const lowerTouchCeil = params.frozenLower1Sigma * (1 + tol);

    for (const bar of params.bars) {
        if (bar.timestampMs < params.frozenAtTimestampMs) continue;

        const touchedUpper = params.frozenUpper1Sigma > 0 && bar.high >= upperTouchFloor;
        const touchedLower = params.frozenLower1Sigma > 0 && bar.low <= lowerTouchCeil;

        if (touchedUpper || touchedLower) {
            touchCount += 1;
            if (firstTouchTimestampMs === null) {
                firstTouchTimestampMs = bar.timestampMs;
            }
            if (sideTested === 'NONE') {
                sideTested = touchedUpper ? 'UPPER_1SIGMA' : 'LOWER_1SIGMA';
            }
        }

        if (sideTested === 'UPPER_1SIGMA') {
            if (bar.close > params.frozenUpper1Sigma) {
                consecutiveOutsideCloses += 1;
                if (consecutiveOutsideCloses >= requiredCloses && state !== 'CONTINUATION_CONFIRMED' && state !== 'FAILED_HOLD') {
                    state = 'CONTINUATION_CONFIRMED';
                    confirmedAtTimestampMs = bar.timestampMs;
                } else if (state === 'UNTOUCHED') {
                    state = 'TOUCHED';
                }
            } else {
                if (state === 'CONTINUATION_CONFIRMED') {
                    state = 'FAILED_HOLD';
                    failedAtTimestampMs = bar.timestampMs;
                } else if (touchedUpper || bar.high >= params.frozenUpper1Sigma) {
                    state = 'REJECTED';
                } else if (state === 'UNTOUCHED' && touchedUpper) {
                    state = 'TOUCHED';
                }
                consecutiveOutsideCloses = 0;
            }
        } else if (sideTested === 'LOWER_1SIGMA') {
            if (bar.close < params.frozenLower1Sigma) {
                consecutiveOutsideCloses += 1;
                if (consecutiveOutsideCloses >= requiredCloses && state !== 'CONTINUATION_CONFIRMED' && state !== 'FAILED_HOLD') {
                    state = 'CONTINUATION_CONFIRMED';
                    confirmedAtTimestampMs = bar.timestampMs;
                } else if (state === 'UNTOUCHED') {
                    state = 'TOUCHED';
                }
            } else {
                if (state === 'CONTINUATION_CONFIRMED') {
                    state = 'FAILED_HOLD';
                    failedAtTimestampMs = bar.timestampMs;
                } else if (touchedLower || bar.low <= params.frozenLower1Sigma) {
                    state = 'REJECTED';
                } else if (state === 'UNTOUCHED' && touchedLower) {
                    state = 'TOUCHED';
                }
                consecutiveOutsideCloses = 0;
            }
        }
    }

    const latestBar = params.bars[params.bars.length - 1];
    let driftReason: IvCrossDriftReason = 'NONE';
    if (touchCount > 0 || state !== 'UNTOUCHED') {
        driftReason = 'PRICE_CROSSING';
    } else if (latestBar) {
        const crossedRecomputedUpper =
            latestBar.recomputedUpper1Sigma !== undefined &&
            latestBar.close > latestBar.recomputedUpper1Sigma &&
            latestBar.close < params.frozenUpper1Sigma;
        const crossedRecomputedLower =
            latestBar.recomputedLower1Sigma !== undefined &&
            latestBar.close < latestBar.recomputedLower1Sigma &&
            latestBar.close > params.frozenLower1Sigma;
        if (crossedRecomputedUpper || crossedRecomputedLower) {
            driftReason = 'RECALCULATION_DRIFT';
        }
    }

    const summary =
        driftReason === 'RECALCULATION_DRIFT'
            ? `Price remained inside frozen $${Math.round(params.frozenUpper1Sigma).toLocaleString()} corridor; apparent line breach came from forward IV/spot recalculation drift.`
            : `Frozen +1σ $${Math.round(params.frozenUpper1Sigma).toLocaleString()} / -1σ $${Math.round(params.frozenLower1Sigma).toLocaleString()} state: ${state} (${touchCount} touch(es)).`;

    return {
        frozenAtTimestampMs: params.frozenAtTimestampMs,
        frozenAtSpot: params.frozenAtSpot,
        frozenUpper1Sigma: params.frozenUpper1Sigma,
        frozenLower1Sigma: params.frozenLower1Sigma,
        state,
        sideTested,
        driftReason,
        touchCount,
        consecutiveOutsideCloses,
        firstTouchTimestampMs,
        confirmedAtTimestampMs,
        failedAtTimestampMs,
        summary,
    };
}
