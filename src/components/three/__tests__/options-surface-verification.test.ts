import { describe, expect, it } from 'vitest';
import { applyScenarioToTerrainData } from '../glslSurfaceShader';
import { buildInterpolatedRenderGrid, interpolateObservedCell } from '../terrain/interpolation';
import { getMetricConfig } from '../terrain/metric';
import { createTerrainViewportModel } from '../terrain/viewport';
import { calculateBlack76Greeks } from '../../../lib/quant/engine';
import { calculateCharmExposureUsdPerDay } from '../../../lib/terrain/engine';
import { TERRAIN_ASSUMPTION_MODEL, TERRAIN_SCHEMA_VERSION, type TerrainDataContractV2, type TerrainSurfaceCell } from '../../../lib/terrain/types';

function makeCell(overrides: Partial<TerrainSurfaceCell>): TerrainSurfaceCell {
    return {
        strike: 100_000,
        expiry: '2026-12-11',
        dte: 10,
        observed: true,
        rawDelta: 0.5,
        rawGamma: 0.0001,
        rawVanna: 0.1,
        rawCharm: -0.02,
        gexExposure: 1_000_000,
        vannaExposure: 250_000,
        charmExposure: -10_000,
        callGexExposure: 1_200_000,
        putGexExposure: -200_000,
        openInterestBtc: 100,
        openInterestUsd: 10_000_000,
        iv: 52,
        gexIntensity: 50,
        vannaIntensity: 25,
        charmIntensity: 10,
        oiIntensity: 40,
        gexBand: 'MEDIUM',
        vannaBand: 'LOW',
        charmBand: 'LOW',
        oiBand: 'LOW',
        confluenceScore: 40,
        confluenceBand: 'LOW',
        behaviorZone: 'NEUTRAL',
        gex: 1_000_000,
        callGex: 1_200_000,
        putGex: -200_000,
        openInterest: 100,
        gamma: 0.0001,
        ...overrides,
    };
}

function makeContract(): TerrainDataContractV2 {
    const row1 = [
        makeCell({ strike: 95_000, dte: 5, expiry: '2026-12-06', iv: 58, observed: true }),
        makeCell({ strike: 100_000, dte: 5, expiry: '2026-12-06', iv: 50, observed: false, openInterestBtc: 0, gexExposure: 0 }),
        makeCell({ strike: 105_000, dte: 5, expiry: '2026-12-06', iv: 54, observed: true }),
    ];
    const row2 = [
        makeCell({ strike: 95_000, dte: 30, expiry: '2026-12-31', iv: 62, observed: true }),
        makeCell({ strike: 100_000, dte: 30, expiry: '2026-12-31', iv: 56, observed: true }),
        makeCell({ strike: 105_000, dte: 30, expiry: '2026-12-31', iv: 60, observed: false, openInterestBtc: 0, gexExposure: 0 }),
    ];

    return {
        schemaVersion: TERRAIN_SCHEMA_VERSION,
        timestamp: '2026-12-01T15:00:00.000Z',
        dataMode: 'LIVE',
        assumptionModel: TERRAIN_ASSUMPTION_MODEL,
        spotPrice: 100_000,
        summary: {
            totalCallGex: 2_400_000,
            totalPutGex: -400_000,
            netGex: 2_000_000,
            totalVannaExposure: 500_000,
            totalCharmExposure: -30_000,
            totalOpenInterest: 400,
            gammaFlip: 98_500,
            maxPainStrike: 100_000,
            topPositiveGexStrike: 105_000,
            topNegativeGexStrike: 95_000,
            callWallExposure: 1_200_000,
            putWallExposure: -400_000,
            contractsCount: 4,
        },
        scales: {
            gex: { min: -400_000, max: 1_200_000, robustAbsMax: 1_200_000, unit: 'USD' },
            vanna: { min: -250_000, max: 250_000, robustAbsMax: 250_000, unit: 'USD' },
            charm: { min: -10_000, max: 10_000, robustAbsMax: 10_000, unit: 'USD/d' },
            openInterest: { min: 0, max: 200, robustAbsMax: 200, unit: 'BTC' },
        },
        strikes: [95_000, 100_000, 105_000],
        expirations: ['2026-12-06', '2026-12-31'],
        dtes: [5, 30],
        surfaceGrid: [row1, row2],
        keyLevels: {
            gammaFlip: { strike: 98_500, gexExposure: 0, curve: [], crossings: [98_500] },
            callWall: { strike: 105_000, exposure: 1_200_000 },
            putWall: { strike: 95_000, exposure: -400_000 },
            primaryMaxPain: null,
        },
        maxPainByExpiry: [],
        confluenceLevels: [],
        vannaContours: [],
        charmGlyphs: [],
        confluenceFloor: [],
        keyContracts: [],
        topContracts: [],
    };
}

