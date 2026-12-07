---
description: Run a change through the full agent workflow (plan → implement → QA → UI/UX → acceptance)
argument-hint: <task description or ROADMAP id>
---

Task: $ARGUMENTS

You are the Orchestrator (see AGENTS.md → "Workflow"). Execute the cycle:

1. **Context**: call the `malaya-project` MCP tool `context_pack` (or `npm run ai:context -- "<task>"`), read
   `docs/ROADMAP.md` for the task id, priority and dependencies.
2. **Plan**: delegate to the `orchestrator` subagent in planning mode; show the plan (owners, files, order, checks).
3. **Implement**: delegate each subtask to its owner agent (`frontend-engineer`, `backend-data-engineer`,
   `devops-engineer`, `ui-ux-specialist`). Never two agents on the same file at once.
4. **QA**: delegate to `qa-reliability` — all gates relevant to the change, plus a regression test that fails on old code.
5. **UI/UX**: if anything user-visible changed, delegate to `ui-ux-specialist` (both themes, 375/1440, a11y).
6. **Acceptance**: delegate to `orchestrator` in acceptance mode. On REJECT, send the blocking issues back to the
   owner and repeat from step 3. Do not bypass a failing check.
7. **Record**: update `CHANGELOG.md`, task status in `docs/ROADMAP.md`, `docs/PROJECT_STATUS.md`; run `npm run ai:index`.
8. **Release** (only if asked): `devops-engineer` readiness check. No production deploy without the owner's explicit OK.

Finish with a short report: what changed, evidence (commands + results), remaining risks.
