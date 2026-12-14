import { getVisibleBySlug, getVisibleContent } from "@/lib/content-source";
import { toCase, toService } from "@/lib/content-model";
import type { Data } from "@puckeditor/core";
import { Render } from "@puckeditor/core/rsc";
import puckConfig, { DEFAULT_PAGE_DESCRIPTION, DEFAULT_PAGE_TITLE, initialPuckData, type PuckSiteComponents, type PuckSiteMetadata, type PuckSiteRootProps } from "@/components/studio/puck/config";
import { JsonLd } from "@/components/json-ld";
import { organizationJsonLd, pageMetadata, websiteJsonLd } from "@/lib/seo";

type PuckPagePayload = {
  kind?: unknown;
  puck?: unknown;
};

function isPuckData(value: unknown): value is Data<PuckSiteComponents, PuckSiteRootProps> {
  if (!value || typeof value !== "object") return false;
  const data = value as Partial<Data<PuckSiteComponents, PuckSiteRootProps>>;
  return Array.isArray(data.content) && typeof data.root === "object" && data.root !== null;
}

function publishedPuckData(value: Record<string, unknown> | null): Data<PuckSiteComponents, PuckSiteRootProps> | null {
  if (!value) return null;
  const payload = value as PuckPagePayload;
  return payload.kind === "puck-page" && isPuckData(payload.puck) ? payload.puck : null;
}

async function publishedHome() {
  try {
    const page = await getVisibleBySlug("page", "home");
    return page ? publishedPuckData(page.publishedData) : null;
  } catch {
    return null;
  }
}

export async function generateMetadata() {
  const data = await publishedHome();
  return pageMetadata({
    title: data?.root.props?.pageTitle?.trim() || DEFAULT_PAGE_TITLE,
    description: data?.root.props?.pageDescription?.trim() || DEFAULT_PAGE_DESCRIPTION,
    path: "/",
  });
}

export const dynamic = "force-dynamic";

export default async function Home() {
  // Same source as /services and /cases, so the homepage never shows unpublished or deleted items.
  const [puckData, serviceItems, caseItems] = await Promise.all([publishedHome(), getVisibleContent("service"), getVisibleContent("case")]);
  const metadata: PuckSiteMetadata = { services: serviceItems.map(toService), cases: caseItems.map(toCase) };
  // Without a published Puck page, render its starter layout: one source of truth for the homepage markup.
  return (
    <>
      {/* Who the site is about, for search engines (lib/seo.ts). */}
      <JsonLd data={[organizationJsonLd(), websiteJsonLd()]} />
      <Render config={puckConfig} data={puckData ?? initialPuckData} metadata={metadata} />
    </>
  );
}
