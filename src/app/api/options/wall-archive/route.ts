import { archiveMonth } from '@/lib/options/shared-history.server';
export async function GET(request: Request) {
    const query = new URL(request.url).searchParams,
        month = query.get('month') ?? '',
        scope = query.get('dte') ?? '';
    if (!/^20\d{2}-(0[1-9]|1[012])$/.test(month) || !['ALL', '0D', '7D', '14D', '30D'].includes(scope))
        return Response.json([], { status: 400 });
    try {
        const rows = await archiveMonth(month, scope);
        return Response.json(rows, { headers: { 'Cache-Control': 'public, s-maxage=300' } });
    } catch {
        return Response.json([], { status: 503 });
    }
}
