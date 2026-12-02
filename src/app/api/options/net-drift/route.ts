import { NextRequest, NextResponse } from 'next/server';
import {
  FALLBACK_SPOT_PRICE,
  fetchDeribitOptionChain,
  fetchDeribitOptionTrades,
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

const CACHE_CONTROL = 'public, max-age=8, s-maxage=15, stale-while-revalidate=30';

export async function GET(request: NextRequest) {
  const now = new Date();
  const dteParam = normalizeLegacyDteQueryParam(request.nextUrl.searchParams.get('dte')) ?? 'ALL';
  if (!isDeribitDteFilter(dteParam)) {
    return NextResponse.json({ error: 'Unsupported DTE bucket filter' }, { status: 400 });
  }

  const rawCount = Number(request.nextUrl.searchParams.get('count') ?? '2500');
  const count = Number.isInteger(rawCount) && rawCount >= 20 && rawCount <= 3000 ? rawCount : 2500;

  let tradesFetchFailed = false;
  const [rawTrades, chainResult] = await Promise.all([
    fetchDeribitOptionTrades(count, now.getTime()).catch(() => {
      tradesFetchFailed = true;
      return [];
    }),
    fetchDeribitOptionChain(now).catch(() => null),
  ]);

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
      spotPrice: snapshot.spotPrice,
      callWall: snapshot.callIvWall,
      putWall: snapshot.putIvWall,
      gammaFlip: snapshot.gammaFlip,
      upper1Sigma: snapshot.upper1Sigma,
      lower1Sigma: snapshot.lower1Sigma,
    },
    dteParam,
    now.toISOString(),
    {
      tradesUnavailable: tradesFetchFailed || rawTrades.length === 0,
      unfilteredTradeCount: rawTrades.length,
    },
  );

  return NextResponse.json(summary, {
    headers: { 'Cache-Control': CACHE_CONTROL },
  });
}
