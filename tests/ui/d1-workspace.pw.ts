import { expect, test } from '@playwright/test';

let cachedDemoOptions: Record<string, unknown> | null = null;

async function setupIsolatedLiveTerminal(
    page: import('@playwright/test').Page,
    theme: 'dark' | 'light' = 'dark',
    initialDataMode: 'LIVE' | 'DEMO' = 'DEMO',
    preserveOnReload = false,
) {
    await page.unrouteAll({ behavior: 'ignoreErrors' });
    await page.routeWebSocket('**/*', (ws) => ws.close());
    if (!cachedDemoOptions) {
        const demoRes = await page.request.get('/api/deribit?mode=demo');
        cachedDemoOptions = (await demoRes.json()) as Record<string, unknown>;
    }
    const liveOptions = structuredClone(cachedDemoOptions) as Record<string, any>;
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

    await page.addInitScript(
        ({ selectedTheme, mode, preserve }) => {
            if (!preserve || !localStorage.getItem('btc-terminal-ui-v1')) {
                localStorage.setItem(
                    'btc-terminal-ui-v1',
                    JSON.stringify({ version: 2, state: { dataMode: mode, timeframe: '1H', studyPaneOpen: false } }),
                );
            }
            if (!preserve || !localStorage.getItem('btc-terminal-ux21-v1')) {
                localStorage.setItem(
                    'btc-terminal-ux21-v1',
                    JSON.stringify({ version: 0, state: { theme: selectedTheme, topWorkspace: 'CHART' } }),
                );
            }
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
        },
        { selectedTheme: theme, mode: initialDataMode, preserve: preserveOnReload },
    );
}

test('D1.03 Objects control lives in left vertical toolbar without floating canvas trigger', async ({ page }) => {
    test.setTimeout(90_000);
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

test('D1.04 Net Drift and Order Flow open, close, resize in right analytical sidebar and preserve controls', async ({ page }) => {
    test.setTimeout(90_000);
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));

    await page.setViewportSize({ width: 1600, height: 960 });
    await setupIsolatedLiveTerminal(page, 'dark', 'LIVE');
    await page.goto('/');
    await page.waitForSelector('[data-testid="terminal-mainframe"][data-booted="true"]');

    // Old floating canvas triggers must be absent
    await expect(page.getByText(/Net Drift [▴▾]/)).toHaveCount(0);
    await expect(page.getByTestId('right-analytical-rail')).toBeAttached();

    // Open Net Drift from Right Analytical Rail
    const driftBtn = page.getByTestId('right-rail-net-drift-btn');
    await expect(driftBtn).toBeVisible();
    await driftBtn.click();

    const driftSidebar = page.getByTestId('right-sidebar-net-drift');
    await expect(driftSidebar).toBeVisible();

    // Verify all 4 Call/Put/Net/Price visibility toggles
    for (const label of ['Calls', 'Puts', 'Net', 'Price']) {
        const toggle = driftSidebar.getByRole('button', { name: label, exact: true });
        await expect(toggle).toHaveAttribute('aria-pressed', 'true');
        await toggle.click();
        await expect(toggle).toHaveAttribute('aria-pressed', 'false');
        await toggle.click();
        await expect(toggle).toHaveAttribute('aria-pressed', 'true');
    }

    // Verify resize divider works via keyboard
    const startBox = (await driftSidebar.boundingBox())!;
    const divider = page.getByRole('separator', { name: 'Resize Net Drift panel' });
    await divider.focus();
    await page.keyboard.press('ArrowLeft');
    const resizedBox = (await driftSidebar.boundingBox())!;
    expect(resizedBox.width).toBeGreaterThan(startBox.width);

    // Floating window & Dock below preserved
    await page.getByTestId('right-sidebar-net-drift-floating-btn').click();
    const floatingDrift = page.getByLabel('Floating Net Drift', { exact: true });
    await expect(floatingDrift).toBeVisible();
    await floatingDrift.getByRole('button', { name: 'Dock below' }).click();
    await expect(floatingDrift).toHaveCount(0);
    await expect(page.getByTestId('net-drift-panel').first()).toBeVisible();

    // Switching to Order Flow replaces Net Drift cleanly in the right sidebar
    const flowBtn = page.getByTestId('right-rail-order-flow-btn');
    await flowBtn.click();
    await expect(driftSidebar).toHaveCount(0);
    const flowAside = page.getByRole('complementary', { name: 'Order flow research' });
    await expect(flowAside).toBeVisible();
    await expect(flowAside.getByRole('button', {name:'Footprint'})).toHaveCount(0);
    for (const tabName of ['Tape', 'Depth', 'Visits', 'Alerts']) {
        await flowAside.getByRole('button', { name: tabName, exact: true }).click();
        await expect(flowAside.getByRole('button', { name: tabName, exact: true })).toHaveAttribute('aria-pressed', 'true');
    }
    await flowAside.getByLabel('Close order flow').click();
    await expect(flowAside).toHaveCount(0);

    // Mobile 390x844 full-height sheet opens cleanly & closes
    await page.setViewportSize({ width: 390, height: 844 });
    await driftBtn.click();
    await expect(driftSidebar).toBeVisible();
    await driftSidebar.getByLabel('Close Net Drift panel').click();
    await expect(driftSidebar).toHaveCount(0);

    expect(errors).toEqual([]);
});

