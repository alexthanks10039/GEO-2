import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import path from "node:path";
import { createContent, getPublishedContent, listAdminContent, publishContent, updateContent } from "@/lib/cms";
import { isDatabaseConfigured } from "@/lib/db";
import { getFormulaDiagnostics } from "@/lib/calculator";
import {
  defaultCalculatorStudioConfig,
  normalizeCalculatorConfig,
  type CalculatorStudioConfig,
} from "@/studio/config/calculator";

/**
 * CAL-1: one source of truth for calculator prices and formulas.
 * - "cms": DATABASE_URL is set → a single CMS record of type "calculator" (draft/publish, versions, audit, 409).
 * - "local": `next dev` without a database → a JSON file on this computer, same lifecycle (full local dev mode).
 * - "readonly": anything else (production or tests without a database) → built-in default prices, writes refused.
 * Visitors and the lead API always use the published config; Draft Mode shows the draft to editors.
 */
export type CalculatorSettingsMode = "cms" | "local" | "readonly";
export type CalculatorSettingsStatus = "default" | "draft" | "changes" | "published";

export type CalculatorSettings = {
  mode: CalculatorSettingsMode;
  /** 0 while nothing has been saved yet; every save or publish increments it. */
  version: number;
  status: CalculatorSettingsStatus;
  draft: CalculatorStudioConfig;
  published: CalculatorStudioConfig | null;
  updatedAt: string | null;
  publishedAt: string | null;
};

export type CalculatorSettingsErrorCode = "CONFLICT" | "READONLY" | "INVALID_CONFIG" | "INVALID_FORMULAS";

export class CalculatorSettingsError extends Error {
  constructor(readonly code: CalculatorSettingsErrorCode, message: string) {
    super(message);
    this.name = "CalculatorSettingsError";
  }
}

const SLUG = "calculator";
const TITLE = "Настройки калькулятора";
export const LOCAL_SETTINGS_FILE = path.join(process.cwd(), ".studio-local", "calculator.json");

export function calculatorSettingsMode(): CalculatorSettingsMode {
  if (isDatabaseConfigured()) return "cms";
  return process.env.NODE_ENV === "development" ? "local" : "readonly";
}

function defaults(mode: CalculatorSettingsMode): CalculatorSettings {
  return { mode, version: 0, status: "default", draft: defaultCalculatorStudioConfig, published: null, updatedAt: null, publishedAt: null };
}

function parseConfig(input: unknown): CalculatorStudioConfig {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    throw new CalculatorSettingsError("INVALID_CONFIG", "Настройки калькулятора должны быть объектом");
  }
  return normalizeCalculatorConfig(input);
}

function conflict(): CalculatorSettingsError {
  return new CalculatorSettingsError("CONFLICT", "Настройки изменили в другой вкладке или другим редактором. Обновите редактор, чтобы увидеть последнюю версию.");
}

function assertPublishable(config: CalculatorStudioConfig) {
  const problems = getFormulaDiagnostics(config);
  if (problems.length) {
    throw new CalculatorSettingsError("INVALID_FORMULAS", "Исправьте формулы перед публикацией: " + problems.join("; "));
  }
}

// ---------- local dev store (a JSON file) ----------

type LocalRecord = { version: number; draft: unknown; published: unknown; updatedAt: string | null; publishedAt: string | null };

export function createLocalCalculatorStore(file: string) {
  async function read(): Promise<LocalRecord | null> {
    try {
      return JSON.parse(await readFile(file, "utf8")) as LocalRecord;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
      throw error;
    }
  }
  async function write(record: LocalRecord) {
    await mkdir(path.dirname(file), { recursive: true });
    const temp = file + ".tmp";
    await writeFile(temp, JSON.stringify(record, null, 2), "utf8");
    await rename(temp, file); // atomic replace: a crash never leaves half a file
  }
  function toSettings(record: LocalRecord | null): CalculatorSettings {
    if (!record) return defaults("local");
    const draft = normalizeCalculatorConfig(record.draft);
    const published = record.published ? normalizeCalculatorConfig(record.published) : null;
    const status: CalculatorSettingsStatus = !published ? "draft" : JSON.stringify(record.draft) === JSON.stringify(record.published) ? "published" : "changes";
    return { mode: "local", version: record.version, status, draft, published, updatedAt: record.updatedAt, publishedAt: record.publishedAt };
  }
  return {
    async read() {
      return toSettings(await read());
    },
    async saveDraft(input: unknown, expectedVersion: number) {
      const config = parseConfig(input);
      const current = await read();
      if ((current?.version ?? 0) !== expectedVersion) throw conflict();
      const next: LocalRecord = { version: expectedVersion + 1, draft: config, published: current?.published ?? null, updatedAt: new Date().toISOString(), publishedAt: current?.publishedAt ?? null };
      await write(next);
      return toSettings(next);
    },
    async publish(expectedVersion: number) {
      const current = await read();
      if ((current?.version ?? 0) !== expectedVersion) throw conflict();
      const draft = normalizeCalculatorConfig(current?.draft);
      assertPublishable(draft);
      const now = new Date().toISOString();
      const next: LocalRecord = { version: expectedVersion + 1, draft, published: draft, updatedAt: now, publishedAt: now };
      await write(next);
      return toSettings(next);
    },
  };
}

