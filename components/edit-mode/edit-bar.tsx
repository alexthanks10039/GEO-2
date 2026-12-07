"use client";

import "@/components/edit-mode/edit-mode.css";
import dynamic from "next/dynamic";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { Check, ChevronDown, ChevronUp, Eye, FilePen, LockOpen, LogOut, Paintbrush, PencilLine, Send, SquarePen, X } from "lucide-react";
import { AUTH_DISABLED_HINT } from "@/components/studio/studio-logout";
import type { EditorSession } from "@/components/edit-mode/edit-mode-loader";
import { DEV_ENABLED_KEY, STUDIO_TOGGLE_EVENT } from "@/components/studio/dev-mode";

const LegacyInspector = dynamic(() => import("@/components/studio/dev-mode").then((module) => module.StudioDevMode), { ssr: false });

type EditContext = {
  ok: boolean;
  path: string;
  kind: "entity" | "puck-page" | "collection" | "static";
  type?: string;
  label: string;
  title: string;
  id?: string | null;
  status?: "draft" | "published" | "changes" | null;
  version?: number | null;
  seed?: boolean;
  exists?: boolean;
  data?: Record<string, unknown> | null;
  inlineFields?: string[];
  editUrl: string;
  draftMode: boolean;
  databaseConfigured: boolean;
};

type Toast = { tone: "ok" | "error" | "info"; text: string; action?: { label: string; run: () => void } };

const FIELD_LABEL: Record<string, string> = {
  name: "название", title: "заголовок", description: "описание", when: "когда нужна", deliverable: "результат",
  result: "результат", task: "задача", duration: "срок", deliverables: "состав выдачи", summary: "кратко", body: "текст статьи",
};
const STATUS_LABEL: Record<string, string> = { draft: "не опубликован", published: "опубликован", changes: "есть неопубликованные правки" };
const COLLAPSE_KEY = "malaya-editbar-collapsed";

function readCollapsed() {
  try {
    return window.localStorage.getItem(COLLAPSE_KEY) === "1";
  } catch {
    return false;
  }
}

async function readJson<T>(response: Response): Promise<T & { ok?: boolean; message?: string }> {
  return (await response.json().catch(() => ({}))) as T & { ok?: boolean; message?: string };
}