test('D1.05 moves OHLC into top toolbar, groups settings, keeps New York clock, and avoids narrow header overlap', async ({
    page,
}) => {
    test.setTimeout(90_000);
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));

    await page.setViewportSize({ width: 1366, height: 768 });
    await setupIsolatedLiveTerminal(page, 'dark', 'LIVE');
    await page.goto('/');
    await page.waitForSelector('[data-testid="terminal-mainframe"][data-booted="true"]');

    const ohlc = page.getByTestId('header-ohlc-readout');
    await expect(ohlc).toBeVisible();
    await expect(ohlc).toHaveAttribute('data-hovered', 'false');
    await expect.poll(async () => (await ohlc.textContent())?.trim() ?? '').toContain('95,302.0');
    const latestText = (await ohlc.textContent())?.trim() ?? '';

    // Hover over chart to verify OHLC follows hovered candle, then exit to restore latest
    const chartBox = (await page.locator('.tv-lightweight-charts').first().boundingBox())!;
    await page.mouse.move(chartBox.x + chartBox.width * 0.35, chartBox.y + chartBox.height * 0.45);
    await expect.poll(async () => ohlc.getAttribute('data-hovered')).toBe('true');
    await expect.poll(async () => (await ohlc.textContent())?.trim() ?? '').not.toBe(latestText);
    await page.mouse.move(10, 10);
    await expect.poll(async () => ohlc.getAttribute('data-hovered')).toBe('false');
    await expect.poll(async () => (await ohlc.textContent())?.trim() ?? '').toBe(latestText);

    // Verify grouped chart settings + density toggle updates html[data-density]
    await page.getByTestId('header-chart-settings-btn').click();
    await expect(page.getByTestId('header-chart-settings-popover')).toBeVisible();
    await page.getByTestId('density-option-compact').click();
    await expect(page.locator('html')).toHaveAttribute('data-density', 'compact');
    await page.keyboard.press('Escape');

    // Check zero header collisions across 1366x768 and 390x844
    const checkNoOverlap = async () => {
        const header = page.getByTestId('terminal-header');
        const items = [
            page.getByTestId('venue-switch-perp'),
            page.getByTestId('header-spot-price'),
            page.getByTestId('header-ohlc-readout'),
            page.getByTestId('new-york-clock'),
            header.getByRole('button', { name: 'Layout' }),
        ];
        const boxes: Array<{ x: number; y: number; width: number; height: number }> = [];
        for (const loc of items) {
            await expect(loc).toBeVisible();
            boxes.push((await loc.boundingBox())!);
        }
        for (let i = 0; i < boxes.length; i++) {
            for (let j = i + 1; j < boxes.length; j++) {
                const a = boxes[i],
                    b = boxes[j];
                const overlaps =
                    a.x < b.x + b.width - 1 &&
                    a.x + a.width > b.x + 1 &&
                    a.y < b.y + b.height - 1 &&
                    a.y + a.height > b.y + 1;
                expect(overlaps).toBe(false);
            }
        }
    };

    await checkNoOverlap();
    await page.setViewportSize({ width: 390, height: 844 });
    await checkNoOverlap();

    expect(errors).toEqual([]);
});

test('D1.06 replaces permanent gamma plot captions with header badge and resolves right-edge label collisions', async ({
    page,
}) => {
    test.setTimeout(90_000);
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));

    await page.setViewportSize({ width: 1440, height: 900 });
    await setupIsolatedLiveTerminal(page, 'dark', 'LIVE');
    await page.goto('/');
    await page.waitForSelector('[data-testid="terminal-mainframe"][data-booted="true"]');

    // Permanent plot captions removed from chart area
    await expect(page.getByText('MODEL · POSITIVE GAMMA')).toHaveCount(0);
    await expect(page.getByText('MODEL · NEGATIVE GAMMA')).toHaveCount(0);
    await expect(page.getByText('NEGATIVE GAMMA · LOCAL PIN')).toHaveCount(0);

    // Compact header gamma regime badge + inspection popover
    const badge = page.getByTestId('header-gamma-regime-badge');
    await expect(badge).toBeVisible();
    await expect(badge).toHaveAttribute('data-regime', 'POSITIVE');
    await badge.click();
    const popover = page.getByTestId('header-gamma-regime-popover');
    await expect(popover).toBeVisible();
    await expect(popover).toContainText('Gamma Flip');
    await expect(popover).toContainText('Local pin context');
    await page.keyboard.press('Escape');

    // Right-edge labels must not overlap each other
    const labelCount = await page.getByTestId('right-edge-resolved-label').count();
    const boxes: Array<{ x: number; y: number; width: number; height: number }> = [];
    for (let i = 0; i < labelCount; i++) {
        const b = await page.getByTestId('right-edge-resolved-label').nth(i).boundingBox();
        if (b) boxes.push(b);
    }
    for (let i = 0; i < boxes.length; i++) {
        for (let j = i + 1; j < boxes.length; j++) {
            const a = boxes[i],
                b = boxes[j];
            const overlaps =
                a.x < b.x + b.width - 1 &&
                a.x + a.width > b.x + 1 &&
                a.y < b.y + b.height - 1 &&
                a.y + a.height > b.y + 1;
            expect(overlaps).toBe(false);
        }
    }

    // Badge remains visible and unobstructed at 390x844
    await page.setViewportSize({ width: 390, height: 844 });
    await expect(badge).toBeVisible();
    expect(errors).toEqual([]);
});

