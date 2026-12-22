# Release D.1 — Baseline Workspace Audit (`D1-workspace.md`)

**Branch**: `agent/gemini-d1-workspace`
**Baseline Commit**: `49c85ee8d77f30d097fea7c772992e9bd9e40e29`
**Task**: `D1.01` — Baseline Workspace Capture, Control/Shortcut/Storage Inventory & Defect Reproduction
**Browser Captured**: Microsoft Edge (`msedge` channel via Playwright)
**Metrics Artifact**: [`docs/ai-coordination/d1-baseline-metrics.json`](./d1-baseline-metrics.json)

---

## 1. Existing Controls, Keyboard Shortcuts, Chart Layers & Persistence Inventory

### 1.1 Header & Top Chart Toolbar (`CalmMarketTerminal.tsx`)
- **Top Header Bar (`h-12`)**:
  - Left: Brand mark (`BTCUSDT`), Market Venue toggle (`Perp` / `Spot`), Spot price + 24h change `%`.
  - Center: `NewYorkClock`, `LayoutFile` (`Layout` import/export modal).
  - Right: Workspace & Panels switcher popover (`Chart Terminal`, `Options & 3D Surface`, `Macro SVAF`, `Prop Simulator Journal`, `JEV Assistant`, `Risk Calculator`, `Strategy Tester`, `Candle & Feed Diagnostics`, `Market Mechanics & Playbook Tips`, `IV Walls Focus Mode`, `Feed Mode`), `OptionsLab` trigger, `WorkspaceAccount` trigger, `Sim Trade` ticket toggle, `Theme` toggle (`dark`/`light`), Command Palette (`Ctrl/Cmd + K`).
- **Sub-Toolbar (`[data-testid="chart-upper-toolbar"]`, `h-9`)**:
  - Timeframes: `1m`, `5m`, `15m`, `1H`, `4H`, `1D`.
  - `Indicators` popover (`FRVP`, `Delta Profile`, `TPO Market Profile`, `LuxAlgo Trading Sessions`, `Anchored VWAP`, `Position Simulator & Risk` — each with gear icon + visibility checkbox, plus `AMT Right-Scale Live Delta Strip`, `Historical IV Walls + DVOL Overlay`, `AOI Flow Signals`).
  - `Layers` popover (`Primary walls`, `Secondary walls`, `Gamma regime`, `Gamma Flip`, `Max Pain`, `Anchored VWAP`, `Countdown to bar close`, `Fit Scale to Candles Only`).
  - `Replay` toggle (`ReplayControlBar`), `ExpiryCountdownControl` (`0D/1D/2D/3D/7D/14D/30D/ALL`).

### 1.2 Left Vertical Drawing Rail (`[data-testid="drawing-tools-rail"]`)
- **12 Drawing Tools**: `Cursor`, `Trend line`, `Horizontal line`, `Horizontal ray`, `Vertical line`, `Parallel channel`, `Price & date range`, `Rectangle`, `Fibonacci retracement`, `Long position`, `Short position`, `Text note`.
- **Rail Action Buttons**: `Keep drawing mode` (`Pin`), `Anchored VWAP Shortcut` (`Anchor`), `Set profile range` (FRVP fit), `Hide/Restore chart tools` (`Eye`/`EyeOff`), `Trading` bottom drawer toggle (`Briefcase`).

### 1.3 Floating Chart Canvas Overlays (`MarketStructureChart.tsx`, `ChartStudyLegend.tsx`, `FlowResearch.tsx`, `LiquidityHeatmapOverlay.tsx`)
- **OHLC Strip**: `div.absolute.left-3.top-2` inside chart canvas showing `O H L C` (+ optional `IV Walls` summary).
- **Studies Legend**: `ChartStudyLegend` (`div.absolute.left-3.top-[34px]`), expanded by default (`studyLegendCollapsed: false`), `264×258px`, listing `FRVP`, `Delta`, `TPO`, `Sessions`, `AMT Tape`, `IV Walls`, `AOI Flow`, `AVWAP`.
- **Gamma Regime Captions**: `div.pointer-events-none.absolute.inset-0` with `MODEL · POSITIVE GAMMA` at `left-3 top-[74px]` and `MODEL · NEGATIVE GAMMA` / `NEGATIVE GAMMA · LOCAL PIN` at `bottom-8 left-3`.
- **Bottom-Left Floating Buttons**:
  - `Objects` (`<details><summary>Objects</summary>` at `bottom-9 left-2`).
  - `Net Drift ▾` (`button` at `bottom-9 left-24`).
  - `Order flow` (`button[data-flow-research]` at `bottom-9 left-[202px]`, opening a `w-[min(430px,96%)]` overlay at `left-2 top-2` inside the canvas).
