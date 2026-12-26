import type { IvWallSnapshotV1 } from '../options/iv-walls';

const DEFAULT_SUPABASE_URL = 'https://tyqecjhsjjnhtghdgzeo.supabase.co';
const DEFAULT_SUPABASE_PUBLISHABLE_KEY = 'sb_publishable_o9pfKZOPDbOYoJfQ_xr7PA_9d-WPoUy';
const REQUEST_TIMEOUT_MS = 6_000;
const MEMORY_RING_LIMIT = 500;

export interface MacroObservationRow {
    metricId: string;
    asOf: string;
    value: number;
    rawValue: number | null;
    unit: string;
    provider: string;
    status: string;
    metadata?: Record<string, unknown>;
}

export interface JevLedgerEventRow {
    kind: 'DECISION' | 'PAPER_TRADE' | 'SNAPSHOT';
    strategyId: string;
    regime: string | null;
    verdict: string | null;
    confidence: number | null;
    spotPrice: number | null;
    payload: Record<string, unknown>;
}

interface SupabaseIvWallDbRow {
    captured_at: string;
    dte_bucket: string;
    spot_price: number;
    atm_iv: number;
    call_iv_wall: number;
    put_iv_wall: number;
    expected_move_1sd_up: number;
    expected_move_1sd_down: number;
    expected_move_2sd_up: number;
    expected_move_2sd_down: number;
    skew_25d: number | null;
    term_structure_slope: number | null;
    net_gex_usd: number | null;
    gamma_flip: number | null;
    max_pain: number | null;
    call_wall_gex: number | null;
    put_wall_gex: number | null;
    regime: string | null;
    source: string | null;
}

const memoryIvSnapshots = new Map<string, IvWallSnapshotV1[]>();
const memoryMacroRows: MacroObservationRow[] = [];
const memoryJevEvents: JevLedgerEventRow[] = [];

function getSupabaseConfig() {
    const url = (process.env.NEXT_PUBLIC_SUPABASE_URL ?? process.env.SUPABASE_URL ?? DEFAULT_SUPABASE_URL).replace(/\/+$/, '');
    const anonKey =
        process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ??
        process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ??
        DEFAULT_SUPABASE_PUBLISHABLE_KEY;
    const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY ?? null;
    return { url, anonKey, serviceRoleKey };
}

function abortAfter(ms = REQUEST_TIMEOUT_MS): AbortSignal | undefined {
    const asAny = AbortSignal as typeof AbortSignal & { timeout?: (duration: number) => AbortSignal };
    return asAny.timeout?.(ms);
}

function mapDbRowToSnapshot(row: SupabaseIvWallDbRow): IvWallSnapshotV1 {
    const spot = Number(row.spot_price);
    const em1 = Math.max(0, Number(row.expected_move_1sd_up) - spot);
    const em2 = Math.max(em1 * 2, Number(row.expected_move_2sd_up) - spot);
    const ts = Date.parse(row.captured_at);
    const src = row.source === 'DEMO' || row.source === 'DEGRADED' ? row.source : 'DERIBIT_LIVE';
    return {
        timestampMs: Number.isFinite(ts) ? ts : Date.now(),
        dteBucket: row.dte_bucket,
        spotPrice: spot,
        forwardPrice: spot,
        atmIvPct: Number(row.atm_iv),
        callIvWall: Number(row.call_iv_wall),
        putIvWall: Number(row.put_iv_wall),
        gammaFlip: Number(row.gamma_flip ?? spot),
        expectedMove1SigmaUsd: Number(em1.toFixed(2)),
        expectedMove2SigmaUsd: Number(em2.toFixed(2)),
        upper1Sigma: Number(row.expected_move_1sd_up),
        lower1Sigma: Number(row.expected_move_1sd_down),
        upper2Sigma: Number(row.expected_move_2sd_up),
        lower2Sigma: Number(row.expected_move_2sd_down),
        netGex: Number(row.net_gex_usd ?? 0),
        netVanna: 0,
        netCharm: 0,
        skew25dPct: Number(row.skew_25d ?? 0),
        termStructurePct: Number(row.term_structure_slope ?? 0),
        maxPain: Number(row.max_pain ?? spot),
        totalOiBtc: 0,
        callWallOiBtc: Number(row.call_wall_gex ?? 0),
        putWallOiBtc: Number(row.put_wall_gex ?? 0),
        source: src,
    };
}

