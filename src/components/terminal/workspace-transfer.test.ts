import {it,expect,vi,afterEach} from 'vitest';
import {chartSnapshot,restoreChart,validateLayout} from './workspace-transfer';
afterEach(()=>vi.unstubAllGlobals());
const ui='btc-terminal-ui-v1';
const layout='btc-chart-layout-b1';
const base={[ui]:'{"state":{}}',[layout]:'{"grid":4,"stack":["CVD"],"sizes":{},"intervals":{"2":"4H"}}'};
it('excludes private and execution storage, preserves grid and tiles and rolls back a failed import',()=>{
    const store:Record<string,string>={...base,'btc-tile-scale:2':'{}','btc-drift-days':'0','auth':'private','btc-terminal-prop-simulator-v1':'{}'};
    vi.stubGlobal('localStorage',Object.assign(store,{
        getItem:(k:string)=>store[k]??null,
        setItem:(k:string,v:string)=>{store[k]=v},
        removeItem:(k:string)=>{delete store[k]},
    }));
    const copy=chartSnapshot();
    expect(copy).not.toHaveProperty('auth');
    expect(copy).not.toHaveProperty('btc-terminal-prop-simulator-v1');
    expect(copy['btc-tile-scale:2']).toBe('{}');
    validateLayout(copy);
    expect(()=>restoreChart({...copy,[layout]:null,'btc-template-b1:temp':'{}'},'previous',()=>{throw Error('conflict')})).toThrow();
    expect(chartSnapshot()).toEqual(copy);
    restoreChart({[ui]:'{}'},'old');
    expect(store[layout]).toBe(base[layout]);
});
it('rejects unknown keys, invalid intervals and non-finite study coordinates',()=>{
    expect(()=>validateLayout({...base,auth:'{}'})).toThrow();
    expect(()=>validateLayout({...base,[layout]:base[layout].replace('4H','bad')})).toThrow();
    expect(()=>validateLayout({...base,'btc-extra-anchors-v1':'[{"id":"a","time":null}]'})).toThrow();
});
