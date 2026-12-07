import { NextResponse } from "next/server";
import { draftMode } from "next/headers";
import { isAdminAuthenticated, STUDIO_AUTH_DISABLED } from "@/lib/admin-auth";

export const dynamic = "force-dynamic";

/** Lightweight probe used by the Edit Mode loader. Public: reveals only the caller's own state. */
export async function GET() {
  const authenticated = await isAdminAuthenticated();
  const draft = authenticated ? (await draftMode()).isEnabled : false;
  return NextResponse.json(
    { ok: true, authenticated, draftMode: draft, authDisabled: authenticated && STUDIO_AUTH_DISABLED },
    { headers: { "Cache-Control": "no-store" } },
  );
}