function recordMemoryIvSnapshots(snapshots: readonly IvWallSnapshotV1[]): void {
    for (const snap of snapshots) {
        const list = memoryIvSnapshots.get(snap.dteBucket) ?? [];
        const hourKey = Math.floor(snap.timestampMs / 3_600_000);
        const existingIndex = list.findIndex((item) => Math.floor(item.timestampMs / 3_600_000) === hourKey);
        if (existingIndex >= 0) {
            if (snap.timestampMs < list[existingIndex].timestampMs) list[existingIndex] = snap;
        } else {
            list.push(snap);
            list.sort((a, b) => a.timestampMs - b.timestampMs);
            if (list.length > MEMORY_RING_LIMIT) {
                list.splice(0, list.length - MEMORY_RING_LIMIT);
            }
        }
        memoryIvSnapshots.set(snap.dteBucket, list);
    }
}

export async function queryIvWallSnapshots(
    dteBucket: string,
    limit = 168,
): Promise<{ rows: IvWallSnapshotV1[]; source: 'SUPABASE' | 'MEMORY' }> {
    const safeLimit = Math.max(1, Math.min(720, Math.floor(limit)));
    const memRows = [...(memoryIvSnapshots.get(dteBucket) ?? [])];
    const { url, anonKey } = getSupabaseConfig();

    try {
        const query = new URLSearchParams({
            select: '*',
            dte_bucket: `eq.${dteBucket}`,
            order: 'captured_at.desc',
            limit: String(safeLimit),
        });
        const response = await fetch(`${url}/rest/v1/iv_wall_snapshots?${query}`, {
            headers: {
                apikey: anonKey,
                authorization: `Bearer ${anonKey}`,
                accept: 'application/json',
            },
            next: { revalidate: 30 },
            signal: abortAfter(),
        });

        if (response.ok) {
            const payload = (await response.json()) as unknown;
            if (Array.isArray(payload)) {
                const dbRows = (payload as SupabaseIvWallDbRow[]).map(mapDbRowToSnapshot);
                const mergedByHour = new Map<number, IvWallSnapshotV1>();
                for (const r of dbRows) mergedByHour.set(Math.floor(r.timestampMs / 3_600_000), r);
                for (const r of memRows) {
                    const slot = Math.floor(r.timestampMs / 3_600_000);
                    if ((mergedByHour.get(slot)?.timestampMs ?? Infinity) > r.timestampMs) mergedByHour.set(slot,r);
                }
                const sorted = [...mergedByHour.values()]
                    .sort((a, b) => a.timestampMs - b.timestampMs)
                    .slice(-safeLimit);
                return { rows: sorted, source: dbRows.length > 0 ? 'SUPABASE' : 'MEMORY' };
            }
        }
    } catch {
        // Fall through cleanly to bounded in-memory ring buffer
    }

    return {
        rows: memRows.sort((a, b) => a.timestampMs - b.timestampMs).slice(-safeLimit),
        source: 'MEMORY',
    };
}

export async function upsertIvWallSnapshots(
    snapshots: readonly IvWallSnapshotV1[],
): Promise<{ written: number; backend: 'SUPABASE' | 'MEMORY_FALLBACK' }> {
    recordMemoryIvSnapshots(snapshots);
    const { url, serviceRoleKey } = getSupabaseConfig();
    if (!serviceRoleKey || snapshots.length === 0) {
        return { written: snapshots.length, backend: 'MEMORY_FALLBACK' };
    }

    const dbPayload = snapshots.map((s) => {
        const capturedAt = new Date(s.timestampMs).toISOString();
        return {
            captured_at: capturedAt,
            dte_bucket: s.dteBucket,
            spot_price: s.spotPrice,
            atm_iv: s.atmIvPct,
            call_iv_wall: s.callIvWall,
            put_iv_wall: s.putIvWall,
            expected_move_1sd_up: s.upper1Sigma,
            expected_move_1sd_down: s.lower1Sigma,
            expected_move_2sd_up: s.upper2Sigma,
            expected_move_2sd_down: s.lower2Sigma,
            skew_25d: s.skew25dPct,
            term_structure_slope: s.termStructurePct,
            net_gex_usd: s.netGex,
            gamma_flip: s.gammaFlip,
            max_pain: s.maxPain,
            call_wall_gex: s.callWallOiBtc,
            put_wall_gex: s.putWallOiBtc,
            regime: s.netGex >= 0 ? 'POSITIVE_GAMMA' : 'NEGATIVE_GAMMA',
            source: s.source,
        };
    });

    try {
        const response = await fetch(`${url}/rest/v1/iv_wall_snapshots`, {
            method: 'POST',
            headers: {
                apikey: serviceRoleKey,
                authorization: `Bearer ${serviceRoleKey}`,
                'content-type': 'application/json',
                prefer: 'resolution=ignore-duplicates,return=minimal',
            },
            body: JSON.stringify(dbPayload),
            signal: abortAfter(),
        });
        if (response.ok) {
            return { written: snapshots.length, backend: 'SUPABASE' };
        }
    } catch {
        // Non-blocking fallback
    }

    return { written: snapshots.length, backend: 'MEMORY_FALLBACK' };
}

