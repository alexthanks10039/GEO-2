---
description: Independent UI/UX review of pages or a change (both themes, mobile, accessibility)
argument-hint: [pages or change description]
---

Delegate to the `ui-ux-specialist` subagent. Scope: $ARGUMENTS (default: `/`, `/calculator`, `/services`,
`/cases/topoplan`, `/studio/login`). Build and start the app, run `npx playwright test tests/e2e/accessibility.spec.ts`,
check light/dark at 375/768/1440 px, keyboard navigation and reduced motion, and return the UI/UX REVIEW report.
Implement low-risk CSS/ARIA fixes directly; list anything architectural for the Orchestrator.
