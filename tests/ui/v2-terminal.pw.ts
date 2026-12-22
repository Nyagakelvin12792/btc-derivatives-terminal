import { expect, test } from '@playwright/test';
import { replayFootprint } from '../../src/lib/orderflow/replay-footprint';
import type { ClassifiedTradeV1 } from '../../src/lib/orderflow/contracts';

test('V2 independent studies survive selective removal, visibility and reload', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 910 });
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.routeWebSocket('wss://**/*', (ws) => ws.close());
    const demo = await (await page.request.get('/api/deribit?mode=demo')).json();
    await page.route('**/api/**', (route) =>
        route.fulfill({ json: route.request().url().includes('/api/deribit') ? demo : {} }),
    );
    await page.addInitScript(() => {
        localStorage.setItem(
            'btc-terminal-ui-v1',
            JSON.stringify({
                version: 2,
                state: {
                    dataMode: 'DEMO',
                    timeframe: '1H',
                    studyPaneOpen: true,
                    activeOrderFlowStudy: 'CVD',
                },
            }),
        );
        localStorage.setItem(
            'btc-terminal-ux21-v1',
            JSON.stringify({ version: 0, state: { theme: 'dark', topWorkspace: 'CHART' } }),
        );
    });
    await page.goto('/');
    const launcher = page.getByTestId('indicator-launcher');
    const shelf = page.getByTestId('indicator-shelf');
    const button = (name: string) => shelf.getByRole('button', { name, exact: true });
    const saved = () =>
        page.evaluate(
            () =>
                JSON.parse(localStorage.getItem('btc-extra-anchors-v1') || '[]') as {
                    id: string;
                    time: number;
                    hidden: boolean;
                    deleted?: boolean;
                    av?: { priceSource: string };
                }[],
        );
    await launcher.click();
    for (const kind of ['vw', 'vw', 'vw', 'vp', 'vp']) await page.getByTestId('add-study-' + kind).click();
    await expect(shelf.locator('[data-study]')).toHaveCount(5);
    const before = await saved();
    expect(new Set(before.map((x) => x.id)).size).toBe(5);
    expect(new Set(before.slice(0, 3).map((x) => x.time)).size).toBe(3);
    expect(before[3].time).not.toBe(before[4].time);
    await button('Settings for VWAP #3').click();
    const modal = page.getByTestId('indicator-settings-modal');
    await expect(modal).toContainText('VWAP #3');
    await modal.getByRole('combobox', { name: 'Source' }).selectOption('OPEN');
    await modal.getByLabel('Close indicator settings').click();
    await launcher.click();
    await button('Hide VWAP #1').click();
    await button('Remove VWAP #2').click();
    await button('Remove Volume Profile #1').click();
    await expect(shelf.locator('[data-study]')).toHaveCount(3);
    await page.reload();
    await launcher.click();
    await expect(shelf.locator('[data-study]')).toHaveCount(3);
    await expect(button('Show VWAP #1')).toBeVisible();
    await expect(button('Hide VWAP #3')).toBeVisible();
    await expect(button('Hide Volume Profile #2')).toBeVisible();
    const alive = (await saved()).filter((x) => !x.deleted);
    expect(alive[0]).toEqual({ ...before[0], hidden: true });
    expect(alive[1]).toEqual({ ...before[2], av: { ...before[2].av, priceSource: 'OPEN' } });
    expect(alive[2]).toEqual(before[4]);
    await page.keyboard.press('Escape');
    await page.getByText('TDI', { exact: true }).first().click();
    await expect(page.getByTestId('tdi-candles').locator('rect').first()).toBeVisible();
    const layers = page.getByRole('group', { name: 'Order flow layers' });
    await layers.getByRole('button', { name: 'Footprint' }).click();
    await page.getByTestId('zoom-footprint').click();
    await expect(page.getByTestId('candle-footprint-canvas-overlay')).toHaveAttribute('data-density', 'EMPTY');
    await expect(page.getByTestId('liquidation-marker')).toHaveCount(0);
    await expect(page.getByTestId('big-trade')).toHaveCount(0);
    expect(errors).toEqual([]);
});

