import { describe, expect, it } from 'vitest';
import type { DemoMarketBar } from '../ui/market-fixtures';
import {
    buildDeduplicatedAoiLevels,
    detectAoiOrderflowSignals,
} from './aoi-orderflow-signals';

function makeBar(time: number, open: number, high: number, low: number, close: number, volume: number): DemoMarketBar {
    return { time: time as DemoMarketBar['time'], open, high, low, close, volume };
}

describe('Real-time AOI Absorption, Rejection & Exhaustion Engine', () => {
    it('ignores VAH, VAL and sigma bands even if they overlap a real wall', () => {
        const levels = buildDeduplicatedAoiLevels({
            callWall: 70_000,
            upper1Sigma: 70_050, // within 0.15%
            vah: 69_200,
            putWall: 64_000,
            lower1Sigma: 64_040, // within 0.15%
            val: 65_200,
            spot: 67_000,
        });

        expect(levels).toHaveLength(2);
        const callMerged = levels.find((l) => l.shortTag.includes('CW'));
        const putMerged = levels.find((l) => l.shortTag.includes('PW'));
        expect(callMerged?.shortTag).toBe('CW');
        expect(putMerged?.shortTag).toBe('PW');
    });

    it('detects live Bid Absorption and Bullish Rejection at Put Wall', () => {
        const t0 = 1_700_000_000;
        const bars: DemoMarketBar[] = Array.from({ length: 24 }, (_, i) =>
            makeBar(t0 + i * 3600, 65_600, 65_800, 65_400, 65_650, 100),
        );

        // Append live bar slamming Put Wall ($64,000) with heavy volume + aggressive sell delta but holding with lower wick
        bars.push(makeBar(t0 + 24 * 3600, 64_250, 64_320, 63_820, 64_080, 260));
        const levels = buildDeduplicatedAoiLevels({
            callWall: 70_000,
            putWall: 64_000,
            val: 64_800,
            spot: 64_080,
        });

        // Feed explicit negative true-flow delta on the live developing bar -> Bid Absorption at Put Wall
        const absResult = detectAoiOrderflowSignals(bars, levels, -120);
        expect(absResult.liveSignal).not.toBeNull();
        expect(absResult.liveSignal?.kind).toBe('ABSORPTION');
        expect(absResult.liveSignal?.bias).toBe('BULLISH');
        expect(absResult.liveSignal?.badgeText).toBe('ABS+ PW');

        // Pin-bar sweep below Put Wall & strong green reclaim -> Bullish Rejection at Put Wall
        bars[bars.length - 1] = makeBar(t0 + 24 * 3600, 64_020, 64_240, 63_720, 64_210, 220);
        const rejResult = detectAoiOrderflowSignals(bars, levels);
        expect(rejResult.liveSignal?.kind).toBe('REJECTION');
        expect(rejResult.liveSignal?.bias).toBe('BULLISH');
        expect(rejResult.liveSignal?.badgeText).toBe('REJ↓ PW');
    });

    it('detects Upside Ask Absorption & Exhaustion at Call Wall and caps recent output to 6 markers', () => {
        const t0 = 1_700_100_000;
        const bars: DemoMarketBar[] = Array.from({ length: 22 }, (_, i) =>
            makeBar(t0 + i * 3600, 68_500, 68_700, 68_300, 68_550, 120),
        );
        // 3-bar thrust into Call Wall ($70,000)
        bars.push(makeBar(t0 + 22 * 3600, 68_600, 69_250, 68_550, 69_200, 180));
        bars.push(makeBar(t0 + 23 * 3600, 69_200, 69_980, 69_150, 69_900, 240));
        // Exhaustion doji right at Call Wall with drying volume (70 vs 240) and small body
        bars.push(makeBar(t0 + 24 * 3600, 69_910, 70_080, 69_840, 69_920, 70));

        const levels = buildDeduplicatedAoiLevels({
            callWall: 70_000,
            putWall: 64_000,
            spot: 69_920,
        });

        const exhResult = detectAoiOrderflowSignals(bars, levels);
        expect(exhResult.liveSignal?.kind).toBe('EXHAUSTION');
        expect(exhResult.liveSignal?.bias).toBe('BEARISH');
        expect(exhResult.liveSignal?.badgeText).toBe('EXH↑ CW');
        expect(exhResult.recentSignals.length).toBeLessThanOrEqual(6);
    });

    it('detects live Ask Absorption (ABS-) when heavy aggressive buying stalls at Call Wall', () => {
        const t0 = 1_700_200_000;
        const bars: DemoMarketBar[] = Array.from({ length: 24 }, (_, i) =>
            makeBar(t0 + i * 3600, 68_400, 68_600, 68_200, 68_450, 100),
        );
        bars.push(makeBar(t0 + 24 * 3600, 69_750, 70_180, 69_700, 69_920, 260));
        const levels = buildDeduplicatedAoiLevels({
            callWall: 70_000,
            putWall: 64_000,
            spot: 69_920,
        });

        const absAsk = detectAoiOrderflowSignals(bars, levels, 140);
        expect(absAsk.liveSignal?.kind).toBe('ABSORPTION');
        expect(absAsk.liveSignal?.bias).toBe('BEARISH');
        expect(absAsk.liveSignal?.badgeText).toBe('ABS- CW');
    });
});

it('refuses non-wall inputs, synthetic levels and a near miss beyond the 0.1% band',()=>{
 const bars=Array.from({length:22},(_,i)=>makeBar(100+i,69000,69100,68800,69050,100));
 bars.push(makeBar(122,69700,69900,69600,69800,450));
 const walls=buildDeduplicatedAoiLevels({spot:69800,callWall:70000});
 expect(detectAoiOrderflowSignals(bars,walls,200).recentSignals).toEqual([]);
 expect(detectAoiOrderflowSignals(bars,[{...walls[0],price:69800,id:'VAH'}],200).monitoredLevels).toEqual([]);
 expect(buildDeduplicatedAoiLevels({spot:69800,upper1Sigma:69800,val:69800})).toEqual([]);
});
