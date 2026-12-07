import { randomInt } from "node:crypto";

// Crockford base32 without ambiguous characters (I, L, O, U).
const ALPHABET = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";

/**
 * Lead id: `GEO-YYMMDD-XXXXXX` (17 chars, ~30 bits of randomness per day).
 * Kept short on purpose: Telegram `callback_data` is limited to 64 bytes and carries
 * the id, e.g. `lead:assign:GEO-261117-7KQ2MZ:<operatorId>`.
 * Collisions are still handled by the INSERT (ON CONFLICT DO NOTHING + retry).
 */
export function generateLeadId(now: Date = new Date()): string {
  const yy = String(now.getUTCFullYear() % 100).padStart(2, "0");
  const mm = String(now.getUTCMonth() + 1).padStart(2, "0");
  const dd = String(now.getUTCDate()).padStart(2, "0");
  let suffix = "";
  for (let index = 0; index < 6; index += 1) suffix += ALPHABET[randomInt(ALPHABET.length)];
  return `GEO-${yy}${mm}${dd}-${suffix}`;
}

export const LEAD_ID_PATTERN = /^GEO-\d{6}-[0-9A-HJKMNP-TV-Z]{6}$/;
