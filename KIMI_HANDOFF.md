# Kimi implementation handoff | 11 December 2026

Start on agent/core-r21, draft PR #14. Last implementation reviewed in the prior session was 6ee9ca47ff91beef10db4d7a64499d40348fa167. Fetch current origin, inspect changes since this commit and preserve dirty work in a separate worktree. Read AGENTS.md and the PR diff. STATE.md reflects main. Older project control and handoff records omit recent work. This is a condensed working backlog. No release has full signoff.

Kimi owns implementation. ChatGPT handles independent review and UI polish. Finish Release B first, then deploy the integrated work after verification. Keep simulation only, JEV advisory, free data and infrastructure. User deferred Supabase. Leave hosted migrations, credentials and external writes alone. Preserve saved layouts through migrations.

## Release B | open, in execution order

1. R03 and R04. Inspect src/components/terminal/MarketStructureChart.tsx and storage btc-extra-anchors-v1. Existing Objects controls support extra anchored VWAP and fixed/developing profiles, independent timestamps, shared settings, optional bands, grouping, duplicate and unlink. Drawing shortcuts include Ctrl/Cmd drag and Ctrl+D. Preserve hydration fix. Finish independent settings and stable IDs across studies including Delta Profile, TPO and anchored CVD. Make JEV source selection explicit in the existing TypeScript pipeline around src/lib/amt/jev-level-watch.ts. Verify linked copies, cross-chart paste, cancel and undo. Default AVWAP to manual placement. Never silently change the source used for signals.
2. R05. Extend existing search, rename, color, ordering, visibility, locking, delete and restore to drawings consistently. Finish multi-select, favorites, presets, snapping, coordinate editing, extension and invalidation. Test dragging rectangles during fast pans.
3. R06. Build saved one, two and four chart layouts with independently selectable time, cursor, drawing, level and replay links. Preserve separate vertical scales. Support stacked CVD, Delta, TDI and Net Drift panes with resize, reorder, maximize and collapse. Check bidirectional crosshair, draggable TDI scale, gaps, compact controls and honest partial Drift coverage.
4. R10. Audit src/lib/indicators/volume-profile.ts and its causal prefix regression. Preserve original anchors. Finish developing POC, VAH, VAL, delta POC and VWAP history, untouched and tested levels, merge/split, daylight-saving-aware sessions, opening range, initial balance and auction classification. Label candle estimates. Keep 4H candle spacing uniform with VWAP active.

### Evidence and release gates

Prior session reported TypeScript passing and 639 Vitest tests across 117 files. Desktop demo checked two extra AVWAP IDs, persistence, independent movement and creation of a profile record. Rendering, numerical accuracy and full acceptance remain open. Re-run checks on current HEAD. Start with tests/ui/workspace-copies.pw.ts and r21-draft.pw.ts. Use isolated demo fixtures, block external and backend traffic, allow local development assets.

Test five anchors and three profiles across reload, timeframe changes and replay. Check linked duplication, undo, hidden objects, chart alignment and layout restoration. Compare daily, 4H, 15m and 5m against fixed inputs without future leakage. Capture screenshots and numerical assertions. Run full tests, type checks and production build. Verify preview against exact commit. Resolve regressions before merge. Deploy via existing Vercel project btc-terminal-codex, verify production alias, asset version and smoke tests. Record previous good deployment for rollback. PR preview alone proves no production change.

## Other work to preserve

- A partial. R01 optional snapshots and R02 manual email layout transfer have scaffolding. See docs/release-a-setup.md and supabase/migrations/20261210_workspace_capture.sql. Hosted sync remains deferred and unverified. R21 simulator supports staged long/short market, limit and stop sizing, draggable stops, fees, margin, net R and confirmation. Verify pending risk and cancellation. Finish partial fills, executable quotes, venue increments, replay isolation and journal integration.
- C. R07 reconcile Drift and redesign, R08 audit GEX assumptions and IV math, R09 timestamp original and migrating walls with competing strikes and OI changes, R17 volatility.
- D. R11 footprint, R12 tape and anchored CVD, R13 depth, R14 level visits, R15 JEV and TDI confluence, R16 alerts.
- E. R18 replay, R19 journal, R20 UI and release QA.
- Separate research branches remain planning only. See agent/order-flow-implementation for order flow implementation.md and agent/quant-models for quant-models.md. Keep outside this release.

After each bundle update this record and PR evidence with task IDs, implementation SHA, changed paths, passing and failing checks, screenshots, blockers and next action. Distinguish implemented, tested, previewed and deployed. Reconcile main status records at merge. Never mark deferred cloud tests passed.
