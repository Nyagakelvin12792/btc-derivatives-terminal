'use client';

import React, { useState } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import { RotateCcw, X } from 'lucide-react';
import { useUx21Store, type CoordinateRange } from '../../lib/dashboard/store';
import {
    DEFAULT_AVWAP_SETTINGS,
    type AvwapAnchorMode,
    type AvwapPriceSource,
} from '../../lib/indicators/avwap-settings';
import {
    DEFAULT_DELTA_PROFILE_SETTINGS,
    type DeltaAnchorMode,
    type DeltaMode,
    type DeltaValuesMode,
} from '../../lib/indicators/delta-profile-settings';
import {
    DEFAULT_TPO_SETTINGS,
    type TpoAnchorMode,
    type TpoPeriodMinutes,
    type TpoProfileMode,
    type TpoRenderStyle,
    type TpoRowsLayout,
} from '../../lib/indicators/tpo-settings';
import {
    DEFAULT_VOLUME_PROFILE_SETTINGS,
    type VolumeProfileLineStyle,
    type VolumeProfilePlacement,
    type VolumeProfileRowsLayout,
    type VolumeProfileValuesMode,
    type VolumeProfileVolumeMode,
} from '../../lib/indicators/volume-profile-settings';
import {
    DEFAULT_LUX_SESSIONS_SETTINGS,
    LUX_TIMEZONE_PRESETS,
    type LuxDashboardMode,
    type LuxDashboardPosition,
    type LuxOutlineStyle,
    type LuxSessionConfig,
} from '../../lib/orderflow/lux-sessions-settings';
import { DEFAULT_RISK_SETTINGS, type PositionRiskSettings } from './RiskTerminal';

type SettingsTab = 'INPUTS' | 'STYLE' | 'COORDINATES' | 'VISIBILITY';
type TimeframeKey = '1m' | '5m' | '15m' | '30m' | '1h' | '4h' | '1d';

const TIMEFRAME_KEYS: readonly TimeframeKey[] = ['1m', '5m', '15m', '30m', '1h', '4h', '1d'];
const ROW_SIZE_PRESETS = [24, 50, 100, 250, 500, 1000] as const;

export interface IndicatorSettingsModalProps {
    instance?: Partial<ReturnType<typeof useUx21Store.getState>>;
    instanceName?: string;
    riskSettings: PositionRiskSettings;
    onRiskSettingsChange: (next: PositionRiskSettings) => void;
}

function formatEpochSecToUtcInput(sec: number | undefined): string {
    if (!sec || !Number.isFinite(sec)) return '';
    return new Date(sec * 1000).toISOString().slice(0, 16);
}

function parseUtcInputToEpochSec(val: string): number | null {
    if (!val) return null;
    const ms = Date.parse(`${val}:00Z`);
    if (!Number.isFinite(ms)) return null;
    return Math.floor(ms / 1000);
}

function StyleToggleRow({
    label,
    checked,
    onCheckedChange,
    children,
}: {
    label: string;
    checked?: boolean;
    onCheckedChange?: (next: boolean) => void;
    children?: React.ReactNode;
}) {
    return (
        <div className="flex items-center justify-between gap-2 py-1 border-b border-[var(--border-subtle)]/50 last:border-b-0">
            <label className="flex items-center gap-2 min-w-0 cursor-pointer">
                {onCheckedChange !== undefined && (
                    <input
                        type="checkbox"
                        checked={Boolean(checked)}
                        onChange={(e) => onCheckedChange(e.target.checked)}
                        className="size-3.5 accent-[var(--accent)]"
                    />
                )}
                <span className="truncate text-[11px] text-[var(--text-primary)]">{label}</span>
            </label>
            <div className="flex items-center gap-1.5 shrink-0">{children}</div>
        </div>
    );
}

function ColorOpacityControl({
    color,
    onColorChange,
    opacity,
    onOpacityChange,
}: {
    color: string;
    onColorChange: (hex: string) => void;
    opacity?: number;
    onOpacityChange?: (pct: number) => void;
}) {
    return (
        <>
            <input
                type="color"
                value={color}
                onChange={(e) => onColorChange(e.target.value)}
                className="h-6 w-7 cursor-pointer rounded border border-[var(--border-subtle)] bg-transparent p-0"
                aria-label="Color swatch"
            />
            {opacity !== undefined && onOpacityChange && (
                <div className="flex items-center rounded border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-1">
                    <input
                        type="number"
                        min={0}
                        max={100}
                        step={5}
                        value={opacity}
                        onChange={(e) => onOpacityChange(Math.max(0, Math.min(100, Number(e.target.value) || 0)))}
                        className="w-10 bg-transparent py-0.5 text-right font-mono text-[10px] outline-none"
                    />
                    <span className="text-[9px] text-[var(--text-muted)]">%</span>
                </div>
            )}
        </>
    );
}

function LineStyleControls({
    width,
    onWidthChange,
    style,
    onStyleChange,
}: {
    width: number;
    onWidthChange: (w: number) => void;
    style?: VolumeProfileLineStyle;
    onStyleChange?: (s: VolumeProfileLineStyle) => void;
}) {
    return (
        <>
            <select
                value={width}
                onChange={(e) => onWidthChange(Number(e.target.value))}
                className="h-6 rounded border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-1 font-mono text-[10px]"
            >
                {[1, 2, 3, 4].map((w) => (
                    <option key={w} value={w}>{w}px</option>
                ))}
            </select>
            {style !== undefined && onStyleChange && (
                <select
                    value={style}
                    onChange={(e) => onStyleChange(e.target.value as VolumeProfileLineStyle)}
                    className="h-6 rounded border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-1 font-mono text-[10px]"
                >
                    <option value="SOLID">Solid</option>
                    <option value="DASHED">Dashed</option>
                    <option value="DOTTED">Dotted</option>
                </select>
            )}
        </>
    );
}

function RowSizePresets({
    prefix,
    value,
    disabled = false,
    onSelect,
}: {
    prefix: 'vp' | 'delta' | 'tpo';
    value: number;
    disabled?: boolean;
    onSelect: (rows: number) => void;
}) {
    return (
        <div className="flex items-center justify-end gap-1 pt-0.5">
            {ROW_SIZE_PRESETS.map((preset) => (
                <button
                    key={preset}
                    type="button"
                    disabled={disabled}
                    data-testid={`${prefix}-row-preset-${preset}`}
                    onClick={() => onSelect(preset)}
                    className={`rounded border px-1.5 py-0.5 font-mono text-[9px] transition-colors disabled:opacity-40 ${
                        value === preset
                            ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)] font-semibold'
                            : 'border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                    }`}
                >
                    {preset}
                </button>
            ))}
        </div>
    );
}

