import { NextRequest, NextResponse } from 'next/server';
import { fetchBinanceHistoryPage } from '../../../../../lib/binance/client.server';
import {
    FALLBACK_SPOT_PRICE,
    fetchDeribitDvolHistory,
    fetchDeribitOptionChain,
} from '../../../../../lib/deribit/client.server';
import { filterDeribitOptionsByDte, isDeribitDteFilter, type DeribitDteFilter } from '../../../../../lib/deribit/dte-filter';
import {
    analyzeIvWallReactions,
    buildHistoricalDvolCorridor,
    buildIvWallSnapshotFromContract,
    detectObservedWallShifts,
    type IvWallSnapshotV1,
} from '../../../../../lib/options/iv-walls';
import { queryIvWallSnapshots, upsertIvWallSnapshots } from '../../../../../lib/supabase/client.server';
import { buildDemoTerrainDataContract, buildTerrainDataContract } from '../../../../../lib/terrain/engine';

const CACHE_CONTROL = 'public, max-age=15, s-maxage=45, stale-while-revalidate=120';

async function buildLiveOrFallbackSnapshot(dteFilter: DeribitDteFilter, now: Date): Promise<IvWallSnapshotV1> {
    try {
        const chain = await fetchDeribitOptionChain(now);
        const filtered = filterDeribitOptionsByDte(chain.options, dteFilter);
        const contract = buildTerrainDataContract({
            options: filtered,
            spotPrice: chain.spotPrice,
            now,
            dataMode: 'LIVE',
        });
        return buildIvWallSnapshotFromContract(contract, dteFilter);
    } catch {
        const fallback = buildDemoTerrainDataContract(FALLBACK_SPOT_PRICE, now);
        return buildIvWallSnapshotFromContract(fallback, dteFilter);
    }
}

export async function GET(request: NextRequest) {
    const now = new Date();
    const dteParam = request.nextUrl.searchParams.get('dte') ?? 'ALL';
    if (!isDeribitDteFilter(dteParam)) {
        return NextResponse.json({ error: 'Unsupported DTE bucket filter' }, { status: 400 });
    }

    const rawLimit = Number(request.nextUrl.searchParams.get('limit') ?? '168');
    const limit = Number.isInteger(rawLimit) && rawLimit >= 1 && rawLimit <= 720 ? rawLimit : 168;

    const [{ rows: storedRows, source: storageSource }, current, klines, dvolCandles] = await Promise.all([
        queryIvWallSnapshots(dteParam, limit),
        buildLiveOrFallbackSnapshot(dteParam, now),
        fetchBinanceHistoryPage('1h', Math.min(240, limit + 24)).catch(() => null),
        fetchDeribitDvolHistory(Math.min(720, Math.max(48, limit)), 3600, now.getTime()).catch(() => []),
    ]);

    if (current.source === 'DERIBIT_LIVE') {
        await upsertIvWallSnapshots([current]);
    }

    const mergedByHour = new Map<number, IvWallSnapshotV1>();
    for (const row of storedRows) {
        mergedByHour.set(Math.floor(row.timestampMs / 3_600_000), row);
    }
    mergedByHour.set(Math.floor(current.timestampMs / 3_600_000), current);

    const snapshots = [...mergedByHour.values()]
        .sort((a, b) => a.timestampMs - b.timestampMs)
        .slice(-limit);

    const candles = klines?.candles ?? [];
    const dvolCorridor = buildHistoricalDvolCorridor(candles, dvolCandles, dteParam);
    const wallShifts = detectObservedWallShifts(snapshots);
    const reactions = analyzeIvWallReactions(candles, snapshots, dvolCorridor);

    return NextResponse.json(
        {
            dteBucket: dteParam,
            current,
            snapshots,
            reactions,
            dvolCorridor,
            wallShifts,
            storageSource,
            fetchedAt: now.toISOString(),
        },
        { headers: { 'Cache-Control': CACHE_CONTROL } },
    );
}
