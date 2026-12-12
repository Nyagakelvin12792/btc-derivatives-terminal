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
it('restarts after uncovered days, suppresses inference across a gap',()=>{
 const r=archiveSeries([{start:start-DAY,from:start-DAY,rows:[[start-DAY,100,0,1]],saved:start}],live,7);
 expect(r.resets).toBe(1);
 expect(r.summary.netDriftUsd).toBe(0);
 expect(flowReading(r.summary,null,100,[],live.requestedEndMs)).toBeNull();
});
it('reports both premiums rising and limits present levels to live observations',()=>{
 const end=live.requestedEndMs;
 const series=[0,1].map(i=>({timestampMs:end-(1-i)*900000,callDriftUsd:10*i,putDriftUsd:30*i,netDriftUsd:-20*i,tradeCount:1,callVolumeUsd:10,putVolumeUsd:30,spotPrice:100}));
 const feed={...live,coveredFromMs:end-DAY,series};
 const levels=[{id:'a',source:'VAL' as const,label:'VAL',price:100,anchorLabel:'VP',userSelected:false}];
 expect(flowReading(feed,null,100,levels,end)?.title).toContain('VAL · 15m Calls ↑ Puts ↑ Net ↓');
 expect(flowReading(feed,end/1000,100,levels,end)?.title).not.toContain('VAL');
});
