import { NextResponse } from "next/server";
import { requireAdminApi } from "@/lib/admin-auth";
import { sendTelegramTest, setupTelegram, telegramStatus } from "@/lib/telegram";
import { getOutboxBacklog } from "@/lib/telegram-outbox";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

function baseUrl(request: Request) {
  return process.env.PUBLIC_BASE_URL?.trim() || new URL(request.url).origin;
}

/** GET — bot, webhook and outbox status for Studio → Telegram. */
export async function GET(request: Request) {
  const auth = await requireAdminApi();
  if (!auth.ok) return auth.response;
  try {
    const [status, outbox] = await Promise.all([telegramStatus(baseUrl(request)), getOutboxBacklog().catch(() => null)]);
    return NextResponse.json({ ok: true, ...status, outbox }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    console.error("[admin.telegram_status_failed]", error);
    return NextResponse.json({ ok: false, message: error instanceof Error ? error.message : "Telegram недоступен" }, { status: 502 });
  }
}

/** POST { action: "setup" | "test" } — register the webhook + command menu, or send a test message. */
export async function POST(request: Request) {
  const auth = await requireAdminApi();
  if (!auth.ok) return auth.response;
  let action = "";
  try {
    action = String(((await request.json()) as { action?: unknown }).action ?? "");
  } catch {
    return NextResponse.json({ ok: false, message: "Некорректный запрос" }, { status: 400 });
  }
  try {
    if (action === "setup") {
      // A Preview deployment that shares the bot token would steal the production webhook (F20).
      if (!process.env.PUBLIC_BASE_URL?.trim() && process.env.VERCEL_ENV && process.env.VERCEL_ENV !== "production") {
        return NextResponse.json({ ok: false, code: "NOT_PRODUCTION", message: "На тестовом окружении webhook не подключается: он перенаправил бы бота с рабочего сайта. Подключайте его на production или задайте PUBLIC_BASE_URL для отдельного бота." }, { status: 409 });
      }
      const url = await setupTelegram(baseUrl(request));
      return NextResponse.json({ ok: true, message: `Webhook подключён: ${url}` });
    }
    if (action === "test") {
      await sendTelegramTest();
      return NextResponse.json({ ok: true, message: "Тестовое сообщение отправлено владельцу" });
    }
    return NextResponse.json({ ok: false, message: "Неизвестное действие" }, { status: 400 });
  } catch (error) {
    console.error("[admin.telegram_action_failed]", { action }, error);
    return NextResponse.json({ ok: false, message: error instanceof Error ? error.message : "Ошибка Telegram" }, { status: 502 });
  }
}
