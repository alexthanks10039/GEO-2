"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { CalculatorSettings } from "@/lib/calculator-settings";
import { normalizeCalculatorConfig, type CalculatorStudioConfig } from "@/studio/config/calculator";
import { readCalculatorConfig } from "@/studio/runtime/storage";

type Meta = Pick<CalculatorSettings, "mode" | "version" | "status" | "publishedAt">;
export type CalculatorSyncState = "loading" | "idle" | "saving" | "publishing" | "conflict" | "error" | "unavailable";

const API = "/api/admin/calculator";

async function call(init?: RequestInit): Promise<{ status: number; settings?: CalculatorSettings; message?: string }> {
  const response = await fetch(API, { cache: "no-store", headers: { "Content-Type": "application/json" }, ...init });
  const body = (await response.json().catch(() => ({}))) as { ok?: boolean; settings?: CalculatorSettings; message?: string };
  if (response.status === 401) return { status: 401, message: "Сессия Studio истекла. Войдите снова — несохранённые цены остаются в этом браузере." };
  return { status: response.status, settings: body.ok ? body.settings : undefined, message: body.message };
}

const same = (a: CalculatorStudioConfig, b: CalculatorStudioConfig) => JSON.stringify(a) === JSON.stringify(b);

type LoadResult = { settings: CalculatorSettings } | { error: string };

async function loadSettings(): Promise<LoadResult> {
  try {
    const result = await call();
    return result.settings ? { settings: result.settings } : { error: result.message || "Не удалось загрузить настройки калькулятора" };
  } catch {
    return { error: "Нет связи с сервером: настройки калькулятора не загружены." };
  }
}

/**
 * CAL-1: loads, saves and publishes the calculator settings through /api/admin/calculator.
 * The editor keeps writing its working copy to localStorage only for Studio's live preview.
 */
export function useCalculatorSettings(
  config: CalculatorStudioConfig,
  /** Must be stable (a useState setter): it receives the server draft after every load. */
  replaceConfig: (next: CalculatorStudioConfig) => void,
) {
  const [meta, setMeta] = useState<Meta | null>(null);
  const [state, setState] = useState<CalculatorSyncState>("loading");
  const [message, setMessage] = useState("");
  const [saved, setSaved] = useState<CalculatorStudioConfig | null>(null);
  // Used only when the server is unreachable on the very first load.
  const fallbackRef = useRef(config);

  const apply = useCallback((settings: CalculatorSettings) => {
    setMeta({ mode: settings.mode, version: settings.version, status: settings.status, publishedAt: settings.publishedAt });
    setSaved(settings.draft);
  }, []);

  const applyLoaded = useCallback((result: LoadResult) => {
    if ("settings" in result) {
      apply(result.settings);
      replaceConfig(result.settings.draft);
      setState("idle");
      setMessage("");
      return;
    }
    // Keep working on the browser copy so nothing typed earlier is lost; saving stays disabled.
    const local = readCalculatorConfig();
    replaceConfig(local ? normalizeCalculatorConfig(local) : fallbackRef.current);
    setState("unavailable");
    setMessage(result.error);
  }, [apply, replaceConfig]);

  useEffect(() => {
    let cancelled = false;
    void loadSettings().then((result) => {
      if (!cancelled) applyLoaded(result);
    });
    return () => {
      cancelled = true;
    };
  }, [applyLoaded]);

  const load = useCallback(() => {
    setState("loading");
    void loadSettings().then(applyLoaded);
  }, [applyLoaded]);

  const dirty = useMemo(() => Boolean(saved && !same(normalizeCalculatorConfig(config), normalizeCalculatorConfig(saved))), [config, saved]);

  useEffect(() => {
    if (!dirty) return;
    const beforeUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", beforeUnload);
    return () => window.removeEventListener("beforeunload", beforeUnload);
  }, [dirty]);

  const fail = useCallback((result: { status: number; message?: string }) => {
    setState(result.status === 409 ? "conflict" : "error");
    setMessage(result.message || "Не удалось сохранить настройки калькулятора");
  }, []);

  /** Saves the draft; resolves to the new version, or null on failure. */
  const save = useCallback(async (): Promise<number | null> => {
    if (!meta) return null;
    setState("saving");
    const result = await call({ method: "PUT", body: JSON.stringify({ config, expectedVersion: meta.version }) }).catch(() => ({ status: 0, message: "Нет связи с сервером. Цены остаются в этом браузере, попробуйте ещё раз." }));
    if (!("settings" in result) || !result.settings) {
      fail(result);
      return null;
    }
    apply(result.settings);
    setState("idle");
    setMessage("Черновик цен сохранён. Посетители увидят его после публикации.");
    return result.settings.version;
  }, [apply, config, fail, meta]);

  /** Saves unsaved changes first, then publishes exactly that version. */
  const publish = useCallback(async () => {
    if (!meta) return;
    const version = dirty ? await save() : meta.version;
    if (version === null) return;
    setState("publishing");
    const result = await call({ method: "POST", body: JSON.stringify({ action: "publish", expectedVersion: version }) }).catch(() => ({ status: 0, message: "Нет связи с сервером. Публикация не выполнена." }));
    if (!("settings" in result) || !result.settings) {
      fail(result);
      return;
    }
    apply(result.settings);
    setState("idle");
    setMessage("Цены опубликованы: калькулятор на сайте и заявки считаются по ним.");
  }, [apply, dirty, fail, meta, save]);

  const canWrite = state !== "loading" && state !== "unavailable" && meta !== null && meta.mode !== "readonly";
  return { meta, state, message, dirty, canWrite, save, publish, reload: load };
}
