import { expect, test } from '@playwright/test';
import { AggregateTradeTape } from '../../src/lib/orderflow/aggregate-trade-tape';
import { deriveTrueFlowSnapshotV1 } from '../../src/lib/orderflow/true-flow';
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
    const tdi = page.locator('svg[aria-label="Traders Dynamic Index"]');
    await expect(tdi).toBeVisible();
    await expect(tdi.locator('polyline')).toHaveCount(5);
    await expect(tdi.locator('rect')).toHaveCount(0);
    await expect(page.getByTestId('tdi-candles')).toHaveCount(0);
    await page.getByText('CVD', { exact: true }).first().click();
    await expect(page.getByTestId('study-pane-inner-legend')).toContainText('Cumulative Volume Delta');
    const layers = page.getByRole('group', { name: 'Order flow layers' });
    await expect(layers.getByRole('button', { name: /footprint|big trades/i })).toHaveCount(0);
    await expect(page.getByTestId('liquidation-marker')).toHaveCount(0);
    await expect(page.getByTestId('big-trade')).toHaveCount(0);
    expect(errors).toEqual([]);
});

test('live fixtures retain tape, liquidations and depth after retired layers are removed', async ({ page }) => {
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
    const tape = new AggregateTradeTape({ venue: 'BINANCE_PERP' });
    for (const t of trades) {
        tape.ingest(
            {
                e: 'aggTrade',
                E: t.eventTime,
                T: t.tradeTime,
                s: t.symbol,
                a: t.aggregateTradeId,
                f: t.firstTradeId,
                l: t.lastTradeId,
                p: String(t.price),
                q: String(t.quantityBtc),
                m: t.buyerIsMaker,
            },
            now,
        );
    }
    const snapshot = deriveTrueFlowSnapshotV1(tape.snapshot(now), { interval: '1h', priceBucket: 10 });
    expect(snapshot.totals.tradeCount).toBe(trades.length);
    await page.addInitScript(
        ({ snapshot, trades, now }) => {
            localStorage.setItem(
                'btc-terminal-ui-v1',
                JSON.stringify({
                    version: 2,
                    state: {
                        dataMode: 'LIVE',
                        marketVenue: 'BINANCE_PERP',
                        chartLayers: { footprint: true, leftExecutionPane: true },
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
    await expect(layers.getByRole('button', { name: /Footprint|Big trades/i })).toHaveCount(0);
    await expect(page.getByTestId('big-trade')).toHaveCount(0);
    await expect(page.getByTestId('candle-footprint-canvas-overlay')).toHaveCount(0);
    await expect(page.getByTestId('left-footprint-execution-pane')).toHaveCount(0);
    await click('Heatmap');
    await expect(page.getByTestId('liquidity-heatmap')).toHaveAttribute('data-cell-count', /^[1-9]/);
    await page.getByTestId('liquidity-settings-btn').click();
    await page.getByTestId('liquidity-color-select').selectOption('THERMAL');
    await page.getByRole('button', { name: 'Close Heatmap settings' }).click();
    await expect(page.getByTestId('liquidity-heatmap')).toHaveAttribute('data-color-theme', 'THERMAL');
    await click('Liquidations');
    await expect(page.getByTestId('liquidation-marker')).toHaveCount(0);
    await page.getByTestId('right-rail-order-flow-btn').click();
    const panel = page.getByRole('complementary', { name: 'Order flow research' });
    await expect(panel.getByRole('button', { name: 'Tape', exact: true })).toHaveAttribute('aria-pressed', 'true');
    await expect(panel.getByTestId('trade-tape').locator('details').first()).toBeVisible();
    await expect(panel).not.toContainText(/footprint|big trades?|bubbles/i);
    expect(errors).toEqual([]);
});

test('call walls replace the map and keep saved indicator settings across tabs on desktop and mobile', async ({
    page,
}) => {
    await page.setViewportSize({ width: 1440, height: 910 });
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
                state: { dataMode: 'DEMO', activeOrderFlowStudy: 'TDI', studyPaneOpen: true },
            }),
        );
        localStorage.setItem(
            'btc-terminal-ux21-v1',
            JSON.stringify({
                version: 8,
                state: {
                    theme: 'dark',
                    topWorkspace: 'OPTIONS_3D',
                    optionsWallMetric: 'OI',
                    optionsCallWallCount: 3,
                },
            }),
        );
    });
    await page.goto('/');
    const nav = page.getByRole('navigation', { name: 'Terminal views' });
    const table = page.getByRole('table', { name: 'Call wall strength' });
    await expect(table).toBeVisible({ timeout: 12000 });
    await expect(table).toContainText('Call OI');
    await expect(table.locator('tbody tr').first()).toContainText('100');
    await expect(table).not.toContainText('Held');
    await expect(page.locator('body')).not.toContainText(/3D Surface|Gamma surface|Surface map|3D terrain/i);
    await nav.getByRole('button', { name: 'Chart', exact: true }).click();
    await expect(page.locator('svg[aria-label="Traders Dynamic Index"] polyline')).toHaveCount(5);
    const panel = page.getByRole('complementary', { name: 'Call walls beside chart' });
    await expect(panel.locator('section')).toHaveCount(3);
    await panel.getByRole('button', { name: 'Compare all strikes' }).click();
    await page.setViewportSize({ width: 390, height: 844 });
    await expect(table).toBeVisible();
    await expect(nav.getByRole('button', { name: 'Call Walls', exact: true })).toBeInViewport();
    await page.getByRole('button', { name: /Show all .* strikes/ }).click();
    expect(await table.locator('tbody tr').count()).toBeGreaterThan(8);
    await page.getByRole('button', { name: 'Show top 8' }).click();
    expect((await table.boundingBox())!.width).toBeLessThanOrEqual(390);
    await page.getByTestId('workspace-switcher-trigger').click();
    await expect(page.getByTestId('workspace-switcher-menu')).toContainText('Macro SVAF');
    await expect(page.getByTestId('workspace-switcher-menu')).toContainText('Journal');
    await page.keyboard.press('Escape');
    await nav.getByRole('button', { name: 'Chart', exact: true }).click();
    await expect(page.locator('svg[aria-label="Traders Dynamic Index"] polyline')).toHaveCount(5);
});

test('call wall history shows exact-strike observed holds and excludes proxy events', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.routeWebSocket('wss://**/*', (ws) => ws.close());
    const demo = await (await page.request.get('/api/deribit?mode=demo')).json();
    const now = Date.now();
    const strike = demo.lab.factors.find((r: number[]) => !r[1])[0];
    demo.lab.factors = demo.lab.factors.filter((r: number[]) => !r[1] && r[0] === strike);
    demo.lab.asOf = now;
    const event = {
        source: 'OBSERVED_OI',
        wallType: 'CALL_IV_WALL',
        wallStrike: strike,
        reaction: 'BOUNCE',
        touchedAtMs: now - 13_000_000,
        timestampMs: now - 1000,
    };
    await page.route('**/api/**', (route) => {
        const path = new URL(route.request().url()).pathname;
        if (path === '/api/deribit') return route.fulfill({ json: { ...demo, dataMode: 'LIVE' } });
        if (path === '/api/options/net-drift')
            return route.fulfill({
                json: {
                    dteBucket: 'ALL',
                    fetchedAt: new Date(now).toISOString(),
                    netDriftUsd: -900,
                    strikeFlows15m: [
                        { strike: strike + 500, netUsd: -1000, grossUsd: 1000, trades: 12, comboUsd: 0 },
                        { strike, netUsd: 100, grossUsd: 200, trades: 8, comboUsd: 0 },
                    ],
                },
            });
        if (path === '/api/options/iv-walls/history')
            return route.fulfill({
                json: {
                    dteBucket: 'ALL',
                    reactions: {
                        events: [
                            event,
                            { ...event, source: 'DVOL_CORRIDOR', touchedAtMs: now - 25_000_000 },
                            { ...event, reaction: 'BREAKOUT_CLOSE', touchedAtMs: now - 50_000_000 },
                        ],
                    },
                },
            });
        return route.fulfill({ json: {} });
    });
    await page.addInitScript(() => {
        localStorage.setItem(
            'btc-terminal-ui-v1',
            JSON.stringify({
                version: 2,
                state: { dataMode: 'LIVE', activeWorkspace: 'SURFACE MAP', dteFilter: 'ALL' },
            }),
        );
    });
    await page.goto('/');
    const table = page.getByRole('table', { name: 'Call wall strength' });
    await expect(table).toContainText('1 of 2', { timeout: 12000 });
    await expect(table).toContainText('50%');
    await expect(table).toContainText('Lead <1m');
    await expect(table).toContainText('Δ GEX · 15m');
    await expect(table.locator('tbody tr')).toHaveCount(1);
    const bias = table.getByRole('button', { name: 'Explain ' + strike + ' Flow ↑' });
    await expect(bias).toBeVisible();
    await expect(table).toContainText('+$100');
    await expect(table).not.toContainText('-$1K');
    await bias.click();
    await expect(table).toContainText('8 trades');
    await bias.click();
    await page.locator('.wall-validation summary').click();
    await expect(page.locator('.wall-validation')).toContainText('60-minute');
    const bounds = (await table.boundingBox())!;
    expect(bounds.x + bounds.width).toBeLessThanOrEqual(390);
});

