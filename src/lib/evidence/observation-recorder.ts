export const OBSERVATION_SCHEMA_VERSION = 1 as const;

export const OBSERVATION_KINDS = [
    'CANDLE',
    'TRADE',
    'BOOK_CHANGE',
    'OPTIONS',
    'SKEW',
    'DRIFT',
    'SETUP_TRANSITION',
] as const;

export type ObservationKind = (typeof OBSERVATION_KINDS)[number];

export const FEED_QUALITIES = [
    'LIVE',
    'DELAYED',
    'STALE',
    'GAP',
    'DEGRADED',
    'SYNTHETIC',
] as const;

export type FeedQuality = (typeof FEED_QUALITIES)[number];

export const MISSING_INTERVAL_REASONS = [
    'RECONNECT',
    'GAP',
    'UNAVAILABLE',
] as const;

export type MissingIntervalReason = (typeof MISSING_INTERVAL_REASONS)[number];

export type JsonPrimitive = string | number | boolean | null;
export type JsonValue = JsonPrimitive | JsonObject | JsonArray;
export interface JsonObject {
    readonly [key: string]: JsonValue;
}
export type JsonArray = readonly JsonValue[];

export interface ObservationRecord<TPayload extends JsonValue = JsonValue> {
    readonly id: string;
    readonly kind: ObservationKind;
    readonly exchangeTimeMs: number;
    readonly receiptTimeMs: number;
    readonly venue: string;
    readonly expiryScope: string;
    readonly timeframe: string;
    readonly settingsSnapshot: JsonObject;
    readonly originalWalls: readonly JsonObject[];
    readonly featureVersion: string;
    readonly feedQuality: FeedQuality;
    readonly payload: TPayload;
}

export interface MissingInterval {
    readonly scopeKey: string;
    readonly kind: ObservationKind;
    readonly fromMs: number;
    readonly toMs: number;
    readonly reason: MissingIntervalReason;
}

export interface QuarantinedObservation {
    readonly reason: string;
    readonly record: ObservationRecord;
}

export interface RecorderConfig {
    readonly gapThresholdMs?: number;
}

export interface ResolvedRecorderConfig {
    readonly gapThresholdMs: number;
}

export interface RecorderStats {
    readonly acceptedCount: number;
    readonly duplicateCount: number;
    readonly outOfOrderCount: number;
    readonly invalidCount: number;
    readonly gapCount: number;
    readonly reconnectCount: number;
    readonly unavailableCount: number;
}

export interface RecorderState {
    readonly schemaVersion: typeof OBSERVATION_SCHEMA_VERSION;
    readonly config: ResolvedRecorderConfig;
    readonly records: readonly ObservationRecord[];
    readonly quarantined: readonly QuarantinedObservation[];
    readonly missingIntervals: readonly MissingInterval[];
    readonly seenIds: Readonly<Record<string, true>>;
    readonly recordsById: Readonly<Record<string, ObservationRecord>>;
    readonly lastExchangeTimeMsByScope: Readonly<Record<string, number>>;
    readonly stats: RecorderStats;
}

export type IngestStatus = 'ACCEPTED' | 'DUPLICATE' | 'OUT_OF_ORDER' | 'INVALID';

export interface IngestResult {
    readonly state: RecorderState;
    readonly status: IngestStatus;
    readonly record: ObservationRecord | null;
    readonly scopeKey: string | null;
    readonly reason: string | null;
    readonly gapRecorded: MissingInterval | null;
}

const DEFAULT_GAP_THRESHOLD_MS = 60_000;
const OBSERVATION_KIND_SET: ReadonlySet<string> = new Set(OBSERVATION_KINDS);
const FEED_QUALITY_SET: ReadonlySet<string> = new Set(FEED_QUALITIES);
const MISSING_REASON_SET: ReadonlySet<string> = new Set(MISSING_INTERVAL_REASONS);

function isNonNegativeSafeInteger(value: unknown): value is number {
    return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
}

function isNonEmptyToken(value: unknown): value is string {
    return typeof value === 'string' && value.trim().length > 0;
}

function isScopeToken(value: unknown): value is string {
    return isNonEmptyToken(value) && !value.includes('|');
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
    if (typeof value !== 'object' || value === null || Array.isArray(value)) {
        return false;
    }
    const proto = Object.getPrototypeOf(value);
    return proto === Object.prototype || proto === null;
}