- **Top-Right Liquidity Badge**: `LIQUIDITY {LIVE|BUFFERING|...} · N FR · %` at `right-16 top-10` inside `LiquidityHeatmapOverlay.tsx`.
- **Right-Edge Price Banners**: Unresolved fixed CSS banners for `CALL GEX`, `PUT GEX`, `Secondary walls`, `Max Pain` alongside canvas-rendered `FRVP POC/VAH/VAL`, `PDH/PDL/PWH/PWL`, and `GAMMA FLIP`.
- **Right Quick Dock**: Collapsible `DecisionDock` (`Options`, `Decision`, `Risk`, `Data`) on desktop; mobile inspector sheet on `<768px`.

### 1.4 Keyboard Shortcuts
| Shortcut | Scope | Action |
| :--- | :--- | :--- |
| `Ctrl+K` / `Cmd+K` | Global (`CalmMarketTerminal.tsx:740`) | Toggle Command Palette |
| `Esc` | Global / Chart (`CalmMarketTerminal.tsx:745`, `MarketStructureChart.tsx:2300,4333`) | Cancel active drawing tool / anchor pick / clear selection |
| `R` | Global outside inputs (`CalmMarketTerminal.tsx:753`) | Toggle Risk Calculator drawer |
| `Delete` / `Backspace` | Chart (`MarketStructureChart.tsx:4342`) | Delete selected drawing |
| `Ctrl+D` / `Cmd+D` | Chart (`MarketStructureChart.tsx:4349,4835`) | Duplicate selected drawing or extra study |
| `Ctrl+Z` / `Cmd+Z` | Chart (`MarketStructureChart.tsx:4363,4836`) | Undo drawing edit or study edit |
| `Ctrl+Y` / `Cmd+Shift+Z` | Chart (`MarketStructureChart.tsx:4374`) | Redo drawing edit |
| Arrow keys (`+ Shift`) | Chart (`MarketStructureChart.tsx:4386`) | Nudge selected drawing |
| `Shift`-drag | Chart drawings (`Objects` label) | Lock drawing axis |

### 1.5 Default Chart Layers & Persisted LocalStorage Keys
- **`btc-terminal-ui-v1`** (`useTerminalStore`): `activeWorkspace`, `workspaceMode`, `dataMode` (`LIVE`), `timeframe` (`1H`), `marketVenue` (`BINANCE_PERP`), `studyPaneOpen`, `activeOrderFlowStudy`, `dteFilter`, `chartLayers` (`walls: true`, `secondaryWalls: false`, `gammaRegime: true`, `gammaFlip: true`, `maxPain: false`, `liquidityHeatmap: false` when `NEXT_PUBLIC_UX16_CALM_WORKSPACE !== 'false'`, `volumeProfile: true`, `avwap: true`, `footprint: false`, `sessions: true`).
- **`btc-terminal-ux21-v1`** (`useUx21Store`): `theme` (`dark`), `topWorkspace` (`CHART`), `studyLegendCollapsed` (`false`), `vpSettings`/`deltaSettings`/`tpoSettings`/`avwapSettings`/`luxSessionsSettings`/`amtDeltaSettings`, `tradingDrawerOpen/Tab/Height`, `sidePaneWidths`, `showBarCloseCountdown`, `chartToolsHidden`.
- **Additional Storage Keys**: `btc-terminal-drawings-v1`, `btc-extra-anchors-v1`, `btc-terminal-chart-scale-v1`, `btc-terminal-prop-simulator-v1`, `btc-terminal-layout-snapshot`, `btc-template-b1:*`, `btc-style-b1:*`, `btc-wall-alerts`, `btc-drift-days`.

---

## 2. Reproduced Baseline Defects & Multi-Viewport Matrix

All 16 viewport × theme screenshots (`0` runtime `pageerror`s) are archived in `docs/ai-coordination/screenshots/d1-baseline/`:

