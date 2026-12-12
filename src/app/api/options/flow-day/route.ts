import { fetchDeribitOptionTradeHistory } from '../../../../lib/deribit/client.server';
import { aggregateMinutes, DAY } from '../../../../lib/options/flow-archive';

export const maxDuration=30;
export async function GET(request:Request){
    const day=new URL(request.url).searchParams.get('day')??'';
    const start=Date.parse(day+'T00:00:00Z');
    const today=Math.floor(Date.now()/DAY)*DAY;
    if(!/^\d{4}-\d{2}-\d{2}$/.test(day)||!Number.isFinite(start)||new Date(start).toISOString().slice(0,10)!==day||start>=today||start<today-30*DAY)
        return Response.json({error:'Choose a completed UTC day in the last 30 days'},{status:400});
    try{
        const tape=await fetchDeribitOptionTradeHistory(start,start+DAY-1,true);
        if(!tape.trades.length||tape.coveredFromMs===null||!tape.verified)
            return Response.json({error:'Unverified options tape'},{status:503});
        const from=Math.ceil(tape.coveredFromMs/60000)*60000;
        const rows=aggregateMinutes(tape.trades.filter(t=>t.timestampMs>=from));
        if(!rows.length)return Response.json({error:'No verified minutes'},{status:503});
        return Response.json({start,from,rows,saved:Date.now()},{headers:{'Cache-Control':tape.complete?'public, s-maxage=3600, stale-while-revalidate=600':'public, s-maxage=60'}});
    }catch{return Response.json({error:'History unavailable'},{status:503});}
}