test('live-mode fixtures separate forced orders, tape, depth and zoomed footprints', async ({ page }) => {
    await page.setViewportSize({ width: 1600, height: 950 });
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    const demo = await (await page.request.get('/api/deribit?mode=demo')).json();
    const now = Date.now(),
        end = Math.floor(now / 3600000) * 3600;
    const candles = Array.from({ length: 150 }, (_, i) => {
        const time = end - (149 - i) * 3600;
        const open = 80000 + Math.sin((149 - i) * 0.32) * 110;
        const close = open + Math.cos(i) * 42;
        return {
            time,
            closeTime: (time + 3600) * 1000 - 1,
            open,
            high: open + 100,
            low: open - 100,
            close,
            volume: 120,
            quoteVolume: close * 120,
            takerBuyVolume: 65,
            takerSellVolume: 55,
            delta: 10,
            trades: 300,
        };
    });
    await page.route('**/api/**', (route) => {
        const path = new URL(route.request().url()).pathname;
        if (path === '/api/deribit')
            return route.fulfill({ json: { ...demo, dataMode: 'LIVE', timestamp: new Date(now).toISOString() } });
        if (path === '/api/binance/market')
            return route.fulfill({
                json: {
                    schemaVersion: 1,
                    source: 'BINANCE_PERP',
                    venue: 'BINANCE_PERP',
                    interval: '1h',
                    symbol: 'BTCUSDT',
                    dataMode: 'LIVE',
                    candles,
                    timestamp: new Date(now).toISOString(),
                    ticker: { lastPrice: 80000, priceChangePercent: 1, quoteVolume: 1e9 },
                    book: { bids: [[79999, 10]], asks: [[80001, 10]], bestBid: 79999, bestAsk: 80001, imbalance: 0 },
                },
            });
        return route.fulfill({ json: {} });
    });
    await page.routeWebSocket('wss://**/*', (ws) => {
        if (!ws.url().endsWith('@forceOrder')) return ws.close();
        ws.send(
            JSON.stringify({ e: 'forceOrder', o: { s: 'BTCUSDT', S: 'SELL', z: '1', ap: '79962', T: Date.now() } }),
        );
    });
    const trades: ClassifiedTradeV1[] = Array.from({ length: 160 }, (_, i) => {
        const price = 79930 + 10 * (Math.floor(i / 2) % 14),
            qty = i === 159 ? 4 : 0.1 + (i % 6) / 20;
        const time = Math.max(end * 1000, now - 15900 + i * 100);
        return {
            venue: 'BINANCE_PERP',
            symbol: 'BTCUSDT',
            schemaVersion: 1,
            tradeTime: time,
            eventTime: time,
            price,
            quantityBtc: qty,
            notionalUsd: price * qty,
            aggressor: i % 2 ? 'BUY' : 'SELL',
            buyerIsMaker: i % 2 === 0,
            aggregateTradeId: i + 1,
            firstTradeId: i + 1,
            lastTradeId: i + 1,
        };
    });
    const snapshot = replayFootprint(trades, now, 'BINANCE_PERP', '1h')!;
    snapshot.coverage.dataMode = 'LIVE';
    await page.addInitScript(
        ({ snapshot, trades, now }) => {
            localStorage.setItem(
                'btc-terminal-ui-v1',
                JSON.stringify({
                    version: 2,
                    state: {
                        dataMode: 'LIVE',
                        marketVenue: 'BINANCE_PERP',
                        timeframe: '1H',
                        studyPaneOpen: true,
                        activeOrderFlowStudy: 'CVD',
                    },
                }),
            );
            localStorage.setItem(
                'btc-terminal-ux21-v1',
                JSON.stringify({ version: 0, state: { theme: 'dark', topWorkspace: 'CHART' } }),
            );
            window.Worker = new Proxy(window.Worker, {
                construct(Worker, args) {
                    const name = args[1]?.name;
                    if (!['binance-aggregate-trade-capture', 'binance-liquidity-heatmap'].includes(name))
                        return Reflect.construct(Worker, args);
                    const worker = {
                        onmessage: null as null | ((event: { data: unknown }) => void),
                        terminate() {
                            this.onmessage = null;
                        },
                        postMessage({ type }: { type: string }) {
                            if (type !== 'START') return;
                            const send = (data: unknown) => this.onmessage?.({ data });
                            if (name === 'binance-aggregate-trade-capture') {
                                send({ type: 'TRADE_BATCH', trades });
                                send({ type: 'TRUE_FLOW_SNAPSHOT', snapshot });
                                send({
                                    type: 'STATUS',
                                    connected: true,
                                    retainedTradeCount: trades.length,
                                    lastAggregateTradeId: trades.length,
                                    coverage: snapshot.coverage,
                                    stats: { acceptedCount: trades.length },
                                    reconnectAttempt: 0,
                                });
                            } else {
                                const coverage = {
                                    startedAt: now - 30000,
                                    endedAt: now,
                                    frameCount: 2,
                                    frameCapacity: 600,
                                    warmupPercent: 1,
                                };
                                send({
                                    type: 'STATUS',
                                    connected: true,
                                    coverage,
                                    sequence: { state: 'LIVE', gapCount: 0, lastEventTime: now },
                                });
                                for (const time of [now - 30000, now])
                                    send({
                                        type: 'FRAME',
                                        coverage,
                                        frame: {
                                            capturedAt: time,
                                            eventTime: time,
                                            venue: 'BINANCE_PERP',
                                            source: 'BINANCE_PERP',
                                            symbol: 'BTCUSDT',
                                            lastUpdateId: time,
                                            midPrice: 80000,
                                            bestBid: 79999,
                                            bestAsk: 80001,
                                            levels: [
                                                { side: 'BID', price: 79940, quantity: 22, notionalUsd: 1758680 },
                                                { side: 'ASK', price: 80040, quantity: 30, notionalUsd: 2401200 },
                                            ],
                                        },
                                    });
                            }
                        },
                    };
                    return worker;
                },
            });
        },
        { snapshot, trades, now },
    );
    await page.goto('/');
    const layers = page.getByRole('group', { name: 'Order flow layers' });
    const click = (name: string) => layers.getByRole('button', { name, exact: true }).click();
    await click('Liquidations');
    await expect(page.getByTestId('liquidation-marker')).toHaveAttribute('title', /Long liquidation/);
    await click('Big trades');
    await expect(page.getByTestId('big-trade').first()).toBeVisible();
    await click('Heatmap');
    await expect(page.getByTestId('liquidity-heatmap')).toHaveAttribute('data-cell-count', /^[1-9]/);
    await page.getByTestId('liquidity-settings-btn').click();
    await page.getByTestId('liquidity-color-select').selectOption('THERMAL');
    await page.getByRole('button', { name: 'Close Heatmap settings' }).click();
    await expect(page.getByTestId('liquidity-heatmap')).toHaveAttribute('data-color-theme', 'THERMAL');
    await click('Footprint');
    const fp = page.getByTestId('candle-footprint-canvas-overlay');
    await expect(fp).toHaveAttribute('data-density', 'OVERVIEW');
    await page.getByTestId('zoom-footprint').click();
    await expect(fp).toHaveAttribute('data-density', 'DETAILED');
    await expect(fp).toContainText('Bid × Ask · BTC');
    const chart = page.getByRole('group', { name: /Live BTC price chart/ });
    await expect
        .poll(() =>
            chart.evaluate(
                (el) => Number(el.getAttribute('data-visible-to')) - Number(el.getAttribute('data-visible-from')),
            ),
        )
        .toBeGreaterThan(5);
    await click('Fit');
    await expect(fp).toHaveAttribute('data-density', 'OVERVIEW');
    await click('Liquidations');
    await expect(page.getByTestId('liquidation-marker')).toHaveCount(0);
    await expect(page.getByTestId('big-trade').first()).toBeVisible();
    expect(errors).toEqual([]);
});
