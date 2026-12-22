# Release G — Quantitative Model Experiments (`G.01`–`G.11`)

**Branch**: `agent/gemini-f11-g-models`
**Base SHA**: `35291bd` (PR #29 D.1 + PR #30 D.2 + PR #31 E + PR #32 F merged to `main`)
**Live Deployment Gate**: **`deployToLiveTerminal: false`** for **every** model below until evaluated on multi-month real recorded BTC tick/L2/options history under the frozen `E06-v1` / `E07-v1` / `E08-v1` protocols.

---

## Summary Decision Register (`G.01`–`G.09`)

| ID | Model & Module | Version | Controlled Fixture Key Result | Baseline / Comparison | Decision | Deploy Live? |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **`G.01`** | OFI Impact & Resilience ([`ofi-resilience.ts`](../../src/lib/models/ofi-resilience.ts)) | `G01-v1` | Predicted `−$180`, observed `−$25` → **`+$155` resilience**; OLS `R² ≈ 1.0` on exact fixture; adaptive `f1 = 1.0` vs fixed `1/3` (`offZoneSignals: 0` vs `2`) | Fixed absorption threshold baseline | `RESEARCH_ONLY_HOLD` | **NO** |
| **`G.02`** | Regime Classifier vs Forward HMM ([`regime-hmm.ts`](../../src/lib/models/regime-hmm.ts)) | `G02-v1` | All 5 regimes classified; forward-only recursion verified future-mutation invariant (`Object.is`-identical posteriors `0..t`); lower-band touch differs between `BALANCED_ROTATION` vs `BEARISH_EXPANSION` | Transparent rule-based classifier | `RESEARCH_ONLY_HOLD` | **NO** |
| **`G.03`** | Multinomial Logistic + Calibration ([`multinomial-logistic.ts`](../../src/lib/models/multinomial-logistic.ts)) | `G03-v1` | Probs sum to `1` (`< 1e-9`), inverse-freq weighting verified, leakage & `< minSamples` gates suppress probabilities (`probabilitiesHidden: true`) | Uniform (`2/3` Brier) & train-prior baselines | `RESEARCH_ONLY_HOLD` | **NO** |
| **`G.04`** | Gamma Incremental Value ([`gamma-incremental.ts`](../../src/lib/models/gamma-incremental.ts)) | `G04-v1` | `n=120` 5-fold blocked CV: Brier `0.1899` vs price-only `0.2559` (`Δ=+0.0660`), AUC `0.7849` vs `0.5099`; gross-only `0.2008`; separates rank from hold rate | Price-only structural baseline | `RESEARCH_ONLY_HOLD` | **NO** |
| **`G.05`** | VWAP Deviation Mean-Reversion ([`vwap-mean-reversion.ts`](../../src/lib/models/vwap-mean-reversion.ts)) | `G05-v1` | OU `phi=0.85` recovered `phi=0.8593`, `halfLife=4.57` bars (true `4.27`); linear trend & `phi=0.997` suppressed `halfLifeBars: null` (`UNSUPPORTED_NON_REVERTING`); explosive `UNSTABLE` | Random-walk / unit-root guard | `RESEARCH_ONLY_HOLD` | **NO** |
| **`G.06`** | Online Change-Point Detector ([`online-changepoint.ts`](../../src/lib/models/online-changepoint.ts)) | `G06-v1` | Mean shifts detected (`delay=0..3`, `0` false alarms); variance break detected (`delay=5`); stationary `N(0,1)` `0` false alarms; byte-identical future-mutation invariance | Stationary baseline | `RESEARCH_ONLY_HOLD` | **NO** |
| **`G.07`** | Corsi HAR-RV Forecast ([`har-rv.ts`](../../src/lib/models/har-rv.ts)) | `G07-HAR-RV-v1` | OOS `RMSE=1.4494` vs persistence `1.7447` (`−16.93%`), `QLIKE=0.001624` vs `0.002328` (`−30.25%`); matched IV vs RV spread (`HORIZON_MISMATCH` fails closed) | Persistence baseline (`RV_{t+h}=RV_t`) | `RESEARCH_ONLY_HOLD` *(random walk: `REJECTED`)* | **NO** |
| **`G.08`** | Boosted Stumps vs L2 Logistic ([`tree-vs-logistic.ts`](../../src/lib/models/tree-vs-logistic.ts)) | `G08-TREE-VS-LOGISTIC-v1` | Noisy linear DGP (`5` purged folds, `8 bps` cost): Logistic (`4` params) Brier `0.15302`, `+5.664 bps` vs Stumps (`37` params) Brier `0.17810`, penalized `−4.261 bps` (`0/5` folds) | L2 Logistic (Occam preference) | **`REJECTED_COMPLEXITY_NOT_JUSTIFIED`** | **NO** |
| **`G.09`** | Hawkes Arrival Intensity ([`hawkes-intensity.ts`](../../src/lib/models/hawkes-intensity.ts)) | `G09-HAWKES-INTENSITY-v1` | Bursty (`n=43`): `peak=697/min`, `LL gain=+68.22` vs Poisson; Quiet: `18.3/min`, `LL gain=−29.47`; supercritical `alpha/beta>=1` rejected; missing liquidation feed strictly returns `liquidationStatus: 'UNAVAILABLE'` | Simple tape speed / Poisson baseline | `RESEARCH_ONLY_HOLD` | **NO** |
| **`G.10`** | SVI Smile & Term Structure ([`svi-smile.ts`](../../src/lib/models/svi-smile.ts)) | `G10-SVI-v1` | Recovery `fitRmseIv < 5e-4`, held-out `sviIvRmse < 1e-3` beating linear interpolation; sparse (`<5` quotes), butterfly (`g(k)<0`), and calendar arbitrage fall back to `OBSERVED_QUOTE_FALLBACK`; `isTransactionPrice: false` enforced | Linear observed-quote interpolation | `RESEARCH_ONLY_HOLD` | **NO** |
| **`G.11`** | Model Export & Cross-Runtime Parity ([`model-export-parity.ts`](../../src/lib/models/model-export-parity.ts)) | `G11-EXPORT-PARITY-v1` | Pure `JSON_COEFFICIENTS_V1` schema (no fake ONNX blobs); parity `maxAbsDiff < 1e-9` across `50` `LOGISTIC_MULTINOMIAL` & `30` `HAR_RV` fixtures (`avgLatencyMs < 5`, `p95 < 10`); fails closed on missing/stale/corrupt/mismatch | Independent reference evaluator | `RESEARCH_ONLY_HOLD` | **NO** |

---

## Cross-Cutting Data Gaps & Limitations

- All `G.01`–`G.09` evaluations ran on **deterministic controlled synthetic fixtures**, NOT multi-month real recorded BTC tick/L2/options archives (real `origin/data/options-archive` currently holds only `33` sparse rows/scope over `9.24` days; full L2 archive requires always-on host per [`E-evidence.md`](./E-evidence.md)).
- **`G.04` sign symmetry**: Unconstrained logistic regression learns identical metrics for `CALL_POS_PUT_NEG_ASSUMPTION` and `INVERTED_CALL_NEG_PUT_POS` by flipping the weight sign; detecting true dealer sign edge requires a fixed-sign test or observed dealer inventory.
- **`G.05` small-sample bias**: Short AR(1) windows exhibit downward Hurwicz/Kendall bias; `unitRootTStat` is descriptive only.
- **`G.09` liquidations**: No real liquidation feed is wired; trade bursts are **never** labeled as liquidations.
- **`G.10`–`G.11` complete in Run 7** (`deployToLiveTerminal: false`); live promotion remains gated on multi-month real recorded BTC tick/L2/options history under `E06-v1`/`E07-v1`/`E08-v1`.
