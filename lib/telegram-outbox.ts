import { isDatabaseConfigured, query, withTransaction } from "@/lib/db";

export type TelegramNotificationStatus = "pending" | "processing" | "sent" | "failed";

export type TelegramNotification = {
  id: number;
  leadId: string;
  kind: "owner_lead";
  status: TelegramNotificationStatus;
  attempts: number;
  lastError: string | null;
  telegramMessageId: number | null;
  nextAttemptAt: string;
  createdAt: string;
  updatedAt: string;
  sentAt: string | null;
};

type NotificationRow = {
  id: string | number;
  lead_id: string;
  kind: string;
  status: string;
  attempts: number | string | null;
  last_error: string | null;
  telegram_message_id: string | number | null;
  next_attempt_at: string | Date;
  created_at: string | Date;
  updated_at: string | Date;
  sent_at: string | Date | null;
};

/**
 * A row stays in `processing` only while a function is sending it. If that function
 * crashed or timed out, the row is considered abandoned after this many minutes and
 * becomes claimable again.
 */
export const STALE_PROCESSING_MINUTES = 10;

const CLAIMABLE = `(status IN ('pending','failed') AND next_attempt_at <= now())
  OR (status = 'processing' AND updated_at < now() - interval '${STALE_PROCESSING_MINUTES} minutes')`;

function mapRow(row: NotificationRow): TelegramNotification {
  const status = (["pending", "processing", "sent", "failed"] as const).find((value) => value === row.status) ?? "failed";
  return {
    id: Number(row.id),
    leadId: String(row.lead_id),
    kind: "owner_lead",
    status,
    attempts: Number(row.attempts || 0),
    lastError: row.last_error || null,
    telegramMessageId: row.telegram_message_id == null ? null : Number(row.telegram_message_id),
    nextAttemptAt: new Date(row.next_attempt_at).toISOString(),
    createdAt: new Date(row.created_at).toISOString(),
    updatedAt: new Date(row.updated_at).toISOString(),
    sentAt: row.sent_at ? new Date(row.sent_at).toISOString() : null,
  };
}

export async function enqueueLeadNotification(leadId: string) {
  if (!isDatabaseConfigured()) return null;
  const result = await query<NotificationRow>(
    `INSERT INTO telegram_notifications(lead_id, kind)
     VALUES($1, 'owner_lead')
     ON CONFLICT(lead_id, kind) DO NOTHING
     RETURNING *`,
    [leadId],
  );
  return result.rows[0] ? mapRow(result.rows[0]) : null;
}

export async function claimTelegramNotification(id: number) {
  if (!isDatabaseConfigured()) return null;
  const result = await query<NotificationRow>(
    `UPDATE telegram_notifications
     SET status='processing', attempts=attempts+1
     WHERE id=$1 AND (${CLAIMABLE})
     RETURNING *`,
    [id],
  );
  return result.rows[0] ? mapRow(result.rows[0]) : null;
}

export async function claimNextTelegramNotification() {
  if (!isDatabaseConfigured()) return null;
  return withTransaction(async (client) => {
    const result = await client.query<NotificationRow>(
      `UPDATE telegram_notifications
       SET status='processing', attempts=attempts+1
       WHERE id = (
         SELECT id
         FROM telegram_notifications
         WHERE ${CLAIMABLE}
         ORDER BY next_attempt_at, id
         FOR UPDATE SKIP LOCKED
         LIMIT 1
       )
       RETURNING *`,
    );
    return result.rows[0] ? mapRow(result.rows[0]) : null;
  });
}

export async function markTelegramNotificationSent(id: number, telegramMessageId?: number) {
  if (!isDatabaseConfigured()) return;
  await query(
    `UPDATE telegram_notifications
     SET status='sent', sent_at=now(), telegram_message_id=$2, last_error=NULL
     WHERE id=$1`,
    [id, telegramMessageId ?? null],
  );
}

export function retryDelaySeconds(attempts: number): number {
  return Math.min(3600, Math.max(15, 15 * 2 ** Math.min(Math.max(attempts, 1) - 1, 7)));
}

export async function markTelegramNotificationFailed(id: number, error: unknown, attempts: number) {
  if (!isDatabaseConfigured()) return;
  await query(
    `UPDATE telegram_notifications
     SET status='failed',
         last_error=$2,
         next_attempt_at=now() + ($3 * interval '1 second')
     WHERE id=$1`,
    [id, error instanceof Error ? error.message.slice(0, 500) : "Telegram notification failed", retryDelaySeconds(attempts)],
  );
}

export async function getTelegramNotification(leadId: string) {
  if (!isDatabaseConfigured()) return null;
  const result = await query<NotificationRow>(
    "SELECT * FROM telegram_notifications WHERE lead_id=$1 AND kind='owner_lead' LIMIT 1",
    [leadId],
  );
  return result.rows[0] ? mapRow(result.rows[0]) : null;
}

/** Counts used by /api/health so a stuck queue is visible to monitoring. */
export async function getOutboxBacklog() {
  if (!isDatabaseConfigured()) return null;
  const result = await query<{ pending: string; failed: string; stale: string }>(
    `SELECT
       count(*) FILTER (WHERE status='pending')::text AS pending,
       count(*) FILTER (WHERE status='failed')::text AS failed,
       count(*) FILTER (WHERE status='processing' AND updated_at < now() - interval '${STALE_PROCESSING_MINUTES} minutes')::text AS stale
     FROM telegram_notifications`,
  );
  const row = result.rows[0];
  return { pending: Number(row?.pending ?? 0), failed: Number(row?.failed ?? 0), staleProcessing: Number(row?.stale ?? 0) };
}
