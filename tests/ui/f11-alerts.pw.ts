import { expect, test } from '@playwright/test';

test('F.11: Strategy alerts section discloses open-chart scope, suppresses alerts on demo/unavailable feeds, and persists state cleanly', async ({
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
            return route.fulfill({ json: { dteBucket: 'ALL', tradeCount: 0, series: [], recentPrints: [], coverageStatus: 'EMPTY', netDriftUsd: 0 } });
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
    const alertsSection = page.getByTestId('jev-strategy-alerts-section');
    await expect(alertsSection).toBeVisible();
    await expect(page.getByTestId('jev-alerts-delivery-notice')).toContainText(
        'Local open-chart alerts only; browser tab must remain open; no external Telegram/email/push delivery active',
    );
    await expect(page.getByTestId('jev-alerts-suppressed')).toContainText(/suppressed/i);

    // Reload preserves storage & cleanly renders suppressed state with zero errors
    const stored = await page.evaluate(() => localStorage.getItem('btc-jev-strategy-alerts-v1'));
    expect(stored).toBeTruthy();

    await page.reload();
    await page.waitForSelector('[data-testid="terminal-mainframe"][data-booted="true"]');
    await page.getByTestId('header-jev-toggle-btn').click();
    await expect(page.getByTestId('jev-strategy-alerts-section')).toBeVisible();
    await expect(page.getByTestId('jev-alerts-suppressed')).toBeVisible();

    expect(errors).toEqual([]);
});