function cloneAndFreezeJsonValue<T>(value: unknown, path = 'value'): T {
    if (value === null || typeof value === 'string' || typeof value === 'boolean') {
        return value as T;
    }
    if (typeof value === 'number') {
        if (!Number.isFinite(value)) {
            throw new Error(`Non-finite number at ${path}`);
        }
        return (Object.is(value, -0) ? 0 : value) as T;
    }
    if (Array.isArray(value)) {
        const cloned = value.map((item, idx) => cloneAndFreezeJsonValue(item, `${path}[${idx}]`));
        return Object.freeze(cloned) as unknown as T;
    }
    if (isPlainObject(value)) {
        const out: Record<string, JsonValue> = {};
        const keys = Object.keys(value).sort();
        for (const key of keys) {
            const entry = value[key];
            if (entry === undefined) {
                continue;
            }
            out[key] = cloneAndFreezeJsonValue<JsonValue>(entry, `${path}.${key}`);
        }
        return Object.freeze(out) as unknown as T;
    }
    throw new Error(`Unsupported non-JSON value at ${path}`);
}

export function buildScopeKey(
    venue: string,
    expiryScope: string,
    timeframe: string,
    kind: ObservationKind,
): string {
    if (!isScopeToken(venue)) {
        throw new Error(`Invalid venue scope token: "${venue}"`);
    }
    if (!isScopeToken(expiryScope)) {
        throw new Error(`Invalid expiryScope token: "${expiryScope}"`);
    }
    if (!isScopeToken(timeframe)) {
        throw new Error(`Invalid timeframe scope token: "${timeframe}"`);
    }
    if (!OBSERVATION_KIND_SET.has(kind)) {
        throw new Error(`Invalid observation kind: "${String(kind)}"`);
    }
    return `${venue.trim()}|${expiryScope.trim()}|${timeframe.trim()}|${kind}`;
}

function resolveConfig(config?: RecorderConfig): ResolvedRecorderConfig {
    const gapThresholdMs = config?.gapThresholdMs ?? DEFAULT_GAP_THRESHOLD_MS;
    if (!Number.isFinite(gapThresholdMs) || gapThresholdMs < 0) {
        throw new Error(`Invalid gapThresholdMs: ${String(gapThresholdMs)}`);
    }
    return Object.freeze({ gapThresholdMs: Math.floor(gapThresholdMs) });
}

function emptyStats(): RecorderStats {
    return Object.freeze({
        acceptedCount: 0,
        duplicateCount: 0,
        outOfOrderCount: 0,
        invalidCount: 0,
        gapCount: 0,
        reconnectCount: 0,
        unavailableCount: 0,
    });
}

function cloneAndFreezeRecord(record: ObservationRecord): ObservationRecord {
    const frozen: ObservationRecord = {
        id: record.id.trim(),
        kind: record.kind,
        exchangeTimeMs: Object.is(record.exchangeTimeMs, -0) ? 0 : record.exchangeTimeMs,
        receiptTimeMs: Object.is(record.receiptTimeMs, -0) ? 0 : record.receiptTimeMs,
        venue: record.venue.trim(),
        expiryScope: record.expiryScope.trim(),
        timeframe: record.timeframe.trim(),
        settingsSnapshot: cloneAndFreezeJsonValue<JsonObject>(record.settingsSnapshot, 'settingsSnapshot'),
        originalWalls: cloneAndFreezeJsonValue<readonly JsonObject[]>(record.originalWalls, 'originalWalls'),
        featureVersion: record.featureVersion.trim(),
        feedQuality: record.feedQuality,
        payload: cloneAndFreezeJsonValue<JsonValue>(record.payload, 'payload'),
    };
    return Object.freeze(frozen);
}

