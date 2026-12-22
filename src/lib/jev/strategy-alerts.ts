/**
 * F.11 — Local Open-Chart Strategy Alerts & Delivery Honesty Engine
 *
 * Pure, deterministic, immutable, Web-Worker-safe TypeScript (zero DOM, React,
 * window, Date.now(), or Math.random() dependencies).
 *
 * Epistemic & delivery honesty invariants:
 * - Strictly local open-chart delivery only (`deliveryScope: 'OPEN_CHART_LOCAL'`).
 * - Always attaches `OPEN_CHART_DELIVERY_NOTICE` verbatim.
 * - Fails closed when `feedAvailable === false` (`suppressedReason: 'FEED_UNAVAILABLE'`).
 * - Never invents probabilities, confidence percentages, or live edge claims.
 * - Deduplicates repeated triggers per `(zoneId, kind, triggerSignature)` within
 *   the active cooldown window and preserves cooldown history across expiration,
 *   dismissal, and JSON restart persistence.
 */

import type { JevStrategyState } from './jev-state-machine';
import type { JevWallCompetitionBand } from './options-flow-evidence';

export const OPEN_CHART_DELIVERY_NOTICE =
  'Local open-chart alerts only; browser tab must remain open; no external Telegram/email/push delivery active' as const;

export const STRATEGY_ALERT_SCHEMA_VERSION = 1 as const;
export const DEFAULT_STRATEGY_ALERT_COOLDOWN_MS = 300_000;
export const DEFAULT_STRATEGY_ALERT_TTL_MS = 900_000;
export const DEFAULT_STRATEGY_ALERT_MAX_ALERTS = 100;

export type StrategyAlertKind =
  | 'DEVELOPING_ZONE'
  | 'WALL_COMPETITION'
  | 'STATE_CHANGE';

export type ActionableWallCompetitionBand = Extract<
  JevWallCompetitionBand,
  'INCREASING' | 'CLOSELY_COMPETING' | 'TIE'
>;

export type ActionableJevAlertState = Extract<
  JevStrategyState,
  | 'DEVELOPING'
  | 'CONFIRMED_REACTION'
  | 'AWAITING_RETEST'
  | 'ENTRY_CANDIDATE'
  | 'INVALIDATED'
  | 'EXPIRED'
>;

export type StrategyAlertDeliveryScope = 'OPEN_CHART_LOCAL';

export const ACTIONABLE_WALL_COMPETITION_BANDS: readonly ActionableWallCompetitionBand[] =
  Object.freeze(['INCREASING', 'CLOSELY_COMPETING', 'TIE']);

export const ACTIONABLE_JEV_ALERT_STATES: readonly ActionableJevAlertState[] =
  Object.freeze([
    'DEVELOPING',
    'CONFIRMED_REACTION',
    'AWAITING_RETEST',
    'ENTRY_CANDIDATE',
    'INVALIDATED',
    'EXPIRED',
  ]);

const ACTIONABLE_COMPETITION_SET = new Set<string>(
  ACTIONABLE_WALL_COMPETITION_BANDS,
);
const ACTIONABLE_STATE_SET = new Set<string>(ACTIONABLE_JEV_ALERT_STATES);
const VALID_ALERT_KINDS = new Set<string>([
  'DEVELOPING_ZONE',
  'WALL_COMPETITION',
  'STATE_CHANGE',
]);
const ALL_VALID_COMPETITION_BANDS = new Set<string>([
  'UNAVAILABLE',
  'SINGLE_STRIKE',
  'DOMINANT',
  'MEANINGFUL',
  'INCREASING',
  'CLOSELY_COMPETING',
  'TIE',
]);
const ALL_VALID_JEV_STATES = new Set<string>([
  'MONITORING',
  'APPROACHING',
  'WATCHING',
  'DEVELOPING',
  'CONFIRMED_REACTION',
  'AWAITING_RETEST',
  'ENTRY_CANDIDATE',
  'INVALIDATED',
  'EXPIRED',
  'NO_TRADE',
]);

