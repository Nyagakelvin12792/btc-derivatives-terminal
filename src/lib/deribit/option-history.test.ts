import { describe, it, expect, vi, afterEach } from 'vitest';
import { fetchDeribitOptionTradeHistory } from './client.server';
const print = (id: string, ts: number, direction = 'buy') => ({trade_id:id,timestamp:ts,instrument_name:'BTC-25DEC26-60000-C',direction,amount:1,price:.01,index_price:60000});
afterEach(() => vi.unstubAllGlobals());
describe('bounded options history', () => {
 it('deduplicates inclusive page boundaries and honors has_more', async () => {
  const fetcher = vi.fn().mockResolvedValueOnce({ok:true,headers:new Headers({'content-type':'application/json'}),json:async()=>({result:{trades:[print('b',3000),print('a',2000)],has_more:true}})}).mockResolvedValueOnce({ok:true,headers:new Headers({'content-type':'application/json'}),json:async()=>({result:{trades:[print('a',2000),print('z',1000),print('bad',1100,'unknown')],has_more:false}})});
  vi.stubGlobal('fetch',fetcher);
  const result=await fetchDeribitOptionTradeHistory(1000,4000);
  expect(result.complete).toBe(true);expect(result.trades.map(t=>t.tradeId)).toEqual(['z','a','b']);
  expect(fetcher.mock.calls[1][0]).toContain('end_timestamp=2000');
 });
 it('reports incomplete history when pagination cannot advance', async () => {
  vi.stubGlobal('fetch',vi.fn().mockResolvedValue({ok:true,headers:new Headers({'content-type':'application/json'}),json:async()=>({result:{trades:[print('a',4000)],has_more:true}})}));
  expect((await fetchDeribitOptionTradeHistory(1000,4000)).complete).toBe(false);
 });
});

import {clearDeribitOptionChainCacheForTests} from './client.server';
afterEach(clearDeribitOptionChainCacheForTests);
const page=(timestamps:number[],has_more:boolean)=>({ok:true,headers:new Headers({'content-type':'application/json'}),json:async()=>({result:{trades:timestamps.map(t=>print(String(t),t)),has_more}})});
it('preserves a verified recent suffix when older pages fail',async()=>{
    vi.stubGlobal('fetch',vi.fn().mockResolvedValueOnce(page([800000,700000],true)).mockRejectedValueOnce(Error('older page unavailable')));
    const r=await fetchDeribitOptionTradeHistory(0,900000);
    expect(r).toMatchObject({complete:false,coveredFromMs:700001});
    expect(r.trades).toHaveLength(2);
});
it('reuses overlapping history without duplicating recent trades',async()=>{
    const f=vi.fn().mockResolvedValueOnce(page([800000,700000,100000],false)).mockResolvedValueOnce(page([910000,800000,700000],true));
    vi.stubGlobal('fetch',f);
    await fetchDeribitOptionTradeHistory(0,900000);
    const r=await fetchDeribitOptionTradeHistory(20000,920000);
    expect(r).toMatchObject({complete:true,coveredFromMs:20000});
    expect(r.trades.map(t=>t.timestampMs)).toEqual([100000,700000,800000,910000]);
    expect(f).toHaveBeenCalledTimes(2);
});
it('does not mark unparseable pages as quiet',async()=>{
    vi.stubGlobal('fetch',vi.fn().mockResolvedValueOnce({ok:true,headers:new Headers({'content-type':'application/json'}),json:async()=>({result:{trades:[print('x',500,'unknown')],has_more:false}})}));
    expect((await fetchDeribitOptionTradeHistory(0,1000)).coveredFromMs).toBeNull();
});
it('routes closed days to the archive without contaminating the rolling cache',async()=>{
 const f=vi.fn().mockResolvedValueOnce(page([800000,700000],false)).mockResolvedValueOnce(page([910000,700000],true)).mockResolvedValueOnce(page([700000,400000],false));
 vi.stubGlobal('fetch',f);
 await fetchDeribitOptionTradeHistory(0,900000,true);
 const live=await fetchDeribitOptionTradeHistory(0,920000);
 expect(new URL(f.mock.calls[0][0]).hostname).toBe('history.deribit.com');
 expect(new URL(f.mock.calls[1][0]).hostname).toBe('www.deribit.com');
 expect(live.trades.map(t=>t.timestampMs)).toEqual([400000,700000,910000]);
});
it('revisits older pages for delayed block trades despite continuous overlap',async()=>{
 const f=vi.fn().mockResolvedValueOnce(page([800000,100000],false))
 .mockResolvedValueOnce(page([1000000,700000],true))
 .mockResolvedValueOnce(page([1100000,700000],true))
 .mockResolvedValueOnce(page([700000,150000,100000],false));
 vi.stubGlobal('fetch',f);
 await fetchDeribitOptionTradeHistory(0,900000);
 await fetchDeribitOptionTradeHistory(0,1050000);
 const revised=await fetchDeribitOptionTradeHistory(0,1200000);
 expect(revised.trades.map(t=>t.timestampMs)).toContain(150000);
 expect(f).toHaveBeenCalledTimes(4);
});
