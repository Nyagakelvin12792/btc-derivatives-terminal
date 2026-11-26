# Unified Strategy Specification — `AMT-GEX-SVAF Unified v1`

The **`AMT-GEX-SVAF Unified v1`** framework unifies macro regime filtering, options dealer gamma mechanics, Auction Market Theory (`AMT`), and microstructure orderflow into a single shared evaluator used simultaneously by the **Jev Trading Assistant** and the **Strategy Backtester**.

---

## 1. Shared Cognitive Package (`CognitivePacketV1`)

Assembled by `assembleCognitivePacket` in `src/lib/strategy/cognitive-packet.ts`:

- **`macro`**: `svafRegime`, `layer0Status` (`GREEN | CAUTION | HALT`), `sizeMultiplier` (`1.0 | 0.5 | 0.0`), `biasScore`, `netLiquidity90dPct`, `realYield28dBps`, `hyOas28dBps`, `coinbasePremiumBps`, `cotNetLeveragedPct`, `blackoutSeverity`.
- **`options`**: `spotPrice`, `netGexUsd`, `gexRegime` (`POSITIVE_GAMMA | NEGATIVE_GAMMA | TRANSITION`), `gammaFlip`, `callWall`, `putWall`, `ivCallWall`, `ivPutWall`, `atmIvPct`, `expectedMove1SdUp/Down`, `skew25dPct`, `maxPain`, `vannaDirection`, `charmDrift`.
- **`amt`**: Volume Profile (`poc`, `vah`, `val`), Complete TPO (`tpoPoc`, `tpoVah`, `tpoVal`, `ibHigh`, `ibLow`, `singlePrints`, `nakedPocs`), shifted-origin `avwapSession` (`±1σ`, `±2σ`), `atr14`, and `priceLocation`.
- **`orderflow`**: `cvdSlope`, `spotPerpCvdDivergence`, `barDeltaUsd`, `absorptionDetected`, `trappedSide`, `imbalanceRatio`, `fundingRate8h`.

---

## 2. Four Observable Confluence Gates (`src/lib/strategy/amt-gex-svaf.ts`)

Both **Mode A (Mean Reversion)** in `POSITIVE_GAMMA` and **Mode B (Momentum Breakout)** in `NEGATIVE_GAMMA` are gated identically:

| Gate | Inputs Inspected | Role |
| --- | --- | --- |
| **`GATE_1_MACRO`** | SVAF Layer 0 breakers (`HY OAS` spike, FOMC/CPI/NFP 2h blackout, extreme funding), US net liquidity, real yields, Coinbase premium | Can `HALT` (`sizeMultiplier = 0.0`), halve size (`0.5`), or score directional tailwind/headwind |
| **`GATE_2_OPTIONS`** | `gexRegime`, proximity to `ivPutWall` / `ivCallWall` / `putWall` / `callWall`, `gammaFlip`, Vanna & Charm | Determines Strategy Mode (`MODE_A_MEAN_REVERSION` vs `MODE_B_MOMENTUM_BREAKOUT`) & dealer magnet/floor |
| **`GATE_3_AMT`** | `VAL` / `VAH` / `POC` / `tpoVal` / `tpoVah` / `nPOC` / `IB High/Low` / Session AVWAP `±1σ, ±2σ` | Defines institutional value acceptance vs excess rejection zones |
| **`GATE_4_ORDERFLOW`** | `spotPerpCvdDivergence`, `absorptionDetected`, `trappedSide`, `imbalanceRatio`, `cvdSlope` | Confirms live buyer/seller aggression or absorption before promoting `WAIT_WATCH` to `LONG_SETUP`/`SHORT_SETUP` |

Jev (`src/lib/orderflow/jev-framework.ts`) strictly separates `bullishConfluences` and `bearishConfluences` (fixing historical `M-8` directional inflation) and renders numeric `observableValues` rather than opaque AI labels.

---

## 3. Clean Watch Zones & Native Chart Trade Markers

- **Zero Chart Clutter:** Instead of drawing dozens of manual boxes and trendlines over candlesticks, `evaluateAmtGexSvafUnified` produces structured **`WatchZoneV1`** price bands (with `expectedReaction`, `triggerCondition`, and `invalidationLevel`) displayed in Jev's Inspector.
- **Native Candle Markers (`createSeriesMarkers`):** Executed/backtested trades plot crisp Lightweight Charts markers (`▲ LONG`, `▼ SHORT`, `✓ TP1`, `✓ TP2`, `✕ SL`) directly synced to candle bars and toggleable via `showStrategyMarkers`.

---

## 4. Dual Pine v5 & Python Pyodide Execution

- **Pine Script v5 + Beatcoin Extensions (`src/lib/strategy/pine-engine.ts`):** Safe zero-`eval` interpreter supporting `@version=5`, `input.*`, `ta.sma/ema/rsi/atr/crossover/crossunder`, `strategy.entry/close`, and Beatcoin namespaces (`gex.*`, `amt.*`, `macro.*`, `flow.*`).
- **Python Backtester (`public/workers/python-backtest.worker.js`):** Runs user Python `generate_signals(df, params)` scripts off the main UI thread inside a Pyodide Web Worker using numpy/pandas-style array operations and feeds fills directly into the causal backtester and chart markers.
- **Jev Auto-Paper Policy:** Jev remains strictly an **analysis & trade-plan assistant** with automatic live or autonomous paper execution **`LOCKED OFF`**.