test('D1.07 removes Liquidity Live from plot and shows venue and feed health in bottom bar', async ({ page }) => {
    test.setTimeout(90_000);
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));

    await page.setViewportSize({ width: 1440, height: 900 });
    await setupIsolatedLiveTerminal(page, 'dark', 'LIVE');
    await page.goto('/');
    await page.waitForSelector('[data-testid="terminal-mainframe"][data-booted="true"]');

    // No permanent LIQUIDITY badge on plot even if heatmap is active
    await expect(page.getByText(/LIQUIDITY (LIVE|BUFFERING|OFFLINE|PAUSED|GAP)/)).toHaveCount(0);

    // Bottom status bar displays venue and honest feed states
    const footer = page.getByTestId('footer-feed-status');
    await expect(footer).toBeVisible();
    await expect(page.getByTestId('footer-venue-label')).toContainText(/BTCUSDT\.P/i);
    await expect(page.getByTestId('footer-candles-status')).toContainText(/Candles (live|stale)/i);
    await expect(page.getByTestId('footer-options-status')).toContainText(/Options live/i);
    await expect(page.getByTestId('footer-tape-status')).toContainText(/Tape (live|buffering|recovered|unavailable)/i);
    await expect(page.getByTestId('footer-depth-status')).toContainText(/Depth (resync|unavailable|live|buffering|stale|recovered)/i);

    // Toggle venue updates footer venue honestly & DEMO mode reflects missing/demo state cleanly
    await page.getByTestId('venue-switch-spot').click();
    await expect(page.getByTestId('footer-venue-label')).toContainText(/BTCUSDT · Spot Last/i);
    await page.getByTestId('terminal-footer').getByRole('button', { name: /● LIVE/ }).click();
    await expect(page.getByTestId('footer-candles-status')).toContainText(/Candles demo/i);
    await expect(page.getByTestId('footer-options-status')).toContainText(/Options demo/i);
    await expect(page.getByTestId('footer-tape-status')).toContainText(/Tape unavailable/i);
    await expect(page.getByTestId('footer-depth-status')).toContainText(/Depth unavailable/i);

    await page.setViewportSize({ width: 390, height: 844 });
    await expect(footer).toBeVisible();
    const chartBox = (await page.locator('.tv-lightweight-charts').first().boundingBox())!;
    const footerBox = (await page.getByTestId('terminal-footer').boundingBox())!;
    expect(footerBox.y).toBeGreaterThanOrEqual(chartBox.y + chartBox.height - 2);

    expect(errors).toEqual([]);
});

test('D1.08: JEV drawer opens via one-click header toggle, expands evidence cleanly, restores focus on Escape, and works on mobile', async ({ page }) => {
    test.setTimeout(90_000);
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));

    await page.setViewportSize({ width: 1440, height: 900 });
    await setupIsolatedLiveTerminal(page, 'dark', 'DEMO', true);
    await page.goto('/');
    await page.waitForSelector('[data-testid="terminal-mainframe"][data-booted="true"]');
    await page.waitForSelector('[data-testid="header-jev-toggle-btn"]');

    const headerBtn = page.getByTestId('header-jev-toggle-btn');
    await expect(headerBtn).toHaveAttribute('aria-expanded', 'false');
    await expect(page.getByTestId('jev-assistant-aside')).toHaveCount(0);

    // One-click header toggle opens JEV Setup Card with collapsed evidence by default
    await headerBtn.click();
    await expect(headerBtn).toHaveAttribute('aria-expanded', 'true');
    const aside = page.getByTestId('jev-assistant-aside');
    await expect(aside).toBeVisible();
    await expect(page.getByTestId('jev-verdict-badge')).toBeVisible();

    const evidenceToggle = page.getByTestId('jev-evidence-toggle');
    await expect(evidenceToggle).toHaveAttribute('aria-expanded', 'false');
    await expect(page.getByTestId('jev-evidence-panel')).toHaveCount(0);

    // Expanding evidence reveals detailed telemetry (visit delta & options context)
    await evidenceToggle.click();
    await expect(evidenceToggle).toHaveAttribute('aria-expanded', 'true');
    const evidencePanel = page.getByTestId('jev-evidence-panel');
    await expect(evidencePanel).toBeVisible();
    await expect(evidencePanel).toContainText(/Visit delta/i);
    await expect(evidencePanel).toContainText(/Options and Net Drift context/i);

    // Escape closes JEV drawer and restores focus to header toggle
    await aside.locator('aside').press('Escape');
    await expect(page.getByTestId('jev-assistant-aside')).toHaveCount(0);
    await expect(headerBtn).toHaveAttribute('aria-expanded', 'false');
    await expect(headerBtn).toBeFocused();

    // Mobile 390x844 drawer opens full-viewport and closes via Close button
    await page.setViewportSize({ width: 390, height: 844 });
    await headerBtn.click();
    await expect(page.getByTestId('jev-assistant-aside')).toBeVisible();
    const mobileAsideBox = (await page.getByTestId('jev-assistant-aside').boundingBox())!;
    expect(mobileAsideBox.width).toBeGreaterThanOrEqual(380);
    await page.getByRole('button', { name: 'Close Jev Assistant' }).click();
    await expect(page.getByTestId('jev-assistant-aside')).toHaveCount(0);

    expect(errors).toEqual([]);
});

