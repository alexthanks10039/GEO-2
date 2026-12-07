import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { NextResponse } from "next/server";
import { requireAdminApi } from "@/lib/admin-auth";
import { cadModelRule } from "@/lib/cad-model/catalog";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ name: string }> };

/**
 * GET /api/admin/cad-model/<name> — a CAD model of the 3D preview (content/cad/<name>.bin.gz, scripts/build-cad-model.ts).
 * Editors only: the right to publish the source drawings is not confirmed, so the files are not in public/.
 *
 * The gzip file goes as it is, without `Content-Encoding`: Next.js drops that header from a route's response, and a
 * brotli body then reached the page still packed («Not a CAD model»). The page unpacks gzip itself
 * (DecompressionStream; browsers have no brotli there). An ETag lets a repeat visit get «304 Not Modified».
 */
export async function GET(request: Request, { params }: Params) {
  const auth = await requireAdminApi();
  if (!auth.ok) return auth.response;
  const { name } = await params;
  if (!cadModelRule(name)) return NextResponse.json({ ok: false, code: "UNKNOWN", message: "Нет такой модели" }, { status: 404 });
  const file = await readFile(path.join(process.cwd(), "content", "cad", `${name}.bin.gz`)).catch(() => null);
  if (!file) {
    return NextResponse.json({ ok: false, code: "NOT_BUILT", message: "Модель не собрана: положите чертёж в .cache/cad-model/sources/ и выполните npm run model:cad" }, { status: 404 });
  }
  const tag = `"${createHash("sha256").update(file).digest("base64url").slice(0, 32)}"`;
  const headers = { ETag: tag, "Cache-Control": "private, no-cache", Vary: "Cookie" };
  const known = (request.headers.get("if-none-match") ?? "").split(",").map((value) => value.trim().replace(/^W\//, ""));
  if (known.includes(tag)) return new Response(null, { status: 304, headers });
  return new Response(new Uint8Array(file), { headers: { ...headers, "Content-Type": "application/octet-stream" } });
}
