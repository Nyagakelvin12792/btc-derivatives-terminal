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
