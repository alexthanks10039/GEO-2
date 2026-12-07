import { NextResponse } from "next/server";
import { requireAdminApi } from "@/lib/admin-auth";
import { listAdminContent } from "@/lib/cms";
import { isDatabaseConfigured } from "@/lib/db";
import { isDraftPreview } from "@/lib/content-source";
import { INLINE_FIELDS, TYPE_LABEL, customPageSlug, resolveRoute, studioUrl, type RouteTarget } from "@/lib/edit-context";
import { pageTitle } from "@/lib/site-pages";

export const dynamic = "force-dynamic";

/**
 * GET /api/admin/edit-context?path=/services/x — what content renders this page, its draft
 * state and how it can be edited. Powers the Edit Mode bar.
 */
export async function GET(request: Request) {
  const auth = await requireAdminApi();
  if (!auth.ok) return auth.response;

  const path = new URL(request.url).searchParams.get("path") || "/";
  let target: RouteTarget = resolveRoute(path);
  // A page made in Puck (debug list 10): only when the CMS has it, so a mistyped address stays «from code».
  const custom = target.kind === "static" ? customPageSlug(path) : null;
  if (custom && (await listAdminContent("page").catch(() => [])).some((item) => item.slug === custom)) target = { kind: "puck-page", slug: custom };
  const base = {
    ok: true,
    path,
    draftMode: await isDraftPreview(),
    databaseConfigured: isDatabaseConfigured(),
  };

  if (target.kind === "static") {
    return NextResponse.json({ ...base, kind: "static", label: "Страница из кода", title: path, editUrl: "/studio" });
  }
  if (target.kind === "collection") {
    return NextResponse.json({ ...base, kind: "collection", type: target.type, label: `Список: ${TYPE_LABEL[target.type]}`, title: path, editUrl: studioUrl(target) });
  }

  const type = target.kind === "puck-page" ? "page" : target.type;
  const slug = target.slug;
  const items = await listAdminContent(type);
  const item = items.find((entry) => entry.slug === slug || entry.publishedSlug === slug) ?? null;
  // F34: with a database but no row for this page, the site shows the demo version from code — say so.
  const seed = Boolean(item?.id.startsWith("static-")) || (!item && target.kind === "entity");
  const data = item?.data ?? {};
  const title = String(data.title ?? data.name ?? (target.kind === "puck-page" ? pageTitle(slug) : slug));

  return NextResponse.json({
    ...base,
    kind: target.kind,
    type,
    label: target.kind === "puck-page" ? (slug === "home" ? "Главная (Puck)" : "Страница (Puck)") : TYPE_LABEL[type],
    title,
    id: item && !seed ? item.id : null,
    slug,
    status: item && !seed ? item.status : null,
    version: item && !seed ? item.version : null,
    seed,
    exists: Boolean(item),
    data: item && !seed && target.kind === "entity" ? data : null,
    inlineFields: target.kind === "entity" && item && !seed ? INLINE_FIELDS[type] ?? [] : [],
    editUrl: studioUrl(target, item && !seed ? item.id : undefined),
  }, { headers: { "Cache-Control": "no-store" } });
}
