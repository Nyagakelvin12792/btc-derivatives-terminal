import { describe, expect, it } from 'vitest';
import { calculateCompleteTpoProfiles, calculateFixedRangeTpoProfile, type TpoBarInput } from './tpo-profile';

describe('Complete TPO Market Profile Engine (UX21)', () => {
    it('computes Initial Balance (A & B), TPO POC/VAH/VAL, Single Prints, Poor High, and Naked POC', () => {
        const day1Start = Math.floor(Date.UTC(2026, 10, 20, 0, 0, 0) / 1000);
        const day2Start = Math.floor(Date.UTC(2026, 10, 21, 0, 0, 0) / 1000);

        const bars: TpoBarInput[] = [
            // Period A (00:00) & B (00:30): IB = 95,000 .. 95,400
            { time: day1Start, open: 95050, high: 95250, low: 95000, close: 95200 },
            { time: day1Start + 1800, open: 95200, high: 95400, low: 95100, close: 95350 },
            // Period C (01:00): fast rally up through 95,600..95,800 (only C prints there -> Single Prints!)
            { time: day1Start + 3600, open: 95350, high: 96300, low: 95300, close: 96200 },
            // Period D (01:30) & E (02:00): balance & poor high at 96,400 (multiple periods stop at 96,400)
            { time: day1Start + 5400, open: 96200, high: 96400, low: 96000, close: 96150 },
            { time: day1Start + 7200, open: 96150, high: 96400, low: 96050, close: 96300 },
            // Day 2 trades strictly above Day 1's TPO POC so Day 1 POC becomes a Naked POC (nPOC)
            { time: day2Start, open: 96800, high: 97200, low: 96700, close: 97100 },
            { time: day2Start + 1800, open: 97100, high: 97300, low: 96900, close: 97250 },
        ];

        const summary = calculateCompleteTpoProfiles(bars, {
            periodMinutes: 30,
            tickStepUsd: 200,
            valueAreaPercent: 70,
        });

        expect(summary.sessions).toHaveLength(2);
        const day1 = summary.sessions[0];
        expect(day1.initialBalanceLow).toBe(95000);
        expect(day1.initialBalanceHigh).toBe(95400);
        expect(day1.tpoVal).toBeLessThanOrEqual(day1.tpoPoc);
        expect(day1.tpoVah).toBeGreaterThanOrEqual(day1.tpoPoc);
        expect(day1.poorHigh).not.toBeNull();
        expect(day1.singlePrints.length).toBeGreaterThan(0);
        expect(day1.isNakedPoc).toBe(true);
        expect(summary.nakedPocs.length).toBeGreaterThanOrEqual(1);
    });

    it('clears Naked POC status once a subsequent session touches the prior POC', () => {
        const day1Start = Math.floor(Date.UTC(2026, 10, 20, 0, 0, 0) / 1000);
        const day2Start = Math.floor(Date.UTC(2026, 10, 21, 0, 0, 0) / 1000);

        const bars: TpoBarInput[] = [
            { time: day1Start, open: 95000, high: 95400, low: 95000, close: 95200 },
            { time: day1Start + 1800, open: 95200, high: 95400, low: 95000, close: 95300 },
            // Day 2 sweeps directly back through Day 1 POC
            { time: day2Start, open: 96000, high: 96100, low: 94900, close: 95500 },
        ];

        const summary = calculateCompleteTpoProfiles(bars, { tickStepUsd: 200 });
        expect(summary.sessions[0].isNakedPoc).toBe(false);
        expect(summary.nakedPocs).toHaveLength(0);
    });

    it('supports Independent Fixed Range TPO with 1,000+ rows and 15m/240m periods (UX21.2)', () => {
        const base = Math.floor(Date.UTC(2026, 10, 20, 4, 0, 0) / 1000);
        const bars: TpoBarInput[] = Array.from({ length: 48 }, (_, i) => ({
            time: base + i * 900,
            open: 90_000 + i * 40,
            high: 90_400 + i * 40,
            low: 89_800 + i * 40,
            close: 90_200 + i * 40,
        }));

        const fixed1000 = calculateFixedRangeTpoProfile(bars, 4, 40, {
            periodMinutes: 15,
            rowsLayout: 'NUMBER_OF_ROWS',
            rowSize: 1000,
            valueAreaPercent: 70,
        });
        expect(fixed1000).not.toBeNull();
        expect(fixed1000!.rows).toHaveLength(1000);
        expect(fixed1000!.tpoVal).toBeLessThanOrEqual(fixed1000!.tpoPoc);
        expect(fixed1000!.tpoVah).toBeGreaterThanOrEqual(fixed1000!.tpoPoc);

        const fixed4h = calculateFixedRangeTpoProfile(bars, 0, bars.length - 1, {
            periodMinutes: 240,
            rowsLayout: 'NUMBER_OF_ROWS',
            rowSize: 64,
        });
        expect(fixed4h).not.toBeNull();
        expect(fixed4h!.rows).toHaveLength(64);
    });
});
