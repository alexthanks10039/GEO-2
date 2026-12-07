-- Retry failed Telegram updates a limited number of times (see lib/db.ts claimTelegramUpdate).
-- Additive and backward compatible: existing rows get attempts = 1.
ALTER TABLE telegram_updates
  ADD COLUMN IF NOT EXISTS attempts integer NOT NULL DEFAULT 1;
