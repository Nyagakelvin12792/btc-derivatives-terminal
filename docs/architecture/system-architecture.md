# Beatcoin System Architecture (`UX21`)

**Policy Invariants:** `100% PAPER / SIMULATED ONLY` · `$0.00` Incremental External Spend · Fail-Closed Data Provenance · Jev Auto-Paper `LOCKED OFF`

---

## 1. End-to-End Data & UI Flow

```mermaid
flowchart TD
    A["Free Institutional Feeds: Binance Vision Spot/Perp + Deribit Options + FRED/CoinMetrics/DefiLlama/CFTC"] --> B["Server Routes & Snapshot Cron (/api/deribit, /api/macro/svaf, /api/cron/snapshot-market)"]
    B --> C["Supabase Postgres (iv_wall_snapshots, macro_observations, jev_decisions_and_paper_ledger)"]
    B --> D["Shared State (useTerminalStore w/ useShallow + useUx21Store + hover-bus)"]
    D --> E["CognitivePacketV1 Assembler (src/lib/strategy/cognitive-packet.ts)"]
    E --> F["AMT-GEX-SVAF Unified v1 + Jev Assistant (src/lib/strategy/amt-gex-svaf.ts)"]
    D --> G["4-Workspace Shell (Chart | Options & 3D GLSL | Macro SVAF | Dense Footprint)"]
    E --> H["Dual Strategy Tester (Pine v5 Engine + Pyodide Python Web Worker)"]
    H --> I["Clean Native Chart Trade Markers (Lightweight Charts createSeriesMarkers)"]
```

---

## 2. Four-Workspace Apple × Binance Pro × TradingView Layout

| Top Tab | Primary Components | Purpose & Key Capabilities |
| --- | --- | --- |
| **`Chart`** | `CalmMarketTerminal`, `MarketStructureChart`, `TpoAndDeltaProfileCanvas`, `IndicatorSettingsModal`, `JevAssistantInspector`, `StrategyTesterDock` | Clean institutional chart with Dual Dark/Light theme (`[data-theme="dark" \| "light"]`), `IV Walls Only` clean mode + stepped historical IV walls, TradingView 3-tab (`Inputs \| Style \| Visibility`) modals, HiDPI TPO & Delta Profile canvas, and native candle strategy markers. |
| **`Options & 3D`** | `IntegratedDealerTerrain`, `glslSurfaceShader`, `OptionsStrikeExpiryMatrix` | Custom WebGL2 GLSL shader height-field surface for `GEX`, `Vanna`, `Charm`, and `IV` with Black-76 spot/IV/DTE stress scenarios, live computed IV wall extrema, and 2D Strike × Expiry matrix. |
| **`Macro`** | `MacroSvafWorkspace`, `macro/catalog.ts`, `macro/fetchers.server.ts`, `macro/svaf-engine.ts` | Merged `BTC-macros` SVAF engine with Layer 0 circuit breakers, Coinbase vs Binance Spot Premium Index, Binance Futures Basis, CFTC CME COT leveraged positioning, FRED net liquidity/real yields/credit spreads, and FOMC/CPI/NFP blackout calendar. |
| **`Footprint`** | `DenseFootprintWorkspace` | Edge-to-edge dense ATAS/ExoCharts bid×ask clusters, color-coded diagonal imbalances, thermal resting-liquidity heatmap, 4-row Cluster Statistics grid, and DOM/Delta/Volume Profile side rail. |

---

## 3. 60 FPS Performance & State Isolation

- **Zero Unselected Store Subscriptions:** Workspace consumers read state slices via `useShallow` selectors (`src/app/page.tsx`, `CalmMarketTerminal.tsx`, `MarketStructureChart.tsx`, `DecisionDock.tsx`), eliminating full-tree React cascades during tick bursts.
- **High-Frequency Hover Isolation:** Cross-panel crosshair/surface hover coordinates flow through `src/lib/workspace/hover-bus.ts` (zero-re-render pub/sub) instead of React state updates.
- **Cached Geometry (`ResizeObserver`):** Chart and 3D raycast coordinate projections read cached DOM rectangles updated on resize rather than calling `getBoundingClientRect()` on every pointer move.
- **UI State Split (`useUx21Store`):** UX21 UI state (`theme`, `topWorkspace`, `ivWallsOnlyMode`, `showHistoricalIvWalls`, `showTpoProfile`, `showDeltaProfile`, `showStrategyMarkers`, indicator modal configs, and chart `strategyMarkers`) resides in `src/lib/dashboard/ux21-store.ts` (re-exported from `src/lib/dashboard/store.ts`) to keep core replay/execution stores isolated and deterministic.

---

## 4. Database Persistence & Scheduled Snapshots

- **Supabase Project:** `tyqecjhsjjnhtghdgzeo` (`src/lib/supabase/client.server.ts`).
- **Tables (RLS Enabled, Public Read):**
  1. `public.iv_wall_snapshots` — Hourly Deribit `ALL`, `7D`, `14D`, `30D` spot, ATM IV, Call/Put IV walls, Gamma Flip, 1σ/2σ expected moves, GEX/Vanna/Charm, skew, term structure, and max pain, served via `GET /api/options/iv-walls/history`.
  2. `public.macro_observations` — Time-series macro, ETF flow, Coinbase premium, basis, and CFTC COT observations persisted alongside live SVAF fetches.
  3. `public.jev_decisions_and_paper_ledger` — Audit trail for Jev deterministic strategy evaluations and simulated paper ledger checkpoints.
- **Cron Schedule (`vercel.json`):** `0 0 * * *` (daily at 00:00 UTC, Vercel Hobby-compliant) triggers `/api/cron/snapshot-market` across Deribit and Macro SVAF feeds, complemented by opportunistic hourly Deribit IV wall snapshots inside `GET /api/options/iv-walls/history`.
- **Spot Data Route Resilience:** Live spot feeds use `https://data-api.binance.vision/api/v3` rather than geo-blocked `api.binance.com` endpoints.