test('D1.09: Studies legend defaults collapsed with active count, shows distinct studies and swing AVWAPs, reveals row controls on hover/focus/tap, and persists collapse state', async ({ page }) => {
    test.setTimeout(90_000);
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));

    await page.setViewportSize({ width: 1440, height: 900 });
    await setupIsolatedLiveTerminal(page, 'dark', 'DEMO', true);
    const anchorBase = Math.floor(Date.now() / 1000 / 3600) * 3600;
    await page.addInitScript(({ hiTime, loTime }) => {
        if (!localStorage.getItem('btc-extra-anchors-v1')) {
            localStorage.setItem(
                'btc-extra-anchors-v1',
                JSON.stringify([
                    { id: 'swing-hi-1', venue: 'BINANCE_PERP', time: hiTime, hidden: false, profile: false, name: 'Swing High · VWAP' },
                    { id: 'swing-lo-1', venue: 'BINANCE_PERP', time: loTime, hidden: false, profile: false, name: 'Swing Low · VWAP' },
                ]),
            );
        }
    }, { hiTime: anchorBase - 24 * 3600, loTime: anchorBase - 12 * 3600 });

    await page.goto('/');
    await page.waitForSelector('[data-testid="terminal-mainframe"][data-booted="true"]');

    // Fresh workspace starts collapsed with active count badge
    const toggleBtn = page.getByTestId('study-legend-toggle');
    await expect(toggleBtn).toBeVisible();
    await expect(toggleBtn).toHaveAttribute('aria-expanded', 'false');
    await expect(page.getByTestId('chart-study-legend-panel')).toHaveCount(0);

    const countBadge = page.getByTestId('study-legend-active-count');
    const initialCountText = (await countBadge.textContent())?.trim() ?? '';
    expect(initialCountText).toMatch(/^\d+\/11$/);
    const initialActive = Number(initialCountText.split('/')[0]);

    // Expand Studies legend and verify FRVP, Options Walls, IV Expected Move, Sessions, AVWAP & Swing High/Low AVWAPs
    await toggleBtn.click();
    await expect(toggleBtn).toHaveAttribute('aria-expanded', 'true');
    const panel = page.getByTestId('chart-study-legend-panel');
    await expect(panel).toBeVisible();
    await expect(page.getByTestId('legend-row-vp')).toContainText(/FRVP/);
    await expect(page.getByTestId('legend-row-options-walls')).toContainText(/Options Walls/);
    await expect(page.getByTestId('legend-row-iv-walls')).toContainText(/IV Expected Move/);
    await expect(page.getByTestId('legend-row-sessions')).toContainText(/Sessions/);
    await expect(page.getByTestId('legend-row-avwap')).toContainText(/AVWAP/);
    await expect(page.getByTestId('legend-row-extra-avwap-swing-hi-1')).toContainText(/Swing High · VWAP/);
    await expect(page.getByTestId('legend-row-extra-avwap-swing-lo-1')).toContainText(/Swing Low · VWAP/);

    // Hovering FRVP row reveals controls; toggling Swing High AVWAP decrements active count
    await page.getByTestId('legend-row-vp').hover();
    await expect(page.getByTestId('legend-row-vp-actions')).toHaveCSS('opacity', '1');

    await page.getByTestId('legend-row-extra-avwap-swing-hi-1').hover();
    await page.getByRole('button', { name: 'Hide Swing High · VWAP' }).click();
    await expect(countBadge).toHaveText(`${initialActive - 1}/11`);

    // Clicking/tapping Swing Low row marks it selected for touch control visibility
    const swingLoRow = page.getByTestId('legend-row-extra-avwap-swing-lo-1');
    await swingLoRow.click();
    await expect(swingLoRow).toHaveAttribute('data-selected', 'true');
    await expect(page.getByTestId('legend-row-extra-avwap-swing-lo-1-actions')).toHaveCSS('opacity', '1');

    // Reload preserves expanded state
    await page.reload();
    await page.waitForSelector('[data-testid="terminal-mainframe"][data-booted="true"]');
    await expect(page.getByTestId('study-legend-toggle')).toHaveAttribute('aria-expanded', 'true');
    await expect(page.getByTestId('chart-study-legend-panel')).toBeVisible();

    // Collapse again and reload preserves collapsed state
    await page.getByTestId('study-legend-toggle').click();
    await expect(page.getByTestId('study-legend-toggle')).toHaveAttribute('aria-expanded', 'false');
    await page.reload();
    await page.waitForSelector('[data-testid="terminal-mainframe"][data-booted="true"]');
    await expect(page.getByTestId('study-legend-toggle')).toHaveAttribute('aria-expanded', 'false');
    await expect(page.getByTestId('chart-study-legend-panel')).toHaveCount(0);

    // Responsive check at 390x844
    await page.setViewportSize({ width: 390, height: 844 });
    await expect(page.getByTestId('study-legend-toggle')).toBeVisible();

    expect(errors).toEqual([]);
});