| Theme | Viewport | `scrollOverflowX` | Measured UI Bounding-Box Collisions (`d1-baseline-metrics.json`) | Visual Inspection Findings | Screenshot |
| :--- | :--- | :--- | :--- | :--- | :--- |
| Dark | `1920x1080` | `0` | `studyLegend <-> gammaPos`, `gammaNeg <-> objectsSummary`, `gammaNeg <-> netDriftBtn` | `MODEL · POSITIVE GAMMA` overlaps expanded `Studies 4/8`; `MODEL · NEGATIVE GAMMA` sits directly behind `Objects` / `Net Drift ▾`; `Lux Sessions` overlaps plot buttons | [`dark-1920x1080.png`](./screenshots/d1-baseline/dark-1920x1080.png) |
| Dark | `1600x900` | `0` | `studyLegend <-> gammaPos`, `gammaNeg <-> objectsSummary`, `gammaNeg <-> netDriftBtn` | Same gamma + study legend + bottom-left cluster collisions | [`dark-1600x900.png`](./screenshots/d1-baseline/dark-1600x900.png) |
| Dark | `1440x900` | `0` | `studyLegend <-> gammaPos`, `gammaNeg <-> objectsSummary`, `gammaNeg <-> netDriftBtn` | Plus `dark-1440x900-collisions.png` reproduces Order Flow drawer eclipsing upper-left candles & Studies, and right-scale `CALL GEX` / `PUT GEX` / `PWH` / `FRVP VAH` / `PDL` label pileups | [`dark-1440x900.png`](./screenshots/d1-baseline/dark-1440x900.png) / [`dark-1440x900-collisions.png`](./screenshots/d1-baseline/dark-1440x900-collisions.png) |
| Dark | `1366x768` | `0` | `studyLegend <-> gammaPos`, `gammaNeg <-> objectsSummary`, `gammaNeg <-> netDriftBtn` | Expanded `Studies 4/8` consumes ~34% of vertical chart height | [`dark-1366x768.png`](./screenshots/d1-baseline/dark-1366x768.png) |
| Dark | `1280x720` | `0` | `studyLegend <-> gammaPos`, `gammaNeg <-> objectsSummary`, `gammaNeg <-> netDriftBtn` | Reduced plot headroom due to top OHLC + expanded Studies + bottom Lux/floating pills | [`dark-1280x720.png`](./screenshots/d1-baseline/dark-1280x720.png) |
| Dark | `1024x768` | `0` | `studyLegend <-> gammaPos`, `gammaNeg <-> objectsSummary`, `gammaNeg <-> netDriftBtn` | Dense bottom-left crowding between `Lux Sessions` and floating buttons | [`dark-1024x768.png`](./screenshots/d1-baseline/dark-1024x768.png) |
| Dark | `768x1024` | `0` | `studyLegend <-> gammaPos`, `gammaNeg <-> objectsSummary`, `gammaNeg <-> netDriftBtn` | Narrow tablet canvas crowded by `264px`-wide Studies + Order Flow overlays | [`dark-768x1024.png`](./screenshots/d1-baseline/dark-768x1024.png) |
| Dark | `390x844` | `0` | `studyLegend <-> gammaPos`, `studyLegend <-> liquidityBadge`, `gammaNeg <-> objectsSummary`, `gammaNeg <-> netDriftBtn` | **Severe**: header `NY` clock + `Perp/Spot` + `Layout` visually overlap in header; `Order flow` overlaps right `»` toggle; `LIQUIDITY` overlaps `Studies`; footer text wraps | [`dark-390x844.png`](./screenshots/d1-baseline/dark-390x844.png) |
| Light | `1920x1080` | `0` | `studyLegend <-> gammaPos`, `gammaNeg <-> objectsSummary`, `gammaNeg <-> netDriftBtn` | Same collisions + faint light-mode badge contrast (`LIQUIDITY BUFFERING` yellow on white) | [`light-1920x1080.png`](./screenshots/d1-baseline/light-1920x1080.png) |
| Light | `1600x900` | `0` | `studyLegend <-> gammaPos`, `gammaNeg <-> objectsSummary`, `gammaNeg <-> netDriftBtn` | Same collisions + low contrast muted labels | [`light-1600x900.png`](./screenshots/d1-baseline/light-1600x900.png) |
| Light | `1440x900` | `0` | `studyLegend <-> gammaPos`, `gammaNeg <-> objectsSummary`, `gammaNeg <-> netDriftBtn` | Right-axis label pileups (`CALL GEX`, `PUT GEX`, `PWH`, `PDH`, `PDL`) | [`light-1440x900.png`](./screenshots/d1-baseline/light-1440x900.png) |
| Light | `1366x768` | `0` | `studyLegend <-> gammaPos`, `gammaNeg <-> objectsSummary`, `gammaNeg <-> netDriftBtn` | Same collisions on laptop height | [`light-1366x768.png`](./screenshots/d1-baseline/light-1366x768.png) |
| Light | `1280x720` | `0` | `studyLegend <-> gammaPos`, `gammaNeg <-> objectsSummary`, `gammaNeg <-> netDriftBtn` | Same collisions on 720p viewport | [`light-1280x720.png`](./screenshots/d1-baseline/light-1280x720.png) |
| Light | `1024x768` | `0` | `studyLegend <-> gammaPos`, `gammaNeg <-> objectsSummary`, `gammaNeg <-> netDriftBtn` | Same collisions | [`light-1024x768.png`](./screenshots/d1-baseline/light-1024x768.png) |
| Light | `768x1024` | `0` | `studyLegend <-> gammaPos`, `gammaNeg <-> objectsSummary`, `gammaNeg <-> netDriftBtn` | Same collisions | [`light-768x1024.png`](./screenshots/d1-baseline/light-768x1024.png) |
| Light | `390x844` | `0` | `studyLegend <-> gammaPos`, `studyLegend <-> liquidityBadge`, `gammaNeg <-> objectsSummary`, `gammaNeg <-> netDriftBtn` | Same severe header overlap (`15:55:29` / `Perp` / `Layout`), `LIQUIDITY LIVE` colliding with `Studies`, `Order flow` colliding with `»` | [`light-390x844.png`](./screenshots/d1-baseline/light-390x844.png) |

