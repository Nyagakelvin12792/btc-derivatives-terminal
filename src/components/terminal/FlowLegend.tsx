import type { LowerStudyStyleSettings as Style } from './study-pane-settings';
import type { NetDriftPoint } from '../../lib/options/net-drift';

export type PriceTick = {time:number;close:number;step?:number};
export const premium = new Intl.NumberFormat('en-US',{notation:'compact',maximumFractionDigits:1,style:'currency',currency:'USD',signDisplay:'exceptZero'});
export const btc = new Intl.NumberFormat('en-US',{minimumFractionDigits:1,maximumFractionDigits:1});
export const priceAt = (bars:readonly PriceTick[],sec:number) => {
    const bar=bars.findLast(b=>b.time<=sec);
    return bar&&sec-bar.time<(bar.step??60) ? bar.close : null;
};
export function flowFlags(style:Partial<Style>){
    const legs=style.showCallPutBreakdown!==false;
    return {Calls:legs&&style.showCalls!==false,Puts:legs&&style.showPuts!==false,Net:style.showNet!==false,Price:style.showPriceOverlay!==false};
}
export function flowColors(style:Partial<Style>,light:boolean){
    return {
        Calls:light?'#006344':style.upColor||'#0ECB81',
        Puts:light?'#B0163D':style.downColor||'#F6465D',
        Net:light?'#114CB2':!style.netLineColor||['#f0b90b','#fcd535'].includes(style.netLineColor.toLowerCase())?'#38BDF8':style.netLineColor,
        Price:light?'#5426A5':'#D5BCFF',
    };
}
export function FlowLegend({style,change,light,point,price,compact=false}:{
    style:Partial<Style>;change:(patch:Partial<Style>)=>void;light:boolean;point?:NetDriftPoint|null;price?:number|null;compact?:boolean;
}){
    const flags=flowFlags(style),colors=flowColors(style,light);
    const values={Calls:point?.callDriftUsd,Puts:point?.putDriftUsd,Net:point?.netDriftUsd,Price:price};
    return <div className={compact?'flex gap-1':'grid grid-cols-4 gap-1.5'} data-testid={flags.Calls||flags.Puts?'drift-premium-legs':undefined}>
        {(['Calls','Puts','Net','Price'] as const).map(k=>{
            const enabled=flags[k],v=values[k];
            const toggle=()=>{
                const calls=k==='Calls'?!flags.Calls:flags.Calls,puts=k==='Puts'?!flags.Puts:flags.Puts;
                change(k==='Net'?{showNet:!enabled}:k==='Price'?{showPriceOverlay:!enabled}:{showCalls:calls,showPuts:puts,showCallPutBreakdown:calls||puts});
            };
            return <button key={k} type="button" aria-label={k} aria-pressed={enabled} onClick={toggle}
                title={(enabled?'Hide ':'Show ')+k+(k==='Price'?' · BTC, left scale':k==='Net'?' · signed calls minus signed puts':' · buys minus sells')}
                className={'cursor-pointer rounded-md border px-2 text-left tabular-nums transition-colors hover:bg-[var(--bg-hover)] '+(compact?'flex items-center gap-1.5 py-1':'min-w-0 py-1.5 bg-[var(--bg-canvas)]')}
                style={{color:enabled?colors[k]:'var(--text-secondary)',borderColor:enabled?'color-mix(in srgb, '+colors[k]+' 30%, transparent)':'var(--border-strong)'}}>
                <span className={'flex items-center gap-1 text-[11px] font-medium '+(enabled?'':'line-through')}><i className="h-0.5 w-2.5 rounded bg-current"/>{k}</span>
                {(!compact||enabled)&&<strong className="block text-[12px]">{!enabled?'Off':v==null?'—':k==='Price'?btc.format(v):premium.format(v)}</strong>}
            </button>;
        })}
    </div>;
}
