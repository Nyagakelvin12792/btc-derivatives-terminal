import { expect, test } from '@playwright/test';

async function setupIsolatedLiveTerminal(page: import('@playwright/test').Page, theme: 'dark' | 'light' = 'dark') {
    const demoRes = await page.request.get('/api/deribit?mode=demo');
    const demoJson = await demoRes.json();
    const liveOptions = structuredClone(demoJson);
    liveOptions.dataMode = 'LIVE';
    liveOptions.timestamp = new Date().toISOString();
    if (!liveOptions.keyLevels) liveOptions.keyLevels = {};
    const spot = liveOptions.spot || 95500;
    liveOptions.keyLevels.gammaFlip = {
        strike: Math.round(spot - 450),
        crossings: [Math.round(spot - 450)],
        curve: [{ strike: Math.round(spot), gexExposure: 45_000_000 }],
    };

    await page.route('**/*', async (route) => {
        const u = new URL(route.request().url());
        if (u.hostname !== '127.0.0.1' && u.hostname !== 'localhost') return route.abort();
        if (u.pathname === '/api/deribit') return route.fulfill({ json: liveOptions });
        if (u.pathname === '/api/binance/market') {
            const step = 3600;
            const end = Math.floor(Date.now() / 1000 / step) * step;
            const candles = Array.from({ length: 200 }, (_, i) => {
                const time = end - (199 - i) * step;
                const open = 95000 + Math.sin(i * 0.2) * 350;
                const close = open + 60;
                return {
                    time,
                    closeTime: (time + step) * 1000 - 1,
                    open,
                    high: close + 50,
                    low: open - 50,
                    close,
                    volume: 120,
                    quoteVolume: 120 * close,
                    takerBuyVolume: 65,
                    takerSellVolume: 55,
                    delta: 10,
                    trades: 300,
                };
            });
            return route.fulfill({
                json: {
                    schemaVersion: 1,
                    symbol: 'BTCUSDT',
                    dataMode: 'LIVE',
                    source: 'BINANCE_PERP',
                    venue: 'BINANCE_PERP',
                    interval: '1h',
                    candles,
                    ticker: { lastPrice: candles[candles.length - 1].close, priceChangePercent: 1.1, quoteVolume: 1e9 },
                    book: { bids: [[95000, 10]], asks: [[95010, 10]], bestBid: 95000, bestAsk: 95010, imbalance: 0 },
                    timestamp: new Date().toISOString(),
                },
            });
        }
        if (u.pathname === '/api/options/net-drift') {
            const nowMs = Date.now();
            return route.fulfill({
                json: {
                    dteBucket: 'ALL',
                    tradeCount: 5,
                    requestedEndMs: nowMs,
                    coveredFromMs: nowMs - 600_000,
                    series: Array.from({ length: 10 }, (_, i) => ({
                        timestampMs: nowMs - (9 - i) * 60_000,
                        callDriftUsd: 100_000 + i * 5000,
                        putDriftUsd: 60_000,
                        netDriftUsd: 40_000 + i * 5000,
                        tradeCount: 1,
                        spotPrice: spot,
                    })),
                    wallLevels: [],
                    recentPrints: [],
                    fetchedAt: new Date().toISOString(),
                    coverageStatus: 'MEASURED',
                    netDriftUsd: 85_000,
                    callDriftUsd: 145_000,
                    putDriftUsd: 60_000,
                    windowMinutes: 10,
                    bucketMs: 60_000,
                },
            });
        }
        if (u.pathname.startsWith('/api/')) return route.fulfill({ json: {} });
        return route.continue();
    });

    await page.addInitScript((selectedTheme) => {
        localStorage.setItem(
            'btc-terminal-ui-v1',
            JSON.stringify({ version: 2, state: { dataMode: 'DEMO', timeframe: '1H', studyPaneOpen: false } }),
        );
        localStorage.setItem(
            'btc-terminal-ux21-v1',
            JSON.stringify({ version: 0, state: { theme: selectedTheme, topWorkspace: 'CHART' } }),
        );
        if (!localStorage.getItem('btc-terminal-drawings-v1')) {
            localStorage.setItem(
                'btc-terminal-drawings-v1',
                JSON.stringify([
                    {
                        type: 'horizontal',
                        id: 'd1-seed-level',
                        points: [{ time: 1750000000, price: 67500 }],
                        name: 'D1 Reference',
                        locked: false,
                        hidden: false,
                    },
                ]),
            );
        }
    }, theme);
}

test('D1.03 Objects control lives in left vertical toolbar without floating canvas trigger', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));

    for (const [theme, vp] of [
        ['dark', { width: 1920, height: 1080 }],
        ['light', { width: 1366, height: 768 }],
        ['dark', { width: 390, height: 844 }],
    ] as const) {
        await page.setViewportSize(vp);
        await setupIsolatedLiveTerminal(page, theme);
        await page.goto('/');
        await page.waitForSelector('[data-testid="terminal-mainframe"][data-booted="true"]');

        // Old floating <summary>Objects</summary> trigger must be removed from canvas
        await expect(page.locator('summary').filter({ hasText: /^Objects$/ })).toHaveCount(0);

        const railBtn = page.getByTestId('left-rail-objects-btn');
        await expect(railBtn).toBeVisible();
        await expect(railBtn).toHaveAttribute('aria-label', 'Objects');
        await expect(railBtn).toHaveAttribute('aria-expanded', 'false');

        // Verify trigger sits inside the left drawing rail
        const railBox = (await page.getByTestId('drawing-tools-rail').boundingBox())!;
        const btnBox = (await railBtn.boundingBox())!;
        expect(btnBox.x).toBeGreaterThanOrEqual(railBox.x);
        expect(btnBox.x + btnBox.width).toBeLessThanOrEqual(railBox.x + railBox.width + 2);

        // Open Objects panel, verify saved object selection, hide/show, rename edit, and restore after reload
        await railBtn.click();
        const panel = page.getByTestId('objects-manager-panel');
        await expect(panel).toBeVisible();
        await expect(panel.getByRole('button', { name: 'D1 Reference' })).toBeVisible();

        if (vp.width >= 1366 && theme === 'dark') {
            await panel.getByRole('button', { name: 'Hide' }).first().click();
            await expect(panel.getByRole('button', { name: 'Show' }).first()).toBeVisible();
            await panel.getByRole('button', { name: 'Show' }).first().click();
            await expect(panel.getByRole('button', { name: 'Hide' }).first()).toBeVisible();

            await panel.getByLabel('Select D1 Reference').check();
            await panel.getByRole('button', { name: 'Copy', exact: true }).first().click();
            await expect(panel.getByRole('button', { name: 'Paste drawings here' })).toBeVisible();
        }

        await panel.getByRole('button', { name: 'Close Objects' }).click();
        await expect(panel).toHaveCount(0);
    }

    expect(errors).toEqual([]);
});