### Key Confirmed Baseline Defects Mapping to D1 Tasks
1. **Gamma Collision (`D1.06`)**: `MODEL · POSITIVE GAMMA` (`y=158`) collides with expanded `ChartStudyLegend` (`y=118..376`); `MODEL · NEGATIVE GAMMA` (`bottom-8 left-3`) collides with `Objects` & `Net Drift ▾` across all 16 viewports.
2. **OHLC Clutter (`D1.05`)**: Floating `div.absolute.left-3.top-2` sits inside chart plot above `Studies` and collides visually on compact heights/light mode; narrow `390px` header ALSO crushes `NewYorkClock` + `Layout` over `BTCUSDT Perp`.
3. **Studies Clutter (`D1.09`, `D1.10`)**: `ChartStudyLegend` defaults to expanded (`264×258px`), overlapping chart data & gamma badges on every desktop & phone viewport; lacks full uniform rename/duplicate/lock/reorder/timeframe/template lifecycle on primary studies.
4. **Floating Canvas Triggers (`D1.03`, `D1.04`)**: `Objects` (`details/summary`), `Net Drift ▾`, and `Order flow` sit inside the chart plot overlapping `Lux Sessions`, `MODEL · NEGATIVE GAMMA`, and on `390px` the right `»` drawer button.
5. **Liquidity Live Badge & Amber Depth (`D1.07`, `D1.12–D1.15`)**: `LIQUIDITY LIVE · N FR · %` floats permanently at `right-16 top-10` (colliding with `Studies` at `390x844`, low contrast in light mode); monochrome amber depth cells lack bid/ask separation, USD thresholds, persistence filters, and a dollar legend.
6. **Right-Scale Level Label Pileups (`D1.06`)**: `CALL GEX` / `PUT GEX` banners and `PDH/PDL/PWH/FRVP` tags overlap vertically at nearby prices (`dark-1440x900-collisions.png`, `light-1440x900.png`).

---

## 3. Competitive Platform Research & Workstation Synthesis (`D1.02`)

Primary product documentation was reviewed from TradingView, DeepCharts, Bookmap, ATAS, and Sierra Chart. Observed competitor mechanics are strictly separated below from our proposed terminal design.

