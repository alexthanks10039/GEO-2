# Facts — merged findings after round 1 (moderator check)

Status: VERIFIED (how) · UNVERIFIED (why it matters) · REJECTED. Seats: A data, B security, C UX, D journeys.
Severity is the moderator's after reading the code.

| ID | Sev | Finding | Seats | Status |
|---|---|---|---|---|
| F1 | high | Content studio «Опубликовать»/«Снять» act on the saved server draft and then reset the form: unsaved edits are lost while the UI says «Опубликовано». | A1 B1 C2 D1 | VERIFIED: content-studio.tsx:24-25 body is only `{action, expectedVersion}`; lib/cms.ts publish copies `draft_data`; `choose(result.item)` resets `data`. |
| F2 | high | No dirty tracking in content studio: switching item/type, «Обновить», typing during a save, closing the tab — all drop edits silently. | A10 C2 | VERIFIED: no dirty state anywhere in the file; `choose` overwrites `data`; no `beforeunload`. |
| F3 | high | List fields (technologies, formats, features, process, related) split on every keystroke — a comma cannot be typed. | A3 C1 D2 | VERIFIED: `change()` splits/filters, input value is `arrayValue(...)` re-joined. |
| F4 | high | Version history panel keeps the previous item's rows; «Восстановить» rolls back the *active* item to that version number; empty on first load. | A2 D6 C | VERIFIED: `loadContent` never touches `revisions`; `rollback` posts to `active.id`. |
| F5 | high | Seed fallback is all-or-nothing per type: one published row hides every demo item (their URLs 404); unpublishing the last one brings all demo items back. | A4 C6 D3 | VERIFIED: lib/cms.ts:16 `!result.rows.length && CMS_FALLBACK_TO_SEED!=="false"`. Owner decision (policy). |
| F6 | medium | Unpublish and delete skip optimistic concurrency. | A11 B5 | VERIFIED: `unpublishContent(id,type)`, `deleteContent(id,type)` take no version; UI sends none. |
| F7 | medium | Deleting a file used by content breaks published images; irreversible. | A12 B6 D8 | VERIFIED: files/route.ts DELETE has no reference check. |
| F8 | medium | Puck: a 409 on the publish call leaves «Сохранение…» forever. | A5 C10 | VERIFIED: editor.tsx catch skips 409 without setting state. |
| F9 | medium | Puck: the publish request runs outside the save queue; an autosave can race it. | A6 | VERIFIED by reading (timer cleared once, onChange can start a new one while busy). |
| F10 | high | Puck recovery ignores `baseVersion` and saves a stale browser copy over a newer server draft. | A7 C7 D5 | VERIFIED: `baseVersion` written at :227, never read; «Восстановить» calls `saveNow`. |
| F11 | medium | Puck local backup is cleared after any successful save even if newer edits are pending; one key for all tabs. | A8 D7 | VERIFIED: `writeLocal(null)` unconditionally in `saveNow`. |
| F12 | medium | Puck «Предпросмотр — текущий черновик» renders the data as loaded, not current edits. | A9 C3 | VERIFIED: `previewData` uses `data`; `onChange` only updates `latestRef`. |
| F13 | medium | Puck «Загрузить версию с сервера» discards local edits without confirm, contradicting the banner. | C8 | UNVERIFIED (to read: editor.tsx ~306). |
| F14 | medium | Puck: failed initial load looks like a failed save; «Повторить» POSTs a second page → «URL already exists». | C9 | UNVERIFIED (to read). |
| F15 | low | Edit Mode: a queued inline save reads the context at run time and can write field text into another page's record after navigation. | A13 | VERIFIED: edit-bar.tsx `run` reads `ctxRef.current`. |
| F16 | medium | Content studio shows «Название/Описание» for the homepage record; the site reads Puck root props; saving bumps the version → Puck conflict. | A14 D11 | VERIFIED: `fieldNames("page")`. |
| F17 | low | Rollback onto a taken slug → raw Postgres error; delete's version row is dropped (`ON CONFLICT DO NOTHING` on the existing version). | A15 | VERIFIED by reading lib/cms.ts:25,33,54. |
| F18 | medium | Open redirect through Puck links: `/\evil.example` passes `SAFE_LINK`/`safeHref`. | B2 | VERIFIED empirically: `new URL("/\\evil.example", base)` → `https://evil.example/`. |
| F19 | medium | Open redirect through `/api/admin/draft?redirect=/%09/evil.com`. | B3 C11 | VERIFIED empirically → `https://evil.com/`. |
| F20 | medium | Telegram «Настроить webhook» uses the request origin when `PUBLIC_BASE_URL` is unset — from Preview/localhost it can repoint the bot. | B4 | Code VERIFIED; impact depends on env (not read). Owner decision. |
| F21 | low | Upload allow-list trusts client MIME incl. octet-stream; no extension check; size from client. | B7 | VERIFIED by reading. Owner decision on allowed formats. |
| F22 | low | `/api/admin/audit?limit=abc` → NaN → 500. | B8 | VERIFIED by reading. |
| F23 | low | Malformed `%` in a page path → URIError → edit-context 500. | B9 | VERIFIED by reading. |
| F24 | medium | Expired session: raw «Unauthorized», 4-second toast in Edit Mode, login always returns to /studio. | B10 C14 D12 | VERIFIED: login `router.replace("/studio")`; content studio shows `payload.message`. |
| F25 | medium | Raw English/internal error texts; load errors swallowed (files, audit, revisions); HTML 500 → «Unexpected token». | B11 C14 | VERIFIED by reading content-studio and routes. |
| F26 | low | Lead status changes take `actor` from the request body. | B12 | VERIFIED: leads/route.ts:60. |
| F27 | low | Draft toggle is a GET; no Origin check on admin mutations (SameSite=Lax blocks cross-site POST). | B13 | VERIFIED; only effect is the editor's own draft view. Locked: no change beyond F19. |
| F28 | high | Login lands on the native workspace whose case studio writes `malaya-studio-cases-v1` that nothing reads, stores photos as `blob:` URLs and says «Сохранено»; workspace «Save» is a local snapshot. | C4 C5 D4 | VERIFIED: grep finds the key only in case-editor.tsx; login `router.replace("/studio")`. Owner decision. |
| F29 | medium | Calculator settings are browser-only (CAL-1); «Reset Studio» also wipes them; calculator «Сбросить» has no confirm. | D10 C4 | VERIFIED: `clearStudioDrafts` removes `STUDIO_CALCULATOR_KEY`. CAL-1 scope = owner decision. |
| F30 | medium | Workspace global shortcuts fire on buttons/selects (Delete/arrows/Ctrl+Z). | C12 | UNVERIFIED (to read studio-workspace.tsx:1203-1250). |
| F31 | medium | `ADMIN_PASSWORD` unset → «Неверный пароль» instead of «вход не настроен». | C13 | VERIFIED: login route compares before checking config. |
| F32 | low | Literal `\n` in the workspace toolbar; «UNSAVED CHANGES» never clears; import drops calculator. | C15 D15 | `\n` VERIFIED (bytes `5c 6e` at :2143); rest by reading. |
| F33 | medium | Case media in the CMS can only be added: no remove/reorder; fixed alt text. | D9 C | VERIFIED: `attachToCase` only pushes. |
| F34 | low | Edit bar «npm run db:seed» hint can never show. | D13 | UNVERIFIED. |
| F35 | low | File grid reloads before the upload callback inserts the row. | D14 | UNVERIFIED (INFERRED by the seat; tied to P0-4v). |
| F36 | low | `components/studio/page-editor.tsx` is not imported anywhere. | C D | VERIFIED by grep. FYI only — not user-visible, deletion out of scope. |
| F37 | low | Icon-only buttons without names (copy URL, delete file); Puck dialogs without Escape/focus trap; Telegram filters `role=tab` without tabpanel. | C | Partly VERIFIED (content-studio buttons). |
| F38 | low | Unpublish without confirm; delete confirm doesn't say the item is live; no warning on changing a published slug. | C | VERIFIED by reading. |
| F39 | low | Telegram page shows «Заявок нет» when loading failed; «Передана» possible without an assignee. | C | UNVERIFIED. |
| F40 | low | Edit bar may mount inside the workspace preview iframe. | D | UNVERIFIED (not rendered). |

Confirmed known items: CAL-1, STU-1, EDIT-2 (text-only inline), PUCK-2 (home only). Seats found no stored XSS and no
missing admin guard.

## After round 2 (see r2/attack.md)
- F13, F14, F30, F34, F35, F39, F40 → CONFIRMED. F20 → partly refuted (only an https Preview with shared secrets).
- F18 → downgraded to low. F3 → spaces are dropped too.
- New: N1 (high) homepage publish bypasses Puck checks; N2 (medium) Draft Mode slug rename; N3 (medium) homepage deletable
  from the CMS; N4 (medium) Puck stuck after a 404; N5 (low) load errors labelled as save errors.
- Native-workspace items F28, F30, F32 go to a separate task (owner decision D2). F40 is fixed on the Edit bar side.
- Deferred, recorded as open: F5 (D1), N2 (needs a design for slug renames in Draft Mode), F36 (dead code, flag only).
