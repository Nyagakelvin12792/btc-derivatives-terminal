import { describe, expect, it } from 'vitest';
import {
    buildObservation,
    deriveHashRibbons,
    deriveLiquidity,
    parseFredCsv,
    parseVintageCsv,
    type MacroObservation,
} from './catalog';
import { evaluateMacroBlackout, sessionDates } from './macro-calendar';
import { assessMacroSvaf } from './svaf-engine';

describe('BTC-macros SVAF merge & institutional streams (UX21)', () => {
    it('computes Net Liquidity strictly from WALCL - WTREGEN - RRPONTSYD without future alignment', () => {
        const walclCsv = 'observation_date,WALCL\n2026-10-07,6800000\n2026-10-14,6900000';
        const tgaCsv = 'observation_date,WTREGEN\n2026-10-07,800000\n2026-10-14,750000\n2026-10-21,500000';
        const rrpCsv = 'observation_date,RRPONTSYD\n2026-10-07,200\n2026-10-14,150';

        const walcl = parseFredCsv(walclCsv, 'walcl');
        const tga = parseFredCsv(tgaCsv, 'wtregen');
        const rrp = parseFredCsv(rrpCsv, 'rrponsl');

        const liq = deriveLiquidity(walcl, tga, rrp);
        expect(liq).toHaveLength(2);
        expect(liq[0].value).toBeCloseTo(6800 - 800 - 200, 3);
        expect(liq[1].value).toBeCloseTo(6900 - 750 - 150, 3);
    });

    it('derives 30d / 60d Hash Ribbons strictly from contiguous daily observations', () => {
        const startMs = Date.parse('2026-08-01T00:00:00Z');
        const series: MacroObservation[] = [];
        for (let i = 0; i < 65; i++) {
            const asOf = new Date(startMs + i * 86_400_000).toISOString().slice(0, 10);
            const hashrate = i < 35 ? 600e6 : 750e6;
            series.push(buildObservation('hashrate', 'coinmetrics', asOf, hashrate, hashrate, 'https://coinmetrics.io'));
        }
        const ribbons = deriveHashRibbons(series);
        expect(ribbons.length).toBe(6);
        expect(ribbons.at(-1)!.value).toBeGreaterThan(1.05);
    });

    it('enforces Layer 0 blackout ±2h around FOMC and elevates within 24h', () => {
        const fomcMs = Date.parse('2026-12-09T19:00:00Z');
        const insideBlackout = evaluateMacroBlackout(fomcMs - 45 * 60_000);
        expect(insideBlackout.active).toBe(true);
        expect(insideBlackout.severity).toBe('BLACKOUT_2H');

        const inside24h = evaluateMacroBlackout(fomcMs - 10 * 3_600_000);
        expect(inside24h.active).toBe(false);
        expect(inside24h.severity).toBe('ELEVATED_24H');

        const clearMs = Date.parse('2026-11-22T12:00:00Z');
        const clear = evaluateMacroBlackout(clearMs);
        expect(clear.active).toBe(false);
        expect(clear.severity).toBe('CLEAR');
    });

    it('triggers Layer 0 real-yield override and HY credit halt correctly in assessMacroSvaf', () => {
        const nowIso = '2026-11-22';
        const prev28Iso = '2026-10-25';
        const prev90Iso = '2026-08-24';
        const nowMs = Date.parse('2026-11-22T12:00:00Z');

        const makePair = (id: string, provider: string, v0: number, v1: number): MacroObservation[] => [
            buildObservation(id, provider, prev28Iso, v0, v0, 'https://fred.stlouisfed.org'),
            buildObservation(id, provider, nowIso, v1, v1, 'https://fred.stlouisfed.org'),
        ];

        const histories: Record<string, MacroObservation[]> = {
            walcl: makePair('walcl', 'fred', 6800, 6850),
            wtregen: makePair('wtregen', 'fred', 800, 750),
            rrponsl: makePair('rrponsl', 'fred', 200, 150),
            net_liquidity: [
                buildObservation('net_liquidity', 'derived', prev90Iso, 5700, 5700, 'https://fred.stlouisfed.org', {}, 'derived'),
                buildObservation('net_liquidity', 'derived', nowIso, 5950, 5950, 'https://fred.stlouisfed.org', {}, 'derived'),
            ],
            dfii10: makePair('dfii10', 'fred', 1.8, 2.2), // +40 bps -> restrictive override
            hy_oas: makePair('hy_oas', 'fred', 3.2, 5.4), // >= 5.0% -> Layer 0 HALT
            stablecoin_mcap: makePair('stablecoin_mcap', 'defillama', 200, 210),
            funding_rate: [buildObservation('funding_rate', 'okx', '2026-11-22T08:00:00Z', 0.0001, 0.01, 'https://okx.com')],
            fear_greed: [buildObservation('fear_greed', 'alternative', nowIso, 52, 52, 'https://alternative.me')],
        };

        const result = assessMacroSvaf(histories, nowMs);
        expect(result.handoff.realYieldOverride).toBe(true);
        expect(result.handoff.macro).toBe('RESTRICTIVE');
        expect(result.handoff.layer0.status).toBe('HALT');
        expect(result.handoff.layer0.sizeMultiplier).toBe(0);
        expect(result.handoff.overall).toBe('MANUAL_RISK_VETO');
    });

    it('rejects vintage CSV with future dates relative to vintage boundary', () => {
        const badCsv = 'observation_date,WALCL_20261120\n2026-11-18,6800\n2026-11-25,6850';
        expect(() => parseVintageCsv(badCsv, 'WALCL', '2026-11-20')).toThrow();
        const goodCsv = 'observation_date,WALCL_20261120\n2026-11-11,6790\n2026-11-18,6800';
        expect(parseVintageCsv(goodCsv, 'WALCL', '2026-11-20').rows).toHaveLength(2);
        expect(sessionDates('2026-11-27', 5)).toHaveLength(5);
    });
});
