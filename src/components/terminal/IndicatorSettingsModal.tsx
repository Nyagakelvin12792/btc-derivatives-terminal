'use client';

import React, { useState } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import { RotateCcw, X } from 'lucide-react';
import { useUx21Store } from '../../lib/dashboard/store';
import {
    DEFAULT_AVWAP_SETTINGS,
    type AvwapAnchorMode,
    type AvwapPriceSource,
} from '../../lib/indicators/avwap-settings';
import { DEFAULT_TPO_SETTINGS } from '../../lib/indicators/tpo-profile';
import {
    DEFAULT_VOLUME_PROFILE_SETTINGS,
    type VolumeProfileLineStyle,
    type VolumeProfilePlacement,
    type VolumeProfileRowsLayout,
    type VolumeProfileValuesMode,
    type VolumeProfileVolumeMode,
} from '../../lib/indicators/volume-profile-settings';
import { DEFAULT_RISK_SETTINGS, type PositionRiskSettings } from './RiskTerminal';

type SettingsTab = 'INPUTS' | 'STYLE' | 'COORDINATES' | 'VISIBILITY';

export interface IndicatorSettingsModalProps {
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

export default function IndicatorSettingsModal({
    riskSettings,
    onRiskSettingsChange,
}: IndicatorSettingsModalProps) {
    const activeModal = useUx21Store((s) => s.activeSettingsModal);
    const setActiveModal = useUx21Store((s) => s.setActiveSettingsModal);
    const vpSettings = useUx21Store((s) => s.vpSettings);
    const setVpSettings = useUx21Store((s) => s.setVpSettings);
    const vpRange = useUx21Store((s) => s.vpRange);
    const setVpRange = useUx21Store((s) => s.setVpRange);
    const requestVpAction = useUx21Store((s) => s.requestVpAction);
    const tpoSettings = useUx21Store((s) => s.tpoSettings);
    const setTpoSettings = useUx21Store((s) => s.setTpoSettings);
    const avwapSettings = useUx21Store((s) => s.avwapSettings);
    const setAvwapSettings = useUx21Store((s) => s.setAvwapSettings);

    const [activeTab, setActiveTab] = useState<SettingsTab>('INPUTS');

    if (!activeModal) return null;

    const tabs: readonly SettingsTab[] =
        activeModal === 'VP'
            ? ['INPUTS', 'STYLE', 'COORDINATES', 'VISIBILITY']
            : ['INPUTS', 'STYLE', 'VISIBILITY'];

    const resolvedTab: SettingsTab = tabs.includes(activeTab) ? activeTab : 'INPUTS';

    const modalTitle =
        activeModal === 'VP'
            ? 'Fixed Range Volume Profile'
            : activeModal === 'TPO'
              ? 'TPO Market Profile'
              : activeModal === 'AVWAP'
                ? 'Anchored VWAP (1σ / 2σ / 3σ)'
                : 'Position Simulator & Risk';

    const handleReset = () => {
        if (activeModal === 'VP') setVpSettings(DEFAULT_VOLUME_PROFILE_SETTINGS);
        else if (activeModal === 'TPO') setTpoSettings({ ...DEFAULT_TPO_SETTINGS, enabled: true });
        else if (activeModal === 'AVWAP') setAvwapSettings(DEFAULT_AVWAP_SETTINGS);
        else onRiskSettingsChange(DEFAULT_RISK_SETTINGS);
    };

    return (
        <Dialog.Root open={true} onOpenChange={(open) => !open && setActiveModal(null)}>
            <Dialog.Portal>
                <Dialog.Overlay className="fixed inset-0 z-50 bg-black/50 backdrop-blur-[2px]" />
                <Dialog.Content
                    data-testid="indicator-settings-modal"
                    aria-describedby={undefined}
                    className="fixed left-1/2 top-1/2 z-50 w-[94vw] max-w-[460px] -translate-x-1/2 -translate-y-1/2 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-2xl font-sans"
                >
                    {/* Header */}
                    <div className="flex items-center justify-between px-4 py-3 border-b border-[var(--border-subtle)]">
                        <Dialog.Title className="text-[13px] font-semibold tracking-tight">{modalTitle}</Dialog.Title>
                        <button
                            type="button"
                            onClick={() => setActiveModal(null)}
                            className="p-1 rounded hover:bg-[var(--bg-elevated)] text-[var(--text-secondary)]"
                            aria-label="Close indicator settings"
                        >
                            <X className="w-4 h-4" />
                        </button>
                    </div>

                    {/* TradingView Tab Switcher (4 tabs for FRVP, 3 for others) */}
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
                    <div className="p-4 space-y-2.5 text-xs max-h-[62vh] overflow-y-auto">
                        {activeModal === 'VP' && (
                            <>
                                {resolvedTab === 'INPUTS' && (
                                    <div className="space-y-3">
                                        <div className="text-[10px] font-mono uppercase tracking-wider text-[var(--text-muted)]">
                                            Calculation & Range
                                        </div>
                                        <label className="flex items-center justify-between">
                                            <span className="text-[var(--text-secondary)]">Rows Layout</span>
                                            <select
                                                data-testid="vp-rows-layout-select"
                                                value={vpSettings.rowsLayout}
                                                onChange={(e) => setVpSettings({ ...vpSettings, rowsLayout: e.target.value as VolumeProfileRowsLayout })}
                                                className="w-40 px-2 py-1 rounded bg-[var(--bg-elevated)] border border-[var(--border-subtle)]"
                                            >
                                                <option value="NUMBER_OF_ROWS">Number of rows</option>
                                                <option value="TICKS_PER_ROW">Ticks per row ($)</option>
                                            </select>
                                        </label>
                                        <label className="flex items-center justify-between">
                                            <span className="text-[var(--text-secondary)]">
                                                {vpSettings.rowsLayout === 'TICKS_PER_ROW' ? 'Row Size ($ / Tick)' : 'Row Size (Rows)'}
                                            </span>
                                            <input
                                                data-testid="vp-row-size-input"
                                                type="number"
                                                min={5}
                                                max={500}
                                                value={vpSettings.rowSize}
                                                onChange={(e) => setVpSettings({ ...vpSettings, rowSize: Math.max(5, Math.min(500, Number(e.target.value) || 24)) })}
                                                className="w-28 px-2 py-1 rounded bg-[var(--bg-elevated)] border border-[var(--border-subtle)] text-right font-mono"
                                            />
                                        </label>
                                        <label className="flex items-center justify-between">
                                            <span className="text-[var(--text-secondary)]">Volume</span>
                                            <select
                                                data-testid="vp-volume-mode-select"
                                                value={vpSettings.volumeMode}
                                                onChange={(e) => setVpSettings({ ...vpSettings, volumeMode: e.target.value as VolumeProfileVolumeMode })}
                                                className="w-40 px-2 py-1 rounded bg-[var(--bg-elevated)] border border-[var(--border-subtle)]"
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
                                            <label className="flex items-center justify-between cursor-pointer">
                                                <span className="text-[var(--text-secondary)]">Show Right-Rail Delta Profile</span>
                                                <input
                                                    type="checkbox"
                                                    checked={vpSettings.showDeltaProfile}
                                                    onChange={(e) => setVpSettings({ ...vpSettings, showDeltaProfile: e.target.checked })}
                                                    className="size-3.5 accent-[var(--accent)]"
                                                />
                                            </label>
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
                                    <div className="space-y-3" data-testid="vp-coordinates-tab">
                                        <div className="text-[10px] font-mono uppercase tracking-wider text-[var(--text-muted)]">
                                            Fixed Range Coordinates (UTC)
                                        </div>
                                        <label className="flex items-center justify-between gap-2">
                                            <span className="text-[var(--text-secondary)]">Start (#1 bar time)</span>
                                            <input
                                                type="datetime-local"
                                                disabled={vpSettings.extendLeft}
                                                value={formatEpochSecToUtcInput(vpRange?.startTime)}
                                                onChange={(e) => {
                                                    const nextStart = parseUtcInputToEpochSec(e.target.value);
                                                    if (nextStart !== null && vpRange) {
                                                        setVpRange({
                                                            startTime: Math.min(nextStart, vpRange.endTime - 60),
                                                            endTime: vpRange.endTime,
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
                                                disabled={vpSettings.extendRight}
                                                value={formatEpochSecToUtcInput(vpRange?.endTime)}
                                                onChange={(e) => {
                                                    const nextEnd = parseUtcInputToEpochSec(e.target.value);
                                                    if (nextEnd !== null && vpRange) {
                                                        setVpRange({
                                                            startTime: vpRange.startTime,
                                                            endTime: Math.max(nextEnd, vpRange.startTime + 60),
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
                                                        onClick={() => requestVpAction('PRESET', preset)}
                                                        className="py-1.5 rounded border border-[var(--border-subtle)] bg-[var(--bg-elevated)] hover:border-[var(--accent)] font-semibold"
                                                    >
                                                        {preset === 'PREV_SESSION' ? 'PREV' : preset === 'FREE_HOLD' ? 'FREE' : preset}
                                                    </button>
                                                ))}
                                                <button
                                                    type="button"
                                                    onClick={() => requestVpAction('FIT_VISIBLE')}
                                                    className="py-1.5 rounded border border-[var(--accent)]/50 bg-[var(--accent-soft)] text-[var(--accent)] font-semibold"
                                                >
                                                    VISIBLE
                                                </button>
                                            </div>
                                        </div>
                                    </div>
                                )}

                                {resolvedTab === 'VISIBILITY' && (
                                    <div className="grid grid-cols-2 gap-2">
                                        {(['1m', '5m', '15m', '30m', '1h', '4h', '1d'] as const).map((tf) => (
                                            <label key={tf} className="flex items-center justify-between px-2 py-1.5 rounded bg-[var(--bg-elevated)] cursor-pointer">
                                                <span className="font-mono uppercase">{tf}</span>
                                                <input
                                                    type="checkbox"
                                                    checked={vpSettings.visibleTimeframes[tf]}
                                                    onChange={(e) =>
                                                        setVpSettings({
                                                            ...vpSettings,
                                                            visibleTimeframes: { ...vpSettings.visibleTimeframes, [tf]: e.target.checked },
                                                        })
                                                    }
                                                    className="size-3.5 accent-[var(--accent)]"
                                                />
                                            </label>
                                        ))}
                                    </div>
                                )}
                            </>
                        )}

                        {activeModal === 'TPO' && (
                            <>
                                {resolvedTab === 'INPUTS' && (
                                    <div className="space-y-3">
                                        <label className="flex items-center justify-between">
                                            <span className="text-[var(--text-secondary)]">Period Length</span>
                                            <select
                                                value={tpoSettings.periodMinutes}
                                                onChange={(e) => setTpoSettings({ ...tpoSettings, periodMinutes: Number(e.target.value) as 30 | 60 })}
                                                className="px-2 py-1 rounded bg-[var(--bg-elevated)] border border-[var(--border-subtle)]"
                                            >
                                                <option value={30}>30 Minutes</option>
                                                <option value={60}>60 Minutes</option>
                                            </select>
                                        </label>
                                        <label className="flex items-center justify-between">
                                            <span className="text-[var(--text-secondary)]">Display Mode</span>
                                            <select
                                                value={tpoSettings.mode}
                                                onChange={(e) => setTpoSettings({ ...tpoSettings, mode: e.target.value as 'SPLIT' | 'MERGED' })}
                                                className="px-2 py-1 rounded bg-[var(--bg-elevated)] border border-[var(--border-subtle)]"
                                            >
                                                <option value="SPLIT">Split Letters</option>
                                                <option value="MERGED">Merged Composite</option>
                                            </select>
                                        </label>
                                        <label className="flex items-center justify-between">
                                            <span className="text-[var(--text-secondary)]">Block Style</span>
                                            <select
                                                value={tpoSettings.renderStyle}
                                                onChange={(e) => setTpoSettings({ ...tpoSettings, renderStyle: e.target.value as 'LETTERS' | 'BLOCKS' })}
                                                className="px-2 py-1 rounded bg-[var(--bg-elevated)] border border-[var(--border-subtle)]"
                                            >
                                                <option value="LETTERS">TPO Letters (A..Z)</option>
                                                <option value="BLOCKS">Solid Blocks</option>
                                            </select>
                                        </label>
                                        <label className="flex items-center justify-between">
                                            <span className="text-[var(--text-secondary)]">Value Area %</span>
                                            <input
                                                type="number"
                                                min={50}
                                                max={90}
                                                value={tpoSettings.valueAreaPercent}
                                                onChange={(e) => setTpoSettings({ ...tpoSettings, valueAreaPercent: Number(e.target.value) || 70 })}
                                                className="w-20 px-2 py-1 rounded bg-[var(--bg-elevated)] border border-[var(--border-subtle)] text-right font-mono"
                                            />
                                        </label>
                                    </div>
                                )}
                                {resolvedTab === 'STYLE' && (
                                    <div className="space-y-2.5">
                                        <label className="flex items-center justify-between">
                                            <span>Show Initial Balance (IB High / Low)</span>
                                            <input type="checkbox" checked={tpoSettings.showInitialBalance} onChange={(e) => setTpoSettings({ ...tpoSettings, showInitialBalance: e.target.checked })} />
                                        </label>
                                        <label className="flex items-center justify-between">
                                            <span>Highlight Single Prints</span>
                                            <input type="checkbox" checked={tpoSettings.showSinglePrints} onChange={(e) => setTpoSettings({ ...tpoSettings, showSinglePrints: e.target.checked })} />
                                        </label>
                                        <label className="flex items-center justify-between">
                                            <span>Show Poor High / Poor Low</span>
                                            <input type="checkbox" checked={tpoSettings.showPoorExtremes} onChange={(e) => setTpoSettings({ ...tpoSettings, showPoorExtremes: e.target.checked })} />
                                        </label>
                                        <label className="flex items-center justify-between">
                                            <span>Extend Naked POCs (nPOC)</span>
                                            <input type="checkbox" checked={tpoSettings.showNakedPocs} onChange={(e) => setTpoSettings({ ...tpoSettings, showNakedPocs: e.target.checked })} />
                                        </label>
                                    </div>
                                )}
                                {resolvedTab === 'VISIBILITY' && (
                                    <div className="text-[var(--text-secondary)]">
                                        TPO Market Profile renders on intraday timeframes (`1m` through `4h`) synced directly to your chart crosshair.
                                    </div>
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
                                        {(['band1', 'band2', 'band3'] as const).map((bandKey, idx) => (
                                            <div key={bandKey} className="flex items-center justify-between gap-2 p-2 rounded bg-[var(--bg-elevated)]">
                                                <label className="flex items-center gap-2">
                                                    <input
                                                        type="checkbox"
                                                        checked={avwapSettings[bandKey].enabled}
                                                        onChange={(e) =>
                                                            setAvwapSettings({
                                                                ...avwapSettings,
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
                                            <input type="color" value={avwapSettings.band1.color} onChange={(e) => setAvwapSettings({ ...avwapSettings, band1: { ...avwapSettings.band1, color: e.target.value } })} />
                                        </label>
                                        <label className="flex items-center justify-between">
                                            <span className="text-[var(--text-secondary)]">Band 2 Color</span>
                                            <input type="color" value={avwapSettings.band2.color} onChange={(e) => setAvwapSettings({ ...avwapSettings, band2: { ...avwapSettings.band2, color: e.target.value } })} />
                                        </label>
                                        <label className="flex items-center justify-between">
                                            <span className="text-[var(--text-secondary)]">Band 3 Color</span>
                                            <input type="color" value={avwapSettings.band3.color} onChange={(e) => setAvwapSettings({ ...avwapSettings, band3: { ...avwapSettings.band3, color: e.target.value } })} />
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
