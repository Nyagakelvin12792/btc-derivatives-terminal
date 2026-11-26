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
}

export interface IvWallHistoricalAnalysisV1 {
    events: IvWallReactionEventV1[];
    totalTests: number;
    heldCount: number;
    wallHoldRatePct: number;
}

/**
 * Extracts ATM IV, OI-weighted IV Wall strikes, 25-delta skew, term structure,
 * and 1σ/2σ expected move envelope from a TerrainDataContractV2 (UX21 / M-6).
 */
export function buildIvWallSnapshotFromContract(
    contract: TerrainDataContractV2,
    dteBucket = '14D',
): IvWallSnapshotV1 {
    const spot = Math.max(1, contract?.spotPrice || 68000);
    const flatCells = (contract?.surfaceGrid ?? []).flat().filter((c) => c && c.observed);
    const contracts: readonly TerrainKeyContract[] = contract?.keyContracts ?? [];

    // ATM IV = OI-weighted average IV across observed strikes nearest spot
    const nearSpotCells = [...flatCells]
        .sort((a, b) => Math.abs(a.strike - spot) - Math.abs(b.strike - spot))
        .slice(0, 10)
        .filter((c) => c.iv !== null && Number.isFinite(c.iv));

    let ivWeightedSum = 0;
    let ivWeightSum = 0;
    for (const c of nearSpotCells) {
        const w = Math.max(1, c.openInterestBtc);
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
    const targetDteDays = dteBucket === '0-2D' ? 2 : dteBucket === '7D' ? 7 : dteBucket === '30D' ? 30 : 14;
    const expectedMove1SigmaUsd = Number((spot * (atmIvPct / 100) * Math.sqrt(targetDteDays / 365)).toFixed(2));
    const expectedMove2SigmaUsd = Number((expectedMove1SigmaUsd * 2).toFixed(2));

    const callWallStrike =
        contract?.keyLevels?.callWall?.strike ||
        contract?.summary?.topPositiveGexStrike ||
        Math.round((spot + expectedMove1SigmaUsd) / 500) * 500;
    const putWallStrike =
        contract?.keyLevels?.putWall?.strike ||
        contract?.summary?.topNegativeGexStrike ||
        Math.round((spot - expectedMove1SigmaUsd) / 500) * 500;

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
        forwardPrice: spot,
        atmIvPct,
        callIvWall: callWallStrike,
        putIvWall: putWallStrike,
        gammaFlip: contract?.keyLevels?.gammaFlip?.strike || contract?.summary?.gammaFlip || spot,
        expectedMove1SigmaUsd,
        expectedMove2SigmaUsd,
        upper1Sigma: Number((spot + expectedMove1SigmaUsd).toFixed(2)),
        lower1Sigma: Number((spot - expectedMove1SigmaUsd).toFixed(2)),
        upper2Sigma: Number((spot + expectedMove2SigmaUsd).toFixed(2)),
        lower2Sigma: Number((spot - expectedMove2SigmaUsd).toFixed(2)),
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

/**
 * Evaluates historical candle interactions with active Call/Put IV Walls
 * without lookahead (looks forward at up to 3 closed bars after wall touch).
 */
export function analyzeIvWallReactions(
    bars: readonly { time: number; open: number; high: number; low: number; close: number }[],
    snapshots: readonly Pick<IvWallSnapshotV1, 'timestampMs' | 'callIvWall' | 'putIvWall'>[],
): IvWallHistoricalAnalysisV1 {
    if (bars.length < 3 || snapshots.length === 0) {
        return { events: [], totalTests: 0, heldCount: 0, wallHoldRatePct: 0 };
    }

    const sortedSnaps = [...snapshots].sort((a, b) => a.timestampMs - b.timestampMs);
    const events: IvWallReactionEventV1[] = [];
    let heldCount = 0;

    let snapIdx = 0;
    for (let i = 0; i < bars.length - 2; i++) {
        const bar = bars[i];
        const barMs = bar.time > 1e11 ? bar.time : bar.time * 1000;
        while (snapIdx + 1 < sortedSnaps.length && sortedSnaps[snapIdx + 1].timestampMs <= barMs) {
            snapIdx++;
        }
        const snap = sortedSnaps[snapIdx];
        if (snap.timestampMs > barMs) continue;

        const nextClose = bars[i + 2].close;

        // Test Call Wall touch/rejection/breakout
        if (snap.callIvWall > 0 && bar.high >= snap.callIvWall * 0.999) {
            const held = bar.close < snap.callIvWall && nextClose <= snap.callIvWall;
            const swept = bar.high > snap.callIvWall && bar.close < snap.callIvWall;
            const reaction: IvWallReactionType = held
                ? swept
                    ? 'SWEEP_RECLAIM'
                    : 'BOUNCE'
                : 'BREAKOUT_CLOSE';
            if (held) heldCount++;
            events.push({
                timestampMs: barMs,
                wallType: 'CALL_IV_WALL',
                wallStrike: snap.callIvWall,
                reaction,
                movePct: Number((((nextClose - snap.callIvWall) / snap.callIvWall) * 100).toFixed(2)),
            });
        } else if (snap.putIvWall > 0 && bar.low <= snap.putIvWall * 1.001) {
            const held = bar.close > snap.putIvWall && nextClose >= snap.putIvWall;
            const swept = bar.low < snap.putIvWall && bar.close > snap.putIvWall;
            const reaction: IvWallReactionType = held
                ? swept
                    ? 'SWEEP_RECLAIM'
                    : 'BOUNCE'
                : 'BREAKOUT_CLOSE';
            if (held) heldCount++;
            events.push({
                timestampMs: barMs,
                wallType: 'PUT_IV_WALL',
                wallStrike: snap.putIvWall,
                reaction,
                movePct: Number((((nextClose - snap.putIvWall) / snap.putIvWall) * 100).toFixed(2)),
            });
        }
    }

    const totalTests = events.length;
    return {
        events,
        totalTests,
        heldCount,
        wallHoldRatePct: totalTests > 0 ? Number(((heldCount / totalTests) * 100).toFixed(1)) : 0,
    };
}
