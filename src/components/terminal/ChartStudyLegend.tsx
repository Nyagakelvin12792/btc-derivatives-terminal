'use client';

import React, { useState } from 'react';
import { ChevronDown, ChevronRight, Eye, EyeOff, Layers, Maximize2, Settings2 } from 'lucide-react';
import { useTerminalStore, useUx21Store } from '../../lib/dashboard/store';

export interface ExtraAvwapLegendItem {
  id: string;
  name: string;
  visible: boolean;
  color: string;
  summary: string;
  onToggleVisible: () => void;
  onOpenSettings?: () => void;
  onRemove?: () => void;
}

export interface ChartStudyLegendProps {
  theme: 'dark' | 'light';
  vpSummary: string;
  deltaSummary: string;
  tpoSummary: string;
  sessionsSummary: string;
  priorLevelsSummary?: string;
  amtSummary: string;
  optionsWallsSummary?: string;
  ivWallsSummary: string;
  aoiSummary: string;
  extraAvwapItems?: ExtraAvwapLegendItem[];
  onRequestVpFit?: () => void;
  onRequestDeltaFit?: () => void;
  onRequestTpoFit?: () => void;
}

interface LegendRowProps {
  dotColor: string;
  secondaryDotColor?: string;
  label: string;
  summary: string;
  visible: boolean;
  selected?: boolean;
  onSelectRow?: () => void;
  onToggleVisible: () => void;
  onOpenSettings?: () => void;
  settingsTestId?: string;
  onFit?: () => void;
  extraButton?: React.ReactNode;
  rowTestId: string;
}

function StudyLegendRow({
  dotColor,
  secondaryDotColor,
  label,
  summary,
  visible,
  selected = false,
  onSelectRow,
  onToggleVisible,
  onOpenSettings,
  settingsTestId,
  onFit,
  extraButton,
  rowTestId,
}: LegendRowProps) {
  return (
    <div
      data-testid={rowTestId}
      data-selected={selected ? 'true' : 'false'}
      onClick={onSelectRow}
      className={`group flex items-center justify-between gap-2 px-2.5 py-1.5 text-[12px] transition-colors hover:bg-[var(--bg-hover)]/75 ${
        selected ? 'bg-[var(--bg-hover)]/65' : ''
      } ${visible ? 'text-[var(--text-primary)]' : 'text-[var(--text-muted)]'}`}
    >
      <div className="flex min-w-0 items-center gap-1.5">
        <span className="flex shrink-0 items-center gap-0.5">
          <span
            className="h-2 w-2 rounded-full"
            style={{ backgroundColor: dotColor }}
          />
          {secondaryDotColor && (
            <span
              className="h-2 w-2 rounded-full"
              style={{ backgroundColor: secondaryDotColor }}
            />
          )}
        </span>
        <span className="truncate font-medium">{label}</span>
        <span className="truncate font-mono text-[11px] tabular-nums text-[var(--text-secondary)]">
          {summary}
        </span>
      </div>

      <div
        data-testid={`${rowTestId}-actions`}
        onClick={(e) => e.stopPropagation()}
        className={`flex shrink-0 items-center gap-0.5 transition-opacity duration-150 ${
          selected
            ? 'opacity-100 pointer-events-auto'
            : 'opacity-0 pointer-events-none sm:pointer-events-auto group-hover:opacity-100 group-focus-within:opacity-100 group-hover:pointer-events-auto group-focus-within:pointer-events-auto'
        }`}
      >
        {extraButton}
        {onFit && visible && (
          <button
            type="button"
            onClick={onFit}
            title={`Fit ${label} to visible chart`}
            aria-label={`Fit ${label} to visible chart`}
            className="rounded p-1 text-[var(--text-muted)] hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)] hover:opacity-100 cursor-pointer"
          >
            <Maximize2 className="h-3 w-3" />
          </button>
        )}
        <button
          type="button"
          onClick={onToggleVisible}
          title={visible ? `Hide ${label}` : `Show ${label}`}
          aria-label={visible ? `Hide ${label}` : `Show ${label}`}
          className="rounded p-1 text-[var(--text-secondary)] hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)] cursor-pointer"
        >
          {visible ? <Eye className="h-3.5 w-3.5" /> : <EyeOff className="h-3.5 w-3.5" />}
        </button>
        {onOpenSettings && (
          <button
            type="button"
            data-testid={settingsTestId}
            onClick={onOpenSettings}
            title={`${label} settings`}
            aria-label={`${label} settings`}
            className="rounded p-1 text-[var(--text-secondary)] hover:bg-[var(--bg-elevated)] hover:text-[var(--accent)] cursor-pointer"
          >
            <Settings2 className="h-3.5 w-3.5" />
          </button>
        )}
      </div>
    </div>
  );
}

