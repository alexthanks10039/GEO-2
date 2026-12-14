import type { Data } from "@puckeditor/core";
import { Render } from "@puckeditor/core/rsc";
import type { Metadata } from "next";
import puckConfig, { DEFAULT_PAGE_DESCRIPTION, DEFAULT_PAGE_TITLE, type PuckSiteComponents, type PuckSiteMetadata, type PuckSiteRootProps } from "@/components/studio/puck/config";
import { getVisibleBySlug, getVisibleContent } from "@/lib/content-source";
import { toCase, toService } from "@/lib/content-model";
import { pageMetadata } from "@/lib/seo";

/**
 * A page of the site from Puck (debug list 10): the published version for visitors, the draft in Draft Mode.
 * Server only. Pages built in code ask for theirs first and fall back to the code version.
 */

type PageData = Data<PuckSiteComponents, PuckSiteRootProps>;

function isPuckData(value: unknown): value is PageData {
  if (!value || typeof value !== "object") return false;
  const data = value as Partial<PageData>;
  return Array.isArray(data.content) && typeof data.root === "object" && data.root !== null;
}

/** The Puck data stored in a CMS record, or null. */
export function puckDataOf(value: Record<string, unknown> | null | undefined): PageData | null {
  if (!value) return null;
  const payload = value as { kind?: unknown; puck?: unknown };
  return payload.kind === "puck-page" && isPuckData(payload.puck) ? payload.puck : null;
}

/** The page with this slug as visitors (or an editor in Draft Mode) should see it; null — there is none. */
export async function publishedPuckPage(slug: string): Promise<PageData | null> {
  try {
    const page = await getVisibleBySlug("page", slug);
    return page ? puckDataOf(page.publishedData) : null;
  } catch {
    return null;
  }
}

/**
 * A Puck page's metadata: its SEO fields, the canonical address `path` and the social preview (lib/seo.ts). Without a
 * published Puck page — `fallback` (the page from code).
 */
export function puckPageMetadata(data: PageData | null, path: string, fallback?: { title: string; description: string }): Metadata {
  if (!data) return fallback ? pageMetadata({ ...fallback, path }) : {};
  return pageMetadata({
    title: data.root.props?.pageTitle?.trim() || DEFAULT_PAGE_TITLE,
    description: data.root.props?.pageDescription?.trim() || DEFAULT_PAGE_DESCRIPTION,
    path,
  });
}

/** Renders a Puck page with the CMS catalog its blocks may show. */
export async function PuckSitePage({ data }: { data: PageData }) {
  const [services, cases] = await Promise.all([getVisibleContent("service"), getVisibleContent("case")]);
  const metadata: PuckSiteMetadata = { services: services.map(toService), cases: cases.map(toCase) };
  return <Render config={puckConfig} data={data} metadata={metadata} />;
}
