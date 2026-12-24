import { WallExplanation } from './WallExplanation';
import { useState } from 'react';
import type { IndependentRankingsResult, Lab } from '../../lib/options/options-lab';
import type { NetDriftSummaryV1 } from '../../lib/options/net-drift';
import type { WallTests } from '../../lib/options/call-walls';
import { validFlow } from '../../lib/options/flow-freshness';
import { compareFrame, panelBias, positioning, wallKey, wallRead, type Frame, type Side, type Tape } from '../../lib/options/major-walls';
import type { MarketVenue } from '../../lib/binance/types';

const usd = new Intl.NumberFormat('en-US', { style:'currency',currency:'USD',notation:'compact',maximumFractionDigits:2 });
const money = (n?:number|null, signed=false) => n == null ? '—' : (signed && n>0?'+':'')+usd.format(n);
const pct = (x?:number|null) => x == null ? '—' : (x>0?'+':'')+x.toFixed(1)+'%';
const tone = (n?:number|null) => !n ? 'flat' : n>0 ? 'up':'down';
type Props = {
    lab: Lab; rankings: IndependentRankingsResult; drift: NetDriftSummaryV1 | null;
    frame: Frame; history: Frame[]; now: number; tape: Tape; venue: MarketVenue;
    count: {call:number;put:number}; compact?:boolean;
    tests: {call: Map<number,WallTests>|null; put: Map<number,WallTests>|null};
};
export function MajorWalls({lab,rankings,drift,frame,history,now,tape,venue,count,compact,tests}:Props) {
    const [open,setOpen]=useState('');
    const window = drift?.wallFlows15m;
    const expiryIds = lab.terms.map(t=>t.expiry.toUpperCase()).sort();
    const verified = window && drift && validFlow(drift.fetchedAt, now, true) &&
        Math.abs(Date.parse(drift.fetchedAt)-frame.at)<=90000 &&
        window.end===Math.floor(Date.parse(drift.fetchedAt)/60000)*60000 &&
        JSON.stringify(window.expiries)===JSON.stringify(expiryIds);
    const flows = verified ? new Map(window.rows.map(r=>[r.strike,r])) : null;
    const rows = (['call','put'] as const).flatMap((side:Side)=>{
        const ranking=rankings[side].grossSideGex;
        const max=ranking.leader?.value ?? 0;
        if(!max) return [];
        return ranking.ranked.slice(0,count[side]).map(({strike,value})=>{
            const id=wallKey(side,strike), level=frame.levels[id];
            const change=compareFrame(frame,history,id);
            const flow=flows ? flows.get(strike) : null;
            const read=wallRead(side,strike,level ? flow : null,tape);
            return {strike,id,level,side,change,flow,read,strength:100*value/max,held:tests[side]?.get(strike)};
        });
    }).sort((a,b)=>b.strike-a.strike);
    const summary=panelBias(rows,lab.spot);
    const warm=rows.some(r=>positioning(r.change)==='Collecting');
    if (!rows.length) return <p role="status">No major walls selected or available for these expiries.</p>;
    return <div className={'mw'+(compact?' mw-small':'')} aria-label="Major walls analysis">
        <div className="mw-head">
            <div><span className="mw-kicker">15m bias · {summary.tested ? 'tested level' : 'flow'}</span>
                <b data-tone={tone(summary.direction)}>{summary.label}</b>
            </div>
            <div className="mw-cvd">{venue==='BINANCE_PERP'?'Perp':'Spot'} ΔCVD
                <b data-tone={tone(tape?.delta)}>{tape ? (tape.delta>0?'+':'')+tape.delta.toFixed(1)+' BTC':'—'}</b>
            </div>
            <WallExplanation summary={summary} rows={rows} venue={venue} tape={tape} end={verified ? window.end : undefined}/>
        </div>
        <div className="mw-context">{summary.reasons.join('   /   ') || 'No major wall ahead of spot on its usual approach side.'}</div>
        <div className="mw-grid mw-cols"><span>Strike</span><span>Strength</span><span className="mw-wide">GEX / 1%</span>
            <span className="mw-wide">OI · BTC</span><span className="mw-wide">Gross DEX</span>
            <span className="mw-wide">Net Drift</span><span>Est. Δ Flow</span><span>Reading</span></div>
        {rows.map(({side,strike,id,level,read,flow,change,strength,held})=>{
            const expanded=open===id;
            return <div key={id} className="mw-row" data-focus={summary.focus.some(r=>r.id===id)}>
                <button type="button" className="mw-grid" onClick={()=>setOpen(expanded?'':id)}
                    aria-expanded={expanded} aria-label={side+' '+strike+' '+read.label}>
                    <span className="mw-strike"><i data-side={side}>{side==='call'?'C':'P'}</i>{strike.toLocaleString('en-US')}
                        <small>{pct(100*(strike/lab.spot-1))}</small></span>
                    <span className="mw-strength">{strength < 1 ? '<1' : Math.min(strength < 100 ? 99 : 100, Math.round(strength))}<span className="mw-meter"><i style={{width:strength+'%'}} /></span></span>
                    <span className="mw-wide">{money(level?.gex)}<small>{pct(change?.gex)}</small></span>
                    <span className="mw-wide">{level?.oi.toLocaleString('en-US',{maximumFractionDigits:1}) ?? '—'}<small>{pct(change?.oi)}</small></span>
                    <span className="mw-wide">{money(level?.dex)}<small>{pct(change?.dex)}</small></span>
                    <span className="mw-wide" data-tone={tone(flow?.net)}>{money(flow?.net,true)}</span>
                    <span data-tone={tone(flow?.deltaUsd)}>{money(flow?.deltaUsd,true)}</span>
                    <span data-tone={tone(read.direction)}>{read.label}<small>{positioning(change)}</small></span>
                    <span className="mw-mini"><span>Drift {money(flow?.net,true)}</span><span>OI {pct(change?.oi)}</span><span>DEX {pct(change?.dex)}</span><span>GEX {pct(change?.gex)}</span></span>
                </button>
                {expanded && <div className="mw-details">
                    <p>{read.reason}</p>
                    <p>OI {level?.oi.toLocaleString('en-US') ?? '—'} BTC ({pct(change?.oi)}) · Gross DEX {money(level?.dex)} ({pct(change?.dex)}) · Gross GEX {money(level?.gex)} per 1% move ({pct(change?.gex)})</p>
                    <p>Net Drift {money(flow?.net,true)} · Calls {money(flow?.calls,true)} · Puts {money(flow?.puts,true)} · Estimated Delta Flow {money(flow?.deltaUsd,true)}</p>
                    <p>{flow ? flow.matched+' of '+flow.trades+' ordinary trades priced · '+money(flow.excluded)+' block / combo premium' : 'No eligible trade details'} · Held 7d {held?held.held+' of '+held.tests:'—'}</p>
                </div>}
            </div>;
        })}
        <p className="mw-foot">Experimental · {!verified ? 'Waiting for verified strike flow.' : !tape ? 'Waiting for aligned Binance bars.' :
            'Window ends '+new Date(window.end).toISOString().slice(11,16)+' UTC.'}
            {warm && ' Changes need 15 min of matching snapshots.'}</p>
        {!compact && <details className="wall-note"><summary>Metric definitions and rules</summary>
            <p>Strength is gross gamma exposure relative to the largest wall on each side, out of 100. Percentages below GEX, OI and DEX show their 15-minute changes. Building or unwinding means OI, gross DEX and GEX all rose or fell together. These changes describe positioning, not dealer direction.</p>
            <p>Pressure requires matching strike premium, estimated Delta Flow and venue CVD. A tested move requires an approach from the correct side and two later closes outside ±0.1%. Tested moves take priority. Otherwise the nearest displayed call above and put below spot must agree when both exist.</p>
            <p>Each strike combines both option types across the selected expiries. Delta Flow uses trade IV and index as a forward proxy, excluding combinations and blocks. Missing IV suppresses the estimate. Three ordinary prints and 20% net imbalances are experimental screens. Tap a strike for evidence. No forecast or order is generated.</p>
        </details>}
    </div>;
}