const localStore = createLocalCalculatorStore(LOCAL_SETTINGS_FILE);

// ---------- CMS store ----------

async function cmsRecord() {
  const [item] = await listAdminContent("calculator");
  return item ?? null;
}

function cmsSettings(item: Awaited<ReturnType<typeof cmsRecord>>): CalculatorSettings {
  if (!item) return defaults("cms");
  return {
    mode: "cms",
    version: item.version,
    status: item.status,
    draft: normalizeCalculatorConfig(item.data.config),
    published: item.publishedData ? normalizeCalculatorConfig(item.publishedData.config) : null,
    updatedAt: item.updatedAt,
    publishedAt: item.publishedAt,
  };
}

function rethrowCms(error: unknown): never {
  if (error instanceof Error && error.message.toLowerCase().includes("version conflict")) throw conflict();
  throw error;
}

// ---------- public API ----------

export async function readCalculatorSettings(): Promise<CalculatorSettings> {
  const mode = calculatorSettingsMode();
  if (mode === "cms") return cmsSettings(await cmsRecord());
  if (mode === "local") return localStore.read();
  return defaults("readonly");
}

export async function saveCalculatorDraft(input: unknown, expectedVersion: number): Promise<CalculatorSettings> {
  const mode = calculatorSettingsMode();
  if (mode === "local") return localStore.saveDraft(input, expectedVersion);
  if (mode === "readonly") throw new CalculatorSettingsError("READONLY", "База данных не подключена: изменить цены можно только в CMS или в локальном dev-режиме (npm run dev).");
  const config = parseConfig(input);
  const current = await cmsRecord();
  const data = { slug: SLUG, title: TITLE, config };
  try {
    if (!current) {
      if (expectedVersion !== 0) throw conflict();
      return cmsSettings(await createContent("calculator", SLUG, data));
    }
    return cmsSettings(await updateContent(current.id, "calculator", SLUG, data, expectedVersion));
  } catch (error) {
    return rethrowCms(error);
  }
}

export async function publishCalculatorSettings(expectedVersion: number): Promise<CalculatorSettings> {
  const mode = calculatorSettingsMode();
  if (mode === "local") return localStore.publish(expectedVersion);
  if (mode === "readonly") throw new CalculatorSettingsError("READONLY", "База данных не подключена: публикация цен недоступна.");
  const current = await cmsRecord();
  if (!current) throw new CalculatorSettingsError("INVALID_CONFIG", "Сначала сохраните черновик настроек.");
  if (current.version !== expectedVersion) throw conflict();
  assertPublishable(normalizeCalculatorConfig(current.data.config));
  try {
    return cmsSettings(await publishContent(current.id, "calculator", expectedVersion));
  } catch (error) {
    return rethrowCms(error);
  }
}

/** Prices visitors see and leads are priced with. Never throws: on any failure the built-in defaults apply. */
export async function getPublishedCalculatorConfig(): Promise<CalculatorStudioConfig> {
  try {
    const mode = calculatorSettingsMode();
    if (mode === "cms") {
      const [item] = await getPublishedContent("calculator");
      return item?.publishedData ? normalizeCalculatorConfig(item.publishedData.config) : defaultCalculatorStudioConfig;
    }
    if (mode === "local") return (await localStore.read()).published ?? defaultCalculatorStudioConfig;
  } catch (error) {
    console.error("[calculator.settings_read_failed] using default prices", error instanceof Error ? error.message : error);
  }
  return defaultCalculatorStudioConfig;
}

/** For rendering the calculator page: editors in Draft Mode see the draft, everyone else the published config. */
export async function getCalculatorConfigForPage(draftPreview: boolean): Promise<CalculatorStudioConfig> {
  if (!draftPreview) return getPublishedCalculatorConfig();
  try {
    return (await readCalculatorSettings()).draft;
  } catch {
    return getPublishedCalculatorConfig();
  }
}