export interface StrategyAlertNavigation {
  readonly targetWorkspace: 'CHART';
  readonly focusZoneId: string | null;
  readonly targetPrice: number | null;
}

export interface StrategyAlert {
  readonly id: string;
  readonly kind: StrategyAlertKind;
  readonly zoneId: string;
  readonly triggerSignature: string;
  readonly state?: JevStrategyState;
  readonly competitionBand?: JevWallCompetitionBand;
  readonly message: string;
  readonly deliveryNotice: typeof OPEN_CHART_DELIVERY_NOTICE;
  readonly createdAtMs: number;
  readonly expiresAtMs: number;
  readonly navigation: StrategyAlertNavigation;
  readonly deliveryScope: StrategyAlertDeliveryScope;
  readonly dismissed: boolean;
}

export interface StrategyAlertState {
  readonly alerts: readonly StrategyAlert[];
  /** Maps canonical dedupe key -> cooldown expiration timestamp (ms). */
  readonly cooldowns: Readonly<Record<string, number>>;
  readonly nextSequence: number;
  readonly deliveryScope: StrategyAlertDeliveryScope;
  readonly deliveryNotice: typeof OPEN_CHART_DELIVERY_NOTICE;
}

export interface StrategyAlertCandidate {
  readonly kind: StrategyAlertKind;
  readonly zoneId: string;
  readonly triggerSignature: string;
  readonly feedAvailable: boolean;
  readonly state?: JevStrategyState;
  readonly competitionBand?: JevWallCompetitionBand;
  readonly message?: string;
  readonly focusZoneId?: string | null;
  readonly targetPrice?: number | null;
}

export interface EvaluateStrategyAlertOptions {
  readonly cooldownMs?: number;
  readonly ttlMs?: number;
  readonly maxAlerts?: number;
}

export type StrategyAlertSuppressedReason =
  | 'FEED_UNAVAILABLE'
  | 'INVALID_TIMESTAMP'
  | 'INVALID_CANDIDATE'
  | 'NON_ACTIONABLE_COMPETITION_BAND'
  | 'NON_ACTIONABLE_STATE'
  | 'COOLDOWN_ACTIVE';

export interface EvaluateStrategyAlertResult {
  readonly state: StrategyAlertState;
  readonly emitted: StrategyAlert | null;
  readonly suppressedReason: StrategyAlertSuppressedReason | null;
}

interface SerializedStrategyAlertPayload {
  readonly schemaVersion: typeof STRATEGY_ALERT_SCHEMA_VERSION;
  readonly deliveryScope: StrategyAlertDeliveryScope;
  readonly deliveryNotice: typeof OPEN_CHART_DELIVERY_NOTICE;
  readonly nextSequence: number;
  readonly alerts: readonly StrategyAlert[];
  readonly cooldowns: Readonly<Record<string, number>>;
}

// ============================================================================
// Pure internal helpers
// ============================================================================

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

