import {test,expect} from '@playwright/test';

test('additional VWAP anchors survive reload and move independently',async({page})=>{
    await page.setViewportSize({width:1600,height:1000});
    await page.addInitScript(()=>localStorage.setItem('btc-terminal-ui-v1',JSON.stringify({version:2,state:{dataMode:'DEMO'}})));
    await page.goto('/');
    const menu=page.locator('summary').filter({hasText:'Objects'});
    const read=()=>page.evaluate(()=>JSON.parse(localStorage.getItem('btc-extra-anchors-v1') || '[]') as {id:string,time:number}[]);
    for(const x of [700,800]){
        await menu.click();
        await page.getByText('+ Anchored VWAP · center line').click();
        await page.mouse.click(x,320);
    }
    await expect.poll(read).toHaveLength(2);
    const before=await read();
    expect(before[0].id).not.toBe(before[1].id);
    await page.reload();
    await menu.click();
    await expect.poll(read).toEqual(before);
    await page.getByRole('button',{name:'Move',exact:true}).first().click();
    await page.mouse.click(630,320);
    await expect.poll(async()=>(await read())[0].time).not.toBe(before[0].time);
    expect((await read())[1]).toEqual(before[1]);
});