| Platform | Primary Reference URL(s) | Observed Platform Behavior | Our Proposed Change | Original BTC Derivatives Terminal Decision |
| :--- | :--- | :--- | :--- | :--- |
| **TradingView** | `https://www.tradingview.com/support/solutions/43000473925-indicator-titles-parameters-values-disappeared-from-the-legend-top-left-corner-of-the-chart/`, `https://www.tradingview.com/support/solutions/43000474299-how-can-i-change-the-visual-order-layer-of-indicators-drawings-candles/` | Chart-first canvas with OHLC readout adjacent to instrument title; compact collapsible indicator legend at top-left where eye/settings/delete reveal on hover or focus; Object Tree grouped inside right/left panel for visual z-order, lock, hide, and search. | Relocate OHLC to top toolbar beside spot price (`D1.05`), collapse Studies into compact pill + active count (`D1.09`), move `Objects` to left vertical toolbar (`D1.03`), add full study lifecycle controls (`D1.10`). | Preserve existing multi-copy AVWAP/VP/TPO/Delta engine and `btc-extra-anchors-v1` persistence, exposing hover + `:focus-within` + touch reveal so tablet/phone never hides actions. |
| **DeepCharts** | `https://www.deepcharts.com/helpcenter/deepdom/article/absorption`, `https://helpdesk.deepcharts.com/portal/en/kb/articles/heatmap` | Merges live executed order flow, automated absorption markers, and color-ramped resting liquidity bands on one price axis alongside structured GEX overlays. | Move Order Flow & Net Drift triggers into a dedicated docked right analytical sidebar (`D1.04`) and declutter JEV into a collapsible contextual Setup Card (`D1.08`). | Never infer hidden intent or confidence percentages; pair every Level Visit / Setup Card state with explicit missing-feed and uncalibrated-threshold notices (`RELEASE_D` discipline). |
| **Bookmap** | `https://bookmap.com/knowledgebase/docs/KB-SettingUpAndOperating-HeatmapMainChart` | Plots timestamped historical liquidity snapshots horizontally without extrapolating unknown history across gaps, visually separating resting liquidity bands from aggressive executed volume dots. | Remove `LIQUIDITY LIVE` plot clutter into the bottom status bar (`D1.07`) and prepare D1.12–D1.15 bid/ask separation, USD thresholds, persistence, dollar legend, and gap honesty. | Strictly forbid stretching isolated depth frames across missing sequence gaps or conflating canceled passive quotes with executed fills. |
| **ATAS** | `https://atas.net` (Cluster Statistic, Bid/Ask Diagonal Imbalance, Stacked Imbalance docs) | Separates per-candle cluster summaries (Ask/Bid, Delta, Delta%, Max/Min Delta) from diagonal footprint imbalances (3x ratio + min volume filters + stacked consecutive rows). | Organize `FlowResearch` 5 tabs (`Footprint`, `Tape`, `Depth`, `Visits`, `Alerts`) cleanly inside the right sidebar with clear tabular typography and light/dark WCAG contrast (`D1.04`). | Keep ATAS-inspired diagnostic discipline without building a loud multi-table terminal wall; collapse Order Flow by default so candles lead. |
| **Sierra Chart** | `https://www.sierrachart.com/index.php` (Study Settings Window, Subgraphs, Study Collections) | Separates Inputs, Subgraphs styling, visibility, and Study Collections so multiple independent instances can coexist, lock, duplicate, and save as reusable templates. | Standardize per-instance lifecycle controls (visibility, independent settings, rename, duplicate, lock, reorder, timeframe filter, remove + undo, templates) across studies (`D1.10`). | Keep streamlined 3-tab Radix modals (`Inputs`, `Style`, `Visibility`) + lightweight JSON study templates rather than modal-heavy dialog trees. |

---

## 4. Final Post-D1.16 Multi-Viewport Verification (`D1.16`)

All `16/16` Dark & Light captures (`1920x1080` through `390x844`, `0` page errors) are archived in `docs/ai-coordination/screenshots/d1-final/` alongside [`d1-final-metrics.json`](./d1-final-metrics.json).

- **Resolved defects (`D1.03`–`D1.15`)**: `Objects` relocated to left drawing rail (`D1.03`); `Net Drift` & `Order flow` moved to resizable right analytical sidebar (`D1.04`); hover `OHLC` moved to top toolbar & settings grouped with `NewYorkClock` intact (`D1.05`); `+Γ Modeled` moved to header & right-edge label collisions resolved (`D1.06`); plot `LIQUIDITY LIVE` badge moved to footer status (`D1.07`); JEV made collapsible (`D1.08`); collapsed `Studies` legend default with hover/focus/tap controls (`D1.09`); uniform study lifecycle + templates (`D1.10`); `Analysis`/`Execution`/`Research`/`Custom` presets & `Shift+F` Focus Mode (`D1.11`); Depth Heatmap defaulted OFF + honest Bid/Ask ramps, thresholds, dollar legend, cell inspection, & gap/timeframe scaling (`D1.12`–`D1.15`).
- **Measured matrix result**: `overlaps: []`, `scrollOverflowX: 0`, `headerOverflowX: 0` across all `16/16` captures; intentional horizontal scroll (`toolbarOverflowX: 105` on `768x1024`, `286` on `390x844`) retained on the secondary timeframe/DTE strip for mobile touch ergonomics.