function validateRecordShape(raw: unknown): string | null {
    if (!isPlainObject(raw)) {
        return 'Observation record must be a plain object';
    }
    if (!isNonEmptyToken(raw.id)) {
        return 'Observation id must be a non-empty string';
    }
    if (typeof raw.kind !== 'string' || !OBSERVATION_KIND_SET.has(raw.kind)) {
        return `Unknown observation kind: ${String(raw.kind)}`;
    }
    if (!isNonNegativeSafeInteger(raw.exchangeTimeMs)) {
        return 'exchangeTimeMs must be a non-negative safe integer';
    }
    if (!isNonNegativeSafeInteger(raw.receiptTimeMs)) {
        return 'receiptTimeMs must be a non-negative safe integer';
    }
    if (!isScopeToken(raw.venue)) {
        return 'venue must be a non-empty string without "|"';
    }
    if (!isScopeToken(raw.expiryScope)) {
        return 'expiryScope must be a non-empty string without "|"';
    }
    if (!isScopeToken(raw.timeframe)) {
        return 'timeframe must be a non-empty string without "|"';
    }
    if (!isPlainObject(raw.settingsSnapshot)) {
        return 'settingsSnapshot must be a plain object';
    }
    if (!Array.isArray(raw.originalWalls) || !raw.originalWalls.every((wall) => isPlainObject(wall))) {
        return 'originalWalls must be an array of plain objects';
    }
    if (!isNonEmptyToken(raw.featureVersion)) {
        return 'featureVersion must be a non-empty string';
    }
    if (typeof raw.feedQuality !== 'string' || !FEED_QUALITY_SET.has(raw.feedQuality)) {
        return `Unknown feedQuality: ${String(raw.feedQuality)}`;
    }
    if (!('payload' in raw)) {
        return 'payload field is required';
    }
    return null;
}

function validateMissingInterval(interval: MissingInterval): MissingInterval {
    if (!isPlainObject(interval)) {
        throw new Error('MissingInterval must be a plain object');
    }
    if (!isNonEmptyToken(interval.scopeKey)) {
        throw new Error('MissingInterval scopeKey must be a non-empty string');
    }
    if (!OBSERVATION_KIND_SET.has(interval.kind)) {
        throw new Error(`Invalid MissingInterval kind: ${String(interval.kind)}`);
    }
    if (!isNonNegativeSafeInteger(interval.fromMs) || !isNonNegativeSafeInteger(interval.toMs)) {
        throw new Error('MissingInterval timestamps must be non-negative safe integers');
    }
    if (interval.toMs < interval.fromMs) {
        throw new Error(`MissingInterval toMs (${interval.toMs}) cannot precede fromMs (${interval.fromMs})`);
    }
    if (!MISSING_REASON_SET.has(interval.reason)) {
        throw new Error(`Invalid MissingInterval reason: ${String(interval.reason)}`);
    }
    return Object.freeze({
        scopeKey: interval.scopeKey.trim(),
        kind: interval.kind,
        fromMs: Object.is(interval.fromMs, -0) ? 0 : interval.fromMs,
        toMs: Object.is(interval.toMs, -0) ? 0 : interval.toMs,
        reason: interval.reason,
    });
}

function intervalKey(interval: MissingInterval): string {
    return `${interval.scopeKey}|${interval.fromMs}|${interval.toMs}|${interval.reason}`;
}

export function createRecorderState(config?: RecorderConfig): RecorderState {
    return Object.freeze({
        schemaVersion: OBSERVATION_SCHEMA_VERSION,
        config: resolveConfig(config),
        records: Object.freeze([]),
        quarantined: Object.freeze([]),
        missingIntervals: Object.freeze([]),
        seenIds: Object.freeze({}),
        recordsById: Object.freeze({}),
        lastExchangeTimeMsByScope: Object.freeze({}),
        stats: emptyStats(),
    });
}

export function recordMissingInterval(
    state: RecorderState,
    interval: MissingInterval,
): RecorderState {
    const frozen = validateMissingInterval(interval);
    const key = intervalKey(frozen);
    const alreadyRecorded = state.missingIntervals.some((existing) => intervalKey(existing) === key);
    if (alreadyRecorded) {
        return state;
    }

    const nextStats: RecorderStats = Object.freeze({
        ...state.stats,
        gapCount: state.stats.gapCount + (frozen.reason === 'GAP' ? 1 : 0),
        reconnectCount: state.stats.reconnectCount + (frozen.reason === 'RECONNECT' ? 1 : 0),
        unavailableCount: state.stats.unavailableCount + (frozen.reason === 'UNAVAILABLE' ? 1 : 0),
    });

    return Object.freeze({
        ...state,
        missingIntervals: Object.freeze([...state.missingIntervals, frozen]),
        stats: nextStats,
    });
}

