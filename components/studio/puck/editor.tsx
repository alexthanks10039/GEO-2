"use client";

import { Puck, Render, type Data } from "@puckeditor/core";
// Static Puck styles without the external Inter @import: otherwise Puck injects its own <style> that loads
// https://rsms.me/inter/inter.css in the editor's browser (docs/PUCK.md §14.2).
import "@puckeditor/core/no-external.css";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import config, { type PuckSiteComponents, type PuckSiteMetadata, type PuckSiteRootProps } from "@/components/studio/puck/config";
import { startingPuckData } from "@/components/studio/puck/page-starters";
import { PagePicker } from "@/components/studio/puck/page-picker";
import { pagePath, pageTitle } from "@/lib/site-pages";
import { puckDictionaryRu } from "@/components/studio/puck/dictionary";
import { canvasOverrides } from "@/components/studio/puck/canvas-controls";
import { useDialog, usePuckA11yLabels } from "@/components/studio/puck/a11y";
import { editorPlugins } from "@/components/studio/puck/sections-panel";
import { checkPuckPage, type PublishIssue } from "@/components/studio/puck/publish-checks";
import { StudioLogout } from "@/components/studio/studio-logout";
import { toCase, toService } from "@/lib/content-model";
import type { CmsContent } from "@/lib/cms-types";

type PageData = Data<PuckSiteComponents, PuckSiteRootProps>;

const LOCAL_KEY = "malaya-studio-puck-draft-v2";
/** The browser copy of each page; the homepage keeps the key it always had. */
export const localKeyFor = (slug: string) => (slug === "home" ? LOCAL_KEY : `${LOCAL_KEY}:${slug}`);
const LEGACY_LOCAL_KEY = "malaya-studio-puck-draft";
const API_BASE = "/api/admin/content/page";
const AUTOSAVE_MS = 800;
const EDITOR_PLUGINS = editorPlugins({ blocks: puckDictionaryRu["plugin-blocks"] ?? "Блоки", outline: puckDictionaryRu["plugin-outline"] ?? "Структура" });

type CmsPage = CmsContent & { type: "page" };
type LocalDraft = { data: PageData; savedAt: string; baseVersion: number };
type CmsVersion = { id: number; version: number; action: string; createdAt: string };
type ApiPayload<T> = { ok?: boolean; item?: T; items?: T[]; message?: string };

type SaveState =
  | { kind: "loading" }
  | { kind: "synced" }
  | { kind: "dirty" }
  | { kind: "saving" }
  | { kind: "saved"; at: string }
  | { kind: "published"; at: string }
  | { kind: "local"; reason: string }
  | { kind: "conflict" }
  | { kind: "loadError"; message: string }
  | { kind: "error"; message: string };

const STATUS_TEXT: Record<SaveState["kind"], string> = {
  loading: "Загрузка…",
  synced: "Синхронизировано",
  dirty: "Есть изменения",
  saving: "Сохранение…",
  saved: "Черновик сохранён",
  published: "Опубликовано",
  local: "Только в браузере",
  conflict: "Конфликт версий",
  loadError: "Страница не загружена",
  error: "Ошибка сохранения",
};

/** Network errors and HTML error pages arrive in English or as JSON parse errors: say it plainly (N5). */
function readable(error: unknown, fallback: string): string {
  const message = error instanceof Error ? error.message : "";
  if (!message || /failed to fetch|networkerror|unexpected token|load failed/i.test(message)) return fallback;
  if (/^Ошибка \d+$/.test(message)) return fallback;
  return message;
}

class ApiError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
  }
}

async function api<T>(url: string, init?: RequestInit): Promise<ApiPayload<T>> {
  const response = await fetch(url, { cache: "no-store", ...init, headers: { "Content-Type": "application/json", ...(init?.headers ?? {}) } });
  if (response.status === 401) {
    window.location.replace(new URL("/studio/login", window.location.origin).toString());
    throw new ApiError("Сессия истекла — войдите снова", 401);
  }
  const payload = (await response.json().catch(() => ({}))) as ApiPayload<T>;
  if (!response.ok || !payload.ok) throw new ApiError(payload.message || `Ошибка ${response.status}`, response.status);
  return payload;
}

