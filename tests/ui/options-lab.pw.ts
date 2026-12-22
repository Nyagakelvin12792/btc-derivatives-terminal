import { test, expect } from '@playwright/test';
test('Deribit evidence, competing strikes, observed migration and reload', async ({ page, request }) => {
    const demo = await (await request.get('/api/deribit?mode=demo')).json();
    let seq = 0;
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    const anchor = Date.now() - 10000;
    await page.route('**/*', (r) => {
        const url = new URL(r.request().url());
        if (url.pathname === '/api/deribit') {
            const json = structuredClone(demo);
            json.dataMode = 'LIVE';
            json.lab.asOf = anchor + seq * 5000;
            json.timestamp = new Date(json.lab.asOf).toISOString();
            json.lab.interest = [
                [50000, 12, 104],
                [52000, 30, 51 + seq],
            ];
            json.lab.put.ranking = {
                leader: { strike: seq ? 52000 : 50000, score: 100, oi: 100 },
                runner: { strike: seq ? 50000 : 52000, score: 95, oi: 90 },
                margin: 5,
                gross: false,
                directional: true,
            };
            return r.fulfill({ json });
        }
        if (url.pathname === '/api/options/net-drift')
            return r.fulfill({
                json: {
                    dteBucket: url.searchParams.get('dte'),
                    tradeCount: 3,
                    requestedEndMs: anchor,
                    coveredFromMs: anchor - 600000,
                    series: Array.from({ length: 10 }, (_, i) => ({
                        timestampMs: anchor - (9 - i) * 60000,
                        callDriftUsd: 2 * i,
                        putDriftUsd: i,
                        netDriftUsd: i,
                        tradeCount: 1,
                        spotPrice: 53000,
                    })),
                    wallLevels: [],
                    recentPrints: [],
                    fetchedAt: new Date().toISOString(),
                    coverageStatus: 'MEASURED',
                    netDriftUsd: 15,
                    callDriftUsd: 20,
                    putDriftUsd: 5,
                    windowMinutes: 1,
                    bucketMs: 60000,
                    recent15mDriftUsd: 15,
                    recent60mDriftUsd: 15,
                    audit: { matched: true, verified: true, unique: 3, net: 15, duplicates: 1, combos: 1, rejected: 0 },
                },
            });
        return url.hostname === '127.0.0.1' && !url.pathname.startsWith('/api/') ? r.continue() : r.abort();
    });
    await page.addInitScript(() =>
        localStorage.setItem('btc-terminal-ui-v1', JSON.stringify({ version: 2, state: { dataMode: 'LIVE' } })),
    );
    await page.goto('/');
    const panel = page.getByRole('dialog', { name: 'Options evidence' });
    const open = () =>
        page
            .getByRole('button', { name: /^Options.*close/ })
            .first()
            .click();
    await open();
    await expect(panel).toContainText('Competing');
    await panel.getByText(/Plan history & alerts/).click();
    await panel.getByRole('button',{name:'Save setup'}).click();
    await expect(panel.getByLabel('Saved wall plan').locator('option')).toHaveCount(2);
    await panel.getByLabel('Repeat after').selectOption('15');
    for (const [name, needle] of [
        ['Gamma', 'Black-76'],
        ['Volatility', '25Δ RR'],
        ['Drift', 'Signed premiums matched'],
    ]) {
        await panel.getByRole('button', { name, exact: true }).click();
        await expect(panel).toContainText(needle);
    }
    seq = 1;
    await page.reload();
    await open();
    await expect(panel).toContainText('50,000 → 52,000');
    await panel.getByText(/Plan history & alerts/).click();
    await expect(panel.getByLabel('Saved wall plan').locator('option')).toHaveCount(2);
    await expect(panel.getByLabel('Repeat after')).toHaveValue('15');
    await expect(panel.getByText(/Why the gap changed/).first()).toBeVisible();
    await panel.getByLabel('Wall observation').selectOption({ index: 1 });
    await expect(panel).not.toContainText('50,000 → 52,000');
    await panel.getByRole('button', { name: 'Archive' }).click();
    await expect(panel).toContainText('hourly observations');
    await expect(panel.getByRole('button', { name: 'Export JSON' })).toBeEnabled();
    await panel.getByRole('button', { name: 'Close' }).click();
    await page.getByTestId('right-rail-net-drift-btn').click();
    await page.getByTestId('right-sidebar-net-drift-floating-btn').click();
    const drift = page.getByLabel('Floating Net Drift', { exact: true });
    const plot = drift.locator('svg[data-time-scale]');
    for (const width of [1600, 390]) {
        await page.setViewportSize({ width, height: 900 });
        await expect(plot).toBeVisible();
        await plot.scrollIntoViewIfNeeded();
        for (const axis of ['time', 'premium']) {
            const b = (await plot.boundingBox())!;
            const x = b.x + b.width * (axis === 'time' ? 0.5 : 0.96),
                y = b.y + b.height * (axis === 'time' ? 0.96 : 0.5);
            await page.mouse.move(x, y);
            await page.mouse.down();
            await page.mouse.move(x + (axis === 'time' ? 40 : 0), y - (axis === 'time' ? 0 : 40), { steps: 5 });
            await page.mouse.up();
            await expect(plot).not.toHaveAttribute('data-' + axis + '-scale', '1', { timeout: 2500 });
        }
        await drift.getByRole('button', { name: 'Reset scales' }).click();
        await expect(plot).toHaveAttribute('data-time-scale', '1');
    }
    expect(errors).toEqual([]);
});
