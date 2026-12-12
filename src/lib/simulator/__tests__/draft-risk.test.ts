import {it,expect} from 'vitest';
import {computeAvailableRiskAndSize as size,createInitialPropSimulatorRoot,placeSimulatorOrder} from '../prop-firm-engine';

const root=createInitialPropSimulatorRoot();
const base={evalState:root.activeEvaluation,markPrice:50000,entryPrice:50000,requestedRiskPct:1};
for(const side of ['LONG','SHORT'] as const) for(const orderType of ['MARKET','LIMIT','STOP'] as const){
    it(side+' '+orderType+' sizes down, includes costs and rechecks placement',()=>{
        const sign=side==='LONG'?1:-1;
        const stopPrice=50000-sign*100;
        const draft={...base,side,orderType,stopPrice};
        const q=size(draft);
        const entry=50000+sign*50000*({MARKET:.00015,LIMIT:0,STOP:.00025}[orderType]);
        const exit=stopPrice*(1-sign*.00025);
        const loss=sign*(entry-exit)+entry*(orderType==='LIMIT'?.0002:.0005)+exit*.0005;
        expect(q.recommendedQuantityBtc*loss).toBeLessThanOrEqual(100);
        expect((q.recommendedQuantityBtc+.0001)*loss).toBeGreaterThan(100);
        expect(size({...draft,stopPrice:50000-sign*500}).recommendedQuantityBtc).toBeLessThan(q.recommendedQuantityBtc);
        expect(size({...draft,stopPrice:50000+sign*100}).recommendedQuantityBtc).toBe(0);
        const order={side,orderType,marketPrice:orderType==='STOP'?50000-sign*10:50000,
            limitOrStopPrice:50000,stopPrice,requestedRiskPct:1,plannedRiskUsd:q.plannedLossUsd,quantityBtc:q.recommendedQuantityBtc};
        expect(placeSimulatorOrder(root,{...order,quantityBtc:1}).receipt.status).toBe('REJECTED');
        const result=placeSimulatorOrder(root,order);
        expect(result.receipt.status).toBe(orderType==='MARKET'?'FILLED':'WORKING');
        expect(size({...draft,evalState:result.state.activeEvaluation}).reservedRiskUsd).toBeGreaterThan(0);
    });
}
it('rejects zero distance and invalid risk',()=>{
    expect(size({...base,stopPrice:50000}).recommendedQuantityBtc).toBe(0);
    for(const requestedRiskPct of [0,-1,NaN,Infinity]) expect(size({...base,stopPrice:49000,requestedRiskPct}).recommendedQuantityBtc).toBe(0);
});

import {evaluateMarketPriceTick} from '../prop-firm-engine';
for (const side of ['LONG','SHORT'] as const) {
    const sign=side==='LONG'?1:-1;
    const stopPrice=50000-sign*100;
    const q=size({...base,side,stopPrice,orderType:'STOP'});
    const pending=placeSimulatorOrder(root,{side,orderType:'STOP',marketPrice:50000-sign*10,
        limitOrStopPrice:50000,stopPrice,requestedRiskPct:1,quantityBtc:q.recommendedQuantityBtc,
        plannedRiskUsd:q.plannedLossUsd,timestampMs:root.activeEvaluation.startedAtMs+1}).state;
    const timestampMs=root.activeEvaluation.startedAtMs+2;
    it(side+' cancels a gap beyond approved risk without a simulated fill',()=>{
        const price=50000+sign*200;
        const next=evaluateMarketPriceTick(pending,{price,timestampMs,tradeSequence:[{price,timestampMs}]}).activeEvaluation;
        expect(next.workingOrders).toHaveLength(0);
        expect(next.fills).toHaveLength(0);
        expect(next.riskCancellations).toHaveLength(1);
    });
    it(side+' preserves approved size at the expected trigger',()=>{
        const next=evaluateMarketPriceTick(pending,{price:50000,timestampMs}).activeEvaluation;
        expect(next.openPositions[0].quantityBtc).toBe(q.recommendedQuantityBtc);
    });
}

import {estimateDraftEconomics,draftMargin,updateOpenPositionBrackets} from '../prop-firm-engine';

it('prices both target and stop with distinct fees and adverse market slippage',()=>{
    const q=estimateDraftEconomics(50000,49500,51000,'LONG','MARKET',1);
    expect(q.fill).toBeCloseTo(50007.5);
    expect(q.reward).toBeCloseTo(51000-50007.5-50007.5*.0005-51000*.0002);
    expect(q.loss).toBeCloseTo(50007.5*1.0005-49500*.99975*.9995);
    expect(q.ratio).toBeCloseTo(q.reward!/q.loss);
    expect(estimateDraftEconomics(50000,50500,null,'SHORT','LIMIT',1).ratio).toBeNull();
});

it('blocks insufficient margin without changing risk size and preserves original R after a stop edit',()=>{
    const q=size({...base,stopPrice:49900});
    const order={side:'LONG' as const,orderType:'MARKET' as const,marketPrice:50000,stopPrice:49900,
        requestedRiskPct:1,quantityBtc:q.recommendedQuantityBtc,plannedRiskUsd:q.plannedLossUsd};
    for(const leverage of [0,1,101,NaN]) expect(placeSimulatorOrder(root,{...order,leverage}).receipt.status).toBe('REJECTED');
    const filled=placeSimulatorOrder(root,{...order,leverage:5}).state;
    const pos=filled.activeEvaluation.openPositions[0];
    expect(pos.quantityBtc).toBe(q.recommendedQuantityBtc);
    expect(draftMargin(filled.activeEvaluation,50000,50000,.5,5,0).allowed).toBe(false);
    const amended=updateOpenPositionBrackets(filled,{positionId:pos.id,stopPrice:49950});
    expect(amended.activeEvaluation.openPositions[0].plannedRiskUsd).toBe(q.plannedLossUsd);
});

it('rejects targets inside estimated costs',()=>{
    const q=size({...base,stopPrice:49900});
    expect(placeSimulatorOrder(root,{side:'LONG',orderType:'MARKET',marketPrice:50000,stopPrice:49900,targetPrice:50010,
        requestedRiskPct:1,quantityBtc:q.recommendedQuantityBtc,plannedRiskUsd:q.plannedLossUsd}).receipt.status).toBe('REJECTED');
});
