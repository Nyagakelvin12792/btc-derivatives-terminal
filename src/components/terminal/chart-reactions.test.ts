import {expect,it} from 'vitest';
import {candleSamples,context} from './chart-reactions';
it('keeps only actual 4H slots, including partial candles and missing history',()=>{
 const rows=[1,2,3,4,5,8,12].map(h=>({time:h*3600,value:h}));
 expect(candleSamples(rows,[0,14400,43200],14400)).toEqual([{time:0,value:3},{time:14400,value:5},{time:43200,value:12}]);
 expect(rows[2].time).toBe(10800);
});
it('requires measured opposing aggression for absorption',()=>{
 const e={markerCode:'B-ABS',contributingLevels:[{source:'OPTIONS_PUT'},{source:'VAL'},{source:'AVWAP'}],currentVisit:{dataSource:'AGG_TRADE_LIVE',tradeCount:12,aggressiveBuyBtc:1,aggressiveSellBtc:4}} as unknown as Parameters<typeof context>[0];
 expect(context(e)).toMatchObject({eligible:true,highlight:true,rank:7});
 e.currentVisit.dataSource='BAR_APPROXIMATION';
 expect(context(e).eligible).toBe(false);
});
it('excludes later VWAP observations inside a developing replay candle',()=>{
 expect(candleSamples([{time:3600,value:10},{time:7200,value:20}],[0],14400,3600)).toEqual([{time:0,value:10}]);
});
