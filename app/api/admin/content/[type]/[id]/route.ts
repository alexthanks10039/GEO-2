import { NextResponse } from "next/server";
import { revalidatePath } from "next/cache";
import { deleteContent, getAdminContent, isContentType, publishContent, unpublishContent, updateContent } from "@/lib/cms";
import { requireAdminApi } from "@/lib/admin-auth";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ type: string; id: string }> };

/** Maps lib/cms errors to HTTP status codes; the message is shown by Studio (it translates the known ones). */
function failure(error: unknown, fallback: string) {
  const message = error instanceof Error ? error.message : fallback;
  const lower = message.toLowerCase();
  const status = lower.includes("not found") ? 404 : lower.includes("version conflict") ? 409 : lower.includes("database_url is required") ? 503 : 400;
  if (status === 400 && !/url already exists|title is required|data must be|only the home page/i.test(message)) {
    console.error("[cms.item_failed]", error);
    return NextResponse.json({ ok: false, message: fallback }, { status: 500 });
  }
  return NextResponse.json({ ok: false, message }, { status });
}

function versionOf(body: unknown): number | undefined {
  const value = body && typeof body === "object" ? (body as { expectedVersion?: unknown }).expectedVersion : undefined;
  return typeof value === "number" ? value : undefined;
}

export async function GET(_request: Request, { params }: Params) {
  const auth = await requireAdminApi();
  if (!auth.ok) return auth.response;
  try {
    const { type, id } = await params;
    if (!isContentType(type)) return NextResponse.json({ ok: false, message: "Unknown content type" }, { status: 404 });
    const item = await getAdminContent(id, type);
    if (!item) return NextResponse.json({ ok: false, message: "Not found" }, { status: 404 });
    return NextResponse.json({ ok: true, item });
  } catch (error) {
    return failure(error, "Не удалось загрузить запись");
  }
}

/** Save the draft `{ slug, data, expectedVersion }`, or `{ action: "publish" | "unpublish", expectedVersion }`. */
export async function PATCH(request: Request, { params }: Params) {
  const auth = await requireAdminApi();
  if (!auth.ok) return auth.response;
  try {
    const { type, id } = await params;
    if (!isContentType(type)) return NextResponse.json({ ok: false, message: "Unknown content type" }, { status: 404 });
    const body = await request.json();
    const action = body?.action;
    const expectedVersion = versionOf(body);
    const item = action === "publish"
      ? await publishContent(id, type, expectedVersion)
      : action === "unpublish"
        ? await unpublishContent(id, type, expectedVersion)
        : await updateContent(id, type, body?.slug, body?.data, expectedVersion);
    if (type === "page" && (action === "publish" || action === "unpublish")) revalidatePath(item.publishedPath ?? item.path);
    return NextResponse.json({ ok: true, item });
  } catch (error) {
    return failure(error, "Не удалось сохранить запись");
  }
}

/** Delete; the body may carry `{ expectedVersion }` so a stale tab cannot delete a newer publish. */
export async function DELETE(request: Request, { params }: Params) {
  const auth = await requireAdminApi();
  if (!auth.ok) return auth.response;
  try {
    const { type, id } = await params;
    if (!isContentType(type)) return NextResponse.json({ ok: false, message: "Unknown content type" }, { status: 404 });
    // The live homepage is a Puck page: deleting it from the CMS would skip Puck and strand its history (N3).
    if (type === "page") return NextResponse.json({ ok: false, message: "Главную нельзя удалить из CMS: она редактируется в Puck." }, { status: 400 });
    const body = await request.json().catch(() => null);
    await deleteContent(id, type, versionOf(body));
    return NextResponse.json({ ok: true });
  } catch (error) {
    return failure(error, "Не удалось удалить запись");
  }
}
