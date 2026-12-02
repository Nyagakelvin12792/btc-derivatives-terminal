import { NextRequest, NextResponse } from 'next/server';
import { fetchBinanceHistoryPage } from '@/lib/binance/client.server';
import { normalizeMarketVenue, type BinanceInterval } from '../../../../lib/binance/types';

export const preferredRegion = 'arn1';

const ALLOWED_INTERVALS = new Set<BinanceInterval>(['1m', '5m', '15m', '1h', '4h', '1d']);
const HISTORICAL_CACHE_CONTROL = 'public, max-age=10, s-maxage=60, stale-while-revalidate=300';
const LIVE_HEAD_CACHE_CONTROL = 'public, max-age=1, s-maxage=2, stale-while-revalidate=4';

export async function GET(request: NextRequest) {
    const intervalParam = request.nextUrl.searchParams.get('interval') ?? '1h';
    const limitParam = request.nextUrl.searchParams.get('limit') ?? '1000';
    const startTimeParam = request.nextUrl.searchParams.get('startTime');
    const endTimeParam = request.nextUrl.searchParams.get('endTime');
    const venueParam = request.nextUrl.searchParams.get('venue');
    if (!ALLOWED_INTERVALS.has(intervalParam as BinanceInterval)) {
        return NextResponse.json({ error: 'Unsupported Binance interval' }, { status: 400, headers: { 'Cache-Control': 'no-store' } });
    }

    const limit = Number(limitParam);
    if (!Number.isInteger(limit) || limit < 1 || limit > 1_000) {
        return NextResponse.json({ error: 'Limit must be an integer between 1 and 1000' }, { status: 400, headers: { 'Cache-Control': 'no-store' } });
    }
    const startTime = startTimeParam === null ? undefined : Number(startTimeParam);
    if (startTime !== undefined && (!Number.isSafeInteger(startTime) || startTime < 0)) {
        return NextResponse.json({ error: 'startTime must be a non-negative millisecond timestamp' }, { status: 400, headers: { 'Cache-Control': 'no-store' } });
    }
    const endTime = endTimeParam === null ? undefined : Number(endTimeParam);
    if (endTime !== undefined && (!Number.isSafeInteger(endTime) || endTime < 0)) {
        return NextResponse.json({ error: 'endTime must be a non-negative millisecond timestamp' }, { status: 400, headers: { 'Cache-Control': 'no-store' } });
    }

    const runFetch = () =>
        venueParam !== null || startTime !== undefined
            ? fetchBinanceHistoryPage(
                  intervalParam as BinanceInterval,
                  limit,
                  endTime,
                  new Date(),
                  venueParam !== null ? normalizeMarketVenue(venueParam) : undefined,
                  startTime,
              )
            : fetchBinanceHistoryPage(intervalParam as BinanceInterval, limit, endTime);

    let page = await runFetch().catch(() => null);
    if (page === null) {
        await new Promise((resolve) => setTimeout(resolve, 300));
        page = await runFetch().catch(() => null);
    }
    if (page === null) {
        console.error('Binance history request failed');
        return NextResponse.json(
            { error: 'Binance historical candles are temporarily unavailable', dataMode: 'OFFLINE', timestamp: new Date().toISOString() },
            { status: 503, headers: { 'Cache-Control': 'no-store' } },
        );
    }
    const cacheControl = endTime === undefined ? LIVE_HEAD_CACHE_CONTROL : HISTORICAL_CACHE_CONTROL;
    return NextResponse.json(page, { headers: { 'Cache-Control': cacheControl } });
}