function normalizeNonEmptyString(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function normalizeOptionalPrice(value: unknown): number | null {
  if (value === null || value === undefined) return null;
  if (!isFiniteNumber(value) || value <= 0) return null;
  return Object.is(value, -0) ? 0 : value;
}

function normalizeCooldownMs(value: number | undefined): number {
  if (value === undefined) return DEFAULT_STRATEGY_ALERT_COOLDOWN_MS;
  if (!isFiniteNumber(value) || value < 0) return DEFAULT_STRATEGY_ALERT_COOLDOWN_MS;
  return value;
}

function normalizeTtlMs(value: number | undefined): number {
  if (value === undefined) return DEFAULT_STRATEGY_ALERT_TTL_MS;
  if (!isFiniteNumber(value) || value <= 0) return DEFAULT_STRATEGY_ALERT_TTL_MS;
  return value;
}

function normalizeMaxAlerts(value: number | undefined): number {
  if (value === undefined) return DEFAULT_STRATEGY_ALERT_MAX_ALERTS;
  if (!isFiniteNumber(value) || value < 0) return DEFAULT_STRATEGY_ALERT_MAX_ALERTS;
  return Math.floor(value);
}

function sanitizeIdToken(raw: string): string {
  const sanitized = raw
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return sanitized.length > 0 ? sanitized.slice(0, 48) : 'zone';
}

function freezeState(
  alerts: readonly StrategyAlert[],
  cooldowns: Readonly<Record<string, number>>,
  nextSequence: number,
): StrategyAlertState {
  const frozenCooldowns: Record<string, number> = {};
  for (const key of Object.keys(cooldowns).sort()) {
    frozenCooldowns[key] = cooldowns[key];
  }

  return Object.freeze({
    alerts: Object.freeze([...alerts]),
    cooldowns: Object.freeze(frozenCooldowns),
    nextSequence,
    deliveryScope: 'OPEN_CHART_LOCAL' as const,
    deliveryNotice: OPEN_CHART_DELIVERY_NOTICE,
  });
}

function buildDefaultMessage(
  kind: StrategyAlertKind,
  zoneId: string,
  state?: JevStrategyState,
  competitionBand?: JevWallCompetitionBand,
  targetPrice?: number | null,
): string {
  const priceSuffix = targetPrice !== null && targetPrice !== undefined ? ` @ ${targetPrice}` : '';

  if (kind === 'DEVELOPING_ZONE') {
    return `Developing zone ${zoneId}${priceSuffix}. ${OPEN_CHART_DELIVERY_NOTICE}.`;
  }
  if (kind === 'WALL_COMPETITION') {
    const bandLabel = competitionBand ?? 'UNKNOWN';
    return `Wall competition ${bandLabel} near zone ${zoneId}${priceSuffix}. ${OPEN_CHART_DELIVERY_NOTICE}.`;
  }
  const stateLabel = state ?? 'UNKNOWN';
  return `JEV state changed to ${stateLabel} for zone ${zoneId}${priceSuffix}. ${OPEN_CHART_DELIVERY_NOTICE}.`;
}

function freezeAlert(alert: StrategyAlert): StrategyAlert {
  const navigation: StrategyAlertNavigation = Object.freeze({
    targetWorkspace: 'CHART' as const,
    focusZoneId: alert.navigation.focusZoneId,
    targetPrice: alert.navigation.targetPrice,
  });

  const normalized: {
    id: string;
    kind: StrategyAlertKind;
    zoneId: string;
    triggerSignature: string;
    state?: JevStrategyState;
    competitionBand?: JevWallCompetitionBand;
    message: string;
    deliveryNotice: typeof OPEN_CHART_DELIVERY_NOTICE;
    createdAtMs: number;
    expiresAtMs: number;
    navigation: StrategyAlertNavigation;
    deliveryScope: StrategyAlertDeliveryScope;
    dismissed: boolean;
  } = {
    id: alert.id,
    kind: alert.kind,
    zoneId: alert.zoneId,
    triggerSignature: alert.triggerSignature,
    message: alert.message,
    deliveryNotice: OPEN_CHART_DELIVERY_NOTICE,
    createdAtMs: alert.createdAtMs,
    expiresAtMs: alert.expiresAtMs,
    navigation,
    deliveryScope: 'OPEN_CHART_LOCAL',
    dismissed: alert.dismissed,
  };

  if (alert.state !== undefined) {
    normalized.state = alert.state;
  }
  if (alert.competitionBand !== undefined) {
    normalized.competitionBand = alert.competitionBand;
  }

  return Object.freeze(normalized);
}

function validateDeserializedAlert(raw: unknown, index: number): StrategyAlert {
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new Error(`Invalid strategy alert at index ${index}: expected object.`);
  }
  const rec = raw as Record<string, unknown>;

  const id = normalizeNonEmptyString(rec.id);
  if (!id) {
    throw new Error(`Invalid strategy alert at index ${index}: id must be a non-empty string.`);
  }

  if (typeof rec.kind !== 'string' || !VALID_ALERT_KINDS.has(rec.kind)) {
    throw new Error(`Invalid strategy alert ${id}: unsupported kind "${String(rec.kind)}".`);
  }
  const kind = rec.kind as StrategyAlertKind;

  const zoneId = normalizeNonEmptyString(rec.zoneId);
  if (!zoneId) {
    throw new Error(`Invalid strategy alert ${id}: zoneId must be a non-empty string.`);
  }

  const triggerSignature = normalizeNonEmptyString(rec.triggerSignature);
  if (!triggerSignature) {
    throw new Error(
      `Invalid strategy alert ${id}: triggerSignature must be a non-empty string.`,
    );
  }

  let state: JevStrategyState | undefined;
  if (rec.state !== undefined) {
    if (typeof rec.state !== 'string' || !ALL_VALID_JEV_STATES.has(rec.state)) {
      throw new Error(`Invalid strategy alert ${id}: unsupported state "${String(rec.state)}".`);
    }
    state = rec.state as JevStrategyState;
  }

  let competitionBand: JevWallCompetitionBand | undefined;
  if (rec.competitionBand !== undefined) {
    if (
      typeof rec.competitionBand !== 'string' ||
      !ALL_VALID_COMPETITION_BANDS.has(rec.competitionBand)
    ) {
      throw new Error(
        `Invalid strategy alert ${id}: unsupported competitionBand "${String(rec.competitionBand)}".`,
      );
    }
    competitionBand = rec.competitionBand as JevWallCompetitionBand;
  }

  const message = normalizeNonEmptyString(rec.message);
  if (!message) {
    throw new Error(`Invalid strategy alert ${id}: message must be a non-empty string.`);
  }

  if (rec.deliveryScope !== 'OPEN_CHART_LOCAL') {
    throw new Error(
      `Invalid strategy alert ${id}: deliveryScope must be "OPEN_CHART_LOCAL".`,
    );
  }

  if (rec.deliveryNotice !== OPEN_CHART_DELIVERY_NOTICE) {
    throw new Error(
      `Invalid strategy alert ${id}: deliveryNotice does not match OPEN_CHART_DELIVERY_NOTICE.`,
    );
  }

  if (!isFiniteNumber(rec.createdAtMs) || !isFiniteNumber(rec.expiresAtMs)) {
    throw new Error(`Invalid strategy alert ${id}: timestamps must be finite numbers.`);
  }
  if (rec.expiresAtMs <= rec.createdAtMs) {
    throw new Error(
      `Invalid strategy alert ${id}: expiresAtMs (${rec.expiresAtMs}) must exceed createdAtMs (${rec.createdAtMs}).`,
    );
  }

  if (rec.navigation === null || typeof rec.navigation !== 'object' || Array.isArray(rec.navigation)) {
    throw new Error(`Invalid strategy alert ${id}: navigation must be an object.`);
  }
  const nav = rec.navigation as Record<string, unknown>;
  if (nav.targetWorkspace !== 'CHART') {
    throw new Error(`Invalid strategy alert ${id}: navigation.targetWorkspace must be "CHART".`);
  }
  let focusZoneId: string | null;
  if (nav.focusZoneId === null) {
    focusZoneId = null;
  } else {
    const normalizedFocus = normalizeNonEmptyString(nav.focusZoneId);
    if (!normalizedFocus) {
      throw new Error(
        `Invalid strategy alert ${id}: navigation.focusZoneId must be a non-empty string or null.`,
      );
    }
    focusZoneId = normalizedFocus;
  }

  let targetPrice: number | null;
  if (nav.targetPrice === null) {
    targetPrice = null;
  } else if (isFiniteNumber(nav.targetPrice) && nav.targetPrice > 0) {
    targetPrice = nav.targetPrice;
  } else {
    throw new Error(
      `Invalid strategy alert ${id}: navigation.targetPrice must be a finite positive number or null.`,
    );
  }

  if (typeof rec.dismissed !== 'boolean') {
    throw new Error(`Invalid strategy alert ${id}: dismissed must be a boolean.`);
  }

  return freezeAlert({
    id,
    kind,
    zoneId,
    triggerSignature,
    ...(state !== undefined ? { state } : {}),
    ...(competitionBand !== undefined ? { competitionBand } : {}),
    message,
    deliveryNotice: OPEN_CHART_DELIVERY_NOTICE,
    createdAtMs: rec.createdAtMs,
    expiresAtMs: rec.expiresAtMs,
    navigation: {
      targetWorkspace: 'CHART',
      focusZoneId,
      targetPrice,
    },
    deliveryScope: 'OPEN_CHART_LOCAL',
    dismissed: rec.dismissed,
  });
}