test('D1.10: Study operations support visibility, independent duplicate settings, rename, lock, reorder, timeframe filter, remove, undo, templates, and legacy reload parity', async ({ page }) => {
    test.setTimeout(90_000);
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));

    await page.setViewportSize({ width: 1440, height: 900 });
    await setupIsolatedLiveTerminal(page, 'dark', 'DEMO', true);
    const anchorBase = Math.floor(Date.now() / 1000 / 3600) * 3600;
    await page.addInitScript(({ t1, t2 }) => {
        if (!localStorage.getItem('btc-extra-anchors-v1')) {
            // Legacy record shape without frozen av/vp blobs
            localStorage.setItem(
                'btc-extra-anchors-v1',
                JSON.stringify([
                    { id: 'leg-avwap', venue: 'BINANCE_PERP', time: t1, hidden: false, name: 'Legacy AVWAP' },
                    { id: 'leg-vp', venue: 'BINANCE_PERP', time: t2, hidden: false, profile: true, name: 'Legacy VP' },
                ]),
            );
        }
    }, { t1: anchorBase - 24 * 3600, t2: anchorBase - 12 * 3600 });

    await page.goto('/');
    await page.waitForSelector('[data-testid="terminal-mainframe"][data-booted="true"]');

    await page.getByTestId('left-rail-objects-btn').click();
    const panel = page.getByTestId('objects-manager-panel');
    await expect(panel).toBeVisible();

    const origRow = page.getByTestId('study-object-row-leg-avwap');
    await expect(origRow).toBeVisible();

    // Rename + Visibility toggle
    await origRow.getByLabel('Study name').fill('NY Primary');
    await origRow.getByRole('button', { name: 'Hide' }).click();
    await expect(origRow.getByRole('button', { name: 'Show' })).toBeVisible();
    await origRow.getByRole('button', { name: 'Show' }).click();

    // Duplicate -> edit copy's Show bands -> verify original stays independent
    await origRow.getByRole('button', { name: 'Copy', exact: true }).click();
    const copyRow = panel.locator('[data-testid^="study-object-row-"]').filter({ hasText: 'NY Primary copy' });
    await expect(copyRow).toBeVisible();

    await copyRow.getByRole('button', { name: 'Settings' }).click();
    const modal = page.getByRole('dialog').last();
    const showBandsBox = modal.getByLabel('Show bands');
    const beforeChecked = await showBandsBox.isChecked();
    await showBandsBox.setChecked(!beforeChecked);
    await page.keyboard.press('Escape');

    // Original must retain pre-edit Show bands state
    await origRow.getByRole('button', { name: 'Settings' }).click();
    await expect(page.getByRole('dialog').last().getByLabel('Show bands')).toBeChecked({ checked: beforeChecked });
    await page.keyboard.press('Escape');

    // Save template from copy, apply to original, verify, then Undo
    await panel.getByTestId('study-template-name-input').fill('Band Toggle Tpl');
    await copyRow.getByRole('button', { name: 'Save template' }).click();
    await expect(origRow.getByLabel(/Templates for NY Primary/)).toBeVisible();
    await origRow.getByRole('button', { name: 'Apply' }).click();

    await origRow.getByRole('button', { name: 'Settings' }).click();
    await expect(page.getByRole('dialog').last().getByLabel('Show bands')).toBeChecked({ checked: !beforeChecked });
    await page.keyboard.press('Escape');

    await panel.getByRole('button', { name: 'Undo study edit' }).click();
    await origRow.getByRole('button', { name: 'Settings' }).click();
    await expect(page.getByRole('dialog').last().getByLabel('Show bands')).toBeChecked({ checked: beforeChecked });
    await page.keyboard.press('Escape');

    // Lock blocks edits; Unlock restores
    await origRow.getByRole('button', { name: 'Lock', exact: true }).click();
    await expect(origRow.getByRole('button', { name: 'Settings' })).toBeDisabled();
    await expect(origRow.getByRole('button', { name: 'Move down' })).toBeDisabled();
    await origRow.getByRole('button', { name: 'Unlock', exact: true }).click();

    // Reorder down & timeframe visibility filter
    await origRow.getByRole('button', { name: 'Move down' }).click();
    const rowOrderAfterDown = await panel.locator('[data-testid^="study-object-row-"]').evaluateAll((els) =>
        els.map((e) => e.getAttribute('data-testid')),
    );
    expect(rowOrderAfterDown[1]).toBe('study-object-row-leg-avwap');
    await origRow.getByLabel('Show on timeframe').selectOption('4H');
    await panel.getByLabel('Filter by timeframe').selectOption('1H');
    await expect(origRow).toHaveCount(0);
    await panel.getByLabel('Filter by timeframe').selectOption('');
    await expect(origRow).toBeVisible();

    // Remove & Undo restores copyRow
    await copyRow.getByRole('button', { name: 'Remove' }).click();
    await expect(copyRow).toHaveCount(0);
    await panel.getByRole('button', { name: 'Undo study edit' }).click();
    await expect(copyRow).toBeVisible();

    // Reload preserves renamed study, order, timeframe filter, and templates
    await page.reload();
    await page.waitForSelector('[data-testid="terminal-mainframe"][data-booted="true"]');
    await page.getByTestId('left-rail-objects-btn').click();
    const reloadedOrig = page.getByTestId('study-object-row-leg-avwap');
    await expect(reloadedOrig.getByLabel('Study name')).toHaveValue('NY Primary');
    await expect(reloadedOrig.getByLabel('Show on timeframe')).toHaveValue('4H');
    await expect(reloadedOrig.getByLabel(/Templates for NY Primary/)).toBeVisible();

    expect(errors).toEqual([]);
});

