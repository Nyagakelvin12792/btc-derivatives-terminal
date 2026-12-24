>>> COMPLETED BY: Codex
>>> STATUS: REVIEW REQUIRED
>>> BRANCH: agent/codex-major-walls
>>> COMMIT: d7e17742888aeb44b969b79ec557e87734cc3e4b
>>> TESTS: Production build with TypeScript, 981 Vitest tests and 5 V2 Chromium browser tests passed. Checked five simulated scenarios at 1050, 390 and 320 px.
>>> NEXT AGENT: Architect
>>> ACTION REQUIRED: Review live agreement between selected expiry contracts and the strike totals before merging.
>>> TARGET: src/lib/options/major-walls.ts, src/components/terminal/MajorWalls.tsx, src/components/terminal/WallExplanation.tsx

Major Walls now shows call and put OI in BTC at the same strike, with independent 15-minute percentage changes. Signed Black-76 delta is OI-weighted within the displayed side across selected expiries. Its change is measured in delta units. Expand a row for both sides by expiry. Missing values and unmatched comparisons display a dash. The bias explanation includes these readings. Scoring, indicator settings and trading locks are unchanged. Checks used fixtures. Live accuracy and predictive power remain unverified.

>>> COMPLETED BY: Codex
>>> STATUS: REVIEW REQUIRED
>>> BRANCH: agent/codex-major-walls
>>> COMMIT: f1866efcf14733206fa97777443896cd55886612
>>> TESTS: TypeScript production build, 978 unit tests and 5 V2 Chromium tests passed. Checked close button, focus restoration, Escape and backdrop on desktop, sidebar and phone.
>>> NEXT AGENT: Architect
>>> ACTION REQUIRED: Review the live wording and liquidity coverage before release. Continue separate prospective validation.
>>> TARGET: src/components/terminal/MajorWalls.tsx and WallExplanation.tsx

The Why this bias? dialog reads the same focused strikes, completed price bars and flow data as the panel. It explains the recent test, signed flow, positioning changes, loss of two-close confirmation and next displayed level. No external explanation service, model change or execution path is involved. The illustrated scenarios are simulated.

>>> COMPLETED BY: Codex
>>> STATUS: REVIEW REQUIRED
>>> BRANCH: agent/codex-major-walls
>>> COMMIT: a7d04226439fe481cac282882b709026013a6e56
>>> TESTS: Production build with TypeScript passed. All 978 Vitest tests and 5 Chromium V2 browser tests passed, including a simulated put bounce, desktop, phone and chart rail.
>>> NEXT AGENT: Architect
>>> ACTION REQUIRED: Review live feed coverage, then test conditional outcomes prospectively before inferring predictive skill. Keep execution and alerts isolated.
>>> TARGET: src/lib/options/major-walls.ts, src/components/terminal/MajorWalls.tsx, src/app/api/options/net-drift/route.ts

The live Call Walls entry opens Major Walls. Gross gamma ranks each side separately using the current expiry scope and saved wall counts. The original call comparison and v1 forward test remain under the disclosure. Their results evaluate only the old rules.

The 15-minute options window and Binance CVD change end at the same completed minute. Delta Flow is an estimate using the trade IV, remaining time and index as a zero-carry forward proxy. It omits combos and blocks. Net Drift retains these for premium parity. The panel suppresses incomplete Delta Flow. Exact-strike OI, gross DEX and gross GEX changes require matching snapshots and reset on gaps and settlement. The data stays in memory while the live terminal is open. These positioning measures describe the level and cannot reveal dealer direction.

A tested wall takes priority over pressure, with a correct-side approach and two subsequent one-minute closes beyond a 0.1% band. Otherwise, use the nearest displayed call above and put below spot when available. Conflicts and missing evidence can lead to abstention. The 20% imbalance and three-print minimum are experimental. No predictive accuracy, probability, execution or automation is implied.

>>> COMPLETED BY: Codex
>>> STATUS: REVIEW REQUIRED
>>> BRANCH: agent/codex-v2-institutional
>>> COMMIT: 84a48a3e7e74ee9b91c0d027e9bf633805bd1868
>>> TESTS: Production build passed with TypeScript. 969 Vitest tests and 4 V2 browser tests passed. Browser checks included positive exact-strike flow against a negative neighboring strike on mobile.
>>> NEXT AGENT: Architect
>>> ACTION REQUIRED: Review the frozen experimental rules, coverage gates, and forward evaluation before considering any claim of predictive validity.
>>> TARGET: docs/ai-coordination/CALL-WALL-BIAS-V1.md, src/lib/options/wall-confluence.ts, src/app/api/options/net-drift, src/components/terminal/InstitutionalDesk.tsx

The full Call Walls table shows signed 15-minute premium at each exact strike within the active expiry selection. The new field is independent of the existing Net Drift pane. Forward counts stay on the browser, grouped by venue, expiry and ranking metric. The minute archive lacks strike information. The checks establish functional correctness only. Execution and auto-paper locks remain unchanged.

