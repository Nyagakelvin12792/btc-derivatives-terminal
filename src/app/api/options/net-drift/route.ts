import { NextRequest, NextResponse } from 'next/server';
import {
  FALLBACK_SPOT_PRICE,
  fetchDeribitOptionChain,
  fetchDeribitOptionTradeHistory,
} from '../../../../lib/deribit/client.server';
import {
  filterDeribitOptionsByDte,
  isDeribitDteFilter,
  normalizeLegacyDteQueryParam,
} from '../../../../lib/deribit/dte-filter';
import { buildIvWallSnapshotFromContract } from '../../../../lib/options/iv-walls';
import { computeNetDrift, filterDeribitOptionTradesByDte } from '../../../../lib/options/net-drift';
import {
  buildDemoTerrainDataContract,
  buildTerrainDataContract,
} from '../../../../lib/terrain/engine';

export const maxDuration = 30;

const CACHE_CONTROL = 'public, max-age=8, s-maxage=15, stale-while-revalidate=30';

export async function GET(request: NextRequest) {
  const now = new Date();
  const dteParam = normalizeLegacyDteQueryParam(request.nextUrl.searchParams.get('dte')) ?? 'ALL';
  if (!isDeribitDteFilter(dteParam)) {
    return NextResponse.json({ error: 'Unsupported DTE bucket filter' }, { status: 400 });
  }

  const range = request.nextUrl.searchParams.get('range') ?? 'today';
  if (range !== 'today' && range !== '24h') return NextResponse.json({ error: 'Unsupported history range' }, { status: 400 });
  const startMs = range === 'today' ? Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()) : now.getTime() - 86_400_000;
  const [history, chainResult] = await Promise.all([
    fetchDeribitOptionTradeHistory(startMs, now.getTime()).catch(() => null),
    fetchDeribitOptionChain(now).catch(() => null),
  ]);

  const rawTrades = history?.trades ?? [];
  let snapshot;
  let allowedExpiries: Set<string> | undefined;
  if (chainResult) {
    const filteredChain = filterDeribitOptionsByDte(chainResult.options, dteParam);
    allowedExpiries = new Set(
      filteredChain
        .map((opt) => String(opt.expiryStr ?? '').toUpperCase())
        .filter((s) => s.length > 0),
    );
    const contract = buildTerrainDataContract({
      options: filteredChain,
      spotPrice: chainResult.spotPrice,
      now,
      dataMode: 'LIVE',
    });
    snapshot = buildIvWallSnapshotFromContract(contract, dteParam);
  } else {
    const fallback = buildDemoTerrainDataContract(FALLBACK_SPOT_PRICE, now);
    snapshot = buildIvWallSnapshotFromContract(fallback, dteParam);
  }

  const trades = filterDeribitOptionTradesByDte(rawTrades, dteParam, now, allowedExpiries);

  const summary = computeNetDrift(
    trades,
    {
      spotPrice: chainResult ? snapshot.spotPrice : rawTrades.at(-1)?.indexPriceUsd ?? 0,
      callWall: snapshot.callIvWall,
      putWall: snapshot.putIvWall,
      gammaFlip: snapshot.gammaFlip,
      upper1Sigma: snapshot.upper1Sigma,
      lower1Sigma: snapshot.lower1Sigma,
    },
    dteParam,
    now.toISOString(),
    {
      tradesUnavailable: history === null || rawTrades.length === 0,
      unfilteredTradeCount: rawTrades.length,
      anchorEndMs: now.getTime(),
      bucketMs: 60_000,
    },
  );

  return NextResponse.json({ ...summary, requestedStartMs: startMs, requestedEndMs: now.getTime(), coveredFromMs: history?.coveredFromMs ?? null, historyComplete: Boolean(history?.complete && history.verified), historyRange: range, wallLevels: chainResult ? summary.wallLevels : [] }, {
    headers: { 'Cache-Control': CACHE_CONTROL },
  });
}
