import { expect, test } from '@playwright/test';

test('I.04: End-to-end daily workflow from regime & zone review through JEV evidence, alerts, outcome gate, and manual simulated paper ticket', async ({
    page,
    request,
}) => {
    test.setTimeout(120_000);
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));

    const demo = (await (await request.get('/api/deribit?mode=demo')).json()) as Record<string, any>;
    const nowMs = Date.now();

    await page.routeWebSocket('**/*', (ws) => ws.close());
    await page.route('**/*', (route) => {
        const u = new URL(route.request().url());
        if (u.hostname !== '127.0.0.1' && u.hostname !== 'localhost') return route.abort();
        if (u.pathname === '/api/deribit') {
            return route.fulfill({
                json: { ...demo, dataMode: 'LIVE', timestamp: new Date(nowMs).toISOString() },
            });
        }
        if (u.pathname === '/api/options/net-drift') {
            return route.fulfill({
                json: {
                    dteBucket: 'ALL',
                    tradeCount: 0,
                    series: [],
                    recentPrints: [],
                    coverageStatus: 'EMPTY',
                    netDriftUsd: 0,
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

    // 1. Regime, feed health, and collapsed studies legend on main chart
    await expect(page.getByTestId('header-gamma-regime-badge')).toBeVisible();
    await expect(page.getByTestId('footer-feed-status')).toBeVisible();
    await expect(page.getByTestId('study-legend-toggle')).toBeVisible();

    // 2. Open JEV drawer: inspect Strategy Engine (F), details, Outcome Panel (H.02), and Strategy Alerts (F.11)
    await page.getByTestId('header-jev-toggle-btn').click();
    await expect(page.getByTestId('jev-strategy-f-card')).toBeVisible();
    await page.getByTestId('jev-strategy-f-details-toggle').click();
    await expect(page.getByTestId('jev-strategy-f-details-panel')).toBeVisible();

    const outcomePanel = page.getByTestId('jev-outcome-panel');
    await expect(outcomePanel).toBeVisible();
    await expect(outcomePanel).toContainText('UNAVAILABLE');
    const outcomeText = await outcomePanel.innerText();
    expect(outcomeText).not.toContain('62%');
    expect(outcomeText).not.toContain('23%');
    expect(outcomeText).not.toContain('15%');
    expect(outcomeText).not.toContain('80%');

    await expect(page.getByTestId('jev-strategy-alerts-section')).toBeVisible();
    await expect(page.getByTestId('jev-alerts-delivery-notice')).toContainText(/open-chart alerts only/i);

    // 3. Open manual simulated paper trade ticket & verify paper/simulated mode disclosure
    await page.getByTestId('toggle-order-ticket').click();
    const orderAside = page.getByTestId('simulator-order-aside');
    await expect(orderAside).toBeVisible();
    await expect(orderAside).toContainText(/sim|paper/i);

    // 4. Close ticket and JEV drawer cleanly; verify zero uncaught page errors
    await page.getByTestId('toggle-order-ticket').click();
    await page.getByTestId('header-jev-toggle-btn').click();
    expect(errors).toEqual([]);
});
