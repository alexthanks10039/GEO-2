import "server-only";
import { draftMode } from "next/headers";
import { isAdminAuthenticated } from "@/lib/admin-auth";
import { getPublishedBySlug, getPublishedContent, listAdminContent } from "@/lib/cms";
import type { CmsContent, ContentType } from "@/lib/cms-types";

/**
 * Single entry point for public pages to read content.
 *
 * Visitors always get published content. An authenticated editor who enabled Draft Mode
 * (Edit Mode → «Черновик») gets the current drafts instead, so inline edits are visible
 * immediately without publishing. Both conditions are required: a leaked draft cookie alone
 * never exposes drafts.
 */
export async function isDraftPreview(): Promise<boolean> {
  try {
    const draft = await draftMode();
    return draft.isEnabled && (await isAdminAuthenticated());
  } catch {
    return false;
  }
}

/** Presents a draft row through the same shape pages already consume (`publishedData`/`publishedSlug`). */
function asPreview(item: CmsContent): CmsContent {
  return { ...item, publishedData: item.data, publishedSlug: item.slug, publishedPath: item.path };
}

export async function getVisibleContent(type: ContentType): Promise<CmsContent[]> {
  if (!(await isDraftPreview())) return getPublishedContent(type);
  try {
    const drafts = await listAdminContent(type);
    return drafts.length ? drafts.map(asPreview) : getPublishedContent(type);
  } catch (error) {
    console.error("[content.draft_read_failed]", type, error instanceof Error ? error.message : error);
    return getPublishedContent(type);
  }
}

export async function getVisibleBySlug(type: ContentType, slug: string): Promise<CmsContent | null> {
  if (!(await isDraftPreview())) return getPublishedBySlug(type, slug);
  const items = await getVisibleContent(type);
  // In draft mode the URL may still use the published slug while the draft slug changed.
  return items.find((item) => item.slug === slug || item.publishedSlug === slug) ??
    (await getPublishedBySlug(type, slug));
}