// ============================================================================
// Public API
// ============================================================================

/**
 * Creates a fresh, empty, immutable strategy alert state configured strictly
 * for local open-chart delivery.
 */
export function createStrategyAlertState(): StrategyAlertState {
  return freezeState([], {}, 0);
}

/**
 * Builds a collision-free canonical deduplication key for `(zoneId, kind, triggerSignature)`.
 */
export function buildStrategyAlertDedupeKey(
  zoneId: string,
  kind: StrategyAlertKind,
  triggerSignature: string,
): string {
  return JSON.stringify([zoneId, kind, triggerSignature]);
}

/**
 * Removes all alerts where `nowMs >= alert.expiresAtMs` and all cooldown
 * entries where `nowMs >= cooldownUntilMs`, returning an immutable state
 * without mutating the input state.
 */
export function pruneExpiredStrategyAlerts(
  state: StrategyAlertState,
  nowMs: number,
): StrategyAlertState {
  if (!isFiniteNumber(nowMs)) {
    return state;
  }

  const nextAlerts = state.alerts.filter((alert) => nowMs < alert.expiresAtMs);
  const nextCooldowns: Record<string, number> = {};
  let cooldownChanged = false;

  for (const key of Object.keys(state.cooldowns)) {
    const cooldownUntilMs = state.cooldowns[key];
    if (isFiniteNumber(cooldownUntilMs) && nowMs < cooldownUntilMs) {
      nextCooldowns[key] = cooldownUntilMs;
    } else {
      cooldownChanged = true;
    }
  }

  if (nextAlerts.length === state.alerts.length && !cooldownChanged) {
    return state;
  }

  return freezeState(nextAlerts, nextCooldowns, state.nextSequence);
}

