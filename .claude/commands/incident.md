---
description: Open or update an incident record for a production/critical failure
argument-hint: <short description>
---

Incident: $ARGUMENTS

1. Add an entry to `docs/INCIDENTS.md` using its template (ID `INC-YYYYMMDD-N`, status OPEN, detected-at, impact).
2. Stabilize first: if a release caused it, propose a rollback (DevOps → previous Vercel deployment) and wait for
   the owner's approval before doing anything in production.
3. Find the root cause with `npm run ai:search` / logs / `GET /api/health`; reproduce it in a test.
4. Fix through `/task`, then close the incident with root cause, fix, and prevention (new test/check).
