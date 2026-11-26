# Deployment & Verification Operations (`UX21`)

---

## 1. Local Build & Test Gates

Run from `C:\Users\HP\Videos\btc-terminal-release-ux162`:

```powershell
# 1. TypeScript strict compilation
npx tsc --noEmit

# 2. Full Vitest suite (math, indicators, SVAF macro, Jev M-8, causal backtester, project-control)
npx vitest run

# 3. Production Next.js build
npm run build
```

---

## 2. Live 60 FPS Chromium CDP Benchmark Targets

Verified against production build (`npm run start -- --port 3000`):

- **Console Integrity:** Zero runtime `console.error` or uncaught `pageerror` events across Dark & Light themes and all 4 workspaces (`Chart`, `Options & 3D`, `Macro`, `Footprint`).
- **Frame Timing (`requestAnimationFrame` + CDP `Performance.getMetrics`):**
  - `idleFps >= 55`
  - `dragScriptMs < 80 ms` across continuous 600ms canvas pan drag
  - `dragDeltaLayouts <= 6` during continuous chart interaction
- **API & WebGL Readiness:** `/api/macro/svaf` and `/api/options/iv-walls/history` return `HTTP 200`; Three.js GLSL shader surface compiles and mounts cleanly without WebGL errors.

---

## 3. Supabase & Vercel Production Cron

- **Supabase Project ID:** `tyqecjhsjjnhtghdgzeo` (`eu-north-1`).
- **Schema Tables:** `public.iv_wall_snapshots`, `public.macro_observations`, `public.jev_decisions_and_paper_ledger` (all RLS-enabled with public read policies).
- **Vercel Cron (`vercel.json`):** Executes `GET /api/cron/snapshot-market` daily at 00:00 UTC (`0 0 * * *`, Vercel Hobby-compliant) to snapshot Deribit IV Walls across `ALL`, `7D`, `14D`, `30D` buckets and store macro observations, complemented by opportunistic hourly upserts on live `GET /api/options/iv-walls/history` traffic.
- **Production URL (Primary Alias):** `https://beatcoin-terminal.vercel.app` (aliased to the `kelvin12792/btc-terminal-codex` production deployment)
- **Production URL (Default Project Alias):** `https://btc-terminal-codex-kelvin12792.vercel.app`
