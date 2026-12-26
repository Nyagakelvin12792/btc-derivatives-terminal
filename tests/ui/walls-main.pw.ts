import { expect, test } from '@playwright/test';
test('major walls combine puts and calls with venue volume and validate only prospective wall touches', async ({
    page,
}) => {
    await page.routeWebSocket('wss://**/*', (ws) => ws.close());
    const demo = await (await page.request.get('/api/deribit?mode=demo')).json();
    const now = Math.floor(Date.now() / 60000) * 60000 + 20000,
        end = now - 20000;
    await page.clock.setFixedTime(new Date(now));
    const expiry = new Date(now + 43200000);
    const code =
        expiry.getUTCDate() +
        expiry.toLocaleString('en-US', { month: 'short', timeZone: 'UTC' }).toUpperCase() +
        String(expiry.getUTCFullYear()).slice(2);
    const strikes = [52000, 51000, 50000, 49000];
    const rows = strikes.map((strike, i) => ({
        strike,
        trades: 7,
        matched: 7,
        excluded: 0,
        net: 80000 + i * 10000,
        gross: 140000,
        calls: 100000 + i * 10000,
        puts: 20000,
        deltaUsd: 2550000 + i * 200000,
        grossDelta: 3100000 + i * 200000,
    }));
    const candles = Array.from({ length: 15 }, (_, i) => {
        const close = i === 12 ? 50000 : 50200;
        return {
            time: end / 1000 - (15 - i) * 60,
            closeTime: end - (14 - i) * 60000 - 1,
            low: close - 15,
            high: close + 15,
            close,
            open: close,
            delta: 12,
            volume: 25,
            takerBuyVolume: 18.5,
            takerSellVolume: 6.5,
            trades: 50,
            quoteVolume: 1250000,
        };
    });
    demo.dataMode = 'LIVE';
    Object.assign(demo.lab, {
        asOf: now,
        spot: 50200,
        terms: [{ ...demo.lab.terms[0], expiry: code }],
        factors: strikes.map((k, i) => [k, Number(i >= 2), +expiry, 1000 + i * 500, 0.52, 1, 0.5 / 365]),
    });
    demo.lab.factors.push([50000, 0, +expiry, 350, 0.52, 1, 0.5 / 365]);
    await page.route('**/api/**', (route) => {
        const url = new URL(route.request().url());
        if (url.pathname === '/api/deribit') return route.fulfill({ json: demo });
        if (url.pathname === '/api/options/net-drift')
            return route.fulfill({
                json: {
                    fetchedAt: new Date(now).toISOString(),
                    dteBucket: '0D',
                    wallFlows15m: { end, expiries: [code], rows },
                },
            });
        if (url.pathname === '/api/binance/history' && url.searchParams.get('limit') === '180')
            return route.fulfill({
                json: {
                    symbol: 'BTCUSDT',
                    source: url.searchParams.get('venue'),
                    interval: '1m',
                    timestamp: new Date(now).toISOString(),
                    dataMode: 'LIVE',
                    candles,
                },
            });
        return route.fulfill({ json: {} });
    });
    await page.addInitScript(() => {
        localStorage.setItem(
            'btc-terminal-ui-v1',
            JSON.stringify({
                version: 2,
                state: { dataMode: 'LIVE', activeWorkspace: 'MARKET STRUCTURE', dteFilter: '0D' },
            }),
        );
    });
    await page.goto('/');
    await page.getByRole('button', { name: 'Major Walls', exact: true }).click();
    const panel = page.locator('.wm-panel .mw');
    await expect(panel).toContainText('Bullish');
    await expect(panel).toContainText('180.0 BTC');
    await expect(panel).toContainText('Up pressure');
    await expect(panel.getByRole('button', { name: 'put 50000 Bounced' })).toBeVisible();
    await expect(panel).toContainText('Collecting');
    await expect(panel).toContainText('+$2.95M');
    const put = panel.getByRole('button', { name: 'put 50000 Bounced' });
    await expect(put.locator('.mw-delta')).toHaveText(/^-0\.4[0-9]{2}—$/);
    await expect(put.locator('.mw-call-oi')).toContainText('350');
    await expect(put.locator('.mw-put-oi')).toContainText('2,000');
    const why = panel.getByRole('button', { name: 'Why this bias?' });
    const explanation = page.getByRole('dialog', { name: 'Bullish bias' });
    await why.click();
    await expect(explanation).toContainText('bounced off the $50,000 put wall');
    await expect(explanation).toContainText('+$2.95M');
    await expect(explanation).toContainText('Put delta is -0.');
    await expect(explanation).toContainText('call OI is 350 BTC and put OI is 2,000 BTC');
    await expect(explanation).toContainText('180.0 BTC');
    await expect(explanation).toContainText('$49,950–$50,050');
    await expect(explanation).toContainText('$51,000');
    await expect(explanation).toContainText('comparable 15-minute snapshot is missing');
    await page.keyboard.press('Escape');
    await expect(explanation).not.toBeVisible();
    await expect(why).toBeFocused();
    await page.setViewportSize({ width: 390, height: 844 });
    await why.click();
    await expect(explanation).toBeVisible();
    expect(await explanation.evaluate((el) => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
    await explanation.getByRole('button', { name: 'Close explanation' }).click();
    await panel.getByRole('button', { name: 'put 50000 Bounced' }).click();
    await expect(panel).toContainText('7 of 7 ordinary trades');
    await expect(panel).toContainText('Gross DEX');
    await expect(put.locator('.mw-delta')).toBeVisible();
    await expect(put.locator('.mw-mini')).toContainText('Call OI 350');
    await expect(put.locator('.mw-mini')).toContainText('Put OI 2,000');
    await expect(panel.locator('.mw-expiries')).toContainText(new Date(+expiry).toISOString().slice(0, 10));
    expect(await panel.evaluate((el) => el.scrollWidth <= el.clientWidth + 1)).toBe(true);

    const sheet = page.getByRole('dialog', { name: 'Major Walls' });
    const validation = sheet.getByRole('button', { name: 'Validation' });
    await validation.click();
    await expect(sheet).toContainText('0 paired tests');
    await expect(sheet).toContainText('Last sample');
    await expect(sheet).toContainText('Monitoring live walls');
    await expect(sheet.getByRole('button', { name: 'Export tests' })).toBeDisabled();
    await sheet.getByLabel('Wall side').selectOption('put');
    await sheet.getByLabel('Outcome horizon').selectOption('2');
    await sheet.getByLabel('Validation study').selectOption('absorption');
    await expect(sheet).toContainText('Matched frequency');
    await sheet.getByLabel('Validation study').selectOption('persistence');
    await expect(sheet).toContainText('Top-two presence');
    await sheet.getByLabel('Validation study').selectOption('dominance');
    await expect(sheet).toContainText('percentage lead');
    await sheet.getByLabel('Validation study').selectOption('migration');
    await expect(sheet).toContainText('OI-weighted average strikes');
    await sheet.getByLabel('Validation study').selectOption('range');
    await sheet.getByText('Consolidation calibration', {exact:false}).click();
    await expect(sheet.getByText('Forecast band')).toBeVisible();
    await sheet.getByLabel('Validation study').selectOption('strength');
    await sheet.getByLabel('Flow agreement').selectOption('Divergent');
    await sheet.getByLabel('Time to expiry').selectOption('2');
    await sheet.getByText('Original 15m directional benchmark').click();
    await sheet.getByText('Hold probability calibration').click();
    await expect(sheet.getByLabel('Calibration model')).toBeVisible();
    expect(await sheet.evaluate((el) => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
    await sheet.getByRole('button', { name: 'Back to walls' }).click();
    await expect(put).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(sheet).not.toBeVisible();
    await page.reload();
    await page.getByRole('button', { name: 'Major Walls', exact: true }).click();
    await validation.click();
    await expect(sheet).toContainText('0 paired tests');
    await expect(sheet).toContainText('Last sample');
});

test('a forward put-wall test survives a reload and is logged once, with no simulated history', async ({
    page,
}) => {
    await page.routeWebSocket('wss://**/*', (ws) => ws.close());
    const demo = await (await page.request.get('/api/deribit?mode=demo')).json();
    const base = Date.UTC(2026, 11, 24, 13),
        m = 60000;
    let offset = 0;
    await page.addInitScript(() =>
        localStorage.setItem(
            'btc-terminal-ui-v1',
            JSON.stringify({
                version: 2,
                state: { dataMode: 'LIVE', activeWorkspace: 'MARKET STRUCTURE', dteFilter: '0D' },
            }),
        ),
    );
    await page.route('**/api/**', (route) => {
        const url = new URL(route.request().url()),
            end = base + offset * m,
            now = end + 20000;
        const stamp = new Date(now).toISOString();
        if (url.pathname === '/api/deribit')
            return route.fulfill({
                json: {
                    ...demo,
                    timestamp: stamp,
                    dataMode: 'LIVE',
                    lab: {
                        ...demo.lab,
                        asOf: now,
                        spot: 50100,
                        terms: [{ ...demo.lab.terms[0], expiry: '25DEC26' }],
                        factors: [0, 1].map((put) => [
                            50000,
                            put,
                            Date.UTC(2026, 11, 25, 8),
                            1400,
                            0.52,
                            1,
                            19 / 8760,
                        ]),
                    },
                },
            });
        if (url.pathname === '/api/options/net-drift')
            return route.fulfill({
                json: {
                    fetchedAt: stamp,
                    dteBucket: '0D',
                    wallFlows15m: { end, expiries: ['25DEC26'], rows: [] },
                },
            });
        if (url.pathname === '/api/binance/history' && url.searchParams.get('limit') === '180') {
            const candles = Array.from({ length: 24 }, (_, i) => {
                const t = end - (24 - i) * m,
                    close = t === base + m ? 50000 : 50100;
                return {
                    time: t / 1000,
                    closeTime: t + m - 1,
                    low: close - 5,
                    high: close + 5,
                    open: close,
                    close,
                    delta: 2,
                    volume: 6,
                };
            });
            return route.fulfill({
                json: {
                    symbol: 'BTCUSDT',
                    source: url.searchParams.get('venue'),
                    interval: '1m',
                    timestamp: stamp,
                    dataMode: 'LIVE',
                    candles,
                },
            });
        }
        return route.fulfill({ json: {} });
    });
    for (const n of [0, 2, 4, 5]) {
        offset = n;
        await page.clock.setFixedTime(new Date(base + offset * m + 20000));
        await page.goto('/');
        await page.getByRole('button', { name: 'Major Walls', exact: true }).click();
        await page.getByRole('button', { name: 'Validation', exact: true }).click();
        const sheet = page.locator('.wm-panel');
        await expect(sheet).toContainText('Last sample 13:0' + n);
        await expect(sheet.locator('.wv-summary b')).toHaveText([
            n >= 4 ? '1' : '0',
            '0',
            '0',
            n === 2 ? '1' : '0',
            '0',
        ]);
        await expect(sheet).toContainText('0 paired tests');
        if (n >= 4) {
            await sheet.getByText('Recent wall tests', { exact: false }).click();
            await expect(sheet).toContainText('13:01 · put 50,000 · Hold');
        }
    }
});

test('cloud report survives an empty browser and separates delayed samples from local tests', async ({ page }) => {
    const last = Math.floor(Date.now() / 60000) * 60000 - 4 * 60000;
    await page.routeWebSocket('wss://**/*', socket => socket.close());
    await page.route('**/api/**', route => route.fulfill({ json: {} }));
    await page.route('**/api/cron/wall-validation', route => route.fulfill({
        json: { scope: '0D', last, started: last - 9 * 60000, minutes: 10, flows: 8, missed: 3, events: [], total: 0, fit: null },
    }));
    await page.goto('/');
    await page.getByRole('button', { name: 'Major Walls', exact: true }).click();
    await page.getByRole('button', { name: 'Validation', exact: true }).click();
    const report = page.locator('.wm-panel');
    await report.getByRole('button', {name: 'Cloud', exact: true}).click();
    await expect(report).toContainText('0DTE · BTC perpetual · 2 calls + 2 puts');
    await expect(report.getByLabel('Nearest expiry')).toHaveCount(0);
    await expect(report.getByLabel('Outcome horizon')).toHaveValue('2');
    for (const [index, horizon] of [15, 30, 60].entries()) {
        await report.getByLabel('Outcome horizon').selectOption(String(index));
        await expect(report).toContainText('Repeat absorption · ' + horizon + 'm');
    }
    await expect(report).toContainText('Delayed');
    await expect(report).toContainText('10 samples · 8 verified flow windows · 3 missed minutes');
    await expect(report).toContainText('Server observations');
    await report.getByRole('button', {name: 'This browser'}).click();
    await expect(report).toContainText('Live terminal sessions on this browser');
    await expect(report).not.toContainText('Server observations');
    await expect(report).toContainText('Collection paused · validation requires 0DTE');
});
