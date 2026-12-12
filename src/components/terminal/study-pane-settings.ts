import type { ChartTimeframe } from './types';
import type { CvdAnchorOption, CvdSourceMode } from './LowerStudyPane';
import type { NetDriftPoint } from '../../lib/options/net-drift';

export type StudySettingsTab = 'INPUTS' | 'STYLE' | 'VISIBILITY';

export interface LowerStudyStyleSettings {
    upColor: string;
    downColor: string;
    netLineColor: string;
    opacityPct: number;
    showZeroLine: boolean;
    showGapShading: boolean;
    showPriceOverlay?: boolean;
    showNet?: boolean;
    showCalls?: boolean;
    showPuts?: boolean;
    showCallPutBreakdown?: boolean;
}

export type LowerStudyVisibilityMap = Record<ChartTimeframe, boolean>;

export interface LowerStudySettings {
    cvdAnchor: CvdAnchorOption;
    cvdSourceMode: CvdSourceMode;
    style: LowerStudyStyleSettings;
    visibility: LowerStudyVisibilityMap;
}

export const STUDY_SETTINGS_STORAGE_KEY = 'btc-terminal-study-settings-v1';

export const DEFAULT_LOWER_STUDY_SETTINGS: LowerStudySettings = {
    cvdAnchor: 'AUTO',
    cvdSourceMode: 'HISTORICAL',
    style: {
        upColor: '#0ECB81',
        downColor: '#F6465D',
        netLineColor: '#38BDF8',
        opacityPct: 90,
        showZeroLine: true,
        showGapShading: true,
        showPriceOverlay: true,
        showCallPutBreakdown: true,
    },
    visibility: {
        '1m': true,
        '5m': true,
        '15m': true,
        '1H': true,
        '4H': true,
        '1D': true,
    },
};

export function loadPersistedStudySettings(): LowerStudySettings {
    if (typeof window === 'undefined') return DEFAULT_LOWER_STUDY_SETTINGS;
    try {
        const raw = window.localStorage.getItem(STUDY_SETTINGS_STORAGE_KEY);
        if (!raw) return DEFAULT_LOWER_STUDY_SETTINGS;
        const parsed = JSON.parse(raw) as Partial<LowerStudySettings> & { driftDisplayVersion?: number };
        return {
            cvdAnchor: parsed.cvdAnchor ?? DEFAULT_LOWER_STUDY_SETTINGS.cvdAnchor,
            cvdSourceMode: parsed.cvdSourceMode === 'CAPTURED' ? 'CAPTURED' : 'HISTORICAL',
            style: {
                ...DEFAULT_LOWER_STUDY_SETTINGS.style,
                ...(parsed.style ?? {}),
                // v1 stored false by default even when the user never touched the switch.
                showCallPutBreakdown: parsed.driftDisplayVersion === 2 ? parsed.style?.showCallPutBreakdown ?? true : true,
                opacityPct:
                    typeof parsed.style?.opacityPct === 'number' && Number.isFinite(parsed.style.opacityPct)
                        ? Math.max(30, Math.min(100, Math.round(parsed.style.opacityPct)))
                        : DEFAULT_LOWER_STUDY_SETTINGS.style.opacityPct,
            },
            visibility: {
                ...DEFAULT_LOWER_STUDY_SETTINGS.visibility,
                ...(parsed.visibility ?? {}),
            },
        };
    } catch {
        return DEFAULT_LOWER_STUDY_SETTINGS;
    }
}

export function savePersistedStudySettings(settings: LowerStudySettings): void {
    if (typeof window === 'undefined') return;
    try {
        window.localStorage.setItem(STUDY_SETTINGS_STORAGE_KEY, JSON.stringify({ ...settings, driftDisplayVersion: 2 }));
    } catch {
        // Ignore storage quota errors.
    }
}

export function projectUtcTimestampToX(
    timestampMs: number,
    visibleFromSec: number,
    visibleToSec: number,
    plotWidthPx: number,
    padLeftPx = 0,
): number | null {
    if (
        !Number.isFinite(timestampMs) ||
        !Number.isFinite(visibleFromSec) ||
        !Number.isFinite(visibleToSec) ||
        visibleToSec <= visibleFromSec ||
        plotWidthPx <= 0
    ) {
        return null;
    }
    const timeSec = timestampMs / 1000;
    const ratio = (timeSec - visibleFromSec) / (visibleToSec - visibleFromSec);
    return padLeftPx + ratio * plotWidthPx;
}

export interface ResolvedPermittedDrift {
    point: NetDriftPoint | null;
    ageMs: number | null;
    isSparse: boolean;
}

export function resolvePermittedDriftAtTime(
    series: readonly NetDriftPoint[],
    targetTimeMs: number,
    sparseThresholdMs = 5 * 60_000,
): ResolvedPermittedDrift {
    if (!series.length || !Number.isFinite(targetTimeMs)) {
        return { point: null, ageMs: null, isSparse: true };
    }
    let lo = 0;
    let hi = series.length - 1;
    let best = -1;
    while (lo <= hi) {
        const mid = (lo + hi) >> 1;
        if (series[mid].timestampMs <= targetTimeMs) {
            best = mid;
            lo = mid + 1;
        } else {
            hi = mid - 1;
        }
    }
    if (best < 0) {
        return { point: null, ageMs: null, isSparse: true };
    }
    const point = series[best];
    const ageMs = Math.max(0, targetTimeMs - point.timestampMs);
    return {
        point,
        ageMs,
        isSparse: ageMs > sparseThresholdMs,
    };
}
