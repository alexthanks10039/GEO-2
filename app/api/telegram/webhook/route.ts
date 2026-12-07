import { NextResponse } from "next/server";
import { handleTelegramUpdate, type TelegramUpdate } from "@/lib/telegram";
import { claimTelegramUpdate, completeTelegramUpdate, failTelegramUpdate } from "@/lib/db";
import { secretsEqual } from "@/lib/request";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  const expected = process.env.TG_WEBHOOK_SECRET?.trim();
  const received = request.headers.get("x-telegram-bot-api-secret-token")?.trim();
  if (!secretsEqual(received, expected)) {
    return NextResponse.json({ ok: false, message: "Unauthorized" }, { status: 401 });
  }

  let update: TelegramUpdate;
  try {
    update = (await request.json()) as TelegramUpdate;
  } catch {
    return NextResponse.json({ ok: false, message: "Invalid Telegram update" }, { status: 400 });
  }
  const updateId = Number(update?.update_id);
  if (!Number.isSafeInteger(updateId) || updateId < 0) {
    return NextResponse.json({ ok: false, message: "Invalid Telegram update" }, { status: 400 });
  }

  try {
    const claimed = await claimTelegramUpdate(updateId);
    if (!claimed) return NextResponse.json({ ok: true, duplicate: true });

    try {
      await handleTelegramUpdate(update);
      await completeTelegramUpdate(updateId);
      return NextResponse.json({ ok: true });
    } catch (error) {
      await failTelegramUpdate(updateId, error);
      throw error;
    }
  } catch (error) {
    // Details stay in server logs; the public response must not leak internals.
    console.error("[telegram.webhook]", { updateId }, error);
    return NextResponse.json({ ok: false, message: "Telegram update failed" }, { status: 500 });
  }
}

export async function GET() {
  // Liveness only. Configuration details are available via authenticated tooling, not publicly.
  return NextResponse.json({ ok: true, service: "malaya-geodesia-telegram" });
}
