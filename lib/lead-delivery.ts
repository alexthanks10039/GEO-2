/**
 * How far a lead is known to have travelled, from the `/api/leads` response (UX-5):
 * - delivered: the operator got the Telegram notification;
 * - saved: stored in the database, the notification is queued or not configured;
 * - unconfirmed: accepted but neither stored nor delivered (e.g. no database).
 */
export type LeadDelivery = "delivered" | "saved" | "unconfirmed";

export function leadDelivery(response: { persisted?: unknown; telegram?: unknown }): LeadDelivery {
  const telegram = response.telegram;
  const delivered =
    typeof telegram === "object" && telegram !== null && "delivered" in telegram && telegram.delivered === true;
  if (delivered) return "delivered";
  return response.persisted === true ? "saved" : "unconfirmed";
}