/**
 * Evaluates a candidate strategy alert against current state and cooldown rules.
 *
 * Behavior:
 * - Suppresses immediately with `FEED_UNAVAILABLE` if `candidate.feedAvailable === false`.
 * - Rejects non-finite timestamps with `INVALID_TIMESTAMP`.
 * - Prunes expired alerts (`nowMs >= alert.expiresAtMs`) deterministically.
 * - Rejects non-actionable `WALL_COMPETITION` bands and `STATE_CHANGE` states.
 * - Deduplicates repeated `(zoneId, kind, triggerSignature)` inside `cooldownMs`
 *   (default `300_000` ms = 5 minutes).
 * - Attaches `OPEN_CHART_DELIVERY_NOTICE` and `deliveryScope: 'OPEN_CHART_LOCAL'`.
 */
export function evaluateStrategyAlertCandidate(
  state: StrategyAlertState,
  candidate: StrategyAlertCandidate,
  nowMs: number,
  options?: EvaluateStrategyAlertOptions,
): EvaluateStrategyAlertResult {
  if (candidate.feedAvailable === false) {
    return Object.freeze({
      state,
      emitted: null,
      suppressedReason: 'FEED_UNAVAILABLE' as const,
    });
  }

  if (!isFiniteNumber(nowMs)) {
    return Object.freeze({
      state,
      emitted: null,
      suppressedReason: 'INVALID_TIMESTAMP' as const,
    });
  }

  const prunedState = pruneExpiredStrategyAlerts(state, nowMs);

  const zoneId = normalizeNonEmptyString(candidate.zoneId);
  const triggerSignature = normalizeNonEmptyString(candidate.triggerSignature);
  if (!zoneId || !triggerSignature || !VALID_ALERT_KINDS.has(candidate.kind)) {
    return Object.freeze({
      state: prunedState,
      emitted: null,
      suppressedReason: 'INVALID_CANDIDATE' as const,
    });
  }

  if (candidate.kind === 'WALL_COMPETITION') {
    if (
      typeof candidate.competitionBand !== 'string' ||
      !ACTIONABLE_COMPETITION_SET.has(candidate.competitionBand)
    ) {
      return Object.freeze({
        state: prunedState,
        emitted: null,
        suppressedReason: 'NON_ACTIONABLE_COMPETITION_BAND' as const,
      });
    }
  }

  if (candidate.kind === 'STATE_CHANGE') {
    if (
      typeof candidate.state !== 'string' ||
      !ACTIONABLE_STATE_SET.has(candidate.state)
    ) {
      return Object.freeze({
        state: prunedState,
        emitted: null,
        suppressedReason: 'NON_ACTIONABLE_STATE' as const,
      });
    }
  }

  const cooldownMs = normalizeCooldownMs(options?.cooldownMs);
  const ttlMs = normalizeTtlMs(options?.ttlMs);
  const maxAlerts = normalizeMaxAlerts(options?.maxAlerts);

  const dedupeKey = buildStrategyAlertDedupeKey(
    zoneId,
    candidate.kind,
    triggerSignature,
  );
  const activeCooldownUntil = prunedState.cooldowns[dedupeKey];
  if (isFiniteNumber(activeCooldownUntil) && nowMs < activeCooldownUntil) {
    return Object.freeze({
      state: prunedState,
      emitted: null,
      suppressedReason: 'COOLDOWN_ACTIVE' as const,
    });
  }

  const nextSequence = prunedState.nextSequence + 1;
  const focusZoneId =
    candidate.focusZoneId !== undefined
      ? candidate.focusZoneId === null
        ? null
        : normalizeNonEmptyString(candidate.focusZoneId)
      : zoneId;
  const targetPrice = normalizeOptionalPrice(candidate.targetPrice);
  const providedMessage = normalizeNonEmptyString(candidate.message);
  const message =
    providedMessage ??
    buildDefaultMessage(
      candidate.kind,
      zoneId,
      candidate.state,
      candidate.competitionBand,
      targetPrice,
    );

  const emitted = freezeAlert({
    id: `jev-alert-${nextSequence}-${sanitizeIdToken(candidate.kind)}-${sanitizeIdToken(zoneId)}-${nowMs}`,
    kind: candidate.kind,
    zoneId,
    triggerSignature,
    ...(candidate.state !== undefined ? { state: candidate.state } : {}),
    ...(candidate.competitionBand !== undefined
      ? { competitionBand: candidate.competitionBand }
      : {}),
    message,
    deliveryNotice: OPEN_CHART_DELIVERY_NOTICE,
    createdAtMs: nowMs,
    expiresAtMs: nowMs + ttlMs,
    navigation: {
      targetWorkspace: 'CHART',
      focusZoneId,
      targetPrice,
    },
    deliveryScope: 'OPEN_CHART_LOCAL',
    dismissed: false,
  });

  const combinedAlerts = [...prunedState.alerts, emitted];
  const cappedAlerts =
    maxAlerts === 0
      ? []
      : combinedAlerts.length > maxAlerts
        ? combinedAlerts.slice(combinedAlerts.length - maxAlerts)
        : combinedAlerts;

  const nextCooldowns: Record<string, number> = {
    ...prunedState.cooldowns,
    [dedupeKey]: nowMs + cooldownMs,
  };

  return Object.freeze({
    state: freezeState(cappedAlerts, nextCooldowns, nextSequence),
    emitted,
    suppressedReason: null,
  });
}

