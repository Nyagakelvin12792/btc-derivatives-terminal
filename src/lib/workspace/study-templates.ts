export const STUDY_TEMPLATES_STORAGE_KEY = 'btc-study-templates-v1';

export type StudyTemplateKind = 'avwap' | 'vp' | 'delta' | 'tpo' | 'cvd';

export interface StudyTemplateConfig {
    onlyTf?: string;
    color?: string;
    width?: 1 | 2 | 3 | 4;
    opacity?: number;
    dash?: 0 | 1 | 2;
    bands?: boolean;
    source?: string;
    period?: number;
    rows?: number;
    va?: number;
    sd?: number;
    av?: Record<string, unknown>;
    vp?: Record<string, unknown>;
    dp?: Record<string, unknown>;
    tp?: Record<string, unknown>;
}

export interface StudyTemplateRecord {
    id: string;
    name: string;
    kind: StudyTemplateKind;
    config: StudyTemplateConfig;
    updatedAtMs: number;
}

export interface StudyInstanceLike {
    id: string;
    name?: string;
    locked?: boolean;
    hidden: boolean;
    deleted?: boolean;
    profile?: boolean;
    kind?: 'delta' | 'tpo' | 'cvd';
    onlyTf?: string;
    color?: string;
    width?: 1 | 2 | 3 | 4;
    opacity?: number;
    dash?: 0 | 1 | 2;
    bands?: boolean;
    source?: string;
    period?: number;
    rows?: number;
    va?: number;
    sd?: number;
    watch?: boolean;
    group?: string;
    av?: Record<string, unknown>;
    vp?: Record<string, unknown>;
    dp?: Record<string, unknown>;
    tp?: Record<string, unknown>;
}

export function resolveStudyKind(study: Pick<StudyInstanceLike, 'kind' | 'profile'>): StudyTemplateKind {
    if (study.kind === 'cvd') return 'cvd';
    if (study.kind === 'delta') return 'delta';
    if (study.kind === 'tpo') return 'tpo';
    if (study.profile) return 'vp';
    return 'avwap';
}

export function deepCloneValue<T>(value: T): T {
    if (typeof structuredClone === 'function') {
        return structuredClone(value);
    }
    return JSON.parse(JSON.stringify(value)) as T;
}

/**
 * Produces an independent clone of a study instance for duplication.
 * Nested settings (AVWAP bands, VP, Delta, TPO) are deep-cloned so editing
 * either copy never mutates the other.
 */
export function cloneStudyForDuplicate<T extends StudyInstanceLike>(
    frozenStudy: T,
    newId: string,
    overrides?: Partial<T>,
): T {
    const cloned = deepCloneValue(frozenStudy);
    const defaultTitle =
        cloned.name ||
        (cloned.kind ? cloned.kind.toUpperCase() : cloned.profile ? 'Profile' : 'VWAP');
    return {
        ...cloned,
        ...overrides,
        id: newId,
        locked: false,
        watch: false,
        name: overrides?.name ?? `${defaultTitle} copy`,
    };
}

/**
 * Reorders a study one step up (-1) or down (+1). Locked items or out-of-range
 * moves return the original array reference unchanged.
 */
export function reorderStudyByStep<T extends Pick<StudyInstanceLike, 'locked'>>(
    list: readonly T[],
    index: number,
    delta: -1 | 1,
): T[] {
    const targetIndex = index + delta;
    if (index < 0 || index >= list.length || targetIndex < 0 || targetIndex >= list.length) {
        return list.slice();
    }
    if (list[index]?.locked) {
        return list.slice();
    }
    const next = list.slice();
    [next[index], next[targetIndex]] = [next[targetIndex], next[index]];
    return next;
}

function getStorage(storage?: Pick<Storage, 'getItem' | 'setItem'> | null): Pick<Storage, 'getItem' | 'setItem'> | null {
    if (storage !== undefined) return storage;
    try {
        return typeof window !== 'undefined' ? window.localStorage : null;
    } catch {
        return null;
    }
}