export async function upsertMacroObservations(
    rows: readonly MacroObservationRow[],
): Promise<{ written: number; backend: 'SUPABASE' | 'MEMORY_FALLBACK' }> {
    for (const row of rows) {
        memoryMacroRows.push(row);
        if (memoryMacroRows.length > MEMORY_RING_LIMIT) memoryMacroRows.shift();
    }
    const { url, serviceRoleKey } = getSupabaseConfig();
    if (!serviceRoleKey || rows.length === 0) {
        return { written: rows.length, backend: 'MEMORY_FALLBACK' };
    }

    const dbPayload = rows.map((r) => ({
        metric_id: r.metricId,
        as_of: r.asOf,
        value: r.value,
        raw_value: r.rawValue,
        unit: r.unit,
        provider: r.provider,
        status: r.status,
        metadata: r.metadata ?? {},
    }));

    try {
        const response = await fetch(`${url}/rest/v1/macro_observations?on_conflict=metric_id,as_of,provider`, {
            method: 'POST',
            headers: {
                apikey: serviceRoleKey,
                authorization: `Bearer ${serviceRoleKey}`,
                'content-type': 'application/json',
                prefer: 'resolution=merge-duplicates,return=minimal',
            },
            body: JSON.stringify(dbPayload),
            signal: abortAfter(),
        });
        if (response.ok) {
            return { written: rows.length, backend: 'SUPABASE' };
        }
    } catch {
        // Non-blocking fallback
    }

    return { written: rows.length, backend: 'MEMORY_FALLBACK' };
}

export async function insertJevLedgerEvent(
    event: JevLedgerEventRow,
): Promise<{ written: boolean; backend: 'SUPABASE' | 'MEMORY_FALLBACK' }> {
    memoryJevEvents.push(event);
    if (memoryJevEvents.length > MEMORY_RING_LIMIT) memoryJevEvents.shift();

    const { url, serviceRoleKey } = getSupabaseConfig();
    if (!serviceRoleKey) {
        return { written: true, backend: 'MEMORY_FALLBACK' };
    }

    try {
        const response = await fetch(`${url}/rest/v1/jev_decisions_and_paper_ledger`, {
            method: 'POST',
            headers: {
                apikey: serviceRoleKey,
                authorization: `Bearer ${serviceRoleKey}`,
                'content-type': 'application/json',
                prefer: 'return=minimal',
            },
            body: JSON.stringify({
                kind: event.kind,
                strategy_id: event.strategyId,
                regime: event.regime,
                verdict: event.verdict,
                confidence: event.confidence,
                spot_price: event.spotPrice,
                payload: event.payload,
            }),
            signal: abortAfter(),
        });
        if (response.ok) {
            return { written: true, backend: 'SUPABASE' };
        }
    } catch {
        // Non-blocking fallback
    }

    return { written: true, backend: 'MEMORY_FALLBACK' };
}

// The wall worker has no service-role privileges. Only the database scheduler
// can issue the single-use minute ticket accepted by the two protected RPCs.
export async function wallRpc<T>(
    name: 'wall_claim_v1' | 'wall_commit_v1' | 'wall_report_v1',
    body: Record<string, unknown> = {},
): Promise<T> {
    const { url, anonKey } = getSupabaseConfig();
    const res = await fetch(url + '/rest/v1/rpc/' + name, {
        method: 'POST',
        headers: { apikey: anonKey, 'content-type': 'application/json' },
        body: JSON.stringify(body),
        cache: 'no-store',
        redirect: 'error',
        signal: AbortSignal.timeout(6000),
    });
    if (!res.ok) throw Error('Wall store unavailable');
    return res.json();
}
