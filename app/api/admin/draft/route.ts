import { NextResponse } from "next/server";
import { draftMode } from "next/headers";
import { requireAdminApi } from "@/lib/admin-auth";
import { safeRedirectPath } from "@/lib/edit-context";

export const dynamic = "force-dynamic";

/**
 * GET /api/admin/draft?enable=1&redirect=/services/x — turn draft preview on/off for this
 * browser (Next.js Draft Mode) and return to the page. Editors only.
 */
export async function GET(request: Request) {
  const auth = await requireAdminApi();
  if (!auth.ok) return auth.response;
  const url = new URL(request.url);
  const draft = await draftMode();
  if (url.searchParams.get("enable") === "0") draft.disable();
  else draft.enable();
  return NextResponse.redirect(new URL(safeRedirectPath(url.searchParams.get("redirect")), url.origin), 303);
}