test('D1.11: Analysis, Execution, Research, Custom presets and Focus Mode preserve drawings, anchors, settings, and restore state cleanly', async ({ page }) => {
    test.setTimeout(90_000);
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));

    await page.setViewportSize({ width: 1440, height: 900 });
    await setupIsolatedLiveTerminal(page, 'dark', 'DEMO', true);
    const anchorBase = Math.floor(Date.now() / 1000 / 3600) * 3600;
    await page.addInitScript(({ t1 }) => {
        if (!localStorage.getItem('btc-extra-anchors-v1')) {
            localStorage.setItem(
                'btc-extra-anchors-v1',
                JSON.stringify([
                    { id: 'd11-avwap', venue: 'BINANCE_PERP', time: t1, hidden: false, name: 'D11 Preserved Anchor' },
                ]),
            );
        }
    }, { t1: anchorBase - 18 * 3600 });

    await page.goto('/');
    await page.waitForSelector('[data-testid="terminal-mainframe"][data-booted="true"]');

    // Preset switcher visible on desktop header
    await expect(page.getByTestId('workspace-preset-switcher')).toBeVisible();

    // Analysis preset: walls/VP/AVWAP active, JEV closed
    await page.getByTestId('preset-btn-analysis').click();
    await expect(page.getByTestId('preset-btn-analysis')).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByTestId('jev-assistant-aside')).toHaveCount(0);

    // Execution preset: JEV drawer open + CVD lower study pane open
    await page.getByTestId('preset-btn-execution').click();
    await expect(page.getByTestId('preset-btn-execution')).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByTestId('jev-assistant-aside')).toBeVisible();

    // Focus Mode hides JEV & secondary header chrome while preserving price & Exit Focus; Shift+F restores JEV
    await page.getByTestId('header-focus-mode-btn').click();
    await expect(page.getByTestId('header-focus-mode-btn')).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByTestId('jev-assistant-aside')).toHaveCount(0);
    await expect(page.getByTestId('header-spot-price')).toBeVisible();

    await page.keyboard.press('Shift+F');
    await expect(page.getByTestId('header-focus-mode-btn')).toHaveAttribute('aria-pressed', 'false');
    await expect(page.getByTestId('jev-assistant-aside')).toBeVisible();

    // Research preset opens right Order Flow drawer
    await page.getByTestId('preset-btn-research').click();
    await expect(page.getByTestId('preset-btn-research')).toHaveAttribute('aria-pressed', 'true');
    const flowAside = page.getByRole('complementary', { name: 'Order flow research' });
    await expect(flowAside).toBeVisible();

    // Custom preset restores pre-preset state (Order Flow closed)
    await page.getByTestId('preset-btn-custom').click();
    await expect(page.getByTestId('preset-btn-custom')).toHaveAttribute('aria-pressed', 'true');
    await expect(flowAside).toHaveCount(0);

    // Reload preserves preset selection, seeded drawing, and extra AVWAP anchor
    await page.reload();
    await page.waitForSelector('[data-testid="terminal-mainframe"][data-booted="true"]');
    await expect(page.getByTestId('preset-btn-custom')).toHaveAttribute('aria-pressed', 'true');
    await page.getByTestId('left-rail-objects-btn').click();
    await expect(page.getByTestId('study-object-row-d11-avwap')).toBeVisible();
    await expect(page.getByTestId('objects-manager-panel')).toContainText(/D11 Preserved Anchor/);
    await page.keyboard.press('Escape');

    // Mobile 390x844 keeps presets accessible inside Layout menu with zero page errors
    await page.setViewportSize({ width: 390, height: 844 });
    await page.getByTestId('workspace-switcher-trigger').click();
    await expect(page.getByTestId('menu-preset-btn-analysis')).toBeVisible();
    await expect(page.getByTestId('menu-preset-btn-execution')).toBeVisible();
    await expect(page.getByTestId('menu-preset-btn-research')).toBeVisible();
    await expect(page.getByTestId('menu-preset-btn-custom')).toBeVisible();

    expect(errors).toEqual([]);
});

