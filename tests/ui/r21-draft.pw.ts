import {test,expect} from '@playwright/test';

test('draft stop drag resizes before explicit placement',async ({page})=>{
    await page.addInitScript(()=>localStorage.setItem('btc-terminal-ui-v1',JSON.stringify({version:2,state:{dataMode:'DEMO'}})));
    await page.goto('/');
    await page.getByTestId('toggle-order-ticket').click();
    await page.getByPlaceholder('Set risk once').fill('1');
    const qty=page.getByTestId('sim-qty-input');
    await expect.poll(async()=>Number(await qty.inputValue())).toBeGreaterThan(0);
    const before=Number(await qty.inputValue());
    const stop=page.getByLabel('Draft Stop');
    const box=await stop.boundingBox();
    if(!box) throw Error('Missing stop handle');
    await page.mouse.move(box.x+10,box.y+8);
    await page.mouse.down();
    await page.mouse.move(box.x+10,box.y+28,{steps:8});
    await page.mouse.up();
    await expect(page.getByTestId('sim-sl-input')).not.toHaveValue('');
    await expect.poll(async()=>Number(await qty.inputValue())).toBeLessThan(before);
    await expect(page.getByTestId('submit-sim-order-btn')).toBeEnabled();
});
