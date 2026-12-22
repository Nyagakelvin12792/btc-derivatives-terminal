import { describe, expect, it } from 'vitest';
import {
  JEV_CLOCK_SPECS,
  JEV_TIMEFRAMES,
  evaluateMultiTimeframeClocks,
  routeContextAndExecutionEvidence,
  type JevBarsByTimeframe,
  type JevOhlcvBar,
  type JevRawRoutingInput,
  type JevTimeframe,
} from './multi-timeframe-clocks';

function makeBar(
  openTimeMs: number,
  durationMs: number,
  open: number,
  high: number,
  low: number,
  close: number,
  volume = 100,
): JevOhlcvBar {
  return {
    openTimeMs,
    closeTimeMs: openTimeMs + durationMs,
    open,
    high,
    low,
    close,
    volume,
  };
}

describe('F.01 routeContextAndExecutionEvidence', () => {
  it('routes serializable inputs strictly into context and executionEvidence without mutating input', () => {
    const rawInput: JevRawRoutingInput = {
      asOfMs: 1_735_000_000_000,
      venue: ' deribit-btc-perp ',
      viewedChartTf: '15m',
      price: { spot: 52_100, mark: 52_105 },
      structure: { trend: 'UP', swingLow: 51_800 },
      profiles: { vah: 52_400, poc: 52_150, val: 52_050 },
      vwap: { session: 52_200, std1Down: 52_150 },
      options: { atmIvPct: 54.2, skew25dPct: -2.1 },
      gamma: { regime: 'POSITIVE_GAMMA', netGexUsd: 42_000_000 },
      orderFlow: { aggression: 'BUY', barDeltaUsd: 1_250_000 },
      depth: { bidUsd: 8_500_000, askUsd: 6_200_000 },
      cvd: { slope: 'RISING', value: 140 },
      netDrift: { bpsPerMin: 1.4 },
      leakedExtraField: 'should-not-pass',
    };
    const originalSnapshot = JSON.stringify(rawInput);

    const routed = routeContextAndExecutionEvidence(rawInput);

    expect(routed.schemaVersion).toBe('F01-v1');
    expect(routed.asOfMs).toBe(1_735_000_000_000);
    expect(routed.venue).toBe('deribit-btc-perp');
    expect(routed.viewedChartTf).toBe('15m');

    expect(Object.keys(routed.context).sort()).toEqual([
      'gamma',
      'options',
      'price',
      'profiles',
      'structure',
      'vwap',
    ]);
    expect(Object.keys(routed.executionEvidence).sort()).toEqual([
      'cvd',
      'depth',
      'netDrift',
      'orderFlow',
    ]);
    expect('leakedExtraField' in routed).toBe(false);
    expect('leakedExtraField' in routed.context).toBe(false);
    expect('leakedExtraField' in routed.executionEvidence).toBe(false);

    // Must not mutate input
    expect(JSON.stringify(rawInput)).toBe(originalSnapshot);
    expect(routed.context.price).not.toBe(rawInput.price);
    expect(routed.executionEvidence.depth).not.toBe(rawInput.depth);
  });

  it('produces byte-identical JSON outputs across repeated calls and reversed key order', () => {
    const inputA: JevRawRoutingInput = {
      asOfMs: 1_735_000_000_000,
      venue: 'binance',
      viewedChartTf: '1H',
      price: { spot: 52_000, index: 51_995 },
      structure: { bos: true, dir: 'UP' },
      profiles: { val: 51_900, vah: 52_400 },
      vwap: { anchored: 52_050, sd1: 120 },
      options: { iv: 51, maxPain: 52_000 },
      gamma: { flip: 51_500, gex: 10 },
      orderFlow: { buys: 30, sells: 10 },
      depth: { asks: [52_050, 52_100], bids: [51_950, 51_900] },
      cvd: { spot: 12, perp: -4 },
      netDrift: { drift: 0.25 },
    };

    const inputB: JevRawRoutingInput = {
      netDrift: { drift: 0.25 },
      cvd: { perp: -4, spot: 12 },
      depth: { bids: [51_950, 51_900], asks: [52_050, 52_100] },
      orderFlow: { sells: 10, buys: 30 },
      gamma: { gex: 10, flip: 51_500 },
      options: { maxPain: 52_000, iv: 51 },
      vwap: { sd1: 120, anchored: 52_050 },
      profiles: { vah: 52_400, val: 51_900 },
      structure: { dir: 'UP', bos: true },
      price: { index: 51_995, spot: 52_000 },
      viewedChartTf: '1H',
      venue: 'binance',
      asOfMs: 1_735_000_000_000,
    };

    const out1 = JSON.stringify(routeContextAndExecutionEvidence(inputA));
    const out2 = JSON.stringify(routeContextAndExecutionEvidence(inputA));
    const out3 = JSON.stringify(routeContextAndExecutionEvidence(inputB));

    expect(out1).toBe(out2);
    expect(out1).toBe(out3);
  });

  it('fails closed on missing or non-finite values and throws on circular refs', () => {
    const routed = routeContextAndExecutionEvidence({
      asOfMs: Number.NaN,
      venue: '   ',
      viewedChartTf: '2H',
      price: { spot: Number.POSITIVE_INFINITY, mark: -0 },
    });

    expect(routed.asOfMs).toBeNull();
    expect(routed.venue).toBeNull();
    expect(routed.viewedChartTf).toBeNull();
    expect(routed.context.price).toEqual({ spot: null, mark: 0 });
    expect(routed.context.gamma).toBeNull();
    expect(routed.executionEvidence.cvd).toBeNull();

    const circular: Record<string, unknown> = {};
    circular.self = circular;
    expect(() =>
      routeContextAndExecutionEvidence({ asOfMs: 1000, price: circular }),
    ).toThrow(TypeError);
  });
});

