'use client';

import React, { useMemo } from 'react';
import Sidebar from '@/components/dashboard/Sidebar';
import TopTickerBar from '@/components/dashboard/TopTickerBar';
import KeyLevelProfile from '@/components/dashboard/KeyLevelProfile';
import DealerBehaviorLegend from '@/components/dashboard/DealerBehaviorLegend';
import FooterBar from '@/components/dashboard/FooterBar';
import {
    DashboardOverviewView,
    GexAnalysisView,
    VannaAnalysisView,
    CharmAnalysisView,
    OpenInterestView,
    PlannedModuleView,
} from '@/components/dashboard/Workspaces';
import { useShallow } from 'zustand/react/shallow';
import { useTerminalStore, useUx21Store } from '@/lib/dashboard/store';
import { useTerrainQuery } from '@/lib/dashboard/queries';
import { createCanonicalDashboardData, extractKeyLevelProfileFromContractV2 } from '@/lib/dashboard/adapters';
import type { DealerEnvironmentSummaryData } from '@/lib/dashboard/types';
import type { TerrainDataContractV2 } from '@/lib/terrain/types';
import { AlertTriangle } from 'lucide-react';
import MarketTerminal from '@/components/terminal/MarketTerminal';


export default function TerminalPage() {
    const {
        activeWorkspace,
        setActiveWorkspace,
        dataMode,
        setDataMode,
        selectedStrike,
        dteFilter,
        selectedExpiryFilter,
        setSelectedStrike,
    } = useTerminalStore(
        useShallow((s) => ({
            activeWorkspace: s.activeWorkspace,
            setActiveWorkspace: s.setActiveWorkspace,
            dataMode: s.dataMode,
            setDataMode: s.setDataMode,
            selectedStrike: s.selectedStrike,
            dteFilter: s.dteFilter,
            selectedExpiryFilter: s.selectedExpiryFilter,
            setSelectedStrike: s.setSelectedStrike,
        })),
    );

    // Query live or demo terrain data using TanStack Query
    const { data: queryData, isError } = useTerrainQuery(dataMode, dteFilter, selectedExpiryFilter);

    // Fallback data when loading or in demo mode
    const fallbackDemoData = useMemo(() => createCanonicalDashboardData('DEMO') as unknown as TerrainDataContractV2, []);
    const data: TerrainDataContractV2 = queryData || fallbackDemoData;

    const currentStrike = selectedStrike || data.spotPrice || 68000;
    const currentProfile = useMemo(() => {
        return extractKeyLevelProfileFromContractV2(data, currentStrike);
    }, [data, currentStrike]);

    // Adapt summary data for legacy header components if needed
    const summaryData = useMemo<DealerEnvironmentSummaryData>(() => {
        return {
            ...data.summary,
            spotPrice: data.spotPrice || 68000,
            spot24hChange: 1243.5,
            spot24hChangePct: 1.86,
            openInterestUsd: null,
            openInterestBtc: data.summary.totalOpenInterest,
            openInterestChangePct: 2.7,
            iv30d: 54.2,
            iv30dChange: 0.8,
            skew25d: 7.6,
            skew25dChange: 0.3,
            fundingRate: 0.0102,
            fundingPeriod: '8h',
            utcTime: new Date().toISOString().replace('T', ' ').substring(0, 19),
            netGex: data.summary.netGex,
            netVanna: data.summary.totalVannaExposure,
            netCharm: data.summary.totalCharmExposure,
            gammaFlip: data.keyLevels?.gammaFlip?.strike ?? data.summary.gammaFlip ?? 0,
            callWall: data.keyLevels?.callWall?.strike || data.summary.topPositiveGexStrike || 72000,
            putWall: data.keyLevels?.putWall?.strike || data.summary.topNegativeGexStrike || 62000,
            maxPain: data.keyLevels?.primaryMaxPain?.strike || data.summary.maxPainStrike || 68500,
            totalOiUsd: null,
            totalOiBtc: data.summary.totalOpenInterest,
            dealerRegime: data.summary.netGex >= 0 ? 'LONG_GAMMA' : 'SHORT_GAMMA',
            regimeTitle: data.summary.netGex >= 0 ? 'LONG GAMMA' : 'SHORT GAMMA',
            regimeSubtitle: data.summary.netGex >= 0 ? 'stabilizing / mean reverting' : 'accelerating / trending',
            regimeDescription: data.summary.netGex >= 0
                ? 'Dealers are long gamma. Market tends to stabilize around spot. Pullbacks may be bought, rips may fade.'
                : 'Dealers are short gamma. Hedging flows align with price breakouts, accelerating trend volatility.',
            regimeScore: data.summary.netGex >= 0 ? 78 : 22,
            dataMode: data.dataMode,
            assumptionModel: data.assumptionModel,
            sourceStatus: data.dataMode === 'DEMO' ? 'DEMO CANONICAL MODEL' : 'LIVE DERIBIT FEED',
        };
    }, [data]);

    // Restore old saved map workspaces into the terminal's Call Walls tab.
    React.useEffect(() => {
        if (activeWorkspace === 'CALL WALLS') {
            useUx21Store.getState().setTopWorkspace('CALL_WALLS');
            setActiveWorkspace('MARKET STRUCTURE');
        }
    }, [activeWorkspace, setActiveWorkspace]);

    if (activeWorkspace === 'MARKET STRUCTURE' || activeWorkspace === 'CALL WALLS') {
        return <MarketTerminal data={data} isError={isError} />;
    }

    return (
        <div className="min-h-dvh bg-[#05080f] text-zinc-100 flex flex-row font-sans selection:bg-cyan-500 selection:text-black overflow-x-hidden">
            {/* Left Navigation Sidebar */}
            <Sidebar
                activeTab={activeWorkspace}
                onSelectTab={(tab) => {
                    if (tab === 'MARKET STRUCTURE') useUx21Store.getState().setTopWorkspace('CHART');
                    setActiveWorkspace(tab);
                }}
            />

            {/* Main Terminal Workspace */}
            <div className="flex-1 flex flex-col h-dvh overflow-y-auto overflow-x-hidden">
                {/* Top Ticker Metric Bar */}
                <TopTickerBar
                    summary={summaryData}
                    onToggleDataMode={(mode) => setDataMode(mode)}
                />

                {/* Dynamic Content Viewport */}
                <main className="flex-1 p-3 space-y-3 max-w-[1920px] w-full mx-auto">
                    {/* Status Alert for DEGRADED or Error */}
                    {isError && dataMode === 'LIVE' && (
                        <div className="p-2.5 rounded-lg bg-rose-950/60 border border-rose-500/50 flex items-center justify-between text-xs font-mono text-rose-300">
                            <div className="flex items-center gap-2">
                                <AlertTriangle className="w-4 h-4 text-rose-400" />
                                <span>LIVE FEED OFFLINE: Unable to reach Deribit API. Showing canonical demo model.</span>
                            </div>
                            <button
                                onClick={() => setDataMode('DEMO')}
                                className="px-2 py-0.5 rounded bg-rose-900 text-white font-bold"
                            >
                                SWITCH TO DEMO
                            </button>
                        </div>
                    )}

                    {/* View 2: DASHBOARD Overview */}
                    {activeWorkspace === 'DASHBOARD' && (
                        <div className="space-y-3">
                            <DashboardOverviewView
                                data={data}
                                selectedStrike={selectedStrike}
                                onSelectStrike={setSelectedStrike}
                            />
                            <KeyLevelProfile profile={currentProfile} />
                            <DealerBehaviorLegend />
                        </div>
                    )}

                    {/* View 3: GEX ANALYSIS (ECharts) */}
                    {activeWorkspace === 'GEX ANALYSIS' && (
                        <div className="space-y-3">
                            <GexAnalysisView
                                data={data}
                                selectedStrike={selectedStrike}
                                onSelectStrike={setSelectedStrike}
                            />
                            <KeyLevelProfile profile={currentProfile} />
                            <DealerBehaviorLegend />
                        </div>
                    )}

                    {/* View 4: VANNA (ECharts) */}
                    {activeWorkspace === 'VANNA' && (
                        <div className="space-y-3">
                            <VannaAnalysisView
                                data={data}
                                selectedStrike={selectedStrike}
                                onSelectStrike={setSelectedStrike}
                            />
                            <KeyLevelProfile profile={currentProfile} />
                            <DealerBehaviorLegend />
                        </div>
                    )}

                    {/* View 5: CHARM (ECharts) */}
                    {activeWorkspace === 'CHARM' && (
                        <div className="space-y-3">
                            <CharmAnalysisView
                                data={data}
                                selectedStrike={selectedStrike}
                                onSelectStrike={setSelectedStrike}
                            />
                            <KeyLevelProfile profile={currentProfile} />
                            <DealerBehaviorLegend />
                        </div>
                    )}

                    {/* View 6: OPEN INTEREST (ECharts) */}
                    {activeWorkspace === 'OPEN INTEREST' && (
                        <div className="space-y-3">
                            <OpenInterestView
                                data={data}
                                selectedStrike={selectedStrike}
                                onSelectStrike={setSelectedStrike}
                            />
                            <KeyLevelProfile profile={currentProfile} />
                            <DealerBehaviorLegend />
                        </div>
                    )}

                    {/* View 7: Planned Modules */}
                    {['ALERTS', 'WATCHLIST', 'SCREENER', 'REPORTS', 'SETTINGS'].includes(activeWorkspace) && (
                        <PlannedModuleView moduleName={activeWorkspace} />
                    )}
                </main>

                {/* Footer Bar */}
                <FooterBar autoRefreshSecs={3} />
            </div>
        </div>
    );
}
