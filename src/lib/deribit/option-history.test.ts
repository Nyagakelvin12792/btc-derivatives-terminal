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