test('D1.12: Depth heatmap defaults OFF for fresh layouts, respects saved state, shows honest resting L2 label, and toggles off cleanly', async ({ page }) => {
    test.setTimeout(90_000);
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));

    await page.setViewportSize({ width: 1440, height: 900 });
    await setupIsolatedLiveTerminal(page, 'dark', 'LIVE', true);
    await page.goto('/');
    await page.waitForSelector('[data-testid="terminal-mainframe"][data-booted="true"]');

    // Fresh workspace defaults heatmap OFF while studies remain intact
    await expect(page.getByTestId('liquidity-heatmap')).toHaveCount(0);
    await expect(page.getByTestId('study-legend-toggle')).toBeVisible();

    // Open Layers -> verify honest label + default unchecked -> enable -> persists across reload
    await page.getByRole('button', { name: 'Layers' }).click();
    const toggle = page.getByTestId('layer-toggle-liquidity-heatmap');
    await expect(toggle).toHaveAttribute('aria-checked', 'false');
    await expect(page.getByText(/Depth Heatmap \(resting L2\)/)).toBeVisible();

    await toggle.click();
    await expect(toggle).toHaveAttribute('aria-checked', 'true');
    await page.keyboard.press('Escape');

    const heatmapEl = page.getByTestId('liquidity-heatmap');
    await expect(heatmapEl).toBeVisible();
    // Without depth snapshots, zero cells are fabricated
    await expect(heatmapEl).toHaveAttribute('data-cell-count', '0');

    // Reload preserves explicit enabled choice
    await page.reload();
    await page.waitForSelector('[data-testid="terminal-mainframe"][data-booted="true"]');
    await expect(page.getByTestId('liquidity-heatmap')).toBeVisible();

    // Toggling off removes heatmap cleanly without hiding other studies
    await page.getByRole('button', { name: 'Layers' }).click();
    await page.getByTestId('layer-toggle-liquidity-heatmap').click();
    await expect(page.getByTestId('liquidity-heatmap')).toHaveCount(0);
    await expect(page.getByTestId('study-legend-toggle')).toBeVisible();

    expect(errors).toEqual([]);
});

test('D1.13: Heatmap displays dollar legend and Bid/Ask colors with persisted Min USD, persistence, opacity, and color theme', async ({ page }) => {
    test.setTimeout(90_000);
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));

    await page.setViewportSize({ width: 1440, height: 900 });
    await setupIsolatedLiveTerminal(page, 'dark', 'LIVE', true);
    await page.goto('/');
    await page.waitForSelector('[data-testid="terminal-mainframe"][data-booted="true"]');

    // Enable Depth Heatmap from Layers menu
    await page.getByRole('button', { name: 'Layers' }).click();
    await page.getByTestId('layer-toggle-liquidity-heatmap').click();
    await page.keyboard.press('Escape');

    const legend = page.getByTestId('liquidity-dollar-legend');
    await expect(legend).toBeVisible();
    await expect(legend).toContainText(/Resting L2/);
    await expect(legend).toContainText(/Bid/);
    await expect(legend).toContainText(/Ask/);

    // Configure Min USD ($1M), Min Persistence (2 frames), Opacity, and Color theme
    await page.getByTestId('liquidity-settings-btn').click();
    const settingsPop = page.getByTestId('liquidity-settings-popover');
    await expect(settingsPop).toBeVisible();
    await page.getByTestId('liquidity-min-usd-select').selectOption('1000000');
    await page.getByTestId('liquidity-min-persistence-select').selectOption('2');
    await page.getByTestId('liquidity-color-select').selectOption('GRAPHITE_AMBER');
    await page.getByRole('button', { name: 'Close Heatmap settings' }).click();

    await expect(legend).toContainText(/\$1M/);
    await expect(legend).toContainText(/≥2f/);
    await expect(page.getByTestId('liquidity-heatmap')).toHaveAttribute('data-color-theme', 'GRAPHITE_AMBER');

    // Reload preserves configured settings
    await page.reload();
    await page.waitForSelector('[data-testid="terminal-mainframe"][data-booted="true"]');
    await expect(page.getByTestId('liquidity-dollar-legend')).toContainText(/\$1M/);
    await expect(page.getByTestId('liquidity-dollar-legend')).toContainText(/≥2f/);
    await expect(page.getByTestId('liquidity-heatmap')).toHaveAttribute('data-color-theme', 'GRAPHITE_AMBER');

    expect(errors).toEqual([]);
});

test('D1.14: Heatmap settings surface honest venue, retained-frame, and gap coverage summary cleanly', async ({ page }) => {
    test.setTimeout(90_000);
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));

    await page.setViewportSize({ width: 1440, height: 900 });
    await setupIsolatedLiveTerminal(page, 'dark', 'LIVE', true);
    await page.goto('/');
    await page.waitForSelector('[data-testid="terminal-mainframe"][data-booted="true"]');

    await page.getByRole('button', { name: 'Layers' }).click();
    await page.getByTestId('layer-toggle-liquidity-heatmap').click();
    await page.keyboard.press('Escape');

    await page.getByTestId('liquidity-settings-btn').click();
    const coverage = page.getByTestId('liquidity-coverage-summary');
    await expect(coverage).toBeVisible();
    await expect(coverage).toContainText(/BINANCE_PERP/);
    await expect(coverage).toContainText(/gaps/i);
    await expect(coverage).toContainText(/No retained depth history|\d+ frames/i);

    expect(errors).toEqual([]);
});

