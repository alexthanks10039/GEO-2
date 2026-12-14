import { NextResponse } from "next/server";
import { randomUUID } from "node:crypto";
import { createLeadRecord } from "@/lib/telegram-leads";
import { isDatabaseConfigured } from "@/lib/db";
import { checkRateLimit } from "@/lib/rate-limit";
import { clientKey } from "@/lib/request";
import { LEAD_NOT_SAVED_MESSAGE, leadWouldBeLost, notifyNewLead } from "@/lib/lead-notify";
import { validateContactForm } from "@/lib/contact-form";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

function fail(status: number, code: string, message: string, requestId: string, field?: string, headers?: HeadersInit) {
  return NextResponse.json({ ok: false, code, message, field, requestId }, { status, headers });
}

/** POST /api/contact — homepage contact form (name, phone, task, consent). */
export async function POST(request: Request) {
  const requestId = request.headers.get("x-request-id")?.trim().slice(0, 100) || randomUUID();
  try {
    if (Number(request.headers.get("content-length") || 0) > 16 * 1024) {
      return fail(413, "PAYLOAD_TOO_LARGE", "Слишком большой запрос", requestId);
    }
    const rate = await checkRateLimit(`contact:${clientKey(request)}`, 5, 60);
    if (!rate.allowed) {
      return fail(429, "RATE_LIMITED", "Слишком много отправок. Попробуйте через минуту.", requestId, undefined, {
        "Retry-After": String(Math.max(1, Math.ceil((rate.resetAt - Date.now()) / 1000))),
      });
    }

    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return fail(400, "INVALID_REQUEST", "Некорректный запрос", requestId);
    }

    const result = validateContactForm(body);
    if (!result.ok) return fail(400, result.code, result.message, requestId, result.field);
    // Honeypot filled by a bot: answer like a success, store nothing.
    if (result.spam) return NextResponse.json({ ok: true, leadId: null, requestId });

    const now = new Date().toISOString();
    const lead = await createLeadRecord({
      kind: "contact",
      name: result.value.name,
      phone: result.value.phone,
      message: result.value.task,
      consentAt: now,
      type: "Обратная связь",
      source: "website",
      sourcePage: result.value.sourcePage,
      createdAt: now,
      idempotencyKey: request.headers.get("idempotency-key")?.trim().slice(0, 128) || undefined,
    });

    const telegram = await notifyNewLead(lead, requestId);
    if (leadWouldBeLost(telegram)) {
      console.error("[contact.lost] no DATABASE_URL and Telegram did not deliver; refusing the request", { requestId, leadId: lead.id });
      return fail(503, "LEAD_STORAGE_UNAVAILABLE", LEAD_NOT_SAVED_MESSAGE, requestId);
    }
    if (!isDatabaseConfigured() && process.env.NODE_ENV === "production") {
      console.error("[contact.not_persisted] DATABASE_URL is not configured; kept only in memory", { requestId, leadId: lead.id });
    }
    return NextResponse.json({ ok: true, leadId: lead.id, telegram, persisted: isDatabaseConfigured(), requestId });
  } catch (error) {
    console.error("[contact.create_failed]", { requestId }, error);
    return fail(500, "CONTACT_FAILED", "Не удалось отправить. Попробуйте ещё раз через минуту — повторная отправка не создаст дубль.", requestId);
  }
}
