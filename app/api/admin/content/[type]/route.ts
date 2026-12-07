import { NextResponse } from "next/server";
import { createContent, isContentType, listAdminContent } from "@/lib/cms";
import { requireAdminApi } from "@/lib/admin-auth";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ type: string }> };

export async function GET(_request: Request, { params }: Params) {
  const auth = await requireAdminApi();
  if (!auth.ok) return auth.response;
  const { type } = await params;
  if (!isContentType(type)) return NextResponse.json({ ok: false, message: "Unknown content type" }, { status: 404 });
  try {
    return NextResponse.json({ ok: true, items: await listAdminContent(type) });
  } catch (error) {
    // A JSON answer lets Studio say «не удалось загрузить» instead of treating an HTML 500 as a save error (F14).
    console.error("[cms.list_failed]", type, error);
    return NextResponse.json({ ok: false, code: "LOAD_FAILED", message: "Не удалось загрузить записи: база данных недоступна. Попробуйте ещё раз." }, { status: 503 });
  }
}

export async function POST(request: Request, { params }: Params) {
  const auth = await requireAdminApi();
  if (!auth.ok) return auth.response;
  try {
    const { type } = await params;
    if (!isContentType(type)) return NextResponse.json({ ok: false, message: "Unknown content type" }, { status: 404 });
    const body = await request.json();
    const item = await createContent(type, body?.slug, body?.data);
    return NextResponse.json({ ok: true, item }, { status: 201 });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Create failed";
    return NextResponse.json({ ok: false, message }, { status: /database_url is required/i.test(message) ? 503 : 400 });
  }
}
