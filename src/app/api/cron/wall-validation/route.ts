import { fetchBinanceDepthSnapshot, fetchBinanceHistoricalAggTrades, fetchBinanceHistoryPage } from '../../../../lib/binance/client.server';
import { fetchDeribitOptionChain, fetchDeribitOptionTradeHistory } from '../../../../lib/deribit/client.server';
import { cloudDte, collectMinute, type Claim, type CloudReport } from '../../../../lib/options/cloud-walls';
import { activeRetest } from '../../../../lib/options/wall-validation';
import { wallFlows } from '../../../../lib/options/major-walls';
import { optionsLab } from '../../../../lib/options/options-lab';
import { minute } from '../../../../lib/options/wall-confluence';
import { wallRpc } from '../../../../lib/supabase/client.server';
import { calculateContractExposure } from '../../../../lib/terrain/engine';

export const maxDuration = 35;

export async function GET(request: Request) {
    const before = new URL(request.url).searchParams.get('before');
    if (before !== null && !/^\d{13}$/.test(before)) return new Response(null, { status: 400 });
    try {
        const report = await wallRpc<CloudReport>('wall_report_v1', { before_ms: before ? Number(before) : null });
        if (report?.scope === cloudDte && report.last && Array.isArray(report.events)) {
            return Response.json(report, { headers: { 'Cache-Control': 'public, max-age=10, s-maxage=30' } });
        }
    } catch { /* Never substitute local or synthetic observations. */ }
    return Response.json({ error: 'No cloud report' }, { status: 503 });
}

export async function POST(request: Request) {
    const token = /^Bearer ([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})$/.exec(
        request.headers.get('authorization') ?? '',
    )?.[1];
    if (!token) return new Response(null, { status: 401 });
    try {
        const claim = await wallRpc<Claim | null>('wall_claim_v1', { token });
        if (!claim) return new Response(null, { status: 403 });
        const { slot, state } = claim;
        const now = new Date();
        if (Math.floor(+now / minute) * minute !== slot) return new Response(null, { status: 409 });
        const start = slot - 15 * minute;
        const [chain, page, history] = await Promise.all([
            fetchDeribitOptionChain(now),
            fetchBinanceHistoryPage('1m', 180, slot - 1, now, 'BINANCE_PERP'),
            fetchDeribitOptionTradeHistory(start, slot - 1).catch(() => null),
        ]);
        if (page.dataMode !== 'LIVE' || page.source !== 'BINANCE_PERP' ||
            page.interval !== '1m' || page.symbol !== 'BTCUSDT') throw Error('Unexpected venue');
        // The chart can fall back to a later expiry. The research sample must never widen.
        const front = Math.min(...chain.options.map(o => +o.expiryDate).filter(t => t > +now && t <= +now + 86400000));
        if (!Number.isFinite(front)) throw Error('No 0DTE contracts');
        const options = chain.options.filter(o => +o.expiryDate === front);
        const lab = optionsLab(options.map(o => calculateContractExposure(o, chain.spotPrice)), chain.spotPrice, +now);
        const expiries = new Set(lab.terms.map(t => t.expiry.toUpperCase()));
        const flows = history?.verified && !history.conflicts && !history.rejected &&
            history.coveredFromMs != null && history.coveredFromMs <= start
            ? wallFlows(history.trades, expiries, slot).rows : null;

        // Only request aggressor prints for a previously forecast wall intersected
        // by a closed bar. localVolume checks sequence and brackets before use.
        const touches = (state.queue ?? []).filter(f => f.forMinute + minute <= slot && page.candles.some(
            b => b.time * 1000 === f.forMinute && b.high >= f.strike * .999 && b.low <= f.strike * 1.001,
        ));
        const minutes = touches.map(f => f.forMinute);
        const latest = page.candles.find(b => b.time * 1000 === slot - minute);
        if (claim.events.some(e => activeRetest(e, state, slot, latest))) minutes.push(slot - minute);
        const nearWall = (state.monitored ?? []).some(w => w.expiry === front && latest &&
            Math.abs(latest.close / w.strike - 1) <= .003);
        const [depth, trades] = await Promise.all([
            nearWall || minutes.length ? fetchBinanceDepthSnapshot(1000, new Date(), 'BINANCE_PERP')
                .catch(() => undefined) : undefined,
            minutes.length ? fetchBinanceHistoricalAggTrades({
                startTime: Math.min(...minutes) - 3000,
                endTime: Math.max(...minutes) + minute + 3000,
                venue: 'BINANCE_PERP', maxChunks: 4,
            }).catch(() => []) : [],
        ]);
        const payload = collectMinute(claim, lab, page.candles, flows, trades, Date.now(), depth);
        const saved = await wallRpc<boolean>('wall_commit_v1', { token, payload });
        return new Response(null, { status: saved ? 204 : 409 });
    } catch {
        return Response.json({ error: 'Wall minute unavailable' }, { status: 503 });
    }
}