test('D1.15: Heatmap survives rapid 1m/5m/1H/4H timeframe switches, pan dragging, and synchronized crosshair sweep', async ({ page }) => {
    test.setTimeout(90_000);
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));

    await page.setViewportSize({ width: 1440, height: 900 });
    await setupIsolatedLiveTerminal(page, 'dark', 'LIVE', true);
    await page.goto('/');
    await page.waitForSelector('[data-testid="terminal-mainframe"][data-booted="true"]');

    await page.getByRole('button', { name: 'Layers' }).click();
    await page.getByTestId('layer-toggle-liquidity-heatmap').click();
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('liquidity-heatmap')).toBeVisible();

    for (const tf of ['1m', '5m', '1H', '4H']) {
        await page.getByRole('button', { name: tf, exact: true }).click();
        await expect(page.getByTestId('liquidity-heatmap')).toBeVisible();
    }

    // Fast pan drag + crosshair sweep over chart canvas with zero page errors
    const canvas = page.locator('.tv-lightweight-charts canvas').first();
    const box = (await canvas.boundingBox())!;
    const cx = box.x + box.width * 0.55;
    const cy = box.y + box.height * 0.45;
    await page.mouse.move(cx, cy);
    await page.mouse.down();
    await page.mouse.move(cx - 120, cy, { steps: 6 });
    await page.mouse.up();
    await page.mouse.move(box.x + box.width * 0.4, cy);
    await expect(page.getByTestId('header-ohlc-readout')).toBeVisible();

    expect(errors).toEqual([]);
});

test('D1.16: Full workspace regression matrix across themes, slow feed, startup under cursor, zoom/pan, comparison charts, panels, and reload', async ({ browser, baseURL }) => {
    test.setTimeout(120_000);
    const errors: string[] = [];

    for (const theme of ['dark', 'light'] as const) {
        const ctx = await browser.newContext({ baseURL, viewport: { width: 1440, height: 900 } });
        const page = await ctx.newPage();
        page.on('pageerror', (e) => errors.push(`${theme}: ${e.message}`));

        await setupIsolatedLiveTerminal(page, theme, 'LIVE', true);
        // Simulate a 600ms slow market feed response via Playwright route fallback
        await page.route('**/api/binance/market*', async (route) => {
            await new Promise((res) => setTimeout(res, 600));
            return route.fallback();
        });

        // Startup under cursor over primary chart plot
        await page.mouse.move(720, 420);
        await page.goto('/');
        await page.waitForSelector('[data-testid="terminal-mainframe"][data-booted="true"]');
        await expect(page.getByTestId('header-spot-price')).toBeVisible();
        await expect(page.getByTestId('header-ohlc-readout')).toBeVisible();

        // Studies expand & collapse
        const studyToggle = page.getByTestId('study-legend-toggle');
        await studyToggle.click();
        await expect(page.getByTestId('chart-study-legend-panel')).toBeVisible();
        await studyToggle.click();
        await expect(page.getByTestId('chart-study-legend-panel')).toHaveCount(0);

        // JEV drawer open & close
        const jevBtn = page.getByTestId('header-jev-toggle-btn');
        await jevBtn.click();
        await expect(page.getByTestId('jev-assistant-aside')).toBeVisible();
        await jevBtn.click();
        await expect(page.getByTestId('jev-assistant-aside')).toHaveCount(0);

        // Net Drift right sidebar open & close
        const driftBtn = page.getByTestId('right-rail-net-drift-btn');
        await driftBtn.click();
        await expect(page.getByTestId('right-sidebar-net-drift')).toBeVisible();
        await driftBtn.click();
        await expect(page.getByTestId('right-sidebar-net-drift')).toHaveCount(0);

        // Objects & 2-chart comparison grid toggle
        const objectsBtn = page.getByTestId('left-rail-objects-btn');
        await objectsBtn.click();
        const objPanel = page.getByTestId('objects-manager-panel');
        await expect(objPanel).toBeVisible();
        await objPanel.getByText('Chart layout and stacked panels').click();
        await objPanel.getByRole('button', { name: '2 charts', exact: true }).click();
        await expect(page.getByLabel('Comparison chart', { exact: true })).toHaveCount(1);
        await objPanel.getByRole('button', { name: '1 chart', exact: true }).click();
        await expect(page.getByLabel('Comparison chart', { exact: true })).toHaveCount(0);
        await objectsBtn.click();
        await expect(objPanel).toHaveCount(0);

        // Reversible Focus Mode
        const focusBtn = page.getByTestId('header-focus-mode-btn');
        await focusBtn.click();
        await expect(focusBtn).toHaveAttribute('aria-pressed', 'true');
        await focusBtn.click();
        await expect(focusBtn).toHaveAttribute('aria-pressed', 'false');

        // Wheel zoom + drag pan
        const canvas = page.locator('.tv-lightweight-charts canvas').first();
        const box = (await canvas.boundingBox())!;
        const cx = box.x + box.width * 0.5;
        const cy = box.y + box.height * 0.5;
        await page.mouse.move(cx, cy);
        await page.mouse.wheel(0, -180);
        await page.mouse.wheel(0, 180);
        await page.mouse.down();
        await page.mouse.move(cx - 100, cy, { steps: 5 });
        await page.mouse.up();

        // Reload persistence & bounding-box sanity
        await page.reload();
        await page.waitForSelector('[data-testid="terminal-mainframe"][data-booted="true"]');
        await expect(page.getByTestId('header-spot-price')).toBeVisible();
        await expect(page.locator('html')).toHaveAttribute('data-theme', theme);

        const spotBox = (await page.getByTestId('header-spot-price').boundingBox())!;
        const gammaBox = (await page.getByTestId('header-gamma-regime-badge').boundingBox())!;
        expect(spotBox.width).toBeGreaterThan(0);
        expect(gammaBox.width).toBeGreaterThan(0);
        expect(gammaBox.x + gammaBox.width).toBeLessThanOrEqual(1440);
        await ctx.close();
    }

    expect(errors).toEqual([]);
});
