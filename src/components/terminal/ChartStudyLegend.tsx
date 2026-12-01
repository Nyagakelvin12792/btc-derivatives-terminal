'use client';

import React from 'react';
import { ChevronDown, ChevronRight, Eye, EyeOff, Maximize2, Settings2 } from 'lucide-react';
import { useTerminalStore, useUx21Store } from '../../lib/dashboard/store';

export interface ChartStudyLegendProps {
  theme: 'dark' | 'light';
  vpSummary: string;
  deltaSummary: string;
  tpoSummary: string;
  sessionsSummary: string;
  amtSummary: string;
  ivWallsSummary: string;
  aoiSummary: string;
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
      className={`group flex items-center justify-between gap-2 px-2 py-1 text-[10.5px] transition-colors hover:bg-[var(--bg-hover)]/75 ${
        visible ? 'text-[var(--text-primary)]' : 'text-[var(--text-muted)] opacity-65'
      }`}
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
        <span className="truncate font-mono text-[9.5px] text-[var(--text-secondary)]">
          {summary}
        </span>
      </div>

      <div className="flex shrink-0 items-center gap-0.5">
        {extraButton}
        {onFit && visible && (
          <button
            type="button"
            onClick={onFit}
            title={`Fit ${label} to visible chart`}
            className="rounded p-1 text-[var(--text-muted)] opacity-75 hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)] hover:opacity-100 cursor-pointer"
          >
            <Maximize2 className="h-2.5 w-2.5" />
          </button>
        )}
        <button
          type="button"
          onClick={onToggleVisible}
          title={visible ? `Hide ${label}` : `Show ${label}`}
          className="rounded p-1 text-[var(--text-secondary)] hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)] cursor-pointer"
        >
          {visible ? <Eye className="h-3 w-3" /> : <EyeOff className="h-3 w-3" />}
        </button>
        {onOpenSettings && (
          <button
            type="button"
            data-testid={settingsTestId}
            onClick={onOpenSettings}
            title={`${label} settings`}
            className="rounded p-1 text-[var(--text-secondary)] hover:bg-[var(--bg-elevated)] hover:text-[var(--accent)] cursor-pointer"
          >
            <Settings2 className="h-3 w-3" />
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
  amtSummary,
  ivWallsSummary,
  aoiSummary,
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

  if (ivWallsOnlyMode) return null;

  const vpVisible = chartLayers.volumeProfile && vpSettings.showVolumeProfile;
  const activeCount = [
    vpVisible,
    showDeltaProfile,
    showTpoProfile,
    luxSessionsSettings.enabled,
    amtDeltaSettings.enabled,
    showHistoricalIvWalls,
    showAoiSignals,
    chartLayers.avwap,
  ].filter(Boolean).length;

  const cycleAmtScope = () => {
    const order = ['LIVE', 'DAILY', 'WEEKLY'] as const;
    const idx = order.indexOf(amtDeltaSettings.scope);
    const nextScope = order[(idx + 1) % order.length];
    setAmtDeltaSettings({ ...amtDeltaSettings, enabled: true, scope: nextScope });
  };

  return (
    <div
      data-testid="chart-study-legend"
      className="pointer-events-auto absolute left-3 top-[34px] z-20 flex flex-col gap-1 select-none"
    >
      <div className="flex items-center gap-1">
        <button
          type="button"
          data-testid="study-legend-toggle"
          onClick={toggleStudyLegendCollapsed}
          className="inline-flex items-center gap-1.5 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)]/85 px-2 py-0.5 text-[10.5px] font-medium text-[var(--text-primary)] shadow-sm backdrop-blur-md transition hover:border-[var(--border-strong)] cursor-pointer"
        >
          {studyLegendCollapsed ? (
            <ChevronRight className="h-3 w-3 text-[var(--text-muted)]" />
          ) : (
            <ChevronDown className="h-3 w-3 text-[var(--text-muted)]" />
          )}
          <span className="h-1.5 w-1.5 rounded-full bg-[var(--bull)]" />
          <span>Studies</span>
          <span className="rounded bg-[var(--bg-elevated)] px-1 font-mono text-[9.5px] text-[var(--text-secondary)]">
            {activeCount}/8
          </span>
        </button>
      </div>

      {!studyLegendCollapsed && (
        <div
          data-testid="chart-study-legend-panel"
          className="w-[264px] overflow-hidden rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)]/88 shadow-lg backdrop-blur-md divide-y divide-[var(--border-subtle)]/60"
        >
          <StudyLegendRow
            rowTestId="legend-row-vp"
            dotColor={vpSettings.pocColor}
            secondaryDotColor={vpSettings.upVolumeColor}
            label="FRVP"
            summary={vpSummary}
            visible={vpVisible}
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
            summary={sessionsSummary}
            visible={luxSessionsSettings.enabled}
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
                className="rounded border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-1 py-0.5 font-mono text-[9px] font-semibold text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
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
            rowTestId="legend-row-iv-walls"
            dotColor="#F43F5E"
            secondaryDotColor="#10B981"
            label="IV Walls"
            summary={ivWallsSummary}
            visible={showHistoricalIvWalls}
            onToggleVisible={() => setShowHistoricalIvWalls(!showHistoricalIvWalls)}
          />

          <StudyLegendRow
            rowTestId="legend-row-aoi-flow"
            dotColor="#06B6D4"
            secondaryDotColor="#A855F7"
            label="AOI Flow"
            summary={aoiSummary}
            visible={showAoiSignals}
            onToggleVisible={() => setShowAoiSignals(!showAoiSignals)}
          />

          <StudyLegendRow
            rowTestId="legend-row-avwap"
            dotColor="#38BDF8"
            label="AVWAP"
            summary={chartLayers.avwap ? '±1σ / ±2σ' : 'Off'}
            visible={chartLayers.avwap}
            onToggleVisible={() => toggleChartLayer('avwap')}
            onOpenSettings={() => setActiveSettingsModal('AVWAP')}
            settingsTestId="avwap-quick-settings-trigger"
          />
        </div>
      )}
    </div>
  );
}

export default ChartStudyLegend;
