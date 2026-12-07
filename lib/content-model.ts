import type { CmsContent } from "@/lib/cms-types";
import type { Case, CaseMedia, KnowledgeItem, Service } from "@/lib/data";
import type { Partner } from "@/lib/partners";

/**
 * CMS rows only guarantee a title (see normalizeContentData). Public pages render
 * arrays and nested fields, so every published payload goes through these
 * normalizers: missing fields get safe defaults instead of crashing the page.
 * The route slug always comes from the published row, not from the JSON payload.
 */

type Raw = Record<string, unknown>;

function str(value: unknown, fallback = ""): string {
  return typeof value === "string" ? value : typeof value === "number" ? String(value) : fallback;
}

function strList(value: unknown): string[] {
  if (Array.isArray(value)) return value.filter((item): item is string => typeof item === "string" && item.trim() !== "");
  if (typeof value === "string") return value.split(",").map((item) => item.trim()).filter(Boolean);
  return [];
}

function payload(item: CmsContent): Raw {
  return (item.publishedData ?? {}) as Raw;
}

function routeSlug(item: CmsContent, data: Raw): string {
  return item.publishedSlug ?? str(data.slug, item.slug);
}

function media(value: unknown): CaseMedia[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((entry, index) => {
    if (!entry || typeof entry !== "object") return [];
    const record = entry as Raw;
    const src = str(record.src);
    if (!src) return [];
    return [{
      id: str(record.id, `media-${index}`),
      type: record.type === "video" ? "video" : "image",
      src,
      poster: str(record.poster) || undefined,
      alt: str(record.alt) || undefined,
    } satisfies CaseMedia];
  });
}

export function toService(item: CmsContent): Service {
  const data = payload(item);
  return {
    slug: routeSlug(item, data),
    name: str(data.name, str(data.title, "Услуга")),
    category: str(data.category, "Услуги"),
    short: str(data.short),
    description: str(data.description),
    when: str(data.when),
    deliverable: str(data.deliverable, "—"),
    technologies: strList(data.technologies),
    formats: strList(data.formats),
    features: strList(data.features),
    process: strList(data.process),
  };
}

export function toCase(item: CmsContent): Case {
  const data = payload(item);
  return {
    slug: routeSlug(item, data),
    category: str(data.category, "Проект"),
    title: str(data.title, "Кейс"),
    location: str(data.location, "—"),
    area: str(data.area, "—"),
    technology: str(data.technology, "—"),
    task: str(data.task),
    result: str(data.result),
    deliverables: str(data.deliverables, "—"),
    duration: str(data.duration, "—"),
    media: media(data.media),
  };
}

export function toKnowledge(item: CmsContent): KnowledgeItem {
  const data = payload(item);
  return {
    slug: routeSlug(item, data),
    type: str(data.type, "Статья"),
    title: str(data.title, "Статья"),
    summary: str(data.summary),
    body: str(data.body),
    related: strList(data.related),
  };
}

export function toPartner(item: CmsContent): Partner {
  const data = payload(item);
  return {
    slug: routeSlug(item, data),
    title: str(data.title, "Партнёр"),
    category: str(data.category, "Network"),
    description: str(data.description),
  };
}
