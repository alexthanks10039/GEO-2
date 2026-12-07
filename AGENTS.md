# AGENTS.md — how humans and AI agents work on Малая геодезия

## Goal
**Малая геодезия** is a geodesy service site (Almaty / Kazakhstan, prices in ₸): service catalog, cases, knowledge base,
partners, and the main funnel — a 4-step calculator → lead (`POST /api/leads`) → Telegram notification to operators.
Studio (`/studio`) is the internal CMS + Puck visual editor. Prioritize reliable lead conversion, geospatial
workflows and clear UX over generic AI features.

## Stack (verified 2026-11-17)
Next.js 16 (App Router, Turbopack) · React 19 · TypeScript 5.9 strict · plain CSS · Three.js · lucide-react ·
`@puckeditor/core` 0.23 · PostgreSQL via `pg` (no ORM, SQL migrations `db/migrations/`) · Vercel (+ Blob, Cron) ·
Node 24 (`engines`). `prisma/schema.prisma` is **dead legacy** (Prisma is not installed and the models do not match
the SQL schema) — do not use it.

Architecture overview: `docs/ARCHITECTURE.md`. Generated code map: `docs/ai/PROJECT_MAP.md`.

## Agents and ownership
Definitions live in `.claude/agents/`. One owner per area; cross-area changes go through the Orchestrator.

| Agent | Owns | Must not |
|---|---|---|
| **Orchestrator** (main session + `orchestrator` subagent for planning/acceptance) | task split, dependencies, architecture, acceptance, `docs/PROJECT_STATUS.md`, `docs/ROADMAP.md` | write product code; accept unverified work |
| **qa-reliability** | `tests/**`, test configs, `docs/QA_CHECKLIST.md` | weaken checks to get green |
| **ui-ux-specialist** (independent from QA/engineering) | CSS, visual states, a11y, responsive, themes, motion, `docs/ux-audit/` | change data/API contracts |
| **frontend-engineer** | pages, components, client/server boundaries, `lib/content-model.ts` | touch SQL/migrations |
| **backend-data-engineer** | `app/api/**`, `lib/db·cms·telegram*·rate-limit·admin-auth`, `db/migrations/`, scripts | change UI without UI/UX review |
| **devops-engineer** | `.github/workflows/`, `vercel.json`, `next.config.ts`, package/lockfile, `docs/INCIDENTS.md` | deploy to production without owner approval |

## Workflow (every non-trivial change) — `/task <description>`
1. Orchestrator takes the task, finds context (`context_pack` / `npm run ai:context`), checks `docs/ROADMAP.md`.
2. Plan: owners, files, order, dependencies, risk, verification, Definition of Done.
3. Owner studies the affected code (`search_code`, `read_lines`, PROJECT_MAP) and implements a small, focused change.
4. Owner runs `npm run check` and reports evidence.
5. **QA** runs the relevant gates and adds a regression test that fails on the old code.
6. **UI/UX** reviews anything user-visible (both themes, 375/1440, keyboard, reduced motion, axe).
7. **Orchestrator acceptance**: re-runs the evidence; ACCEPT or REJECT with actionable file:line issues.
   Rejected work goes back to step 3. Nobody bypasses a failing check to "finish".
8. Integration: CHANGELOG + ROADMAP status + PROJECT_STATUS; `npm run ai:index`.
9. **DevOps** readiness (`/release-check`). Production deploy only with the owner's explicit approval.

## Definition of Done
- `npm run typecheck`, `npm run lint` (ESLint ratchet: `eslint-suppressions.json` may only shrink, `--max-warnings 16`
  may only go down), `npm run test:unit`, `npm run build` pass; E2E/integration pass when the area is covered.
- A bug fix has a regression test. A schema change has a new migration + backup/rollback note + integration test.
- No `any`, no `eslint-disable`, no `.skip/.only`, no lowered thresholds, no secrets in code or logs.
- Docs updated (CHANGELOG, ROADMAP status; PROJECT_MAP regenerated if structure changed).

## Engineering rules
1. Inspect the relevant files (use the index), prefer small focused changes, preserve the visual language.
2. Never invent APIs, env vars, DB fields, prices or deployment status. Calculator prices are preliminary product logic.
3. Strict TS; untrusted input is `unknown` + narrowing. Public API errors: `{ ok:false, code, message, requestId }`.
4. Public pages read content via `lib/content-source.ts` (`getVisibleContent`/`getVisibleBySlug`: published for visitors,
   drafts for editors in Draft Mode) + `lib/content-model.ts` normalizers. Seed `lib/data.ts` is only a fallback.
   Text that editors may change in place is marked `data-edit-field` (+ `INLINE_FIELDS` in `lib/edit-context.ts`).
   Puck blocks get CMS data from `metadata`, never import catalog data directly. Puck block types and props are stored
   in published JSON — never rename/remove them. Reference for Puck and all site editing: `docs/PUCK.md`
   (MCP tool `puck_guide`); update it together with the editing code.
5. Data safety: never overwrite user data (insert `DO NOTHING` + retry), concurrent updates in SQL, forward-only migrations.
6. Client components: no heavy work on the main thread, Three.js must dispose everything, respect `prefers-reduced-motion`,
   keep 375px working, both themes readable (text on `--acid` stays dark).
7. Don't add a dependency when the stack can do it. CSS: search for an existing rule before adding an override.
8. Leads: ids `GEO-YYMMDD-XXXXXX` (Telegram `callback_data` ≤ 64 bytes), price recomputed on the server, durable
   storage in `geo_leads` when `DATABASE_URL` is set (without it leads live only in memory — dev only).

## Verification commands
```bash
npm ci                         # reproducible install from package-lock.json
npm run check                  # typecheck + lint + unit + build
npm run test:e2e               # Playwright desktop+mobile + axe (after build)
TEST_DATABASE_URL=postgres://… npm run test:integration   # disposable PostgreSQL only
npm run ai:index -- --check    # PROJECT_MAP freshness
```

## Product roadmap
1. Calculator polish and reliable lead conversion  2. Interactive map  3. Site selection / geospatial binding
4. PostGIS  5. Technology-selection wizard  6. Technology comparison  7. Three.js / 3D expansion
8. AI / pgvector — only after the commercial/geospatial core is solid.
Engineering recovery plan with priorities: `docs/ROADMAP.md`.

## Visual direction
Technical/geospatial, restrained, dark with acid accent, high information density, responsive.
Animated geospatial visuals on the homepage. No planets or decorative space imagery.

<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->
