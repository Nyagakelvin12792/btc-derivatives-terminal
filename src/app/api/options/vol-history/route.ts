import { fetchDeribitDvolHistory } from '@/lib/deribit/client.server';
import { dailyRank } from '@/lib/options/wall-history';
export async function GET() {
    const now = Date.now();
    const result = dailyRank(await fetchDeribitDvolHistory(367 * 24, 86400, now).catch(() => []), now);
    return result
        ? Response.json(result, { headers: { 'Cache-Control': 'public, s-maxage=900' } })
        : Response.json({ error: 'No recent closed DVOL day' }, { status: 503 });
}
