import { NextRequest, NextResponse } from 'next/server';
import { FALLBACK_SPOT_PRICE, fetchDeribitOptionChain } from '@/lib/deribit/client.server';
import {
    filterDeribitOptionsByDte,
    filterDeribitOptionsByExactExpiry,
    isDeribitDteFilter,
    normalizeLegacyDteQueryParam,
} from '@/lib/deribit/dte-filter';
import { buildDemoTerrainDataContract, buildTerrainDataContract } from '@/lib/terrain/engine';

const DERIBIT_RESPONSE_CACHE_CONTROL = 'public, max-age=5, s-maxage=15, stale-while-revalidate=30';

export async function GET(request: NextRequest) {
    const now = new Date();
    const mode = request.nextUrl.searchParams.get('mode');
    const strictLive = request.nextUrl.searchParams.get('strict') === '1';
    const rawDteParam = request.nextUrl.searchParams.get('dte');
    const dteParam = normalizeLegacyDteQueryParam(rawDteParam) ?? 'ALL';
    const expiryParam = request.nextUrl.searchParams.get('expiry');

    if (!isDeribitDteFilter(dteParam)) {
        return NextResponse.json({ error: 'Unsupported DTE filter' }, { status: 400, headers: { 'Cache-Control': 'no-store' } });
    }

    if (mode === 'demo') {
        return NextResponse.json(buildDemoTerrainDataContract(FALLBACK_SPOT_PRICE, now), {
            headers: { 'Cache-Control': 'no-store' },
        });
    }

    try {
        const chain = await fetchDeribitOptionChain(now);
        const dteFiltered = filterDeribitOptionsByDte(chain.options, dteParam);
        const filteredOptions = expiryParam
            ? filterDeribitOptionsByExactExpiry(dteFiltered, expiryParam)
            : dteFiltered;

        return NextResponse.json(
            buildTerrainDataContract({
                options: filteredOptions,
                spotPrice: chain.spotPrice,
                now,
                dataMode: 'LIVE',
            }),
            {
                headers: {
                    'Cache-Control': expiryParam||dteParam!=='ALL'?'no-store':DERIBIT_RESPONSE_CACHE_CONTROL,
                },
            }
        );
    } catch (err: unknown) {
        console.error('Error fetching Deribit data:', err);
        if (strictLive) {
            return NextResponse.json(
                {
                    error: 'Deribit upstream unavailable in strict LIVE mode',
                    dataMode: 'DEGRADED',
                },
                {
                    status: 503,
                    headers: { 'Cache-Control': 'no-store' },
                }
            );
        }
        return NextResponse.json(buildDemoTerrainDataContract(FALLBACK_SPOT_PRICE, now), {
            headers: {
                'Cache-Control': 'no-store',
            },
        });
    }
}
