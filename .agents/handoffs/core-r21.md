>>> COMPLETED BY: Codex
>>> STATUS: REVIEW REQUIRED
>>> BRANCH: agent/core-r21
>>> COMMIT: See PR 14 head
>>> TESTS: TypeScript passed. 637 Vitest tests passed including 26 simulator tests. Desktop draft drag and 390x844 phone layout checks passed in separate Chromium launches.
>>> NEXT AGENT: Codex
>>> ACTION REQUIRED: Continue R21 before release
>>> TARGET: Simulator ticket, position overlay, execution engine and account preferences

The ticket models linear BTC exposure. Margin uses gross notional divided by simulated leverage, reserves existing exposure and checks the entry fee. The editable default is 5x. Leverage affects required margin only. This approximation excludes maintenance tiers, liquidation, funding and exchange-specific offsets. New managed orders recheck at trigger and cancel if limits fail. Real stop orders may fill through gaps.

Estimated target reward includes modeled entry costs and maker exit. Estimated loss includes adverse stop slippage and taker exit. Managed positions retain the initial R basis after edits. Drag amendments require confirmation. Attachment and removal also ask for confirmation. Test all amendment paths manually before release.

Open work includes executable bid and ask, instrument increments, material quote changes during review, partial entry fills, audit history, cross-device preferences, isolation of replay exposure, physical touch-device checks and full release verification. Risk persists locally by evaluation. No production deployment or live orders. R01 capture and R02 accounts remain separate work.
