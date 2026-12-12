>>> COMPLETED BY: Codex
>>> STATUS: REVIEW REQUIRED
>>> BRANCH: agent/release-c-options
>>> COMMIT: 613d3117d54017c6a44fd044e6cdc1b82dfe9418
>>> TESTS: Next production build and TypeScript, 673 Vitest tests, six isolated Playwright scenarios including migration and snapshot reload
>>> NEXT AGENT: Architect
>>> ACTION REQUIRED: Verify production APIs and continue longitudinal checks. Hosted storage deferred.
>>> TARGET: R07 R08 R09 R17. Options button beside Account, terrain engine, Deribit adapter and Net Drift API.

## Audit record, 12 December 2026

R07. Recomputed USD premium from amount, BTC option price and trade index for a public Deribit sample of 1,000 unique BTC option trades. Independent decimal sums gave calls -330965.6264937 and puts -136362.7375648 USD. Both paths matched net -194602.89. The 92 flagged combo legs remain included. This checks sampled accounting, not historical completeness. Exact expiry intersects the current DTE selection. ALL without an exact expiry includes expired prints in the requested window. Archived 7/30 day research intentionally remains ALL. A conflict in a trade ID fails reconciliation. Missing IV no longer falls back to 50% for a live chain.

R08. Independent numerical integration and finite differences at two maturities check Black-76 forward delta, gamma, vanna and calendar charm. A nearest approach is separate from a flip. Scan ±30% in 120 intervals, refine bracketed changes. A finite grid may miss narrow crossings. GEX assumes positive call and negative put signs. Scenarios use fixed OI and forward/spot ratios. Deribit BTC only. No ETF source or observed dealer inventory.

R09. First observation plus recent local history, bounded at 180 per filter. A gap longer than two minutes restarts the observed run. 10% is a configurable-in-code watch heuristic, not a probability. OI covers the usable-IV chain. The 50k to 52k replay is a fixture. No retroactive price signal. Changes in IV, elapsed time, expiry and OI are context, not causal decomposition.

R17. Interpolate mark IV by forward strike or absolute raw delta, no extrapolation. RR is call minus put in vol points. Annualized RV uses contiguous closed candles at the current chart timeframe, rounded to the nearest whole-bar tenor. Local percentile requires 20 same-front-expiry observations. The panel's front-tenor move is distinct from the chart's existing DTE-bucket corridor. A 15-minute time floor and 5–300% IV bounds remain in normalization.

Remaining evidence: repeated live rollover and stale recovery, matched cross-device sessions, continuous storage, broader sensitivity benchmarking, model attribution, historical percentile coverage. Do not report full release acceptance based on these fixtures. Previous production b9a57c6, dpl_AniZus5r36CsohWFtNzgaEdiMGvq.
