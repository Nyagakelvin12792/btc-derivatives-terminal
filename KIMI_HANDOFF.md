# Release D | 12 December 2026

Read docs/ai-coordination/MASTER_PLAN.md, .agents/handoffs/release-d.md and the release-d-crosshair.md follow-up first. Code fde9aaf3bbe21532fd56ba8542705b1ef0e72409. Release E is next. Preserve the distinction between captured and reconciled prints, displayed depth and executions, and inferred absorption and confirmed price response. Verify production and field evidence separately. Hosted accounts remain deferred. No live trading.

# Release C follow-up | 12 December 2026

Read docs/ai-coordination/MASTER_PLAN.md and .agents/handoffs/release-c-close.md first. The quarter-hour schedule supersedes the previous hourly target. Check deployment and observed times before claiming continuous data. No paid feeds or automatic orders. D is next.

# Release C history and model verification | 12 December 2026

Code a3c4a18d7277a7c04239a9dbdc12abefe3252294. Read .agents/handoffs/release-c-history.md first, including the archive schedule, data limitations, tests and rollback. The original PR #23 merged at bd749e5. Keep Supabase deferred and simulation enabled. Confirm the current production commit before reporting field results.

# Release C options workspace | 12 December 2026

First bundle 613d3117d54017c6a44fd044e6cdc1b82dfe9418. Read .agents/handoffs/release-c-options.md before continuing R07, R08, R09 or R17. Check GitHub and Vercel for the merge and deployed version. Release B landed in PR #22. Supabase remains deferred. Keep execution simulated.

# Release B implementation handoff | 12 December 2026

Release B follow-up 4fa343f on agent/workspace-finish follows merged PRs 14 through 21. See .agents/handoffs/workspace-finish.md for current behavior, checks and limitations. The existing Layout file transfer includes the grid, studies, scales and templates. Two browser contexts passed. Supabase remains deferred. Check GitHub and Vercel for the deployed merge SHA.

## Historical evidence from PR 14
- R03 and R04. Objects adds VWAP, volume, delta and TPO profiles and anchored bar CVD. Extra price studies have explicit JEV opt-in. Added group selection, copy and paste, Escape cancellation and per-study overrides. Primary settings still supply defaults. VWAP sources and TPO periods have per-instance overrides. Confirm live feed coverage before signoff.
- R05. Drawing search, rename, favorites, multi-select, bulk visibility and lock, styles, ordering, coordinate editing for non-position tools and optional OHLC snapping. Trendlines extend right. Lines and rectangles support directional close invalidation. Tile drawing transfer supports independent copies.
- R06. Objects opens grid, link, template and pin controls. Comparison tiles use the main BTC feed and timeframe with independent price scales. Drawing projections are read-only. Unlinking replay freezes the comparison horizon. Pin studies to stack, resize and reorder lower panes. Verify restored scales and cursor accuracy during pan and replay.
- R10. Developing HLC3 VWAP and estimated delta POC join POC and value trails. Profile split and composite span preserve sources. Fixed POC, value edges and delta POC labels track subsequent touches. Session ranges use local clocks and continuous 1m, 5m or 15m bars. Classification describes closed-bar extensions, two-sided expansion, returns and consecutive closes outside initial balance.
- Local production build and TypeScript passed. Vitest passed 644 tests across 119 files. Three isolated Chromium demo tests in tests/ui/release-b.pw.ts passed. They checked saved records through 1D, 4H, 15m, 5m and reload, four panes, four charts, returning to one chart, grouped moves, undo, cancel, tile transfer and hiding a future drawing during fixture replay. These checks do not prove live calculations, replay isolation or pixel alignment. No production release claimed.

## Original acceptance checklist

1. R03 and R04. Inspect src/components/terminal/MarketStructureChart.tsx and storage btc-extra-anchors-v1. Existing Objects controls support extra anchored VWAP and fixed/developing profiles, independent timestamps, shared settings, optional bands, grouping, duplicate and unlink. Drawing shortcuts include Ctrl/Cmd drag and Ctrl+D. Preserve hydration fix. Finish independent settings and stable IDs across studies including Delta Profile, TPO and anchored CVD. Make JEV source selection explicit in the existing TypeScript pipeline around src/lib/amt/jev-level-watch.ts. Verify linked copies, cross-chart paste, cancel and undo. Default AVWAP to manual placement. Never silently change the source used for signals.
2. R05. Extend existing search, rename, color, ordering, visibility, locking, delete and restore to drawings consistently. Finish multi-select, favorites, presets, snapping, coordinate editing, extension and invalidation. Test dragging rectangles during fast pans.
3. R06. Build saved one, two and four chart layouts with independently selectable time, cursor, drawing, level and replay links. Preserve separate vertical scales. Support stacked CVD, Delta, TDI and Net Drift panes with resize, reorder, maximize and collapse. Check bidirectional crosshair, draggable TDI scale, gaps, compact controls and honest partial Drift coverage.
4. R10. Audit src/lib/indicators/volume-profile.ts and its causal prefix regression. Preserve original anchors. Finish developing POC, VAH, VAL, delta POC and VWAP history, untouched and tested levels, merge/split, daylight-saving-aware sessions, opening range, initial balance and auction classification. Label candle estimates. Keep 4H candle spacing uniform with VWAP active.

### Evidence and release gates

Historical baseline only. Prior session reported TypeScript passing and 639 Vitest tests across 117 files. Desktop demo checked two extra AVWAP IDs, persistence, independent movement and creation of a profile record. Rendering, numerical accuracy and full acceptance remain open. Re-run checks on current HEAD. Start with tests/ui/workspace-copies.pw.ts and r21-draft.pw.ts. Use isolated demo fixtures, block external and backend traffic, allow local development assets.

Test five anchors and three profiles across reload, timeframe changes and replay. Check linked duplication, undo, hidden objects, chart alignment and layout restoration. Compare daily, 4H, 15m and 5m against fixed inputs without future leakage. Capture screenshots and numerical assertions. Run full tests, type checks and production build. Verify preview against exact commit. Resolve regressions before merge. Deploy via existing Vercel project btc-terminal-codex, verify production alias, asset version and smoke tests. Record previous good deployment for rollback. PR preview alone proves no production change.

## Other work to preserve

- A partial. R01 optional snapshots and R02 manual email layout transfer have scaffolding. See docs/release-a-setup.md and supabase/migrations/20261210_workspace_capture.sql. Hosted sync remains deferred and unverified. R21 simulator supports staged long/short market, limit and stop sizing, draggable stops, fees, margin, net R and confirmation. Verify pending risk and cancellation. Finish partial fills, executable quotes, venue increments, replay isolation and journal integration.
- C. R07 reconcile Drift and redesign, R08 audit GEX assumptions and IV math, R09 timestamp original and migrating walls with competing strikes and OI changes, R17 volatility.
- D. R11 footprint, R12 tape and anchored CVD, R13 depth, R14 level visits, R15 JEV and TDI confluence, R16 alerts.
- E. R18 replay, R19 journal, R20 UI and release QA.
- Separate research branches remain planning only. See agent/order-flow-implementation for order flow implementation.md and agent/quant-models for quant-models.md. Keep outside this release.

After each bundle update this record and PR evidence with task IDs, implementation SHA, changed paths, passing and failing checks, screenshots, blockers and next action. Distinguish implemented, tested, previewed and deployed. Reconcile main status records at merge. Never mark deferred cloud tests passed.
