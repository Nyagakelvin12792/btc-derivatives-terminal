>>> COMPLETED BY: Codex
>>> STATUS: REVIEW REQUIRED
>>> BRANCH: agent/core-r21
>>> COMMIT: a74f29e4e29344e9a28fc2fe96a86da4d0b40c9a
>>> TESTS: TypeScript passed. 23 simulator tests passed. Desktop demo drag verified before the pending cancellation extension. Browser drag reduced size from 0.1414 to 0.1135 BTC.
>>> NEXT AGENT: Codex
>>> ACTION REQUIRED: Continue R21. Verify full browser matrix before merge.
>>> TARGET: SimulatorOrderTicket, OrderDraftOverlay and prop-firm-engine

Risk persists locally per evaluation. New managed drafts reserve modeled exposure and cancel at trigger when the budget fails. This simulation assumption understates real stop gap exposure. Legacy orders retain legacy semantics.

Open work includes executable bid and ask, margin and venue increments, net reward, explicit material-change review, amendments, partial fills, cross-device accounts and mobile testing. Check independent replay versus live exposure, gap stress and post-fill protection. No live brokerage. R01 capture and R02 accounts remain separate work. Roll back by reverting the two implementation commits together.
