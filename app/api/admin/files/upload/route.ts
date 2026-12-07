import { NextResponse } from "next/server";
import { handleUpload, type HandleUploadBody } from "@vercel/blob/client";
import { saveFileAsset } from "@/lib/cms";
import { requireAdminApi } from "@/lib/admin-auth";
import { ALLOWED_UPLOAD_CONTENT_TYPES, uploadProblem } from "@/lib/upload-policy";

export const dynamic = "force-dynamic";

// Allowed formats live in lib/upload-policy.ts (D4): checked by extension, octet-stream only for geodata.
const MAX_UPLOAD_BYTES = 1024 * 1024 * 1024; // 1 GB

type UploadPayload = { folder?: string; size?: number };

function parsePayload(raw: string | null | undefined): UploadPayload {
  if (!raw) return {};
  try {
    const value = JSON.parse(raw) as unknown;
    return value && typeof value === "object" ? (value as UploadPayload) : {};
  } catch {
    return {};
  }
}

function safeFolder(value: unknown): string {
  return String(value ?? "studio")
    .toLowerCase()
    .replace(/[^a-z0-9/_-]/g, "-")
    .replace(/\/+/g, "/")
    .replace(/^\/+|\/+$/g, "")
    .slice(0, 80) || "studio";
}

export async function POST(request: Request) {
  let body: HandleUploadBody;
  try {
    body = (await request.json()) as HandleUploadBody;
  } catch {
    return NextResponse.json({ ok: false, message: "Invalid upload request" }, { status: 400 });
  }

  // Token issuance requires a Studio session. The `blob.upload-completed` callback is a
  // server-to-server call from Vercel without our cookie; handleUpload() verifies its
  // signature, so the cookie guard must not block it (otherwise metadata is never saved).
  if (body.type !== "blob.upload-completed") {
    const auth = await requireAdminApi();
    if (!auth.ok) return auth.response;
  }

  try {
    const response = await handleUpload({
      body,
      request,
      onBeforeGenerateToken: async (pathname, clientPayload) => {
        const problem = uploadProblem(pathname);
        if (problem) throw new Error(problem);
        const payload = parsePayload(clientPayload);
        const size = Number(payload.size);
        return {
          allowedContentTypes: ALLOWED_UPLOAD_CONTENT_TYPES,
          maximumSizeInBytes: MAX_UPLOAD_BYTES,
          addRandomSuffix: true,
          tokenPayload: JSON.stringify({ folder: safeFolder(payload.folder), pathname, size: Number.isFinite(size) ? size : 0 }),
        };
      },
      onUploadCompleted: async ({ blob, tokenPayload }) => {
        const payload = parsePayload(tokenPayload);
        await saveFileAsset({
          pathname: blob.pathname,
          url: blob.url,
          filename: blob.pathname.split("/").pop() ?? "file",
          contentType: blob.contentType,
          size: Number(payload.size ?? 0),
          folder: safeFolder(payload.folder),
        });
      },
    });
    return NextResponse.json(response);
  } catch (error) {
    console.error("[files.upload_failed]", { type: body.type }, error);
    return NextResponse.json({ ok: false, message: error instanceof Error ? error.message : "Upload failed" }, { status: 400 });
  }
}
