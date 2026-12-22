import { describe, expect, it } from 'vitest';
import {
  computeEntryAccounting,
  type EvidenceJournalEntry,
} from '../journal/evidence-ledger';
import {
  ACTIONABLE_JEV_ALERT_STATES,
  ACTIONABLE_WALL_COMPETITION_BANDS,
  clearStrategyAlerts,
  createStrategyAlertState,
  DEFAULT_STRATEGY_ALERT_COOLDOWN_MS,
  DEFAULT_STRATEGY_ALERT_TTL_MS,
  deserializeStrategyAlerts,
  dismissStrategyAlert,
  evaluateStrategyAlertCandidate,
  OPEN_CHART_DELIVERY_NOTICE,
  pruneExpiredStrategyAlerts,
  serializeStrategyAlerts,
  type StrategyAlertState,
} from './strategy-alerts';
import type { JevStrategyState } from './jev-state-machine';
import type { JevWallCompetitionBand } from './options-flow-evidence';

const BASE_MS = 1_760_000_000_000;

describe('F.11 Local Open-Chart Strategy Alerts', () => {
  it('exposes the verbatim open-chart delivery notice on state and emitted alerts', () => {
    const initial = createStrategyAlertState();
    expect(initial.deliveryScope).toBe('OPEN_CHART_LOCAL');
    expect(initial.deliveryNotice).toBe(
      'Local open-chart alerts only; browser tab must remain open; no external Telegram/email/push delivery active',
    );
    expect(initial.alerts).toHaveLength(0);

    const res = evaluateStrategyAlertCandidate(
      initial,
      {
        kind: 'DEVELOPING_ZONE',
        zoneId: 'zone-val-94200',
        triggerSignature: 'first-contact-v1',
        feedAvailable: true,
        targetPrice: 94_200,
      },
      BASE_MS,
    );

    expect(res.suppressedReason).toBeNull();
    expect(res.emitted).not.toBeNull();
    expect(res.emitted?.deliveryScope).toBe('OPEN_CHART_LOCAL');
    expect(res.emitted?.deliveryNotice).toBe(OPEN_CHART_DELIVERY_NOTICE);
    expect(res.emitted?.message).toContain(OPEN_CHART_DELIVERY_NOTICE);
    expect(res.emitted?.dismissed).toBe(false);
    expect(res.emitted?.createdAtMs).toBe(BASE_MS);
    expect(res.emitted?.expiresAtMs).toBe(BASE_MS + DEFAULT_STRATEGY_ALERT_TTL_MS);
  });

  it('emits alerts for developing zones', () => {
    const state0 = createStrategyAlertState();
    const res = evaluateStrategyAlertCandidate(
      state0,
      {
        kind: 'DEVELOPING_ZONE',
        zoneId: 'zone-1h-val-p2',
        triggerSignature: 'touch-95000',
        feedAvailable: true,
        targetPrice: 95_000,
        message: 'Price entered developing 1H VAL + P2 zone at $95,000.',
      },
      BASE_MS,
    );

    expect(res.suppressedReason).toBeNull();
    expect(res.emitted?.kind).toBe('DEVELOPING_ZONE');
    expect(res.emitted?.zoneId).toBe('zone-1h-val-p2');
    expect(res.emitted?.triggerSignature).toBe('touch-95000');
    expect(res.emitted?.state).toBeUndefined();
    expect(res.emitted?.competitionBand).toBeUndefined();
    expect(res.emitted?.navigation).toEqual({
      targetWorkspace: 'CHART',
      focusZoneId: 'zone-1h-val-p2',
      targetPrice: 95_000,
    });
    expect(res.state.alerts).toHaveLength(1);
    // Input state must remain untouched (immutability).
    expect(state0.alerts).toHaveLength(0);
  });

  it('emits alerts for actionable wall competition bands and suppresses non-actionable bands', () => {
    let state = createStrategyAlertState();

    for (const band of ACTIONABLE_WALL_COMPETITION_BANDS) {
      const res = evaluateStrategyAlertCandidate(
        state,
        {
          kind: 'WALL_COMPETITION',
          zoneId: 'zone-call-wall',
          triggerSignature: `call-wall-${band}`,
          competitionBand: band,
          feedAvailable: true,
          targetPrice: 98_000,
        },
        BASE_MS,
      );
      expect(res.suppressedReason).toBeNull();
      expect(res.emitted?.kind).toBe('WALL_COMPETITION');
      expect(res.emitted?.competitionBand).toBe(band);
      expect(res.emitted?.deliveryScope).toBe('OPEN_CHART_LOCAL');
      expect(res.emitted?.deliveryNotice).toBe(OPEN_CHART_DELIVERY_NOTICE);
      state = res.state;
    }

    expect(state.alerts).toHaveLength(3);

    const nonActionableBands: readonly JevWallCompetitionBand[] = [
      'UNAVAILABLE',
      'SINGLE_STRIKE',
      'DOMINANT',
      'MEANINGFUL',
    ];
    for (const band of nonActionableBands) {
      const res = evaluateStrategyAlertCandidate(
        state,
        {
          kind: 'WALL_COMPETITION',
          zoneId: 'zone-call-wall',
          triggerSignature: `non-actionable-${band}`,
          competitionBand: band,
          feedAvailable: true,
          targetPrice: 98_000,
        },
        BASE_MS + 1_000,
      );
      expect(res.emitted).toBeNull();
      expect(res.suppressedReason).toBe('NON_ACTIONABLE_COMPETITION_BAND');
      state = res.state;
    }

    expect(state.alerts).toHaveLength(3);
  });

  it('emits alerts for actionable JEV state changes and suppresses non-actionable states', () => {
    let state = createStrategyAlertState();

    const expectedStates: readonly JevStrategyState[] = [
      'DEVELOPING',
      'CONFIRMED_REACTION',
      'AWAITING_RETEST',
      'ENTRY_CANDIDATE',
      'INVALIDATED',
      'EXPIRED',
    ];
    expect(ACTIONABLE_JEV_ALERT_STATES).toEqual(expectedStates);

    for (let i = 0; i < expectedStates.length; i++) {
      const jevState = expectedStates[i];
      const res = evaluateStrategyAlertCandidate(
        state,
        {
          kind: 'STATE_CHANGE',
          zoneId: 'zone-jev-core',
          triggerSignature: `state-${jevState}`,
          state: jevState,
          feedAvailable: true,
          targetPrice: 94_500 + i * 50,
        },
        BASE_MS + i * 1_000,
      );
      expect(res.suppressedReason).toBeNull();
      expect(res.emitted?.kind).toBe('STATE_CHANGE');
      expect(res.emitted?.state).toBe(jevState);
      expect(res.emitted?.navigation.targetPrice).toBe(94_500 + i * 50);
      state = res.state;
    }

    expect(state.alerts).toHaveLength(6);

    const nonActionableStates: readonly JevStrategyState[] = [
      'MONITORING',
      'APPROACHING',
      'WATCHING',
      'NO_TRADE',
    ];
    for (const jevState of nonActionableStates) {
      const res = evaluateStrategyAlertCandidate(
        state,
        {
          kind: 'STATE_CHANGE',
          zoneId: 'zone-jev-core',
          triggerSignature: `state-${jevState}`,
          state: jevState,
          feedAvailable: true,
        },
        BASE_MS + 10_000,
      );
      expect(res.emitted).toBeNull();
      expect(res.suppressedReason).toBe('NON_ACTIONABLE_STATE');
    }
  });

  it('deduplicates identical triggers inside cooldown and re-emits after cooldown expires', () => {
    const candidate = {
      kind: 'STATE_CHANGE' as const,
      zoneId: 'zone-93500',
      triggerSignature: 'confirmed-reaction-visit-1',
      state: 'CONFIRMED_REACTION' as const,
      feedAvailable: true,
      targetPrice: 93_500,
    };

    const first = evaluateStrategyAlertCandidate(
      createStrategyAlertState(),
      candidate,
      BASE_MS,
    );
    expect(first.emitted).not.toBeNull();
    expect(first.suppressedReason).toBeNull();

    // Duplicate at exact same timestamp.
    const dupSameTs = evaluateStrategyAlertCandidate(
      first.state,
      candidate,
      BASE_MS,
    );
    expect(dupSameTs.emitted).toBeNull();
    expect(dupSameTs.suppressedReason).toBe('COOLDOWN_ACTIVE');

    // Clock regression stays suppressed.
    const rollback = evaluateStrategyAlertCandidate(
      first.state,
      candidate,
      BASE_MS - 1_000,
    );
    expect(rollback.emitted).toBeNull();
    expect(rollback.suppressedReason).toBe('COOLDOWN_ACTIVE');

    // 1ms before default 5-minute cooldown expires.
    const insideCooldown = evaluateStrategyAlertCandidate(
      first.state,
      candidate,
      BASE_MS + DEFAULT_STRATEGY_ALERT_COOLDOWN_MS - 1,
    );
    expect(insideCooldown.emitted).toBeNull();
    expect(insideCooldown.suppressedReason).toBe('COOLDOWN_ACTIVE');

    // Exact boundary of cooldown expiration re-emits with a fresh unique ID.
    const afterCooldown = evaluateStrategyAlertCandidate(
      first.state,
      candidate,
      BASE_MS + DEFAULT_STRATEGY_ALERT_COOLDOWN_MS,
    );
    expect(afterCooldown.suppressedReason).toBeNull();
    expect(afterCooldown.emitted).not.toBeNull();
    expect(afterCooldown.emitted?.id).not.toBe(first.emitted?.id);
  });

  it('prunes expired alerts cleanly without mutating history and keeps active cooldowns', () => {
    const state0 = createStrategyAlertState();
    const shortTtl = 60_000;
    const cooldown = 300_000;

    const r1 = evaluateStrategyAlertCandidate(
      state0,
      {
        kind: 'DEVELOPING_ZONE',
        zoneId: 'zone-a',
        triggerSignature: 'sig-a',
        feedAvailable: true,
        targetPrice: 91_000,
      },
      BASE_MS,
      { ttlMs: shortTtl, cooldownMs: cooldown },
    );
    const r2 = evaluateStrategyAlertCandidate(
      r1.state,
      {
        kind: 'DEVELOPING_ZONE',
        zoneId: 'zone-b',
        triggerSignature: 'sig-b',
        feedAvailable: true,
        targetPrice: 96_000,
      },
      BASE_MS + 30_000,
      { ttlMs: shortTtl, cooldownMs: cooldown },
    );

    expect(r2.state.alerts).toHaveLength(2);

    // At BASE_MS + 60_000: zone-a expires (60_000 >= 60_000), zone-b stays (60_000 < 90_000).
    const pruned = pruneExpiredStrategyAlerts(r2.state, BASE_MS + shortTtl);
    expect(pruned.alerts.map((a) => a.zoneId)).toEqual(['zone-b']);
    // Prior state was NOT mutated.
    expect(r2.state.alerts).toHaveLength(2);

    // Even though zone-a's alert was pruned, its cooldown is still active.
    const suppressedRetry = evaluateStrategyAlertCandidate(
      pruned,
      {
        kind: 'DEVELOPING_ZONE',
        zoneId: 'zone-a',
        triggerSignature: 'sig-a',
        feedAvailable: true,
        targetPrice: 91_000,
      },
      BASE_MS + shortTtl,
      { ttlMs: shortTtl, cooldownMs: cooldown },
    );
    expect(suppressedRetry.emitted).toBeNull();
    expect(suppressedRetry.suppressedReason).toBe('COOLDOWN_ACTIVE');
  });

  it('points navigation metadata to exact focusZoneId and targetPrice', () => {
    const res = evaluateStrategyAlertCandidate(
      createStrategyAlertState(),
      {
        kind: 'STATE_CHANGE',
        zoneId: 'zone-poc-94123',
        focusZoneId: 'zone-poc-94123-canonical',
        triggerSignature: 'entry-candidate-1',
        state: 'ENTRY_CANDIDATE',
        feedAvailable: true,
        targetPrice: 94_123.5,
      },
      BASE_MS,
    );

    expect(res.emitted?.navigation).toEqual({
      targetWorkspace: 'CHART',
      focusZoneId: 'zone-poc-94123-canonical',
      targetPrice: 94_123.5,
    });
  });

  it('suppresses alert emission cleanly when feedAvailable === false', () => {
    const baseline = evaluateStrategyAlertCandidate(
      createStrategyAlertState(),
      {
        kind: 'DEVELOPING_ZONE',
        zoneId: 'zone-keep',
        triggerSignature: 'sig-keep',
        feedAvailable: true,
        targetPrice: 92_000,
      },
      BASE_MS,
    ).state;

    const suppressed = evaluateStrategyAlertCandidate(
      baseline,
      {
        kind: 'STATE_CHANGE',
        zoneId: 'zone-keep',
        triggerSignature: 'sig-confirmed-while-stale',
        state: 'CONFIRMED_REACTION',
        feedAvailable: false,
        targetPrice: 92_100,
      },
      BASE_MS + 5_000,
    );

    expect(suppressed.emitted).toBeNull();
    expect(suppressed.suppressedReason).toBe('FEED_UNAVAILABLE');
    expect(suppressed.state).toBe(baseline);
    expect(suppressed.state.alerts).toHaveLength(1);
  });

  it('supports immutable dismiss, clear preserving sequence, and maxAlerts cap', () => {
    let state = createStrategyAlertState();
    const r1 = evaluateStrategyAlertCandidate(
      state,
      {
        kind: 'DEVELOPING_ZONE',
        zoneId: 'zone-1',
        triggerSignature: 's1',
        feedAvailable: true,
        targetPrice: 90_000,
      },
      BASE_MS,
      { maxAlerts: 2 },
    );
    const id1 = r1.emitted!.id;
    state = dismissStrategyAlert(r1.state, id1);
    expect(state.alerts[0].dismissed).toBe(true);
    expect(r1.state.alerts[0].dismissed).toBe(false);

    // Dismissing does NOT remove cooldown.
    const dupAfterDismiss = evaluateStrategyAlertCandidate(
      state,
      {
        kind: 'DEVELOPING_ZONE',
        zoneId: 'zone-1',
        triggerSignature: 's1',
        feedAvailable: true,
        targetPrice: 90_000,
      },
      BASE_MS + 10_000,
      { maxAlerts: 2 },
    );
    expect(dupAfterDismiss.suppressedReason).toBe('COOLDOWN_ACTIVE');

    const r2 = evaluateStrategyAlertCandidate(
      state,
      {
        kind: 'DEVELOPING_ZONE',
        zoneId: 'zone-2',
        triggerSignature: 's2',
        feedAvailable: true,
        targetPrice: 91_000,
      },
      BASE_MS + 20_000,
      { maxAlerts: 2 },
    );
    const r3 = evaluateStrategyAlertCandidate(
      r2.state,
      {
        kind: 'DEVELOPING_ZONE',
        zoneId: 'zone-3',
        triggerSignature: 's3',
        feedAvailable: true,
        targetPrice: 92_000,
      },
      BASE_MS + 30_000,
      { maxAlerts: 2 },
    );
    expect(r3.state.alerts.map((a) => a.zoneId)).toEqual(['zone-2', 'zone-3']);

    const cleared = clearStrategyAlerts(r3.state);
    expect(cleared.alerts).toHaveLength(0);
    expect(Object.keys(cleared.cooldowns)).toHaveLength(0);
    expect(cleared.nextSequence).toBe(r3.state.nextSequence);

    const afterClear = evaluateStrategyAlertCandidate(
      cleared,
      {
        kind: 'DEVELOPING_ZONE',
        zoneId: 'zone-1',
        triggerSignature: 's1',
        feedAvailable: true,
        targetPrice: 90_000,
      },
      BASE_MS + 40_000,
    );
    expect(afterClear.emitted?.id).not.toBe(id1);
  });

  it('losslessly round-trips alerts and cooldown history through JSON restart persistence', () => {
    let state: StrategyAlertState = createStrategyAlertState();
    const r1 = evaluateStrategyAlertCandidate(
      state,
      {
        kind: 'WALL_COMPETITION',
        zoneId: 'zone-98000',
        triggerSignature: 'cw-tie',
        competitionBand: 'TIE',
        feedAvailable: true,
        targetPrice: 98_000,
      },
      BASE_MS,
      { cooldownMs: 300_000, ttlMs: 900_000 },
    );
    const r2 = evaluateStrategyAlertCandidate(
      r1.state,
      {
        kind: 'STATE_CHANGE',
        zoneId: 'zone-98000',
        triggerSignature: 'confirmed-1',
        state: 'CONFIRMED_REACTION',
        feedAvailable: true,
        targetPrice: 97_950,
      },
      BASE_MS + 5_000,
      { cooldownMs: 300_000, ttlMs: 900_000 },
    );
    state = dismissStrategyAlert(r2.state, r1.emitted!.id);

    const serialized = serializeStrategyAlerts(state);
    const restored = deserializeStrategyAlerts(serialized);

    expect(restored).toEqual(state);
    expect(restored.deliveryScope).toBe('OPEN_CHART_LOCAL');
    expect(restored.deliveryNotice).toBe(OPEN_CHART_DELIVERY_NOTICE);
    expect(restored.alerts[0].dismissed).toBe(true);
    expect(restored.alerts[1].dismissed).toBe(false);

    // Cooldown history survived restart.
    const dupAfterRestart = evaluateStrategyAlertCandidate(
      restored,
      {
        kind: 'STATE_CHANGE',
        zoneId: 'zone-98000',
        triggerSignature: 'confirmed-1',
        state: 'CONFIRMED_REACTION',
        feedAvailable: true,
        targetPrice: 97_950,
      },
      BASE_MS + 60_000,
    );
    expect(dupAfterRestart.emitted).toBeNull();
    expect(dupAfterRestart.suppressedReason).toBe('COOLDOWN_ACTIVE');

    // Re-emits cleanly once cooldown ends after restart.
    const reEmitAfterRestart = evaluateStrategyAlertCandidate(
      restored,
      {
        kind: 'STATE_CHANGE',
        zoneId: 'zone-98000',
        triggerSignature: 'confirmed-1',
        state: 'CONFIRMED_REACTION',
        feedAvailable: true,
        targetPrice: 97_950,
      },
      BASE_MS + 305_000,
    );
    expect(reEmitAfterRestart.emitted).not.toBeNull();
    expect(reEmitAfterRestart.emitted?.id).not.toBe(r2.emitted?.id);

    // Fails closed on tampered/corrupted payloads.
    expect(() => deserializeStrategyAlerts('')).toThrow();
    expect(() => deserializeStrategyAlerts('{bad json')).toThrow();
    expect(() =>
      deserializeStrategyAlerts(
        serialized.replace(OPEN_CHART_DELIVERY_NOTICE, 'Sent via Telegram'),
      ),
    ).toThrow();
  });

  it('completes end-to-end F.11 workflow: zone review -> alert -> evidence -> confirmation/invalidation -> journal -> ledger reconciliation', () => {
    // 1. Zone review & initial developing-zone alert
    let alertState = createStrategyAlertState();
    const zoneId = 'zone-val-94000-94250';
    const zoneAlert = evaluateStrategyAlertCandidate(
      alertState,
      {
        kind: 'DEVELOPING_ZONE',
        zoneId,
        triggerSignature: 'visit-1-developing',
        feedAvailable: true,
        targetPrice: 94_100,
        message: 'Price entered reviewed 1H VAL confluence zone at 94,100.',
      },
      BASE_MS,
    );
    expect(zoneAlert.emitted?.navigation).toEqual({
      targetWorkspace: 'CHART',
      focusZoneId: zoneId,
      targetPrice: 94_100,
    });
    alertState = zoneAlert.state;

    // 2. Evidence inspected: closely competing options wall alert emitted
    const wallAlert = evaluateStrategyAlertCandidate(
      alertState,
      {
        kind: 'WALL_COMPETITION',
        zoneId,
        triggerSignature: 'visit-1-wall-competing',
        competitionBand: 'CLOSELY_COMPETING',
        feedAvailable: true,
        targetPrice: 94_100,
      },
      BASE_MS + 30_000,
    );
    expect(wallAlert.emitted?.competitionBand).toBe('CLOSELY_COMPETING');
    alertState = wallAlert.state;

    // 3. Confirmation progression -> ENTRY_CANDIDATE (survives restart)
    const confirmAlert = evaluateStrategyAlertCandidate(
      alertState,
      {
        kind: 'STATE_CHANGE',
        zoneId,
        triggerSignature: 'visit-1-confirmed',
        state: 'CONFIRMED_REACTION',
        feedAvailable: true,
        targetPrice: 94_150,
      },
      BASE_MS + 60_000,
    );
    const entryCandidateAlert = evaluateStrategyAlertCandidate(
      confirmAlert.state,
      {
        kind: 'STATE_CHANGE',
        zoneId,
        triggerSignature: 'visit-1-entry-candidate',
        state: 'ENTRY_CANDIDATE',
        feedAvailable: true,
        targetPrice: 94_200,
      },
      BASE_MS + 90_000,
    );
    expect(entryCandidateAlert.emitted?.state).toBe('ENTRY_CANDIDATE');

    const persistedState = deserializeStrategyAlerts(
      serializeStrategyAlerts(entryCandidateAlert.state),
    );
    expect(persistedState.alerts).toHaveLength(4);
    expect(
      persistedState.alerts.every(
        (a) =>
          a.deliveryScope === 'OPEN_CHART_LOCAL' &&
          a.deliveryNotice === OPEN_CHART_DELIVERY_NOTICE,
      ),
    ).toBe(true);

    // 4. Create EvidenceJournalEntry from the confirmed F.11 setup and reconcile
    const takenEntry: EvidenceJournalEntry = {
      entryId: 'jev-f11-001',
      accountId: 'sim-paper-btc',
      mode: 'SIM_LIVE_PAPER',
      symbol: 'BTC-PERPETUAL',
      side: 'LONG',
      timeframe: '15m',
      setupTag: 'JEV_F11_VAL_RETEST',
      openedAtMs: BASE_MS + 100_000,
      closedAtMs: BASE_MS + 900_000,
      beforeChart: {
        timestampMs: entryCandidateAlert.emitted!.createdAtMs,
        timeframe: '15m',
        priceBounds: { minPrice: 93_500, maxPrice: 95_500 },
        activeLevels: [{ label: zoneId, price: 94_100 }],
        hash: 'sha256-before-f11-001',
      },
      afterChart: {
        timestampMs: BASE_MS + 900_000,
        timeframe: '15m',
        priceBounds: { minPrice: 93_500, maxPrice: 96_000 },
        activeLevels: [{ label: zoneId, price: 94_100 }],
        hash: 'sha256-after-f11-001',
      },
      setupEvidence: {
        levelLabel: zoneId,
        levelPrice: 94_100,
        reaction: 'Sweep & reclaim with absorption',
        supporting: [
          `alert:${zoneAlert.emitted!.id}`,
          `alert:${wallAlert.emitted!.id}`,
          `alert:${confirmAlert.emitted!.id}`,
          `alert:${entryCandidateAlert.emitted!.id}`,
        ],
        opposing: ['wall_competition:CLOSELY_COMPETING'],
        missing: [],
      },
      manualDecision: 'TAKE',
      proposedOrder: {
        type: 'LIMIT',
        limitPrice: 94_200,
        stopPrice: 93_700,
        qty: 0.5,
        plannedRiskUsd: 250,
      },
      fills: [
        {
          fillId: 'fill-entry-1',
          timestampMs: BASE_MS + 105_000,
          role: 'ENTRY',
          qty: 0.5,
          price: 94_200,
          feeUsd: 10,
          slippageUsd: 5,
          status: 'FILLED',
        },
        {
          fillId: 'fill-exit-1',
          timestampMs: BASE_MS + 500_000,
          role: 'PARTIAL_EXIT',
          qty: 0.2,
          price: 94_700,
          feeUsd: 4,
          slippageUsd: 2,
          status: 'FILLED',
        },
        {
          fillId: 'fill-exit-2',
          timestampMs: BASE_MS + 900_000,
          role: 'EXIT',
          qty: 0.3,
          price: 95_200,
          feeUsd: 6,
          slippageUsd: 3,
          status: 'FILLED',
        },
        {
          fillId: 'fill-cancelled-remainder',
          timestampMs: BASE_MS + 110_000,
          role: 'ENTRY',
          qty: 0.1,
          price: 94_150,
          feeUsd: 0,
          slippageUsd: 0,
          status: 'CANCELLED',
        },
      ],
      fundingUsd: 12,
      violations: [],
      maeUsd: 40,
      mfeUsd: 520,
      realizedR: null,
    };

    const takenAccounting = computeEntryAccounting(takenEntry);
    // Gross PnL = 0.2 * (94700 - 94200) + 0.3 * (95200 - 94200) = 100 + 300 = 400
    // Fees = 10 + 4 + 6 = 20; Slippage = 5 + 2 + 3 = 10; Funding = +12
    // Net PnL = 400 - 20 - 10 + 12 = 382; Realized R = 382 / 250 = 1.528
    expect(takenAccounting.status).toBe('CLOSED');
    expect(takenAccounting.entryQtyFilled).toBe(0.5);
    expect(takenAccounting.exitQtyFilled).toBe(0.5);
    expect(takenAccounting.remainingQty).toBe(0);
    expect(takenAccounting.grossPnlUsd).toBe(400);
    expect(takenAccounting.totalFeesUsd).toBe(20);
    expect(takenAccounting.totalSlippageUsd).toBe(10);
    expect(takenAccounting.fundingUsd).toBe(12);
    expect(takenAccounting.netPnlUsd).toBe(382);
    expect(takenAccounting.realizedR).toBeCloseTo(1.528, 6);
    expect(takenAccounting.cancelledFillCount).toBe(1);
    expect(takenAccounting.rejectedFillCount).toBe(0);

    // 5. Invalidation branch -> INVALIDATED alert -> SKIP journal entry -> reconciled
    const invalidatedAlert = evaluateStrategyAlertCandidate(
      persistedState,
      {
        kind: 'STATE_CHANGE',
        zoneId: 'zone-val-92800',
        triggerSignature: 'visit-2-invalidated',
        state: 'INVALIDATED',
        feedAvailable: true,
        targetPrice: 92_600,
      },
      BASE_MS + 1_200_000,
    );
    expect(invalidatedAlert.emitted?.state).toBe('INVALIDATED');

    const skippedEntry: EvidenceJournalEntry = {
      ...takenEntry,
      entryId: 'jev-f11-002-invalidated',
      openedAtMs: BASE_MS + 1_200_000,
      closedAtMs: BASE_MS + 1_200_000,
      setupEvidence: {
        levelLabel: 'zone-val-92800',
        levelPrice: 92_800,
        reaction: 'Failed reclaim and broke invalidation',
        supporting: [],
        opposing: [`alert:${invalidatedAlert.emitted!.id}`],
        missing: [],
      },
      manualDecision: 'SKIP',
      fills: [],
      fundingUsd: 0,
    };

    const skippedAccounting = computeEntryAccounting(skippedEntry);
    expect(skippedAccounting.status).toBe('SKIPPED');
    expect(skippedAccounting.entryQtyFilled).toBe(0);
    expect(skippedAccounting.netPnlUsd).toBe(0);
    expect(skippedAccounting.realizedR).toBeNull();
  });
});
