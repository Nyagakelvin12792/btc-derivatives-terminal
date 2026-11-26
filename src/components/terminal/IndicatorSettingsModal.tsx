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
import { DEFAULT_VOLUME_PROFILE_SETTINGS } from '../../lib/indicators/volume-profile-settings';
import { DEFAULT_RISK_SETTINGS, type PositionRiskSettings } from './RiskTerminal';

type SettingsTab = 'INPUTS' | 'STYLE' | 'VISIBILITY';

export interface IndicatorSettingsModalProps {
    riskSettings: PositionRiskSettings;
    onRiskSettingsChange: (next: PositionRiskSettings) => void;
}

export default function IndicatorSettingsModal({
    riskSettings,
    onRiskSettingsChange,
}: IndicatorSettingsModalProps) {
    const activeModal = useUx21Store((s) => s.activeSettingsModal);
    const setActiveModal = useUx21Store((s) => s.setActiveSettingsModal);
    const vpSettings = useUx21Store((s) => s.vpSettings);
    const setVpSettings = useUx21Store((s) => s.setVpSettings);
    const tpoSettings = useUx21Store((s) => s.tpoSettings);
    const setTpoSettings = useUx21Store((s) => s.setTpoSettings);
    const avwapSettings = useUx21Store((s) => s.avwapSettings);
    const setAvwapSettings = useUx21Store((s) => s.setAvwapSettings);

    const [activeTab, setActiveTab] = useState<SettingsTab>('INPUTS');

    if (!activeModal) return null;

    const modalTitle =
        activeModal === 'VP'
            ? 'Volume & Delta Profile'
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
                <Dialog.Content className="fixed left-1/2 top-1/2 z-50 w-[94vw] max-w-md -translate-x-1/2 -translate-y-1/2 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-2xl font-sans">
                    {/* Header */}
                    <div className="flex items-center justify-between px-4 py-3 border-b border-[var(--border-subtle)]">
                        <Dialog.Title className="text-sm font-semibold">{modalTitle}</Dialog.Title>
                        <button
                            type="button"
                            onClick={() => setActiveModal(null)}
                            className="p-1 rounded hover:bg-[var(--bg-elevated)] text-[var(--text-secondary)]"
                            aria-label="Close indicator settings"
                        >
                            <X className="w-4 h-4" />
                        </button>
                    </div>

                    {/* TradingView 3-Tab Switcher */}
                    <div className="flex gap-5 px-4 pt-2 border-b border-[var(--border-subtle)] text-xs font-medium">
                        {(['INPUTS', 'STYLE', 'VISIBILITY'] as const).map((tab) => (
                            <button
                                key={tab}
                                type="button"
                                onClick={() => setActiveTab(tab)}
                                className={`pb-2 border-b-2 transition-colors capitalize ${
                                    activeTab === tab
                                        ? 'border-[var(--accent)] text-[var(--text-primary)]'
                                        : 'border-transparent text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                                }`}
                            >
                                {tab.toLowerCase()}
                            </button>
                        ))}
                    </div>

                    {/* Body */}
                    <div className="p-4 space-y-3 text-xs max-h-[60vh] overflow-y-auto">
                        {activeModal === 'VP' && (
                            <>
                                {activeTab === 'INPUTS' && (
                                    <div className="space-y-3">
                                        <label className="flex items-center justify-between">
                                            <span className="text-[var(--text-secondary)]">Rows Layout</span>
                                            <select
                                                value={vpSettings.rowsLayout}
                                                onChange={(e) => setVpSettings({ ...vpSettings, rowsLayout: e.target.value as 'NUMBER_OF_ROWS' | 'TICKS_PER_ROW' })}
                                                className="px-2 py-1 rounded bg-[var(--bg-elevated)] border border-[var(--border-subtle)]"
                                            >
                                                <option value="NUMBER_OF_ROWS">Number of Rows</option>
                                                <option value="TICKS_PER_ROW">Ticks per Row</option>
                                            </select>
                                        </label>
                                        <label className="flex items-center justify-between">
                                            <span className="text-[var(--text-secondary)]">Row Size</span>
                                            <input
                                                type="number"
                                                min={12}
                                                max={240}
                                                value={vpSettings.rowSize}
                                                onChange={(e) => setVpSettings({ ...vpSettings, rowSize: Math.max(12, Math.min(240, Number(e.target.value) || 24)) })}
                                                className="w-24 px-2 py-1 rounded bg-[var(--bg-elevated)] border border-[var(--border-subtle)] text-right font-mono"
                                            />
                                        </label>
                                        <label className="flex items-center justify-between">
                                            <span className="text-[var(--text-secondary)]">Volume Mode</span>
                                            <select
                                                value={vpSettings.volumeMode}
                                                onChange={(e) => setVpSettings({ ...vpSettings, volumeMode: e.target.value as 'TOTAL' | 'UP_DOWN' | 'DELTA' })}
                                                className="px-2 py-1 rounded bg-[var(--bg-elevated)] border border-[var(--border-subtle)]"
                                            >
                                                <option value="UP_DOWN">Up / Down</option>
                                                <option value="TOTAL">Total</option>
                                                <option value="DELTA">Net Delta</option>
                                            </select>
                                        </label>
                                        <label className="flex items-center justify-between">
                                            <span className="text-[var(--text-secondary)]">Value Area Volume %</span>
                                            <input
                                                type="number"
                                                min={10}
                                                max={99}
                                                value={vpSettings.valueAreaPercent}
                                                onChange={(e) => setVpSettings({ ...vpSettings, valueAreaPercent: Math.max(10, Math.min(99, Number(e.target.value) || 70)) })}
                                                className="w-24 px-2 py-1 rounded bg-[var(--bg-elevated)] border border-[var(--border-subtle)] text-right font-mono"
                                            />
                                        </label>
                                        <label className="flex items-center justify-between">
                                            <span>Show Paired Delta Profile</span>
                                            <input
                                                type="checkbox"
                                                checked={vpSettings.showDeltaProfile}
                                                onChange={(e) => setVpSettings({ ...vpSettings, showDeltaProfile: e.target.checked })}
                                            />
                                        </label>
                                    </div>
                                )}
                                {activeTab === 'STYLE' && (
                                    <div className="space-y-3">
                                        <label className="flex items-center justify-between">
                                            <span className="text-[var(--text-secondary)]">Up Volume Color</span>
                                            <input type="color" value={vpSettings.upVolumeColor} onChange={(e) => setVpSettings({ ...vpSettings, upVolumeColor: e.target.value })} />
                                        </label>
                                        <label className="flex items-center justify-between">
                                            <span className="text-[var(--text-secondary)]">Down Volume Color</span>
                                            <input type="color" value={vpSettings.downVolumeColor} onChange={(e) => setVpSettings({ ...vpSettings, downVolumeColor: e.target.value })} />
                                        </label>
                                        <label className="flex items-center justify-between">
                                            <span className="text-[var(--text-secondary)]">POC Color</span>
                                            <input type="color" value={vpSettings.pocColor} onChange={(e) => setVpSettings({ ...vpSettings, pocColor: e.target.value })} />
                                        </label>
                                        <label className="flex items-center justify-between">
                                            <span className="text-[var(--text-secondary)]">Value Area Opacity ({vpSettings.valueAreaOpacity}%)</span>
                                            <input type="range" min={10} max={100} value={vpSettings.valueAreaOpacity} onChange={(e) => setVpSettings({ ...vpSettings, valueAreaOpacity: Number(e.target.value) })} />
                                        </label>
                                        <label className="flex items-center justify-between">
                                            <span>Extend POC Right</span>
                                            <input type="checkbox" checked={vpSettings.extendPocRight} onChange={(e) => setVpSettings({ ...vpSettings, extendPocRight: e.target.checked })} />
                                        </label>
                                    </div>
                                )}
                                {activeTab === 'VISIBILITY' && (
                                    <div className="grid grid-cols-2 gap-2">
                                        {(['1m', '5m', '15m', '30m', '1h', '4h', '1d'] as const).map((tf) => (
                                            <label key={tf} className="flex items-center justify-between px-2 py-1.5 rounded bg-[var(--bg-elevated)]">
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
                                                />
                                            </label>
                                        ))}
                                    </div>
                                )}
                            </>
                        )}

                        {activeModal === 'TPO' && (
                            <>
                                {activeTab === 'INPUTS' && (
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
                                {activeTab === 'STYLE' && (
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
                                {activeTab === 'VISIBILITY' && (
                                    <div className="text-[var(--text-secondary)]">
                                        TPO Market Profile renders on intraday timeframes (`1m` through `4h`) synced directly to your chart crosshair.
                                    </div>
                                )}
                            </>
                        )}

                        {activeModal === 'AVWAP' && (
                            <>
                                {activeTab === 'INPUTS' && (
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
                                {activeTab === 'STYLE' && (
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
                                {activeTab === 'VISIBILITY' && (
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
