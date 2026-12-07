---
description: Run every quality gate and report results (QA / Reliability agent)
---

Delegate to the `qa-reliability` subagent: run the gates from `.claude/agents/qa-reliability.md` in order
(typecheck → lint → unit → build → e2e → integration if `TEST_DATABASE_URL` is set → Lighthouse) and return the
QA REPORT. Also run `npm run ai:index -- --check`. If integration tests cannot run (no disposable database),
say so explicitly — never report them as passed.
