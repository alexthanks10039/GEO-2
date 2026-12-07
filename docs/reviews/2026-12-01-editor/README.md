# Adversarial review: site editor (2026-12-01)

Asked by the owner: «Самостоятельно найди все недоработки редактора сайта и исправь».

## Method
- Brief: [problem.md](problem.md). Four read-only seats, each with its own lens, working independently:
  - A — data integrity (Claude Opus)
  - B — security and authorization (Claude Sonnet)
  - C — editor UX, states, accessibility (Claude Sonnet)
  - D — contrarian, real editor journeys (Claude Opus)
- Limitation: only Claude models are available in this environment, so diversity comes from two model sizes
  and four lenses, not from two model families.
- The moderator (main session) verifies every finding against the code before it is accepted (`facts.md`),
  then a second round attacks the merged list, then the owner answers one gate of choices.

## Records
- `r1/<seat>.md` — round 1 reports, in the seats' own words
- `facts.md` — each finding: VERIFIED (how) / REJECTED (why) / UNVERIFIED
- `r2/` — cross-attack on the merged list
- Decisions (owner) and the fix log — below

## Decisions (owner, gate closed 2026-12-01)
| ID | Question | Answer |
|---|---|---|
| D1 | F5 — what the site shows when a type has no published rows | Keep the demo content while the site is in development. Recorded as an open question for later (docs/ROADMAP.md, «Открытые вопросы»). No code change now. |
| D2 | F28 — Studio login lands on the browser-only native workspace | Not clear enough to decide here → separate task. All native-workspace findings (F28, F30, F32, F40) move to that task; not touched in this pass. |
| D3 | F29 / CAL-1 — calculator prices are browser-only | Pick the optimal design, implement and verify it, and add a fully local dev mode. |
| D4 | F21 — allowed upload types | Media, PDF and geodata by extension (jpg, png, webp, avif, gif; mp4, webm, mov; pdf; dwg, dxf, las, laz, e57, tif/tiff, kml, kmz, zip). HTML, SVG and scripts blocked. |

## Locked without asking (one right answer, verified)
L1 F20: «Настроить webhook» only with `PUBLIC_BASE_URL` set or from a production deployment. L2 F27: no change beyond the
redirect fix (F19). L3 F36: dead `page-editor.tsx` flagged, not deleted (not user-visible). L4 F7: deleting a file that
content still uses is refused with the list of places, unless the editor confirms a second time.

## Fix log
### 2026-12-01 (first part)
CAL-1/D3 calculator in the CMS with a local dev mode; content studio rewrite (F1–F4, F16/N1/N3 in the CMS, F24/F25,
F33, F35, F37 names, F38); API F6, F17, list routes JSON (F14 server side).

### 2026-12-02 (completed)
F7 (files in use refused with the list of pages, force on confirm), D4 upload formats (lib/upload-policy.ts),
F8–F14, N4, N5 and PUCK-CSS in Puck, F15, F34, F40, N1 in the Edit bar, F18/F19 (backslash and control characters),
F20 (no webhook setup on Preview without PUBLIC_BASE_URL), F22, F23, F26, F31.
Verified: typecheck, lint (21 warnings, ceiling lowered), 127 unit tests, build, E2E 148 passed / 4 skipped by design.

Open: F37 (Puck dialogs: Escape/focus trap), N2 (Draft Mode slug rename, ROADMAP open question), F5 (D1, kept),
F36 (dead page-editor.tsx, flagged only), native workspace F28/F30/F32 (D2, debug-list group C).
Not verified: migration 0011 and CMS-mode calculator on a real PostgreSQL / Vercel Preview.