describe('Options 3D Surface Mathematical Parity & Observed Interpolation', () => {
    it('applyScenarioToTerrainData uses r = 0.0 and divides daily charm by 365', () => {
        const contract = makeContract();
        const shocked = applyScenarioToTerrainData(contract, 'VOL_+20');
        const cell = shocked.surfaceGrid[0][0];
        const tte = cell.dte / 365;
        const ivDec = (cell.iv ?? 58) / 100;
        const callGreeks = calculateBlack76Greeks(shocked.spotPrice, cell.strike, tte, ivDec, 0.0, 'call');
        const putGreeks = calculateBlack76Greeks(shocked.spotPrice, cell.strike, tte, ivDec, 0.0, 'put');

        // Recompute call/put OI split identically
        const orig = contract.surfaceGrid[0][0];
        const callShare = Math.abs(orig.callGex) / (Math.abs(orig.callGex) + Math.abs(orig.putGex));
        const callOi = orig.openInterestBtc * callShare;
        const putOi = orig.openInterestBtc * (1 - callShare);
        const expectedCharm =
            calculateCharmExposureUsdPerDay(callGreeks.charm, callOi, shocked.spotPrice, 'call') +
            calculateCharmExposureUsdPerDay(putGreeks.charm, putOi, shocked.spotPrice, 'put');

        expect(cell.charmExposure).toBeCloseTo(expectedCharm, 2);
    });

    it('interpolation weights only observed === true corners and avoids zero-smearing', () => {
        const contract = makeContract();
        const ivMetric = getMetricConfig('iv');

        // Between strike 95k (obs IV 58) and 100k (UNOBSERVED) at dte=5:
        // must remain 58 instead of averaging down with unobserved 0!
        const sample = interpolateObservedCell(
            contract.surfaceGrid,
            contract.strikes,
            contract.dtes,
            97_500,
            5,
            ivMetric,
        );
        expect(sample.observed).toBe(true);
        expect(sample.value).toBeCloseTo(58, 4);

        const renderGrid = buildInterpolatedRenderGrid(contract.surfaceGrid, ivMetric, 5, 3);
        expect(renderGrid.samples[0][1].observed).toBe(true);
        expect(renderGrid.samples[0][1].value).toBeGreaterThan(50);
    });

    it('returns unobserved sample inside completely empty all-unobserved brackets', () => {
        const emptyRow = [
            makeCell({ strike: 90_000, dte: 1, observed: false, iv: null, gexExposure: 0 }),
            makeCell({ strike: 95_000, dte: 1, observed: false, iv: null, gexExposure: 0 }),
        ];
        const ivMetric = getMetricConfig('iv');
        const res = interpolateObservedCell([emptyRow, emptyRow], [90_000, 95_000], [1, 7], 92_500, 3, ivMetric);
        expect(res.observed).toBe(false);
        expect(res.observedWeight).toBe(0);
        expect(res.value).toBe(0);
    });

    it('supports IV metric viewport with percentage labels and non-negative domain', () => {
        const contract = makeContract();
        const viewport = createTerrainViewportModel(contract, 'iv');
        expect(viewport.metric).toBe('iv');
        expect(viewport.exposureDomain[0]).toBe(0);
        expect(viewport.exposureDomain[1]).toBeGreaterThanOrEqual(60);
        expect(viewport.exposureTicks.every((t) => t.label.endsWith('%'))).toBe(true);
        expect(viewport.dteTicks.length).toBeGreaterThan(0);
    });
});
