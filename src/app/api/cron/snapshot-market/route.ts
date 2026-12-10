import { NextRequest, NextResponse } from 'next/server';
import { fetchDeribitOptionChain } from '../../../../lib/deribit/client.server';
import { filterDeribitOptionsByDte, type DeribitDteFilter } from '../../../../lib/deribit/dte-filter';
import { fetchLiveMacroSvafSnapshot } from '../../../../lib/macro/fetchers.server';
import { buildIvWallSnapshotFromContract } from '../../../../lib/options/iv-walls';
import { upsertIvWallSnapshots, upsertMacroObservations } from '../../../../lib/supabase/client.server';
import { buildTerrainDataContract } from '../../../../lib/terrain/engine';

const SNAPSHOT_DTE_BUCKETS: readonly DeribitDteFilter[] = ['0D', 'ALL', '7D', '14D', '30D'];

export async function GET(request: NextRequest) {
    const cronSecret = process.env.CRON_SECRET;
    const capture = process.env.BTC_CHAIN_CAPTURE === '1';
    if (capture && !cronSecret) return NextResponse.json({error:'Missing cron authentication'}, {status:503});
    if (cronSecret) {
        const authHeader = request.headers.get('authorization');
        if (authHeader !== `Bearer ${cronSecret}`) {
            return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
        }
    }

    const now = new Date();
    try {
        const [chain, macro] = await Promise.all([
            fetchDeribitOptionChain(now),
            fetchLiveMacroSvafSnapshot(true).catch(() => null),
        ]);

        const snapshots = SNAPSHOT_DTE_BUCKETS.map((bucket) => {
            const filtered = filterDeribitOptionsByDte(chain.options, bucket);
            const contract = buildTerrainDataContract({
                options: filtered,
                spotPrice: chain.spotPrice,
                now,
                dataMode: 'LIVE',
            });
            return buildIvWallSnapshotFromContract(contract, bucket);
        });

        if (capture) {
            const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
            const url = process.env.NEXT_PUBLIC_SUPABASE_URL ?? process.env.SUPABASE_URL;
            if (!key || !url || !chain.options.length) throw Error('Missing archive configuration or empty chain');
            const saved = await fetch(url.replace(/\/+$/, '')+'/rest/v1/btc_chain_history', {
                method:'POST', signal:AbortSignal.timeout(8000),
                headers:{apikey:key,Authorization:'Bearer '+key,'Content-Type':'application/json',Prefer:'resolution=ignore-duplicates'},
                body:JSON.stringify({slot:new Date(Math.floor(+now/60000)*60000).toISOString(),
                    received_at:new Date().toISOString(),spot:chain.spotPrice,contracts:chain.options,walls:snapshots}),
            });
            if (!saved.ok) throw Error('Archive write failed '+saved.status);
        }
        const ivResult = await upsertIvWallSnapshots(snapshots);

        let macroStored = 0;
        if (macro) {
            const macroRows = macro.views
                .filter((v) => v.usable && v.latest)
                .map((v) => ({
                    metricId: v.definition.id,
                    asOf: v.latest!.asOf.slice(0, 10),
                    value: v.latest!.value,
                    rawValue: v.latest!.raw,
                    unit: v.definition.unit,
                    provider: v.latest!.provider,
                    status: v.status,
                    metadata: v.latest!.metadata,
                }));
            const macroRes = await upsertMacroObservations(macroRows);
            macroStored = macroRes.written;
        }

        return NextResponse.json({
            ok: true,
            archiveEnabled: capture,
            capturedAt: now.toISOString(),
            spotPrice: chain.spotPrice,
            bucketsRecorded: snapshots.map((s) => ({
                dteBucket: s.dteBucket,
                atmIvPct: s.atmIvPct,
                callIvWall: s.callIvWall,
                putIvWall: s.putIvWall,
            })),
            macroOverall: macro?.handoff.overall ?? null,
            macroStored,
            storage: ivResult.backend,
        });
    } catch (error) {
        return NextResponse.json(
            {
                ok: false,
                error: error instanceof Error ? error.message : 'Cron snapshot failed',
                capturedAt: now.toISOString(),
            },
            { status: 500 },
        );
    }
}
