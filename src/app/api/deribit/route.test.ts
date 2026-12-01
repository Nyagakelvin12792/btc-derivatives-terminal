import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import type { NormalizedDeribitChain } from '@/lib/deribit/types';

vi.mock('@/lib/deribit/client.server', () => ({
    FALLBACK_SPOT_PRICE: 69000,
    fetchDeribitOptionChain: vi.fn(),
}));

vi.mock('@/lib/deribit/dte-filter', () => ({
    normalizeLegacyDteQueryParam: (value: string | null) => {
        if (!value) return null;
        const upper = value.trim().toUpperCase();
        return upper === '0-2D' ? '0D' : upper;
    },
    isDeribitDteFilter: (value: string | null) => {
        if (!value) return false;
        if (value === 'ALL') return true;
        const match = /^(\d+)D$/.exec(value);
        if (!match) return false;
        const n = Number.parseInt(match[1], 10);
        return n >= 0 && n <= 30;
    },
    filterDeribitOptionsByExactExpiry: (options: NormalizedDeribitChain['options'], exactExpiry?: string | null) => {
        if (exactExpiry && exactExpiry !== 'ALL') {
            return options.filter((option) => option.expiryStr === exactExpiry);
        }
        return options;
    },
    filterDeribitOptionsByDte: (options: NormalizedDeribitChain['options'], filter: string) => {
        if (filter === 'ALL') return options;
        const match = /^(\d+)D$/.exec(filter);
        const day = match ? Number.parseInt(match[1], 10) : Number.POSITIVE_INFINITY;
        if (day === 0) return options.filter((option) => option.dte <= 1);
        return options.filter((option) => option.dte <= day);
    },
}));

vi.mock('@/lib/terrain/engine', () => ({
    buildTerrainDataContract: vi.fn((params: { dataMode: string }) => ({
        schemaVersion: 2,
        dataMode: params.dataMode,
        assumptionModel: 'OI_SIGN_PROXY_V1',
        surfaceGrid: [],
    })),
    buildDemoTerrainDataContract: vi.fn(() => ({
        schemaVersion: 2,
        dataMode: 'DEMO',
        assumptionModel: 'OI_SIGN_PROXY_V1',
        surfaceGrid: [],
    })),
}));

const { fetchDeribitOptionChain } = await import('@/lib/deribit/client.server');
const { buildDemoTerrainDataContract, buildTerrainDataContract } = await import('@/lib/terrain/engine');
const { GET } = await import('./route');

const mockedFetchDeribitOptionChain = vi.mocked(fetchDeribitOptionChain);
const mockedBuildTerrainDataContract = vi.mocked(buildTerrainDataContract);
const mockedBuildDemoTerrainDataContract = vi.mocked(buildDemoTerrainDataContract);
const responseTime = new Date(Date.UTC(2026, 7, 20, 8, 0, 0));

describe('/api/deribit route', () => {
    beforeEach(() => {
        vi.useFakeTimers();
        vi.setSystemTime(responseTime);
        mockedFetchDeribitOptionChain.mockReset();
        mockedBuildTerrainDataContract.mockClear();
        mockedBuildDemoTerrainDataContract.mockClear();
    });

    afterEach(() => {
        vi.useRealTimers();
        vi.restoreAllMocks();
    });

    it('returns LIVE Terrain Data Contract V2 with cache headers', async () => {
        mockedFetchDeribitOptionChain.mockResolvedValue({
            spotPrice: 68000,
            options: [],
        } as unknown as NormalizedDeribitChain);

        const response = await GET(new NextRequest('http://localhost/api/deribit'));
        const body = await response.json();

        expect(response.headers.get('cache-control')).toBe(
            'public, max-age=5, s-maxage=15, stale-while-revalidate=30'
        );
        expect(mockedFetchDeribitOptionChain).toHaveBeenCalledWith(responseTime);
        expect(mockedBuildTerrainDataContract).toHaveBeenCalledWith({
            options: [],
            spotPrice: 68000,
            now: responseTime,
            dataMode: 'LIVE',
        });
        expect(body).toEqual({
            schemaVersion: 2,
            dataMode: 'LIVE',
            assumptionModel: 'OI_SIGN_PROXY_V1',
            surfaceGrid: [],
        });
    });

    it('filters the live chain by the requested DTE horizon including strict 0D and legacy 0-2D alias', async () => {
        const near0d = { dte: 0.4, expiryStr: '2DEC26' } as unknown as NormalizedDeribitChain['options'][number];
        const mid2d = { dte: 2.0, expiryStr: '4DEC26' } as unknown as NormalizedDeribitChain['options'][number];
        const far = { dte: 21, expiryStr: '25DEC26' } as unknown as NormalizedDeribitChain['options'][number];
        mockedFetchDeribitOptionChain.mockResolvedValue({ spotPrice: 68000, options: [near0d, mid2d, far] } as unknown as NormalizedDeribitChain);

        const res0d = await GET(new NextRequest('http://localhost/api/deribit?dte=0D'));
        expect(res0d.status).toBe(200);
        expect(mockedBuildTerrainDataContract).toHaveBeenCalledWith(expect.objectContaining({ options: [near0d] }));

        const resLegacy = await GET(new NextRequest('http://localhost/api/deribit?dte=0-2D'));
        expect(resLegacy.status).toBe(200);

        const res7d = await GET(new NextRequest('http://localhost/api/deribit?dte=7D'));
        expect(res7d.status).toBe(200);
        expect(mockedBuildTerrainDataContract).toHaveBeenLastCalledWith(expect.objectContaining({ options: [near0d, mid2d] }));
    });

    it('serves explicit demo mode without contacting Deribit', async () => {
        const response = await GET(new NextRequest('http://localhost/api/deribit?mode=demo&dte=ALL'));

        expect(response.status).toBe(200);
        expect(mockedFetchDeribitOptionChain).not.toHaveBeenCalled();
        expect(mockedBuildDemoTerrainDataContract).toHaveBeenCalledWith(69000, responseTime);
    });

    it('rejects unsupported DTE filters', async () => {
        const response = await GET(new NextRequest('http://localhost/api/deribit?dte=90D'));
        expect(response.status).toBe(400);
        expect(mockedFetchDeribitOptionChain).not.toHaveBeenCalled();
    });

    it('returns explicit DEMO fallback with no-store headers when upstream fails', async () => {
        mockedFetchDeribitOptionChain.mockRejectedValue(new Error('upstream unavailable'));
        const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined);

        const response = await GET(new NextRequest('http://localhost/api/deribit'));
        const body = await response.json();

        expect(response.headers.get('cache-control')).toBe('no-store');
        expect(mockedBuildDemoTerrainDataContract).toHaveBeenCalledWith(69000, responseTime);
        expect(consoleError).toHaveBeenCalledOnce();
        expect(body).toEqual({
            schemaVersion: 2,
            dataMode: 'DEMO',
            assumptionModel: 'OI_SIGN_PROXY_V1',
            surfaceGrid: [],
        });
    });
});