export function ingestObservation(
    state: RecorderState,
    record: ObservationRecord,
): IngestResult {
    const validationError = validateRecordShape(record);
    if (validationError !== null) {
        const nextState: RecorderState = Object.freeze({
            ...state,
            stats: Object.freeze({
                ...state.stats,
                invalidCount: state.stats.invalidCount + 1,
            }),
        });
        return Object.freeze({
            state: nextState,
            status: 'INVALID',
            record: null,
            scopeKey: null,
            reason: validationError,
            gapRecorded: null,
        });
    }

    let frozenRecord: ObservationRecord;
    try {
        frozenRecord = cloneAndFreezeRecord(record);
    } catch (error) {
        const message = error instanceof Error ? error.message : 'Failed to clone observation record';
        const nextState: RecorderState = Object.freeze({
            ...state,
            stats: Object.freeze({
                ...state.stats,
                invalidCount: state.stats.invalidCount + 1,
            }),
        });
        return Object.freeze({
            state: nextState,
            status: 'INVALID',
            record: null,
            scopeKey: null,
            reason: message,
            gapRecorded: null,
        });
    }

    const scopeKey = buildScopeKey(
        frozenRecord.venue,
        frozenRecord.expiryScope,
        frozenRecord.timeframe,
        frozenRecord.kind,
    );

    if (Object.prototype.hasOwnProperty.call(state.seenIds, frozenRecord.id)) {
        const existingRecord = state.recordsById[frozenRecord.id] ?? null;
        const nextState: RecorderState = Object.freeze({
            ...state,
            stats: Object.freeze({
                ...state.stats,
                duplicateCount: state.stats.duplicateCount + 1,
            }),
        });
        return Object.freeze({
            state: nextState,
            status: 'DUPLICATE',
            record: existingRecord,
            scopeKey,
            reason: `Duplicate observation id "${frozenRecord.id}"`,
            gapRecorded: null,
        });
    }

    const lastExchangeTimeMs = state.lastExchangeTimeMsByScope[scopeKey];
    if (lastExchangeTimeMs !== undefined && frozenRecord.exchangeTimeMs < lastExchangeTimeMs) {
        const reason =
            `Out-of-order observation for ${scopeKey}: ` +
            `exchangeTimeMs ${frozenRecord.exchangeTimeMs} < last ${lastExchangeTimeMs}`;
        const quarantinedEntry: QuarantinedObservation = Object.freeze({
            reason,
            record: frozenRecord,
        });
        const nextState: RecorderState = Object.freeze({
            ...state,
            quarantined: Object.freeze([...state.quarantined, quarantinedEntry]),
            seenIds: Object.freeze({ ...state.seenIds, [frozenRecord.id]: true as const }),
            recordsById: Object.freeze({ ...state.recordsById, [frozenRecord.id]: frozenRecord }),
            stats: Object.freeze({
                ...state.stats,
                outOfOrderCount: state.stats.outOfOrderCount + 1,
            }),
        });
        return Object.freeze({
            state: nextState,
            status: 'OUT_OF_ORDER',
            record: frozenRecord,
            scopeKey,
            reason,
            gapRecorded: null,
        });
    }

    let gapRecorded: MissingInterval | null = null;
    let nextMissingIntervals = state.missingIntervals;
    let addedGapCount = 0;

    if (
        lastExchangeTimeMs !== undefined &&
        frozenRecord.exchangeTimeMs - lastExchangeTimeMs > state.config.gapThresholdMs
    ) {
        const candidate: MissingInterval = Object.freeze({
            scopeKey,
            kind: frozenRecord.kind,
            fromMs: lastExchangeTimeMs,
            toMs: frozenRecord.exchangeTimeMs,
            reason: 'GAP',
        });
        const candidateKey = intervalKey(candidate);
        const exists = state.missingIntervals.some((existing) => intervalKey(existing) === candidateKey);
        gapRecorded = candidate;
        if (!exists) {
            nextMissingIntervals = Object.freeze([...state.missingIntervals, candidate]);
            addedGapCount = 1;
        }
    }

    const nextState: RecorderState = Object.freeze({
        ...state,
        records: Object.freeze([...state.records, frozenRecord]),
        missingIntervals: nextMissingIntervals,
        seenIds: Object.freeze({ ...state.seenIds, [frozenRecord.id]: true as const }),
        recordsById: Object.freeze({ ...state.recordsById, [frozenRecord.id]: frozenRecord }),
        lastExchangeTimeMsByScope: Object.freeze({
            ...state.lastExchangeTimeMsByScope,
            [scopeKey]: frozenRecord.exchangeTimeMs,
        }),
        stats: Object.freeze({
            ...state.stats,
            acceptedCount: state.stats.acceptedCount + 1,
            gapCount: state.stats.gapCount + addedGapCount,
        }),
    });

    return Object.freeze({
        state: nextState,
        status: 'ACCEPTED',
        record: frozenRecord,
        scopeKey,
        reason: null,
        gapRecorded,
    });
}

