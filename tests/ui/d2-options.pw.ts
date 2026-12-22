import { expect, test } from '@playwright/test';

test('D2.06: Default 2+2 Gross Side GEX walls, optional C3/P3, independent metric switches, <3 strikes honesty, and reload persistence', async ({
    page,
    request,
}) => {
    test.setTimeout(90_000);
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));

    const demo = (await (await request.get('/api/deribit?mode=demo')).json()) as Record<string, any>;
    const nowMs = Date.now();
    const expiryMs = nowMs + 7 * 86400_000;
    const tte = 7 / 365;

    await page.route('**/*', (route) => {
        const url = new URL(route.request().url());
        if (url.pathname === '/api/deribit') {
            const json = structuredClone(demo);
            json.dataMode = 'LIVE';
            json.timestamp = new Date(nowMs).toISOString();
            json.lab.asOf = nowMs;
            json.lab.spot = 52000;
            // Controlled factor fixture: 3 call strikes & 2 put strikes (< 3 puts!) with distinct OI vs gamma leaders
            json.lab.factors = [
                // Calls: strike, putFlag(0), expiryMs, oiBtc, ivDecimal, F/S, tte
                [55000, 0, expiryMs, 1200, 0.55, 1, tte],
                [54000, 0, expiryMs, 800, 0.55, 1, tte],
                [56000, 0, expiryMs, 600, 0.55, 1, tte],
                [70000, 0, expiryMs, 9500, 0.55, 1, tte], // Largest OI but tiny gamma
                // Puts: only 2 eligible strikes (< 3)
                [50000, 1, expiryMs, 1500, 0.55, 1, tte],
                [48000, 1, expiryMs, 700, 0.55, 1, tte],
            ];
            return route.fulfill({ json });
        }
        if (url.pathname === '/api/options/net-drift') {
            return route.fulfill({
                json: {
                    dteBucket: url.searchParams.get('dte') || 'ALL',
                    tradeCount: 0,
                    requestedEndMs: nowMs,
                    coveredFromMs: nowMs - 600000,
                    series: [],
                    wallLevels: [],
                    recentPrints: [],
                    fetchedAt: new Date(nowMs).toISOString(),
                    coverageStatus: 'EMPTY',
                    netDriftUsd: 0,
                    callDriftUsd: 0,
                    putDriftUsd: 0,
                    windowMinutes: 10,
                    bucketMs: 60000,
                },
            });
        }
        if (url.hostname !== '127.0.0.1' && url.hostname !== 'localhost') return route.abort();
        if (url.pathname.startsWith('/api/')) return route.fulfill({ json: {} });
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

    const openOptions = () => page.getByRole('button', { name: /^Options/ }).first().click();
    await openOptions();

    const dialog = page.getByRole('dialog', { name: 'Options evidence' });
    await expect(dialog).toBeVisible();

    const controls = page.getByTestId('d2-wall-controls');
    await expect(controls).toBeVisible();

    // Defaults: Gross Side GEX, 2 calls, 2 puts, original wall ON, migration history OFF
    await expect(page.getByTestId('d2-ranking-metric-select')).toHaveValue('GROSS_SIDE_GEX');
    await expect(page.getByTestId('d2-call-count-select')).toHaveValue('2');
    await expect(page.getByTestId('d2-put-count-select')).toHaveValue('2');
    await expect(page.getByTestId('d2-show-original-wall')).toBeChecked();
    await expect(page.getByTestId('d2-show-migration-history')).not.toBeChecked();

    const callCard = page.getByTestId('d2-side-card-call');
    const putCard = page.getByTestId('d2-side-card-put');
    await expect(callCard).toContainText('Gross Side GEX');
    await expect(callCard).toContainText('C1');
    await expect(callCard).toContainText('C2');
    await expect(callCard).not.toContainText('C3');
    await expect(putCard).toContainText('P1');
    await expect(putCard).toContainText('P2');

    // Expand C1 inspection details for OI delay & expiry breakdown
    await callCard.locator('summary').first().click();
    await expect(callCard).toContainText(/OI delayed ~8h/);
    await expect(callCard).toContainText(/Expiries:/);

    // Select 3 calls and 3 puts -> C3 appears; puts honestly report only 2 eligible strikes
    await page.getByTestId('d2-call-count-select').selectOption('3');
    await page.getByTestId('d2-put-count-select').selectOption('3');
    await expect(callCard).toContainText('C3');
    await expect(putCard).toContainText(/Only 2 eligible put strikes available/i);

    // Switch metric to OI -> 70,000 far-OTM call leads OI independently of gamma!
    await page.getByTestId('d2-ranking-metric-select').selectOption('OI');
    await expect(callCard).toContainText('OI (BTC)');
    await expect(callCard).toContainText('C1 70,000');

    // Switch metric to Net GEX (Assumed) -> explicit assumption disclosure on inspection
    await page.getByTestId('d2-ranking-metric-select').selectOption('NET_GEX');
    await expect(callCard).toContainText('Net GEX (assumed)');
    await expect(callCard).toContainText(/Assumed sign: calls \+, puts −/i);

    // Toggle migration history on & original wall off
    await page.getByTestId('d2-show-original-wall').uncheck();
    await page.getByTestId('d2-show-migration-history').check();

    // Reload verifies all D.2 settings persist across reloads
    await page.reload();
    await page.waitForSelector('[data-testid="terminal-mainframe"][data-booted="true"]');
    await openOptions();
    await expect(page.getByTestId('d2-ranking-metric-select')).toHaveValue('NET_GEX');
    await expect(page.getByTestId('d2-call-count-select')).toHaveValue('3');
    await expect(page.getByTestId('d2-put-count-select')).toHaveValue('3');
    await expect(page.getByTestId('d2-show-original-wall')).not.toBeChecked();
    await expect(page.getByTestId('d2-show-migration-history')).toBeChecked();

    expect(errors).toEqual([]);
});
