# Math, Indicators & Quantitative Conventions (`UX21`)

---

## 1. Units, Time & Instrument Conventions

- **Storage & Chart Timestamps:** UTC `seconds` for OHLCV bars and lightweight-charts series; UTC `milliseconds` for trade/orderbook/strategy timestamps. New York session evaluations convert UTC to `America/New_York` (respecting EST/EDT).
- **Binance Spot (`BTCUSDT`):** Quantity in `BTC`, price in `USDT/BTC`, notional/fees in `USDT`.
- **US Spot Reference (`BTC-USD`):** Coinbase Exchange price used for Coinbase vs Binance Spot Premium Index (`bps`) without mislabeling `USD` as `USDT`.
- **Deribit BTC Options (`BTC-DERIBIT-OPT`):** Multiplier = `1 BTC` per contract; Open Interest normalized in `BTC`.

---

## 2. Shifted-Origin Prefix-Sum AVWAP (`src/lib/indicators/avwap-prefix-sums.ts`)

Computing variance directly via $E[P^2] - (E[P])^2$ suffers IEEE-754 catastrophic cancellation at BTC prices ($60,000–$150,000+). Beatcoin shifts all bar prices by `originPrice = price(bars[0])`:

$$d_i = P_i - \text{originPrice}$$
$$\text{cumV}_i = \sum_{k=0}^{i} V_k, \quad \text{cumDV}_i = \sum_{k=0}^{i} d_k V_k, \quad \text{cumD2V}_i = \sum_{k=0}^{i} d_k^2 V_k$$

For any anchor index $a$ and bar $t \ge a$ with $V = \text{cumV}_t - \text{cumV}_{a-1} > 0$:

$$\mu_{\Delta} = \frac{\text{cumDV}_t - \text{cumDV}_{a-1}}{V}, \qquad \text{AVWAP}_t = \text{originPrice} + \mu_{\Delta}$$
$$\text{Var}(P) = \max\left(0, \frac{\text{cumD2V}_t - \text{cumD2V}_{a-1}}{V} - \mu_{\Delta}^2\right), \qquad \sigma_t = \sqrt{\text{Var}(P)}$$

Supports up to three configurable bands (`1σ`, `2σ`, `3σ`, or percentage envelopes) across sources `HLC3`, `HL2`, `OHLC4`, `CLOSE`, and `OPEN`.

---

## 3. Inclusive 70% Volume Profile & Delta Profile (`src/lib/indicators/volume-profile.ts`)

1. Half-open price bins `[rowLow, rowHigh)`.
2. **POC:** Highest total-volume bin (tie-breaker: lower price row).
3. **70% Value Area (`VAH` / `VAL`):** Expand outward from POC by choosing the adjacent upper or lower bin with larger volume (tie-breaker: lower row first) until cumulative volume reaches $\ge 70\%$ (`0.70`) of total volume.
4. **Delta Profile (`calculateDeltaProfile`):** Computes signed bid/ask delta per price bucket synced identically with price axis coordinates and rendered on HiDPI canvas via `TpoAndDeltaProfileCanvas.tsx`.

---

## 4. Complete Steidlmayer / Dalton TPO Engine (`src/lib/indicators/tpo-profile.ts`)

- **30-Minute Letter Periods (`A..Z, a..z`):** Built per UTC day session (or composite merged view).
- **Initial Balance (`IB High` / `IB Low`):** Price envelope spanning periods `A` and `B` (first 60 minutes of session).
- **Inclusive 70% TPO Value Area (`tpoPoc`, `tpoVah`, `tpoVal`):** Expanded by TPO letter count using the same inclusive 70% tie-breaking rule.
- **Single Prints:** Interior fast-auction bins with `tpoCount === 1` bounded above and below by regions with $\ge 2$ TPOs.
- **Poor High / Poor Low:** Session extreme bins with $\ge 2$ TPOs lacking single-print rejection tail.
- **Naked POC (`nPOC`):** Prior-session `tpoPoc` prices never revisited by subsequent session price action.

---

## 5. Deribit Black-76 Options Greeks, IV Walls & Stress Surface

- **Black-76 Analytical Engine (`src/lib/terrain/engine.ts`):** Computes contract Gamma, Vanna, Charm, and Delta using forward/spot parity and Deribit mark IV.
- **ATM IV (`src/lib/options/iv-walls.ts`):** Open-interest-weighted average IV across the nearest-spot observed strike cluster.
- **OI-Weighted Call & Put IV Walls (`buildIvWallSnapshotFromContract`):** Identifies institutional call resistance and put support strikes alongside `gammaFlip`, `maxPain`, `skew25dPct` (25-delta Call IV minus 25-delta Put IV), `termStructurePct`, and 1σ/2σ expected move envelopes.
- **WebGL2 GLSL Stress Scenarios (`src/components/three/glslSurfaceShader.ts`):** Applies user spot shocks (`%`), IV shifts (`vol pts`), and DTE decay shifts across the surface grid while preserving proportional call/put open interest split from signed GEX weights.

---

## 6. Causal Backtester, Block Bootstrap & Overfitting Guards

Implemented in `src/lib/strategy/backtest-runner.ts` and `src/lib/execution/`:

- **Causal Next-Bar Execution (`M-3`):** Signals detected on bar $i$ execute strictly at bar $i+1$ open (`entryPrice = bars[i+1].open`) — eliminating same-bar lookahead.
- **Trailing Indicators Inside Loops:** ATR-14 (Wilder SMMA), shifted-origin Session AVWAP, and trailing Volume Profile (`calculateBarApproximatedVolumeProfile` + `calculateVolumeProfileLevels`) are recomputed strictly from historical slice `[start..i]`.
- **Politis-Romano Stationary Block Bootstrap:** Computes empirical 5th-percentile expectancy lower bound (`bootstrapLower95ExpectancyR`) via geometric random block lengths ($p = 1 / L_{\text{avg}}$) preserving serial trade autocorrelation.
- **Double-Entry Paper Ledger & Order Fill Engine (`paper-ledger.ts`, `order-fill-engine.ts`):** Accounts for maker/taker commission tiers (`DEFAULT_PAPER_FEE_SCHEDULE`), finite peak-to-trough max drawdown, `Infinity`-safe Profit Factor, Deflated Sharpe Ratio (DSR), and Probability of Backtest Overfitting (PBO).
