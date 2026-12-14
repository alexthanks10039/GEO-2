import "server-only";
import { cache } from "react";
import { draftMode } from "next/headers";
import { isAdminAuthenticated } from "@/lib/admin-auth";
import { getPublishedContent, listAdminContent } from "@/lib/cms";
import type { CmsContent, ContentType } from "@/lib/cms-types";

/**
 * Single entry point for public pages to read content.
 *
 * Visitors always get published content. An authenticated editor who enabled Draft Mode
 * (Edit Mode → «Черновик») gets the current drafts instead, so inline edits are visible
 * immediately without publishing. Both conditions are required: a leaked draft cookie alone
 * never exposes drafts.
 *
 * Speed: within one request every read is made once (React `cache`). A page asks for the same content several
 * times — its metadata, the page itself, the blocks with the catalog — and each ask used to be a database query.
 * Nothing is kept between requests, so a publish shows at once as before.
 */
export const isDraftPreview = cache(async (): Promise<boolean> => {
  try {
    const draft = await draftMode();
    return draft.isEnabled && (await isAdminAuthenticated());
  } catch {
    return false;
  }
});

/** The published records of a type, read once per request. */
const publishedContent = cache((type: ContentType): Promise<CmsContent[]> => getPublishedContent(type));

/** Presents a draft row through the same shape pages already consume (`publishedData`/`publishedSlug`). */
function asPreview(item: CmsContent): CmsContent {
  return { ...item, publishedData: item.data, publishedSlug: item.slug, publishedPath: item.path };
}

export const getVisibleContent = cache(async (type: ContentType): Promise<CmsContent[]> => {
  if (!(await isDraftPreview())) return publishedContent(type);
  try {
    const drafts = await listAdminContent(type);
    return drafts.length ? drafts.map(asPreview) : publishedContent(type);
  } catch (error) {
    console.error("[content.draft_read_failed]", type, error instanceof Error ? error.message : error);
    return publishedContent(type);
  }
});

const publishedBySlug = async (type: ContentType, slug: string): Promise<CmsContent | null> =>
  (await publishedContent(type)).find((item) => item.publishedSlug === slug) ?? null;

export async function getVisibleBySlug(type: ContentType, slug: string): Promise<CmsContent | null> {
  if (!(await isDraftPreview())) return publishedBySlug(type, slug);
  const items = await getVisibleContent(type);
  // In draft mode the URL may still use the published slug while the draft slug changed.
  return items.find((item) => item.slug === slug || item.publishedSlug === slug) ?? (await publishedBySlug(type, slug));
}
