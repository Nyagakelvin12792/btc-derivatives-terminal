import { NextRequest, NextResponse } from 'next/server';
import { fetchLiveMacroSvafSnapshot } from '../../../../lib/macro/fetchers.server';

const CACHE_CONTROL = 'public, max-age=60, s-maxage=300, stale-while-revalidate=600';

export async function GET(request: NextRequest) {
    const forceRefresh = request.nextUrl.searchParams.get('refresh') === '1';
    try {
        const payload = await fetchLiveMacroSvafSnapshot(forceRefresh);
        return NextResponse.json(
            {
                snapshot: payload.views,
                assessment: payload.handoff,
                healthCounts: payload.healthCounts,
                blackout: payload.handoff.layer0.blackout,
                fetchedAt: payload.fetchedAt,
                cached: payload.cached,
                sourceErrors: payload.sourceErrors,
            },
            {
                headers: {
                    'Cache-Control': forceRefresh ? 'no-store' : CACHE_CONTROL,
                },
            },
        );
    } catch (error) {
        return NextResponse.json(
            {
                error: error instanceof Error ? error.message : 'Failed to fetch macro SVAF snapshot',
                fetchedAt: new Date().toISOString(),
            },
            { status: 500 },
        );
    }
}