type ArchiveLine =
    | {
        type: 'META';
        schemaVersion: typeof OBSERVATION_SCHEMA_VERSION;
        config: ResolvedRecorderConfig;
        stats: RecorderStats;
    }
    | {
        type: 'OBSERVATION';
        record: ObservationRecord;
    }
    | {
        type: 'QUARANTINED';
        entry: QuarantinedObservation;
    }
    | {
        type: 'MISSING_INTERVAL';
        interval: MissingInterval;
    };

export function exportJsonl(state: RecorderState): string {
    const lines: string[] = [];
    const meta: ArchiveLine = {
        type: 'META',
        schemaVersion: state.schemaVersion,
        config: cloneAndFreezeJsonValue<ResolvedRecorderConfig>(state.config, 'config'),
        stats: cloneAndFreezeJsonValue<RecorderStats>(state.stats, 'stats'),
    };
    lines.push(JSON.stringify(meta));

    for (const record of state.records) {
        const line: ArchiveLine = { type: 'OBSERVATION', record };
        lines.push(JSON.stringify(line));
    }
    for (const entry of state.quarantined) {
        const line: ArchiveLine = { type: 'QUARANTINED', entry };
        lines.push(JSON.stringify(line));
    }
    for (const interval of state.missingIntervals) {
        const line: ArchiveLine = { type: 'MISSING_INTERVAL', interval };
        lines.push(JSON.stringify(line));
    }
    return `${lines.join('\n')}\n`;
}

