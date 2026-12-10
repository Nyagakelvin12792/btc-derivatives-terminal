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

test('phone ticket collapses without losing draft risk and blocks insufficient margin',async({page})=>{
    await page.setViewportSize({width:390,height:844});
    await page.addInitScript(()=>localStorage.setItem('btc-terminal-ui-v1',JSON.stringify({version:2,state:{dataMode:'DEMO'}})));
    await page.goto('/');
    await page.getByTestId('toggle-order-ticket').click();
    await page.getByPlaceholder('Set risk once').fill('1');
    await page.getByRole('button',{name:/Collapse to adjust chart/}).click();
    await expect(page.getByLabel('Draft Stop')).toBeVisible();
    await page.getByRole('button',{name:/Show ticket/}).click();
    await expect(page.getByPlaceholder('Set risk once')).toHaveValue('1');
    await page.getByTestId('sim-sl-input').fill('67900');
    await page.getByLabel('Simulated leverage').fill('1');
    await expect(page.getByTestId('submit-sim-order-btn')).toBeDisabled();
    await expect(page.getByText(/Insufficient margin or invalid leverage/)).toBeVisible();
});
