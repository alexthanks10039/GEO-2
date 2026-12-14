import "server-only";
import { secretsEqual } from "@/lib/request";
import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import { cookies } from "next/headers";

const COOKIE_NAME = "malaya_studio_session";
const SESSION_TTL_SECONDS = 60 * 60 * 12;
/**
 * Non-secret UI hint (readable by JS) telling the client that this browser has an editor
 * session, so the Edit Mode bar is loaded only for editors. It grants nothing: every editor
 * API still verifies the httpOnly session cookie.
 */
export const EDITOR_HINT_COOKIE = "malaya_editor";

// Emergency development switch. Keep false/undefined in production.
/**
 * No Studio password while the site is developed (owner, 2026-12-06): outside production Studio is open by default.
 * `STUDIO_AUTH_DISABLED=false` brings the password back (sign-out checks, E2E against a dev server). Production always
 * asks for the password — nothing here can switch it off there.
 */
export const STUDIO_AUTH_DISABLED = process.env.NODE_ENV !== "production" && process.env.STUDIO_AUTH_DISABLED !== "false";

function secret(): string {
  const value = process.env.ADMIN_SESSION_SECRET;
  if (!value || value.length < 32) {
    throw new Error("ADMIN_SESSION_SECRET must be configured and at least 32 characters long");
  }
  return value;
}

function password(): string {
  return process.env.ADMIN_PASSWORD?.trim() || "";
}

// The signature covers a fingerprint of the current admin password, so rotating
// ADMIN_PASSWORD (or ADMIN_SESSION_SECRET) immediately invalidates every issued session.
function passwordFingerprint(): string {
  return createHash("sha256").update("malaya-studio:" + password()).digest("base64url");
}

function sign(payload: string): string {
  return createHmac("sha256", secret()).update(payload + "|" + passwordFingerprint()).digest("base64url");
}

function safeEqual(left: string, right: string): boolean {
  const a = Buffer.from(left);
  const b = Buffer.from(right);
  return a.length === b.length && timingSafeEqual(a, b);
}

export function sessionToken(expiresAt: number): string {
  const payload = String(expiresAt);
  return payload + "." + sign(payload);
}

export function verifyToken(token: string | undefined): boolean {
  if (!token || !password()) return false;
  const [expiresAtRaw, signature] = token.split(".");
  if (!expiresAtRaw || !signature || !/^\d+$/.test(expiresAtRaw)) return false;
  const expiresAt = Number(expiresAtRaw);
  if (!Number.isSafeInteger(expiresAt) || expiresAt <= Math.floor(Date.now() / 1000)) return false;
  return safeEqual(signature, sign(expiresAtRaw));
}

export async function isAdminAuthenticated(): Promise<boolean> {
  if (STUDIO_AUTH_DISABLED) return true;
  try {
    const store = await cookies();
    return verifyToken(store.get(COOKIE_NAME)?.value);
  } catch {
    return false;
  }
}

export async function requireAdminApi(): Promise<{ ok: true } | { ok: false; response: Response }> {
  try {
    if (STUDIO_AUTH_DISABLED) return { ok: true };
    if (!process.env.ADMIN_SESSION_SECRET) {
      return {
        ok: false,
        response: Response.json(
          { ok: false, message: "Studio auth is not configured" },
          { status: 503 },
        ),
      };
    }
    if (!(await isAdminAuthenticated())) {
      return {
        ok: false,
        response: Response.json({ ok: false, message: "Unauthorized" }, { status: 401 }),
      };
    }
    return { ok: true };
  } catch {
    return {
      ok: false,
      response: Response.json({ ok: false, message: "Studio auth is not configured" }, { status: 503 }),
    };
  }
}

/** Both the password and a long enough session secret are set; otherwise nobody can sign in (F31). */
export function isAdminAuthConfigured(): boolean {
  const value = process.env.ADMIN_SESSION_SECRET;
  return Boolean(password()) && Boolean(value && value.length >= 32);
}

export async function loginAdmin(candidate: string): Promise<boolean> {
  try {
    const configured = password();
    if (!configured) return false;
    // Hashed before the constant-time compare: a wrong length takes as long as a wrong letter (R3).
    return secretsEqual(candidate, configured);
  } catch {
    return false;
  }
}

export async function createAdminSession(): Promise<void> {
  const expiresAt = Math.floor(Date.now() / 1000) + SESSION_TTL_SECONDS;
  const store = await cookies();
  store.set(COOKIE_NAME, sessionToken(expiresAt), {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: SESSION_TTL_SECONDS,
  });
  store.set(EDITOR_HINT_COOKIE, "1", {
    httpOnly: false,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: SESSION_TTL_SECONDS,
  });
}

export async function clearAdminSession(): Promise<void> {
  const store = await cookies();
  store.set(COOKIE_NAME, "", {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: 0,
  });
  store.set(EDITOR_HINT_COOKIE, "", { path: "/", maxAge: 0 });
}
