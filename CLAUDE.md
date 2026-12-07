@AGENTS.md

# Quick start for Claude Code

- **Find code first, read second.** MCP tools from `.mcp.json` (`malaya-project`): `search_code`, `project_map`,
  `context_pack`, `read_lines`. CLI equivalents: `npm run ai:search -- "<query>"`, `npm run ai:context -- "<task>"`.
  Generated map of routes / API / env / tables / exports: `docs/ai/PROJECT_MAP.md`.
- **Site editing / Puck:** before touching `components/studio/puck/**`, Edit Mode (`components/edit-mode/**`,
  `lib/edit-context.ts`) or the CMS page record, read `docs/PUCK.md` — MCP `puck_guide` (whole file or
  `{ "section": "<heading>" }`). It holds the editor how-to, data format, block catalog, save/publish flow, known issues
  and the Puck 0.23 technical guide. Keep it in sync when that code changes.
- **Gate before handing off:** `npm run check` (typecheck → lint → unit → build). Full: `npm run check:full`
  (+ integration with `TEST_DATABASE_URL`, + E2E).
- **Workflow:** `/task <description>` runs plan → implement → QA → UI/UX → acceptance with the agents in `.claude/agents/`.
  Other commands: `/qa`, `/ui-review`, `/release-check`, `/incident`.
- **Never:** deploy/promote production, run production migrations, read `.env*`, weaken a check, add `any`,
  add ESLint suppressions. Ask the owner first for anything outward-facing.
- After structural changes (new route/API/table/env var/module): `npm run ai:index` and commit `docs/ai/PROJECT_MAP.md`
  (CI fails when it is stale).
