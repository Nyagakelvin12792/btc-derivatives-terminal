# Beatcoin Derivatives Terminal — Documentation Hub (`UX21`)

Welcome to the clean, unified documentation tree for the **Beatcoin BTC Institutional Terminal**.

## Core Documentation

1. **[System Architecture](./architecture/system-architecture.md)**
   - Four-workspace Apple × Binance Pro × TradingView UI (`Chart`, `Options & 3D`, `Macro`, `Footprint`)
   - Dark / Light CSS design token architecture, `useShallow` + `useUx21Store` + `hover-bus` 60 FPS pipeline
   - WebGL2 GLSL Dealer Surface, Supabase persistence (`iv_wall_snapshots`, `macro_observations`, `jev_decisions_and_paper_ledger`), and hourly Vercel cron (`/api/cron/snapshot-market`)
2. **[Math, Indicators & Conventions](./math-and-indicators/formulas-and-conventions.md)**
   - Units, UTC / `America/New_York` evaluation conventions
   - Shifted-Origin Prefix-Sum AVWAP (`1σ / 2σ / 3σ`)
   - Inclusive 70% Volume Profile & Delta Profile
   - Complete Steidlmayer / Dalton TPO Engine (`IB`, `Single Prints`, `Poor H/L`, `nPOC`)
   - Deribit Black-76 Greeks (`GEX`, `Vanna`, `Charm`, OI-weighted `IV`) & Historical IV Walls
   - Causal Next-Bar Backtester, Politis-Romano Stationary Block Bootstrap, Deflated Sharpe Ratio (DSR), and PBO
3. **[Unified Strategy (`AMT-GEX-SVAF Unified v1`)](./strategy/amt-gex-svaf-unified.md)**
   - Shared `CognitivePacketV1` contract across Jev Trading Assistant & Pine/Python Backtester
   - Four observable gates (`GATE_1_MACRO`, `GATE_2_OPTIONS`, `GATE_3_AMT`, `GATE_4_ORDERFLOW`)
   - Watch Zones, Expected Reactions, clean native chart trade markers, and `LOCKED OFF` Auto-Paper safety guardrails
4. **[Deployment & Verification Operations](./operations/deployment-and-verification.md)**
   - Typecheck, Vitest suite, Next.js production build, Chromium CDP 60 FPS benchmark protocol, Supabase schema & Vercel cron operations

## Historical Archive

- **[UX15–UX20 Historical Archive](./archive/ux15-ux20/README.md)** — Archived planning documents, audit findings, UX15–UX20 acceptance records, and superseded root docs.
- **[Project State Ledger](../STATE.md)** — Top-level milestone and verification status ledger.