function isPuckData(value: unknown): value is PageData {
  if (!value || typeof value !== "object") return false;
  const data = value as Partial<PageData>;
  return Array.isArray(data.content) && typeof data.root === "object" && data.root !== null;
}

function puckFromCms(value: unknown): PageData | null {
  if (!value || typeof value !== "object") return null;
  const record = value as { kind?: string; puck?: unknown };
  return record.kind === "puck-page" && isPuckData(record.puck) ? record.puck : null;
}

function wrapForCms(data: PageData, slug: string) {
  const title = data.root?.props?.pageTitle || pageTitle(slug);
  return { title, description: data.root?.props?.pageDescription || "", slug, kind: "puck-page", path: pagePath(slug), puck: data };
}

function readLocal(key: string): LocalDraft | null {
  try {
    const raw = window.localStorage.getItem(key);
    if (raw) {
      const parsed = JSON.parse(raw) as LocalDraft;
      if (isPuckData(parsed?.data)) return parsed;
    }
    const legacy = key === LOCAL_KEY ? window.localStorage.getItem(LEGACY_LOCAL_KEY) : null;
    if (legacy) {
      const parsed = JSON.parse(legacy) as unknown;
      if (isPuckData(parsed)) return { data: parsed, savedAt: new Date(0).toISOString(), baseVersion: 0 };
    }
  } catch {
    // Corrupted local draft: ignore, the server copy wins.
  }
  return null;
}

function writeLocal(key: string, draft: LocalDraft | null) {
  try {
    if (draft) window.localStorage.setItem(key, JSON.stringify(draft));
    else window.localStorage.removeItem(key);
    if (key === LOCAL_KEY) window.localStorage.removeItem(LEGACY_LOCAL_KEY);
  } catch {
    // Storage full or blocked: the CMS copy is still the source of truth.
  }
}

const sameData = (left: unknown, right: unknown) => JSON.stringify(left) === JSON.stringify(right);
const time = (iso: string) => new Date(iso).toLocaleTimeString("ru-RU", { hour: "2-digit", minute: "2-digit" });

