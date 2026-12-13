>>> COMPLETED BY: Codex
>>> STATUS: REVIEW REQUIRED
>>> BRANCH: agent/release-d-crosshair
>>> COMMIT: 5ccbc8be16d6df0f2d629208c837c49f23e5c579
>>> TESTS: Build, TypeScript, 699 Vitest tests, eight Chromium scenarios including delayed candle arrival under pointer
>>> NEXT AGENT: Architect
>>> ACTION REQUIRED: Recheck the public chart during delayed startup. Keep real-device and live WebSocket acceptance open.
>>> TARGET: Crosshair synchronization on primary, comparison, footprint and lower charts

Follow-up to #26. The public chart failed twice during initial candle load when a synchronized pane had no first visible value. Require both coordinates before forwarding a pointer position. A temporarily empty default price scale skips that point. Other exceptions propagate. No feed or account configuration changes. Rollback by reverting this follow-up only. Release E remains next. See release-d.md for the original observations.