describe('F.02 multi-timeframe clocks', () => {
  const BASE = 1_735_000_000_000;
  const MIN = 60_000;
  const HR = 3_600_000;
  const DAY = 86_400_000;
  const WK = 604_800_000;

  it('defines all 7 independent clocks with their exact analytical roles', () => {
    expect(JEV_CLOCK_SPECS.map((s) => [s.tf, s.role])).toEqual([
      ['1W', 'structure & positioning'],
      ['1D', 'direction & liquidity'],
      ['4H', 'regime & auction'],
      ['1H', 'location & anchors'],
      ['15m', 'confirmation'],
      ['5m', 'retest & refinement'],
      ['1m', 'aggression & absorption'],
    ]);
  });

  it('keeps all 7 clock states, timestamps, counts, and directions byte-identical across every viewedChartTf', () => {
    const nowMs = BASE + 10 * HR;
    const barsByTf: JevBarsByTimeframe = {
      '1W': [
        makeBar(nowMs - 3 * WK, WK, 48_000, 50_500, 47_500, 50_200),
        makeBar(nowMs - 2 * WK, WK, 50_200, 52_300, 50_000, 52_100),
        makeBar(nowMs - WK / 2, WK, 52_100, 53_900, 51_900, 53_800), // in-progress
      ],
      '1D': [
        makeBar(nowMs - 3 * DAY, DAY, 53_000, 53_100, 51_800, 52_000),
        makeBar(nowMs - 2 * DAY, DAY, 52_000, 52_200, 51_000, 51_200),
      ],
      '4H': [
        makeBar(nowMs - 12 * HR, 4 * HR, 51_000, 51_200, 50_800, 51_050),
        makeBar(nowMs - 8 * HR, 4 * HR, 51_050, 51_250, 50_850, 51_020),
      ],
      '1H': [
        makeBar(nowMs - 4 * HR, HR, 52_000, 52_100, 51_400, 51_500),
        makeBar(nowMs - 3 * HR, HR, 51_500, 51_600, 51_100, 51_200),
        makeBar(nowMs - 2 * HR, HR, 51_200, 51_450, 51_150, 51_400),
      ],
      '15m': [
        makeBar(nowMs - 60 * MIN, 15 * MIN, 51_000, 51_400, 50_950, 51_350),
        makeBar(nowMs - 45 * MIN, 15 * MIN, 51_350, 51_800, 51_300, 51_750),
        makeBar(nowMs - 30 * MIN, 15 * MIN, 51_750, 51_760, 51_550, 51_580),
      ],
      '5m': [makeBar(nowMs - 10 * MIN, 5 * MIN, 51_580, 51_750, 51_560, 51_720)],
      '1m': [],
    };

    const baseline = evaluateMultiTimeframeClocks(barsByTf, nowMs, '1m');
    const baselineClocksJson = JSON.stringify(baseline.clocks);
    const baselineByTfJson = JSON.stringify(baseline.clocksByTf);

    expect(baseline.probabilitiesHidden).toBe(true);
    expect(baseline.probabilities).toBeNull();

    for (const tf of JEV_TIMEFRAMES as readonly JevTimeframe[]) {
      const snap = evaluateMultiTimeframeClocks(barsByTf, nowMs, tf);
      expect(snap.viewedChartTf).toBe(tf);
      expect(JSON.stringify(snap.clocks)).toBe(baselineClocksJson);
      expect(JSON.stringify(snap.clocksByTf)).toBe(baselineByTfJson);
    }
  });

  it('never allows unclosed higher-timeframe bars or future bars to confirm state', () => {
    const nowMs = BASE + 2 * DAY;
    const closedBearish1 = makeBar(nowMs - 3 * DAY, DAY, 54_000, 54_100, 52_700, 52_800);
    const closedBearish2 = makeBar(nowMs - 2 * DAY, DAY, 52_800, 52_900, 51_400, 51_500);
    const unclosedBullish = makeBar(nowMs - 4 * HR, DAY, 51_500, 58_000, 51_400, 57_900);
    const futureBullish = makeBar(nowMs + HR, DAY, 58_000, 62_000, 57_900, 61_500);

    const withUnclosed = evaluateMultiTimeframeClocks(
      { '1D': [closedBearish1, closedBearish2, unclosedBullish, futureBullish] },
      nowMs,
      '5m',
    );
    const withoutUnclosed = evaluateMultiTimeframeClocks(
      { '1D': [closedBearish1, closedBearish2] },
      nowMs,
      '5m',
    );

    const readingWith = withUnclosed.clocksByTf['1D'];
    const readingWithout = withoutUnclosed.clocksByTf['1D'];

    expect(readingWith.state).toBe('BEARISH');
    expect(readingWith.direction).toBe('DOWN');
    expect(readingWith.confirmedBarCount).toBe(2);
    expect(readingWith.lastConfirmedCloseTimeMs).toBe(closedBearish2.closeTimeMs);
    expect(readingWith.lastConfirmedClose).toBe(closedBearish2.close);
    expect(readingWith.excludedFutureBarCount).toBe(1);
    expect(readingWith.inProgressBar).toEqual(unclosedBullish);

    // State/timestamps/counts/direction match confirmed-only snapshot identically
    expect(readingWith.state).toBe(readingWithout.state);
    expect(readingWith.direction).toBe(readingWithout.direction);
    expect(readingWith.confirmedBarCount).toBe(readingWithout.confirmedBarCount);
    expect(readingWith.lastConfirmedCloseTimeMs).toBe(
      readingWithout.lastConfirmedCloseTimeMs,
    );
    expect(readingWith.lastConfirmedClose).toBe(readingWithout.lastConfirmedClose);
    expect(readingWithout.inProgressBar).toBeNull();
  });

  it('yields UNAVAILABLE for empty timeframes, only-unclosed timeframes, and invalid nowMs', () => {
    const nowMs = BASE + DAY;
    const onlyUnclosed = makeBar(nowMs - HR, 4 * HR, 52_000, 53_000, 51_900, 52_900);
    const snap = evaluateMultiTimeframeClocks(
      {
        '4H': [onlyUnclosed],
      },
      nowMs,
      '1H',
    );

    expect(snap.clocksByTf['1W'].state).toBe('UNAVAILABLE');
    expect(snap.clocksByTf['1W'].direction).toBe('UNAVAILABLE');
    expect(snap.clocksByTf['1W'].confirmedBarCount).toBe(0);

    expect(snap.clocksByTf['4H'].state).toBe('UNAVAILABLE');
    expect(snap.clocksByTf['4H'].confirmedBarCount).toBe(0);
    expect(snap.clocksByTf['4H'].inProgressBar).toEqual(onlyUnclosed);

    const invalidTimeSnap = evaluateMultiTimeframeClocks(
      { '1H': [makeBar(nowMs - 2 * HR, HR, 50_000, 51_000, 49_900, 50_800)] },
      Number.NaN,
      '1H',
    );
    expect(invalidTimeSnap.nowMs).toBeNull();
    expect(invalidTimeSnap.clocks.every((c) => c.state === 'UNAVAILABLE')).toBe(
      true,
    );
  });

  it('classifies weakening states deterministically and ignores bar ordering & malformed bars', () => {
    const nowMs = BASE + 10 * HR;
    const weakeningBearBars: JevOhlcvBar[] = [
      makeBar(nowMs - 4 * HR, HR, 53_000, 53_100, 52_000, 52_100),
      makeBar(nowMs - 3 * HR, HR, 52_100, 52_200, 51_100, 51_200),
      makeBar(nowMs - 2 * HR, HR, 51_200, 51_600, 51_150, 51_500),
    ];
    const weakeningBullBars: JevOhlcvBar[] = [
      makeBar(nowMs - 4 * HR, HR, 50_000, 51_000, 49_900, 50_900),
      makeBar(nowMs - 3 * HR, HR, 50_900, 52_000, 50_800, 51_900),
      makeBar(nowMs - 2 * HR, HR, 51_900, 51_950, 51_500, 51_600),
    ];
    const malformedBar = {
      openTimeMs: nowMs - HR,
      closeTimeMs: nowMs,
      open: 51_000,
      high: 50_500, // invalid: high < open
      low: 50_000,
      close: 50_800,
      volume: 10,
    } as JevOhlcvBar;

    const sorted = evaluateMultiTimeframeClocks(
      {
        '1H': weakeningBearBars,
        '15m': weakeningBullBars,
      },
      nowMs,
      '1H',
    );
    const shuffledWithBad = evaluateMultiTimeframeClocks(
      {
        '1H': [weakeningBearBars[2], malformedBar, weakeningBearBars[0], weakeningBearBars[1]],
        '15m': [weakeningBullBars[1], weakeningBullBars[2], weakeningBullBars[0]],
      },
      nowMs,
      '1H',
    );

    expect(sorted.clocksByTf['1H'].state).toBe('WEAKENING_BEARISH');
    expect(sorted.clocksByTf['1H'].direction).toBe('DOWN_WEAKENING');
    expect(sorted.clocksByTf['15m'].state).toBe('WEAKENING_BULLISH');
    expect(sorted.clocksByTf['15m'].direction).toBe('UP_WEAKENING');

    expect(shuffledWithBad.clocksByTf['1H'].state).toBe('WEAKENING_BEARISH');
    expect(shuffledWithBad.clocksByTf['1H'].rejectedBarCount).toBe(1);
    expect(shuffledWithBad.clocksByTf['15m'].state).toBe('WEAKENING_BULLISH');
  });
});
