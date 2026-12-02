>>> COMPLETED BY: Codex
>>> STATUS: REVIEW REQUIRED
>>> BRANCH: agent/codex-jev-level-watch
>>> COMMIT: dd9766a1d186e0dd901dffdba5a9404102c5c489
>>> TESTS: TypeScript PASS; Vitest 105 files / 578 tests PASS; production build PASS; focused context/component ESLint PASS. Browser acceptance remains BLOCKED: missing system Chromium and proxy-denied browser download.
>>> NEXT AGENT: Architect
>>> ACTION REQUIRED: Review PR #3, run browser acceptance with installed Chromium, inspect 1H/15m/5m/4H rendering, options freshness/expiry transitions and live trade continuity, then paper-observe before merge. No automatic deployment.
>>> TARGET: docs/strategy/JEV_LEVEL_WATCH_REVIEW.md; src/lib/amt/__tests__/jev-options-context.test.ts; tests/ui/jev-level-watch.pw.ts

JEV consumes shared chart levels and frozen AMT visits with one-hour studies and fixed completed-15m confirmation. It now also watches observed call/put concentrations and upper/lower 1x/2x IV expected-move boundaries. Source snapshot timestamps and expiry buckets freeze with visit contributors. Stale, future, demo, mismatched-expiry and default-IV fallback inputs cannot create options watches.

Net Drift supplies positive/negative/balanced signed-premium context, actual latest-print freshness, bucketed sample boundaries, nearby current options levels and directional support/conflict explanations. It cannot qualify or veto an entry. Delayed OI, mixed-maturity IV estimation, unverified drift trade-expiry filtering and spread/hedge ambiguity remain explicitly labelled. A moved wall does not rewrite the active frozen visit. Expiry changes restart observation.

Observations remain transient and require an open chart. Replay qualification, durable event history and historical IV/legacy AOI reconstruction remain outside this branch. No automatic execution. Thresholds remain uncalibrated. Main and production are unchanged.
