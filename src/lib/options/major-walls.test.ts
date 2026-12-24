import { it, expect } from 'vitest';
import type { DeribitOptionTrade } from '../deribit/client.server';
import type { Lab } from './options-lab';
import { rankOptionSnapshot, observedCallTests } from './call-walls';
import { wallFlows, wallRead, sampleFrames, exposureFrame, compareFrame, panelBias, positioning, type Side } from './major-walls';

const end=Date.UTC(2026,11,23,14), expiry='25DEC26', exp=new Set([expiry]);
const print:DeribitOptionTrade={tradeId:'1',optionType:'call',direction:'buy',premiumUsd:1000,priceBtc:.02,
    amountBtc:1,indexPriceUsd:50000,ivPct:50,timestampMs:end-60000,strike:50000,expiryStr:expiry,instrumentName:'BTC-25DEC26-50000-C'};
function flow(...trades: Partial<DeribitOptionTrade>[]) {
    return wallFlows(trades.map((x,i)=>({...print,tradeId:String(i),...x})),exp,end).rows[0];
}
it('uses the closed window, exact strike and active expiration',()=>{
    const data=wallFlows([print,{...print,strike:51000},{...print,expiryStr:'24DEC26'},
        {...print,timestampMs:end},{...print,timestampMs:end-900001},{...print,timestampMs:end-900000}],exp,end);
    expect(data.rows.map(r=>[r.strike,r.trades])).toEqual([[50000,2],[51000,1]]);
});
it('estimates signed USD delta with contemporaneous IV and index across all four sides',()=>{
    const call=flow({}).deltaUsd!;
    expect(call).toBeGreaterThan(25000);
    expect(call).toBeLessThan(26000);
    expect(flow({direction:'sell'}).deltaUsd).toBeCloseTo(-call);
    expect(flow({optionType:'put'}).deltaUsd).toBeCloseTo(call-50000);
    expect(flow({optionType:'put',direction:'sell'}).deltaUsd).toBeCloseTo(50000-call);
    expect(flow({indexPriceUsd:48000}).deltaUsd).toBeLessThan(call);
});
it('keeps excluded premium for parity and withholds incomplete flow',()=>{
    expect(flow({combo:true},{block:true},{})).toMatchObject({net:3000,excluded:2000,trades:1,matched:1});
    expect(flow({ivPct:0},{},{})).toMatchObject({matched:2,deltaUsd:null});
    expect(flow({ivPct:NaN}).deltaUsd).toBeNull();
});
function tape(side:Side,d:number) {
    const bars=Array.from({length:15},(_,i)=>{
        const close=50000+(i<12?(side==='call'?-200:200):i===12?0:d*250);
        return {open:close,high:close+1,low:close-1,close,volume:2,delta:d,time:i,closeTime:i,
            takerBuyVolume:1,takerSellVolume:1,quoteVolume:0,trades:1};
    });
    return {bars,close:bars[14].close,delta:15*d};
}
const positive=flow({},{},{}),negative=flow(...Array(3).fill({optionType:'put'}));
for(const side of ['call','put'] as const) {
    it('matches confirmed moves from the correct side for '+side,()=>{
        expect(wallRead(side,50000,positive,tape(side,1)).label).toBe(side==='call'?'Broke above':'Bounced');
        expect(wallRead(side,50000,negative,tape(side,-1)).label).toBe(side==='call'?'Rejected':'Broke below');
        expect(wallRead(side,50000,negative,tape(side,1)).label).toBe('Mixed');
    });
}
it('separates sparse, unavailable, misaligned, balanced, conflicting and incomplete evidence',()=>{
    const bars=tape('call',1);
    const read=(f:typeof positive|null|undefined)=>wallRead('call',50000,f,bars).label;
    expect(read(undefined)).toBe('No trades');
    expect(read(null)).toBe('Waiting');
    expect(read(flow({}))).toBe('Thin');
    expect(read({...positive,strike:51000})).toBe('Waiting');
    expect(read({...positive,deltaUsd:-positive.deltaUsd!})).toBe('Mixed');
    expect(read({...positive,net:0})).toBe('Balanced');
    expect(read({...positive,deltaUsd:null})).toBe('Partial');
    expect(wallRead('call',50000,positive,null).direction).toBe(0);
});
it('uses net drift and CVD once per strike, never adds duplicate votes or ignores conflict',()=>{
    const row=(side:Side,f:typeof positive,d:number)=>({side,strike:50000,read:wallRead(side,50000,f,tape(side,d))});
    expect(panelBias([row('put',positive,1)],50000).label).toBe('Bullish');
    expect(panelBias([row('call',negative,-1)],50000).label).toBe('Bearish');
    expect(panelBias([row('put',positive,1),row('call',negative,-1)],50000).label).toBe('Mixed');
    expect(panelBias([],50000).label).toBe('No clear bias');
});
const snapshot=(m:number,scope='ALL',oi=10)=>{
    const factors=[0,1].map(flag=>[50000,flag,Date.UTC(2026,11,25,8),flag?20:oi,.5,1,2/365]);
    const lab={spot:50000,factors,asOf:end+m*60000} as Lab;
    return exposureFrame(lab,rankOptionSnapshot(lab,scope)!,scope);
};
it('separates call and put OI, DEX and GEX, requires comparable histories',()=>{
    const first=snapshot(0),latest=snapshot(15,'ALL',12);
    let history=[first];
    for(let i=1;i<=15;i++)history=sampleFrames(history,snapshot(i));
    const diff=compareFrame(latest,history,'call/50000');
    expect(diff?.oi).toBeCloseTo(20);
    expect(diff?.dex).toBeCloseTo(20);
    expect(diff?.gex).toBeCloseTo(20);
    expect(positioning(diff)).toBe('Building');
    expect(compareFrame(latest,history,'put/50000')?.oi).toBe(0);
    expect(compareFrame(snapshot(14),history,'call/50000')).toBeNull();
    expect(sampleFrames([first],snapshot(2))).toHaveLength(1);
    expect(sampleFrames([first],snapshot(1,'7D'))).toHaveLength(1);
    latest.levels['call/50000'].contracts='roll';
    expect(compareFrame(latest,history,'call/50000')).toBeNull();
});
it('does not mix put history into call history',()=>{
    const e={wallType:'PUT_IV_WALL',source:'OBSERVED_OI',reaction:'BOUNCE',touchedAtMs:end-1000,
        timestampMs:end,wallStrike:50000,movePct:2} as const;
    expect(observedCallTests([e],end,'put').get(50000)).toEqual({held:1,tests:1});
    expect(observedCallTests([e],end).size).toBe(0);
});
