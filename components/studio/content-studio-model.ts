import type { CmsContent, ContentType } from "@/lib/cms-types";

/** Pure helpers of the CMS content screen (no React): field layout, list fields, dirty check, error texts. */

export function titleOf(item: CmsContent): string {
  const data = item.data;
  return String(data.title ?? data.name ?? data.slug ?? "Без названия");
}

export function draftOf(type: ContentType, index = 0): Record<string, unknown> {
  if (type === "case") return { slug: "new-case-" + (index + 1), category: "Новый проект", title: "Новый кейс", location: "Алматы", area: "—", technology: "GNSS / RTK", task: "Опишите задачу проекта.", result: "Опишите результат.", deliverables: "DWG + PDF", duration: "—", media: [] };
  if (type === "service") return { slug: "new-service-" + (index + 1), name: "Новая услуга", category: "Категория", short: "Короткое описание", description: "Описание услуги.", when: "Когда нужна", deliverable: "Результат", technologies: [], formats: [], features: [], process: [] };
  if (type === "knowledge") return { slug: "new-article-" + (index + 1), type: "Термин", title: "Новая статья", summary: "Краткое описание", body: "Основной текст", related: [] };
  return { slug: "new-partner-" + (index + 1), title: "Новый партнёр", category: "Network", description: "Описание партнёра" };
}

/** Form fields per type. The homepage ("page") is edited only in Puck, so it has none here. */
export function fieldNames(type: ContentType): string[] {
  if (type === "case") return ["title", "category", "location", "area", "technology", "task", "result", "deliverables", "duration"];
  if (type === "service") return ["name", "category", "short", "description", "when", "deliverable", "technologies", "formats", "features", "process"];
  if (type === "knowledge") return ["title", "type", "summary", "body", "related"];
  if (type === "partner") return ["title", "category", "description"];
  return [];
}

const LABELS: Record<string, string> = { title: "Название", name: "Название", category: "Категория", location: "Локация", area: "Площадь", technology: "Технология", task: "Задача", result: "Результат", deliverables: "Выдача", duration: "Срок", short: "Коротко", description: "Описание", when: "Когда нужна", deliverable: "Результат", technologies: "Технологии", formats: "Форматы", features: "Особенности", process: "Процесс", type: "Тип", summary: "Резюме", body: "Текст", related: "Связанные понятия" };

export function fieldLabel(key: string): string {
  return LABELS[key] ?? key;
}

export function isMultiline(key: string): boolean {
  return ["description", "task", "result", "body", "summary", "short", "when"].includes(key) || isListField(key);
}

const LIST_FIELDS = ["technologies", "formats", "features", "process", "related"];

export function isListField(key: string): boolean {
  return LIST_FIELDS.includes(key);
}

/** List fields are edited as text, one item per line, so commas and spaces can be typed (F3). */
export function listToText(value: unknown): string {
  if (Array.isArray(value)) return value.map(String).join("\n");
  return typeof value === "string" ? value : "";
}

export function textToList(text: string): string[] {
  return text.split("\n").map((item) => item.trim()).filter(Boolean);
}

/** Form state → the data object saved to the CMS (list texts become arrays). */
export function commitForm(data: Record<string, unknown>, listTexts: Record<string, string>): Record<string, unknown> {
  const next = { ...data };
  for (const [key, text] of Object.entries(listTexts)) next[key] = textToList(text);
  return next;
}

function canonical(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonical);
  if (value && typeof value === "object") {
    return Object.fromEntries(Object.entries(value as Record<string, unknown>).sort(([a], [b]) => a.localeCompare(b)).map(([key, item]) => [key, canonical(item)]));
  }
  return value;
}

/** True when the form differs from the saved draft (F2). Compares committed values, not raw list text. */
export function isDirty(active: CmsContent | undefined, slug: string, data: Record<string, unknown>, listTexts: Record<string, string>): boolean {
  if (!active) return false;
  if (slug.trim() !== active.slug) return true;
  return JSON.stringify(canonical(commitForm(data, listTexts))) !== JSON.stringify(canonical(active.data));
}

/** Readable Russian text for a failed Studio request (F24, F25). */
export function adminErrorText(status: number, message: string | undefined, fallback: string): string {
  if (status === 401) return "Сессия Studio истекла. Войдите снова в соседней вкладке (/studio/login) и повторите — правки в этой форме сохранятся.";
  if (status === 409) return "Запись изменили в другой вкладке или другим редактором. Скопируйте свои правки и нажмите «Обновить», чтобы загрузить последнюю версию.";
  if (!message || /unexpected token|failed to fetch|networkerror/i.test(message)) return fallback;
  if (/DATABASE_URL is required/i.test(message)) return "База данных не подключена: сохранять и публиковать можно только с подключённой базой.";
  const taken = /URL already exists: (.+)/i.exec(message);
  if (taken) return `Адрес ${taken[1]} уже занят другой записью. Измените slug.`;
  if (/content not found|not found/i.test(message)) return "Запись не найдена: возможно, её удалили. Нажмите «Обновить».";
  if (/content title is required/i.test(message)) return "Заполните название.";
  return message;
}
