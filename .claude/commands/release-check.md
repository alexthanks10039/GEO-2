---
description: Deployment readiness check (DevOps) — never deploys by itself
---

Delegate to the `devops-engineer` subagent: verify the release readiness list in `.claude/agents/devops-engineer.md`
(CI status for the commit, `npm ci` + `npm run check`, migrations pending vs. applied, env vars required by
`docs/ai/PROJECT_MAP.md` → "Environment variables", rollback path). Output READY / NOT READY with reasons.
Do not deploy, promote, or touch production settings — that needs the owner's explicit approval.
