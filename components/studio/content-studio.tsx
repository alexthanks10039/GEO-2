"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ArrowDown, ArrowUp, Copy, File, FilePlus2, GripVertical, FolderOpen, History, ImagePlus, Link2, Pencil, RefreshCw, Save, Send, Trash2, Upload, X } from "lucide-react";
import { CONTENT_LABELS, LISTED_CONTENT_TYPES, type AuditRecord, type CmsContent, type ContentType, type FileAsset } from "@/lib/cms-types";
import { ContentMediaEditor } from "@/components/studio/content-media-editor";
import { filesProblem, uploadStudioFile } from "@/lib/studio-upload";
import {
  adminErrorText,
  commitForm,
  draftOf,
  fieldLabel,
  fieldNames,
  isDirty,
  isListField,
  isMultiline,
  listToText,
  titleOf,
} from "@/components/studio/content-studio-model";

type Json = { ok?: boolean; message?: string; item?: CmsContent; items?: unknown; usages?: string[] };
type Result = { status: number; body: Json };
type Revisions = { id: string; rows: AuditRecord[] };
type Notice = { tone: "ok" | "error"; text: string } | null;

async function request(url: string, init?: RequestInit): Promise<Result> {
  try {
    const response = await fetch(url, { cache: "no-store", ...init, headers: init?.body ? { "Content-Type": "application/json", ...init.headers } : init?.headers });
    const body = (await response.json().catch(() => ({ message: "" }))) as Json;
    return { status: body.ok ? response.status : response.ok ? 500 : response.status, body };
  } catch {
    return { status: 0, body: { message: "" } };
  }
}

function listTextsOf(type: ContentType, data: Record<string, unknown>): Record<string, string> {
  return Object.fromEntries(fieldNames(type).filter(isListField).map((key) => [key, listToText(data[key])]));
}

const DISCARD = "Есть несохранённые правки. Отбросить их?";