test('major walls combine puts and calls with venue volume and preserve the original comparison', async ({page})=>{
    await page.routeWebSocket('wss://**/*', ws=>ws.close());
    const demo=await (await page.request.get('/api/deribit?mode=demo')).json();
    const now=Date.now(),end=Math.floor(now/60000)*60000;
    const expiry=new Date(now+86400000*5);
    const code=expiry.getUTCDate()+expiry.toLocaleString('en-US',{month:'short',timeZone:'UTC'}).toUpperCase()+String(expiry.getUTCFullYear()).slice(2);
    const strikes=[52000,51000,50000,49000];
    const rows=strikes.map((strike,i)=>({strike,trades:7,matched:7,excluded:0,net:80000+i*10000,gross:140000,
        calls:100000+i*10000,puts:20000,deltaUsd:2550000+i*200000,grossDelta:3100000+i*200000}));
    const candles=Array.from({length:15},(_,i)=>{
        const close=i===12?50000:50200;
        return {time:end/1000-(15-i)*60,closeTime:end-(14-i)*60000-1,low:close-15,high:close+15,
            close,open:close,delta:12,volume:25,takerBuyVolume:18.5,takerSellVolume:6.5,trades:50,quoteVolume:1250000};
    });
    demo.dataMode='LIVE';
    Object.assign(demo.lab,{asOf:now,spot:50200,terms:[{...demo.lab.terms[0],expiry:code}],
        factors:strikes.map((k,i)=>[k,Number(i>=2),+expiry,1000+i*500,.52,1,5/365])});
    demo.lab.factors.push([50000,0,+expiry,350,.52,1,5/365]);
    await page.route('**/api/**',route=>{
        const url=new URL(route.request().url());
        if(url.pathname==='/api/deribit')return route.fulfill({json:demo});
        if(url.pathname==='/api/options/net-drift')return route.fulfill({json:{
            fetchedAt:new Date(now).toISOString(),dteBucket:'ALL',wallFlows15m:{end,expiries:[code],rows}
        }});
        if(url.pathname==='/api/binance/history'&&url.searchParams.get('limit')==='180')return route.fulfill({json:{
            symbol:'BTCUSDT',source:url.searchParams.get('venue'),interval:'1m',timestamp:new Date(now).toISOString(),dataMode:'LIVE',candles
        }});
        return route.fulfill({json:{}});
    });
    await page.addInitScript(()=>{
        localStorage.setItem('btc-terminal-ui-v1',JSON.stringify({version:2,state:{dataMode:'LIVE',activeWorkspace:'SURFACE MAP',dteFilter:'ALL'}}));
    });
    await page.goto('/');
    const panel=page.locator('.wall-page .mw');
    await expect(panel).toContainText('Bullish');
    await expect(panel).toContainText('180.0 BTC');
    await expect(panel).toContainText('Up pressure');
    await expect(panel.getByRole('button',{name:'put 50000 Bounced'})).toBeVisible();
    await expect(panel).toContainText('Collecting');
    await expect(panel).toContainText('+$2.95M');
    const put = panel.getByRole('button',{name:'put 50000 Bounced'});
    await expect(put.locator('.mw-delta')).toHaveText(/^-0\.4[0-9]{2}—$/);
    await expect(put.locator('.mw-call-oi')).toContainText('350');
    await expect(put.locator('.mw-put-oi')).toContainText('2,000');
    const why = panel.getByRole('button', {name:'Why this bias?'});
    const explanation = page.getByRole('dialog', {name:'Bullish bias'});
    await why.click();
    await expect(explanation).toContainText('bounced off the $50,000 put wall');
    await expect(explanation).toContainText('+$2.95M');
    await expect(explanation).toContainText('Put delta is -0.');
    await expect(explanation).toContainText('call OI is 350 BTC and put OI is 2,000 BTC');
    await expect(explanation).toContainText('180.0 BTC');
    await expect(explanation).toContainText('$49,950–$50,050');
    await expect(explanation).toContainText('$51,000');
    await expect(explanation).toContainText('comparable 15-minute snapshot is missing');
    await page.keyboard.press('Escape');
    await expect(explanation).not.toBeVisible();
    await expect(why).toBeFocused();
    await page.setViewportSize({width:390,height:844});
    await why.click();
    await expect(explanation).toBeVisible();
    expect(await explanation.evaluate(el=>el.scrollWidth<=el.clientWidth+1)).toBe(true);
    await explanation.getByRole('button',{name:'Close explanation'}).click();
    await panel.getByRole('button',{name:'put 50000 Bounced'}).click();
    await expect(panel).toContainText('7 of 7 ordinary trades');
    await expect(panel).toContainText('Gross DEX');
    await expect(put.locator('.mw-delta')).toBeVisible();
    await expect(put.locator('.mw-mini')).toContainText('Call OI 350');
    await expect(put.locator('.mw-mini')).toContainText('Put OI 2,000');
    await expect(panel.locator('.mw-expiries')).toContainText(new Date(+expiry).toISOString().slice(0,10));
    expect(await panel.evaluate(el=>el.scrollWidth<=el.clientWidth+1)).toBe(true);
    await page.locator('.wall-legacy>summary').click();
    await expect(page.getByRole('table',{name:'Call wall strength'})).toBeVisible();
    await page.getByRole('navigation',{name:'Terminal views'}).getByRole('button',{name:'Chart',exact:true}).click();
    await page.setViewportSize({width:1440,height:900});
    await expect(page.locator('.mw-small')).toContainText('Bounced');
    await page.locator('.mw-small').getByRole('button',{name:'Why this bias?'}).click();
    await expect(explanation).toBeVisible();
    await page.mouse.click(15,15);
    await expect(explanation).not.toBeVisible();
});
