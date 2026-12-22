import { expect, test } from '@playwright/test';

test('H.02: Outcome panel inside JEV drawer shows UNAVAILABLE honestly without fixture percentages and preserves Strategy F sections', async ({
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

    await page.getByTestId('header-jev-toggle-btn').click();

    await expect(page.getByTestId('jev-strategy-f-card')).toBeVisible();
    await expect(page.getByTestId('jev-strategy-alerts-section')).toBeVisible();

    const outcomePanel = page.getByTestId('jev-outcome-panel');
    await expect(outcomePanel).toBeVisible();
    await expect(outcomePanel).toContainText('UNAVAILABLE');
    await expect(outcomePanel).toContainText(/uncalibrated|sparse evidence/i);
    await expect(outcomePanel).toContainText(/Horizon/i);
    await expect(outcomePanel).toContainText(/Calibration period/i);
    await expect(outcomePanel).toContainText(/Sample count/i);
    await expect(outcomePanel).toContainText(/Uncertainty/i);

    const panelText = (await outcomePanel.innerText()).trim();
    expect(panelText).not.toContain('62%');
    expect(panelText).not.toContain('23%');
    expect(panelText).not.toContain('15%');
    expect(panelText).not.toContain('80%');

    expect(errors).toEqual([]);
});
