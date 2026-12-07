/**
 * Shared PostgreSQL TLS policy for the app (lib/db.ts) and migration/seed scripts.
 *
 * DATABASE_SSL=false     → no TLS (local databases only)
 * DATABASE_CA=<PEM>      → TLS with certificate verification against this CA
 * DATABASE_SSL=verify    → TLS with verification against the system CA store
 * (default)              → TLS without certificate verification (legacy behaviour;
 *                          encrypts traffic but does not stop MITM — prefer verify)
 *
 * @param {string} connectionString
 * @param {Record<string, string | undefined>} env
 * @returns {false | { rejectUnauthorized: boolean; ca?: string }}
 */
export function databaseSsl(connectionString, env = process.env) {
  const isLocal = /localhost|127\.0\.0\.1|\[::1\]/.test(connectionString);
  if (isLocal || env.DATABASE_SSL === "false") return false;
  const ca = env.DATABASE_CA?.trim();
  if (ca) return { rejectUnauthorized: true, ca: ca.replace(/\\n/g, "\n") };
  if (env.DATABASE_SSL === "verify") return { rejectUnauthorized: true };
  return { rejectUnauthorized: false };
}
