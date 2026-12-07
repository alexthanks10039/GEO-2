import { isDatabaseConfigured, query } from "@/lib/db";

type Bucket = { windowStart: number; count: number };
type RateLimitResult = { allowed: boolean; remaining: number; resetAt: number };

const memory = new Map<string, Bucket>();
const MEMORY_MAX_KEYS = 5_000;

function memoryLimit(key: string, limit: number, windowStart: number, windowSeconds: number): RateLimitResult {
  if (memory.size > MEMORY_MAX_KEYS) {
    for (const [bucketKey, bucket] of memory) {
      if (bucket.windowStart !== windowStart) memory.delete(bucketKey);
    }
  }
  const current = memory.get(key);
  const resetAt = (windowStart + windowSeconds) * 1000;
  if (!current || current.windowStart !== windowStart) {
    memory.set(key, { windowStart, count: 1 });
    return { allowed: true, remaining: limit - 1, resetAt };
  }
  current.count += 1;
  return { allowed: current.count <= limit, remaining: Math.max(0, limit - current.count), resetAt };
}

/**
 * Fixed-window rate limit. Uses PostgreSQL when configured so limits are shared across
 * serverless instances. If the database is unavailable it fails open to a per-instance
 * in-memory limiter: a broken DB must not block lead submissions or Studio login.
 */
export async function checkRateLimit(key: string, limit = 10, windowSeconds = 60): Promise<RateLimitResult> {
  const now = Math.floor(Date.now() / 1000);
  const windowStart = now - (now % windowSeconds);

  if (!isDatabaseConfigured()) return memoryLimit(key, limit, windowStart, windowSeconds);

  try {
    const result = await query<{ request_count: number }>(
      `INSERT INTO api_rate_limits(bucket_key, window_start, request_count)
       VALUES($1, to_timestamp($2), 1)
       ON CONFLICT(bucket_key, window_start)
       DO UPDATE SET request_count=api_rate_limits.request_count+1, updated_at=now()
       RETURNING request_count`,
      [key, windowStart],
    );
    const count = Number(result.rows[0]?.request_count || 1);
    return {
      allowed: count <= limit,
      remaining: Math.max(0, limit - count),
      resetAt: (windowStart + windowSeconds) * 1000,
    };
  } catch (error) {
    console.error("[rate_limit.db_unavailable] falling back to memory", error instanceof Error ? error.message : error);
    return memoryLimit(key, limit, windowStart, windowSeconds);
  }
}

/** Deletes rate-limit buckets older than `olderThanHours`. Called from the daily cron. */
export async function pruneRateLimits(olderThanHours = 24): Promise<number> {
  if (!isDatabaseConfigured()) return 0;
  const result = await query("DELETE FROM api_rate_limits WHERE window_start < now() - ($1 * interval '1 hour')", [olderThanHours]);
  return result.rowCount ?? 0;
}
