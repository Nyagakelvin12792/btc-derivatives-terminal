import { expect, test } from '@playwright/test';

test('E.04 & E.09: Replay bookmarks, step/speed, reload paused restore, and 503 outage resilience', async ({
    page,
    request,
}) => {
    test.setTimeout(90_000);
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));

    const demo = (await (await request.get('/api/deribit?mode=demo')).json()) as Record<string, any>;
    const stepSec = 60;
    const baseSec = Math.floor(Date.UTC(2025, 0, 15, 10, 0, 0) / 1000);
    const mockBars = Array.from({ length: 40 }, (_, i) => {
        const time = baseSec + i * stepSec;
        const open = 96000 + i * 10;
        const close = open + 8;
        return {
            time,
            closeTime: (time + stepSec) * 1000 - 1,
            open,
            high: close + 12,
            low: open - 12,
            close,
            volume: 10,
            quoteVolume: 10 * close,
            takerBuyVolume: 6,
            takerSellVolume: 4,
            delta: 2,
            trades: 50,
        };
    });

    let simulateOutage = false;

    await page.routeWebSocket('**/*', (ws) => ws.close());
    await page.route('**/*', (route) => {
        const u = new URL(route.request().url());
        if (u.hostname !== '127.0.0.1' && u.hostname !== 'localhost') return route.abort();
        if (u.pathname === '/api/deribit') {
            return route.fulfill({ json: { ...demo, dataMode: 'LIVE', timestamp: new Date().toISOString() } });
        }
        if (u.pathname === '/api/binance/market') {
            if (simulateOutage) {
                return route.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ error: 'Upstream unavailable' }) });
            }
            return route.fulfill({
                json: {
                    schemaVersion: 1,
                    symbol: 'BTCUSDT',
                    dataMode: 'LIVE',
                    source: 'BINANCE_PERP',
                    venue: 'BINANCE_PERP',
                    interval: '1h',
                    candles: mockBars,
                    ticker: { lastPrice: mockBars[mockBars.length - 1].close, priceChangePercent: 0.4, quoteVolume: 1e8 },
                    book: { bids: [[96390, 5]], asks: [[96400, 5]], bestBid: 96390, bestAsk: 96400, imbalance: 0 },
                    timestamp: new Date().toISOString(),
                },
            });
        }
        if (u.pathname === '/api/binance/history') {
            return route.fulfill({ json: { candles: mockBars } });
        }
        if (u.pathname === '/api/binance/agg-trades') {
            return route.fulfill({ json: { venue: 'BINANCE_PERP', trades: [] } });
        }
        if (u.pathname === '/api/options/net-drift') {
            return route.fulfill({ json: { dteBucket: 'ALL', tradeCount: 0, series: [], recentPrints: [], coverageStatus: 'EMPTY', netDriftUsd: 0 } });
        }
        if (u.pathname.startsWith('/api/')) return route.fulfill({ json: {} });
        return route.continue();
    });

    await page.addInitScript(() => {
        if (!localStorage.getItem('btc-terminal-ui-v1')) {
            localStorage.setItem('btc-terminal-ui-v1', JSON.stringify({ version: 2, state: { dataMode: 'LIVE' } }));
        }
    });

    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/');
    await page.waitForSelector('[data-testid="terminal-mainframe"][data-booted="true"]');

    // Enter Replay, verify paused bar, bookmark current cursor, step +1m, bookmark again
    await page.getByTestId('toggle-replay-button').click();
    await expect(page.getByTestId('replay-control-bar')).toBeVisible();
    await expect(page.getByTestId('replay-status-pill')).toContainText('REPLAY PAUSED');

    const firstCursor = (await page.getByTestId('replay-cursor-utc').textContent())?.trim() ?? '';
    await page.getByTestId('replay-add-bookmark-button').click();
    await expect(page.getByTestId('replay-bookmarks-toggle')).toContainText('Bookmarks (1)');

    await page.getByTestId('replay-step-1m-button').click();
    const secondCursor = (await page.getByTestId('replay-cursor-utc').textContent())?.trim() ?? '';
    expect(secondCursor).not.toBe(firstCursor);
    await page.getByTestId('replay-speed-2').click();
    await page.getByTestId('replay-add-bookmark-button').click();
    await expect(page.getByTestId('replay-bookmarks-toggle')).toContainText('Bookmarks (2)');

    // Open Bookmarks popover & jump back to first bookmark
    await page.getByTestId('replay-bookmarks-toggle').click();
    const popover = page.getByTestId('replay-bookmarks-popover');
    await expect(popover).toBeVisible();
    await popover.locator('ul li button').first().click();
    await expect(page.getByTestId('replay-cursor-utc')).toHaveText(firstCursor);

    // Reload restores PAUSED replay with saved bookmarks
    await page.reload();
    await page.waitForSelector('[data-testid="terminal-mainframe"][data-booted="true"]');
    await expect(page.getByTestId('replay-control-bar')).toBeVisible();
    await expect(page.getByTestId('replay-status-pill')).toContainText('REPLAY PAUSED');
    await expect(page.getByTestId('replay-bookmarks-toggle')).toContainText('Bookmarks (2)');

    // Exit replay and test 503 outage resilience
    await page.getByTestId('replay-exit-button').click();
    await expect(page.getByTestId('replay-control-bar')).toHaveCount(0);

    simulateOutage = true;
    await page.reload();
    await page.waitForSelector('[data-testid="terminal-mainframe"][data-booted="true"]');
    await expect(page.getByTestId('footer-feed-status')).toBeVisible();
    await expect(page.getByTestId('footer-feed-status')).toContainText(/Candles (stale|unavailable|off)/i);

    expect(errors).toEqual([]);
});
