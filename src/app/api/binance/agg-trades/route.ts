import { NextRequest, NextResponse } from 'next/server';
import { fetchBinanceHistoricalAggTrades } from '@/lib/binance/client.server';
import { normalizeMarketVenue } from '../../../../lib/binance/types';

export const preferredRegion = 'arn1';

export async function GET(request: NextRequest) {
    const startParam = request.nextUrl.searchParams.get('startTime');
    const endParam = request.nextUrl.searchParams.get('endTime');
    const venueParam = request.nextUrl.searchParams.get('venue');
    const limitParam = request.nextUrl.searchParams.get('limit') ?? '1000';
    const maxChunksParam = request.nextUrl.searchParams.get('maxChunks') ?? '3';

    const startTime = Number(startParam);
    const endTime = Number(endParam);
    const limit = Number(limitParam);
    const maxChunks = Number(maxChunksParam);

    if (
        !Number.isSafeInteger(startTime) ||
        !Number.isSafeInteger(endTime) ||
        startTime < 0 ||
        endTime <= startTime
    ) {
        return NextResponse.json(
            { error: 'startTime and endTime must be valid ordered millisecond timestamps' },
            { status: 400, headers: { 'Cache-Control': 'no-store' } },
        );
    }

    if (endTime - startTime > 3_600_000) {
        return NextResponse.json(
            { error: 'aggTrades replay chunk window is bounded to <= 60 minutes per request' },
            { status: 400, headers: { 'Cache-Control': 'no-store' } },
        );
    }

    const venue = normalizeMarketVenue(venueParam);
    if (venue === 'BINANCE_PERP' && startTime < Date.now() - 47 * 3_600_000) {
        return NextResponse.json(
            {
                dataMode: 'LIVE',
                venue,
                symbol: 'BTCUSDT',
                startTime,
                endTime,
                count: 0,
                trades: [],
                unavailableReason: 'Binance Futures REST aggTrades API is restricted to recent 48h window.',
            },
            { headers: { 'Cache-Control': 'public, max-age=300' } },
        );
    }

    const trades = await fetchBinanceHistoricalAggTrades({
        startTime,
        endTime,
        limit: Number.isInteger(limit) ? limit : 1_000,
        maxChunks: Number.isInteger(maxChunks) ? maxChunks : 3,
        venue,
    }).catch(() => null);

    if (trades === null) {
        return NextResponse.json(
            { error: 'Binance historical aggregate trades unavailable', dataMode: 'OFFLINE', timestamp: new Date().toISOString() },
            { status: 503, headers: { 'Cache-Control': 'no-store' } },
        );
    }

    return NextResponse.json(
        {
            dataMode: 'LIVE',
            venue,
            symbol: 'BTCUSDT',
            startTime,
            endTime,
            count: trades.length,
            trades,
        },
        { headers: { 'Cache-Control': 'public, max-age=30, s-maxage=120' } },
    );
}