export function listStudyTemplates(storage?: Pick<Storage, 'getItem' | 'setItem'> | null): StudyTemplateRecord[] {
    const store = getStorage(storage);
    if (!store) return [];
    try {
        const raw = store.getItem(STUDY_TEMPLATES_STORAGE_KEY);
        if (!raw) return [];
        const parsed = JSON.parse(raw);
        if (!Array.isArray(parsed)) return [];
        return parsed.filter(
            (item): item is StudyTemplateRecord =>
                Boolean(item) &&
                typeof item.id === 'string' &&
                typeof item.name === 'string' &&
                typeof item.kind === 'string' &&
                item.config !== null &&
                typeof item.config === 'object',
        );
    } catch {
        return [];
    }
}

export function extractStudyTemplateConfig<T extends StudyInstanceLike>(frozenStudy: T): StudyTemplateConfig {
    const cloned = deepCloneValue(frozenStudy);
    return {
        onlyTf: cloned.onlyTf,
        color: cloned.color,
        width: cloned.width,
        opacity: cloned.opacity,
        dash: cloned.dash,
        bands: cloned.bands,
        source: cloned.source,
        period: cloned.period,
        rows: cloned.rows,
        va: cloned.va,
        sd: cloned.sd,
        av: cloned.av,
        vp: cloned.vp,
        dp: cloned.dp,
        tp: cloned.tp,
    };
}

export function saveStudyTemplate<T extends StudyInstanceLike>(
    name: string,
    frozenStudy: T,
    storage?: Pick<Storage, 'getItem' | 'setItem'> | null,
    nowMs = Date.now(),
): StudyTemplateRecord[] {
    const trimmed = name.trim();
    const existing = listStudyTemplates(storage);
    if (!trimmed) return existing;

    const kind = resolveStudyKind(frozenStudy);
    const config = extractStudyTemplateConfig(frozenStudy);
    const matchIndex = existing.findIndex(
        (t) => t.kind === kind && t.name.toLowerCase() === trimmed.toLowerCase(),
    );
    const record: StudyTemplateRecord = {
        id: matchIndex >= 0 ? existing[matchIndex].id : `${kind}:${trimmed.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`,
        name: trimmed,
        kind,
        config,
        updatedAtMs: nowMs,
    };
    const next =
        matchIndex >= 0
            ? existing.map((t, idx) => (idx === matchIndex ? record : t))
            : [...existing, record];
    const store = getStorage(storage);
    try {
        store?.setItem(STUDY_TEMPLATES_STORAGE_KEY, JSON.stringify(next));
    } catch {
        // Ignore storage write failure in memory-only / quota-full contexts
    }
    return next;
}

export function applyStudyTemplate<T extends StudyInstanceLike>(
    study: T,
    template: StudyTemplateRecord,
): T {
    if (study.locked || resolveStudyKind(study) !== template.kind) {
        return study;
    }
    const cfg = deepCloneValue(template.config);
    return {
        ...study,
        onlyTf: cfg.onlyTf ?? study.onlyTf,
        color: cfg.color ?? study.color,
        width: cfg.width ?? study.width,
        opacity: cfg.opacity ?? study.opacity,
        dash: cfg.dash ?? study.dash,
        bands: cfg.bands ?? study.bands,
        source: cfg.source ?? study.source,
        period: cfg.period ?? study.period,
        rows: cfg.rows ?? study.rows,
        va: cfg.va ?? study.va,
        sd: cfg.sd ?? study.sd,
        av: cfg.av ? { ...cfg.av } : study.av,
        vp: cfg.vp ? { ...cfg.vp } : study.vp,
        dp: cfg.dp ? { ...cfg.dp } : study.dp,
        tp: cfg.tp ? { ...cfg.tp } : study.tp,
    };
}

export function deleteStudyTemplate(
    templateId: string,
    storage?: Pick<Storage, 'getItem' | 'setItem'> | null,
): StudyTemplateRecord[] {
    const existing = listStudyTemplates(storage);
    const next = existing.filter((t) => t.id !== templateId);
    const store = getStorage(storage);
    try {
        store?.setItem(STUDY_TEMPLATES_STORAGE_KEY, JSON.stringify(next));
    } catch {
        // Ignore storage errors
    }
    return next;
}