/**
 * Marks the alert with the given `id` as `dismissed: true` without mutating
 * the input state or clearing its cooldown history.
 */
export function dismissStrategyAlert(
  state: StrategyAlertState,
  id: string,
): StrategyAlertState {
  const index = state.alerts.findIndex((alert) => alert.id === id);
  if (index === -1 || state.alerts[index].dismissed) {
    return state;
  }

  const nextAlerts = state.alerts.map((alert, i) =>
    i === index ? freezeAlert({ ...alert, dismissed: true }) : alert,
  );
  return freezeState(nextAlerts, state.cooldowns, state.nextSequence);
}

/**
 * Clears all active alerts and cooldown entries while preserving the monotonic
 * `nextSequence` counter so future alert IDs never collide after a clear.
 */
export function clearStrategyAlerts(
  state: StrategyAlertState,
): StrategyAlertState {
  if (state.alerts.length === 0 && Object.keys(state.cooldowns).length === 0) {
    return state;
  }
  return freezeState([], {}, state.nextSequence);
}

/**
 * Losslessly serializes the alert state (including active alerts, dismissed flags,
 * cooldown history, and monotonic ID sequence) to a deterministic JSON string.
 */
export function serializeStrategyAlerts(state: StrategyAlertState): string {
  const sortedCooldowns: Record<string, number> = {};
  for (const key of Object.keys(state.cooldowns).sort()) {
    sortedCooldowns[key] = state.cooldowns[key];
  }

  const payload: SerializedStrategyAlertPayload = {
    schemaVersion: STRATEGY_ALERT_SCHEMA_VERSION,
    deliveryScope: 'OPEN_CHART_LOCAL',
    deliveryNotice: OPEN_CHART_DELIVERY_NOTICE,
    nextSequence: state.nextSequence,
    alerts: state.alerts,
    cooldowns: sortedCooldowns,
  };

  return JSON.stringify(payload);
}

