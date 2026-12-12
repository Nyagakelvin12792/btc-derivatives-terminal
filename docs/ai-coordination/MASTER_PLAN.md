# BTC terminal release progress

## Current checkpoint, 12 December 2026

A | Partial. R01 capture, R02 account isolation and R21 risk, fill and journal acceptance remain open. Hosted Supabase deferred.
B | Shipped through #22. Physical-device acceptance pending.
C | #23 through #25 deployed. The #24 production check reconciled 5,495 trades and GEX for 1,044 contracts. Shared history matched all five scopes. See .agents/handoffs/release-c-close.md for the subsequent paper order pins, notification settings, mark checks and sampling update. Keep live rollover, continuous capture and real-device verification open.
D | R11 to R16 implemented in #26. See .agents/handoffs/release-d-crosshair.md for the delayed chart startup correction. Chart > Order flow. Reconciled footprint, tape, bubbles, CVD, observed depth history, frozen visits, JEV and optional TDI evidence, local conditional alerts. See .agents/handoffs/release-d.md for coverage, validation and field checks. Monitoring requires an open matching chart. Long-term full-depth storage and external delivery remain deferred.
E | Next. R18 to R20 cover replay, journaling, research and release gates.
Keep execution simulated. No new paid feeds. The quant research roadmap is independent of these five groups.

## Grouped scope

ACTIVE PLAN · This release order replaces the individual queue order below.
R01–R21 remain engineering acceptance criteria. One user review per release.
All five releases have open acceptance items. Release B is deployed. Estimates are planning ranges in active working days, assuming two available coding sessions, working credentials and existing infrastructure. Re-estimate after release A. Historical observation takes additional calendar time.

A · ACCOUNTS AND DATA CAPTURE | R02 + R01 | 5–10 days
Antigravity owns account UI, authentication, isolated cloud layouts, local migration, offline recovery and conflict handling. Agree on stable object IDs with B before creating tables.
Codex owns the independent capture pipeline, retention budget and audit. Start compact timestamped options snapshots immediately after verifying storage and permissions. Document gaps, coverage, restart behavior and collection cost. Use separate database migrations and agree on table ownership.
Done when two devices restore one private layout, another account is denied, local backups survive migration, and a collector restart preserves history without duplicates. Record actual uptime and bytes/day. Never promise uninterrupted capture without an always-on host.

B · PROFESSIONAL CHART WORKSPACE | R03–R06 + R10 | Shipped in PRs #14, #16 and #22. Physical-device acceptance pending.
Antigravity owns the chart engine, independent studies, duplication, linked anchors, Object Manager, synchronized grids, stacked panels and developing profiles. Codex owns browser regression tests and independent interaction review. Transfer UI file ownership before Codex polish.
Done when the user duplicates and moves a linked AVWAP/profile group, edits one copy, undoes, changes timeframe, reloads on another device and retains correct coordinates. Test performance with four charts and multiple studies.

C · OPTIONS AND NET DRIFT | R07–R09 + R17 | 7–15 days
Codex owns independent quantitative fixtures, model assumptions and review. Antigravity implements calculations, wall history, volatility views and Drift changes against agreed fixtures. Begin independent math verification during B. Serialize shared chart edits.
Done when a historical wall move is reproducible from saved snapshots, prior candles stay unchanged, drift reconciles to trades, and estimated positioning, gaps and uncertainty are visible.

D · ORDER FLOW, LEVEL VISITS AND ALERTS | R11–R16 | 12–25 days
Antigravity owns footprint, tape, bubbles, depth, visit inspector, JEV and alert integration. Codex owns event validation, false-positive tests and final visual simplification. Gate depth features on recorded coverage. Keep unverified modules disabled and explicitly deferred.
Done when a recorded sweep plays through approach, touch, possible absorption and reclaim or failure, with timestamps, evidence and one deduplicated alert. Missing feeds must suppress unsupported conclusions. No automated trading.

E · REPLAY, JOURNAL AND VALIDATION | R18–R20 | 10–20 days
Antigravity owns synchronized replay, journaling and research UI. Codex owns leakage checks, out-of-sample evaluation, performance audit and release verification. Apply R20 quality checks throughout.
Done when replay reproduces recorded observations, journal results reconcile after costs and strategy comparisons disclose sample size, gaps and uncertainty. Insufficient evidence remains explicitly open.