/**
 * TradingView-style collapsible top-left Study Legend (UX22).
 * Cleanly tucks away FRVP, Delta, TPO, LuxAlgo Sessions, AMT Delta Tape, IV Walls, and AVWAP
 * toggles & settings gears so nothing permanently floats over the candles.
 */
export function ChartStudyLegend({
  vpSummary,
  deltaSummary,
  tpoSummary,
  sessionsSummary,
  priorLevelsSummary,
  amtSummary,
  optionsWallsSummary = 'Unavailable',
  ivWallsSummary,
  aoiSummary,
  extraAvwapItems = [],
  onRequestVpFit,
  onRequestDeltaFit,
  onRequestTpoFit,
}: ChartStudyLegendProps) {
  const {
    ivWallsOnlyMode,
    studyLegendCollapsed,
    toggleStudyLegendCollapsed,
    vpSettings,
    setVpSettings,
    showDeltaProfile,
    setShowDeltaProfile,
    showTpoProfile,
    setShowTpoProfile,
    luxSessionsSettings,
    setLuxSessionsSettings,
    amtDeltaSettings,
    setAmtDeltaSettings,
    showHistoricalIvWalls,
    setShowHistoricalIvWalls,
    showAoiSignals,
    setShowAoiSignals,
    setActiveSettingsModal,
  } = useUx21Store();
  const chartLayers = useTerminalStore((s) => s.chartLayers);
  const toggleChartLayer = useTerminalStore((s) => s.toggleChartLayer);
  const [selectedRowId, setSelectedRowId] = useState<string | null>(null);

  if (ivWallsOnlyMode) return null;

  const vpVisible = chartLayers.volumeProfile && vpSettings.showVolumeProfile;
  const activeCount =
    [
      vpVisible,
      showDeltaProfile,
      showTpoProfile,
      luxSessionsSettings.enabled,
      amtDeltaSettings.enabled,
      Boolean(chartLayers.walls),
      showHistoricalIvWalls,
      showAoiSignals,
      chartLayers.avwap,
    ].filter(Boolean).length + extraAvwapItems.filter((item) => item.visible).length;
  const totalCount = 9 + extraAvwapItems.length;
  const toggleRowSelection = (rowId: string) =>
    setSelectedRowId((prev) => (prev === rowId ? null : rowId));

  const cycleAmtScope = () => {
    const order = ['LIVE', 'DAILY', 'WEEKLY'] as const;
    const idx = order.indexOf(amtDeltaSettings.scope);
    const nextScope = order[(idx + 1) % order.length];
    setAmtDeltaSettings({ ...amtDeltaSettings, enabled: true, scope: nextScope });
  };

  return (
    <div
      data-testid="chart-study-legend"
      className="pointer-events-auto absolute left-3 top-2 z-20 flex flex-col gap-1 select-none"
    >
      <div className="flex items-center gap-1">
        <button
          type="button"
          data-testid="study-legend-toggle"
          aria-expanded={!studyLegendCollapsed}
          aria-controls="chart-study-legend-panel"
          onClick={toggleStudyLegendCollapsed}
          className="inline-flex h-7 items-center gap-1.5 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)]/90 px-2.5 text-[12px] font-medium text-[var(--text-primary)] shadow-sm backdrop-blur-md transition hover:border-[var(--border-strong)] cursor-pointer"
        >
          <Layers className="h-3.5 w-3.5 text-[var(--accent)]" />
          <span>Studies</span>
          <span
            data-testid="study-legend-active-count"
            className="rounded bg-[var(--bg-elevated)] px-1.5 py-0.5 font-mono text-[11px] tabular-nums text-[var(--text-secondary)]"
          >
            {activeCount}/{totalCount}
          </span>
          {studyLegendCollapsed ? (
            <ChevronRight className="h-3.5 w-3.5 text-[var(--text-muted)]" />
          ) : (
            <ChevronDown className="h-3.5 w-3.5 text-[var(--text-muted)]" />
          )}
        </button>
      </div>

      {!studyLegendCollapsed && (
        <div
          id="chart-study-legend-panel"
          data-testid="chart-study-legend-panel"
          className="max-h-[min(65vh,420px)] w-[292px] overflow-y-auto rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)]/92 shadow-lg backdrop-blur-md divide-y divide-[var(--border-subtle)]/60"
        >
          <StudyLegendRow
            rowTestId="legend-row-vp"
            dotColor={vpSettings.pocColor}
            secondaryDotColor={vpSettings.upVolumeColor}
            label="FRVP"
            summary={vpSummary}
            visible={vpVisible}
            selected={selectedRowId === 'legend-row-vp'}
            onSelectRow={() => toggleRowSelection('legend-row-vp')}
            onToggleVisible={() => {
              if (!chartLayers.volumeProfile) {
                toggleChartLayer('volumeProfile');
                if (!vpSettings.showVolumeProfile) {
                  setVpSettings({ ...vpSettings, showVolumeProfile: true });
                }
              } else {
                setVpSettings({
                  ...vpSettings,
                  showVolumeProfile: !vpSettings.showVolumeProfile,
                });
              }
            }}
            onFit={onRequestVpFit}
            onOpenSettings={() => setActiveSettingsModal('VP')}
            settingsTestId="vp-quick-settings-trigger"
          />

          <StudyLegendRow
            rowTestId="legend-row-delta"
            dotColor="#10B981"
            secondaryDotColor="#F43F5E"
            label="Delta"
            summary={deltaSummary}
            visible={showDeltaProfile}
            selected={selectedRowId === 'legend-row-delta'}
            onSelectRow={() => toggleRowSelection('legend-row-delta')}
            onToggleVisible={() => setShowDeltaProfile(!showDeltaProfile)}
            onFit={onRequestDeltaFit}
            onOpenSettings={() => setActiveSettingsModal('DELTA')}
            settingsTestId="delta-quick-settings-trigger"
          />

          <StudyLegendRow
            rowTestId="legend-row-tpo"
            dotColor="#06B6D4"
            secondaryDotColor="#F59E0B"
            label="TPO"
            summary={tpoSummary}
            visible={showTpoProfile}
            selected={selectedRowId === 'legend-row-tpo'}
            onSelectRow={() => toggleRowSelection('legend-row-tpo')}
            onToggleVisible={() => setShowTpoProfile(!showTpoProfile)}
            onFit={onRequestTpoFit}
            onOpenSettings={() => setActiveSettingsModal('TPO')}
            settingsTestId="tpo-quick-settings-trigger"
          />

          <StudyLegendRow
            rowTestId="legend-row-sessions"
            dotColor={luxSessionsSettings.newYork.color}
            secondaryDotColor={luxSessionsSettings.london.color}
            label="Sessions"
            summary={priorLevelsSummary ? `${sessionsSummary} · ${priorLevelsSummary}` : sessionsSummary}
            visible={luxSessionsSettings.enabled}
            selected={selectedRowId === 'legend-row-sessions'}
            onSelectRow={() => toggleRowSelection('legend-row-sessions')}
            onToggleVisible={() =>
              setLuxSessionsSettings({
                ...luxSessionsSettings,
                enabled: !luxSessionsSettings.enabled,
              })
            }
            onOpenSettings={() => setActiveSettingsModal('SESSIONS')}
            settingsTestId="sessions-quick-settings-trigger"
          />

          <StudyLegendRow
            rowTestId="legend-row-amt"
            dotColor="#22C55E"
            secondaryDotColor="#F59E0B"
            label="AMT Tape"
            summary={amtSummary}
            visible={amtDeltaSettings.enabled}
            selected={selectedRowId === 'legend-row-amt'}
            onSelectRow={() => toggleRowSelection('legend-row-amt')}
            onToggleVisible={() =>
              setAmtDeltaSettings({
                ...amtDeltaSettings,
                enabled: !amtDeltaSettings.enabled,
              })
            }
            extraButton={
              <button
                type="button"
                data-testid="amt-legend-scope-cycle"
                onClick={cycleAmtScope}
                title="Cycle LIVE / DAILY / WEEKLY scope"
                className="rounded border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-1.5 py-0.5 font-mono text-[10px] font-semibold text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
              >
                {amtDeltaSettings.scope === 'DAILY'
                  ? 'DAY'
                  : amtDeltaSettings.scope === 'WEEKLY'
                    ? 'WK'
                    : 'LIVE'}
              </button>
            }
          />

          <StudyLegendRow
            rowTestId="legend-row-options-walls"
            dotColor="#2FD8AF"
            secondaryDotColor="#F05C73"
            label="Options Walls"
            summary={optionsWallsSummary}
            visible={Boolean(chartLayers.walls)}
            selected={selectedRowId === 'legend-row-options-walls'}
            onSelectRow={() => toggleRowSelection('legend-row-options-walls')}
            onToggleVisible={() => toggleChartLayer('walls')}
          />

          <StudyLegendRow
            rowTestId="legend-row-iv-walls"
            dotColor="#F43F5E"
            secondaryDotColor="#10B981"
            label="IV Expected Move"
            summary={ivWallsSummary}
            visible={showHistoricalIvWalls}
            selected={selectedRowId === 'legend-row-iv-walls'}
            onSelectRow={() => toggleRowSelection('legend-row-iv-walls')}
            onToggleVisible={() => setShowHistoricalIvWalls(!showHistoricalIvWalls)}
          />

          <StudyLegendRow
            rowTestId="legend-row-aoi-flow"
            dotColor="#06B6D4"
            secondaryDotColor="#A855F7"
            label="AOI Flow"
            summary={aoiSummary}
            visible={showAoiSignals}
            selected={selectedRowId === 'legend-row-aoi-flow'}
            onSelectRow={() => toggleRowSelection('legend-row-aoi-flow')}
            onToggleVisible={() => setShowAoiSignals(!showAoiSignals)}
          />

          <StudyLegendRow
            rowTestId="legend-row-avwap"
            dotColor="#38BDF8"
            label="AVWAP"
            summary={chartLayers.avwap ? '±1σ / ±2σ' : 'Off'}
            visible={chartLayers.avwap}
            selected={selectedRowId === 'legend-row-avwap'}
            onSelectRow={() => toggleRowSelection('legend-row-avwap')}
            onToggleVisible={() => toggleChartLayer('avwap')}
            onOpenSettings={() => setActiveSettingsModal('AVWAP')}
            settingsTestId="avwap-quick-settings-trigger"
          />

          {extraAvwapItems.map((item) => {
            const rowId = `legend-row-extra-avwap-${item.id}`;
            return (
              <StudyLegendRow
                key={item.id}
                rowTestId={rowId}
                dotColor={item.color}
                label={item.name}
                summary={item.summary}
                visible={item.visible}
                selected={selectedRowId === rowId}
                onSelectRow={() => toggleRowSelection(rowId)}
                onToggleVisible={item.onToggleVisible}
                extraButton={item.onRemove && <button type="button" title={'Remove '+item.name}
                  onClick={item.onRemove} className="px-1 text-sm hover:text-red-400">×</button>}
                onOpenSettings={item.onOpenSettings}
                settingsTestId={`${rowId}-settings-trigger`}
              />
            );
          })}
        </div>
      )}
    </div>
  );
}

export default ChartStudyLegend;
