# Seat D — contrarian, real editor journeys (Claude Opus), round 1

(Condensed copy: rows kept in the seat's words, prose trimmed.)

| # | Sev | File:line | Defect | Failure sequence | Smallest fix |
|---|---|---|---|---|---|
| 1 | high | content-studio.tsx:24-25; lib/cms.ts publish | Publish ignores the form; «Снять» too. | Edit, «Опубликовать» without saving → old text live, form reverts, attached photos lost. | Disable while dirty or save first. |
| 2 | high | content-studio.tsx:21 + arrayValue | Comma dropped on every keystroke in list fields. | Cannot type a second item. | Raw string, split on blur/save, or one per line. |
| 3 | high | lib/cms.ts getPublishedContent seed fallback | Catalog flips between demo and CMS depending on whether any published row exists. | Publish one real case → demo cases vanish; unpublish it → demo cases return. | Decide fallback per deployment (DB configured → never, except outage) or seed on migrate. |
| 4 | high | app/studio/page.tsx:18; studio-login-form.tsx:28; case-editor.tsx:8,30,80 | Login lands on the native workspace; its case studio writes `malaya-studio-cases-v1` which nothing reads; photos are blob: URLs. | Owner creates a case there, «Сохранено», nothing reaches the site; photos dead after reload. | Send login to /studio/content; remove or repoint CaseStudioEditor; at least label it local-only. |
| 5 | high | puck/editor.tsx:20,227,413 | Recovery never compares baseVersion → silent rollback of newer work. | Stale local draft saved over v20 of another editor. | Warn and do not auto-save when versions differ. |
| 6 | medium | content-studio.tsx:16,32,23 | Stale history from another item; «Восстановить» acts on the active item. | Rollback of a service to its v3 while looking at case A's history. | setRevisions([]) + loadRevisions in loadContent. |
| 7 | medium | puck/editor.tsx:99,211,316 | Two tabs share one local key; conflict banner promise false; «Сохранить мою поверх» replaces whole page. | Tab A's save deletes tab B's backup. | Key per tab; honest banner. |
| 8 | medium | files/route.ts:22-25; content-studio.tsx:28 | Files deletable while used. | Broken images for visitors. | Reference check before del(). |
| 9 | medium | content-studio.tsx:32,30 | Case media can only be added: no remove/reorder; fixed alt text. | Wrong photo stuck forever. | Remove/up/down/alt controls. |
| 10 | medium | calculator.tsx:50-55; leads/route.ts:27-35; storage.ts:52-55; calculator-editor.tsx:493 | CAL-1 + «Reset Studio» also wipes calculator config; calculator «Сбросить» without confirm. | Price work erased by an unrelated reset. | Keep calculator key in clearStudioDrafts; confirm on reset. |
| 11 | medium | content-studio fieldNames("page"); puck/editor.tsx:76; app/page.tsx metadata | CMS page fields do nothing and bump the version → Puck conflict. | Edit homepage description in CMS → no effect, Puck shows conflict. | Read-only page fields in CMS with link to Puck. |
| 12 | medium | edit-bar.tsx:93,119; studio-login-form.tsx:28 | Expired session: 4 s «Unauthorized» toast; login has no return path. | Inline edit looks saved, lost on reload. | Sticky toast «Войти снова» → /studio/login?next=…; login honours safe next. |
| 13 | low | edit-context/route.ts:38; edit-bar.tsx:307 | «npm run db:seed» hint can never appear; demo page shows nothing. | No edit button, no reason. | seed = rendered from seed with DB configured. |
| 14 | low (INFERRED) | content-studio.tsx:26; files/upload/route.ts:70 | File list reloads before upload callback inserts row. | New files missing from the grid. | Insert row from client result via authenticated POST; callback idempotent. |
| 15 | low | studio-workspace.tsx:2143, :587/:2139 | Literal "\n" in toolbar; «UNSAVED CHANGES» never clears. | Badge stuck. | Remove; reset baseline on Save. |

Also verified OK: public pages force-dynamic; admin routes guarded; Puck links via safeHref; no dangerouslySetInnerHTML
with CMS data; page-editor.tsx dead code. Least confident: #14 (inferred), Edit bar possibly mounting inside the
workspace preview iframe (not rendered).
