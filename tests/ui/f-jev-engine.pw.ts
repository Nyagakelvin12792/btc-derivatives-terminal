import { expect, test } from '@playwright/test';

test('F.09: Strategy Engine (F) card renders compact fields, expandable details, zero probabilities, and fails closed on demo data', async ({
    page,
    request,
}) => {
    test.setTimeout(90_000);
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));

    const demo = (await (await request.get('/api/deribit?mode=demo')).json()) as Record<string, any>;
    const nowMs = Date.now();

    await page.routeWebSocket('**/*', (ws) => ws.close());
    await page.route('**/*', (route) => {
        const u = new URL(route.request().url());
        if (u.hostname !== '127.0.0.1' && u.hostname !== 'localhost') return route.abort();
        if (u.pathname === '/api/deribit') {
            return route.fulfill({ json: { ...demo, dataMode: 'LIVE', timestamp: new Date(nowMs).toISOString() } });
        }
        if (u.pathname === '/api/options/net-drift') {
            return route.fulfill({
                json: {
                    dteBucket: 'ALL',
                    tradeCount: 2,
                    series: [],
                    recentPrints: [],
                    fetchedAt: new Date(nowMs).toISOString(),
                    coverageStatus: 'MEASURED',
                    netDriftUsd: 42000,
                },
            });
        }
        if (u.pathname.startsWith('/api/')) return route.fulfill({ json: {} });
        return route.continue();
    });

    await page.addInitScript(() => {
        localStorage.setItem(
            'btc-terminal-ui-v1',
            JSON.stringify({ version: 2, state: { dataMode: 'DEMO', timeframe: '1H' } }),
        );
    });

    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/');
    await page.waitForSelector('[data-testid="terminal-mainframe"][data-booted="true"]');

    await page.getByTestId('header-jev-toggle-btn').click();
    const card = page.getByTestId('jev-strategy-f-card');
    await expect(card).toBeVisible();

    // Existing JEV Setup Card stays untouched and fails closed on demo
    await expect(page.getByTestId('jev-verdict-badge')).toHaveText('INSUFFICIENT DATA');

    // F.09 card shows compact fields and explicitly hides uncalibrated probabilities
    await expect(page.getByTestId('jev-strategy-f-state')).toContainText('NO TRADE');
    await expect(card).toContainText('Probabilities hidden (uncalibrated)');
    await expect(card).toContainText('Regime');
    await expect(card).toContainText('Location');
    await expect(card).toContainText('Invalidation');
    await expect(card).toContainText('Next:');

    // Expand details drawer
    await page.getByTestId('jev-strategy-f-details-toggle').click();
    const details = page.getByTestId('jev-strategy-f-details-panel');
    await expect(details).toBeVisible();
    await expect(details).toContainText('GEX (modeled)');
    await expect(details).toContainText('Skew');
    await expect(details).toContainText('IV vs RV');
    await expect(details).toContainText('Net Drift');
    await expect(details).toContainText('Depth / replenishment');
    await expect(details).toContainText(/OI delayed ~8h/);

    // Switch viewed chart timeframe -> F.09 stays visible & independent with zero errors
    await page.getByRole('button', { name: '5m', exact: true }).click();
    await expect(card).toBeVisible();
    await expect(page.getByTestId('jev-strategy-f-state')).toContainText('NO TRADE');
    await page.getByRole('button', { name: '15m', exact: true }).click();
    await expect(card).toBeVisible();

    expect(errors).toEqual([]);
});
