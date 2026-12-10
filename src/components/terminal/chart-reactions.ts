import type {AmtReadingEvent} from '../../lib/amt/amt-visit-analyzer';

// Preserve hourly calculations. Plot the last available observation in each
// displayed candle, including the developing candle. Never create extra slots.
export function candleSamples<T extends {time:unknown}>(points:readonly T[], times:readonly number[], seconds:number,asOf=Infinity):T[]{
    const result:T[]=[];
    let i=0;
    for(const time of times){
        while(i<points.length && Number(points[i].time)<time)i++;
        const first=i;
        while(i<points.length && Number(points[i].time)<=asOf && Number(points[i].time)<time+seconds)i++;
        if(i>first)result.push({...points[i-1],time});
    }
    return result;
}

export function context(e:AmtReadingEvent){
    const sources=new Set(e.contributingLevels.map(l=>l.source));
    const families=[
        sources.has('OPTIONS_CALL')||sources.has('OPTIONS_PUT')||sources.has('IV_EXPECTED_MOVE')?'Options':'',
        sources.has('POC')||sources.has('VAH')||sources.has('VAL')||sources.has('HVN')?'Profile':'',
        sources.has('VWAP')||sources.has('AVWAP')?'VWAP':'',
    ].filter(Boolean);
    const v=e.currentVisit;
    const measured=v.dataSource==='AGG_TRADE_LIVE' && v.tradeCount>0;
    const delta=v.aggressiveBuyBtc-v.aggressiveSellBtc;
    const absorption=e.markerCode==='B-ABS'||e.markerCode==='S-ABS';
    const supported=measured && (e.markerCode==='B-ABS'?delta<0:e.markerCode==='S-ABS'&&delta>0);
    return {eligible:!absorption||supported,rank:families.length*2+Number(supported),
        highlight:families.length>=2 && measured,
        detail:[families.join(' + '),e.contributingLevels.map(l=>l.label).join(', '),
        measured?'Visit CVD change '+delta.toFixed(2)+' BTC':'No measured visit CVD',
        supported?'Aggressive flow with limited price progress. Possible absorption.':''].filter(Boolean).join(' · ')};
}