/** The Puck editor of one page (`slug`, debug list 10); `title` names a new page before its first save. */
export function PuckStudio({ slug = "home", title = "" }: { slug?: string; title?: string }) {
  const localKey = localKeyFor(slug);
  const [starting] = useState<PageData>(() => startingPuckData(slug, title));
  const [data, setData] = useState<PageData>(starting);
  const [cmsPages, setCmsPages] = useState<CmsPage[]>([]);
  const [editorKey, setEditorKey] = useState(0);
  const [state, setState] = useState<SaveState>({ kind: "loading" });
  const [remote, setRemote] = useState<CmsPage | null>(null);
  // A new page is named by the editor; a saved one by its record.
  const name = pageTitle(slug, title || (typeof remote?.data?.title === "string" ? remote.data.title.replace(/ — Малая геодезия$/, "") : undefined));
  const [metadata, setMetadata] = useState<PuckSiteMetadata>({});
  const [recovery, setRecovery] = useState<LocalDraft | null>(null);
  const [issues, setIssues] = useState<{ list: PublishIssue[]; data: PageData } | null>(null);
  const [history, setHistory] = useState<CmsVersion[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [preview, setPreview] = useState<"draft" | "published" | null>(null);

  const remoteRef = useRef<CmsPage | null>(null);
  const latestRef = useRef<PageData>(starting);
  const timerRef = useRef<number | null>(null);
  const queueRef = useRef<Promise<unknown>>(Promise.resolve());
  const localOnlyRef = useRef(false);
  const loadFailedRef = useRef(false);
  const publishingRef = useRef(false);
  const [previewSnapshot, setPreviewSnapshot] = useState<PageData | null>(null);
  const stateRef = useRef<SaveState>(state);
  const editorRef = useRef<HTMLDivElement>(null);
  usePuckA11yLabels(editorRef, state.kind !== "loading");
  const issuesRef = useDialog<HTMLElement>(Boolean(issues), () => !busy && setIssues(null));
  const historyRef = useDialog<HTMLElement>(Boolean(history), () => !busy && setHistory(null));
  const previewRef = useDialog<HTMLElement>(Boolean(preview), () => setPreview(null));
  useEffect(() => {
    stateRef.current = state;
  }, [state]);

  const applyRemote = useCallback((page: CmsPage | null) => {
    remoteRef.current = page;
    setRemote(page);
  }, []);

  const replaceEditorData = useCallback((next: PageData) => {
    latestRef.current = next;
    setData(next);
    setEditorKey((key) => key + 1); // Puck treats `data` as initial data: remount to load new content.
  }, []);

  // ---------- load ----------
  useEffect(() => {
    let cancelled = false;
    (async () => {
      const local = readLocal(localKey);
      try {
        const [health, pages, services, cases] = await Promise.all([
          fetch("/api/health", { cache: "no-store" }).then((r) => r.json() as Promise<{ checks?: { databaseConfigured?: boolean } }>).catch(() => ({ checks: { databaseConfigured: undefined } })),
          api<CmsPage>(API_BASE),
          api<CmsContent>("/api/admin/content/service").catch(() => ({ items: [] as CmsContent[] })),
          api<CmsContent>("/api/admin/content/case").catch(() => ({ items: [] as CmsContent[] })),
        ]);
        if (cancelled) return;
        setMetadata({
          services: (services.items ?? []).filter((item) => item.publishedData).map(toService),
          cases: (cases.items ?? []).filter((item) => item.publishedData).map(toCase),
        });
        setCmsPages(pages.items ?? []);
        const page = (pages.items ?? []).find((item) => item.slug === slug || item.path === pagePath(slug)) ?? null;
        applyRemote(page);
        const server = page ? puckFromCms(page.data) : null;
        const start = server ?? starting;
        latestRef.current = start;
        setData(start);

        if (health.checks?.databaseConfigured === false) {
          localOnlyRef.current = true;
          setState({ kind: "local", reason: "База данных не подключена (DATABASE_URL). Правки сохраняются только в этом браузере, публикация недоступна." });
          if (local && !sameData(local.data, start)) {
            latestRef.current = local.data;
            setData(local.data);
          }
        } else {
          setState({ kind: "synced" });
          if (local && !sameData(local.data, start)) setRecovery(local);
        }
      } catch (error) {
        if (cancelled) return;
        // The real page is unknown: show the browser copy if any, but never autosave or POST a second page (F14).
        loadFailedRef.current = true;
        if (local) {
          latestRef.current = local.data;
          setData(local.data);
        }
        setState({ kind: "loadError", message: readable(error, "Не удалось загрузить страницу из CMS: нет связи или база недоступна. Правки сейчас не сохраняются.") });
      } finally {
        if (!cancelled) setEditorKey((key) => key + 1);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [applyRemote, localKey, slug, starting]);

  // ---------- save ----------
  /** Puts a job in the single save queue: saves and publishes never overlap (F9). */
  const enqueue = useCallback(<T,>(run: () => Promise<T>): Promise<T> => {
    const job = queueRef.current.then(run, run);
    queueRef.current = job.catch(() => undefined);
    return job;
  }, []);

  /** After any failure the browser copy must hold the newest edits, so the banners' promise is true (F8, F11). */
  const keepLocal = useCallback(() => {
    writeLocal(localKey, { data: latestRef.current, savedAt: new Date().toISOString(), baseVersion: remoteRef.current?.version ?? 0 });
  }, [localKey]);

  const saveNow = useCallback((next: PageData, options: { force?: boolean } = {}) => {
    if (localOnlyRef.current) return Promise.resolve(remoteRef.current);
    if (loadFailedRef.current) return Promise.reject(new Error("Страница не загружена из CMS"));
    const run = async () => {
      setState({ kind: "saving" });
      let page = remoteRef.current;
      if (options.force && page) {
        const fresh = await api<CmsPage>(`${API_BASE}/${page.id}`);
        page = fresh.item ?? page;
      }
      const payload = page
        ? await api<CmsPage>(`${API_BASE}/${page.id}`, { method: "PATCH", body: JSON.stringify({ slug, data: wrapForCms(next, slug), expectedVersion: page.version }) })
        : await api<CmsPage>(API_BASE, { method: "POST", body: JSON.stringify({ slug, data: wrapForCms(next, slug) }) });
      const saved = payload.item ?? null;
      applyRemote(saved);
      const upToDate = sameData(latestRef.current, next);
      // Clear the browser copy only when it holds nothing newer; otherwise re-base it on the new version (F10, F11).
      if (upToDate) writeLocal(localKey, null);
      else writeLocal(localKey, { data: latestRef.current, savedAt: new Date().toISOString(), baseVersion: saved?.version ?? 0 });
      setState(upToDate ? { kind: "saved", at: new Date().toISOString() } : { kind: "dirty" });
      return saved;
    };
    return enqueue(run).catch((error: unknown) => {
      keepLocal();
      if (error instanceof ApiError && error.status === 409) setState({ kind: "conflict" });
      else if (error instanceof ApiError && error.status === 404) {
        // The page record is gone (deleted or a reset database): the next save creates it again (N4).
        applyRemote(null);
        setState({ kind: "error", message: "Страница не найдена в CMS. Нажмите «Повторить» — она будет создана заново из ваших правок." });
      } else setState({ kind: "error", message: readable(error, "Не удалось сохранить: нет связи с сервером. Правки остаются в этом браузере.") });
      throw error;
    });
  }, [applyRemote, enqueue, keepLocal, localKey, slug]);

  const onChange = useCallback((next: PageData) => {
    if (sameData(next, latestRef.current)) return;
    latestRef.current = next;
    writeLocal(localKey, { data: next, savedAt: new Date().toISOString(), baseVersion: remoteRef.current?.version ?? 0 });
    if (localOnlyRef.current || loadFailedRef.current) return;
    if (stateRef.current.kind === "conflict") return; // wait for the user to resolve
    setState({ kind: "dirty" });
    if (timerRef.current) window.clearTimeout(timerRef.current);
    // While a publish is running, edits wait: they are saved right after it (F9).
    if (publishingRef.current) return;
    timerRef.current = window.setTimeout(() => void saveNow(next).catch(() => undefined), AUTOSAVE_MS);
  }, [localKey, saveNow]);

  const flush = useCallback(() => {
    if (timerRef.current) window.clearTimeout(timerRef.current);
    return saveNow(latestRef.current);
  }, [saveNow]);

  // Ctrl/Cmd+S and leave-page protection.
  useEffect(() => {
    const keydown = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "s") {
        event.preventDefault();
        void flush().catch(() => undefined);
      }
    };
    const beforeUnload = (event: BeforeUnloadEvent) => {
      const kind = stateRef.current.kind;
      if (kind === "dirty" || kind === "saving" || kind === "conflict" || kind === "error") {
        event.preventDefault();
        event.returnValue = "";
      }
    };
    window.addEventListener("keydown", keydown);
    window.addEventListener("beforeunload", beforeUnload);
    return () => {
      window.removeEventListener("keydown", keydown);
      window.removeEventListener("beforeunload", beforeUnload);
    };
  }, [flush]);

  // ---------- publish ----------
  const publishChecked = useCallback(async (next: PageData) => {
    setIssues(null);
    setBusy(true);
    publishingRef.current = true;
    try {
      if (timerRef.current) window.clearTimeout(timerRef.current);
      latestRef.current = next;
      const page = await saveNow(next);
      if (!page) throw new Error("Страница не сохранена");
      // Publish in the same queue, and only if the server draft is still exactly the checked page (F9).
      const published = await enqueue(async () => {
        const current = remoteRef.current;
        if (!current || current.version !== page.version || !sameData(puckFromCms(current.data), next)) {
          throw new Error("Пока шла публикация, черновик изменился. Проверьте страницу и опубликуйте ещё раз.");
        }
        setState({ kind: "saving" });
        return api<CmsPage>(`${API_BASE}/${page.id}`, { method: "PATCH", body: JSON.stringify({ action: "publish", expectedVersion: page.version }) });
      });
      applyRemote(published.item ?? null);
      setState({ kind: "published", at: new Date().toISOString() });
    } catch (error) {
      if (error instanceof ApiError && error.status === 409) {
        keepLocal();
        setState({ kind: "conflict" }); // F8: never leave «Сохранение…» hanging
      } else if (stateRef.current.kind !== "conflict") {
        setState({ kind: "error", message: readable(error, "Не удалось опубликовать: нет связи с сервером.") });
      }
    } finally {
      publishingRef.current = false;
      setBusy(false);
      // Edits made during the publish are saved now.
      if (!sameData(latestRef.current, next) && !localOnlyRef.current) void saveNow(latestRef.current).catch(() => undefined);
    }
  }, [applyRemote, enqueue, keepLocal, saveNow]);

  const onPublish = useCallback(async (next: PageData) => {
    if (localOnlyRef.current) {
      setIssues({ list: [{ level: "error", block: "Студия", message: "Публикация недоступна: база данных не подключена." }], data: next });
      return;
    }
    const list = checkPuckPage(next, slug);
    if (list.length) {
      setIssues({ list, data: next });
      return;
    }
    await publishChecked(next);
  }, [publishChecked, slug]);

  // ---------- conflict / recovery / history ----------
  const loadServerVersion = async () => {
    const page = remoteRef.current;
    if (!page) return;
    // F13: this replaces the edits in this tab; ask first instead of discarding silently.
    if (!window.confirm("Ваши правки в этой вкладке будут заменены версией с сервера и удалены из браузера. Продолжить?")) return;
    setBusy(true);
    try {
      const fresh = await api<CmsPage>(`${API_BASE}/${page.id}`);
      applyRemote(fresh.item ?? null);
      replaceEditorData(puckFromCms(fresh.item?.data) ?? starting);
      writeLocal(localKey, null);
      setState({ kind: "synced" });
    } catch (error) {
      setState({ kind: "error", message: error instanceof Error ? error.message : "Не удалось загрузить" });
    } finally {
      setBusy(false);
    }
  };

  const overwriteServer = async () => {
    setBusy(true);
    try {
      await saveNow(latestRef.current, { force: true });
    } catch {
      // state already set by saveNow
    } finally {
      setBusy(false);
    }
  };

  const openHistory = async () => {
    const page = remoteRef.current;
    if (!page) return;
    setBusy(true);
    try {
      const payload = await api<CmsVersion>(`${API_BASE}/${page.id}/versions`);
      setHistory(payload.items ?? []);
    } catch (error) {
      setState({ kind: "error", message: error instanceof Error ? error.message : "История недоступна" });
    } finally {
      setBusy(false);
    }
  };

  const rollback = async (version: number) => {
    const page = remoteRef.current;
    if (!page || !window.confirm(`Восстановить версию v${version} как черновик? Опубликованная страница не изменится до публикации.`)) return;
    setBusy(true);
    try {
      await queueRef.current;
      const payload = await api<CmsPage>(`${API_BASE}/${page.id}/versions`, { method: "POST", body: JSON.stringify({ version, expectedVersion: remoteRef.current?.version }) });
      applyRemote(payload.item ?? null);
      replaceEditorData(puckFromCms(payload.item?.data) ?? starting);
      setHistory(null);
      setState({ kind: "saved", at: new Date().toISOString() });
    } catch (error) {
      if (error instanceof ApiError && error.status === 409) setState({ kind: "conflict" });
      else setState({ kind: "error", message: error instanceof Error ? error.message : "Не удалось восстановить" });
    } finally {
      setBusy(false);
    }
  };

  // F12: the draft preview shows the edits as they are when Preview is opened, not the data from load time.
  const previewData = useMemo(() => (preview === "published" ? puckFromCms(remote?.publishedData) : preview ? previewSnapshot : null), [preview, remote, previewSnapshot]);
  const unpublished = remote?.status === "changes" || (remote?.status === "draft");
  const staleRecovery = Boolean(recovery && remote && recovery.baseVersion > 0 && recovery.baseVersion < remote.version);
  const statusDetail =
    state.kind === "saved" || state.kind === "published" ? `в ${time(state.at)}` :
    state.kind === "error" || state.kind === "loadError" ? state.message :
    state.kind === "local" ? state.reason : "";

  if (state.kind === "loading") {
    return (
      <div className="puck-studio-loading" role="status">
        <span className="puck-studio-loader-dot" />
        <strong>PUCK STUDIO</strong>
        <span>Загрузка страницы из CMS…</span>
      </div>
    );
  }

  return (
    <section className="puck-studio-page">
      <div className="puck-studio-shell">
        <div className="puck-studio-toolbar">
          <div className="puck-studio-brand">
            <span>PUCK</span>
            <PagePicker current={slug} name={name} cmsPages={cmsPages} disabled={busy} />
            <small>CMS · v{remote?.version ?? 0}{remote ? (unpublished ? " · есть неопубликованные изменения" : " · опубликовано") : " · ещё не создана"}</small>
          </div>
          <div className="puck-studio-actions">
            <span className={"puck-studio-status puck-status-" + state.kind} role="status" aria-live="polite" title={statusDetail}>
              <i /> {STATUS_TEXT[state.kind]}{statusDetail && state.kind !== "local" ? <small>{statusDetail}</small> : null}
            </span>
            {state.kind === "error" && <button type="button" className="puck-studio-tool" onClick={() => void flush().catch(() => undefined)} disabled={busy}>Повторить</button>}
            {state.kind === "loadError" && <button type="button" className="puck-studio-tool" onClick={() => window.location.reload()}>Перезагрузить</button>}
            <button type="button" className="puck-studio-tool" onClick={() => void openHistory()} disabled={!remote || busy}>История</button>
            <button type="button" className="puck-studio-tool" onClick={() => { setPreviewSnapshot(latestRef.current); setPreview("draft"); }}>Предпросмотр</button>
            <button type="button" className="puck-studio-tool" onClick={() => setPreview("published")} disabled={!remote?.publishedData}>Опубликованная</button>
            <a className="puck-studio-back" href={pagePath(slug)} target="_blank" rel="noreferrer">Открыть на сайте ↗</a>
            <a className="puck-studio-back" href="/studio/content">CMS</a>
            <a className="puck-studio-back" href="/studio/telegram">Заявки</a>
            <a className="puck-studio-back" href="/studio">Studio</a>
            <StudioLogout />
          </div>
        </div>

        {state.kind === "local" && <div className="puck-studio-banner puck-banner-info" role="note">{state.reason}</div>}
        {state.kind === "conflict" && (
          <div className="puck-studio-banner puck-banner-warn" role="alert">
            <span><b>Черновик изменён в другой вкладке или другим редактором.</b> Ваши правки сохранены в браузере и не потеряны.</span>
            <button type="button" onClick={() => void loadServerVersion()} disabled={busy}>Загрузить версию с сервера</button>
            <button type="button" onClick={() => void overwriteServer()} disabled={busy}>Сохранить мою поверх</button>
          </div>
        )}
        {state.kind === "loadError" && (
          <div className="puck-studio-banner puck-banner-warn" role="alert">
            <span><b>Страница «{name}» не загружена из CMS.</b> {state.message} Перезагрузите страницу, когда связь появится.</span>
          </div>
        )}
        {recovery && (
          <div className="puck-studio-banner puck-banner-info" role="alert">
            <span>
              <b>Найден несохранённый черновик из этого браузера</b>{recovery.savedAt !== new Date(0).toISOString() ? ` (${new Date(recovery.savedAt).toLocaleString("ru-RU")})` : ""}.
              {staleRecovery && <> Он основан на версии v{recovery.baseVersion}, а на сервере уже v{remote?.version}: восстановление заменит более новые правки.</>}
            </span>
            <button type="button" onClick={() => {
              // F10: never overwrite a newer server draft without saying so.
              if (staleRecovery && !window.confirm(`На сервере есть более новая версия v${remote?.version}. Заменить её черновиком из браузера (v${recovery.baseVersion})? Старая версия останется в истории.`)) return;
              replaceEditorData(recovery.data); setRecovery(null); setState({ kind: "dirty" }); void saveNow(recovery.data).catch(() => undefined);
            }}>Восстановить</button>
            <button type="button" onClick={() => { writeLocal(localKey, null); setRecovery(null); }}>Отбросить</button>
          </div>
        )}

        {issues && (
          <div className="puck-studio-modal-backdrop" onMouseDown={() => !busy && setIssues(null)}>
            <section ref={issuesRef} className="puck-studio-issues" role="dialog" aria-modal="true" aria-labelledby="puck-issues-title" onMouseDown={(event) => event.stopPropagation()}>
              <h2 id="puck-issues-title">Проверка перед публикацией</h2>
              <ul>
                {issues.list.map((issue, index) => (
                  <li key={index} className={"puck-issue-" + issue.level}><b>{issue.level === "error" ? "Ошибка" : "Внимание"} · {issue.block}</b><span>{issue.message}</span></li>
                ))}
              </ul>
              <div className="puck-studio-issues-actions">
                <button type="button" onClick={() => setIssues(null)} disabled={busy}>Вернуться к правке</button>
                {!issues.list.some((issue) => issue.level === "error") && (
                  <button type="button" className="primary" onClick={() => void publishChecked(issues.data)} disabled={busy}>Опубликовать всё равно</button>
                )}
              </div>
            </section>
          </div>
        )}

        {history && (
          <div className="puck-studio-modal-backdrop" onMouseDown={() => !busy && setHistory(null)}>
            <aside ref={historyRef} className="puck-studio-history" role="dialog" aria-modal="true" aria-label="История версий" onMouseDown={(event) => event.stopPropagation()}>
              <div className="puck-studio-history-head"><div><strong>История версий</strong><small>{history.length} записей</small></div><button type="button" onClick={() => setHistory(null)} aria-label="Закрыть">×</button></div>
              <div className="puck-studio-history-list">
                {history.length === 0 && <div className="puck-studio-empty">История появится после первых сохранений.</div>}
                {history.map((item) => (
                  <div className="puck-studio-history-item" key={item.id}>
                    <div><strong>v{item.version}</strong><span>{item.action}</span></div>
                    <small>{new Date(item.createdAt).toLocaleString("ru-RU")}</small>
                    <button type="button" disabled={busy || item.version === remote?.version} onClick={() => void rollback(item.version)}>Восстановить</button>
                  </div>
                ))}
              </div>
            </aside>
          </div>
        )}

        {preview && previewData && (
          <div className="puck-studio-modal-backdrop" onMouseDown={() => setPreview(null)}>
            <section ref={previewRef} className="puck-studio-preview" role="dialog" aria-modal="true" aria-label="Предпросмотр" onMouseDown={(event) => event.stopPropagation()}>
              <header><div><strong>{preview === "published" ? "Опубликованная версия" : "Текущий черновик"}</strong><small>{preview === "published" ? "то, что видят посетители" : "ещё не опубликовано"}</small></div><button type="button" onClick={() => setPreview(null)} aria-label="Закрыть">×</button></header>
              <div className="puck-studio-preview-frame"><Render config={config} data={previewData} metadata={metadata} /></div>
            </section>
          </div>
        )}

        <div className="puck-studio-editor" ref={editorRef}>
          <Puck
            key={editorKey}
            config={config}
            data={data}
            metadata={metadata}
            dictionary={puckDictionaryRu}
            headerTitle={name}
            headerPath={pagePath(slug)}
            height="100%"
            iframe={{ syncHostStyles: true }}
            overrides={canvasOverrides}
            plugins={EDITOR_PLUGINS}
            ui={{ plugin: { current: "sections" } }}
            viewports={[
              { width: 1440, label: "Десктоп" },
              { width: 1024, label: "Планшет" },
              { width: 390, label: "Телефон" },
            ]}
            onChange={onChange}
            onPublish={onPublish}
          />
        </div>
      </div>
    </section>
  );
}
