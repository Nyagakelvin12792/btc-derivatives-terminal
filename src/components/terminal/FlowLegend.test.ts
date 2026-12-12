import {describe,it,expect} from 'vitest';
import {flowFlags,priceAt} from './FlowLegend';

describe('shared flow legend',()=>{
    it('starts with all four and accepts independent switches',()=>{
        expect(flowFlags({})).toEqual({Net:true,Calls:true,Puts:true,Price:true});
        expect(flowFlags({showCalls:false,showPriceOverlay:false})).toEqual({Net:true,Calls:false,Puts:true,Price:false});
        expect(flowFlags({showNet:false,showPuts:false})).toEqual({Net:false,Calls:true,Puts:false,Price:true});
    });
    it('honors the saved group switch',()=>{
        expect(flowFlags({showCallPutBreakdown:false})).toEqual({Net:true,Calls:false,Puts:false,Price:true});
    });
    it('uses only the matching minute and leaves missing minutes blank',()=>{
        const bars=[{time:60,close:41000},{time:180,close:42000}];
        expect([59,60,119,120,179,180,240].map(t=>priceAt(bars,t))).toEqual([null,41000,41000,null,null,42000,null]);
    });
});