export default function EditBar({ session }: { session: EditorSession }) {
  const pathname = usePathname();
  const search = useSearchParams();
  const router = useRouter();
  const [ctx, setCtx] = useState<EditContext | null>(null);
  const [collapsed, setCollapsed] = useState(readCollapsed);
  const [textMode, setTextMode] = useState(false);
  const [busy, setBusy] = useState(false);
  const [toast, setToast] = useState<Toast | null>(null);
  const [inspector, setInspector] = useState(false);
  const ctxRef = useRef<EditContext | null>(null);
  const queueRef = useRef<Promise<unknown>>(Promise.resolve());

  const here = pathname + (search.toString() ? `?${search.toString()}` : "");
  const draftMode = ctx?.draftMode ?? session.draftMode;

  const loadContext = useCallback(() => {
    return fetch(`/api/admin/edit-context?path=${encodeURIComponent(pathname)}`, { cache: "no-store" })
      .then((response) => readJson<EditContext>(response))
      .then((payload) => {
        if (!payload.ok) throw new Error(payload.message || "Контекст недоступен");
        ctxRef.current = payload;
        setCtx(payload);
      })
      .catch((error: unknown) => setToast({ tone: "error", text: error instanceof Error ? error.message : "Контекст недоступен" }));
  }, [pathname]);

  useEffect(() => {
    void loadContext();
  }, [loadContext]);

  useEffect(() => {
    try {
      window.localStorage.setItem(COLLAPSE_KEY, collapsed ? "1" : "0");
    } catch {
      // ignore: preference only
    }
  }, [collapsed]);

  useEffect(() => {
    if (!toast || toast.action) return;
    const timer = window.setTimeout(() => setToast(null), 4000);
    return () => window.clearTimeout(timer);
  }, [toast]);

  const canInline = Boolean(draftMode && ctx?.kind === "entity" && ctx.id && ctx.inlineFields?.length);

  // ---------- save one field ----------
  const saveField = useCallback((field: string, value: string, element: HTMLElement) => {
    // F15: the record is fixed when the edit is made; a save still queued after navigating elsewhere must not
    // write this text into the next page's record. Version and data are read when the save runs.
    const targetId = ctxRef.current?.id;
    const run = async () => {
      const current = ctxRef.current;
      if (!current?.id || !current.type) return;
      if (current.id !== targetId) {
        element.dataset.editState = "error";
        setToast({ tone: "error", text: "Страница сменилась до сохранения — этот текст не сохранён. Вернитесь и введите его снова." });
        return;
      }
      element.dataset.editState = "saving";
      const response = await fetch(`/api/admin/content/${current.type}/${current.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ data: { ...(current.data ?? {}), [field]: value }, expectedVersion: current.version }),
      });
      const payload = await readJson<{ item?: { version: number; status: EditContext["status"]; data: Record<string, unknown> } }>(response);
      if (response.status === 409) {
        element.dataset.editState = "error";
        setToast({ tone: "error", text: "Запись изменили в другом месте. Ваш текст не сохранён.", action: { label: "Обновить страницу", run: () => window.location.reload() } });
        return;
      }
      if (!response.ok || !payload.ok || !payload.item) {
        element.dataset.editState = "error";
        setToast({ tone: "error", text: payload.message || "Не удалось сохранить" });
        return;
      }
      const data = payload.item.data ?? {};
      const next = { ...current, version: payload.item.version, status: payload.item.status, data, title: String(data.title ?? data.name ?? current.title) };
      ctxRef.current = next;
      setCtx(next);
      element.dataset.editState = "saved";
      window.setTimeout(() => { if (element.dataset.editState === "saved") delete element.dataset.editState; }, 1600);
      setToast({ tone: "ok", text: "Черновик сохранён. Посетители увидят изменения после публикации." });
    };
    const job = queueRef.current.then(run, run).catch(() => {
      element.dataset.editState = "error";
      setToast({ tone: "error", text: "Сеть недоступна — изменение не сохранено" });
    });
    queueRef.current = job;
  }, []);

  // ---------- inline text editing ----------
  useEffect(() => {
    if (!textMode || !canInline) return;
    const fields = new Set(ctx?.inlineFields ?? []);
    const elements = Array.from(document.querySelectorAll<HTMLElement>("[data-edit-field]")).filter((element) => fields.has(element.dataset.editField ?? ""));
    const originals = new Map<HTMLElement, string>();
    const wasHidden = new Map<HTMLElement, boolean>();

    const begin = (element: HTMLElement) => {
      if (element.isContentEditable) return;
      originals.set(element, element.textContent ?? "");
      element.setAttribute("contenteditable", "plaintext-only");
      if (!element.isContentEditable) element.setAttribute("contenteditable", "true");
      element.focus();
    };
    const finish = (element: HTMLElement, commit: boolean) => {
      element.removeAttribute("contenteditable");
      const before = originals.get(element) ?? "";
      const after = (element.textContent ?? "").replace(/ /g, " ").trim();
      if (!commit) {
        element.textContent = before;
        return;
      }
      if (after === before.trim()) return;
      if (!after && element.dataset.editField && ["name", "title"].includes(element.dataset.editField)) {
        element.textContent = before;
        setToast({ tone: "error", text: "Название не может быть пустым" });
        return;
      }
      saveField(element.dataset.editField ?? "", after, element);
    };

    const onClick = (event: MouseEvent) => {
      const element = (event.target as Element | null)?.closest<HTMLElement>("[data-edit-field]");
      if (!element || !elements.includes(element)) return;
      event.preventDefault();
      event.stopPropagation();
      begin(element);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      const element = event.target instanceof HTMLElement ? event.target : null;
      if (!element || !elements.includes(element)) return;
      if (!element.isContentEditable && (event.key === "Enter" || event.key === " ")) {
        event.preventDefault();
        begin(element);
        return;
      }
      if (!element.isContentEditable) return;
      if (event.key === "Escape") {
        event.preventDefault();
        finish(element, false);
        element.blur();
      } else if (event.key === "Enter" && !event.shiftKey && !("editMultiline" in element.dataset)) {
        event.preventDefault();
        element.blur();
      }
    };
    const onBlur = (event: FocusEvent) => {
      const element = event.target instanceof HTMLElement ? event.target : null;
      if (element && elements.includes(element) && element.isContentEditable) finish(element, true);
    };

    for (const element of elements) {
      wasHidden.set(element, element.hidden);
      element.hidden = false;
      element.classList.add("edit-field");
      element.tabIndex = 0;
      element.setAttribute("data-edit-placeholder", `Добавить ${FIELD_LABEL[element.dataset.editField ?? ""] ?? "текст"}…`);
      element.setAttribute("aria-label", `Изменить ${FIELD_LABEL[element.dataset.editField ?? ""] ?? "текст"}: ${(element.textContent ?? "").trim().slice(0, 60)}`);
    }
    document.addEventListener("click", onClick, true);
    document.addEventListener("keydown", onKeyDown, true);
    document.addEventListener("focusout", onBlur, true);
    return () => {
      document.removeEventListener("click", onClick, true);
      document.removeEventListener("keydown", onKeyDown, true);
      document.removeEventListener("focusout", onBlur, true);
      for (const element of elements) {
        element.removeAttribute("contenteditable");
        element.classList.remove("edit-field");
        element.removeAttribute("tabindex");
        element.removeAttribute("data-edit-placeholder");
        element.removeAttribute("aria-label");
        if (wasHidden.get(element) && !(element.textContent ?? "").trim()) element.hidden = true;
      }
    };
  }, [textMode, canInline, ctx?.inlineFields, saveField]);

  // Esc leaves text mode when nothing is being edited.
  useEffect(() => {
    if (!textMode) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !(document.activeElement instanceof HTMLElement && document.activeElement.isContentEditable)) setTextMode(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [textMode]);

  // ---------- actions ----------
  const publish = async () => {
    const current = ctxRef.current;
    if (!current?.id || !current.type) return;
    if (!window.confirm(`Опубликовать «${current.title}»? Изменения сразу увидят посетители.`)) return;
    setBusy(true);
    try {
      await queueRef.current;
      const latest = ctxRef.current ?? current;
      const response = await fetch(`/api/admin/content/${latest.type}/${latest.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "publish", expectedVersion: latest.version }),
      });
      const payload = await readJson<{ item?: { version: number; status: EditContext["status"] } }>(response);
      if (!response.ok || !payload.ok || !payload.item) throw new Error(response.status === 409 ? "Запись изменили в другом месте — обновите страницу" : payload.message || "Не удалось опубликовать");
      const next = { ...latest, version: payload.item.version, status: payload.item.status };
      ctxRef.current = next;
      setCtx(next);
      setToast({ tone: "ok", text: "Опубликовано" });
      router.refresh();
    } catch (error) {
      setToast({ tone: "error", text: error instanceof Error ? error.message : "Не удалось опубликовать" });
    } finally {
      setBusy(false);
    }
  };

  const logout = async () => {
    setBusy(true);
    await fetch("/api/admin/auth/logout", { method: "POST" }).catch(() => undefined);
    window.location.reload();
  };

  const openInspector = () => {
    if (inspector) {
      window.dispatchEvent(new Event(STUDIO_TOGGLE_EVENT));
      return;
    }
    // Not loaded yet: it opens itself on start when this is set. The toggle sent 50 ms later was lost whenever the
    // inspector took longer to load (always in development), and the first «Стили» did nothing.
    try {
      window.localStorage.setItem(DEV_ENABLED_KEY, "1");
    } catch {
      // Storage blocked: the toggle below is the only way left.
      window.setTimeout(() => window.dispatchEvent(new Event(STUDIO_TOGGLE_EVENT)), 50);
    }
    setInspector(true);
  };

  const draftHref = `/api/admin/draft?enable=${draftMode ? "0" : "1"}&redirect=${encodeURIComponent(here)}`;
  const pending = ctx?.status === "draft" || ctx?.status === "changes";

  if (collapsed) {
    return (
      // data-studio-dev-ui: the local style inspector leaves the bar alone (debug list 25: with the inspector on, «Свернуть»
      // selected the button for styling instead of folding the bar).
      <div className="edit-bar edit-bar-collapsed" role="toolbar" aria-label="Режим редактирования" data-studio-dev-ui>
        <button type="button" className="edit-pill" onClick={() => setCollapsed(false)} aria-label="Развернуть панель редактора">
          <SquarePen size={15} /> Редактор{draftMode ? " · черновик" : ""}{pending ? <i className="edit-dot" aria-label="есть неопубликованные изменения" /> : null}
          <ChevronUp size={14} />
        </button>
        {inspector && <LegacyInspector showLauncher={false} />}
      </div>
    );
  }

  return (
    <>
      <div className={"edit-bar" + (draftMode ? " edit-bar-draft" : "")} role="toolbar" aria-label="Режим редактирования" data-studio-dev-ui>
        <div className="edit-bar-mode" role="group" aria-label="Что показывать">
          <a href={draftMode ? draftHref : undefined} aria-current={!draftMode ? "true" : undefined} className={!draftMode ? "active" : ""}>
            <Eye size={14} /> Сайт
          </a>
          <a href={draftMode ? undefined : draftHref} aria-current={draftMode ? "true" : undefined} className={draftMode ? "active" : ""}>
            <FilePen size={14} /> Черновик
          </a>
        </div>

        <div className="edit-bar-info" aria-live="polite">
          <span className="edit-bar-label">{ctx?.label ?? "Загрузка…"}</span>
          <strong title={ctx?.title}>{ctx?.title ?? ""}</strong>
          <small>
            {!ctx ? "" :
              !ctx.databaseConfigured ? "База данных не подключена — правки недоступны" :
              ctx.seed ? "Демо-контент из кода: выполните npm run db:seed, чтобы редактировать" :
              ctx.kind === "static" ? "Эта страница собрана в коде" :
              ctx.kind === "collection" ? "Список — откройте элемент или CMS" :
              ctx.status ? `v${ctx.version} · ${STATUS_LABEL[ctx.status] ?? ctx.status}` :
              ctx.kind === "puck-page" ? "Ещё не создана в Puck — показана версия из кода" : ""}
          </small>
        </div>

        <div className="edit-bar-actions">
          {ctx?.kind === "entity" && ctx.id && (
            <button
              type="button"
              className={textMode ? "active" : ""}
              aria-pressed={textMode}
              disabled={!canInline}
              title={draftMode ? "Нажмите на текст на странице, чтобы изменить его" : "Сначала переключитесь в «Черновик»"}
              onClick={() => setTextMode((value) => !value)}
            >
              <PencilLine size={14} /> {textMode ? "Готово" : "Править текст"}
            </button>
          )}
          {/* N1: the homepage is published only from Puck, which checks links, images and SEO first. */}
          {ctx?.id && pending && ctx.kind !== "puck-page" && (
            <button type="button" className="primary" onClick={() => void publish()} disabled={busy}>
              <Send size={14} /> Опубликовать
            </button>
          )}
          {ctx && (
            <a href={ctx.editUrl} className="edit-bar-link">
              <SquarePen size={14} /> {ctx.kind === "puck-page" ? "Открыть в Puck" : ctx.kind === "static" ? "Studio" : "Открыть в CMS"}
            </a>
          )}
          <button type="button" onClick={openInspector} title="Локальный инспектор стилей: правки видны только в этом браузере">
            <Paintbrush size={14} /> Стили
          </button>
          {session.authDisabled ? (
            // Password switched off (development): there is nothing to leave — say so instead of a button that bounces back.
            <span className="edit-bar-auth-off" role="note" title={AUTH_DISABLED_HINT} aria-label={AUTH_DISABLED_HINT}><LockOpen size={14} /></span>
          ) : (
            <button type="button" onClick={() => void logout()} disabled={busy} aria-label="Выйти из редактора"><LogOut size={14} /></button>
          )}
          <button type="button" onClick={() => setCollapsed(true)} aria-label="Свернуть панель"><ChevronDown size={14} /></button>
        </div>
      </div>

      {textMode && canInline && (
        <div className="edit-hint" role="status">Нажмите на подсвеченный текст. Enter — сохранить, Esc — отменить. Правки идут в черновик.</div>
      )}

      {toast && (
        <div className={"edit-toast edit-toast-" + toast.tone} role={toast.tone === "error" ? "alert" : "status"} data-studio-dev-ui>
          {toast.tone === "ok" ? <Check size={15} /> : null}
          <span>{toast.text}</span>
          {toast.action && <button type="button" onClick={toast.action.run}>{toast.action.label}</button>}
          <button type="button" onClick={() => setToast(null)} aria-label="Закрыть уведомление"><X size={13} /></button>
        </div>
      )}

      {inspector && <LegacyInspector showLauncher={false} />}
    </>
  );
}
