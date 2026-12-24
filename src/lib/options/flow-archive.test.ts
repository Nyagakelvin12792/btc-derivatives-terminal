import {expect,it} from 'vitest';
import {aggregateMinutes,archiveSeries,DAY} from './flow-archive';
import {computeNetDrift} from './net-drift';
import {flowReading} from '../../components/terminal/flow-reading';
const start=Date.UTC(2026,11,10);
const live={...computeNetDrift([],{spotPrice:100,callWall:110,putWall:90,gammaFlip:100}),dteBucket:'ALL',requestedEndMs:start+DAY+60000,bucketMs:60000,coveredFromMs:start+DAY,coverageStatus:'MEASURED' as const};
it('sums signed increments and does not double count overlapping minutes',()=>{
 const tape=aggregateMinutes([{timestampMs:start+1,premiumUsd:100,direction:'buy',optionType:'call'},{timestampMs:start+10,premiumUsd:40,direction:'sell',optionType:'put'}]);
 expect(tape).toEqual([[start,100,-40,2]]);
 const day={start,from:start,rows:tape,saved:start};
 const s=archiveSeries([day,day],live,7).summary;
 expect(s.netDriftUsd).toBe(140);
 expect(s.tradeCount).toBe(2);
 expect(s.series.at(-1)?.netDriftUsd).toBe(140);
});
it('carries measured totals across uncovered days, suppresses inference across a gap',()=>{
 const r=archiveSeries([{start:start-DAY,from:start-DAY,rows:[[start-DAY,100,0,1]],saved:start}],live,7);
 expect(r.gaps).toBe(1);
 expect(r.summary.netDriftUsd).toBe(100);
 expect(flowReading(r.summary,null,100,[],live.requestedEndMs)).toBeNull();
});
it('reports both premiums rising and limits present levels to live observations',()=>{
 const end=live.requestedEndMs;
 const series=[0,1].map(i=>({timestampMs:end-(1-i)*900000,callDriftUsd:10*i,putDriftUsd:30*i,netDriftUsd:-20*i,tradeCount:1,callVolumeUsd:10,putVolumeUsd:30,spotPrice:100}));
 const feed={...live,coveredFromMs:end-DAY,series};
 const levels=[{id:'a',source:'VAL' as const,label:'VAL',price:100,anchorLabel:'VP',userSelected:false}];
 expect(flowReading(feed,null,100,levels,end)?.title).toBe('15m Calls ↑ Puts ↑ Net ↓');
 expect(flowReading(feed,null,100,[{...levels[0],source:'OPTIONS_PUT',label:'Put wall'}],end)?.title).toContain('Put wall · 15m');
 expect(flowReading(feed,end/1000,100,levels,end)?.title).not.toContain('VAL');
});

import {recoverDay,SLICE,type TapeDay} from './flow-archive';
it('repairs just the missing prefix, retaining each boundary minute once',async()=>{
    const from=start+SLICE+60000;
    const day:TapeDay={start,from,rows:[[from,5,2,1]],saved:start};
    const fetched:number[]=[];
    const result=await recoverDay(day,async index=>{
        fetched.push(index);
        return {start,from:start+index*SLICE,saved:start,rows:index===1?[[start+SLICE,3,1,1],[from,5,2,1]]:[[start,2,3,2]]};
    });
    expect(result.from).toBe(start);
    expect(fetched).toEqual([1,0]);
    expect(result.rows.map(r=>r[0])).toEqual([start,start+SLICE,from]);
    expect(result.rows.reduce((s,r)=>s+r[3],0)).toBe(4);
});
it('never bridges an unverified slice or a different day',async()=>{
    const day:TapeDay={start,from:start+SLICE*2,rows:[[start+SLICE*2,5,2,1]],saved:start};
    expect(await recoverDay(day,async()=>null)).toEqual(day);
    expect(await recoverDay(day,async()=>({...day,from:start,start:start-DAY}))).toEqual(day);
    const partial=await recoverDay(day,async()=>({...day,from:start+SLICE+60000}));
    expect(partial.from).toBe(start+SLICE+60000);
});
