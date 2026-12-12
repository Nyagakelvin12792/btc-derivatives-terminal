import type {NetDriftSummaryV1} from '../../lib/options/net-drift';
import type {AmtLevelInput} from '../../lib/amt/amt-visit-analyzer';
import {resolvePermittedDriftAtTime} from './study-pane-settings';

export function flowReading(data:NetDriftSummaryV1|null,time:number|null,price:number|null|undefined,levels:AmtLevelInput[],now:number){
    if(!data||data.coverageStatus!=='MEASURED')return null;
    const end=data.requestedEndMs??Date.parse(data.fetchedAt);
    const at=time===null?end:time*1000;
    const then=at-900000;
    if(at>end||then<(data.coveredFromMs??data.sampleStartMs??Infinity))return null;
    const a=resolvePermittedDriftAtTime(data.series,then).point;
    const b=resolvePermittedDriftAtTime(data.series,at).point;
    if(!a||!b)return null;
    if(data.historyRange==='archive'){
        if(at-b.timestampMs>=60000||b.timestampMs-a.timestampMs!==900000)return null;
        // Require each intervening minute, including zero-flow minutes.
        let lo=0,hi=data.series.length;
        while(lo<hi){
            const mid=(lo+hi)>>>1;
            if(data.series[mid].timestampMs<b.timestampMs)lo=mid+1;
            else hi=mid;
        }
        if(data.series[lo-15]!==a)return null;
    }else if(data.coveredFromMs==null)return null;
    const c=b.callDriftUsd-a.callDriftUsd,p=b.putDriftUsd-a.putDriftUsd;
    const direction=(x:number)=>x>0.005?'↑':x<-.005?'↓':'→';
    const both=c>0&&p>0?'Both saw net buying. This fits demand for movement or hedging in either direction.':
        c<0&&p<0?'Both saw net selling. Premium selling or closing trades are possible.':
        c>0&&p<0?'Call buying and put selling lean toward upside exposure.':
        c<0&&p>0?'Put buying and call selling lean toward downside exposure.':'One or both sides were flat.';
    const live=time===null&&data.historyRange!=='archive'&&now>=end&&now-end<120000;
    const near=live&&price?levels.filter(l=>['VAL','VAH','POC','VWAP','AVWAP','OPTIONS_CALL','OPTIONS_PUT'].includes(l.source)&&
        Math.abs(l.price/price-1)<=.001).sort((a,b)=>Math.abs(a.price-price)-Math.abs(b.price-price)).slice(0,2):[];
    const where=near.map(l=>l.label).join(' + ');
    const money=(v:number)=>v.toLocaleString('en-US',{maximumFractionDigits:0,signDisplay:'always'});
    return {title:(where?where+' · ':'')+'15m Calls '+direction(c)+' Puts '+direction(p)+' Net '+direction(c-p),
        detail:'USD calls '+money(c)+', puts '+money(p)+'. '+both+(where?' Within 0.1% of '+where+'. Watch for a reclaim or sustained trade through the level.':'')+' Premium flow alone does not confirm a reversal.'};
}
