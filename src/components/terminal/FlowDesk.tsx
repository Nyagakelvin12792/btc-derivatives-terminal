import * as Popover from '@radix-ui/react-popover';
import React,{createContext,useContext,useEffect,useMemo,useState} from 'react';
import {archiveSeries,DAY,recoverDay,type TapeDay} from '../../lib/options/flow-archive';
import {useNetDrift} from '../../lib/options/use-net-drift';
import type {NetDriftSummaryV1} from '../../lib/options/net-drift';
import type {AmtLevelInput} from '../../lib/amt/amt-visit-analyzer';
import {flowReading} from './flow-reading';

type Desk={days:number;select:(n:number)=>void;status:string;archive?:NetDriftSummaryV1;levels:AmtLevelInput[];draw:React.MutableRefObject<(()=>void)|null>;move:(from:number,to:number)=>void};
export const FlowDesk=createContext<Desk|null>(null);
export function useDesk(live:NetDriftSummaryV1|null,enabled:boolean){
    const [days,setDays]=useState(0);
    function select(value:number){
        setDays(value);
        try{localStorage.setItem('btc-drift-days',String(value))}catch{}
    }
    const [tapes,setTapes]=useState<TapeDay[]>([]);
    const [status,setStatus]=useState('');
    const all=useNetDrift('ALL',enabled&&days>0&&(live?.dteBucket!=='ALL'||!!live.exactExpiry));
    const feed=live?.dteBucket==='ALL'&&!live.exactExpiry?live:all.chart;
    const today=Math.floor((feed?.requestedEndMs??Date.now())/DAY)*DAY;
    useEffect(()=>{
        if(!enabled){setDays(0);return}
        try{
            const saved=Number(localStorage.getItem('btc-drift-days'));
            if(saved===7||saved===30)setDays(saved);
        }catch{}
    },[enabled]);
    useEffect(()=>{
        setTapes([]);setStatus('');
        if(!enabled)return;
        const count=days||1;
        const controller=new AbortController();
        const {signal}=controller;
        async function load(){
            let db:IDBDatabase|undefined;
            try{
                db=await new Promise<IDBDatabase>((resolve,reject)=>{
                    const r=indexedDB.open('btc-flow-days-v2',1);
                    r.onupgradeneeded=()=>r.result.createObjectStore('days');
                    r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);
                });
            }catch{}
            let missing=0,partial=0;
            const loaded:TapeDay[]=[];
            for(let i=1;i<=count&&!signal.aborted;i++){
                const start=today-i*DAY;
                setStatus('Loading '+i+'/'+days+'d');
                let tape:TapeDay|undefined;
                try{
                    if(db)tape=await new Promise<TapeDay|undefined>((resolve,reject)=>{
                        const req=db!.transaction('days').objectStore('days').get(start);
                        req.onsuccess=()=>resolve(req.result);req.onerror=()=>reject(req.error);
                    });
                }catch{}
                const url='/api/options/flow-day?day='+new Date(start).toISOString().slice(0,10);
                const old=tape;
                if(!tape||Date.now()<tape.saved||Date.now()-tape.saved>DAY*7||i===1&&Date.now()-tape.saved>3600000){
                    try{
                        const r=await fetch(url,{signal});
                        if(r.ok){
                            const next:TapeDay=await r.json();
                            if(next.start===start&&next.from>=start&&next.from<start+DAY&&next.rows?.length&&(!tape||next.from<=tape.from))tape=next;
                        }
                    }catch{}
                }
                if(tape&&tape.from>start&&!signal.aborted){
                    setStatus('Filling '+new Date(start).toISOString().slice(5,10));
                    tape=await recoverDay(tape,async index=>{
                        try{
                            const response=await fetch(url+'&part='+index,{signal});
                            if(response.ok)return await response.json() as TapeDay;
                        }catch{}
                        return null;
                    });
                }
                if(db&&tape&&old!==tape&&!signal.aborted){
                    try{
                        const tx=db.transaction('days','readwrite');
                        tx.objectStore('days').put(tape,start);
                        tx.objectStore('days').delete(IDBKeyRange.upperBound(today-30*DAY,true));
                        tx.onabort=()=>{db?.close();db=undefined};
                    }catch{db.close();db=undefined}
                }
                if(signal.aborted)break;
                if(tape){loaded.push(tape);if(tape.from>start)partial++;}else missing++;
                if(days&&(i<=3||i%3===0||i===days))setTapes([...loaded]);
            }
            if(!signal.aborted)setStatus((missing||partial?missing+' missing · '+partial+' partial':'Days fetched')+(db?'':' · session only'));
            db?.close();
        }
        void load();
        return ()=>controller.abort();
    },[days,today,enabled]);
    const result=useMemo(()=>enabled&&days&&feed?archiveSeries(tapes,feed,days):undefined,[tapes,feed,days,enabled]);
    return {days:enabled?days:0,select,status:status+(result?.gaps?' · '+result.gaps+' gaps · totals carried':''),archive:result?.summary};
}
export function RangePicker(){
    const desk=useContext(FlowDesk);
    if(!desk)return null;
    return <div className="flex shrink-0 items-center gap-1 text-[11px]">
        <select aria-label="Flow history" title="Research uses all expiries. Totals carry across missing periods. Missing trades are unknown." className="rounded border border-[var(--border-strong)] bg-[var(--bg-surface)] px-1 py-1 font-semibold" value={desk.days}
            onChange={e=>desk.select(Number(e.target.value))}>
            <option value={0}>Live · 24h</option><option value={7}>7D · ALL</option><option value={30}>30D · ALL</option>
        </select>
        {!!desk.days&&<span>{desk.status}</span>}
    </div>;
}
export function Reading({data,time,price}:{data:NetDriftSummaryV1|null;time:number|null;price?:number|null}){
    const desk=useContext(FlowDesk);
    const result=flowReading(data,time,price,desk?.levels??[],Date.now());
    if(!result)return null;
    return <Popover.Root><Popover.Trigger className="shrink-0 rounded px-1 text-[11px] font-semibold text-[var(--flow-blue)] hover:bg-[var(--bg-hover)]">{result.title} ⓘ</Popover.Trigger>
        <Popover.Portal><Popover.Content side="top" sideOffset={6} collisionPadding={10} className="z-[300] max-w-[min(330px,90vw)] rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] p-3 text-xs leading-relaxed text-[var(--text-primary)] shadow-xl">{result.detail}</Popover.Content></Popover.Portal>
    </Popover.Root>;
}
