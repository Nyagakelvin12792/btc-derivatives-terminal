import { wallFlows } from '../../../../lib/options/major-walls';
import { strikeFlows } from '../../../../lib/options/wall-confluence';
import { NextRequest, NextResponse } from 'next/server';
import { fetchDeribitOptionChain, fetchDeribitOptionTradeHistory } from '../../../../lib/deribit/client.server';
import {
    filterDeribitOptionsByDte,
    filterDeribitOptionsByExactExpiry,
    isDeribitDteFilter,
    normalizeLegacyDteQueryParam,
} from '../../../../lib/deribit/dte-filter';
import { buildIvWallSnapshotFromContract } from '../../../../lib/options/iv-walls';
import { reconcile, computeNetDrift, filterDeribitOptionTradesByDte } from '../../../../lib/options/net-drift';
import { buildTerrainDataContract } from '../../../../lib/terrain/engine';

export const maxDuration = 30;

const CACHE_CONTROL = 'public, max-age=8, s-maxage=15, stale-while-revalidate=30';

export async function GET(request: NextRequest) {
    const now = new Date();
    const dteParam = normalizeLegacyDteQueryParam(request.nextUrl.searchParams.get('dte')) ?? 'ALL';
    if (!isDeribitDteFilter(dteParam)) {
        return NextResponse.json({ error: 'Unsupported DTE bucket filter' }, { status: 400 });
    }

    const range = request.nextUrl.searchParams.get('range') ?? 'today';
    if (range !== 'today' && range !== '24h')
        return NextResponse.json({ error: 'Unsupported history range' }, { status: 400 });
    const startMs =
        range === 'today'
            ? Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate())
            : now.getTime() - 86_400_000;
    const [history, chainResult] = await Promise.all([
        fetchDeribitOptionTradeHistory(startMs, now.getTime()).catch(() => null),
        fetchDeribitOptionChain(now).catch(() => null),
    ]);

    const requested = request.nextUrl.searchParams.get('expiry')?.trim() || null;
    const exactExpiry = isDeribitDteFilter(requested) ? null : requested;
    if (!chainResult && (exactExpiry || dteParam !== 'ALL'))
        return NextResponse.json({ error: 'Expiry chain unavailable' }, { status: 503 });
    const rawTrades = history?.trades ?? [];
    let snapshot;
    let allowedExpiries: Set<string> | undefined;
    if (chainResult) {
        const filteredChain = filterDeribitOptionsByExactExpiry(
            filterDeribitOptionsByDte(chainResult.options, dteParam),
            exactExpiry,
        );
        allowedExpiries = new Set(
            filteredChain.map((opt) => String(opt.expiryStr ?? '').toUpperCase()).filter((s) => s.length > 0),
        );
        const contract = buildTerrainDataContract({
            options: filteredChain,
            spotPrice: chainResult.spotPrice,
            now,
            dataMode: 'LIVE',
        });
        snapshot = buildIvWallSnapshotFromContract(contract, dteParam);
    } else {
        snapshot = {
            spotPrice: rawTrades.at(-1)?.indexPriceUsd ?? 0,
            callIvWall: 0,
            putIvWall: 0,
            gammaFlip: 0,
            upper1Sigma: 0,
            lower1Sigma: 0,
        };
    }

    const trades = exactExpiry
        ? rawTrades.filter((t) => allowedExpiries?.has(t.expiryStr.toUpperCase()))
        : filterDeribitOptionTradesByDte(rawTrades, dteParam, now, allowedExpiries);

    const summary = computeNetDrift(
        trades,
        {
            spotPrice: chainResult ? snapshot.spotPrice : (rawTrades.at(-1)?.indexPriceUsd ?? 0),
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

    const audit = {
        ...reconcile(trades, summary),
        duplicates: history?.duplicates ?? 0,
        conflicts: history?.conflicts ?? 0,
        rejected: history?.rejected ?? 0,
        verified: history?.verified ?? false,
    };
    if (!audit.matched || audit.conflicts)
        return NextResponse.json({ error: 'Options tape reconciliation failed' }, { status: 503 });
    const cutoff = Math.floor(now.getTime() / 60000) * 60000;
    return NextResponse.json(
        {
            ...summary,
            wallFlows15m: audit.verified && !audit.rejected && history?.coveredFromMs != null &&
                history.coveredFromMs <= cutoff - 900000 && allowedExpiries?.size
                ? wallFlows(trades, allowedExpiries, cutoff) : null,
            strikeFlows15m: audit.verified && !audit.rejected && history?.coveredFromMs != null &&
                history.coveredFromMs <= now.getTime() - 900000 && allowedExpiries?.size && rawTrades.length
                ? strikeFlows(trades, allowedExpiries, now.getTime()) : null,
            exactExpiry,
            audit,
            requestedStartMs: startMs,
            requestedEndMs: now.getTime(),
            coveredFromMs: history?.coveredFromMs ?? null,
            historyComplete: Boolean(history?.complete && history.verified),
            historyRange: range,
            wallLevels: chainResult && allowedExpiries?.size ? summary.wallLevels : [],
        },
        {
            headers: { 'Cache-Control': exactExpiry||dteParam!=='ALL'?'no-store':CACHE_CONTROL },
        },
    );
}
