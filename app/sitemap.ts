import type { MetadataRoute } from "next";
import { getPublishedContent } from "@/lib/cms";
import { CODE_PAGES } from "@/lib/site-pages";
import { siteUrl } from "@/lib/seo";

// Built on request: new services, cases, articles and Puck pages show up as they are published.
export const dynamic = "force-dynamic";

/** Every public page: the code pages, published services, cases and articles, and new pages made in Puck. */
export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const url = siteUrl();
  const entry = (path: string, lastModified?: string | null, priority = 0.6): MetadataRoute.Sitemap[number] => {
    // Seed content has no real date (it reads as 1970): leave «lastmod» out rather than state a wrong one.
    const date = lastModified ? new Date(lastModified) : null;
    const known = date && !Number.isNaN(date.getTime()) && date.getUTCFullYear() >= 2020;
    return { url: `${url}${path}`, ...(known ? { lastModified: date } : {}), changeFrequency: "weekly", priority };
  };
  const [services, cases, knowledge, pages] = await Promise.all(
    (["service", "case", "knowledge", "page"] as const).map((type) => getPublishedContent(type).catch(() => [])),
  );
  const codeSlugs = new Set(CODE_PAGES.map((page) => page.slug));
  return [
    ...CODE_PAGES.map((page) => entry(page.path, null, page.path === "/" ? 1 : page.path === "/calculator" ? 0.9 : 0.8)),
    ...services.filter((item) => item.publishedSlug).map((item) => entry(`/services/${item.publishedSlug}`, item.publishedAt ?? item.updatedAt, 0.8)),
    ...cases.filter((item) => item.publishedSlug).map((item) => entry(`/cases/${item.publishedSlug}`, item.publishedAt ?? item.updatedAt, 0.7)),
    ...knowledge.filter((item) => item.publishedSlug).map((item) => entry(`/knowledge/${item.publishedSlug}`, item.publishedAt ?? item.updatedAt, 0.6)),
    // New pages made in Puck live at the site root (the code pages are listed above).
    ...pages.filter((item) => item.publishedSlug && !codeSlugs.has(item.publishedSlug)).map((item) => entry(`/${item.publishedSlug}`, item.publishedAt ?? item.updatedAt, 0.6)),
  ];
}
