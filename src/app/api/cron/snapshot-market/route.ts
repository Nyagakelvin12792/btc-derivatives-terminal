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
