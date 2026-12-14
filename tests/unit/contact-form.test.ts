import { afterEach, describe, expect, it, vi } from "vitest";
import { POST } from "@/app/api/contact/route";
import { collectContactErrors, validateContactForm } from "@/lib/contact-form";
import { getLeadById, listLeads } from "@/lib/telegram-leads";
import { buildLeadMessage } from "@/lib/telegram";

let ip = 0;
const valid = { name: "Айгерим", phone: "+7 701 123 45 67", task: "Топосъёмка участка 12 соток", consent: true };

function request(body: unknown, headers: Record<string, string> = {}) {
  ip += 1;
  return new Request("http://localhost/api/contact", {
    method: "POST",
    headers: { "content-type": "application/json", "x-forwarded-for": `10.20.0.${ip}`, ...headers },
    body: JSON.stringify(body),
  });
}

afterEach(() => {
  vi.unstubAllGlobals();
  delete process.env.TG_KEY;
  delete process.env.OWNER_ID;
});

describe("contact form validation", () => {
  it.each([
    [{ ...valid, name: "" }, "name", "NAME_REQUIRED"],
    [{ ...valid, name: "<script>" }, "name", "NAME_INVALID"],
    [{ ...valid, phone: "" }, "phone", "PHONE_REQUIRED"],
    [{ ...valid, phone: "12345" }, "phone", "PHONE_INVALID"],
    [{ ...valid, task: "" }, "task", "TASK_REQUIRED"],
    [{ ...valid, consent: false }, "consent", "CONSENT_REQUIRED"],
    [{ ...valid, consent: "true" }, "consent", "CONSENT_REQUIRED"],
  ])("rejects %j", (input, field, code) => {
    expect(validateContactForm(input)).toMatchObject({ ok: false, field, code });
  });

  it("normalizes valid input", () => {
    const result = validateContactForm({ ...valid, name: "  Айгерим   С. ", sourcePage: "/services" });
    expect(result).toMatchObject({ ok: true, spam: false, value: { name: "Айгерим С.", phone: "+77011234567", sourcePage: "/services" } });
  });

  it("flags the honeypot", () => {
    expect(validateContactForm({ ...valid, company: "SEO Inc" })).toMatchObject({ ok: true, spam: true });
  });
});

describe("POST /api/contact", () => {
  it("stores a contact lead with name, task and consent time", async () => {
    const response = await POST(request(valid));
    const body = await response.json();
    expect(response.status).toBe(200);
    const lead = await getLeadById(body.leadId);
    expect(lead).toMatchObject({ kind: "contact", name: "Айгерим", phone: "+77011234567", message: valid.task, type: "Обратная связь" });
    expect(lead?.consentAt).toMatch(/^\d{4}-\d{2}-\d{2}T/);
  });

  it("refuses without consent and points at the field", async () => {
    const response = await POST(request({ ...valid, consent: false }));
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ ok: false, code: "CONSENT_REQUIRED", field: "consent" });
  });

  it("pretends success for bots but stores nothing", async () => {
    const before = (await listLeads({ limit: 100 })).length;
    const response = await POST(request({ ...valid, company: "spam" }));
    expect(await response.json()).toMatchObject({ ok: true, leadId: null });
    expect((await listLeads({ limit: 100 })).length).toBe(before);
  });

  it("does not duplicate on retry with the same Idempotency-Key", async () => {
    const key = "contact-retry-" + Date.now();
    const first = await (await POST(request(valid, { "idempotency-key": key }))).json();
    const second = await (await POST(request(valid, { "idempotency-key": key }))).json();
    expect(second.leadId).toBe(first.leadId);
  });

  it("rate limits one client to 5 submissions per minute", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-11-18T10:00:30.000Z"));
    try {
      const statuses: number[] = [];
      for (let i = 0; i < 6; i += 1) {
        statuses.push((await POST(new Request("http://localhost/api/contact", {
          method: "POST",
          headers: { "content-type": "application/json", "x-forwarded-for": "203.0.113.55" },
          body: JSON.stringify(valid),
        }))).status);
      }
      expect(statuses.slice(0, 5)).toEqual([200, 200, 200, 200, 200]);
      expect(statuses[5]).toBe(429);
    } finally {
      vi.useRealTimers();
    }
  });

  it("notifies the owner in Telegram with a contact-form card", async () => {
    process.env.TG_KEY = "test-token";
    process.env.OWNER_ID = "111";
    const sent: Array<Record<string, unknown>> = [];
    vi.stubGlobal("fetch", vi.fn(async (_url: string, init?: RequestInit) => {
      sent.push(JSON.parse(String(init?.body ?? "{}")));
      return new Response(JSON.stringify({ ok: true, result: { message_id: 5 } }), { status: 200 });
    }));
    const body = await (await POST(request({ ...valid, task: "Нужен <b>топоплан</b>" }))).json();
    expect(body.telegram).toMatchObject({ delivered: true });
    const text = String(sent[0].text);
    expect(text).toContain("✉️ Обратная связь с сайта");
    expect(text).toContain("👤 Айгерим");
    expect(text).toContain("Нужен &lt;b&gt;топоплан&lt;/b&gt;");
    expect(text).toContain("Согласие на обработку ПД");
  });
});

describe("lead card", () => {
  it("omits the work type line for contact-form leads", () => {
    const card = buildLeadMessage({ id: "GEO-261118-AAAAAA", kind: "contact", name: "Иван", phone: "+77010000000", type: "Обратная связь", message: "Вынос границ", status: "new", createdAt: "2026-11-18T10:00:00.000Z" });
    expect(card).not.toContain("🛰");
    expect(card).toContain("Вынос границ");
  });
});

describe("collectContactErrors (WCAG 3.3.1: every problem at once)", () => {
  it("reports all four fields of an empty form, in form order", () => {
    expect(collectContactErrors({}).map((error) => error.field)).toEqual(["name", "phone", "task", "consent"]);
  });

  it("reports only the fields that are wrong", () => {
    const errors = collectContactErrors({ ...valid, phone: "123", consent: false });
    expect(errors.map((error) => error.field)).toEqual(["phone", "consent"]);
    expect(errors[0].message).toMatch(/Проверьте номер/);
  });

  it("is empty for a valid form and gives the same messages as the server check", () => {
    expect(collectContactErrors(valid)).toEqual([]);
    const server = validateContactForm({ ...valid, name: "" });
    expect(server.ok).toBe(false);
    expect(collectContactErrors({ ...valid, name: "" })).toEqual([{ field: "name", message: server.ok ? "" : server.message }]);
  });
});
