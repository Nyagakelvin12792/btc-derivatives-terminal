import type {NetDriftPoint,NetDriftSummaryV1} from './net-drift';
export const DAY=86400000;
const minute=60000;
export type Row=[number,number,number,number];
export type TapeDay={start:number;from:number;rows:Row[];saved:number};

export function aggregateMinutes(trades:readonly {timestampMs:number;direction:string;optionType:string;premiumUsd:number}[]){
    const map=new Map<number,Row>();
    for(const t of trades){
        const key=Math.floor(t.timestampMs/minute)*minute;
        const row:Row=map.get(key)??[key,0,0,0];
        row[t.optionType==='call'?1:2]+=(t.direction==='buy'?1:-1)*t.premiumUsd;
        row[3]++;
        map.set(key,row);
    }
    return [...map.values()].sort((a,b)=>a[0]-b[0]);
}

// Never concatenate rolling totals. Replace overlapping minutes with the newer
// snapshot, then integrate signed increments once, restarting after outages.
export function archiveSeries(days:TapeDay[],live:NetDriftSummaryV1,span:number){
    const end=live.requestedEndMs??Date.parse(live.fetchedAt);
    const start=Math.ceil((end-span*DAY)/minute)*minute;
    const rows=new Map<number,Row>();
    const add=(from:number,to:number,items:Row[])=>{
        for(let t=Math.max(start,from);t<=Math.min(end,to);t+=minute)rows.set(t,[t,0,0,0]);
        for(const row of items)if(row[0]>=from&&row[0]>=start&&row[0]<=end&&row[0]<=to)rows.set(row[0],row);
    };
    for(const day of days)add(day.from,day.start+DAY-1,day.rows);
    if(live.dteBucket==='ALL'&&live.coveredFromMs!=null&&live.bucketMs===minute&&live.coverageStatus==='MEASURED'){
        const items:Row[]=live.series.map((p,i)=>[p.timestampMs,p.callDriftUsd-(live.series[i-1]?.callDriftUsd??0),p.putDriftUsd-(live.series[i-1]?.putDriftUsd??0),p.tradeCount]);
        add(Math.ceil(live.coveredFromMs/minute)*minute,end,items);
    }
    let calls=0,puts=0,last=0,count=0,resets=0;
    const series:NetDriftPoint[]=[];
    for(const [timestampMs,c,p,n] of [...rows.values()].sort((a,b)=>a[0]-b[0])){
        if(last&&timestampMs-last!==minute){calls=puts=0;resets++;}
        last=timestampMs;calls+=c;puts+=p;count+=n;
        series.push({timestampMs,callDriftUsd:calls,putDriftUsd:puts,netDriftUsd:calls-puts,tradeCount:n,callVolumeUsd:0,putVolumeUsd:0,spotPrice:0});
    }
    const complete=series.length===Math.floor(end/minute)-start/minute+1;
    return {resets,summary:{...live,strikeFlows15m:null,dteBucket:'ALL',series,historyRange:'archive',bucketMs:minute,coveredFromMs:null,
        requestedStartMs:start,requestedEndMs:end,historyComplete:complete,sampleStartMs:series[0]?.timestampMs??null,sampleEndMs:last||null,
        tradeCount:count,windowMinutes:series.length,callDriftUsd:calls,putDriftUsd:puts,netDriftUsd:calls-puts,
        coverageStatus:series.length?'MEASURED':'UNAVAILABLE',recent15mDriftUsd:null,recent60mDriftUsd:null,wallLevels:[],recentPrints:[]} satisfies NetDriftSummaryV1};
}

// A full day may exceed the page budget. Extend the verified suffix with
// adjacent six-hour slices. Overlapping minutes belong to the existing tape.
export const SLICE=DAY/4;
export function extendDay(day:TapeDay,part:TapeDay,index:number):TapeDay{
    const start=day.start+index*SLICE,end=start+SLICE;
    if(!Number.isInteger(index)||index<0||index>3||part.start!==day.start||
        !Number.isFinite(part.from)||part.from%minute!==0||part.from<start||
        part.from>=day.from||day.from>end||!Array.isArray(part.rows))return day;
    const earlier=part.rows.filter(row=>row[0]>=part.from&&row[0]<day.from);
    return {...day,from:part.from,rows:[...earlier,...day.rows]};
}
export async function recoverDay(day:TapeDay,fetchPart:(index:number)=>Promise<TapeDay|null>){
    let result=day;
    for(let i=Math.ceil((day.from-day.start)/SLICE)-1;i>=0;i--){
        const part=await fetchPart(i);
        if(!part)break;
        result=extendDay(result,part,i);
        if(result.from!==day.start+i*SLICE)break;
    }
    return result;
}