export function importJsonl(jsonl: string, config?: RecorderConfig): RecorderState {
    if (typeof jsonl !== 'string') {
        throw new Error('JSONL archive input must be a string');
    }

    const trimmed = jsonl.trim();
    if (trimmed.length === 0) {
        return createRecorderState(config);
    }

    const rawLines = trimmed.split(/\r?\n/);
    let resolvedConfig = config ? resolveConfig(config) : resolveConfig();
    let metaStats: RecorderStats | null = null;
    const records: ObservationRecord[] = [];
    const quarantined: QuarantinedObservation[] = [];
    const missingIntervals: MissingInterval[] = [];
    const seenIds: Record<string, true> = {};
    const recordsById: Record<string, ObservationRecord> = {};
    const lastExchangeTimeMsByScope: Record<string, number> = {};
    const seenIntervalKeys = new Set<string>();

    let gapCount = 0;
    let reconnectCount = 0;
    let unavailableCount = 0;

    for (let i = 0; i < rawLines.length; i += 1) {
        const line = rawLines[i].trim();
        if (line.length === 0) {
            continue;
        }
        let parsed: unknown;
        try {
            parsed = JSON.parse(line);
        } catch (error) {
            const msg = error instanceof Error ? error.message : 'Invalid JSON';
            throw new Error(`Invalid JSONL at line ${i + 1}: ${msg}`);
        }
        if (!isPlainObject(parsed) || typeof parsed.type !== 'string') {
            throw new Error(`Invalid archive record envelope at line ${i + 1}`);
        }

        if (parsed.type === 'META') {
            if (parsed.schemaVersion !== OBSERVATION_SCHEMA_VERSION) {
                throw new Error(`Unsupported archive schemaVersion: ${String(parsed.schemaVersion)}`);
            }
            if (!config && isPlainObject(parsed.config)) {
                resolvedConfig = resolveConfig(parsed.config as RecorderConfig);
            }
            if (isPlainObject(parsed.stats)) {
                const s = parsed.stats;
                if (
                    isNonNegativeSafeInteger(s.acceptedCount) &&
                    isNonNegativeSafeInteger(s.duplicateCount) &&
                    isNonNegativeSafeInteger(s.outOfOrderCount) &&
                    isNonNegativeSafeInteger(s.invalidCount) &&
                    isNonNegativeSafeInteger(s.gapCount) &&
                    isNonNegativeSafeInteger(s.reconnectCount) &&
                    isNonNegativeSafeInteger(s.unavailableCount)
                ) {
                    metaStats = Object.freeze({
                        acceptedCount: s.acceptedCount,
                        duplicateCount: s.duplicateCount,
                        outOfOrderCount: s.outOfOrderCount,
                        invalidCount: s.invalidCount,
                        gapCount: s.gapCount,
                        reconnectCount: s.reconnectCount,
                        unavailableCount: s.unavailableCount,
                    });
                }
            }
        } else if (parsed.type === 'OBSERVATION') {
            const err = validateRecordShape(parsed.record);
            if (err !== null) {
                throw new Error(`Invalid OBSERVATION at line ${i + 1}: ${err}`);
            }
            const record = cloneAndFreezeRecord(parsed.record as ObservationRecord);
            if (Object.prototype.hasOwnProperty.call(seenIds, record.id)) {
                throw new Error(`Duplicate observation id "${record.id}" in archive at line ${i + 1}`);
            }
            const scopeKey = buildScopeKey(record.venue, record.expiryScope, record.timeframe, record.kind);
            const prev = lastExchangeTimeMsByScope[scopeKey];
            if (prev !== undefined && record.exchangeTimeMs < prev) {
                throw new Error(`Out-of-order OBSERVATION "${record.id}" in archive at line ${i + 1}`);
            }
            seenIds[record.id] = true;
            recordsById[record.id] = record;
            lastExchangeTimeMsByScope[scopeKey] = record.exchangeTimeMs;
            records.push(record);
        } else if (parsed.type === 'QUARANTINED') {
            if (!isPlainObject(parsed.entry) || typeof parsed.entry.reason !== 'string') {
                throw new Error(`Invalid QUARANTINED entry at line ${i + 1}`);
            }
            const err = validateRecordShape(parsed.entry.record);
            if (err !== null) {
                throw new Error(`Invalid QUARANTINED record at line ${i + 1}: ${err}`);
            }
            const record = cloneAndFreezeRecord(parsed.entry.record as ObservationRecord);
            seenIds[record.id] = true;
            recordsById[record.id] = record;
            quarantined.push(Object.freeze({ reason: parsed.entry.reason, record }));
        } else if (parsed.type === 'MISSING_INTERVAL') {
            const interval = validateMissingInterval(parsed.interval as MissingInterval);
            const key = intervalKey(interval);
            if (!seenIntervalKeys.has(key)) {
                seenIntervalKeys.add(key);
                missingIntervals.push(interval);
                if (interval.reason === 'GAP') gapCount += 1;
                if (interval.reason === 'RECONNECT') reconnectCount += 1;
                if (interval.reason === 'UNAVAILABLE') unavailableCount += 1;
            }
        } else {
            throw new Error(`Unknown archive line type "${parsed.type}" at line ${i + 1}`);
        }
    }

    const stats: RecorderStats = metaStats
        ? Object.freeze({
            acceptedCount: records.length,
            duplicateCount: metaStats.duplicateCount,
            outOfOrderCount: quarantined.length,
            invalidCount: metaStats.invalidCount,
            gapCount,
            reconnectCount,
            unavailableCount,
        })
        : Object.freeze({
            acceptedCount: records.length,
            duplicateCount: 0,
            outOfOrderCount: quarantined.length,
            invalidCount: 0,
            gapCount,
            reconnectCount,
            unavailableCount,
        });

    return Object.freeze({
        schemaVersion: OBSERVATION_SCHEMA_VERSION,
        config: resolvedConfig,
        records: Object.freeze(records),
        quarantined: Object.freeze(quarantined),
        missingIntervals: Object.freeze(missingIntervals),
        seenIds: Object.freeze(seenIds),
        recordsById: Object.freeze(recordsById),
        lastExchangeTimeMsByScope: Object.freeze(lastExchangeTimeMsByScope),
        stats,
    });
}

export class ObservationRecorder {
    private readonly state: RecorderState;

    constructor(stateOrConfig?: RecorderState | RecorderConfig) {
        if (stateOrConfig && 'schemaVersion' in stateOrConfig) {
            this.state = stateOrConfig;
        } else {
            this.state = createRecorderState(stateOrConfig);
        }
    }

    getState(): RecorderState {
        return this.state;
    }

    ingest(record: ObservationRecord): { recorder: ObservationRecorder; result: IngestResult } {
        const result = ingestObservation(this.state, record);
        return {
            recorder: new ObservationRecorder(result.state),
            result,
        };
    }

    recordMissing(interval: MissingInterval): ObservationRecorder {
        return new ObservationRecorder(recordMissingInterval(this.state, interval));
    }

    exportJsonl(): string {
        return exportJsonl(this.state);
    }

    static fromJsonl(jsonl: string, config?: RecorderConfig): ObservationRecorder {
        return new ObservationRecorder(importJsonl(jsonl, config));
    }
}
