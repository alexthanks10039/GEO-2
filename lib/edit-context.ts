import type { ContentType } from "@/lib/cms-types";
import { CODE_PAGES, newPageSlugOf } from "@/lib/site-pages";

/** Fields of each content type that are editable in place (must match `data-edit-field` markers). */
export const INLINE_FIELDS: Partial<Record<ContentType, readonly string[]>> = {
  service: ["name", "description", "when", "deliverable"],
  case: ["title", "result", "task", "duration", "deliverables"],
  knowledge: ["title", "summary", "body"],
};

export const TYPE_LABEL: Record<ContentType, string> = {
  service: "Услуга",
  case: "Кейс",
  knowledge: "Статья справочника",
  partner: "Партнёр",
  page: "Страница",
  calculator: "Калькулятор",
};

const COLLECTIONS: Record<string, ContentType> = {
  services: "service",
  cases: "case",
  knowledge: "knowledge",
  partners: "partner",
};

export type RouteTarget =
  | { kind: "puck-page"; slug: string }
  | { kind: "entity"; type: ContentType; slug: string }
  | { kind: "collection"; type: ContentType }
  | { kind: "static" };

/** Maps a public URL path to the content that renders it. Pure: unit-tested. */
export function resolveRoute(pathname: string): RouteTarget {
  const clean = pathname.split(/[?#]/)[0].replace(/\/+$/, "") || "/";
  if (clean === "/") return { kind: "puck-page", slug: "home" };
  // Code pages already in Puck (debug list 10); new Puck pages are found by the API (they need the database).
  const ready = CODE_PAGES.find((page) => page.ready && page.path === clean);
  if (ready) return { kind: "puck-page", slug: ready.slug };
  const [section, slug, extra] = clean.slice(1).split("/");
  const type = COLLECTIONS[section];
  if (!type || extra !== undefined) return { kind: "static" };
  if (!slug) return { kind: "collection", type };
  if (type === "partner") return { kind: "collection", type }; // partners have no detail page
  // A malformed escape such as "%zz" must not crash the Edit bar (F23).
  let decoded = slug;
  try {
    decoded = decodeURIComponent(slug);
  } catch {
    return { kind: "static" };
  }
  return { kind: "entity", type, slug: decoded };
}

const UNSAFE_REDIRECT_CHARS = /[\\\u0000-\u001f\u007f]/;

/** Only same-origin relative paths; anything else falls back to "/". */
export function safeRedirectPath(value: string | null | undefined): string {
  // Control characters are stripped by the URL parser, so a tab after "/" would turn into "//evil.com" (F19).
  if (!value || !value.startsWith("/") || value.startsWith("//") || UNSAFE_REDIRECT_CHARS.test(value)) return "/";
  return value;
}

/** A page made in Puck lives at one address under the root: the candidate slug of a path, or null. */
export const customPageSlug = (pathname: string) => newPageSlugOf(pathname);

/** Where to edit content of this kind in Studio. */
export function studioUrl(target: RouteTarget, id?: string): string {
  if (target.kind === "puck-page") return target.slug === "home" ? "/studio?engine=puck" : `/studio?engine=puck&page=${encodeURIComponent(target.slug)}`;
  if (target.kind === "entity") return `/studio/content?type=${target.type}${id ? `&id=${encodeURIComponent(id)}` : ""}`;
  if (target.kind === "collection") return `/studio/content?type=${target.type}`;
  return "/studio";
}
