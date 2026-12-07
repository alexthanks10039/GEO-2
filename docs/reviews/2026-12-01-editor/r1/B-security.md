# Seat B — security and authorization (Claude Sonnet), round 1

Nothing critical. Admin guard sound on every /api/admin/** route and Studio page; no stored XSS path found
(no dangerouslySetInnerHTML outside the theme script; CMS src only into img/video; Puck hrefs via safeHref).
Edit Mode bundle loads only with a confirmed session. Cookies httpOnly, SameSite=Lax, Secure in prod.

| # | Sev | File:line | Defect | Failure sequence | Smallest fix |
|---|---|---|---|---|---|
| 1 | high | components/studio/content-studio.tsx:19,22,23,24 | publish/rollback/createNew end in choose(result.item) → setData; publish sends only {action:"publish"} (publishes server draft, not the form). No dirty guard. | Editor types, clicks «Опубликовать» without saving draft → «Опубликовано», typed text neither published nor kept. | Dirty flag; auto-save or block before publish/rollback/create; confirm before choose discards edits. |
| 2 | medium | components/studio/puck/links.ts:20-27 | SAFE_LINK allows `/\evil.example` (browsers treat `/\` as `//`). | Puck button href `/\evil.example` published → open redirect off-site. | Reject backslash/control chars or resolve with new URL and require same origin. |
| 3 | medium | lib/edit-context.ts (safeRedirectPath), app/api/admin/draft/route.ts:21 | Tab/newline not rejected; `/%09/evil.com` → `//evil.com`. | Crafted draft link → 303 to evil.com. | Reject /[\x00-\x20\\]/ or compare resolved origin. |
| 4 | medium | app/api/admin/telegram/route.ts:10-12,45 | Webhook base URL falls back to request origin without PUBLIC_BASE_URL. | «Настроить webhook» on Preview/localhost may repoint the prod bot (INFERRED: env not read). | Require PUBLIC_BASE_URL for setup / refuse non-prod origins. |
| 5 | medium | content/[type]/[id]/route.ts:8, versions/route.ts:30-31, lib/cms.ts unpublish/delete | expectedVersion optional on update/publish/rollback; unpublish/DELETE never take one. | Tab B saves, tab A unpublishes/deletes content it never saw, no 409. | Mandatory expectedVersion for all mutations. |
| 6 | medium | app/api/admin/files/route.ts:20-31 | Delete with no reference check. | Deleting an image used by a published case → broken public image, unrecoverable. | Refuse 409 if referenced, or warn. |
| 7 | low | files/upload/route.ts:15-19,53-60 | MIME from client incl. octet-stream; no extension list; size from client (P0-4v). | .html/.svg uploaded as octet-stream to public Blob. | Extension allow-list; size from blob head. |
| 8 | low | app/api/admin/audit/route.ts:5 | limit=abc → NaN → pg throws, no try/catch → HTML 500. | Audit tab 500. | Number.isFinite fallback + try/catch. |
| 9 | low | lib/edit-context.ts (resolveRoute), edit-context/route.ts:18 | decodeURIComponent throws on /services/%zz. | Edit bar 500, «Контекст недоступен». | try/catch, fall back. |
| 10 | low | lib/admin-auth.ts:60-130, content-studio.tsx:20-24 | Stateless 12h session, no revocation; content-studio shows bare «Unauthorized» on 401. | Session expires mid-edit, edits lost. | Handle 401 like Puck, keep local draft. |
| 11 | low | content routes catch blocks, telegram/route.ts:30,43 | Raw error.message to client. | SQL/API text in Studio toast. | Fixed codes, log detail. |
| 12 | low | app/api/admin/leads/route.ts (actor) | actor from request body. | Audit trail spoofable by cookie holder. | Fixed server-side actor. |
| 13 | low | app/api/admin/draft/route.ts:11-22 | Draft toggle on GET; no Origin check on mutations. | Cross-site nav enables draft view for editor only. | POST + Origin check. |

Least confident: #4 (env not read), #1 (did not read list-click path / disabled-while-dirty JSX).
