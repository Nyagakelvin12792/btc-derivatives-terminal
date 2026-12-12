import { test, expect } from '@playwright/test';
test('multiple studies, comparison grid and saved panes', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.setViewportSize({ width: 1600, height: 1000 });
    await page.route('**/*', (r) => {
        const u = new URL(r.request().url());
        return (['localhost', '127.0.0.1'].includes(u.hostname) && !u.pathname.startsWith('/api/')) ||
            r.request().isNavigationRequest()
            ? r.continue()
            : r.abort();
    });
    await page.addInitScript(() =>
        localStorage.setItem('btc-terminal-ui-v1', JSON.stringify({ version: 2, state: { dataMode: 'DEMO' } })),
    );
    await page.goto('/');
    await page.getByText('Net Drift ▾', {exact:true}).click();
    const drift = page.getByLabel('Floating Net Drift', {exact:true});
    await expect(drift.getByText(/Switch to Live/)).toBeVisible();
    await drift.getByRole('button', {name:'Expand'}).click();
    await expect(drift.getByRole('button', {name:'Compact'})).toBeVisible();
    await drift.getByRole('button', {name:'Dock below'}).click();
    await expect(drift).toHaveCount(0);
    await expect(page.getByTestId('net-drift-panel').first()).toBeVisible();
    const menu = page.locator('summary').filter({ hasText: 'Objects' });
    const box = menu.locator('..');
    const click = (name: string) => box.getByRole('button', { name, exact: true }).click();
    for (const [i, label] of [
        'Anchored VWAP',
        'Anchored VWAP',
        'Anchored VWAP',
        'Anchored VWAP',
        'Anchored VWAP',
        'Volume Profile',
        'Delta Profile',
        'TPO',
    ].entries()) {
        await menu.click();
        await box
            .getByText('+ ' + label, { exact: false })
            .first()
            .click();
        await page.mouse.click(620 + i * 32, 310);
    }
    const read = () => page.evaluate(() => JSON.parse(localStorage.getItem('btc-extra-anchors-v1') || '[]'));
    await expect.poll(async () => (await read()).length).toBe(8);
    await menu.click();
    await box.getByRole('button', {name:'Settings',exact:true}).first().click();
    const modal = page.getByRole('dialog');
    await modal.getByRole('combobox',{name:'Source',exact:true}).selectOption('OPEN');
    await page.keyboard.press('Escape');
    await expect.poll(async () => (await read())[0].av.priceSource).toBe('OPEN');
    expect((await read())[1].av.priceSource).not.toBe('OPEN');
    await menu.click();
    const saved = await read();
    for (const name of ['1D', '4H', '15m', '5m']) {
        await page.getByRole('button', { name, exact: true }).first().click();
        await expect.poll(read).toEqual(saved);
    }
    await menu.click();
    await box.getByText('Chart layout and stacked panels').click();
    await click('CVD');
    await click('DELTA');
    await click('TDI');
    await click('NET_DRIFT');
    await click('4 charts');
    await expect(page.getByLabel('Comparison chart', { exact: true })).toHaveCount(3);
    await page.reload();
    await expect(page.getByLabel('Comparison chart', { exact: true })).toHaveCount(3);
    await expect.poll(read).toEqual(saved);
    for (const k of ['CVD', 'DELTA', 'TDI', 'NET_DRIFT'])
        await expect(page.locator('[data-study="' + k + '"]').first()).toBeAttached();
    await menu.click();
    await box.getByText('Chart layout and stacked panels').click();
    await click('1 chart');
    await expect(page.getByLabel('Comparison chart', { exact: true })).toHaveCount(0);
    expect(errors).toEqual([]);
});

