# Seat A — data integrity and correctness (Claude Opus), round 1

| # | Sev | File:line | Defect | Failure sequence | Smallest fix |
|---|---|---|---|---|---|
| 1 | high | content-studio.tsx:24 publish, :25 unpublish | Publish sends only {action,expectedVersion}; server publishes stored draft (cms.ts:29); choose(result.item) resets form. | Edit title, click «Опубликовать» without saving → old draft goes live, form reverts, edit lost. Same for «Снять». | Dirty flag; save draft first and publish with returned version, or disable Publish while dirty. |
| 2 | high | content-studio.tsx:16 (loadContent never setRevisions), :23 rollback posts to active.id | History panel keeps previous item's rows; «Восстановить» sends old row's version to the active item. | Open case A history, switch to services, click «Восстановить» v3 → service B rolled back to its own v3. Deep link shows «0 изменений». | setRevisions([]) + loadRevisions(first.id) in loadContent; key panel by active.id. |
| 3 | high | content-studio.tsx:21 change, :32 arrayValue | Array fields split/trim/filter on every keystroke. | Typing «GNSS,» loses the comma; «Point C» becomes «PointC»; second item only by paste. | Keep raw string, split on save/blur. |
| 4 | medium-high | lib/cms.ts:16 getPublishedContent / CMS_FALLBACK_TO_SEED | Zero published rows → seed shown, even after deliberate unpublish/delete. | Owner removes last case → demo cases come back on the site. | Fallback only when type has no rows at all, or on DB error. |
| 5 | medium | puck/editor.tsx:272-279 | 409 on publish PATCH ignored in catch; state stuck «Сохранение…». | Other tab saves between pre-publish save and publish → no conflict banner, spinner forever. | setState conflict on 409. |
| 6 | medium | editor.tsx:231-232 vs 270-273 | Publish PATCH outside queueRef; autosave races with same expectedVersion. | Click Publish, keep typing → 409 on one of them, false «изменён в другой вкладке». | Publish through queue; hold timer while busy. |
| 7 | medium | editor.tsx:178, :413 | Local recovery stores baseVersion but never compares; «Восстановить» saves with current version. | Stale local draft overwrites a newer draft from another editor. | Compare baseVersion; conflict state if differs. |
| 8 | medium | editor.tsx:211, :405 | writeLocal(null) after any save, even with newer edits pending. | Save 1 ok clears backup of edit 2; save 2 fails → banner claims edits kept, they are not. | Clear only when latest equals saved. |
| 9 | medium | editor.tsx:224-227, :360 | Preview renders `data` state (last load), not current edits. | Preview shows page as at open time. | Snapshot latestRef on Preview click. |
| 10 | medium | content-studio.tsx:20,16,23 | No dirty tracking / beforeunload; inputs not disabled while busy. | Clicking another item or «Обновить» loses typing; text typed during save vanishes. | Dirty flag + confirm + beforeunload; disable while busy. |
| 11 | medium | content/[type]/[id]/route.ts:6, cms.ts:32-33 | Unpublish/delete without expectedVersion. | Stale tab unpublishes/deletes another editor's fresh publish. | expectedVersion + `AND version=$n`. |
| 12 | medium | files/route.ts DELETE | No reference check before Blob del. | Deleting a used photo breaks published pages, irreversible. | Search cms_content for URL; refuse/warn. |
| 13 | low-medium | edit-bar.tsx:102-104 | Queued inline save reads ctxRef at run time; navigation replaces ctx. | Slow save queued on case A runs against case B → B corrupted. | Capture {id,type} at queue time. |
| 14 | low-medium | content-studio fieldNames("page") vs editor.tsx:76-78, app/page.tsx metadata | CMS form edits data.title/description; site reads puck.root.props; next Puck save overwrites. | Homepage title edit in CMS has no effect and is overwritten. | Map to root props or read-only for page. |
| 15 | low | cms.ts:54 rollback, :25 insertVersion ON CONFLICT DO NOTHING | (a) rollback slug clash → raw pg duplicate key 400; (b) delete version uses current.version → dropped. | Postgres error text; no delete in history. | uniqueError mapping; audit-only or version+1. |

Known items: CAL-1, STU-1 (plus dev-mode writes same key from stale state — last writer wins), EDIT-2, PUCK-2 confirmed.
Least confident: #4 (depends on CMS_FALLBACK_TO_SEED in prod), #13 (timing-dependent).
