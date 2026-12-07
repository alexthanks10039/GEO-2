# Brief: find every defect in the site editor (Studio, CMS, Puck, Edit Mode)

Date: 2026-12-01. Repo: `F:\Малая геодезия\malaya-Geodesia-main` (Next.js 16 App Router, React 19, TS strict,
PostgreSQL via `pg`, Vercel Blob). Read `AGENTS.md` and `CLAUDE.md` first. No git history exists.

## You are a read-only reviewer
Do NOT edit, create or delete any file. Do NOT run `npm run dev`, builds, migrations or anything that writes.
You may read files and run read-only commands (grep, cat, `npx tsc --noEmit` is allowed). Never read `.env*`.

## Scope — "the editor" is everything an editor (site owner) uses to change the site
- Studio shell and login: `app/studio/**`, `components/studio/studio-login-form.tsx`, `studio-logout.tsx`, `lib/admin-auth.ts`
- CMS content studio + API: `components/studio/content-studio.tsx`, `case-editor.tsx`, `lib/cms.ts`, `lib/cms-types.ts`,
  `lib/content-source.ts`, `lib/content-model.ts`, `app/api/admin/content/**`, `app/api/admin/audit`, `db/migrations/*`
- Native workspace / page editor: `components/studio/studio-workspace.tsx` (2600 lines), `page-editor.tsx`, `dev-mode.tsx`,
  `studio/**` (config, runtime storage, types)
- Calculator editor: `components/studio/calculator-editor.tsx`, `studio/config/calculator.ts`, `lib/formula-engine.ts`
- Puck visual editor: `components/studio/puck/**`
- On-page Edit Mode: `components/edit-mode/**`, `lib/edit-context.ts`, `app/api/admin/edit-context`, `app/api/admin/draft`
- Files: `app/api/admin/files/**`; Telegram page in Studio: `components/studio/telegram-studio.tsx`, `app/api/admin/telegram`

## Already known (listed in docs/ROADMAP.md) — confirm or refute briefly, spend effort on NEW defects
CAL-1 calculator settings live only in localStorage; STU-1 case-editor / workspace versions / dev-mode overrides are
localStorage-only; EDIT-2 lists and media not editable in place; PUCK-2 Puck only for the homepage; A11Y-3 tiny fonts
in Studio workspace; DEBT-3 studio-workspace.tsx size; P0-4v upload metadata unverified on Preview.

## What counts as a finding
A concrete defect an editor or a visitor can hit: lost or overwritten edits, a save that reports success but does not
persist, publish/draft/version mistakes, broken auth or authorization on an admin route, XSS/unsafe URLs from CMS
content, an upload hole, a broken or missing state (loading/empty/error/conflict), a control that does nothing,
a misleading message, an accessibility blocker, a type hole that hides a runtime crash.
Not a finding: style preferences, "could be refactored", missing features nobody asked for.

## Output (your final message, markdown)
A table, most severe first, at most 15 rows:
| # | Severity (critical/high/medium/low) | File:line | Defect | Concrete failure sequence (who does what, what breaks) | Smallest fix |
Every row must cite code you actually read. Mark anything you inferred without reading the code path as INFERRED.
Then your two least-confident findings and why.
