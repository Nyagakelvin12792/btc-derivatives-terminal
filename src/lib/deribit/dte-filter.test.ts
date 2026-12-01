import { describe, expect, it } from 'vitest';
import {
    DERIBIT_DTE_FILTERS,
    filterDeribitOptionsByDte,
    isDeribitDteFilter,
    normalizeDeribitDteFilter,
    normalizeLegacyDteQueryParam,
} from './dte-filter';
import type { NormalizedDeribitOption } from './types';

function makeOpt(dte: number, expiryStr: string, openInterest = 100): NormalizedDeribitOption {
    return {
        dte,
        expiryStr,
        openInterest,
    } as unknown as NormalizedDeribitOption;
}

describe('Deribit granular 0D-30D DTE filters', () => {
    it('supports every granular day from 0D to 30D plus ALL, while rejecting legacy 0-2D and 90D', () => {
        expect(DERIBIT_DTE_FILTERS).toHaveLength(32);
        expect(isDeribitDteFilter('0D')).toBe(true);
        expect(isDeribitDteFilter('1D')).toBe(true);
        expect(isDeribitDteFilter('2D')).toBe(true);
        expect(isDeribitDteFilter('3D')).toBe(true);
        expect(isDeribitDteFilter('15D')).toBe(true);
        expect(isDeribitDteFilter('30D')).toBe(true);
        expect(isDeribitDteFilter('ALL')).toBe(true);
        expect(isDeribitDteFilter('0-2D')).toBe(false);
        expect(isDeribitDteFilter('90D')).toBe(false);
        expect(normalizeDeribitDteFilter('0-2D')).toBe('0D');
        expect(normalizeLegacyDteQueryParam('0-2d')).toBe('0D');
    });

    it('strictly isolates 0DTE front expiry and excludes 1.5D / 2D contracts', () => {
        const options = [
            makeOpt(0.35, '2DEC26', 1500),
            makeOpt(0.35, '2DEC26', 900),
            makeOpt(1.35, '3DEC26', 1200),
            makeOpt(2.35, '4DEC26', 8000),
            makeOpt(6.9, '8DEC26', 5000),
        ];

        const zeroDte = filterDeribitOptionsByDte(options, '0D');
        expect(zeroDte.map((o) => o.expiryStr)).toEqual(['2DEC26', '2DEC26']);

        const oneDay = filterDeribitOptionsByDte(options, '1D');
        expect(oneDay.map((o) => o.expiryStr)).toEqual(['3DEC26']);

        const twoDay = filterDeribitOptionsByDte(options, '2D');
        expect(twoDay.map((o) => o.expiryStr)).toEqual(['4DEC26']);
    });

    it('isolates single nearest expiry on 0D if post-expiry rollover temporarily leaves dte > 1.0', () => {
        const rolloverChain = [
            makeOpt(1.02, '3DEC26', 1100),
            makeOpt(2.02, '4DEC26', 9000),
            makeOpt(9.02, '11DEC26', 14000),
        ];
        const zeroRollover = filterDeribitOptionsByDte(rolloverChain, '0D');
        expect(zeroRollover.map((o) => o.expiryStr)).toEqual(['3DEC26']);
    });

    it('uses inclusive cumulative horizons for 7D, 14D, 30D, and ALL', () => {
        const options = [0.5, 2, 6.9, 8, 21, 45].map((dte, i) => makeOpt(dte, `EXP${i}`, 100));
        expect(filterDeribitOptionsByDte(options, '7D').map((o) => o.dte)).toEqual([0.5, 2, 6.9]);
        expect(filterDeribitOptionsByDte(options, '14D').map((o) => o.dte)).toEqual([0.5, 2, 6.9, 8]);
        expect(filterDeribitOptionsByDte(options, '30D').map((o) => o.dte)).toEqual([0.5, 2, 6.9, 8, 21]);
        expect(filterDeribitOptionsByDte(options, 'ALL')).toBe(options);
    });
});
