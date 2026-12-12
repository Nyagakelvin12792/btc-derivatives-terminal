import { test, expect } from '@playwright/test';
test('Order flow controls, unavailable evidence and visit alert persistence', async ({ page, request }) => {
    const demo = await (await request.get('/api/deribit?mode=demo')).json();
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.route('**/*', (r) => {
        const u = new URL(r.request().url());
        if (u.pathname === '/api/deribit')
            return r.fulfill({ json: { ...demo, dataMode: 'LIVE', timestamp: new Date().toISOString() } });
        return u.hostname === '127.0.0.1' && !u.pathname.startsWith('/api/') ? r.continue() : r.abort();
    });
    await page.addInitScript(() =>
        localStorage.setItem('btc-terminal-ui-v1', JSON.stringify({ version: 2, state: { dataMode: 'LIVE' } })),
    );
    await page.goto('/');
    const open = page.getByRole('button', { name: 'Order flow', exact: true });
    await open.click({ timeout: 12000 });
    const panel = page.getByRole('complementary', { name: 'Order flow research' });
    const button = (name: string) => panel.getByRole('button', { name, exact: true });
    await expect(panel).toContainText('Live confirmations paused');
    await panel.getByRole('button', { name: /chart footprint/ }).click();
    await button('Tape').click();
    await panel.getByLabel('Aggressor').selectOption('SELL');
    await button('Show bubbles').click();
    await button('Depth').click();
    await expect(panel).toContainText('Depth unavailable');
    await button('Visits').click();
    await panel.getByRole('checkbox').check();
    await button('Alerts').click();
    await panel.getByLabel('First').selectOption('Sweep');
    await panel.getByLabel('Then').selectOption('Reclaim');
    await panel.getByLabel('Zone').selectOption('5');
    await button('Create alert').click();
    await expect(panel).toContainText('Sweep → Reclaim');
    await page.reload();
    await open.click();
    await button('Alerts').click();
    await expect(panel).toContainText('Sweep → Reclaim');
    await expect(panel.getByLabel('Zone')).toHaveValue('5');
    await button('Remove').click();
    await button('Alert history').click();
    await expect(panel.getByRole('checkbox')).toBeChecked();
    await expect(panel.getByPlaceholder(/Search level/)).toHaveValue('alert');
    await button('Close order flow').click();
    expect(errors).toEqual([]);
});
test('A chart price opens the alert editor and a repaired candle reconciles', async ({ page, request }) => {
    const demo = await (await request.get('/api/deribit?mode=demo')).json();
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    // Deliver the first candles while the pointer is over the initializing panes.
    let deliver!: () => void;
    const gate = new Promise<void>(resolve => { deliver = resolve });
    await page.route('**/*', async (r) => {
        const u = new URL(r.request().url());
        const venue = u.searchParams.get('venue'),
            interval = u.searchParams.get('interval') || '1h';
        if (u.pathname === '/api/deribit')
            return r.fulfill({ json: { ...demo, dataMode: 'LIVE', timestamp: new Date().toISOString() } });
        if (u.pathname === '/api/binance/market') {
            await gate;
            const step = Number.parseInt(interval) * ({ h: 3600, m: 60, d: 86400 }[interval.slice(-1)] || 60);
            const end = Math.floor(Date.now() / 1000 / step) * step;
            const candles = Array.from({ length: 200 }, (_, i) => {
                const time = end - (199 - i) * step;
                return {
                    time,
                    closeTime: (time + step) * 1000 - 1,
                    open: 49000,
                    high: 49005,
                    low: 49000,
                    close: 49005,
                    volume: 3,
                    quoteVolume: 147010,
                    takerBuyVolume: 2,
                    takerSellVolume: 1,
                    delta: 1,
                    trades: 2,
                };
            });
            return r.fulfill({
                json: {
                    schemaVersion: 1,
                    symbol: 'BTCUSDT',
                    dataMode: 'LIVE',
                    source: venue,
                    venue,
                    interval,
                    candles,
                    ticker: { lastPrice: 49005, priceChangePercent: 0, quoteVolume: 100 },
                    book: { bids: [], asks: [], bestBid: 49000, bestAsk: 49005, imbalance: 0 },
                    timestamp: new Date().toISOString(),
                },
            });
        }
        if (u.pathname === '/api/binance/agg-trades') {
            const t = Number(u.searchParams.get('startTime'));
            return r.fulfill({
                json: {
                    venue,
                    trades: [0, 1].map((i) => ({
                        venue,
                        tradeTime: t + i,
                        aggregateTradeId: i + 1,
                        aggressor: i ? 'BUY' : 'SELL',
                        quantityBtc: i + 1,
                        price: 49000 + i * 5,
                        notionalUsd: (49000 + i * 5) * (i + 1),
                    })),
                },
            });
        }
        return u.hostname === '127.0.0.1' && !u.pathname.startsWith('/api/') ? r.continue() : r.abort();
    });
    await page.addInitScript(() =>
        localStorage.setItem(
            'btc-terminal-ui-v1',
            JSON.stringify({ version: 2, state: { dataMode: 'LIVE', timeframe: '1m' } }),
        ),
    );
    await page.goto('/');
    const open = page.getByRole('button', { name: 'Order flow', exact: true });
    await open.click({ timeout: 10000 });
    const panel = page.getByRole('complementary', { name: 'Order flow research' });
    await page.mouse.move(950, 300);
    deliver();
    await expect(panel).toContainText('Reconciled');
    await expect(panel).toContainText('3 / 3 BTC');
    await panel.getByLabel('Close order flow').click();
    const area = open.locator('..').locator('.tv-lightweight-charts').first();
    await area.click({ button: 'right', position: { x: 700, y: 280 }, force: true });
    await expect(panel.getByLabel('Watch level')).toBeVisible();
    await expect(panel.getByLabel('Watch level')).not.toHaveValue('*');
    expect(errors).toEqual([]);
});
