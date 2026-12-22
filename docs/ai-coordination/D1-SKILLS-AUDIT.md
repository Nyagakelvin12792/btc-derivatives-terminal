# Release D.1 — Local Skills Discovery & Audit (`D1-SKILLS-AUDIT.md`)

**Branch**: `agent/gemini-d1-workspace`
**Baseline SHA**: `49c85ee8d77f30d097fea7c772992e9bd9e40e29`
**Audit Date**: 2026-12-13 UTC

---

## 1. Inspected Skill Locations

All registered IDE, user-global, and repository-local skill/rule locations were inspected cleanly (no external services or private credentials accessed):

| Scope | Path | Present | Notable Discovered Skills / Rules |
| :--- | :--- | :--- | :--- |
| Global `.agents` | `~/.agents/skills/` | Yes | `ui-ux-pro-max`, `frontend-design`, `web-design-guidelines`, `react-component-performance`, `nextjs-best-practices`, `ui-skills`, `tailwind-design-system`, `wcag-audit-patterns`, `playwright-skill`, `design-taste-frontend`, `baseline-ui`, `fixing-accessibility`, `fixing-motion-performance`, `zustand-store-ts`, `mobile-design`, `react-patterns`, `performance-profiling`, plus backend/specialized skills |
| Global Antigravity built-in | `~/.gemini/antigravity/builtin/skills/` | Yes | `agy-customizations`, `antigravity_guide`, `permissioned-github`, `run-workflow`, `swarm_*` |
| Global `.gemini` skills | `~/.gemini/antigravity/skills/` | No | Directory absent |
| Global `.gemini` config | `~/.gemini/config/skills/` | Yes | `ui-ux-pro-max-skill`, `agency-ui-designer`, `agency-ux-architect`, `agency-accessibility-auditor`, `agency-frontend-developer`, `building-data-apps` |
| Global `.claude` skills | `~/.claude/skills/` | Yes | `design-md`, `react-components`, `shadcn-ui`, `stitch-*`, `taste-design`, `browser-automation` |
| Global `.codex` skills | `~/.codex/skills/.system/` | Yes | `imagegen`, `openai-docs`, `plugin-creator`, `review-agent`, `skill-creator`, `skill-installer` |
| Repo `.agents` | `.agents/` | Yes | `.agents/rules/triad.md`, `.agents/TRIAD_SYSTEM_PROMPT.md`, `.agents/handoffs/*`, `.agents/reference/RENDERER_VISUAL_RULES.md` |
| Repo alt roots | `.agent/`, `.claude/`, `.gemini/`, `.codex/`, `.cursor/`, `skills/` | No | Absent in repository |

---

## 2. Skill Selection & Exclusion Matrix

