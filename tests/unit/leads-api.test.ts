import { describe, expect, it, vi } from "vitest";
import { POST } from "@/app/api/leads/route";
import { getLeadById } from "@/lib/telegram-leads";
import { LEAD_ID_PATTERN } from "@/lib/lead-id";

let ipCounter = 0;
function leadRequest(body: unknown, headers: Record<string, string> = {}) {
  ipCounter += 1;
  return new Request("http://localhost/api/leads", {
    method: "POST",
    headers: { "content-type": "application/json", "x-forwarded-for": `10.0.0.${ipCounter}`, ...headers },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });
}

const valid = {
  phone: "+7 701 123 45 67",
  type: "Топографическая съёмка",
  area: 1000,
  complexity: [],
  output: "DWG",
  urgency: "Обычный срок",
};

describe("POST /api/leads", () => {
  it("accepts a valid lead and returns a well-formed id", async () => {
    const response = await POST(leadRequest(valid));
    const body = await response.json();
    expect(response.status).toBe(200);
    expect(body.ok).toBe(true);
    expect(body.leadId).toMatch(LEAD_ID_PATTERN);
    expect(body.persisted).toBe(false);
    expect(typeof body.requestId).toBe("string");
  });

  it("recomputes the price on the server and ignores a forged client price", async () => {
    const response = await POST(leadRequest({ ...valid, estimate: { price: 1, days: 1 } }));
    const { leadId } = await response.json();
    const lead = await getLeadById(leadId);
    expect(lead?.estimate?.price).toBe(120000);
    expect(lead?.estimate?.source).toBe("server");
    expect(lead?.estimate?.clientPrice).toBe(1);
  });

  it("returns the same lead for a repeated Idempotency-Key", async () => {
    const key = "test-key-" + Date.now();
    const first = await (await POST(leadRequest(valid, { "idempotency-key": key }))).json();
    const second = await (await POST(leadRequest(valid, { "idempotency-key": key }))).json();
    expect(second.leadId).toBe(first.leadId);
  });

  it("never reuses an id for different leads", async () => {
    const ids = await Promise.all(Array.from({ length: 25 }, async () => (await (await POST(leadRequest(valid))).json()).leadId as string));
    expect(new Set(ids).size).toBe(ids.length);
  });

  it.each([
    [{ ...valid, phone: "" }, "PHONE_REQUIRED"],
    [{ ...valid, phone: "123" }, "PHONE_INVALID"],
    [{ ...valid, type: "" }, "TYPE_REQUIRED"],
    [{ ...valid, area: 0 }, "AREA_INVALID"],
    [{ ...valid, area: "abc" }, "AREA_INVALID"],
    [{ ...valid, output: "" }, "OUTPUT_REQUIRED"],
    [{ ...valid, urgency: "" }, "URGENCY_REQUIRED"],
    [{ ...valid, complexity: [1, 2] }, "CONDITIONS_INVALID"],
  ])("rejects invalid input with a machine-readable code (%#)", async (payload, code) => {
    const response = await POST(leadRequest(payload));
    const body = await response.json();
    expect(response.status).toBe(400);
    expect(body).toMatchObject({ ok: false, code });
    expect(typeof body.requestId).toBe("string");
  });

  it("refuses a production lead it can neither store nor deliver (no DB, no Telegram)", async () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("DATABASE_URL", "");
    vi.stubEnv("TG_KEY", "");
    vi.stubEnv("OWNER_ID", "");
    try {
      const response = await POST(leadRequest(valid));
      const body = await response.json();
      expect(response.status).toBe(503);
      expect(body).toMatchObject({ ok: false, code: "LEAD_STORAGE_UNAVAILABLE" });
      expect(typeof body.requestId).toBe("string");
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it("rejects malformed JSON and oversized bodies", async () => {
    expect((await POST(leadRequest("{not json"))).status).toBe(400);
    const big = leadRequest(valid, { "content-length": String(70 * 1024) });
    expect((await POST(big)).status).toBe(413);
  });

  it("rate limits a single client", async () => {
    // The limiter uses fixed 60 s windows. Pin the clock mid-window: with real time the
    // 12 requests could straddle a minute boundary and reset the counter (observed flake).
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-11-17T10:00:30.000Z"));
    try {
      const headers = { "x-forwarded-for": "203.0.113.77" };
      const statuses: number[] = [];
      for (let i = 0; i < 12; i += 1) {
        const request = new Request("http://localhost/api/leads", {
          method: "POST",
          headers: { "content-type": "application/json", ...headers },
          body: JSON.stringify(valid),
        });
        statuses.push((await POST(request)).status);
      }
      expect(statuses.filter((status) => status === 200)).toHaveLength(10);
      expect(statuses.slice(-1)[0]).toBe(429);
    } finally {
      vi.useRealTimers();
    }
  });
});
