import { NextResponse } from "next/server";
import { requireAdminApi } from "@/lib/admin-auth";
import {
  CalculatorSettingsError,
  publishCalculatorSettings,
  readCalculatorSettings,
  saveCalculatorDraft,
  type CalculatorSettingsErrorCode,
} from "@/lib/calculator-settings";

export const dynamic = "force-dynamic";

const STATUS: Record<CalculatorSettingsErrorCode, number> = { CONFLICT: 409, READONLY: 503, INVALID_CONFIG: 400, INVALID_FORMULAS: 400 };

function failure(error: unknown) {
  if (error instanceof CalculatorSettingsError) {
    return NextResponse.json({ ok: false, code: error.code, message: error.message }, { status: STATUS[error.code] });
  }
  console.error("[calculator.settings_failed]", error);
  return NextResponse.json({ ok: false, code: "CALCULATOR_SETTINGS_FAILED", message: "Не удалось сохранить настройки калькулятора. Попробуйте ещё раз." }, { status: 500 });
}

function versionOf(body: unknown): number | null {
  const value = body && typeof body === "object" ? (body as { expectedVersion?: unknown }).expectedVersion : undefined;
  return typeof value === "number" && Number.isInteger(value) && value >= 0 ? value : null;
}

async function readBody(request: Request): Promise<unknown> {
  try {
    return await request.json();
  } catch {
    return null;
  }
}

/** GET /api/admin/calculator — draft, published config and storage mode for the Studio editor. */
export async function GET() {
  const auth = await requireAdminApi();
  if (!auth.ok) return auth.response;
  try {
    return NextResponse.json({ ok: true, settings: await readCalculatorSettings() });
  } catch (error) {
    return failure(error);
  }
}

/** PUT — save the draft: `{ config, expectedVersion }`. */
export async function PUT(request: Request) {
  const auth = await requireAdminApi();
  if (!auth.ok) return auth.response;
  const body = await readBody(request);
  const expectedVersion = versionOf(body);
  if (expectedVersion === null) return NextResponse.json({ ok: false, code: "INVALID_REQUEST", message: "Не указана версия настроек" }, { status: 400 });
  try {
    const config = (body as { config?: unknown }).config;
    return NextResponse.json({ ok: true, settings: await saveCalculatorDraft(config, expectedVersion) });
  } catch (error) {
    return failure(error);
  }
}

/** POST — publish the saved draft: `{ action: "publish", expectedVersion }`. */
export async function POST(request: Request) {
  const auth = await requireAdminApi();
  if (!auth.ok) return auth.response;
  const body = await readBody(request);
  const expectedVersion = versionOf(body);
  if ((body as { action?: unknown } | null)?.action !== "publish" || expectedVersion === null) {
    return NextResponse.json({ ok: false, code: "INVALID_REQUEST", message: "Некорректный запрос" }, { status: 400 });
  }
  try {
    return NextResponse.json({ ok: true, settings: await publishCalculatorSettings(expectedVersion) });
  } catch (error) {
    return failure(error);
  }
}
