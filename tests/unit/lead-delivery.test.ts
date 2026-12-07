import { describe, expect, it } from "vitest";
import { leadDelivery } from "@/lib/lead-delivery";

describe("leadDelivery (UX-5 success screen state)", () => {
  it("is delivered when Telegram confirmed delivery, even without a database", () => {
    expect(leadDelivery({ persisted: false, telegram: { ok: true, configured: true, queued: false, delivered: true } })).toBe("delivered");
  });

  it("is saved when the lead is stored but the notification is queued or not configured", () => {
    expect(leadDelivery({ persisted: true, telegram: { ok: false, configured: true, queued: true, delivered: false } })).toBe("saved");
    expect(leadDelivery({ persisted: true, telegram: { ok: false, configured: false, queued: false, delivered: false } })).toBe("saved");
  });

  it("is unconfirmed when nothing confirms storage or delivery", () => {
    expect(leadDelivery({ persisted: false, telegram: { delivered: false } })).toBe("unconfirmed");
    expect(leadDelivery({})).toBe("unconfirmed");
  });

  it("does not trust truthy non-boolean values", () => {
    expect(leadDelivery({ persisted: "true", telegram: { delivered: "yes" } })).toBe("unconfirmed");
    expect(leadDelivery({ persisted: 1, telegram: null })).toBe("unconfirmed");
  });
});
