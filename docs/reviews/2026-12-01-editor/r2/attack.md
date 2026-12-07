# Round 2 — attack on facts.md (Claude Opus)

(Condensed copy, rulings and evidence kept.)

## Rulings on UNVERIFIED
- F13 CONFIRMED: «Загрузить версию с сервера» (editor.tsx:406 → 299-314) replaces data and runs writeLocal(null) with no confirm, despite the banner (:405).
- F14 CONFIRMED and worse: failed load leaves remoteRef null; «Повторить» and every autosave POST → «URL already exists: /»; the editor shows the default/local data, not the real page.
- F30 CONFIRMED and wider: isTyping checks only INPUT/TEXTAREA (studio-workspace.tsx:1182); Ctrl+Z/Ctrl+S have no guard at all.
- F34 CONFIRMED + real gap: DB configured but table empty → site serves seed, edit-context finds nothing, bar shows no explanation.
- F35 CONFIRMED by code order (timing INFERRED): «Файлы загружены» even if the server callback never writes the row.
- F39 CONFIRMED: failed lead load shows «Заявок нет»; no loading state; «Передана» without assignee accepted.
- F40 CONFIRMED in code (render INFERRED): Edit bar mounts in the workspace preview iframe.
- F20 PARTLY REFUTED: localhost cannot repoint (https required, telegram.ts:492); a Preview with shared TG secrets can.

## Challenges
F18 → low (editors can already link to any https URL; only a cosmetic same-tab/next-link issue). F19 keeps medium ceiling
(needs an editor session). F3 under-stated (spaces dropped too). F8 only for a 409 on the publish PATCH. F15 low is right.

## New
- N1 high: homepage can be published from the Edit bar or the CMS «Страницы» tab without Puck's publish checks → empty homepage, missing images, empty SEO title go live.
- N2 medium: Draft Mode after renaming a slug shows the published data while inline edits go to the draft; with a second record on the old slug, inline text can land in the wrong record.
- N3 medium: CMS lets the editor delete the live Puck homepage; versions become unreachable.
- N4 medium: Puck stuck after the page record disappears (404 retried forever).
- N5 low: load failures shown as «Ошибка сохранения · Failed to fetch».

## Fix kill shots (adopted as constraints)
- F1: publish must use the version returned by the save, not the closed-over `active.version`; server must not start requiring `data` on publish (Puck and Edit bar send only action+version).
- F6: content studio must send the version on unpublish/delete (DELETE body or query); integration test calls `unpublishContent(id,type)` — keep the parameter optional server-side, make the UI always send it.
- F9: a queued publish must still publish exactly the checked data.
- F10+F11: rewrite `baseVersion` after each successful save, otherwise a crash after a save makes the newest local edits look stale.
- F12: snapshot `latestRef` when the preview opens; do not feed `data` on every change.
- F15: capture only id/type at queue time; read version/data from the ref when the save runs.
- F18: only reject backslash/control characters; do not tighten further (would rewrite already published links).
- F19/F24: keep the query string; a login `next` must use the fixed redirect check.
- F2+F3: compare normalized values for dirty checks.
- F4: tag revision responses with the item id; ignore late responses.
- F8: banner promise must be true (fix F11 first or change the text).
