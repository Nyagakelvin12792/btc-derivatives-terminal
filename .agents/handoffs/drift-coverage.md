>>> COMPLETED BY: Codex
>>> STATUS: REVIEW REQUIRED
>>> BRANCH: agent/drift-coverage
>>> COMMIT: Containing commit based on 44922f9
>>> TESTS: Vitest including verified suffix, missing older pages, cache overlap and tail coverage. Next production build and Chromium smoke scenarios.
>>> NEXT AGENT: Architect
>>> ACTION REQUIRED: Check production 0D response for bucketMs and coveredFromMs and verify both views.
>>> TARGET: Deribit history, Net Drift route, floating and lower panels

The API requests one-minute flow buckets and up to sixteen pages within a soft twelve-second budget. Reuse only overlapping recent BTC history on the same warm worker. This is a bounded cache without durable storage. The chart holds the last observed cumulative premiums through verified quiet minutes only. Unknown history remains blank. Keep all visual carry-forward points out of wall watches and calculations. Change on the floating panel subtracts the first visible premium readings without altering the BTC axis or underlying totals.
