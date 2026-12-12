>>> COMPLETED BY: Codex
>>> STATUS: REVIEW REQUIRED
>>> BRANCH: agent/release-c-history
>>> COMMIT: a3c4a18d7277a7c04239a9dbdc12abefe3252294
>>> TESTS: Next build and TypeScript, 681 Vitest tests across 127 files, six Chromium scenarios
>>> NEXT AGENT: Architect
>>> ACTION REQUIRED: Check production API and scheduled archive after merge. Verify long-run coverage over time.
>>> TARGET: Release C, R07 R08 R09 R17. Supabase deferred. Paper only.

## Changes and checks, 12 December 2026

R07. Floating Drift now supports plot pan, independent price and premium scaling, time zoom and reset. The browser test exercises time and premium drag at 1600 and 390 CSS pixels. A mouse at phone width does not validate physical touch. Stale and pre-roll filtered data are rejected. Periodic full tape rereads catch late publications within coverage. Missing pages remain unknown. The historical ALL tape still uses public trade history and local repairs.

R08. Run python scripts/check-black76.py to regenerate Python normal CDF fixtures, then run npx vitest run. Compare six horizons from 15 minutes to 90 days, three forward/IV pairs and both sides. The panel reports midpoint signs, local, gross and per-expiry GEX, vega, full delta shocks, linear estimates and settlement assumptions. Vanna and vega use one percentage point. The assumed signs are not observed dealer inventory. Public Deribit OI is delayed eight hours per https://support.deribit.com/hc/en-us/articles/40275495462301-10-November-2026 . A print may be published late.

R09. Options > Walls > Strike trail shows observed changes and a local pin. Why the gap changed reprices overlapping instruments in displayed order at the current ranking rule. Order affects contributions. Missing instruments are separate from confirmed expiry. The previous frame remains local. Browser storage migrates local observations into IndexedDB, retaining 180 detailed readings and 8784 hourly samples per filter. Historical chart markers use the first eligible bar after observation or confirmation. DVOL uses completed hourly closes. Never infer an intrahour path from the hourly archive.

Options > Archive > Shared reads monthly JSONL on data/options-archive. GitHub Actions schedules five public derived rankings hourly at minute 23, plus initial run and manual dispatch. No user layouts, accounts, trade records, API tokens or raw chains are written there. Public scheduled jobs are best effort. Check Actions and latest timestamps on gaps. No backfill before first observation. Approximate monthly volume at 1 KB per bucket per hour is 3.7 MB plus Git overhead. Disable the workflow to stop collection. To roll back, revert the release merge and redeploy the preceding main. Keep recorded observations intact.

R17. Options > Volatility separates a same-expiry local percentile from daily BTC DVOL against up to 365 preceding completed days. Missing days are excluded. No ETF feeds or paid services.

## Boundaries

Check future session rolls, late revisions, real-device gestures and actual multi-hour collection before claiming sustained reliability. Legacy enhancements such as per-order automatic wall pins, configurable notification cooldowns, exchange-by-exchange mark validation and high-frequency always-on archives are not covered by these tests.