export function ContentStudioEditor({ initialType, initialId }: { initialType?: ContentType; initialId?: string } = {}) {
  const wantedIdRef = useRef(initialId);
  const [view, setView] = useState<"content" | "files" | "audit">("content");
  const [type, setType] = useState<ContentType>(initialType ?? "case");
  const [items, setItems] = useState<CmsContent[]>([]);
  const [activeId, setActiveId] = useState("");
  const [data, setData] = useState<Record<string, unknown>>({});
  const [listTexts, setListTexts] = useState<Record<string, string>>({});
  const [slug, setSlug] = useState("");
  const [files, setFiles] = useState<FileAsset[]>([]);
  const [audit, setAudit] = useState<AuditRecord[]>([]);
  const [revisions, setRevisions] = useState<Revisions>({ id: "", rows: [] });
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<Notice>(null);
  const activeIdRef = useRef("");

  const active = useMemo(() => items.find((item) => item.id === activeId), [items, activeId]);
  const dirty = isDirty(active, slug, data, listTexts);
  const editable = type !== "page";
  const [orderDrag, setOrderDrag] = useState<{ from: number; to: number | null } | null>(null);

  // Site order (debug list: the list looked ordered but the site sorted by «last changed»).
  async function moveItem(from: number, to: number) {
    if (from === to || to < 0 || to >= items.length || busy) return;
    const previous = items;
    const next = [...items];
    const [moved] = next.splice(from, 1);
    next.splice(to, 0, moved);
    setItems(next);
    const result = await request(`/api/admin/content/${type}/order`, { method: "PUT", body: JSON.stringify({ ids: next.map((item) => item.id) }) });
    if (!result.body.ok) {
      setItems(previous);
      fail(result, "Не удалось сохранить порядок");
      return;
    }
    setNotice({ tone: "ok", text: "Порядок сохранён — на сайте записи идут так же, сверху вниз" });
  }
  const fail = (result: Result, fallback: string) => setNotice({ tone: "error", text: adminErrorText(result.status, result.body.message, fallback) });

  // ---------- loading ----------
  const loadRevisions = useCallback(async (id: string) => {
    const result = await request(`/api/admin/audit?entityType=${encodeURIComponent(type)}&entityId=${encodeURIComponent(id)}&limit=50`);
    // A late answer for an item that is no longer open must not fill its history panel (F4).
    if (activeIdRef.current !== id) return;
    if (result.body.ok) setRevisions({ id, rows: result.body.items as AuditRecord[] });
    else setRevisions({ id, rows: [] });
  }, [type]);

  const show = useCallback((item: CmsContent | undefined) => {
    activeIdRef.current = item?.id ?? "";
    setActiveId(item?.id ?? "");
    setData(item ? { ...item.data } : {});
    setListTexts(item ? listTextsOf(item.type, item.data) : {});
    setSlug(item?.slug ?? "");
    setRevisions({ id: item?.id ?? "", rows: [] });
    if (item) void loadRevisions(item.id);
  }, [loadRevisions]);

  const applyList = useCallback((result: Result) => {
    if (!result.body.ok) {
      fail(result, "Не удалось загрузить записи CMS");
      return;
    }
    const list = result.body.items as CmsContent[];
    setItems(list);
    const wanted = wantedIdRef.current;
    wantedIdRef.current = undefined;
    show((wanted && list.find((item) => item.id === wanted)) || list[0]);
    setNotice(null);
  }, [show]);

  useEffect(() => {
    let cancelled = false;
    void request(`/api/admin/content/${type}?status=all`).then((result) => {
      if (!cancelled) applyList(result);
    });
    return () => {
      cancelled = true;
    };
  }, [type, applyList]);

  async function reloadList() {
    if (dirty && !window.confirm(DISCARD)) return;
    setBusy(true);
    applyList(await request(`/api/admin/content/${type}?status=all`));
    setBusy(false);
  }

  const loadFiles = useCallback(async () => {
    const result = await request("/api/admin/files");
    if (result.body.ok) setFiles(result.body.items as FileAsset[]);
    else fail(result, "Не удалось загрузить список файлов");
    return result.body.ok ? (result.body.items as FileAsset[]).length : null;
  }, []);

  useEffect(() => {
    if (view === "files") void loadFiles();
    if (view === "audit") {
      void request("/api/admin/audit?limit=120").then((result) => {
        if (result.body.ok) setAudit(result.body.items as AuditRecord[]);
        else fail(result, "Не удалось загрузить лог изменений");
      });
    }
  }, [view, loadFiles]);

  // Leaving the page with unsaved edits asks first (F2).
  useEffect(() => {
    if (!dirty) return;
    const beforeUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", beforeUnload);
    return () => window.removeEventListener("beforeunload", beforeUnload);
  }, [dirty]);

  // ---------- navigation inside the editor ----------
  function chooseType(next: ContentType) {
    if (next === type || (dirty && !window.confirm(DISCARD))) return;
    setType(next);
  }
  function choose(item: CmsContent) {
    if (item.id === activeId || (dirty && !window.confirm(DISCARD))) return;
    show(item);
    setNotice(null);
  }
  function replaceItem(item: CmsContent) {
    setItems((current) => current.map((entry) => (entry.id === item.id ? item : entry)));
    show(item);
  }

  // ---------- writes ----------
  async function createNew() {
    if (dirty && !window.confirm(DISCARD)) return;
    setBusy(true);
    const result = await request(`/api/admin/content/${type}`, { method: "POST", body: JSON.stringify({ slug: `new-${type}-${Date.now()}`, data: draftOf(type, items.length) }) });
    setBusy(false);
    if (!result.body.item) return fail(result, "Не удалось создать черновик");
    setItems((current) => [result.body.item as CmsContent, ...current]);
    show(result.body.item);
    setNotice({ tone: "ok", text: "Черновик создан" });
  }

  /** Saves the form; resolves to the saved item so a publish can use its new version (F1). */
  async function saveForm(): Promise<CmsContent | null> {
    if (!active) return null;
    if (active.publishedSlug && slug.trim() !== active.slug && !window.confirm(`Адрес опубликованной страницы ${active.publishedPath ?? ""} изменится после публикации — старые ссылки перестанут работать. Продолжить?`)) return null;
    const result = await request(`/api/admin/content/${type}/${active.id}`, { method: "PATCH", body: JSON.stringify({ slug, data: commitForm(data, listTexts), expectedVersion: active.version }) });
    if (!result.body.item) {
      fail(result, "Не удалось сохранить черновик");
      return null;
    }
    replaceItem(result.body.item);
    return result.body.item;
  }

  async function saveDraft() {
    setBusy(true);
    const saved = await saveForm();
    setBusy(false);
    if (saved) setNotice({ tone: "ok", text: "Черновик сохранён" });
  }

  async function publish() {
    if (!active || !editable) return;
    setBusy(true);
    const base = dirty ? await saveForm() : active;
    if (!base) {
      setBusy(false);
      return;
    }
    const result = await request(`/api/admin/content/${type}/${base.id}`, { method: "PATCH", body: JSON.stringify({ action: "publish", expectedVersion: base.version }) });
    setBusy(false);
    if (!result.body.item) return fail(result, "Не удалось опубликовать");
    replaceItem(result.body.item);
    setNotice({ tone: "ok", text: dirty ? "Правки сохранены и опубликованы" : "Опубликовано" });
  }

  async function unpublish() {
    if (!active || !editable) return;
    if (!window.confirm(`Снять «${titleOf(active)}» с сайта? Страница ${active.publishedPath ?? active.path} перестанет открываться у посетителей, черновик останется.`)) return;
    if (dirty && !window.confirm(DISCARD)) return;
    setBusy(true);
    const result = await request(`/api/admin/content/${type}/${active.id}`, { method: "PATCH", body: JSON.stringify({ action: "unpublish", expectedVersion: active.version }) });
    setBusy(false);
    if (!result.body.item) return fail(result, "Не удалось снять с публикации");
    replaceItem(result.body.item);
    setNotice({ tone: "ok", text: "Снято с публикации, черновик сохранён" });
  }

  async function remove() {
    if (!active || !editable) return;
    const live = active.publishedData ? ` Она опубликована: страница ${active.publishedPath ?? active.path} перестанет открываться.` : "";
    if (!window.confirm(`Удалить «${titleOf(active)}»?${live} Действие нельзя отменить из Studio.`)) return;
    setBusy(true);
    const result = await request(`/api/admin/content/${type}/${active.id}`, { method: "DELETE", body: JSON.stringify({ expectedVersion: active.version }) });
    if (!result.body.ok) {
      setBusy(false);
      return fail(result, "Не удалось удалить запись");
    }
    applyList(await request(`/api/admin/content/${type}?status=all`));
    setBusy(false);
    setNotice({ tone: "ok", text: "Удалено" });
  }

  async function rollback(version: number) {
    if (!active || busy || revisions.id !== active.id) return;
    if (dirty && !window.confirm(DISCARD)) return;
    if (!window.confirm(`Восстановить версию v${version} «${titleOf(active)}» как текущий черновик?`)) return;
    setBusy(true);
    const result = await request(`/api/admin/content/${type}/${active.id}/versions`, { method: "POST", body: JSON.stringify({ version, expectedVersion: active.version }) });
    setBusy(false);
    if (!result.body.item) return fail(result, "Не удалось восстановить версию");
    replaceItem(result.body.item);
    setNotice({ tone: "ok", text: `Версия v${version} восстановлена как черновик` });
  }

  // ---------- files ----------
  async function uploadFiles(list: FileList | null) {
    if (!list?.length) return;
    // Same rules as the server (D4), checked first so the editor gets a clear reason.
    const refused = filesProblem(Array.from(list));
    if (refused) {
      setNotice({ tone: "error", text: refused });
      return;
    }
    setBusy(true);
    try {
      for (const file of Array.from(list)) await uploadStudioFile(file, type);
      const before = files.length;
      const after = await loadFiles();
      // The file list is written by the storage callback, which can arrive a moment later (F35).
      setNotice(after !== null && after < before + list.length
        ? { tone: "ok", text: "Файлы загружены. Если их ещё нет в списке, нажмите «Обновить список» через несколько секунд." }
        : { tone: "ok", text: "Файлы загружены" });
    } catch (error) {
      setNotice({ tone: "error", text: error instanceof Error && error.message ? error.message : "Файл не загружен" });
    } finally {
      setBusy(false);
    }
  }

  async function removeFile(file: FileAsset) {
    if (!window.confirm(`Удалить файл ${file.filename}? Это необратимо.`)) return;
    let result = await request("/api/admin/files", { method: "DELETE", body: JSON.stringify({ id: file.id }) });
    // Files still used on the site are refused first and listed (F7).
    if (result.status === 409 && result.body.usages?.length) {
      if (!window.confirm(`Файл используется: ${result.body.usages.join(", ")}. После удаления там будет битое изображение. Всё равно удалить?`)) return;
      result = await request("/api/admin/files", { method: "DELETE", body: JSON.stringify({ id: file.id, force: true }) });
    }
    if (!result.body.ok) return fail(result, "Не удалось удалить файл");
    await loadFiles();
    setNotice({ tone: "ok", text: "Файл удалён" });
  }

  async function copy(text: string) {
    try {
      await navigator.clipboard.writeText(text);
      setNotice({ tone: "ok", text: "Адрес скопирован" });
    } catch {
      setNotice({ tone: "error", text: `Не удалось скопировать. Адрес: ${text}` });
    }
  }

  function attachToCase(url: string, contentType: string) {
    if (type !== "case") return;
    const media = Array.isArray(data.media) ? [...data.media] : [];
    media.push({ id: `asset-${Date.now()}`, type: contentType.startsWith("video/") ? "video" : "image", src: url, alt: "" });
    setData((current) => ({ ...current, media }));
    setView("content");
    setNotice({ tone: "ok", text: "Файл добавлен в черновик кейса. Заполните описание и сохраните." });
  }

  // ---------- view ----------
  const status = active?.status ?? "";
  const statusText = status === "published" ? (dirty ? "Опубликовано · есть несохранённые правки" : "Опубликовано") : status === "changes" ? "Черновик с изменениями" : "Черновик";
  const historyRows = active && revisions.id === active.id ? revisions.rows : [];

  return (
    <section className="content-studio">
      <header className="content-studio-head">
        <div>
          <span>CMS</span>
          <h1>Контент и публикации</h1>
          <p>Записи сайта, файлы и история изменений.</p>
        </div>
        <div className="content-studio-head-actions">
          <a href="/studio/telegram">Заявки и Telegram</a>
          <a href="/studio/links">Карта ссылок</a>
          <a href="/studio?engine=puck">Главная (Puck)</a>
          <button type="button" onClick={() => void reloadList()} disabled={busy}><RefreshCw size={14} aria-hidden="true" /> Обновить</button>
        </div>
      </header>
      <nav className="content-studio-tabs">
        <button type="button" className={view === "content" ? "active" : ""} onClick={() => setView("content")}><Pencil size={14} aria-hidden="true" /> Контент</button>
        <button type="button" className={view === "files" ? "active" : ""} onClick={() => setView("files")}><FolderOpen size={14} aria-hidden="true" /> Файлы</button>
        <button type="button" className={view === "audit" ? "active" : ""} onClick={() => setView("audit")}><History size={14} aria-hidden="true" /> Лог изменений</button>
      </nav>

      {view === "content" && (
        <div className="content-studio-body">
          <aside className="content-studio-list">
            <div className="content-studio-type-tabs">
              {LISTED_CONTENT_TYPES.map((item) => (
                <button type="button" key={item} className={type === item ? "active" : ""} onClick={() => chooseType(item)} disabled={busy}>{CONTENT_LABELS[item]}</button>
              ))}
            </div>
            {editable && <button type="button" className="content-new" onClick={() => void createNew()} disabled={busy}><FilePlus2 size={15} aria-hidden="true" /> Новый</button>}
            {editable && items.length > 1 && <p className="content-order-hint">Порядок как на сайте. Перетащите запись или нажмите ↑/↓.</p>}
            <ol
              className="content-items"
              onDragOver={(event) => orderDrag && event.preventDefault()}
              onDrop={(event) => {
                if (!orderDrag) return;
                event.preventDefault();
                const { from, to } = orderDrag;
                setOrderDrag(null);
                if (to !== null) void moveItem(from, to > from ? to - 1 : to);
              }}
            >
              {items.map((item, index) => (
                <li
                  key={item.id}
                  className={"content-item" + (orderDrag?.from === index ? " is-source" : "") + (orderDrag?.to === index ? " drop-before" : "") + (orderDrag?.to === index + 1 && index === items.length - 1 ? " drop-after" : "")}
                  draggable={editable && !busy}
                  onDragStart={(event) => { event.dataTransfer.effectAllowed = "move"; event.dataTransfer.setData("text/plain", titleOf(item)); setOrderDrag({ from: index, to: null }); }}
                  onDragOver={(event) => {
                    if (!orderDrag) return;
                    event.preventDefault();
                    const box = event.currentTarget.getBoundingClientRect();
                    const to = event.clientY < box.top + box.height / 2 ? index : index + 1;
                    if (to !== orderDrag.to) setOrderDrag({ ...orderDrag, to });
                  }}
                  onDragEnd={() => setOrderDrag(null)}
                >
                  <button type="button" className={item.id === activeId ? "selected" : ""} onClick={() => choose(item)} disabled={busy}>
                    <span>{item.status === "published" ? "Опубликовано" : item.status === "changes" ? "Есть изменения" : "Черновик"}</span>
                    <strong>{titleOf(item)}</strong>
                    <small>{item.path}</small>
                  </button>
                  {editable && items.length > 1 && (
                    <span className="content-item-order">
                      <button type="button" onClick={() => void moveItem(index, index - 1)} disabled={busy || index === 0} aria-label={`${titleOf(item)}: выше`} title="Выше"><ArrowUp size={12} aria-hidden="true" /></button>
                      <GripVertical size={14} aria-hidden="true" />
                      <button type="button" onClick={() => void moveItem(index, index + 1)} disabled={busy || index === items.length - 1} aria-label={`${titleOf(item)}: ниже`} title="Ниже"><ArrowDown size={12} aria-hidden="true" /></button>
                    </span>
                  )}
                </li>
              ))}
            </ol>
          </aside>
          <div className="content-editor">
            {active ? (
              <>
                <div className="content-editor-top">
                  <div><span>{CONTENT_LABELS[type]} / v{active.version}</span><h2>{titleOf(active)}</h2></div>
                  <div className={`content-status ${status}${dirty ? " dirty" : ""}`}>{statusText}</div>
                </div>
                <div className="content-url-box">
                  <span>Адрес</span>
                  <code>{active.path}</code>
                  <button type="button" onClick={() => void copy(active.path)} aria-label="Скопировать адрес страницы"><Copy size={13} aria-hidden="true" /></button>
                </div>
                <div className="content-history">
                  <div className="content-history-head">
                    <div><span>История версий</span><strong>{historyRows.length} изменений</strong></div>
                    <button type="button" onClick={() => void loadRevisions(active.id)}><RefreshCw size={13} aria-hidden="true" /> Обновить</button>
                  </div>
                  <div className="content-history-list">
                    {historyRows.slice(0, 20).map((row) => {
                      const snapshot = row.afterData;
                      const snapshotData = snapshot?.data && typeof snapshot.data === "object" ? (snapshot.data as Record<string, unknown>) : null;
                      const title = String(snapshotData ? snapshotData.title ?? snapshotData.name ?? snapshot?.slug ?? "Версия" : row.action);
                      const isCurrent = snapshot?.version === active.version;
                      return (
                        <article className={`content-history-row ${isCurrent ? "current" : ""}`} key={row.id}>
                          <div><b>v{String(snapshot?.version ?? "—")}</b><strong>{row.action}</strong><span>{title}</span></div>
                          <time>{new Date(row.createdAt).toLocaleString("ru-RU")}</time>
                          {!isCurrent && Boolean(snapshotData) && <button type="button" onClick={() => void rollback(Number(snapshot?.version))} disabled={busy}>Восстановить</button>}
                        </article>
                      );
                    })}
                  </div>
                </div>

                {editable ? (
                  <fieldset className="content-form" disabled={busy}>
                    <label className="content-field"><span>Slug (адрес)</span><input value={slug} onChange={(event) => setSlug(event.target.value)} /></label>
                    <div className="content-grid">
                      {fieldNames(type).map((key) => (
                        <label className={`content-field ${isMultiline(key) ? "wide" : ""}`} key={key}>
                          <span>{fieldLabel(key)}{isListField(key) ? " — по одному на строку" : ""}</span>
                          {isListField(key) ? (
                            <textarea rows={4} value={listTexts[key] ?? ""} onChange={(event) => setListTexts((current) => ({ ...current, [key]: event.target.value }))} />
                          ) : isMultiline(key) ? (
                            <textarea rows={key === "body" ? 8 : 4} value={String(data[key] ?? "")} onChange={(event) => setData((current) => ({ ...current, [key]: event.target.value }))} />
                          ) : (
                            <input value={String(data[key] ?? "")} onChange={(event) => setData((current) => ({ ...current, [key]: event.target.value }))} />
                          )}
                        </label>
                      ))}
                    </div>
                    {type === "case" && (
                      <ContentMediaEditor
                        media={data.media}
                        disabled={busy}
                        onChange={(media) => setData((current) => ({ ...current, media }))}
                        onAppend={(items) => setData((current) => ({ ...current, media: [...(Array.isArray(current.media) ? current.media : []), ...items] }))}
                      />
                    )}
                  </fieldset>
                ) : (
                  // The homepage lives in Puck: editing, publishing and deleting it here would skip Puck's checks (F16, N1, N3).
                  <div className="content-puck-link">
                    <div><span>Визуальный редактор</span><strong>Главная редактируется и публикуется только в Puck</strong><small>Там же проверяются ссылки, изображения и SEO перед публикацией.</small></div>
                    <a className="button button-dark" href="/studio?engine=puck">Открыть Puck</a>
                  </div>
                )}

                {editable && (
                  <div className="content-actions">
                    <button type="button" className="danger" onClick={() => void remove()} disabled={busy}><Trash2 size={14} aria-hidden="true" /> Удалить</button>
                    <div>
                      {active.publishedData && <button type="button" onClick={() => void unpublish()} disabled={busy}><X size={14} aria-hidden="true" /> Снять с сайта</button>}
                      <button type="button" onClick={() => void saveDraft()} disabled={busy || !dirty}><Save size={14} aria-hidden="true" /> Сохранить черновик</button>
                      <button type="button" className="publish" onClick={() => void publish()} disabled={busy || (!dirty && status === "published")}><Send size={14} aria-hidden="true" /> {dirty ? "Сохранить и опубликовать" : "Опубликовать"}</button>
                    </div>
                  </div>
                )}
                {notice && <div className={`content-message ${notice.tone}`} role={notice.tone === "error" ? "alert" : "status"}>{notice.text}</div>}
              </>
            ) : (
              <div className="content-empty">
                <File size={32} aria-hidden="true" />
                <h2>Пока нет записей</h2>
                <p>{notice?.tone === "error" ? notice.text : "Создайте первый черновик кнопкой «Новый»."}</p>
              </div>
            )}
          </div>
        </div>
      )}

      {view === "files" && (
        <div className="content-files-view">
          <div
            className="file-drop"
            onDragOver={(event) => { if (!busy && event.dataTransfer.types.includes("Files")) event.preventDefault(); }}
            onDrop={(event) => { if (busy || !event.dataTransfer.files.length) return; event.preventDefault(); void uploadFiles(event.dataTransfer.files); }}
          >
            <Upload size={20} aria-hidden="true" />
            <div><strong>Файлы</strong><p>Перетащите сюда фото, видео, PDF или геоданные (DWG, DXF, LAS/LAZ, E57, GeoTIFF, KML/KMZ, ZIP).</p></div>
            <button type="button" onClick={() => void loadFiles()} disabled={busy}><RefreshCw size={13} aria-hidden="true" /> Обновить список</button>
            <label><ImagePlus size={14} aria-hidden="true" /> Загрузить<input type="file" multiple onChange={(event) => { void uploadFiles(event.target.files); event.currentTarget.value = ""; }} /></label>
          </div>
          {notice && <div className={`content-message ${notice.tone}`} role={notice.tone === "error" ? "alert" : "status"}>{notice.text}</div>}
          <div className="file-grid">
            {files.map((file) => (
              <article className="file-card" key={file.id}>
                <div className="file-preview">{file.contentType.startsWith("image/") ? <img src={file.url} alt="" /> : file.contentType.startsWith("video/") ? <video src={file.url} muted preload="metadata" /> : <File size={22} aria-hidden="true" />}</div>
                <strong title={file.filename}>{file.filename}</strong>
                <small>{Math.max(1, Math.round(file.size / 1024))} KB · {file.folder}</small>
                <div>
                  <button type="button" onClick={() => void copy(file.url)}><Link2 size={13} aria-hidden="true" /> URL</button>
                  {type === "case" && <button type="button" onClick={() => attachToCase(file.url, file.contentType)}>В кейс</button>}
                  <button type="button" className="icon" onClick={() => void removeFile(file)} aria-label={`Удалить файл ${file.filename}`}><Trash2 size={13} aria-hidden="true" /></button>
                </div>
              </article>
            ))}
          </div>
        </div>
      )}

      {view === "audit" && (
        <div className="audit-view">
          <div className="audit-head"><span>Лог изменений</span><button type="button" onClick={() => setView("content")}>К контенту</button></div>
          {notice?.tone === "error" && <div className="content-message error" role="alert">{notice.text}</div>}
          <div className="audit-list">
            {audit.map((row) => (
              <article className="audit-row" key={row.id}>
                <span>#{row.id}</span><strong>{row.action}</strong><b>{row.entityType}</b><code>{row.entityId}</code>
                <time>{new Date(row.createdAt).toLocaleString("ru-RU")}</time>
                <details><summary>Данные</summary><pre>{JSON.stringify({ before: row.beforeData, after: row.afterData, meta: row.metadata }, null, 2)}</pre></details>
              </article>
            ))}
          </div>
        </div>
      )}
    </section>
  );
}
