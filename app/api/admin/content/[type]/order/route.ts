import { NextResponse } from "next/server";
import { isContentType, reorderContent } from "@/lib/cms";
import { requireAdminApi } from "@/lib/admin-auth";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ type: string }> };

/** PUT { ids: string[] } — the site order of this content type (services, cases, knowledge, partners). */
export async function PUT(request: Request, { params }: Params) {
  const auth = await requireAdminApi();
  if (!auth.ok) return auth.response;
  const { type } = await params;
  if (!isContentType(type) || type === "page" || type === "calculator") {
    return NextResponse.json({ ok: false, code: "NOT_ORDERABLE", message: "Порядок задаётся только для услуг, кейсов, статей и партнёров" }, { status: 404 });
  }
  let ids: unknown;
  try {
    ids = ((await request.json()) as { ids?: unknown })?.ids;
  } catch {
    ids = undefined;
  }
  if (!Array.isArray(ids) || !ids.length || ids.some((id) => typeof id !== "string")) {
    return NextResponse.json({ ok: false, code: "INVALID_ORDER", message: "Передайте список записей в нужном порядке" }, { status: 400 });
  }
  try {
    const order = await reorderContent(type, ids as string[]);
    return NextResponse.json({ ok: true, ids: order });
  } catch (error) {
    const message = error instanceof Error ? error.message : "";
    if (/database_url is required/i.test(message)) {
      return NextResponse.json({ ok: false, code: "NO_DATABASE", message: "Порядок сохраняется только с подключённой базой данных" }, { status: 503 });
    }
    if (/not found/i.test(message)) {
      return NextResponse.json({ ok: false, code: "STALE_LIST", message: "Список устарел: одна из записей удалена. Обновите страницу." }, { status: 409 });
    }
    console.error("[cms.reorder_failed]", type, error);
    return NextResponse.json({ ok: false, code: "REORDER_FAILED", message: "Не удалось сохранить порядок. Попробуйте ещё раз." }, { status: 503 });
  }
}
