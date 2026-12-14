import { isDatabaseConfigured } from "@/lib/db";
import { sendOwnerLeadNotification } from "@/lib/telegram";
import type { LeadRecord } from "@/lib/telegram-leads";
import {
  claimTelegramNotification,
  enqueueLeadNotification,
  getTelegramNotification,
  markTelegramNotificationFailed,
  markTelegramNotificationSent,
} from "@/lib/telegram-outbox";

export type LeadTelegramStatus = { ok: boolean; configured: boolean; queued: boolean; delivered: boolean };

export const LEAD_NOT_SAVED_MESSAGE = "Не удалось сохранить заявку. Пожалуйста, позвоните нам по телефону, указанному на сайте.";

/**
 * True when a production lead reached neither durable storage nor the operator:
 * without DATABASE_URL it lives only in this instance's memory, and if Telegram did not
 * deliver it either, nobody will ever see it. The route must then fail instead of saying ok.
 */
export function leadWouldBeLost(telegram: LeadTelegramStatus): boolean {
  return process.env.NODE_ENV === "production" && !isDatabaseConfigured() && !telegram.delivered;
}

/**
 * Delivers a new lead to the owner's Telegram. With a database the lead goes through the
 * outbox first (so a Telegram outage is retried by the cron); without one it is sent directly.
 * Never throws: a delivery problem must not fail the visitor's submission.
 */
export async function notifyNewLead(lead: LeadRecord, requestId: string): Promise<LeadTelegramStatus> {
  const status: LeadTelegramStatus = { ok: false, configured: Boolean(process.env.TG_KEY && process.env.OWNER_ID), queued: false, delivered: false };
  if (!status.configured) return status;
  try {
    if (!isDatabaseConfigured()) {
      const sent = await sendOwnerLeadNotification(lead);
      return { ok: true, configured: true, queued: false, delivered: Boolean(sent.messageId || sent.ok) };
    }
    const queued = await enqueueLeadNotification(lead.id);
    const notification = queued ?? await getTelegramNotification(lead.id);
    status.queued = Boolean(notification);
    if (notification?.status === "sent") return { ...status, ok: true, delivered: true };
    if (!notification) return status;
    const claimed = await claimTelegramNotification(notification.id);
    if (!claimed) return status;
    try {
      const sent = await sendOwnerLeadNotification(lead);
      await markTelegramNotificationSent(claimed.id, sent.messageId);
      return { ...status, ok: true, delivered: true };
    } catch (error) {
      await markTelegramNotificationFailed(claimed.id, error, claimed.attempts);
      console.error("[lead.telegram_failed]", { requestId, leadId: lead.id }, error);
      return status;
    }
  } catch (error) {
    console.error("[lead.telegram_outbox_failed]", { requestId, leadId: lead.id }, error);
    return status;
  }
}
