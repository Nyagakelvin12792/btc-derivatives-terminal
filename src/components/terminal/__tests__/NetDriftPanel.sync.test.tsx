import React from 'react';
import { describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import NetDriftPanel from '../NetDriftPanel';
import type { NetDriftSummaryV1 } from '../../../lib/options/net-drift';

function buildSummary(baseMs: number): NetDriftSummaryV1 {
    return {
        requestedStartMs: baseMs,
        requestedEndMs: baseMs + 60 * 60_000,
        historyComplete: true,
        historyRange: '24h',
        dteBucket: 'ALL',
        fetchedAt: new Date(baseMs + 60 * 60_000).toISOString(),
        spotPrice: 97_500,
        tradeCount: 24,
        windowMinutes: 60,
        coverageStatus: 'MEASURED',
        sampleStartMs: baseMs,
        sampleEndMs: baseMs + 60 * 60_000,
        recent15mDriftUsd: 185_000,
        recent15mTradeCount: 8,
        recent60mDriftUsd: 420_000,
        callDriftUsd: 620_000,
        putDriftUsd: 200_000,
        netDriftUsd: 420_000,
        callBuyUsd: 700_000,
        callSellUsd: 80_000,
        putBuyUsd: 260_000,
        putSellUsd: 60_000,
        bias: 'BULLISH_DRIFT',
        series: [
            {
                timestampMs: baseMs,
                callDriftUsd: 100_000,
                putDriftUsd: 80_000,
                netDriftUsd: 20_000,
                callVolumeUsd: 180_000,
                putVolumeUsd: 120_000,
                tradeCount: 4,
                spotPrice: 97_000,
            },
            {
                timestampMs: baseMs + 20 * 60_000,
                callDriftUsd: 260_000,
                putDriftUsd: 120_000,
                netDriftUsd: 140_000,
                callVolumeUsd: 320_000,
                putVolumeUsd: 180_000,
                tradeCount: 7,
                spotPrice: 97_150,
            },
            {
                timestampMs: baseMs + 40 * 60_000,
                callDriftUsd: 440_000,
                putDriftUsd: 160_000,
                netDriftUsd: 280_000,
                callVolumeUsd: 490_000,
                putVolumeUsd: 240_000,
                tradeCount: 6,
                spotPrice: 97_320,
            },
            {
                timestampMs: baseMs + 60 * 60_000,
                callDriftUsd: 620_000,
                putDriftUsd: 200_000,
                netDriftUsd: 420_000,
                callVolumeUsd: 700_000,
                putVolumeUsd: 280_000,
                tradeCount: 7,
                spotPrice: 97_500,
            },
        ],
        wallLevels: [],
        recentPrints: [],
    };
}

describe('NetDriftPanel Task 01 component sync contract', () => {
    const baseMs = Date.UTC(2025, 0, 15, 14, 0, 0);

    it('renders explicit loading feedback while delayed /api/options/net-drift is still pending', () => {
        const html = renderToStaticMarkup(
            <NetDriftPanel data={null} loading={true} dataMode="LIVE" />,
        );
        expect(html).toContain('data-testid="net-drift-panel"');
        expect(html).toContain('Loading Deribit BTC option prints…');
    });

    it('places mode controls outside canvas host, defaults to Aligned to price, and exposes Zoom both', () => {
        const summary = buildSummary(baseMs);
        const onZoom = vi.fn();
        const html = renderToStaticMarkup(
            <NetDriftPanel
                data={summary}
                loading={false}
                dataMode="LIVE"
                pricePlotWidthPx={1280}
                rightGutterPx={72}
                visibleTimeBounds={{ fromSec: baseMs / 1000, toSec: (baseMs + 60 * 60_000) / 1000 }}
                onZoomToTimeWindow={onZoom}
            />,
        );

        expect(html).toContain('data-testid="net-drift-panel"');
        expect(html).toContain('data-sync-mode="ALIGNED_TO_PRICE"');
        expect(html).toContain('data-coverage-status="MEASURED"');
        expect(html).toContain('data-series-count="4"');

        const controlsIdx = html.indexOf('data-testid="net-drift-controls-bar"');
        const hostIdx = html.indexOf('data-testid="net-drift-canvas-host"');
        const canvasIdx = html.indexOf('data-testid="net-drift-canvas"');
        expect(controlsIdx).toBeGreaterThan(-1);
        expect(hostIdx).toBeGreaterThan(controlsIdx);
        expect(canvasIdx).toBeGreaterThan(hostIdx);

        expect(html).toMatch(/data-testid="net-drift-mode-aligned"[^>]*aria-pressed="true"/);
        expect(html).toMatch(/data-testid="net-drift-fit-toggle"[^>]*aria-pressed="false"/);
        expect(html).toContain('data-testid="net-drift-zoom-chart-btn"');
    });

    it('filters permitted series to points at or before replayCursorMs to prevent future leakage', () => {
        const summary = buildSummary(baseMs);
        const cutoffMs = baseMs + 25 * 60_000;
        const html = renderToStaticMarkup(
            <NetDriftPanel
                data={summary}
                loading={false}
                dataMode="LIVE"
                replayCursorMs={cutoffMs}
            />,
        );
        expect(html).toContain('data-series-count="0"');
    });

    it('expands a short sample on a multi-week chart without changing price zoom', () => {
        const html = renderToStaticMarkup(<NetDriftPanel data={buildSummary(baseMs)}
            visibleTimeBounds={{fromSec:baseMs/1000-2600000,toSec:baseMs/1000+3600}} />);
        expect(html).toContain('data-sync-mode="FLOW_ONLY"');
        expect(html).toContain('independent time');
    });

    it('renders explicit LIVE-mode notice in DEMO mode', () => {
        const html = renderToStaticMarkup(
            <NetDriftPanel data={null} loading={false} dataMode="DEMO" />,
        );
        expect(html).toContain('data-testid="net-drift-panel"');
        expect(html).toContain('Deribit Live Options Net Drift requires LIVE mode');
    });
});

import { driftPoint } from '../drift-view';

it('leaves missing minutes blank and preserves an observed zero', () => {
    const feed = buildSummary(Date.UTC(2025, 0, 15));
    const t = feed.series[0].timestampMs / 1000;
    const sample = { ...feed, series: [{ ...feed.series[0], netDriftUsd: 0 }, ...feed.series.slice(1)] };
    expect(driftPoint(sample, t - 1)).toBeNull();
    expect(driftPoint(sample, t)?.netDriftUsd).toBe(0);
    expect(driftPoint(sample, t + 60)).toBeNull();
    expect(driftPoint(sample, t + 1200)?.netDriftUsd).toBe(140000);
});

import { wallWatch } from '../drift-view';

it('requires fresh consecutive rising samples near the same current wall', () => {
    const now = Date.UTC(2026, 0, 1, 12);
    const feed = buildSummary(now - 3600000);
    feed.wallLevels = [{id:'PUT_WALL',strike:97500,label:'Put wall'} as NetDriftSummaryV1['wallLevels'][number]];
    feed.series = [0,1].map(i=>({...feed.series[0],timestampMs:now-(1-i)*60000,spotPrice:97500,netDriftUsd:-500+i*50}));
    expect(wallWatch(feed,now)?.delta).toBe(50);
    expect(wallWatch({...feed,wallLevels:[{...feed.wallLevels[0],id:'GAMMA_FLIP'}]},now)).toBeNull();
    expect(wallWatch(feed,now+121000)).toBeNull();
    expect(wallWatch({...feed,spotPrice:98000},now)).toBeNull();
    feed.series[0].timestampMs-=60000;
    expect(wallWatch(feed,now)).toBeNull();
    feed.series[0].timestampMs+=60000;
    feed.series[0].netDriftUsd=0;
    expect(wallWatch(feed,now)).toBeNull();
});

import {displayFlow,intervalMs} from '../drift-view';
it('carries balances only inside the verified suffix and leaves the raw prints alone',()=>{
    const t=Date.UTC(2026,11,12);
    const feed={...buildSummary(t),historyComplete:false,coveredFromMs:t+10*60000,bucketMs:60000};
    const raw=structuredClone(feed.series);
    const plot=displayFlow(feed);
    expect(plot.some(p=>p.timestampMs===t+5*60000)).toBe(false);
    const quiet=plot.find(p=>p.timestampMs===t+21*60000);
    expect(quiet).toMatchObject({tradeCount:0,spotPrice:0,callVolumeUsd:0,putVolumeUsd:0,netDriftUsd:raw[1].netDriftUsd});
    expect(feed.series).toEqual(raw);
    expect(displayFlow({...feed,coveredFromMs:null})).toEqual(raw);
    expect(intervalMs({...feed,sampleEndMs:t+86400000})).toBe(60000);
});
it('holds through a quiet tail only up to the fetched time',()=>{
    const t=Date.UTC(2026,11,12);
    const feed=buildSummary(t);
    const plot=displayFlow({...feed,coveredFromMs:t,series:feed.series.slice(0,1)});
    expect(plot).toHaveLength(61);
    expect(plot.at(-1)?.timestampMs).toBe(feed.requestedEndMs);
    expect(plot.at(-1)?.tradeCount).toBe(0);
});

import {plotBalances} from '../drift-view';
it('draws a continuous balance with no measured hover, price or change in an unknown interval',()=>{
 const t=Date.UTC(2026,11,12);
 const feed={...buildSummary(t),historyComplete:false,coveredFromMs:null,bucketMs:60000};
 const before=structuredClone(feed.series);
 const series=plotBalances(feed);
 expect(series).toHaveLength(61);
 expect(series[1]).toMatchObject({held:true,spotPrice:0,netDriftUsd:series[0].netDriftUsd});
 expect(driftPoint({...feed,series},t/1000+60)).toBeNull();
 expect(feed.series).toEqual(before);
 expect(series.every((p,i)=>p.timestampMs===t+i*60000)).toBe(true);
});
