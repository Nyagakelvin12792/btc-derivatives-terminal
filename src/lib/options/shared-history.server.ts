import { z } from 'zod';
const entry = z.object({ strike: z.number().positive(), score: z.number(), oi: z.number() });
const wall = z
    .object({
        leader: entry,
        runner: entry.nullable(),
        third: entry.nullable().optional(),
        gross: z.boolean(),
        directional: z.boolean(),
        margin: z.number().nullable(),
    })
    .nullable();
const schema = z.object({
    at: z.number().int().positive(),
    spot: z.number().positive(),
    put: wall,
    call: wall,
    expiry: z.string(),
    atm: z.number().nullable(),
    move: z.number().nullable(),
    forward: z.number(),
    interest: z.array(z.array(z.number())),
});
export async function archiveMonth(month: string, scope: string) {
    if (!/^20\d{2}-(0[1-9]|1[012])$/.test(month) || !['ALL', '0D', '7D', '14D', '30D'].includes(scope)) return [];
    const r = await fetch(
        'https://raw.githubusercontent.com/Nyagakelvin12792/btc-derivatives-terminal/refs/heads/data/options-archive/archive/' +
            scope +
            '/' +
            month +
            '.jsonl',
        { next: { revalidate: 300 }, signal: AbortSignal.timeout(6000) },
    );
    if (r.status === 404) return [];
    if (!r.ok) throw Error('Archive unavailable');
    const rows = (await r.text())
        .trim()
        .split('\n')
        .map((line) => schema.parse(JSON.parse(line)))
        .filter((row) => row.at <= Date.now() && new Date(row.at).toISOString().startsWith(month));
    return rows;
}
export async function recentWalls(now: number, limit: number, scope: string) {
    const months = new Set(
        [now, now - 15 * 86400000, now - 30 * 86400000].map((t) => new Date(t).toISOString().slice(0, 7)),
    );
    const rows = (await Promise.all([...months].map((month) => archiveMonth(month, scope).catch(() => [])))).flat();
    return rows
        .filter((r) => r.at <= now && r.at >= now - limit * 3600000 && r.call && r.put)
        .map((r) => ({ timestampMs: r.at, callIvWall: r.call!.leader.strike, putIvWall: r.put!.leader.strike }));
}