test('linked copies move and undo as one operation', async ({ page }) => {
    await page.setViewportSize({ width: 1600, height: 1000 });
    await page.route('**/*', (r) => {
        const u = new URL(r.request().url());
        return ['localhost', '127.0.0.1'].includes(u.hostname) && !u.pathname.startsWith('/api/')
            ? r.continue()
            : r.abort();
    });
    await page.addInitScript(() =>
        localStorage.setItem('btc-terminal-ui-v1', JSON.stringify({ version: 2, state: { dataMode: 'DEMO' } })),
    );
    await page.goto('/');
    const menu = page.locator('summary').filter({ hasText: 'Objects' });
    const box = menu.locator('..');
    const click = (name: string) => box.getByRole('button', { name, exact: true }).first().click();
    const read = () =>
        page.evaluate(
            () => JSON.parse(localStorage.getItem('btc-extra-anchors-v1') || '[]') as { time: number; group: string }[],
        );
    await menu.click();
    await click('+ Anchored VWAP · center line');
    await page.mouse.click(720, 300);
    await menu.click();
    await click('Link profile');
    await click('Copy group');
    await expect.poll(read).toHaveLength(4);
    const before = await read();
    expect(before[0].group).not.toEqual(before[2].group);
    await click('Move');
    await page.mouse.click(550, 300);
    await expect.poll(async () => (await read())[0].time).not.toEqual(before[0].time);
    const after = await read();
    expect(after[0].time).toEqual(after[1].time);
    expect(after.slice(2)).toEqual(before.slice(2));
    await menu.click();
    await click('Undo study edit');
    await expect.poll(read).toEqual(before);
    await click('Move');
    await page.keyboard.press('Escape');
    await expect(page.getByText('Select an anchor candle · Cancel')).toHaveCount(0);
    expect(await read()).toEqual(before);
});

test('cross-chart drawing copies survive reload and replay entry', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.setViewportSize({ width: 1600, height: 1000 });
    await page.route('**/*', (r) => {
        const u = new URL(r.request().url());
        return ['localhost', '127.0.0.1'].includes(u.hostname) && !u.pathname.startsWith('/api/')
            ? r.continue()
            : r.abort();
    });
    await page.addInitScript(() => {
        localStorage.setItem('btc-terminal-ui-v1', JSON.stringify({ version: 2, state: { dataMode: 'DEMO' } }));
        if (!localStorage.getItem('btc-terminal-drawings-v1'))
            localStorage.setItem(
                'btc-terminal-drawings-v1',
                JSON.stringify([
                    {
                        type: 'horizontal',
                        id: 'seed',
                        points: [{ time: 1750000000, price: 67000 }],
                        name: 'Reference',
                        locked: false,
                        hidden: false,
                    },
                ]),
            );
    });
    await page.goto('/');
    const menu = page.locator('summary').filter({ hasText: 'Objects' });
    const box = menu.locator('..');
    await menu.click();
    await box.getByText('Chart layout and stacked panels').click();
    await box.getByRole('button', { name: '2 charts', exact: true }).click();
    await box.getByLabel('Select Reference', { exact: true }).check();
    await box.getByRole('button', { name: 'Copy', exact: true }).first().click();
    await page.getByRole('button', { name: 'Paste into 2' }).click();
    await expect(page.getByLabel('Comparison chart').locator('[data-drawing-type="horizontal"]')).toHaveCount(1);
    await page.reload();
    await expect(page.getByLabel('Comparison chart').locator('[data-drawing-type="horizontal"]')).toHaveCount(1);
    let requests = 0;
    await page.route('**/api/binance/history?*', (r) => {
        const q = new URL(r.request().url()).searchParams;
        const interval = q.get('interval') || '1m';
        const step = Number.parseInt(interval) * (interval.endsWith('m') ? 60 : interval.endsWith('h') ? 3600 : 86400);
        const count = Number(q.get('limit'));
        const start =
            Math.floor(
                (q.has('startTime')
                    ? Number(q.get('startTime')) / 1000
                    : Number(q.get('endTime')) / 1000 - count * step) / step,
            ) * step;
        const candles = Array.from({ length: count }, (_, i) => ({
            time: start + step * i,
            closeTime: (start + step * (i + 1)) * 1000 - 1,
            open: 67000,
            close: 67001,
            high: 67005,
            low: 66995,
            volume: 10,
            quoteVolume: 670000,
            trades: 5,
            takerBuyVolume: 6,
            takerSellVolume: 4,
            delta: 2,
        }));
        requests++;
        return r.fulfill({ json: { candles } });
    });
    const replay = page.getByTestId('toggle-replay-button');
    await replay.click();
    await expect(replay).toHaveAttribute('aria-pressed', 'true');
    await expect.poll(() => requests).toBeGreaterThan(0);
    await expect(page.locator('[data-drawing-type="horizontal"]')).toHaveCount(0);
    await replay.click();
    await expect(replay).toHaveAttribute('aria-pressed', 'false');
    await expect(page.getByLabel('Comparison chart').locator('[data-drawing-type="horizontal"]')).toHaveCount(1);
    expect(errors).toEqual([]);
});
