import { NextResponse } from "next/server";
import { del } from "@vercel/blob";
import { deleteFileAsset, findContentUsingUrl, getFileAsset, listFiles } from "@/lib/cms";
import { requireAdminApi } from "@/lib/admin-auth";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const auth = await requireAdminApi();
  if (!auth.ok) return auth.response;
  const url = new URL(request.url);
  try {
    return NextResponse.json({ ok: true, items: await listFiles(url.searchParams.get("folder") || undefined) });
  } catch (error) {
    console.error("[files.list_failed]", error);
    return NextResponse.json({ ok: false, message: "Не удалось загрузить список файлов" }, { status: 503 });
  }
}

export async function DELETE(request: Request) {
  const auth = await requireAdminApi();
  if (!auth.ok) return auth.response;
  try {
    const body = (await request.json()) as { id?: unknown; force?: unknown };
    const id = String(body?.id ?? "");
    const existing = await getFileAsset(id);
    if (!existing) return NextResponse.json({ ok: false, message: "File not found" }, { status: 404 });
    // A file still used by content is refused first, with the pages listed; the editor may confirm and force (F7).
    if (body?.force !== true) {
      const usages = await findContentUsingUrl(existing.url);
      if (usages.length) {
        return NextResponse.json({ ok: false, code: "FILE_IN_USE", message: "Файл используется на страницах сайта", usages }, { status: 409 });
      }
    }
    // Delete the blob first: if that fails, the DB row stays and the delete can be retried.
    // The reverse order would leave an orphaned blob that nothing references.
    await del(existing.url);
    const file = await deleteFileAsset(id);
    return NextResponse.json({ ok: true, file });
  } catch (error) {
    console.error("[files.delete_failed]", error);
    return NextResponse.json({ ok: false, message: error instanceof Error ? error.message : "Delete failed" }, { status: 400 });
  }
}
