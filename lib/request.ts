import { createHash, timingSafeEqual } from "node:crypto";

/**
 * Best-effort client identifier for rate limiting.
 * On Vercel `x-forwarded-for` is set by the platform; on other hosts it can be spoofed,
 * so rate limits keyed by it are a throttle, not an authentication boundary.
 */
export function clientKey(request: Request): string {
  const forwarded = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  return forwarded || request.headers.get("x-real-ip")?.trim() || "unknown";
}

/** Constant-time string comparison that does not leak length via early exit. */
export function secretsEqual(received: string | null | undefined, expected: string | null | undefined): boolean {
  if (!received || !expected) return false;
  const a = createHash("sha256").update(received).digest();
  const b = createHash("sha256").update(expected).digest();
  return timingSafeEqual(a, b);
}
