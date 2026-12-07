import { NextResponse } from "next/server";
import { createAdminSession, isAdminAuthConfigured, loginAdmin } from "@/lib/admin-auth";
import { checkRateLimit } from "@/lib/rate-limit";
import { clientKey } from "@/lib/request";

export const dynamic = "force-dynamic";

const NO_STORE = { "Cache-Control": "no-store" };
const LOGIN_ATTEMPTS_PER_MINUTE = 5;

export async function POST(request: Request) {
  const ip = clientKey(request);
  const rate = await checkRateLimit(`studio-login:${ip}`, LOGIN_ATTEMPTS_PER_MINUTE, 60);
  if (!rate.allowed) {
    console.warn("[studio.login_rate_limited]", { ip });
    return NextResponse.json(
      { ok: false, code: "RATE_LIMITED", message: "Слишком много попыток. Подождите минуту." },
      {
        status: 429,
        headers: { ...NO_STORE, "Retry-After": String(Math.max(1, Math.ceil((rate.resetAt - Date.now()) / 1000))) },
      },
    );
  }

  let candidate = "";
  try {
    const body = (await request.json()) as { password?: unknown };
    candidate = typeof body.password === "string" ? body.password : "";
  } catch {
    return NextResponse.json({ ok: false, code: "INVALID_REQUEST", message: "Некорректный запрос" }, { status: 400, headers: NO_STORE });
  }

  // Say so before comparing: with no password configured every attempt would read «Неверный пароль» (F31).
  if (!isAdminAuthConfigured()) {
    console.error("[studio.login_unavailable] ADMIN_PASSWORD or ADMIN_SESSION_SECRET is missing");
    return NextResponse.json(
      { ok: false, code: "AUTH_NOT_CONFIGURED", message: "Вход в Studio не настроен на сервере: нужны ADMIN_PASSWORD и ADMIN_SESSION_SECRET (не короче 32 символов)." },
      { status: 503, headers: NO_STORE },
    );
  }

  try {
    if (!candidate || !(await loginAdmin(candidate))) {
      console.warn("[studio.login_failed]", { ip });
      return NextResponse.json({ ok: false, code: "INVALID_PASSWORD", message: "Неверный пароль" }, { status: 401, headers: NO_STORE });
    }
    await createAdminSession();
    return NextResponse.json({ ok: true }, { headers: NO_STORE });
  } catch (error) {
    console.error("[studio.login_unavailable]", error instanceof Error ? error.message : error);
    return NextResponse.json(
      { ok: false, code: "AUTH_NOT_CONFIGURED", message: "Вход в Studio не настроен на сервере" },
      { status: 503, headers: NO_STORE },
    );
  }
}