>>> COMPLETED BY: Codex
>>> STATUS: REVIEW REQUIRED
>>> BRANCH: agent/codex-v2-institutional
>>> COMMIT: a2bd46d0bacfe0aa5183dd3ba4cbffff30d21f06
>>> TESTS: Production build, 965 Vitest tests, 4 V2 browser checks passed.
>>> NEXT AGENT: Architect
>>> ACTION REQUIRED: Review live 15-minute warmup, leader reset on gaps and seven-day sample counts.
>>> TARGET: Call Walls table and wall-trend

The tracker accepts only the strike and value fields it uses so test fixtures and full live rows share the same type. The table tracks gross call GEX per strike in the current browser tab. The selected ranking metric defines the leader. Settlement, scope changes and gaps over 90 seconds reset tracking. Hold rates use the existing observed tests. No Net Drift signal, study settings or execution changes.

>>> COMPLETED BY: Codex
>>> STATUS: REVIEW REQUIRED
>>> BRANCH: agent/codex-v2-institutional
>>> COMMIT: c2ce68a98ea3fd144b596d8d5aa0c152c2044e52
>>> TESTS: Production build and TypeScript passed. Vitest passed 963 tests in 170 files. Eleven targeted Chromium checks passed including desktop, mobile, saved layout migration, and observed vs proxy wall events.
>>> NEXT AGENT: Architect
>>> ACTION REQUIRED: Review Chart and Call Walls, the saved Options Lab metric and count, and historical coverage per strike in the preview. Compare original TDI and CVD and verify order flow access before merge.
>>> TARGET: src/app, src/components/terminal, src/components/dashboard, src/lib/dashboard, src/lib/options/call-walls.ts, tests/ui

This revision supersedes the surface, footprint, TDI candle and large trade display requests in the previous handoff. TDI and LowerStudyPane match the main baseline. CVD, independent VWAP and volume profile instances, tape, liquidations and depth remain. Volume-at-price data still feeds the existing analytics. The paper-only controls and indicator calculations are unchanged.

The main tabs are Chart and Call Walls. More opens Macro and Journal. Old map selections restore into Call Walls. The compact panel follows the saved count and metric. The expanded table initially compares the eight highest ranked call strikes. Strength divides each value by the leader and scales it to 100. Held uses confirmed, matching call-strike OBSERVED_OI hourly events from the last seven days for the same expiry bucket. Missing history, exact expiries, replay and demo provide no hold estimate. The result is descriptive and has no predictive calibration.

>>> COMPLETED BY: Codex
>>> STATUS: REVIEW REQUIRED
>>> BRANCH: agent/codex-v2-institutional
>>> COMMIT: bb8fb8a94d302b24ea970560d46aa94d4d954b83
>>> TESTS: TypeScript and production build passed, 967/967 Vitest tests passed. Five Chromium checks passed including D1.12, D1.13, both V2 cases and a local desktop/mobile layout check.
>>> NEXT AGENT: Architect
>>> ACTION REQUIRED: Review study independence and zoom at different timeframes. Validate exchange connectivity on the preview, including Binance perpetual forceOrder snapshots. Browser checks used controlled events. No live execution or JEV policy change.
>>> TARGET: src/components/terminal, src/lib/orderflow, src/lib/binance/liquidity-surface-contracts.ts, tests/ui/v2-terminal.pw.ts

The V2 shelf creates independent anchored studies. The base layers and existing saved anchors are retained. New profile ranges start in separate visible sections with price pills off to reduce collisions. Users can change their coordinates and style. The TDI fast series uses OHLC projections of the prior Wilder state, with original close values and signal, baseline and volatility bands. CVD stays candlestick.

The heatmap keeps Bid / Ask by default and adds Thermal depth. Trade bubbles use the tape window, percentile and USD floor. Diamonds are sampled BTCUSDT forced orders, not a complete liquidation history. Trade replay footprints use up to 10,000 observations through the cursor. Bars spanning a gap display the last continuous segment and a partial label. Review only, no merge or production deployment.

>>> COMPLETED BY: Codex
>>> STATUS: COMPLETE
>>> BRANCH: agent/codex-drift-interaction
>>> COMMIT: 9550428
>>> TESTS: 618 passed, production build passed. Chromium verified both cursor directions and intrabar price guide placement.
>>> NEXT AGENT: Architect
>>> ACTION REQUIRED: Verify production. Watch uses current options levels only, two adjacent index samples and rising premium. No historical signal attribution.
>>> TARGET: PR #8

>>> COMPLETED BY: Codex
>>> STATUS: COMPLETE
>>> BRANCH: agent/gemini-task-01-net-drift-sync
>>> COMMIT: bcfd89a
>>> TESTS: 617 passed, production build passed. Chromium fixture verified delayed load, expanded width at 390/1100/1440 px, DPR 2 and Zoom both callback.
>>> NEXT AGENT: Architect
>>> ACTION REQUIRED: Verify production deployment. History remains bounded. Replay requires a snapshot available by cursor time.
>>> TARGET: PR #6

# CODEX HANDOFF REPORT — UX16.2 ASSEMBLED RELEASE CANDIDATE