| Skill Name | Location | Purpose | Applicable Capabilities | Status | Reason for Selection / Exclusion | Tasks Applied | Evidence of Application |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| `ui-ux-pro-max` | `~/.agents/skills/ui-ux-pro-max/` (`SKILL.md` + `scripts/search.py`) | Design intelligence & accessibility checklists | Executed `scripts/search.py "financial trading terminal candlestick chart dark mode" --design-system -f markdown`; enforces WCAG AA/AAA `>= 4.5:1` light/dark contrast, SVG-only icons (no emojis), `cursor-pointer`, 150–200ms transitions, `prefers-reduced-motion`, z-index hierarchy | **Selected** | Directly anchors WCAG AA light-mode contrast fixes and icon/interaction standards (with repo's `Inter + IBM_Plex_Mono` overriding generic font suggestion) | `D1.01–D1.10` | Ran CLI design-system query in `D1.01`; applied light/dark token contrast rules in `D1.02` CSS variables |
| `baseline-ui` | `~/.agents/skills/baseline-ui/SKILL.md` | Strict UI baseline preventing AI slop | Enforces `tabular-nums`, `h-dvh` instead of `h-screen`, fixed z-index scale, reuse of Radix primitives (`@radix-ui/*`), no unrequested gradients/glows, `<= 200ms` transitions, compositor-only (`transform`, `opacity`) motion | **Selected** | Prevents bloat, preserves calm financial aesthetic, aligns directly with Section 7–8 requirements | `D1.02–D1.10` | Enforced in `D1-DESIGN-SYSTEM.md`, `globals.css` tokens, and refactored drawers/menus |
| `design-taste-frontend` | `~/.agents/skills/design-taste-frontend/SKILL.md` | Senior visual density & anti-card hardening | Cockpit density discipline (`VISUAL_DENSITY >= 8`): eliminate boxed card overuse, separate via 1px dividers/whitespace, single neutral palette, full loading/empty/error states | **Selected (Filtered)** | High-density cockpit guidance fits trading workstation; overridden where it conflicts with repo rules (we KEEP `Inter` + `IBM_Plex_Mono` and zero perpetual motion loops) | `D1.02, D1.04–D1.08` | Applied 1px hairline separations and removed padded box clutter across Setup Card & sidebars |
| `tailwind-design-system` | `~/.agents/skills/tailwind-design-system/SKILL.md` | Centralized Tailwind v4 tokens & theming | CSS custom properties across dark/light themes, semantic component states | **Selected** | Matches Tailwind v4 `@theme inline` architecture in `src/app/globals.css` | `D1.02–D1.10` | Unified CSS variable tokens + theme-aware helpers in `D1.02` |
| `fixing-accessibility` & `wcag-audit-patterns` | `~/.agents/skills/fixing-accessibility/SKILL.md`, `~/.agents/skills/wcag-audit-patterns/SKILL.md` | WCAG 2.2 compliance & keyboard access | Native `<button>`, `aria-label` on icon buttons, `aria-expanded` on disclosures, Escape handling, visible `:focus-visible` outlines, color + symbol/text non-color cues | **Selected** | Essential for D1 accessibility pass and chart overlays where hover-only or color-only states fail keyboard/touch/WCAG AA | `D1.02–D1.10` | Applied to Objects button, Gamma badge, JEV Setup Card, Studies legend (`:focus-within` + tap), and `@axe-core/playwright` check |
| `react-component-performance` | `~/.agents/skills/react-component-performance/SKILL.md` | Render isolation & profiling | Isolate ticking clocks (`UtcClock`, `NewYorkClock`) and high-frequency cursor hover (OHLC) into leaf components/refs; `memo` + stable callbacks | **Selected** | Critical to keep chart crosshair/hover & 1s clock ticks at ~60 FPS (`<= 16.7ms`) without re-rendering parent trees | `D1.01, D1.05, D1.09, D1.10` | Verified OHLC top-bar leaf isolation via `hover-bus`/refs; recorded before/after FPS & layout counts |
| `fixing-motion-performance` & `performance-profiling` | `~/.agents/skills/fixing-motion-performance/SKILL.md`, `~/.agents/skills/performance-profiling/SKILL.md` | Compositor motion & runtime profiling | Avoid layout thrash (no DOM read/write interleaving), batch pointer updates with `requestAnimationFrame`, profile idle FPS, drag layouts, and JS heap before editing | **Selected** | Directly enforces Section 15 performance budgets and empirical proof in `D1-PERFORMANCE.md` | `D1.01, D1.04–D1.10` | Captured baseline & post-Run-1 CDP `LayoutCount`, FPS, crosshair latency, toolbar click latency |
| `nextjs-best-practices` | `~/.agents/skills/nextjs-best-practices/SKILL.md` | Next.js App Router conventions | Respect Client vs Server boundary (`use client` leaves only where needed, dynamic import for heavy WebGL Three.js components) | **Selected** | Complements local Next.js 16.4.6 docs in `node_modules/next/dist/docs/` required by `AGENTS.md` | `D1.01–D1.10` | Audited `CalmMarketTerminal.tsx` dynamic WebGL import & SSR-safe `useSyncExternalStore` guards |
| `zustand-store-ts` & `react-patterns` | `~/.agents/skills/zustand-store-ts/SKILL.md`, `~/.agents/skills/react-patterns/SKILL.md` | Narrow selectors & composable state | Individual / `useShallow` Zustand selectors to prevent whole-shell re-renders, backward-compatible persisted state | **Selected** | Protects chart responsiveness when toggling drawer/legend/density states | `D1.04–D1.10` | Enforced narrow selectors for `studyLegendCollapsed`, density mode, and sidebar state |
| `mobile-design` | `~/.agents/skills/mobile-design/SKILL.md` | Touch-first responsive design | Min touch targets (`>= 44px` effective mobile tap hit areas), single active mobile drawer, no hover-only critical controls, zero horizontal page overflow (`scrollWidth <= innerWidth`) | **Selected** | Required for `390x844` phone acceptance across D1.01–D1.10 | `D1.01, D1.03–D1.10` | Audited all 8 viewports including `390x844` & `768x1024`; ensured single-drawer mutex & touch study controls |
| `playwright-skill` & `web-design-guidelines` | `~/.agents/skills/playwright-skill/SKILL.md`, `~/.agents/skills/web-design-guidelines/SKILL.md` | Browser automation & visual regression | Multi-viewport desktop + mobile screenshot & bounding-box checks with console/pageerror gating | **Selected** | Drives empirical reproduction & verification scripts each round | `D1.01, D1.03–D1.10` | `tests/ui/d1-workspace.pw.ts` + baseline capture suite |
| `frontend-design` | `~/.agents/skills/frontend-design/SKILL.md` | Expressive editorial/brutalist websites | Creative display fonts, asymmetric editorial grids, dramatic reveal choreography | **Excluded** | Explicitly conflicts with Section 7–8 requirements (`Inter` + tabular mono financial workstation, minimal noise, calm chart-first workbench) | — | Excluded after reading full `SKILL.md` |
| `shadcn-ui` (migration) | `~/.agents/skills/shadcn-ui/` | Component library migration | Scaffolds/migrates to full shadcn component set | **Excluded** | Project already uses `@radix-ui/react-*` primitives directly; rewriting UI library violates minimal-diff & preservation scope | — | Excluded to avoid unnecessary churn |
| `ui-skills` | `~/.agents/skills/ui-skills/SKILL.md` | High-level stub skill | Pointer to external repository constraints | **Excluded** | Superseded by full actionable rules in `baseline-ui` and `ui-ux-pro-max` | — | Audited and documented |

---

## 3. Repository & Framework Rules Verified
- **Triad Ownership (`.agents/rules/triad.md`, `AGENTS.md`)**: Antigravity owns UI components, responsive layout, Tailwind/CSS tokens, WebGL/canvas integration, Vitest/tsc/Playwright verification. Protected math (`src/lib/quant/`, `src/lib/deribit/`, `src/app/api/deribit/`) remains untouched.
- **Next.js 16.4.6 Local Docs (`node_modules/next/dist/docs/01-app/01-getting-started/`)**: Verified `05-server-and-client-components.md` (`'use client'` interactive leaves, SSR hydration guards) and `11-css.md` (`@tailwindcss/postcss` + `@import "tailwindcss"` in `src/app/globals.css`).
