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
    await page.getByTestId('right-rail-net-drift-btn').click();
    await page.getByTestId('right-sidebar-net-drift-floating-btn').click();
    const drift = page.getByLabel('Floating Net Drift', { exact: true });
    await expect(drift.getByText(/Switch to Live/)).toBeVisible();
    await drift.getByRole('button', { name: 'Expand' }).click();
    await expect(drift.getByRole('button', { name: 'Compact' })).toBeVisible();
    await drift.getByRole('button', { name: 'Dock below' }).click();
    await expect(drift).toHaveCount(0);
    await expect(page.getByTestId('net-drift-panel').first()).toBeVisible();
    const menu = page.getByTestId('left-rail-objects-btn');
    const box = page.getByTestId('objects-manager-panel');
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
    await box.getByRole('button', { name: 'Settings', exact: true }).first().click();
    const modal = page.getByRole('dialog');
    await modal.getByRole('combobox', { name: 'Source', exact: true }).selectOption('OPEN');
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
    const menu = page.getByTestId('left-rail-objects-btn');
    const box = page.getByTestId('objects-manager-panel');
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
    const menu = page.getByTestId('left-rail-objects-btn');
    const box = page.getByTestId('objects-manager-panel');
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

test('mixed intervals, swing pairs, linked paste, pan and pane drag survive reload', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.setViewportSize({ width: 1720, height: 1150 });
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
    const menu = page.getByTestId('left-rail-objects-btn');
    const box = page.getByTestId('objects-manager-panel');
    const click = (name: string) => box.getByRole('button', { name, exact: true }).first().click();
    const read = () => page.evaluate(() => JSON.parse(localStorage.getItem('btc-extra-anchors-v1') || '[]'));
    await page.getByRole('button', { name: '15m', exact: true }).first().click();
    await menu.click();
    await box.getByText(/Swing anchors ·/).click();
    await box.getByText(/\+ Swing low/).click();
    await expect.poll(read).toHaveLength(2);
    await box
        .getByLabel(/Select Swing low/)
        .first()
        .check();
    await click('Copy selected');
    await box.getByText('Chart layout and stacked panels').click();
    for (const k of ['CVD', 'TDI', 'NET_DRIFT']) await click(k);
    await click('4 charts');
    await menu.click();
    for (const [n, tf] of ['4H', '1D', '5m'].entries()) {
        await page.getByLabel('Chart ' + (n + 2) + ' timeframe').selectOption(tf);
        await expect(page.getByLabel('Comparison chart', { exact: true }).nth(n)).toHaveAttribute('data-interval', tf);
    }
    await page.getByRole('button', { name: 'Paste studies (2)' }).first().click();
    await expect.poll(read).toHaveLength(4);
    const saved = await read();
    expect(saved[2].tile).toBe(2);
    expect(saved[2].group).toEqual(saved[3].group);
    expect(saved[2].group).not.toEqual(saved[0].group);
    await expect(page.getByLabel('Comparison chart', { exact: true }).first()).toHaveAttribute('data-lines', /^[1-9]/);
    const slot = page.locator('[data-pane-slot]');
    const order = () => slot.evaluateAll((nodes) => nodes.map((el) => el.getAttribute('data-pane-slot')));
    const before = await order();
    const handle = page.getByLabel('Drag ' + before[0], { exact: true });
    await handle.dragTo(slot.nth(1));
    await expect.poll(order).not.toEqual(before);
    const after = await order();
    const chart = page.locator('[data-volume-panel="hidden"]').first();
    const bounds = await chart.boundingBox();
    if (!bounds) throw Error('missing main chart');
    const x = bounds.x + bounds.width * 0.48,
        y = bounds.y + bounds.height * 0.5;
    const from = await chart.getAttribute('data-visible-from');
    await page.mouse.move(x, y);
    await page.mouse.down();
    const started = Date.now();
    await page.mouse.move(x + 130, y, { steps: 24 });
    console.log("Four-chart pan, 24 synthetic pointer moves, ms", Date.now() - started);
    await page.mouse.up();
    await expect.poll(() => chart.getAttribute('data-visible-from')).not.toBe(from);
    await page.reload();
    await expect(page.getByLabel('Chart 2 timeframe')).toHaveValue('4H');
    await expect.poll(order).toEqual(after);
    await expect.poll(read).toEqual(saved);
    await menu.click();
    await box.getByLabel('Show on timeframe', { exact: true }).first().selectOption('4H');
    await expect.poll(async () => (await read())[0].onlyTf).toBe('4H');
    await click('Undo study edit');
    await expect.poll(read).toEqual(saved);
    expect(errors).toEqual([]);
});

test('a private layout file restores linked studies in a second browser context', async ({ page, browser }) => {
    const second = await browser.newContext({ viewport: { width: 1600, height: 1000 } });
    try {
        const other = await second.newPage();
        for (const p of [page, other]) {
            await p.route('**/*', (r) => {
                const url = new URL(r.request().url());
                return ['localhost', '127.0.0.1'].includes(url.hostname) && !url.pathname.startsWith('/api/')
                    ? r.continue()
                    : r.abort();
            });
            await p.addInitScript(() => {
                if (!localStorage.getItem('btc-terminal-ui-v1'))
                    localStorage.setItem(
                        'btc-terminal-ui-v1',
                        JSON.stringify({ version: 2, state: { dataMode: 'DEMO' } }),
                    );
            });
            await p.goto('/');
        }
        const menu = page.getByTestId('left-rail-objects-btn');
        await menu.click();
        await page.getByText(/Swing anchors ·/).click();
        await page.getByText(/\+ Swing high/).click();
        await page.getByText('Chart layout and stacked panels').click();
        await page.getByRole('button', { name: '2 charts', exact: true }).click();
        await menu.click();
        await page.getByLabel('Chart 2 timeframe').selectOption('4H');
        await page.getByRole('button', { name: 'Layout', exact: true }).click();
        const download = page.waitForEvent('download');
        await page.getByRole('button', { name: 'Download layout' }).click();
        const file = await (await download).path();
        const read = (p: typeof page) =>
            p.evaluate(() => JSON.parse(localStorage.getItem('btc-extra-anchors-v1') || '[]'));
        const expected = await read(page);
        expect(expected).toHaveLength(2);
        expect(await read(other)).toHaveLength(0);
        other.on('dialog', (d) => d.accept());
        await other.getByRole('button', { name: 'Layout', exact: true }).click();
        await other.locator('dialog[open] input[type=file]').setInputFiles(file);
        await expect(other.getByLabel('Chart 2 timeframe')).toHaveValue('4H', { timeout: 12000 });
        await expect.poll(() => read(other)).toEqual(expected);
    } finally {
        await second.close();
    }
});
