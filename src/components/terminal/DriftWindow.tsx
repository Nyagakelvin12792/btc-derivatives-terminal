import { intervalMs, wallWatch } from './drift-view';
import { useState } from 'react';
import type { NetDriftSummaryV1 } from '../../lib/options/net-drift';

const usd = new Intl.NumberFormat('en-US', { style:'currency', currency:'USD', notation:'compact', maximumFractionDigits:1, signDisplay:'exceptZero' });
const value = (v?:number|null) => v == null || !Number.isFinite(v) ? '—' : usd.format(v);
const utc = (ms:number) => new Date(ms).toISOString().slice(11,16);
const lines = [
    ['Net','netDriftUsd','var(--flow-blue)'],
    ['Calls','callDriftUsd','var(--bull)'],
    ['Puts','putDriftUsd','var(--bear)'],
] as const;

export default function DriftWindow({data,unavailable,onClose,onDock}:{
    data:NetDriftSummaryV1|null; unavailable:string; onClose:()=>void;onDock:()=>void;
}){
    const [large,expand]=useState(false);
    const [minutes,zoom]=useState(0);
    const [at,inspect]=useState<number|null>(null);
    const end=data?.requestedEndMs??data?.sampleEndMs??0;
    const points=data?.coverageStatus==='MEASURED'?data.series.filter(p=>!minutes||p.timestampMs>=end-minutes*60000):[];
    const first=points[0]?.timestampMs??0, last=points.at(-1)?.timestampMs??0;
    const x=(t:number)=>8+484*(t-first)/Math.max(1,last-first);
    const all=points.flatMap(p=>lines.map(([,key])=>p[key]));
    const low=Math.min(0,...all),high=Math.max(0,...all);
    const y=(v:number)=>8+132*(high-v)/Math.max(1,high-low);
    const cadence=intervalMs(data);
    const watch=wallWatch(data,Date.now());
    const stale=data&&Date.now()-Date.parse(data.fetchedAt)>120000;
    const cursor=at===null?last:first+(last-first)*at;
    const current=points.findLast(p=>p.timestampMs<=cursor);
    const pt=current&&(data?.historyComplete||cursor-current.timestampMs<cadence)?current:null;
    const path=(key:typeof lines[number][1])=>points.map((p,i)=>{
        const start=!i||(!data?.historyComplete&&p.timestampMs-points[i-1].timestampMs>cadence);
        return start?'M'+x(p.timestampMs)+' '+y(p[key]):'H'+x(p.timestampMs)+'V'+y(p[key]);
    }).join(' ');
    return <section aria-label="Floating Net Drift" className="absolute right-2 top-2 z-40 max-h-[95%] overflow-auto rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] p-3 text-xs tabular-nums text-[var(--text-primary)] shadow-xl" style={{width:'min(calc(100% - 16px), '+(large?780:420)+'px)'}}>
        <div className="flex items-center gap-3">
            <strong className="mr-auto">Net Drift · USD</strong>
            <button onClick={()=>expand(!large)}>{large?'Compact':'Expand'}</button>
            <button onClick={onDock} title="Open under the price chart">Dock below</button>
            <button aria-label="Close floating Net Drift" onClick={onClose}>✕</button>
        </div>
        {unavailable||!data?<p className="pt-3">{unavailable||'Deribit flow unavailable. Retrying automatically.'}</p>:<>
            <div className="my-2 grid grid-cols-3 gap-2">
                {lines.map(([name,key,color])=><div key={key} className="rounded-md bg-[var(--bg-canvas)] px-2 py-1 font-semibold" style={{color}}>{name}<div className="text-sm">{value(pt?.[key])}</div></div>)}
            </div>
            <div className="flex gap-3 text-[var(--text-secondary)]">
                <span className="mr-auto">{pt?utc(pt.timestampMs)+' UTC':'No observation'}</span>
                {[60,240,0].map(n=><button key={n} aria-pressed={minutes===n} className={minutes===n?'font-bold text-[var(--accent)]':''} onClick={()=>{zoom(n);inspect(null)}}>{n?n/60+'h':'All'}</button>)}
            </div>
            {points.length?<><svg role="img" aria-label="Cumulative signed premiums on an independent UTC axis" viewBox="0 0 500 148" className="my-1 w-full touch-pan-y bg-[var(--bg-canvas)]" onPointerLeave={()=>inspect(null)} onPointerMove={e=>{
                const r=e.currentTarget.getBoundingClientRect();
                inspect(Math.max(0,Math.min(1,((e.clientX-r.left)/r.width*500-8)/484)));
            }}>
                <path d={'M0 '+y(0)+' H500'} stroke="var(--text-muted)" strokeDasharray="3 5"/>
                {lines.map(([name,key,color])=><g key={name} fill={color}>
                    <path stroke={color} strokeWidth={key==='netDriftUsd'?2.6:2} fill="none" d={path(key)}/>
                    {points.map((p,i)=>i&&(data.historyComplete||p.timestampMs-points[i-1].timestampMs<=cadence)?null:<circle key={p.timestampMs} cx={x(p.timestampMs)} cy={y(p[key])} r="1.8"/>)}
                    {pt&&<circle cx={x(pt.timestampMs)} cy={y(pt[key])} r="3"/>}
                </g>)}
                {at!==null&&<path d={'M'+x(cursor)+' 0 V148'} stroke="var(--text-muted)"/>}
            </svg>
            <div className="flex justify-between text-[var(--text-secondary)]"><span>{utc(first)}</span><span>UTC · Net = Calls − Puts</span><span>{utc(last)}</span></div></>:<p className="my-3">No measured trades in this range.</p>}
            <div className="mt-2 flex flex-wrap gap-x-4 border-t border-[var(--border-strong)] pt-2 font-semibold"><span>Latest 15m {value(data.recent15mDriftUsd)}</span><span>60m {value(data.recent60mDriftUsd)}</span></div>
            {watch&&<strong role="status">Watch · {watch.level.label} {watch.level.strike.toLocaleString()} · Net rising {value(watch.delta)}</strong>}
            <p className="mt-1 text-[var(--text-secondary)]">{stale?"Stale snapshot · ":""}Deribit · {data.dteBucket} · {data.historyComplete?'Range fetched':'Partial history · gaps unknown'} · Sample {Math.floor(data.windowMinutes/60)}h {data.windowMinutes%60}m</p>
        </>}
    </section>;
}
