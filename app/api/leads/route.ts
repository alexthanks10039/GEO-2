import { NextResponse } from "next/server";
import { randomUUID } from "node:crypto";
import { createLeadRecord } from "@/lib/telegram-leads";
import { isDatabaseConfigured } from "@/lib/db";
import { checkRateLimit } from "@/lib/rate-limit";
import { clientKey } from "@/lib/request";
import { calculateEstimate } from "@/lib/calculator";
import { getPublishedCalculatorConfig } from "@/lib/calculator-settings";
import { LEAD_NOT_SAVED_MESSAGE, leadWouldBeLost, notifyNewLead } from "@/lib/lead-notify";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const MAX_TEXT_LENGTH = 160;

function text(value: unknown, max = MAX_TEXT_LENGTH): string {
  return typeof value === "string" ? value.trim().slice(0, max) : "";
}

function fail(status: number, code: string, message: string, requestId: string, headers?: HeadersInit) {
  return NextResponse.json({ ok: false, code, message, requestId }, { status, headers });
}

/**
 * The price shown to the operator is recomputed on the server from the submitted
 * parameters with the published calculator settings (the same ones the visitor saw);
 * the client-side number is kept only for comparison.
 */
async function serverEstimate(input: { type: string; area: number; complexity: string[]; output: string; urgency: string }, clientEstimate: unknown) {
  const estimate = calculateEstimate(input, await getPublishedCalculatorConfig());
  const client = clientEstimate && typeof clientEstimate === "object" ? (clientEstimate as Record<string, unknown>) : null;
  const clientPrice = typeof client?.price === "number" && Number.isFinite(client.price) ? client.price : null;
  return {
    price: estimate.price,
    days: estimate.days,
    source: "server",
    ...(clientPrice !== null && clientPrice !== estimate.price ? { clientPrice } : {}),
  };
}

export async function POST(request: Request) {
  const requestId = request.headers.get("x-request-id")?.trim().slice(0, 100) || randomUUID();
  try {
    const contentLength = Number(request.headers.get("content-length") || 0);
    if (contentLength > 64 * 1024) return fail(413, "PAYLOAD_TOO_LARGE", "Слишком большой запрос", requestId);

    const rate = await checkRateLimit(`leads:${clientKey(request)}`);
    if (!rate.allowed) {
      return fail(429, "RATE_LIMITED", "Слишком много заявок. Попробуйте позже.", requestId, {
        "Retry-After": String(Math.max(1, Math.ceil((rate.resetAt - Date.now()) / 1000))),
      });
    }

    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return fail(400, "INVALID_REQUEST", "Некорректный запрос", requestId);
    }
    if (!body || typeof body !== "object" || Array.isArray(body)) return fail(400, "INVALID_REQUEST", "Некорректный запрос", requestId);

    const payload = body as Record<string, unknown>;
    const idempotencyKey = request.headers.get("idempotency-key")?.trim().slice(0, 128) || undefined;
    const phone = text(payload.phone, 32);
    const type = text(payload.type);
    const output = text(payload.output, 80);
    const urgency = text(payload.urgency, 80);
    const area = Number(payload.area);
    const complexityValue = Array.isArray(payload.complexity) ? payload.complexity : [];
    const complexity = complexityValue
      .filter((item): item is string => typeof item === "string")
      .map((item) => item.trim().slice(0, 80))
      .filter(Boolean);

    if (!phone) return fail(400, "PHONE_REQUIRED", "Укажите телефон", requestId);
    const normalizedPhone = phone.replace(/[^+\d]/g, "");
    if (normalizedPhone.length < 10 || normalizedPhone.length > 16) return fail(400, "PHONE_INVALID", "Проверьте номер телефона", requestId);
    if (!type) return fail(400, "TYPE_REQUIRED", "Выберите тип работы", requestId);
    if (!Number.isFinite(area) || area <= 0 || area > 10_000_000) {
      return fail(400, "AREA_INVALID", "Площадь должна быть больше 0 и не превышать 10 000 000 м²", requestId);
    }
    if (!output) return fail(400, "OUTPUT_REQUIRED", "Выберите формат результата", requestId);
    if (!urgency) return fail(400, "URGENCY_REQUIRED", "Выберите срок выполнения", requestId);
    if (complexity.length !== complexityValue.length || complexity.length > 20) {
      return fail(400, "CONDITIONS_INVALID", "Некорректные условия объекта", requestId);
    }

    const lead = await createLeadRecord({
      phone: normalizedPhone,
      type,
      area,
      complexity,
      output,
      urgency,
      estimate: await serverEstimate({ type, area, complexity, output, urgency }, payload.estimate),
      source: "website",
      sourcePage: typeof payload.sourcePage === "string" ? payload.sourcePage.slice(0, 200) : "/calculator",
      createdAt: new Date().toISOString(),
      idempotencyKey,
      kind: "calculator",
    });

    const telegram = await notifyNewLead(lead, requestId);

    if (leadWouldBeLost(telegram)) {
      console.error("[lead.lost] no DATABASE_URL and Telegram did not deliver; refusing the lead", { requestId, leadId: lead.id });
      return fail(503, "LEAD_STORAGE_UNAVAILABLE", LEAD_NOT_SAVED_MESSAGE, requestId);
    }
    if (!isDatabaseConfigured() && process.env.NODE_ENV === "production") {
      console.error("[lead.not_persisted] DATABASE_URL is not configured; lead kept only in memory", { requestId, leadId: lead.id });
    }

    return NextResponse.json({
      ok: true,
      leadId: lead.id,
      message: "Заявка принята",
      telegram,
      persisted: isDatabaseConfigured(),
      requestId,
    });
  } catch (error) {
    console.error("[lead.create_failed]", { requestId }, error);
    return fail(500, "LEAD_CREATE_FAILED", "Не удалось принять заявку", requestId);
  }
}
