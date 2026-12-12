import { recentWalls } from '@/lib/options/shared-history.server';
import { NextRequest, NextResponse } from 'next/server';
import { fetchBinanceHistoryPage } from '../../../../../lib/binance/client.server';
import {
    FALLBACK_SPOT_PRICE,
    fetchDeribitDvolHistory,
    fetchDeribitOptionChain,
} from '../../../../../lib/deribit/client.server';
import {
    filterDeribitOptionsByDte,
    isDeribitDteFilter,
    normalizeLegacyDteQueryParam,
    type DeribitDteFilter,
} from '../../../../../lib/deribit/dte-filter';
import {
    analyzeIvWallReactions,
    buildHistoricalDvolCorridor,
    buildIvWallSnapshotFromContract,
    detectObservedWallShifts,
} from '../../../../../lib/options/iv-walls';
import { queryIvWallSnapshots, upsertIvWallSnapshots } from '../../../../../lib/supabase/client.server';
import { buildDemoTerrainDataContract, buildTerrainDataContract } from '../../../../../lib/terrain/engine';
import type { TerrainDataContractV2 } from '../../../../../lib/terrain/types';

const CACHE_CONTROL = 'public, max-age=15, s-maxage=45, stale-while-revalidate=120';
const IV_HISTORY_CACHE_TTL_MS = 15_000;

interface CachedIvHistoryPayload {
    readonly expiresAtMs: number;
    readonly body: Record<string, unknown>;
}

const ivHistoryResponseCache = new Map<string, CachedIvHistoryPayload>();
const ivHistoryInFlight = new Map<string, Promise<Record<string, unknown>>>();

function extractLatestUtcDayOpen(
    candles: readonly { time: number; open: number; close: number }[],
): number | undefined {
    if (candles.length === 0) return undefined;
    const last = candles[candles.length - 1];
    const lastMs = last.time > 1e11 ? last.time : last.time * 1000;
    const lastDt = new Date(lastMs);
    const targetKey = `${lastDt.getUTCFullYear()}-${lastDt.getUTCMonth()}-${lastDt.getUTCDate()}`;
    for (let i = candles.length - 1; i >= 0; i--) {
        const bar = candles[i];
        const ms = bar.time > 1e11 ? bar.time : bar.time * 1000;
        const dt = new Date(ms);
        const key = `${dt.getUTCFullYear()}-${dt.getUTCMonth()}-${dt.getUTCDate()}`;
        if (key !== targetKey) {
            const firstToday = candles[i + 1];
            return firstToday.open > 0 ? firstToday.open : firstToday.close;
        }
    }
    return candles[0].open > 0 ? candles[0].open : candles[0].close;
}

async function buildLiveOrFallbackContract(dteFilter: DeribitDteFilter, now: Date): Promise<TerrainDataContractV2> {
    try {
        const chain = await fetchDeribitOptionChain(now);
        const filtered = filterDeribitOptionsByDte(chain.options, dteFilter);
        return buildTerrainDataContract({
            options: filtered,
            spotPrice: chain.spotPrice,
            now,
            dataMode: 'LIVE',
        });
    } catch {
        return buildDemoTerrainDataContract(FALLBACK_SPOT_PRICE, now);
    }
}

export async function GET(request: NextRequest) {
    const now = new Date();
    const dteParam = normalizeLegacyDteQueryParam(request.nextUrl.searchParams.get('dte')) ?? 'ALL';
    if (!isDeribitDteFilter(dteParam)) {
        return NextResponse.json({ error: 'Unsupported DTE bucket filter' }, { status: 400 });
    }

    const rawLimit = Number(request.nextUrl.searchParams.get('limit') ?? '168');
    const limit = Number.isInteger(rawLimit) && rawLimit >= 1 && rawLimit <= 720 ? rawLimit : 168;
    const cacheKey = `${dteParam}:${limit}`;
    const nowMs = now.getTime();
    const cached = ivHistoryResponseCache.get(cacheKey);
    if (cached && cached.expiresAtMs > nowMs) {
        return NextResponse.json(cached.body, { headers: { 'Cache-Control': CACHE_CONTROL } });
    }

    let pending = ivHistoryInFlight.get(cacheKey);
    if (!pending) {
        pending = (async () => {
            const [{ rows: storedRows, source: storageSource }, liveContract, klines, dvolCandles, shared] =
                await Promise.all([
                    queryIvWallSnapshots(dteParam, limit),
                    buildLiveOrFallbackContract(dteParam, now),
                    fetchBinanceHistoryPage('1h', Math.min(240, limit + 24)).catch(() => null),
                    fetchDeribitDvolHistory(Math.min(720, Math.max(48, limit)), 3600, now.getTime()).catch(() => []),
                    recentWalls(+now, limit, dteParam),
                ]);

            const candles = klines?.candles ?? [];
            const todayUtcOpen = extractLatestUtcDayOpen(candles);
            const current = buildIvWallSnapshotFromContract(liveContract, dteParam, todayUtcOpen);

            const slot = (ms: number) => Math.floor(ms / 3_600_000);
            if (
                current.source === 'DERIBIT_LIVE' &&
                !storedRows.some((r) => slot(r.timestampMs) === slot(current.timestampMs))
            ) {
                await upsertIvWallSnapshots([current]);
            }

            const snapshots = [...storedRows, current]
                .filter((row) => row.source === 'DERIBIT_LIVE' && row.timestampMs <= +now)
                .sort((a, b) => a.timestampMs - b.timestampMs)
                .filter((row, i, all) => i === 0 || slot(row.timestampMs) !== slot(all[i - 1].timestampMs))
                .slice(-limit);
            // Deribit labels hourly DVOL by open time. Its close is only known one hour later.
            const dvolCorridor = buildHistoricalDvolCorridor(
                candles,
                dvolCandles.map((x) => ({ ...x, timestampMs: x.timestampMs + 3600000 })),
                dteParam,
            );
            const observations = [...snapshots, ...shared]
                .sort((a, b) => a.timestampMs - b.timestampMs)
                .filter((r, i, all) => !i || r.timestampMs !== all[i - 1].timestampMs);
            const wallShifts = detectObservedWallShifts(observations);
            const reactions = analyzeIvWallReactions(candles, observations, dvolCorridor);

            return {
                dteBucket: dteParam,
                current,
                snapshots,
                observedWalls: observations.map(({ timestampMs, callIvWall, putIvWall }) => ({
                    timestampMs,
                    callIvWall,
                    putIvWall,
                })),
                reactions,
                dvolCorridor,
                wallShifts,
                storageSource,
                fetchedAt: now.toISOString(),
            };
        })()
            .then((body) => {
                ivHistoryResponseCache.set(cacheKey, { expiresAtMs: Date.now() + IV_HISTORY_CACHE_TTL_MS, body });
                return body;
            })
            .finally(() => {
                ivHistoryInFlight.delete(cacheKey);
            });
        ivHistoryInFlight.set(cacheKey, pending);
    }

    const body = await pending;
    return NextResponse.json(body, { headers: { 'Cache-Control': CACHE_CONTROL } });
}
