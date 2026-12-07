"use client";

import { useId, useState } from "react";
import { useDialog } from "@/components/studio/puck/a11y";
import type { CmsContent } from "@/lib/cms-types";
import { CODE_PAGES, addressFromTitle, codePage, newPageProblem, pagePath } from "@/lib/site-pages";

/**
 * The page being edited, as a list in the editor's header (debug list 10): the site's pages that are in Puck already,
 * the pages made in Puck, the ones still built in code («скоро»), and «Новая страница…». Another page opens by its
 * own address (`/studio?engine=puck&page=…`); unsaved edits are kept by the editor and the browser asks before leaving.
 */

const NEW = "__new__";
const DRAFT_PREFIX = "malaya-studio-puck-draft-v2:";

const editorUrl = (slug: string, title?: string) =>
  `/studio?engine=puck&page=${encodeURIComponent(slug)}${title ? `&title=${encodeURIComponent(title)}` : ""}`;

/** New pages that exist only as a browser copy (no database, or never saved). */
function browserDrafts(): string[] {
  try {
    return Object.keys(window.localStorage)
      .filter((key) => key.startsWith(DRAFT_PREFIX))
      .map((key) => key.slice(DRAFT_PREFIX.length))
      .filter((slug) => !codePage(slug) && !newPageProblem(slug));
  } catch {
    return [];
  }
}

export function PagePicker({ current, name, cmsPages, disabled }: { current: string; name: string; cmsPages: CmsContent[]; disabled?: boolean }) {
  const [creating, setCreating] = useState(false);
  // The picker appears after the editor has loaded in the browser, so the storage is there.
  const [drafts] = useState<string[]>(() => (typeof window === "undefined" ? [] : browserDrafts()));

  const custom = new Map<string, string>();
  for (const page of cmsPages) {
    if (!codePage(page.slug)) custom.set(page.slug, typeof page.data.title === "string" ? page.data.title.replace(/ — Малая геодезия$/, "") : pagePath(page.slug));
  }
  for (const slug of drafts) if (!custom.has(slug)) custom.set(slug, `${pagePath(slug)} (только в браузере)`);
  if (!codePage(current) && !custom.has(current)) custom.set(current, `${name} (новая)`);

  const open = (value: string) => {
    if (value === NEW) setCreating(true);
    else if (value !== current) window.location.assign(editorUrl(value));
  };

  return (
    <>
      <label className="puck-page-picker">
        <span className="puck-visually-hidden">Страница</span>
        <select value={current} onChange={(event) => open(event.target.value)} disabled={disabled} aria-label={`Страница: ${name}`}>
          <optgroup label="Страницы сайта">
            {CODE_PAGES.map((page) => (
              <option key={page.slug} value={page.slug} disabled={!page.ready}>
                {page.ready ? page.title : `${page.title} — скоро в Puck`}
              </option>
            ))}
          </optgroup>
          {custom.size ? (
            <optgroup label="Новые страницы">
              {Array.from(custom).map(([slug, title]) => <option key={slug} value={slug}>{title}</option>)}
            </optgroup>
          ) : null}
          <option value={NEW}>＋ Новая страница…</option>
        </select>
      </label>
      {creating ? <NewPageDialog taken={new Set(custom.keys())} onClose={() => setCreating(false)} /> : null}
    </>
  );
}

function NewPageDialog({ taken, onClose }: { taken: Set<string>; onClose: () => void }) {
  const [title, setTitle] = useState("");
  const [address, setAddress] = useState("");
  const [touched, setTouched] = useState(false);
  const ref = useDialog<HTMLElement>(true, onClose);
  const titleId = useId();
  const addressId = useId();
  // The address follows the title until the editor changes it.
  const slug = touched ? address : addressFromTitle(title);
  const problem = newPageProblem(slug) || (taken.has(slug) ? "Страница с таким адресом уже есть — выберите её в списке" : "");

  return (
    <div className="puck-studio-modal-backdrop" onMouseDown={onClose}>
      <section ref={ref} className="puck-studio-issues puck-new-page" role="dialog" aria-modal="true" aria-labelledby={`${titleId}-heading`} onMouseDown={(event) => event.stopPropagation()}>
        <h2 id={`${titleId}-heading`}>Новая страница</h2>
        <form
          onSubmit={(event) => {
            event.preventDefault();
            if (!problem && title.trim()) window.location.assign(editorUrl(slug, title.trim()));
          }}
        >
          <label htmlFor={titleId}>Название</label>
          <input id={titleId} value={title} onChange={(event) => setTitle(event.target.value)} placeholder="Аэрофотосъёмка" maxLength={120} autoFocus required />
          <label htmlFor={addressId}>Адрес на сайте</label>
          <div className="puck-new-page-address">
            <span aria-hidden="true">/</span>
            <input
              id={addressId}
              value={slug}
              onChange={(event) => {
                setTouched(true);
                setAddress(event.target.value.toLowerCase());
              }}
              aria-invalid={Boolean(slug && problem) || undefined}
              aria-describedby={`${addressId}-hint`}
              spellCheck={false}
            />
          </div>
          <small id={`${addressId}-hint`} role={slug && problem ? "alert" : undefined} className={slug && problem ? "is-bad" : ""}>
            {slug && problem ? problem : "Латинские буквы, цифры и «-». Страница появится на сайте после публикации."}
          </small>
          <div className="puck-studio-issues-actions">
            <button type="button" onClick={onClose}>Отмена</button>
            <button type="submit" className="primary" disabled={Boolean(problem) || !title.trim()}>Создать</button>
          </div>
        </form>
      </section>
    </div>
  );
}
