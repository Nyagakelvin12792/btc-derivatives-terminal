import {it,expect} from 'vitest';
import {calculateDevelopingVolumeProfile as profile} from './volume-profile';
it('future extremes do not change earlier auction levels',()=>{
 const bars=[100,103,107,109].map((open,time)=>({time,open,high:open+2,low:open-2,close:open,volume:100}));
 const before=profile(bars,0,2);
 expect(before).toHaveLength(3);
 expect(profile([...bars.slice(0,3),{...bars[3],high:5000}],0,3).slice(0,3)).toEqual(before);
});
