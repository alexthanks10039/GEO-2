import { NextResponse } from "next/server";
import { draftMode } from "next/headers";
import { clearAdminSession } from "@/lib/admin-auth";

export const dynamic = "force-dynamic";

export async function POST() {
  await clearAdminSession();
  // Leaving the editor also leaves draft preview.
  (await draftMode()).disable();
  return NextResponse.json({ ok: true }, { headers: { "Cache-Control": "no-store" } });
}