function CoordinatesRangeSection({
    testId,
    title,
    range,
    extendLeft,
    extendRight,
    onChangeRange,
    onRequestAction,
}: {
    testId: string;
    title: string;
    range: CoordinateRange | null;
    extendLeft: boolean;
    extendRight: boolean;
    onChangeRange: (next: CoordinateRange) => void;
    onRequestAction: (type: 'FIT_VISIBLE' | 'PRESET', preset?: 'DAILY' | 'WEEKLY' | 'PREV_SESSION' | 'FREE_HOLD') => void;
}) {
    return (
        <div className="space-y-3" data-testid={testId}>
            <div className="text-[10px] font-mono uppercase tracking-wider text-[var(--text-muted)]">
                {title}
            </div>
            <label className="flex items-center justify-between gap-2">
                <span className="text-[var(--text-secondary)]">Start (#1 bar time)</span>
                <input
                    type="datetime-local"
                    disabled={extendLeft}
                    value={formatEpochSecToUtcInput(range?.startTime)}
                    onChange={(e) => {
                        const nextStart = parseUtcInputToEpochSec(e.target.value);
                        if (nextStart !== null && range) {
                            onChangeRange({
                                startTime: Math.min(nextStart, range.endTime - 60),
                                endTime: range.endTime,
                            });
                        }
                    }}
                    className="px-2 py-1 rounded bg-[var(--bg-elevated)] border border-[var(--border-subtle)] font-mono text-[11px] disabled:opacity-45"
                />
            </label>
            <label className="flex items-center justify-between gap-2">
                <span className="text-[var(--text-secondary)]">End (#2 bar time)</span>
                <input
                    type="datetime-local"
                    disabled={extendRight}
                    value={formatEpochSecToUtcInput(range?.endTime)}
                    onChange={(e) => {
                        const nextEnd = parseUtcInputToEpochSec(e.target.value);
                        if (nextEnd !== null && range) {
                            onChangeRange({
                                startTime: range.startTime,
                                endTime: Math.max(nextEnd, range.startTime + 60),
                            });
                        }
                    }}
                    className="px-2 py-1 rounded bg-[var(--bg-elevated)] border border-[var(--border-subtle)] font-mono text-[11px] disabled:opacity-45"
                />
            </label>
            <div className="pt-2 border-t border-[var(--border-subtle)] space-y-2">
                <div className="text-[10px] font-mono uppercase tracking-wider text-[var(--text-muted)]">
                    Quick Range Anchors
                </div>
                <div className="grid grid-cols-5 gap-1.5 font-mono text-[10px]">
                    {(['DAILY', 'WEEKLY', 'PREV_SESSION', 'FREE_HOLD'] as const).map((preset) => (
                        <button
                            key={preset}
                            type="button"
                            onClick={() => onRequestAction('PRESET', preset)}
                            className="py-1.5 rounded border border-[var(--border-subtle)] bg-[var(--bg-elevated)] hover:border-[var(--accent)] font-semibold"
                        >
                            {preset === 'PREV_SESSION' ? 'PREV' : preset === 'FREE_HOLD' ? 'FREE' : preset}
                        </button>
                    ))}
                    <button
                        type="button"
                        onClick={() => onRequestAction('FIT_VISIBLE')}
                        className="py-1.5 rounded border border-[var(--accent)]/50 bg-[var(--accent-soft)] text-[var(--accent)] font-semibold"
                    >
                        VISIBLE
                    </button>
                </div>
            </div>
        </div>
    );
}

function VisibilityTimeframesGrid({
    visibleTimeframes,
    onToggle,
}: {
    visibleTimeframes: Record<TimeframeKey, boolean>;
    onToggle: (tf: TimeframeKey, checked: boolean) => void;
}) {
    return (
        <div className="grid grid-cols-2 gap-2">
            {TIMEFRAME_KEYS.map((tf) => (
                <label key={tf} className="flex items-center justify-between px-2 py-1.5 rounded bg-[var(--bg-elevated)] cursor-pointer">
                    <span className="font-mono uppercase">{tf}</span>
                    <input
                        type="checkbox"
                        checked={visibleTimeframes[tf]}
                        onChange={(e) => onToggle(tf, e.target.checked)}
                        className="size-3.5 accent-[var(--accent)]"
                    />
                </label>
            ))}
        </div>
    );
}

export default function IndicatorSettingsModal({
    riskSettings,
    onRiskSettingsChange, instance, instanceName,
}: IndicatorSettingsModalProps) {
    const activeModal = useUx21Store((s) => instance?.activeSettingsModal ?? s.activeSettingsModal);
    const setActiveModal = useUx21Store((s) => instance?.setActiveSettingsModal ?? s.setActiveSettingsModal);
    const vpSettings = useUx21Store((s) => instance?.vpSettings ?? s.vpSettings);
    const setVpSettings = useUx21Store((s) => instance?.setVpSettings ?? s.setVpSettings);
    const vpRange = useUx21Store((s) => instance?.vpRange ?? s.vpRange);
    const setVpRange = useUx21Store((s) => instance?.setVpRange ?? s.setVpRange);
    const requestVpAction = useUx21Store((s) => instance?.requestVpAction ?? s.requestVpAction);

    const deltaSettings = useUx21Store((s) => instance?.deltaSettings ?? s.deltaSettings);
    const setDeltaSettings = useUx21Store((s) => instance?.setDeltaSettings ?? s.setDeltaSettings);
    const deltaRange = useUx21Store((s) => instance?.deltaRange ?? s.deltaRange);
    const setDeltaRange = useUx21Store((s) => instance?.setDeltaRange ?? s.setDeltaRange);
    const requestDeltaAction = useUx21Store((s) => instance?.requestDeltaAction ?? s.requestDeltaAction);

    const tpoSettings = useUx21Store((s) => instance?.tpoSettings ?? s.tpoSettings);
    const setTpoSettings = useUx21Store((s) => instance?.setTpoSettings ?? s.setTpoSettings);
    const tpoRange = useUx21Store((s) => instance?.tpoRange ?? s.tpoRange);
    const setTpoRange = useUx21Store((s) => instance?.setTpoRange ?? s.setTpoRange);
    const requestTpoAction = useUx21Store((s) => instance?.requestTpoAction ?? s.requestTpoAction);

    const avwapSettings = useUx21Store((s) => instance?.avwapSettings ?? s.avwapSettings);
    const setAvwapSettings = useUx21Store((s) => instance?.setAvwapSettings ?? s.setAvwapSettings);

    const luxSessionsSettings = useUx21Store((s) => instance?.luxSessionsSettings ?? s.luxSessionsSettings);
    const setLuxSessionsSettings = useUx21Store((s) => instance?.setLuxSessionsSettings ?? s.setLuxSessionsSettings);

    const [activeTab, setActiveTab] = useState<SettingsTab>('INPUTS');
    const [prevModal, setPrevModal] = useState(activeModal);
    if (activeModal !== prevModal) {
        setPrevModal(activeModal);
        if (activeTab !== 'INPUTS') {
            setActiveTab('INPUTS');
        }
    }

    if (!activeModal) return null;

    const tabs: readonly SettingsTab[] =
        activeModal === 'VP' || activeModal === 'DELTA' || activeModal === 'TPO'
            ? ['INPUTS', 'STYLE', 'COORDINATES', 'VISIBILITY']
            : ['INPUTS', 'STYLE', 'VISIBILITY'];

    const resolvedTab: SettingsTab = tabs.includes(activeTab) ? activeTab : 'INPUTS';

    const modalTitle =
        activeModal === 'VP'
            ? 'Fixed Range Volume Profile'
            : activeModal === 'DELTA'
              ? 'Delta Profile (Side-by-Side / Fixed Range)'
              : activeModal === 'TPO'
                ? 'TPO Market Profile'
                : activeModal === 'SESSIONS'
                  ? 'LuxAlgo Sessions · Trading Sessions'
                  : activeModal === 'AVWAP'
                    ? 'Anchored VWAP (1σ / 2σ / 3σ)'
                    : 'Position Simulator & Risk';

    const handleReset = () => {
        if (activeModal === 'VP') setVpSettings(DEFAULT_VOLUME_PROFILE_SETTINGS);
        else if (activeModal === 'DELTA') setDeltaSettings(DEFAULT_DELTA_PROFILE_SETTINGS);
        else if (activeModal === 'TPO') setTpoSettings({ ...DEFAULT_TPO_SETTINGS, enabled: true });
        else if (activeModal === 'SESSIONS') setLuxSessionsSettings(DEFAULT_LUX_SESSIONS_SETTINGS);
        else if (activeModal === 'AVWAP') setAvwapSettings(DEFAULT_AVWAP_SETTINGS);
        else onRiskSettingsChange(DEFAULT_RISK_SETTINGS);
    };

    const deltaAttached = deltaSettings.anchorMode !== 'INDEPENDENT';
    const deltaSyncedWithVp = deltaAttached && deltaSettings.syncRowsWithVp;

    return (
        <Dialog.Root open={true} onOpenChange={(open) => !open && setActiveModal(null)}>
            <Dialog.Portal>
                <Dialog.Overlay className="fixed inset-0 z-50 bg-black/50 backdrop-blur-[2px]" />
                <Dialog.Content
                    data-testid="indicator-settings-modal"
                    aria-describedby={undefined}
                    className="fixed left-1/2 top-1/2 z-50 w-[94vw] max-w-[468px] -translate-x-1/2 -translate-y-1/2 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-2xl font-sans"
                >
                    {/* Header */}
                    <div className="flex items-center justify-between px-4 py-3 border-b border-[var(--border-subtle)]">
                        <Dialog.Title className="text-[13px] font-semibold tracking-tight">{instanceName ? instanceName+' · ' : ''}{modalTitle}</Dialog.Title>
                        <button
                            type="button"
                            onClick={() => setActiveModal(null)}
                            className="p-1 rounded hover:bg-[var(--bg-elevated)] text-[var(--text-secondary)]"
                            aria-label="Close indicator settings"
                        >
                            <X className="w-4 h-4" />
                        </button>
                    </div>

                    {/* TradingView Tab Switcher */}
                    <div className="flex gap-5 px-4 pt-2 border-b border-[var(--border-subtle)] text-xs font-medium">
                        {tabs.map((tab) => (
                            <button
                                key={tab}
                                type="button"
                                data-testid={`settings-tab-${tab.toLowerCase()}`}
                                onClick={() => setActiveTab(tab)}
                                className={`pb-2 border-b-2 transition-colors capitalize ${
                                    resolvedTab === tab
                                        ? 'border-[var(--accent)] text-[var(--text-primary)] font-semibold'
                                        : 'border-transparent text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                                }`}
                            >
                                {tab.toLowerCase()}
                            </button>
                        ))}
                    </div>

                    {/* Body */}
                    <div className="p-4 space-y-2.5 text-xs max-h-[64vh] overflow-y-auto">
                        {activeModal === 'VP' && (
                            <>
                                {resolvedTab === 'INPUTS' && (
                                    <div className="space-y-3">
                                        <div className="text-[10px] font-mono uppercase tracking-wider text-[var(--text-muted)]">
                                            Calculation &amp; Range
                                        </div>
                                        <label className="flex items-center justify-between">
                                            <span className="text-[var(--text-secondary)]">Rows Layout</span>
                                            <select
                                                data-testid="vp-rows-layout-select"
                                                value={vpSettings.rowsLayout}
                                                onChange={(e) => setVpSettings({ ...vpSettings, rowsLayout: e.target.value as VolumeProfileRowsLayout })}
                                                className="w-44 px-2 py-1 rounded bg-[var(--bg-elevated)] border border-[var(--border-subtle)]"
                                            >
                                                <option value="NUMBER_OF_ROWS">Number of rows</option>
                                                <option value="TICKS_PER_ROW">Ticks per row ($)</option>
                                            </select>
                                        </label>
                                        <div className="space-y-1">
                                            <label className="flex items-center justify-between">
                                                <span className="text-[var(--text-secondary)]">
                                                    {vpSettings.rowsLayout === 'TICKS_PER_ROW' ? 'Row Size ($ / Tick)' : 'Row Size (Rows up to 2000)'}
                                                </span>
                                                <input
                                                    data-testid="vp-row-size-input"
                                                    type="number"
                                                    min={5}
                                                    max={2000}
                                                    value={vpSettings.rowSize}
                                                    onChange={(e) => setVpSettings({ ...vpSettings, rowSize: Math.max(5, Math.min(2000, Number(e.target.value) || 24)) })}
                                                    className="w-28 px-2 py-1 rounded bg-[var(--bg-elevated)] border border-[var(--border-subtle)] text-right font-mono"
                                                />
                                            </label>
                                            {vpSettings.rowsLayout === 'NUMBER_OF_ROWS' && (
                                                <RowSizePresets
                                                    prefix="vp"
                                                    value={vpSettings.rowSize}
                                                    onSelect={(rows) => setVpSettings({ ...vpSettings, rowSize: rows })}
                                                />
                                            )}
                                        </div>
                                        <label className="flex items-center justify-between">
                                            <span className="text-[var(--text-secondary)]">Volume</span>
                                            <select
                                                data-testid="vp-volume-mode-select"
                                                value={vpSettings.volumeMode}
                                                onChange={(e) => setVpSettings({ ...vpSettings, volumeMode: e.target.value as VolumeProfileVolumeMode })}
                                                className="w-44 px-2 py-1 rounded bg-[var(--bg-elevated)] border border-[var(--border-subtle)]"
                                            >
                                                <option value="UP_DOWN">Up / Down</option>
                                                <option value="TOTAL">Total</option>
                                                <option value="DELTA">Delta</option>
                                            </select>
                                        </label>
                                        <label className="flex items-center justify-between">
                                            <span className="text-[var(--text-secondary)]">Value Area Volume</span>
                                            <div className="flex items-center gap-1">
                                                <input
                                                    data-testid="vp-va-percent-input"
                                                    type="number"
                                                    min={10}
                                                    max={99}
                                                    value={vpSettings.valueAreaPercent}
                                                    onChange={(e) => setVpSettings({ ...vpSettings, valueAreaPercent: Math.max(10, Math.min(99, Number(e.target.value) || 70)) })}
                                                    className="w-24 px-2 py-1 rounded bg-[var(--bg-elevated)] border border-[var(--border-subtle)] text-right font-mono"
                                                />
                                                <span className="font-mono text-[var(--text-muted)]">%</span>
                                            </div>
                                        </label>

                                        <div className="pt-2 border-t border-[var(--border-subtle)] space-y-2">
                                            <label className="flex items-center justify-between cursor-pointer">
                                                <span className="text-[var(--text-secondary)]">Extend right</span>
                                                <input
                                                    type="checkbox"
                                                    checked={vpSettings.extendRight}
                                                    onChange={(e) => setVpSettings({ ...vpSettings, extendRight: e.target.checked })}
                                                    className="size-3.5 accent-[var(--accent)]"
                                                />
                                            </label>
                                            <label className="flex items-center justify-between cursor-pointer">
                                                <span className="text-[var(--text-secondary)]">Extend left</span>
                                                <input
                                                    type="checkbox"
                                                    checked={vpSettings.extendLeft}
                                                    onChange={(e) => setVpSettings({ ...vpSettings, extendLeft: e.target.checked })}
                                                    className="size-3.5 accent-[var(--accent)]"
                                                />
                                            </label>
                                            {!instance && <div className="flex items-center justify-between pt-1">
                                                <span className="text-[var(--text-secondary)]">Paired Delta Profile</span>
                                                <button
                                                    type="button"
                                                    onClick={() => setActiveModal('DELTA')}
                                                    className="rounded border border-[var(--accent)]/40 bg-[var(--accent-soft)] px-2 py-1 font-mono text-[10px] font-semibold text-[var(--accent)] hover:opacity-90"
                                                >
                                                    Configure Delta Profile →
                                                </button>
                                            </div>}
                                        </div>
                                    </div>
                                )}

                                {resolvedTab === 'STYLE' && (
                                    <div className="space-y-1.5">
                                        <StyleToggleRow
                                            label="Volume Profile"
                                            checked={vpSettings.showVolumeProfile}
                                            onCheckedChange={(v) => setVpSettings({ ...vpSettings, showVolumeProfile: v })}
                                        >
                                            <select
                                                data-testid="vp-style-placement-select"
                                                value={vpSettings.placement}
                                                onChange={(e) => setVpSettings({ ...vpSettings, placement: e.target.value as VolumeProfilePlacement })}
                                                className="h-6 rounded border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-1.5 text-[10px]"
                                            >
                                                <option value="LEFT">Left</option>
                                                <option value="RIGHT">Right</option>
                                            </select>
                                            <div className="flex items-center rounded border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-1">
                                                <span className="text-[9px] text-[var(--text-muted)] mr-1">W</span>
                                                <input
                                                    type="number"
                                                    min={10}
                                                    max={100}
                                                    step={5}
                                                    value={vpSettings.widthPercent}
                                                    onChange={(e) => setVpSettings({ ...vpSettings, widthPercent: Math.max(10, Math.min(100, Number(e.target.value) || 30)) })}
                                                    className="w-10 bg-transparent py-0.5 text-right font-mono text-[10px] outline-none"
                                                />
                                                <span className="text-[9px] text-[var(--text-muted)]">%</span>
                                            </div>
                                        </StyleToggleRow>

                                        <StyleToggleRow label="Values">
                                            <select
                                                value={vpSettings.valuesMode}
                                                onChange={(e) => setVpSettings({ ...vpSettings, valuesMode: e.target.value as VolumeProfileValuesMode })}
                                                className="h-6 rounded border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-1.5 text-[10px]"
                                            >
                                                <option value="NONE">None</option>
                                                <option value="VOLUME">Volume</option>
                                                <option value="BUY_SELL">Buy / Sell</option>
                                                <option value="DELTA">Delta</option>
                                            </select>
                                            <ColorOpacityControl
                                                color={vpSettings.valuesColor}
                                                onColorChange={(c) => setVpSettings({ ...vpSettings, valuesColor: c })}
                                            />
                                        </StyleToggleRow>

                                        <StyleToggleRow label="Up Volume">
                                            <ColorOpacityControl
                                                color={vpSettings.upVolumeColor}
                                                onColorChange={(c) => setVpSettings({ ...vpSettings, upVolumeColor: c })}
                                                opacity={vpSettings.upVolumeOpacity}
                                                onOpacityChange={(o) => setVpSettings({ ...vpSettings, upVolumeOpacity: o })}
                                            />
                                        </StyleToggleRow>

                                        <StyleToggleRow label="Down Volume">
                                            <ColorOpacityControl
                                                color={vpSettings.downVolumeColor}
                                                onColorChange={(c) => setVpSettings({ ...vpSettings, downVolumeColor: c })}
                                                opacity={vpSettings.downVolumeOpacity}
                                                onOpacityChange={(o) => setVpSettings({ ...vpSettings, downVolumeOpacity: o })}
                                            />
                                        </StyleToggleRow>

                                        <StyleToggleRow label="Value Area Up">
                                            <ColorOpacityControl
                                                color={vpSettings.valueAreaUpColor}
                                                onColorChange={(c) => setVpSettings({ ...vpSettings, valueAreaUpColor: c })}
                                                opacity={vpSettings.valueAreaUpOpacity}
                                                onOpacityChange={(o) => setVpSettings({ ...vpSettings, valueAreaUpOpacity: o })}
                                            />
                                        </StyleToggleRow>

                                        <StyleToggleRow label="Value Area Down">
                                            <ColorOpacityControl
                                                color={vpSettings.valueAreaDownColor}
                                                onColorChange={(c) => setVpSettings({ ...vpSettings, valueAreaDownColor: c })}
                                                opacity={vpSettings.valueAreaDownOpacity}
                                                onOpacityChange={(o) => setVpSettings({ ...vpSettings, valueAreaDownOpacity: o })}
                                            />
                                        </StyleToggleRow>

                                        <StyleToggleRow
                                            label="POC"
                                            checked={vpSettings.showPoc}
                                            onCheckedChange={(v) => setVpSettings({ ...vpSettings, showPoc: v })}
                                        >
                                            <ColorOpacityControl
                                                color={vpSettings.pocColor}
                                                onColorChange={(c) => setVpSettings({ ...vpSettings, pocColor: c })}
                                            />
                                            <LineStyleControls
                                                width={vpSettings.pocWidth}
                                                onWidthChange={(w) => setVpSettings({ ...vpSettings, pocWidth: w })}
                                                style={vpSettings.pocStyle}
                                                onStyleChange={(s) => setVpSettings({ ...vpSettings, pocStyle: s })}
                                            />
                                        </StyleToggleRow>

                                        <div className="flex items-center justify-end gap-4 py-1 text-[10px] text-[var(--text-secondary)]">
                                            <label className="flex items-center gap-1.5 cursor-pointer">
                                                <input
                                                    type="checkbox"
                                                    checked={vpSettings.extendPocLeft}
                                                    onChange={(e) => setVpSettings({ ...vpSettings, extendPocLeft: e.target.checked })}
                                                    className="size-3 accent-[var(--accent)]"
                                                />
                                                <span>Extend POC left</span>
                                            </label>
                                            <label className="flex items-center gap-1.5 cursor-pointer">
                                                <input
                                                    type="checkbox"
                                                    checked={vpSettings.extendPocRight}
                                                    onChange={(e) => setVpSettings({ ...vpSettings, extendPocRight: e.target.checked })}
                                                    className="size-3 accent-[var(--accent)]"
                                                />
                                                <span>Extend POC right</span>
                                            </label>
                                        </div>

                                        <StyleToggleRow
                                            label="VAH"
                                            checked={vpSettings.showVah}
                                            onCheckedChange={(v) => setVpSettings({ ...vpSettings, showVah: v })}
                                        >
                                            <ColorOpacityControl
                                                color={vpSettings.vahColor}
                                                onColorChange={(c) => setVpSettings({ ...vpSettings, vahColor: c })}
                                            />
                                            <LineStyleControls
                                                width={vpSettings.vahWidth}
                                                onWidthChange={(w) => setVpSettings({ ...vpSettings, vahWidth: w })}
                                                style={vpSettings.vahStyle}
                                                onStyleChange={(s) => setVpSettings({ ...vpSettings, vahStyle: s })}
                                            />
                                        </StyleToggleRow>

                                        <StyleToggleRow
                                            label="VAL"
                                            checked={vpSettings.showVal}
                                            onCheckedChange={(v) => setVpSettings({ ...vpSettings, showVal: v })}
                                        >
                                            <ColorOpacityControl
                                                color={vpSettings.valColor}
                                                onColorChange={(c) => setVpSettings({ ...vpSettings, valColor: c })}
                                            />
                                            <LineStyleControls
                                                width={vpSettings.valWidth}
                                                onWidthChange={(w) => setVpSettings({ ...vpSettings, valWidth: w })}
                                                style={vpSettings.valStyle}
                                                onStyleChange={(s) => setVpSettings({ ...vpSettings, valStyle: s })}
                                            />
                                        </StyleToggleRow>

                                        <div className="flex items-center justify-end py-1 text-[10px] text-[var(--text-secondary)]">
                                            <label className="flex items-center gap-1.5 cursor-pointer">
                                                <input
                                                    type="checkbox"
                                                    checked={vpSettings.extendVaRight}
                                                    onChange={(e) => setVpSettings({ ...vpSettings, extendVaRight: e.target.checked })}
                                                    className="size-3 accent-[var(--accent)]"
                                                />
                                                <span>Extend VAH/VAL right</span>
                                            </label>
                                        </div>

                                        <StyleToggleRow
                                            label="Developing POC"
                                            checked={vpSettings.showDevelopingPoc}
                                            onCheckedChange={(v) => setVpSettings({ ...vpSettings, showDevelopingPoc: v })}
                                        >
                                            <ColorOpacityControl
                                                color={vpSettings.developingPocColor}
                                                onColorChange={(c) => setVpSettings({ ...vpSettings, developingPocColor: c })}
                                            />
                                            <LineStyleControls
                                                width={vpSettings.developingPocWidth}
                                                onWidthChange={(w) => setVpSettings({ ...vpSettings, developingPocWidth: w })}
                                            />
                                        </StyleToggleRow>

                                        <StyleToggleRow
                                            label="Developing VA"
                                            checked={vpSettings.showDevelopingVa}
                                            onCheckedChange={(v) => setVpSettings({ ...vpSettings, showDevelopingVa: v })}
                                        >
                                            <ColorOpacityControl
                                                color={vpSettings.developingVaColor}
                                                onColorChange={(c) => setVpSettings({ ...vpSettings, developingVaColor: c })}
                                            />
                                            <LineStyleControls
                                                width={vpSettings.developingVaWidth}
                                                onWidthChange={(w) => setVpSettings({ ...vpSettings, developingVaWidth: w })}
                                            />
                                        </StyleToggleRow>

                                        <StyleToggleRow
                                            label="Value Area Box"
                                            checked={vpSettings.showValueAreaBox}
                                            onCheckedChange={(v) => setVpSettings({ ...vpSettings, showValueAreaBox: v })}
                                        >
                                            <ColorOpacityControl
                                                color={vpSettings.valueAreaBoxColor}
                                                onColorChange={(c) => setVpSettings({ ...vpSettings, valueAreaBoxColor: c })}
                                                opacity={vpSettings.valueAreaBoxOpacity}
                                                onOpacityChange={(o) => setVpSettings({ ...vpSettings, valueAreaBoxOpacity: o })}
                                            />
                                        </StyleToggleRow>

                                        <StyleToggleRow
                                            label="Histogram Box"
                                            checked={vpSettings.showHistogramBox}
                                            onCheckedChange={(v) => setVpSettings({ ...vpSettings, showHistogramBox: v })}
                                        >
                                            <ColorOpacityControl
                                                color={vpSettings.histogramBoxColor}
                                                onColorChange={(c) => setVpSettings({ ...vpSettings, histogramBoxColor: c })}
                                                opacity={vpSettings.histogramBoxOpacity}
                                                onOpacityChange={(o) => setVpSettings({ ...vpSettings, histogramBoxOpacity: o })}
                                            />
                                        </StyleToggleRow>

                                        <StyleToggleRow
                                            label="Labels on Price Scale"
                                            checked={vpSettings.showPriceLabels}
                                            onCheckedChange={(v) => setVpSettings({ ...vpSettings, showPriceLabels: v })}
                                        />
                                    </div>
                                )}

                                {resolvedTab === 'COORDINATES' && (
                                    <CoordinatesRangeSection
                                        testId="vp-coordinates-tab"
                                        title="Fixed Range Coordinates (UTC)"
                                        range={vpRange}
                                        extendLeft={vpSettings.extendLeft}
                                        extendRight={vpSettings.extendRight}
                                        onChangeRange={setVpRange}
                                        onRequestAction={requestVpAction}
                                    />
                                )}

                                {resolvedTab === 'VISIBILITY' && (
                                    <VisibilityTimeframesGrid
                                        visibleTimeframes={vpSettings.visibleTimeframes}
                                        onToggle={(tf, checked) =>
                                            setVpSettings({
                                                ...vpSettings,
                                                visibleTimeframes: { ...vpSettings.visibleTimeframes, [tf]: checked },
                                            })
                                        }
                                    />
                                )}
                            </>
                        )}

                        {activeModal === 'DELTA' && (
                            <>
                                {resolvedTab === 'INPUTS' && (
                                    <div className="space-y-3" data-testid="delta-inputs-tab">
                                        <div className="text-[10px] font-mono uppercase tracking-wider text-[var(--text-muted)]">
                                            Anchoring &amp; Delta Computation
                                        </div>
                                        <label className="flex items-center justify-between gap-2">
                                            <span className="text-[var(--text-secondary)]">Anchor Mode</span>
                                            <select
                                                data-testid="delta-anchor-mode-select"
                                                value={deltaSettings.anchorMode}
                                                onChange={(e) => {
                                                    const nextMode = e.target.value as DeltaAnchorMode;
                                                    if (nextMode === 'INDEPENDENT' && !deltaRange && vpRange) {
                                                        setDeltaRange({ ...vpRange });
                                                    }
                                                    setDeltaSettings({ ...deltaSettings, anchorMode: nextMode });
                                                }}
                                                className="w-52 px-2 py-1 rounded bg-[var(--bg-elevated)] border border-[var(--border-subtle)] text-[11px]"
                                            >
                                                <option value="ATTACHED_OPPOSITE_SIDE">Attached · Opposite Side (Side-by-Side)</option>
                                                <option value="ATTACHED_OPPOSITE_WALL">Attached · Opposite Box Edge</option>
                                                <option value="INDEPENDENT">Independent Range (Own Anchors)</option>
                                            </select>
                                        </label>

                                        {deltaAttached && (
                                            <label className="flex items-center justify-between cursor-pointer">
                                                <span className="text-[var(--text-secondary)]">Sync Row Grid 1:1 with Volume Profile</span>
                                                <input
                                                    data-testid="delta-sync-vp-checkbox"
                                                    type="checkbox"
                                                    checked={deltaSettings.syncRowsWithVp}
                                                    onChange={(e) => setDeltaSettings({ ...deltaSettings, syncRowsWithVp: e.target.checked })}
                                                    className="size-3.5 accent-[var(--accent)]"
                                                />
                                            </label>
                                        )}

                                        <label className="flex items-center justify-between">
                                            <span className="text-[var(--text-secondary)]">Rows Layout</span>
                                            <select
                                                data-testid="delta-rows-layout-select"
                                                disabled={deltaSyncedWithVp}
                                                value={deltaSyncedWithVp ? vpSettings.rowsLayout : deltaSettings.rowsLayout}
                                                onChange={(e) => setDeltaSettings({ ...deltaSettings, rowsLayout: e.target.value as VolumeProfileRowsLayout })}
                                                className="w-44 px-2 py-1 rounded bg-[var(--bg-elevated)] border border-[var(--border-subtle)] disabled:opacity-50"
                                            >
                                                <option value="NUMBER_OF_ROWS">Number of rows</option>
                                                <option value="TICKS_PER_ROW">Ticks per row ($)</option>
                                            </select>
                                        </label>

                                        <div className="space-y-1">
                                            <label className="flex items-center justify-between">
                                                <span className="text-[var(--text-secondary)]">
                                                    {(deltaSyncedWithVp ? vpSettings.rowsLayout : deltaSettings.rowsLayout) === 'TICKS_PER_ROW'
                                                        ? 'Row Size ($ / Tick)'
                                                        : 'Row Size (Rows up to 2000)'}
                                                </span>
                                                <input
                                                    data-testid="delta-row-size-input"
                                                    type="number"
                                                    min={5}
                                                    max={2000}
                                                    value={deltaSyncedWithVp ? vpSettings.rowSize : deltaSettings.rowSize}
                                                    onChange={(e) => {
                                                        const nextRows = Math.max(5, Math.min(2000, Number(e.target.value) || 24));
                                                        if (deltaSyncedWithVp) {
                                                            setDeltaSettings({ ...deltaSettings, syncRowsWithVp: false, rowSize: nextRows });
                                                        } else {
                                                            setDeltaSettings({ ...deltaSettings, rowSize: nextRows });
                                                        }
                                                    }}
                                                    className="w-28 px-2 py-1 rounded bg-[var(--bg-elevated)] border border-[var(--border-subtle)] text-right font-mono"
                                                />
                                            </label>
                                            {(deltaSyncedWithVp ? vpSettings.rowsLayout : deltaSettings.rowsLayout) === 'NUMBER_OF_ROWS' && (
                                                <RowSizePresets
                                                    prefix="delta"
                                                    value={deltaSyncedWithVp ? vpSettings.rowSize : deltaSettings.rowSize}
                                                    onSelect={(rows) => {
                                                        if (deltaSyncedWithVp) {
                                                            setDeltaSettings({ ...deltaSettings, syncRowsWithVp: false, rowSize: rows });
                                                        } else {
                                                            setDeltaSettings({ ...deltaSettings, rowSize: rows });
                                                        }
                                                    }}
                                                />
                                            )}
                                        </div>

                                        <label className="flex items-center justify-between">
                                            <span className="text-[var(--text-secondary)]">Delta Calculation Mode</span>
                                            <select
                                                data-testid="delta-mode-select"
                                                value={deltaSettings.deltaMode}
                                                onChange={(e) => setDeltaSettings({ ...deltaSettings, deltaMode: e.target.value as DeltaMode })}
                                                className="w-44 px-2 py-1 rounded bg-[var(--bg-elevated)] border border-[var(--border-subtle)]"
                                            >
                                                <option value="NET_DELTA">Net Delta (Buy − Sell)</option>
                                                <option value="BID_ASK_SPLIT">Bid / Ask Dominance Split</option>
                                                <option value="DELTA_PCT">Delta % of Row Volume</option>
                                            </select>
                                        </label>

                                        <label className="flex items-center justify-between">
                                            <span className="text-[var(--text-secondary)]">Value Area Volume</span>
                                            <div className="flex items-center gap-1">
                                                <input
                                                    type="number"
                                                    min={10}
                                                    max={99}
                                                    value={deltaSettings.valueAreaPercent}
                                                    onChange={(e) => setDeltaSettings({ ...deltaSettings, valueAreaPercent: Math.max(10, Math.min(99, Number(e.target.value) || 70)) })}
                                                    className="w-24 px-2 py-1 rounded bg-[var(--bg-elevated)] border border-[var(--border-subtle)] text-right font-mono"
                                                />
                                                <span className="font-mono text-[var(--text-muted)]">%</span>
                                            </div>
                                        </label>

                                        <label className="flex items-center justify-between">
                                            <span className="text-[var(--text-secondary)]">Imbalance Threshold</span>
                                            <div className="flex items-center gap-1">
                                                <input
                                                    type="number"
                                                    min={15}
                                                    max={95}
                                                    value={deltaSettings.imbalanceThresholdPct}
                                                    onChange={(e) => setDeltaSettings({ ...deltaSettings, imbalanceThresholdPct: Math.max(15, Math.min(95, Number(e.target.value) || 45)) })}
                                                    className="w-24 px-2 py-1 rounded bg-[var(--bg-elevated)] border border-[var(--border-subtle)] text-right font-mono"
                                                />
                                                <span className="font-mono text-[var(--text-muted)]">%</span>
                                            </div>
                                        </label>

                                        {!deltaAttached && (
                                            <div className="pt-2 border-t border-[var(--border-subtle)] space-y-2">
                                                <label className="flex items-center justify-between cursor-pointer">
                                                    <span className="text-[var(--text-secondary)]">Extend left</span>
                                                    <input
                                                        type="checkbox"
                                                        checked={deltaSettings.extendLeft}
                                                        onChange={(e) => setDeltaSettings({ ...deltaSettings, extendLeft: e.target.checked })}
                                                        className="size-3.5 accent-[var(--accent)]"
                                                    />
                                                </label>
                                                <label className="flex items-center justify-between cursor-pointer">
                                                    <span className="text-[var(--text-secondary)]">Extend right</span>
                                                    <input
                                                        type="checkbox"
                                                        checked={deltaSettings.extendRight}
                                                        onChange={(e) => setDeltaSettings({ ...deltaSettings, extendRight: e.target.checked })}
                                                        className="size-3.5 accent-[var(--accent)]"
                                                    />
                                                </label>
                                            </div>
                                        )}
                                    </div>
                                )}

                                {resolvedTab === 'STYLE' && (
                                    <div className="space-y-1.5" data-testid="delta-style-tab">
                                        <StyleToggleRow
                                            label="Delta Histogram"
                                            checked={deltaSettings.showDeltaHistogram}
                                            onCheckedChange={(v) => setDeltaSettings({ ...deltaSettings, showDeltaHistogram: v })}
                                        >
                                            {deltaSettings.anchorMode === 'INDEPENDENT' ? (
                                                <select
                                                    data-testid="delta-style-placement-select"
                                                    value={deltaSettings.placement}
                                                    onChange={(e) => setDeltaSettings({ ...deltaSettings, placement: e.target.value as VolumeProfilePlacement })}
                                                    className="h-6 rounded border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-1.5 text-[10px]"
                                                >
                                                    <option value="LEFT">Left</option>
                                                    <option value="RIGHT">Right</option>
                                                </select>
                                            ) : (
                                                <span className="rounded border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-1.5 py-0.5 font-mono text-[9px] text-[var(--accent)]">
                                                    {vpSettings.placement === 'LEFT' ? 'Mirrors ← Left Spine' : 'Mirrors → Right Spine'}
                                                </span>
                                            )}
                                            <div className="flex items-center rounded border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-1">
                                                <span className="text-[9px] text-[var(--text-muted)] mr-1">W</span>
                                                <input
                                                    type="number"
                                                    min={10}
                                                    max={100}
                                                    step={5}
                                                    value={deltaSettings.widthPercent}
                                                    onChange={(e) => setDeltaSettings({ ...deltaSettings, widthPercent: Math.max(10, Math.min(100, Number(e.target.value) || 30)) })}
                                                    className="w-10 bg-transparent py-0.5 text-right font-mono text-[10px] outline-none"
                                                />
                                                <span className="text-[9px] text-[var(--text-muted)]">%</span>
                                            </div>
                                        </StyleToggleRow>

                                        <StyleToggleRow label="Values">
                                            <select
                                                value={deltaSettings.valuesMode}
                                                onChange={(e) => setDeltaSettings({ ...deltaSettings, valuesMode: e.target.value as DeltaValuesMode })}
                                                className="h-6 rounded border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-1.5 text-[10px]"
                                            >
                                                <option value="NONE">None</option>
                                                <option value="NET_DELTA">Net Delta</option>
                                                <option value="DELTA_PCT">Delta %</option>
                                                <option value="BUY_SELL">Buy / Sell</option>
                                            </select>
                                            <ColorOpacityControl
                                                color={deltaSettings.valuesColor}
                                                onColorChange={(c) => setDeltaSettings({ ...deltaSettings, valuesColor: c })}
                                            />
                                        </StyleToggleRow>

                                        <StyleToggleRow label="Positive Delta">
                                            <ColorOpacityControl
                                                color={deltaSettings.posDeltaColor}
                                                onColorChange={(c) => setDeltaSettings({ ...deltaSettings, posDeltaColor: c })}
                                                opacity={deltaSettings.posDeltaOpacity}
                                                onOpacityChange={(o) => setDeltaSettings({ ...deltaSettings, posDeltaOpacity: o })}
                                            />
                                        </StyleToggleRow>

                                        <StyleToggleRow label="Negative Delta">
                                            <ColorOpacityControl
                                                color={deltaSettings.negDeltaColor}
                                                onColorChange={(c) => setDeltaSettings({ ...deltaSettings, negDeltaColor: c })}
                                                opacity={deltaSettings.negDeltaOpacity}
                                                onOpacityChange={(o) => setDeltaSettings({ ...deltaSettings, negDeltaOpacity: o })}
                                            />
                                        </StyleToggleRow>

                                        <StyleToggleRow label="VA Positive Delta">
                                            <ColorOpacityControl
                                                color={deltaSettings.vaPosDeltaColor}
                                                onColorChange={(c) => setDeltaSettings({ ...deltaSettings, vaPosDeltaColor: c })}
                                                opacity={deltaSettings.vaPosDeltaOpacity}
                                                onOpacityChange={(o) => setDeltaSettings({ ...deltaSettings, vaPosDeltaOpacity: o })}
                                            />
                                        </StyleToggleRow>

                                        <StyleToggleRow label="VA Negative Delta">
                                            <ColorOpacityControl
                                                color={deltaSettings.vaNegDeltaColor}
                                                onColorChange={(c) => setDeltaSettings({ ...deltaSettings, vaNegDeltaColor: c })}
                                                opacity={deltaSettings.vaNegDeltaOpacity}
                                                onOpacityChange={(o) => setDeltaSettings({ ...deltaSettings, vaNegDeltaOpacity: o })}
                                            />
                                        </StyleToggleRow>

                                        <StyleToggleRow
                                            label="Delta POC (dPOC)"
                                            checked={deltaSettings.showDeltaPoc}
                                            onCheckedChange={(v) => setDeltaSettings({ ...deltaSettings, showDeltaPoc: v })}
                                        >
                                            <ColorOpacityControl
                                                color={deltaSettings.deltaPocColor}
                                                onColorChange={(c) => setDeltaSettings({ ...deltaSettings, deltaPocColor: c })}
                                            />
                                            <LineStyleControls
                                                width={deltaSettings.deltaPocWidth}
                                                onWidthChange={(w) => setDeltaSettings({ ...deltaSettings, deltaPocWidth: w })}
                                                style={deltaSettings.deltaPocStyle}
                                                onStyleChange={(s) => setDeltaSettings({ ...deltaSettings, deltaPocStyle: s })}
                                            />
                                        </StyleToggleRow>

                                        <div className="flex items-center justify-end gap-4 py-1 text-[10px] text-[var(--text-secondary)]">
                                            <label className="flex items-center gap-1.5 cursor-pointer">
                                                <input
                                                    type="checkbox"
                                                    checked={deltaSettings.extendDeltaPocLeft}
                                                    onChange={(e) => setDeltaSettings({ ...deltaSettings, extendDeltaPocLeft: e.target.checked })}
                                                    className="size-3 accent-[var(--accent)]"
                                                />
                                                <span>Extend dPOC left</span>
                                            </label>
                                            <label className="flex items-center gap-1.5 cursor-pointer">
                                                <input
                                                    type="checkbox"
                                                    checked={deltaSettings.extendDeltaPocRight}
                                                    onChange={(e) => setDeltaSettings({ ...deltaSettings, extendDeltaPocRight: e.target.checked })}
                                                    className="size-3 accent-[var(--accent)]"
                                                />
                                                <span>Extend dPOC right</span>
                                            </label>
                                        </div>

                                        <StyleToggleRow
                                            label="Delta Value Area (VAH / VAL)"
                                            checked={deltaSettings.showDeltaVa}
                                            onCheckedChange={(v) => setDeltaSettings({ ...deltaSettings, showDeltaVa: v })}
                                        >
                                            <ColorOpacityControl
                                                color={deltaSettings.deltaVaColor}
                                                onColorChange={(c) => setDeltaSettings({ ...deltaSettings, deltaVaColor: c })}
                                            />
                                            <LineStyleControls
                                                width={deltaSettings.deltaVaWidth}
                                                onWidthChange={(w) => setDeltaSettings({ ...deltaSettings, deltaVaWidth: w })}
                                                style={deltaSettings.deltaVaStyle}
                                                onStyleChange={(s) => setDeltaSettings({ ...deltaSettings, deltaVaStyle: s })}
                                            />
                                        </StyleToggleRow>

                                        <StyleToggleRow
                                            label="Imbalance / Trapped Levels"
                                            checked={deltaSettings.showImbalances}
                                            onCheckedChange={(v) => setDeltaSettings({ ...deltaSettings, showImbalances: v })}
                                        >
                                            <ColorOpacityControl
                                                color={deltaSettings.imbalanceColor}
                                                onColorChange={(c) => setDeltaSettings({ ...deltaSettings, imbalanceColor: c })}
                                            />
                                        </StyleToggleRow>

                                        <StyleToggleRow
                                            label="Zero Spine Axis"
                                            checked={deltaSettings.showZeroSpine}
                                            onCheckedChange={(v) => setDeltaSettings({ ...deltaSettings, showZeroSpine: v })}
                                        >
                                            <ColorOpacityControl
                                                color={deltaSettings.zeroSpineColor}
                                                onColorChange={(c) => setDeltaSettings({ ...deltaSettings, zeroSpineColor: c })}
                                            />
                                            <LineStyleControls
                                                width={deltaSettings.zeroSpineWidth}
                                                onWidthChange={(w) => setDeltaSettings({ ...deltaSettings, zeroSpineWidth: Math.min(3, w) })}
                                            />
                                        </StyleToggleRow>

                                        <StyleToggleRow
                                            label="Range Box Fill"
                                            checked={deltaSettings.showRangeBox}
                                            onCheckedChange={(v) => setDeltaSettings({ ...deltaSettings, showRangeBox: v })}
                                        >
                                            <ColorOpacityControl
                                                color={deltaSettings.rangeBoxColor}
                                                onColorChange={(c) => setDeltaSettings({ ...deltaSettings, rangeBoxColor: c })}
                                                opacity={deltaSettings.rangeBoxOpacity}
                                                onOpacityChange={(o) => setDeltaSettings({ ...deltaSettings, rangeBoxOpacity: o })}
                                            />
                                        </StyleToggleRow>

                                        <StyleToggleRow
                                            label="Labels on Price Scale"
                                            checked={deltaSettings.showPriceLabels}
                                            onCheckedChange={(v) => setDeltaSettings({ ...deltaSettings, showPriceLabels: v })}
                                        />
                                    </div>
                                )}

                                {resolvedTab === 'COORDINATES' && (
                                    deltaAttached ? (
                                        <div className="space-y-3" data-testid="delta-coordinates-tab">
                                            <div className="rounded-lg border border-[var(--accent)]/35 bg-[var(--accent-soft)] p-3 space-y-1.5">
                                                <div className="font-mono text-[10px] font-bold uppercase text-[var(--accent)]">
                                                    Anchored Side-by-Side with Volume Profile
                                                </div>
                                                <p className="text-[11px] text-[var(--text-secondary)]">
                                                    Currently paired directly to the opposite side of Volume Profile ({formatEpochSecToUtcInput(vpRange?.startTime) || '—'} → {formatEpochSecToUtcInput(vpRange?.endTime) || '—'} UTC).
                                                </p>
                                            </div>
                                            <button
                                                type="button"
                                                data-testid="delta-detach-independent-btn"
                                                onClick={() => {
                                                    if (!deltaRange && vpRange) setDeltaRange({ ...vpRange });
                                                    setDeltaSettings({ ...deltaSettings, anchorMode: 'INDEPENDENT' });
                                                }}
                                                className="w-full py-2 rounded-lg border border-[var(--accent)]/60 bg-[var(--bg-elevated)] font-mono text-[11px] font-semibold text-[var(--accent)] hover:bg-[var(--accent-soft)]"
                                            >
                                                Detach to Independent Range Anchors →
                                            </button>
                                        </div>
                                    ) : (
                                        <CoordinatesRangeSection
                                            testId="delta-coordinates-tab"
                                            title="Independent Delta Range Coordinates (UTC)"
                                            range={deltaRange}
                                            extendLeft={deltaSettings.extendLeft}
                                            extendRight={deltaSettings.extendRight}
                                            onChangeRange={setDeltaRange}
                                            onRequestAction={requestDeltaAction}
                                        />
                                    )
                                )}

                                {resolvedTab === 'VISIBILITY' && (
                                    <VisibilityTimeframesGrid
                                        visibleTimeframes={deltaSettings.visibleTimeframes}
                                        onToggle={(tf, checked) =>
                                            setDeltaSettings({
                                                ...deltaSettings,
                                                visibleTimeframes: { ...deltaSettings.visibleTimeframes, [tf]: checked },
                                            })
                                        }
                                    />
                                )}
                            </>
                        )}

                        {activeModal === 'TPO' && (
                            <>
                                {resolvedTab === 'INPUTS' && (
                                    <div className="space-y-3" data-testid="tpo-inputs-tab">
                                        <div className="text-[10px] font-mono uppercase tracking-wider text-[var(--text-muted)]">
                                            TPO Anchoring &amp; Grid
                                        </div>
                                        <label className="flex items-center justify-between">
                                            <span className="text-[var(--text-secondary)]">Anchor Mode</span>
                                            <select
                                                data-testid="tpo-anchor-mode-select"
                                                value={tpoSettings.anchorMode}
                                                onChange={(e) => {
                                                    const nextMode = e.target.value as TpoAnchorMode;
                                                    setTpoSettings({ ...tpoSettings, anchorMode: nextMode });
                                                }}
                                                className="w-48 px-2 py-1 rounded bg-[var(--bg-elevated)] border border-[var(--border-subtle)]"
                                            >
                                                <option value="FIXED_RANGE">Independent Fixed Range</option>
                                                <option value="AUTO_SESSIONS">Auto Daily Sessions</option>
                                            </select>
                                        </label>

                                        <label className="flex items-center justify-between">
                                            <span className="text-[var(--text-secondary)]">Period Length</span>
                                            <select
                                                data-testid="tpo-period-select"
                                                value={tpoSettings.periodMinutes}
                                                onChange={(e) => setTpoSettings({ ...tpoSettings, periodMinutes: Number(e.target.value) as TpoPeriodMinutes })}
                                                className="w-44 px-2 py-1 rounded bg-[var(--bg-elevated)] border border-[var(--border-subtle)]"
                                            >
                                                <option value={15}>15 Minutes</option>
                                                <option value={30}>30 Minutes</option>
                                                <option value={60}>60 Minutes</option>
                                                <option value={240}>4 Hours</option>
                                            </select>
                                        </label>

                                        <label className="flex items-center justify-between">
                                            <span className="text-[var(--text-secondary)]">Rows Layout</span>
                                            <select
                                                data-testid="tpo-rows-layout-select"
                                                value={tpoSettings.rowsLayout}
                                                onChange={(e) => setTpoSettings({ ...tpoSettings, rowsLayout: e.target.value as TpoRowsLayout })}
                                                className="w-44 px-2 py-1 rounded bg-[var(--bg-elevated)] border border-[var(--border-subtle)]"
                                            >
                                                <option value="NUMBER_OF_ROWS">Number of rows</option>
                                                <option value="TICKS_PER_ROW">Ticks per row ($)</option>
                                                <option value="AUTO">Auto Tick Step</option>
                                            </select>
                                        </label>

                                        {tpoSettings.rowsLayout !== 'AUTO' && (
                                            <div className="space-y-1">
                                                <label className="flex items-center justify-between">
                                                    <span className="text-[var(--text-secondary)]">
                                                        {tpoSettings.rowsLayout === 'TICKS_PER_ROW' ? 'Row Size ($ / Tick)' : 'Row Size (Rows up to 2000)'}
                                                    </span>
                                                    <input
                                                        data-testid="tpo-row-size-input"
                                                        type="number"
                                                        min={5}
                                                        max={2000}
                                                        value={tpoSettings.rowSize}
                                                        onChange={(e) => setTpoSettings({ ...tpoSettings, rowSize: Math.max(5, Math.min(2000, Number(e.target.value) || 28)) })}
                                                        className="w-28 px-2 py-1 rounded bg-[var(--bg-elevated)] border border-[var(--border-subtle)] text-right font-mono"
                                                    />
                                                </label>
                                                {tpoSettings.rowsLayout === 'NUMBER_OF_ROWS' && (
                                                    <RowSizePresets
                                                        prefix="tpo"
                                                        value={tpoSettings.rowSize}
                                                        onSelect={(rows) => setTpoSettings({ ...tpoSettings, rowSize: rows })}
                                                    />
                                                )}
                                            </div>
                                        )}

                                        <label className="flex items-center justify-between">
                                            <span className="text-[var(--text-secondary)]">Display Mode</span>
                                            <select
                                                value={tpoSettings.mode}
                                                onChange={(e) => setTpoSettings({ ...tpoSettings, mode: e.target.value as TpoProfileMode })}
                                                className="w-44 px-2 py-1 rounded bg-[var(--bg-elevated)] border border-[var(--border-subtle)]"
                                            >
                                                <option value="SPLIT">Split Letters</option>
                                                <option value="MERGED">Merged Composite</option>
                                            </select>
                                        </label>

                                        <label className="flex items-center justify-between">
                                            <span className="text-[var(--text-secondary)]">Block Style</span>
                                            <select
                                                value={tpoSettings.renderStyle}
                                                onChange={(e) => setTpoSettings({ ...tpoSettings, renderStyle: e.target.value as TpoRenderStyle })}
                                                className="w-44 px-2 py-1 rounded bg-[var(--bg-elevated)] border border-[var(--border-subtle)]"
                                            >
                                                <option value="LETTERS">TPO Letters (A..Z)</option>
                                                <option value="BLOCKS">Solid Blocks</option>
                                            </select>
                                        </label>

                                        <label className="flex items-center justify-between">
                                            <span className="text-[var(--text-secondary)]">Value Area Volume</span>
                                            <div className="flex items-center gap-1">
                                                <input
                                                    type="number"
                                                    min={10}
                                                    max={99}
                                                    value={tpoSettings.valueAreaPercent}
                                                    onChange={(e) => setTpoSettings({ ...tpoSettings, valueAreaPercent: Math.max(10, Math.min(99, Number(e.target.value) || 70)) })}
                                                    className="w-24 px-2 py-1 rounded bg-[var(--bg-elevated)] border border-[var(--border-subtle)] text-right font-mono"
                                                />
                                                <span className="font-mono text-[var(--text-muted)]">%</span>
                                            </div>
                                        </label>

                                        {tpoSettings.anchorMode === 'FIXED_RANGE' && (
                                            <div className="pt-2 border-t border-[var(--border-subtle)] space-y-2">
                                                <label className="flex items-center justify-between cursor-pointer">
                                                    <span className="text-[var(--text-secondary)]">Extend left</span>
                                                    <input
                                                        type="checkbox"
                                                        checked={tpoSettings.extendLeft}
                                                        onChange={(e) => setTpoSettings({ ...tpoSettings, extendLeft: e.target.checked })}
                                                        className="size-3.5 accent-[var(--accent)]"
                                                    />
                                                </label>
                                                <label className="flex items-center justify-between cursor-pointer">
                                                    <span className="text-[var(--text-secondary)]">Extend right</span>
                                                    <input
                                                        type="checkbox"
                                                        checked={tpoSettings.extendRight}
                                                        onChange={(e) => setTpoSettings({ ...tpoSettings, extendRight: e.target.checked })}
                                                        className="size-3.5 accent-[var(--accent)]"
                                                    />
                                                </label>
                                            </div>
                                        )}
                                    </div>
                                )}

                                {resolvedTab === 'STYLE' && (
                                    <div className="space-y-1.5" data-testid="tpo-style-tab">
                                        <StyleToggleRow label="Placement & Width">
                                            <select
                                                data-testid="tpo-style-placement-select"
                                                value={tpoSettings.placement}
                                                onChange={(e) => setTpoSettings({ ...tpoSettings, placement: e.target.value as VolumeProfilePlacement })}
                                                className="h-6 rounded border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-1.5 text-[10px]"
                                            >
                                                <option value="LEFT">Left</option>
                                                <option value="RIGHT">Right</option>
                                            </select>
                                            <div className="flex items-center rounded border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-1">
                                                <span className="text-[9px] text-[var(--text-muted)] mr-1">W</span>
                                                <input
                                                    type="number"
                                                    min={10}
                                                    max={100}
                                                    step={5}
                                                    value={tpoSettings.widthPercent}
                                                    onChange={(e) => setTpoSettings({ ...tpoSettings, widthPercent: Math.max(10, Math.min(100, Number(e.target.value) || 35)) })}
                                                    className="w-10 bg-transparent py-0.5 text-right font-mono text-[10px] outline-none"
                                                />
                                                <span className="text-[9px] text-[var(--text-muted)]">%</span>
                                            </div>
                                        </StyleToggleRow>

                                        <StyleToggleRow label="Value Area TPO Fill">
                                            <ColorOpacityControl
                                                color={tpoSettings.vaColor}
                                                onColorChange={(c) => setTpoSettings({ ...tpoSettings, vaColor: c })}
                                                opacity={tpoSettings.vaOpacity}
                                                onOpacityChange={(o) => setTpoSettings({ ...tpoSettings, vaOpacity: o })}
                                            />
                                        </StyleToggleRow>

                                        <StyleToggleRow label="Outside Value Area Fill">
                                            <ColorOpacityControl
                                                color={tpoSettings.outsideVaColor}
                                                onColorChange={(c) => setTpoSettings({ ...tpoSettings, outsideVaColor: c })}
                                                opacity={tpoSettings.outsideVaOpacity}
                                                onOpacityChange={(o) => setTpoSettings({ ...tpoSettings, outsideVaOpacity: o })}
                                            />
                                        </StyleToggleRow>

                                        <StyleToggleRow
                                            label="TPO POC"
                                            checked={tpoSettings.showPoc}
                                            onCheckedChange={(v) => setTpoSettings({ ...tpoSettings, showPoc: v })}
                                        >
                                            <ColorOpacityControl
                                                color={tpoSettings.pocColor}
                                                onColorChange={(c) => setTpoSettings({ ...tpoSettings, pocColor: c })}
                                            />
                                            <LineStyleControls
                                                width={tpoSettings.pocWidth}
                                                onWidthChange={(w) => setTpoSettings({ ...tpoSettings, pocWidth: w })}
                                                style={tpoSettings.pocStyle}
                                                onStyleChange={(s) => setTpoSettings({ ...tpoSettings, pocStyle: s })}
                                            />
                                        </StyleToggleRow>

                                        <div className="flex items-center justify-end gap-4 py-1 text-[10px] text-[var(--text-secondary)]">
                                            <label className="flex items-center gap-1.5 cursor-pointer">
                                                <input
                                                    type="checkbox"
                                                    checked={tpoSettings.extendPocLeft}
                                                    onChange={(e) => setTpoSettings({ ...tpoSettings, extendPocLeft: e.target.checked })}
                                                    className="size-3 accent-[var(--accent)]"
                                                />
                                                <span>Extend POC left</span>
                                            </label>
                                            <label className="flex items-center gap-1.5 cursor-pointer">
                                                <input
                                                    type="checkbox"
                                                    checked={tpoSettings.extendPocRight}
                                                    onChange={(e) => setTpoSettings({ ...tpoSettings, extendPocRight: e.target.checked })}
                                                    className="size-3 accent-[var(--accent)]"
                                                />
                                                <span>Extend POC right</span>
                                            </label>
                                        </div>

                                        <StyleToggleRow
                                            label="TPO VAH"
                                            checked={tpoSettings.showVah}
                                            onCheckedChange={(v) => setTpoSettings({ ...tpoSettings, showVah: v })}
                                        >
                                            <ColorOpacityControl
                                                color={tpoSettings.vahColor}
                                                onColorChange={(c) => setTpoSettings({ ...tpoSettings, vahColor: c })}
                                            />
                                            <LineStyleControls
                                                width={tpoSettings.vahWidth}
                                                onWidthChange={(w) => setTpoSettings({ ...tpoSettings, vahWidth: w })}
                                                style={tpoSettings.vahStyle}
                                                onStyleChange={(s) => setTpoSettings({ ...tpoSettings, vahStyle: s })}
                                            />
                                        </StyleToggleRow>

                                        <StyleToggleRow
                                            label="TPO VAL"
                                            checked={tpoSettings.showVal}
                                            onCheckedChange={(v) => setTpoSettings({ ...tpoSettings, showVal: v })}
                                        >
                                            <ColorOpacityControl
                                                color={tpoSettings.valColor}
                                                onColorChange={(c) => setTpoSettings({ ...tpoSettings, valColor: c })}
                                            />
                                            <LineStyleControls
                                                width={tpoSettings.valWidth}
                                                onWidthChange={(w) => setTpoSettings({ ...tpoSettings, valWidth: w })}
                                                style={tpoSettings.valStyle}
                                                onStyleChange={(s) => setTpoSettings({ ...tpoSettings, valStyle: s })}
                                            />
                                        </StyleToggleRow>

                                        <div className="flex items-center justify-end py-1 text-[10px] text-[var(--text-secondary)]">
                                            <label className="flex items-center gap-1.5 cursor-pointer">
                                                <input
                                                    type="checkbox"
                                                    checked={tpoSettings.extendVaRight}
                                                    onChange={(e) => setTpoSettings({ ...tpoSettings, extendVaRight: e.target.checked })}
                                                    className="size-3 accent-[var(--accent)]"
                                                />
                                                <span>Extend VAH/VAL right</span>
                                            </label>
                                        </div>

                                        <StyleToggleRow
                                            label="Initial Balance (IB High / Low)"
                                            checked={tpoSettings.showInitialBalance}
                                            onCheckedChange={(v) => setTpoSettings({ ...tpoSettings, showInitialBalance: v })}
                                        >
                                            <ColorOpacityControl
                                                color={tpoSettings.ibColor}
                                                onColorChange={(c) => setTpoSettings({ ...tpoSettings, ibColor: c })}
                                            />
                                            <LineStyleControls
                                                width={tpoSettings.ibWidth}
                                                onWidthChange={(w) => setTpoSettings({ ...tpoSettings, ibWidth: w })}
                                            />
                                        </StyleToggleRow>

                                        <StyleToggleRow
                                            label="Single Prints Highlight"
                                            checked={tpoSettings.showSinglePrints}
                                            onCheckedChange={(v) => setTpoSettings({ ...tpoSettings, showSinglePrints: v })}
                                        >
                                            <ColorOpacityControl
                                                color={tpoSettings.singlePrintColor}
                                                onColorChange={(c) => setTpoSettings({ ...tpoSettings, singlePrintColor: c })}
                                                opacity={tpoSettings.singlePrintOpacity}
                                                onOpacityChange={(o) => setTpoSettings({ ...tpoSettings, singlePrintOpacity: o })}
                                            />
                                        </StyleToggleRow>

                                        <StyleToggleRow
                                            label="Poor High / Poor Low"
                                            checked={tpoSettings.showPoorExtremes}
                                            onCheckedChange={(v) => setTpoSettings({ ...tpoSettings, showPoorExtremes: v })}
                                        >
                                            <ColorOpacityControl
                                                color={tpoSettings.poorHighColor}
                                                onColorChange={(c) => setTpoSettings({ ...tpoSettings, poorHighColor: c })}
                                            />
                                            <ColorOpacityControl
                                                color={tpoSettings.poorLowColor}
                                                onColorChange={(c) => setTpoSettings({ ...tpoSettings, poorLowColor: c })}
                                            />
                                        </StyleToggleRow>

                                        <StyleToggleRow
                                            label="Extend Naked POCs (nPOC)"
                                            checked={tpoSettings.showNakedPocs}
                                            onCheckedChange={(v) => setTpoSettings({ ...tpoSettings, showNakedPocs: v })}
                                        >
                                            <ColorOpacityControl
                                                color={tpoSettings.nakedPocColor}
                                                onColorChange={(c) => setTpoSettings({ ...tpoSettings, nakedPocColor: c })}
                                            />
                                        </StyleToggleRow>

                                        <StyleToggleRow
                                            label="Range Box Fill"
                                            checked={tpoSettings.showHistogramBox}
                                            onCheckedChange={(v) => setTpoSettings({ ...tpoSettings, showHistogramBox: v })}
                                        >
                                            <ColorOpacityControl
                                                color={tpoSettings.histogramBoxColor}
                                                onColorChange={(c) => setTpoSettings({ ...tpoSettings, histogramBoxColor: c })}
                                                opacity={tpoSettings.histogramBoxOpacity}
                                                onOpacityChange={(o) => setTpoSettings({ ...tpoSettings, histogramBoxOpacity: o })}
                                            />
                                        </StyleToggleRow>

                                        <StyleToggleRow
                                            label="Labels on Price Scale"
                                            checked={tpoSettings.showPriceLabels}
                                            onCheckedChange={(v) => setTpoSettings({ ...tpoSettings, showPriceLabels: v })}
                                        />
                                    </div>
                                )}

                                {resolvedTab === 'COORDINATES' && (
                                    tpoSettings.anchorMode === 'AUTO_SESSIONS' ? (
                                        <div className="space-y-3" data-testid="tpo-coordinates-tab">
                                            <div className="rounded-lg border border-[var(--accent)]/35 bg-[var(--accent-soft)] p-3 space-y-1.5">
                                                <div className="font-mono text-[10px] font-bold uppercase text-[var(--accent)]">
                                                    Auto-Anchored to UTC Daily Sessions
                                                </div>
                                                <p className="text-[11px] text-[var(--text-secondary)]">
                                                    Each UTC session attaches directly to its candle start bar on the chart timeline.
                                                </p>
                                            </div>
                                            <button
                                                type="button"
                                                data-testid="tpo-switch-fixed-range-btn"
                                                onClick={() => setTpoSettings({ ...tpoSettings, anchorMode: 'FIXED_RANGE' })}
                                                className="w-full py-2 rounded-lg border border-[var(--accent)]/60 bg-[var(--bg-elevated)] font-mono text-[11px] font-semibold text-[var(--accent)] hover:bg-[var(--accent-soft)]"
                                            >
                                                Switch to Independent Fixed Range Anchors →
                                            </button>
                                        </div>
                                    ) : (
                                        <CoordinatesRangeSection
                                            testId="tpo-coordinates-tab"
                                            title="Independent TPO Range Coordinates (UTC)"
                                            range={tpoRange}
                                            extendLeft={tpoSettings.extendLeft}
                                            extendRight={tpoSettings.extendRight}
                                            onChangeRange={setTpoRange}
                                            onRequestAction={requestTpoAction}
                                        />
                                    )
                                )}

                                {resolvedTab === 'VISIBILITY' && (
                                    <VisibilityTimeframesGrid
                                        visibleTimeframes={tpoSettings.visibleTimeframes}
                                        onToggle={(tf, checked) =>
                                            setTpoSettings({
                                                ...tpoSettings,
                                                visibleTimeframes: { ...tpoSettings.visibleTimeframes, [tf]: checked },
                                            })
                                        }
                                    />
                                )}
                            </>
                        )}

                        {activeModal === 'AVWAP' && (
                            <>
                                {resolvedTab === 'INPUTS' && (
                                    <div className="space-y-3">
                                        <label className="flex items-center justify-between">
                                            <span className="text-[var(--text-secondary)]">Anchor Period</span>
                                            <select
                                                value={avwapSettings.anchorMode}
                                                onChange={(e) => setAvwapSettings({ ...avwapSettings, anchorMode: e.target.value as AvwapAnchorMode })}
                                                className="px-2 py-1 rounded bg-[var(--bg-elevated)] border border-[var(--border-subtle)]"
                                            >
                                                <option value="SESSION_OPEN">Session Open (UTC)</option>
                                                <option value="WEEK_OPEN">Week Open</option>
                                                <option value="SWING_HIGH">Swing High</option>
                                                <option value="SWING_LOW">Swing Low</option>
                                                <option value="MANUAL">Manual Click Anchor</option>
                                            </select>
                                        </label>
                                        <label className="flex items-center justify-between">
                                            <span className="text-[var(--text-secondary)]">Source</span>
                                            <select
                                                value={avwapSettings.priceSource}
                                                onChange={(e) => setAvwapSettings({ ...avwapSettings, priceSource: e.target.value as AvwapPriceSource })}
                                                className="px-2 py-1 rounded bg-[var(--bg-elevated)] border border-[var(--border-subtle)]"
                                            >
                                                <option value="HLC3">HLC3 (Typical)</option>
                                                <option value="CLOSE">Close</option>
                                                <option value="OHLC4">OHLC4</option>
                                                <option value="HL2">HL2</option>
                                                <option value="OPEN">Open</option>
                                            </select>
                                        </label>
                                        <label className="flex justify-between">Show bands<input type="checkbox" checked={avwapSettings.bandsEnabled} onChange={e=>setAvwapSettings({...avwapSettings,bandsEnabled:e.target.checked})}/></label>
                                        {(['band1', 'band2', 'band3'] as const).map((bandKey, idx) => (
                                            <div key={bandKey} className="flex items-center justify-between gap-2 p-2 rounded bg-[var(--bg-elevated)]">
                                                <label className="flex items-center gap-2">
                                                    <input
                                                        type="checkbox"
                                                        checked={avwapSettings[bandKey].enabled}
                                                        onChange={(e) =>
                                                            setAvwapSettings({
                                                                ...avwapSettings, bandsEnabled:e.target.checked||avwapSettings.bandsEnabled,
                                                                [bandKey]: { ...avwapSettings[bandKey], enabled: e.target.checked },
                                                            })
                                                        }
                                                    />
                                                    <span>Band {idx + 1} StdDev</span>
                                                </label>
                                                <input
                                                    type="number"
                                                    step={0.5}
                                                    min={0.5}
                                                    max={5}
                                                    value={avwapSettings[bandKey].multiplier}
                                                    onChange={(e) =>
                                                        setAvwapSettings({
                                                            ...avwapSettings,
                                                            [bandKey]: { ...avwapSettings[bandKey], multiplier: Number(e.target.value) || idx + 1 },
                                                        })
                                                    }
                                                    className="w-20 px-2 py-1 rounded bg-[var(--bg-canvas)] border border-[var(--border-subtle)] text-right font-mono"
                                                />
                                            </div>
                                        ))}
                                    </div>
                                )}
                                {resolvedTab === 'STYLE' && (
                                    <div className="space-y-3">
                                        <label className="flex items-center justify-between">
                                            <span className="text-[var(--text-secondary)]">VWAP Line Color</span>
                                            <input type="color" value={avwapSettings.lineColor} onChange={(e) => setAvwapSettings({ ...avwapSettings, lineColor: e.target.value })} />
                                        </label>
                                        <label className="flex items-center justify-between">
                                            <span className="text-[var(--text-secondary)]">Band 1 Color</span>
                                            <input type="color" value={avwapSettings.band1.color.startsWith('#')?avwapSettings.band1.color:'#73beeb'} onChange={(e) => setAvwapSettings({ ...avwapSettings, band1: { ...avwapSettings.band1, color: e.target.value } })} />
                                        </label>
                                        <label className="flex items-center justify-between">
                                            <span className="text-[var(--text-secondary)]">Band 2 Color</span>
                                            <input type="color" value={avwapSettings.band2.color.startsWith('#')?avwapSettings.band2.color:'#73beeb'} onChange={(e) => setAvwapSettings({ ...avwapSettings, band2: { ...avwapSettings.band2, color: e.target.value } })} />
                                        </label>
                                        <label className="flex items-center justify-between">
                                            <span className="text-[var(--text-secondary)]">Band 3 Color</span>
                                            <input type="color" value={avwapSettings.band3.color.startsWith('#')?avwapSettings.band3.color:'#73beeb'} onChange={(e) => setAvwapSettings({ ...avwapSettings, band3: { ...avwapSettings.band3, color: e.target.value } })} />
                                        </label>
                                    </div>
                                )}
                                {resolvedTab === 'VISIBILITY' && (
                                    <div className="space-y-2.5 text-[var(--text-secondary)]">
                                        <p>Shifted-origin prefix-sum variance guarantees numerical precision at high BTC notional prices ($60K–$150K+).</p>
                                    </div>
                                )}
                            </>
                        )}

                        {activeModal === 'POSITION' && (
                            <div className="space-y-3">
                                <label className="flex items-center justify-between">
                                    <span className="text-[var(--text-secondary)]">Account Equity (USDT)</span>
                                    <input
                                        type="number"
                                        min={100}
                                        value={riskSettings.equityUsd}
                                        onChange={(e) => onRiskSettingsChange({ ...riskSettings, equityUsd: Math.max(100, Number(e.target.value) || 10_000) })}
                                        className="w-28 px-2 py-1 rounded bg-[var(--bg-elevated)] border border-[var(--border-subtle)] text-right font-mono"
                                    />
                                </label>
                                <label className="flex items-center justify-between">
                                    <span className="text-[var(--text-secondary)]">Risk Per Trade ({riskSettings.riskMode === 'percent' ? '%' : 'USDT'})</span>
                                    <input
                                        type="number"
                                        step={0.25}
                                        min={0.1}
                                        value={riskSettings.riskValue}
                                        onChange={(e) => onRiskSettingsChange({ ...riskSettings, riskValue: Math.max(0.1, Number(e.target.value) || 1) })}
                                        className="w-28 px-2 py-1 rounded bg-[var(--bg-elevated)] border border-[var(--border-subtle)] text-right font-mono"
                                    />
                                </label>
                                <label className="flex items-center justify-between">
                                    <span className="text-[var(--text-secondary)]">Max Leverage</span>
                                    <input
                                        type="number"
                                        min={1}
                                        max={50}
                                        value={riskSettings.leverage}
                                        onChange={(e) => onRiskSettingsChange({ ...riskSettings, leverage: Math.max(1, Math.min(50, Number(e.target.value) || 10)) })}
                                        className="w-28 px-2 py-1 rounded bg-[var(--bg-elevated)] border border-[var(--border-subtle)] text-right font-mono"
                                    />
                                </label>
                            </div>
                        )}

                        {activeModal === 'SESSIONS' && resolvedTab === 'INPUTS' && (
                            <div className="space-y-4">
                                <div className="space-y-2 pb-2 border-b border-[var(--border-subtle)]">
                                    <label className="flex items-center justify-between gap-2">
                                        <span className="text-[var(--text-secondary)]">Enable LuxAlgo Sessions</span>
                                        <input
                                            type="checkbox"
                                            checked={luxSessionsSettings.enabled}
                                            onChange={(e) =>
                                                setLuxSessionsSettings({
                                                    ...luxSessionsSettings,
                                                    enabled: e.target.checked,
                                                })
                                            }
                                            className="size-3.5 accent-[var(--accent)]"
                                        />
                                    </label>
                                    <label className="flex items-center justify-between gap-2">
                                        <span className="text-[var(--text-secondary)]">Timezone</span>
                                        <select
                                            data-testid="lux-sessions-timezone-select"
                                            value={luxSessionsSettings.timezone}
                                            onChange={(e) =>
                                                setLuxSessionsSettings({
                                                    ...luxSessionsSettings,
                                                    timezone: e.target.value,
                                                })
                                            }
                                            className="w-52 px-2 py-1 rounded bg-[var(--bg-elevated)] border border-[var(--border-subtle)] text-[var(--text-primary)]"
                                        >
                                            {LUX_TIMEZONE_PRESETS.map((tz) => (
                                                <option key={tz.value} value={tz.value}>
                                                    {tz.label}
                                                </option>
                                            ))}
                                        </select>
                                    </label>
                                    <label className="flex items-center justify-between gap-2">
                                        <span className="text-[var(--text-secondary)]">History Lookback (sessions)</span>
                                        <input
                                            type="number"
                                            min={2}
                                            max={60}
                                            value={luxSessionsSettings.lookbackSessions}
                                            onChange={(e) =>
                                                setLuxSessionsSettings({
                                                    ...luxSessionsSettings,
                                                    lookbackSessions: Math.max(2, Math.min(60, Number(e.target.value) || 12)),
                                                })
                                            }
                                            className="w-24 px-2 py-1 rounded bg-[var(--bg-elevated)] border border-[var(--border-subtle)] text-right font-mono"
                                        />
                                    </label>
                                </div>

                                {([
                                    { key: 'newYork', title: 'Session A · New York' },
                                    { key: 'london', title: 'Session B · London' },
                                    { key: 'tokyo', title: 'Session C · Tokyo' },
                                    { key: 'sydney', title: 'Session D · Sydney' },
                                ] as const).map(({ key, title }) => {
                                    const sess = luxSessionsSettings[key];
                                    const updateSession = (patch: Partial<LuxSessionConfig>) =>
                                        setLuxSessionsSettings({
                                            ...luxSessionsSettings,
                                            [key]: { ...sess, ...patch },
                                        });
                                    return (
                                        <div
                                            key={key}
                                            className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)]/65 p-2.5 space-y-2"
                                        >
                                            <div className="flex items-center justify-between">
                                                <label className="flex items-center gap-2 font-semibold text-[11px] cursor-pointer">
                                                    <input
                                                        type="checkbox"
                                                        checked={sess.enabled}
                                                        onChange={(e) => updateSession({ enabled: e.target.checked })}
                                                        className="size-3.5 accent-[var(--accent)]"
                                                    />
                                                    <span
                                                        className="h-2 w-2 rounded-full"
                                                        style={{ backgroundColor: sess.color }}
                                                    />
                                                    <span>{title}</span>
                                                </label>
                                                <input
                                                    type="color"
                                                    value={sess.color}
                                                    onChange={(e) => updateSession({ color: e.target.value })}
                                                    className="h-5 w-7 rounded border border-[var(--border-subtle)] bg-transparent cursor-pointer"
                                                />
                                            </div>
                                            <div className="grid grid-cols-3 gap-2 text-[11px]">
                                                <label className="flex flex-col gap-0.5">
                                                    <span className="text-[10px] text-[var(--text-muted)]">Label</span>
                                                    <input
                                                        type="text"
                                                        maxLength={20}
                                                        value={sess.label}
                                                        onChange={(e) => updateSession({ label: e.target.value || title })}
                                                        className="px-2 py-1 rounded bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-[var(--text-primary)]"
                                                    />
                                                </label>
                                                <label className="flex flex-col gap-0.5">
                                                    <span className="text-[10px] text-[var(--text-muted)]">Start (HHMM)</span>
                                                    <input
                                                        type="text"
                                                        maxLength={4}
                                                        value={sess.startHHMM}
                                                        onChange={(e) => {
                                                            const digits = e.target.value.replace(/\D/g, '').slice(0, 4);
                                                            updateSession({ startHHMM: digits.padEnd(4, '0') });
                                                        }}
                                                        className="px-2 py-1 rounded bg-[var(--bg-surface)] border border-[var(--border-subtle)] font-mono text-[var(--text-primary)]"
                                                    />
                                                </label>
                                                <label className="flex flex-col gap-0.5">
                                                    <span className="text-[10px] text-[var(--text-muted)]">End (HHMM)</span>
                                                    <input
                                                        type="text"
                                                        maxLength={4}
                                                        value={sess.endHHMM}
                                                        onChange={(e) => {
                                                            const digits = e.target.value.replace(/\D/g, '').slice(0, 4);
                                                            updateSession({ endHHMM: digits.padEnd(4, '0') });
                                                        }}
                                                        className="px-2 py-1 rounded bg-[var(--bg-surface)] border border-[var(--border-subtle)] font-mono text-[var(--text-primary)]"
                                                    />
                                                </label>
                                            </div>
                                            <div className="flex flex-wrap gap-3 pt-1 text-[10.5px] text-[var(--text-secondary)]">
                                                {([
                                                    ['showRange', 'Range Box'],
                                                    ['showTrendline', 'Trendline'],
                                                    ['showMean', '50% Mean'],
                                                    ['showVwap', 'VWAP'],
                                                    ['showLabel', 'Label'],
                                                ] as const).map(([field, label]) => (
                                                    <label key={field} className="inline-flex items-center gap-1 cursor-pointer">
                                                        <input
                                                            type="checkbox"
                                                            checked={sess[field]}
                                                            onChange={(e) => updateSession({ [field]: e.target.checked })}
                                                            className="size-3 accent-[var(--accent)]"
                                                        />
                                                        <span>{label}</span>
                                                    </label>
                                                ))}
                                            </div>
                                        </div>
                                    );
                                })}
                            </div>
                        )}

                        {activeModal === 'SESSIONS' && resolvedTab === 'STYLE' && (
                            <div className="space-y-3">
                                <StyleToggleRow
                                    label="Fill Session Boxes"
                                    checked={luxSessionsSettings.showFill}
                                    onCheckedChange={(showFill) => setLuxSessionsSettings({ ...luxSessionsSettings, showFill })}
                                />
                                <label className="flex items-center justify-between gap-2">
                                    <span className="text-[var(--text-secondary)]">Fill Opacity (%)</span>
                                    <input
                                        type="number"
                                        min={0}
                                        max={50}
                                        value={luxSessionsSettings.fillOpacity}
                                        onChange={(e) =>
                                            setLuxSessionsSettings({
                                                ...luxSessionsSettings,
                                                fillOpacity: Math.max(0, Math.min(50, Number(e.target.value) || 10)),
                                            })
                                        }
                                        className="w-24 px-2 py-1 rounded bg-[var(--bg-elevated)] border border-[var(--border-subtle)] text-right font-mono"
                                    />
                                </label>
                                <StyleToggleRow
                                    label="Box Borders"
                                    checked={luxSessionsSettings.showBorder}
                                    onCheckedChange={(showBorder) => setLuxSessionsSettings({ ...luxSessionsSettings, showBorder })}
                                />
                                <label className="flex items-center justify-between gap-2">
                                    <span className="text-[var(--text-secondary)]">Outline Style</span>
                                    <select
                                        value={luxSessionsSettings.rangeOutlineStyle}
                                        onChange={(e) =>
                                            setLuxSessionsSettings({
                                                ...luxSessionsSettings,
                                                rangeOutlineStyle: e.target.value as LuxOutlineStyle,
                                            })
                                        }
                                        className="w-36 px-2 py-1 rounded bg-[var(--bg-elevated)] border border-[var(--border-subtle)]"
                                    >
                                        <option value="SOLID">Solid</option>
                                        <option value="DASHED">Dashed</option>
                                        <option value="DOTTED">Dotted</option>
                                    </select>
                                </label>
                                <StyleToggleRow
                                    label="Session Start Dividers"
                                    checked={luxSessionsSettings.showSessionDividers}
                                    onCheckedChange={(showSessionDividers) =>
                                        setLuxSessionsSettings({ ...luxSessionsSettings, showSessionDividers })
                                    }
                                />
                                <StyleToggleRow
                                    label="Daily Dividers + Weekdays"
                                    checked={luxSessionsSettings.showDailyDividers}
                                    onCheckedChange={(showDailyDividers) =>
                                        setLuxSessionsSettings({ ...luxSessionsSettings, showDailyDividers })
                                    }
                                />
                                <StyleToggleRow
                                    label="London + NY Overlap Highlight"
                                    checked={luxSessionsSettings.showOverlapHighlight}
                                    onCheckedChange={(showOverlapHighlight) =>
                                        setLuxSessionsSettings({ ...luxSessionsSettings, showOverlapHighlight })
                                    }
                                />
                                <StyleToggleRow
                                    label="Opening Price Reference Line"
                                    checked={luxSessionsSettings.showOpenRangeLine}
                                    onCheckedChange={(showOpenRangeLine) =>
                                        setLuxSessionsSettings({ ...luxSessionsSettings, showOpenRangeLine })
                                    }
                                />
                                <label className="flex items-center justify-between gap-2 pt-1 border-t border-[var(--border-subtle)]">
                                    <span className="text-[var(--text-secondary)]">Dashboard Mode</span>
                                    <select
                                        data-testid="lux-sessions-dashboard-mode"
                                        value={luxSessionsSettings.dashboardMode}
                                        onChange={(e) =>
                                            setLuxSessionsSettings({
                                                ...luxSessionsSettings,
                                                dashboardMode: e.target.value as LuxDashboardMode,
                                            })
                                        }
                                        className="w-36 px-2 py-1 rounded bg-[var(--bg-elevated)] border border-[var(--border-subtle)]"
                                    >
                                        <option value="NONE">Off</option>
                                        <option value="COMPACT">Compact</option>
                                        <option value="ADVANCED">Advanced</option>
                                    </select>
                                </label>
                                <label className="flex items-center justify-between gap-2">
                                    <span className="text-[var(--text-secondary)]">Dashboard Location</span>
                                    <select
                                        value={luxSessionsSettings.dashboardPosition}
                                        onChange={(e) =>
                                            setLuxSessionsSettings({
                                                ...luxSessionsSettings,
                                                dashboardPosition: e.target.value as LuxDashboardPosition,
                                            })
                                        }
                                        className="w-36 px-2 py-1 rounded bg-[var(--bg-elevated)] border border-[var(--border-subtle)]"
                                    >
                                        <option value="BOTTOM_LEFT">Bottom Left</option>
                                        <option value="BOTTOM_RIGHT">Bottom Right</option>
                                        <option value="TOP_LEFT">Top Left</option>
                                        <option value="TOP_RIGHT">Top Right</option>
                                    </select>
                                </label>
                            </div>
                        )}

                        {activeModal === 'SESSIONS' && resolvedTab === 'VISIBILITY' && (
                            <VisibilityTimeframesGrid
                                visibleTimeframes={luxSessionsSettings.visibleTimeframes}
                                onToggle={(tf, checked) =>
                                    setLuxSessionsSettings({
                                        ...luxSessionsSettings,
                                        visibleTimeframes: {
                                            ...luxSessionsSettings.visibleTimeframes,
                                            [tf]: checked,
                                        },
                                    })
                                }
                            />
                        )}
                    </div>

                    {/* Footer */}
                    <div className="flex items-center justify-between px-4 py-3 border-t border-[var(--border-subtle)] bg-[var(--bg-elevated)] rounded-b-xl">
                        <button
                            type="button"
                            onClick={handleReset}
                            className="flex items-center gap-1.5 text-xs text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                        >
                            <RotateCcw className="w-3.5 h-3.5" />
                            Defaults
                        </button>
                        <button
                            type="button"
                            onClick={() => setActiveModal(null)}
                            className="px-4 py-1.5 rounded-lg bg-[var(--accent)] text-white text-xs font-semibold hover:opacity-90"
                        >
                            Ok
                        </button>
                    </div>
                </Dialog.Content>
            </Dialog.Portal>
        </Dialog.Root>
    );
}