>>> COMPLETED BY: Codex
>>> STATUS: REVIEW REQUIRED
>>> BRANCH: codex/ux16.2-true-flow
>>> COMMIT: c8e7072
>>> TESTS: PASS — full Vitest 47 files/305 tests; TypeScript 0 errors; scoped ESLint 0 warnings/errors; Next.js 16.4.2 webpack production build passed; full UX16 Playwright 38 passed/2 intentional mobile skips
>>> NEXT AGENT: Architect
>>> ACTION REQUIRED: Review the assembled UX16.2 shadow release candidate and production configuration; record Architect acceptance separately from tested evidence
>>> TARGET: UX16.2 calculations/runtime, corrected independent oracle, true-flow presentation, project-control dashboard and usage ledger

## Checkpoint result

- Added one canonical pure derivation path for gap-safe true CVD segments,
  footprint cells, and captured-trade volume profile.
- Reconciles buy/sell BTC, buy/sell notional, total notional, delta, and trade
  count from the same accepted tape.
- Resets CVD at aggregate-ID gaps and reconnect boundaries rather than drawing
  through unknown history.
- Keeps footprint imbalance flags disabled; imbalance remains UX16.4.
- Adds deterministic POC and 70% value-area expansion with lower-price tie
  handling.
- Adds bounded incremental session aggregation that stores derived bars/profile
  rows instead of raw trades.
- Emits canonical `TRUE_FLOW_SNAPSHOT` worker events and exposes the latest
  snapshot through aggregate-trade feed state.
- Proves session totals remain complete when the raw tape retains only its most
  recent event.
- Fails closed with a sanitized derivation-limit error rather than silently
  dropping rows, cells, bars, or segments.
- Treats every reconnect-created segment split as gapped profile coverage even
  when a synthetic fixture supplies `gapCount: 0`.
- Validates session inputs and checks limits transactionally before mutating
  derived state.
- Adds schema-validated project progress and usage/spend snapshots plus a
  read-only no-store `/api/project-control` endpoint.
- Preserves unknown and subscription usage as `UNREPORTED`; it does not infer
  token counts or confirmed zero cost.
- Updates the UX16 plan with the institutional-context implementation order and
  parallel-agent ownership boundaries.

## Verification evidence

- `npx vitest run`: **47 files, 305 tests passed**.
- `npx tsc --noEmit`: **passed**.
- Scoped ESLint over all changed source, dashboard, and browser files: **zero
  errors and warnings**.
- `npx next build --webpack`: **passed**, including `/project-control` and
  `/api/project-control`.
- `npx playwright test --config=playwright.ux16.config.ts`: **38 passed, two
  intentional desktop-only mobile skips**.
- `npm run build`: unable to use Turbopack because `node_modules` is a junction
  to another worktree; Turbopack's hermetic resolver rejects dependencies
  outside this workspace root.

## Assembled review result

1. Antigravity's uncommitted draft was preserved at `cfb2ef5` and corrected
   after integration. Its true-flow presentation and `/project-control`
   dashboard are wired and tested.
2. DeepSeek's uncommitted draft was preserved at `c64f006`; its incorrect
   hand totals, reconnect fixture and unverified matrix claims were replaced
   in `9da7073` by 16 auditable scenarios and 21 executable tests.
3. The lower CVD chart uses the current uninterrupted segment on the existing
   timestamp grid, preserving linked chart coordinates without drawing data
   before capture.
4. The dashboard exposes implemented, tested and Architect-accepted progress
   separately. Unknown agent usage remains `UNREPORTED`, not a zero-cost claim.
5. The full UX16 browser suite passed 38 tests with two explicit desktop-only
   skips on mobile. Production alias verification remains a release step.

DeepSeek compatibility note: any pre-`dea002c` reconnect fixture that expected
`CAPTURED_EXACT` across a reconnect must be updated to
`CAPTURED_WITH_GAPS`; CVD segmentation was already discontinuous.

## Boundary retained

No UX16.3 liquidity surface, UX16.4 imbalance/persistence/add-pull,
UX16.5 absorption/divergence, UX16.6 setup grading, UX16.7 AI decision, broker
route, credential, or live execution path was added.

## 2026-11-06 independent UX16–UX17 audit handoff

>>> COMPLETED BY: Codex
>>> STATUS: REVIEW REQUIRED
>>> BRANCH: agent/codex-ux16-ux17-audit
>>> COMMIT: d3a75f7
>>> TESTS: 64 Vitest files / 417 tests passed; TypeScript passed; build passed; UX17 Playwright 3 passed / 1 mobile skip; ESLint 26 source errors and 103 warnings; synthetic snapshot benchmark 165 ms at 5,000 trades
>>> NEXT AGENT: Architect
>>> ACTION REQUIRED: Review P0 data-integrity findings and the file-organization plan; decide correction ownership and acceptance gates before merging audit branch
>>> TARGET: docs/audit/UX16_UX17_INDEPENDENT_AUDIT_2026-11-06.md, docs/audit/FILE_ORGANIZATION_PLAN.md, docs/README.md

Audit source code was not modified. Existing untracked `test_position_box.js`
belongs to the user and was preserved. No deployment or remote push was made.