/**
 * Restores a serialized strategy alert state with full schema validation.
 * Fails closed by throwing a descriptive Error on corrupted or incompatible JSON.
 */
export function deserializeStrategyAlerts(raw: string): StrategyAlertState {
  if (typeof raw !== 'string' || raw.trim().length === 0) {
    throw new Error('Cannot deserialize empty strategy alerts payload.');
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch (err) {
    throw new Error(
      `Invalid strategy alerts JSON: ${err instanceof Error ? err.message : String(err)}`,
    );
  }

  if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('Strategy alerts payload must be a JSON object.');
  }

  const rec = parsed as Record<string, unknown>;
  if (rec.schemaVersion !== STRATEGY_ALERT_SCHEMA_VERSION) {
    throw new Error(
      `Unsupported strategy alerts schemaVersion: ${String(rec.schemaVersion)}.`,
    );
  }

  if (rec.deliveryScope !== 'OPEN_CHART_LOCAL') {
    throw new Error('Strategy alerts payload deliveryScope must be "OPEN_CHART_LOCAL".');
  }

  if (rec.deliveryNotice !== OPEN_CHART_DELIVERY_NOTICE) {
    throw new Error(
      'Strategy alerts payload deliveryNotice does not match OPEN_CHART_DELIVERY_NOTICE.',
    );
  }

  if (
    !isFiniteNumber(rec.nextSequence) ||
    !Number.isInteger(rec.nextSequence) ||
    rec.nextSequence < 0
  ) {
    throw new Error('Strategy alerts payload nextSequence must be a non-negative integer.');
  }

  if (!Array.isArray(rec.alerts)) {
    throw new Error('Strategy alerts payload alerts must be an array.');
  }

  const alerts = rec.alerts.map((item, idx) => validateDeserializedAlert(item, idx));
  const seenIds = new Set<string>();
  for (const alert of alerts) {
    if (seenIds.has(alert.id)) {
      throw new Error(`Duplicate alert id in serialized payload: ${alert.id}.`);
    }
    seenIds.add(alert.id);
  }

  if (rec.cooldowns === null || typeof rec.cooldowns !== 'object' || Array.isArray(rec.cooldowns)) {
    throw new Error('Strategy alerts payload cooldowns must be an object.');
  }

  const cooldowns: Record<string, number> = {};
  for (const [key, value] of Object.entries(rec.cooldowns as Record<string, unknown>)) {
    if (key.length === 0) {
      throw new Error('Strategy alerts payload cooldown key must be non-empty.');
    }
    if (!isFiniteNumber(value)) {
      throw new Error(
        `Strategy alerts payload cooldown value for "${key}" must be a finite number.`,
      );
    }
    cooldowns[key] = value;
  }

  return freezeState(alerts, cooldowns, rec.nextSequence);
}
