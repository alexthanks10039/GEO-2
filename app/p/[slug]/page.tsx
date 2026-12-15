import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { PuckSitePage, publishedPuckPage, puckPageMetadata } from "@/components/puck-site-page";
import { newPageProblem } from "@/lib/site-pages";

/**
 * Pages made in Puck without code (debug list 10). Visitors open them right under the site root (`/aerofotosemka`):
 * a fallback rewrite in next.config.ts sends here only the addresses no route or file of the site serves. A page that
 * is not published is a 404. The canonical address is the short one.
 */

export const dynamic = "force-dynamic";

type Props = { params: Promise<{ slug: string }> };

async function load(params: Props["params"]) {
  const { slug } = await params;
  return newPageProblem(slug) ? null : { slug, data: await publishedPuckPage(slug) };
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const page = await load(params);
  // No such page: the 404 with its own title. An empty object here left the site's title, and after loading the
  // browser tab of a 404 read «Малая геодезия» instead of «Страница не найдена».
  if (!page?.data) notFound();
  return puckPageMetadata(page.data, "/" + page.slug);
}

export default async function PuckPage({ params }: Props) {
  const page = await load(params);
  if (!page?.data) notFound();
  return <PuckSitePage data={page.data} />;
}
