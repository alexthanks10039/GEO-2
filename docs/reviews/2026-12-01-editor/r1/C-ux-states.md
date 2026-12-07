# Seat C — editor UX, states, accessibility (Claude Sonnet), round 1

(Condensed copy: table rows kept in the seat's words, prose trimmed.)

| # | Sev | File:line | Defect | Failure sequence | Smallest fix |
|---|---|---|---|---|---|
| 1 | high | content-studio.tsx:13,21 | List fields split on every keystroke. | «GNSS,» loses the comma; next word glues: «GNSSRTK». A process step with a comma becomes two. | Raw string, split on save/blur; process one item per line. |
| 2 | high | content-studio.tsx:20,24,25 | Unsaved form edits silently discarded; no dirty indicator, no beforeunload. | Edit body, «Опубликовать» → old draft published, form reset. Same on «Снять», «Обновить», switching, after 409. | Dirty flag; confirm/disable; Publish saves first or refuses. |
| 3 | high | puck/editor.tsx:360, setData only at 113,141,167 | Preview «Текущий черновик» shows loaded data, not edits. | Preview hides edits; owner publishes blind. | Preview latestRef.current. |
| 4 | high | case-editor.tsx:30-36,46; studio-workspace.tsx:2245; calculator-editor.tsx:~201; studio-workspace.tsx:2141 | «Сохранено»/«Сохранить черновик»/«Применить» only write localStorage. | Owner edits a case in workspace, sees «Сохранено», site unchanged. (STU-1/CAL-1; misleading wording is new.) | Label «Сохранить локально (не на сайте)», banner, link to CMS. |
| 5 | high | case-editor.tsx:46 addMedia | Media stored as blob: object URL in localStorage — dead after reload. | Attached photo broken after reload. | Upload via /api/admin/files/upload. |
| 6 | high | lib/cms.ts getPublishedContent; lib/content-source.ts:29-33 | Seed vs DB all-or-nothing: one published row hides all seed items of that type. | Publish one new service → other seed services 404. | Merge DB over seed by slug, or require seeding and say so. |
| 7 | medium | puck/editor.tsx:178,413, baseVersion unused | Recovery overwrites newer server draft. | Old browser copy restored over another editor's work. | Compare baseVersion. |
| 8 | medium | editor.tsx:306-308,403-408 | «Загрузить версию с сервера» deletes local edits without confirm despite banner promise. | Local edits lost on click. | Confirm / keep backup. |
| 9 | medium | editor.tsx:151-186,390,203 | Failed initial load looks like failed save; «Повторить» POSTs a new row → «URL already exists: /» forever. | DB blip on load → default template, retry loop. | Separate load-error state; try/catch admin GET routes. |
| 10 | medium | editor.tsx:264-283 | Publish 409 leaves «Сохранение…» forever. | Spinner forever, no resolve UI. | conflict on 409. |
| 11 | medium | lib/edit-context.ts:45, draft/route.ts:19 | Open redirect via `/\t/evil.com` (verified with node). | Crafted link → 303 to phishing page. | Strip control chars, compare origin; POST. |
| 12 | medium | studio-workspace.tsx:1203-1250; dev-mode.tsx:~238 | Global keydown treats only INPUT/TEXTAREA as typing; Delete/arrows/Ctrl+Z hijacked on buttons/selects. | Backspace on a select deletes the selected element. | Ignore interactive targets. |
| 13 | medium | auth/login/route.ts:34-36; admin-auth.ts:96-102 | ADMIN_PASSWORD unset → «Неверный пароль» instead of «не настроен». | Owner retypes password forever after a fresh deploy. | Check config first, 503 AUTH_NOT_CONFIGURED. |
| 14 | medium | content-studio.tsx:16-19,26,29,31; edit-bar toast; content API | Raw English/jargon errors; loadFiles/loadAudit/loadRevisions swallow errors; no role=status; HTML 500 → «Unexpected token '<'». | Expired session → «Unauthorized» with no «войдите снова». | Central adminFetch: 401 → login, Russian messages, DB-off banner. |
| 15 | low | studio-workspace.tsx:2143 | Literal "\n" rendered in topbar; «UNSAVED CHANGES» never clears; import drops calculator silently. | Visible "\n"; badge stuck red. | Remove; base badge on snapshot; import or warn. |

Smaller: icon-only buttons without names (Copy URL, file Trash); fixed alt «Материал кейса»; unpublish without confirm;
no warning on published slug change; history empty on first load; file delete without reference check; loadFiles may
miss async upload rows; Puck dialogs without Escape/focus trap; Telegram filters role=tab without tabpanel; «Заявок нет»
on failed load; page-editor.tsx is dead code (not imported).

Known: CAL-1, STU-1 confirmed (visitors unaffected: public calculator reads Studio config only with the studio-mode flag).
Least confident: #6 (impact depends on seeding), #10 (narrow window).
