import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { buildLeadMessage, escapeHtml, handleTelegramUpdate } from "@/lib/telegram";
import { createLeadRecord, getLeadById } from "@/lib/telegram-leads";

type Call = { method: string; payload: Record<string, unknown> };
let calls: Call[] = [];

const OWNER = "111";
let updateId = 1;

function callback(data: string, from = OWNER) {
  updateId += 1;
  return {
    update_id: updateId,
    callback_query: { id: "cb" + updateId, data, from: { id: from }, message: { message_id: 50, chat: { id: from, type: "private" } } },
  };
}

function message(text: string, from = OWNER) {
  updateId += 1;
  return { update_id: updateId, message: { message_id: 7, text, from: { id: from }, chat: { id: from, type: "private" } } };
}

const texts = () => calls.map((call) => String(call.payload.text ?? ""));
const answers = () => calls.filter((call) => call.method === "answerCallbackQuery");

beforeEach(() => {
  calls = [];
  process.env.TG_KEY = "test-token";
  process.env.OWNER_ID = OWNER;
  process.env.TG_OPERATORS = JSON.stringify([{ id: "222", name: "Оператор Б" }]);
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
    const method = String(url).split("/").pop() ?? "";
    calls.push({ method, payload: JSON.parse(String(init?.body ?? "{}")) });
    return new Response(JSON.stringify({ ok: true, result: { message_id: 99 } }), { status: 200 });
  }));
});

afterEach(() => {
  vi.unstubAllGlobals();
  delete process.env.TG_KEY;
  delete process.env.OWNER_ID;
  delete process.env.TG_OPERATORS;
});

const newLead = (overrides: Partial<Parameters<typeof createLeadRecord>[0]> = {}) =>
  createLeadRecord({ phone: "+77010000001", type: "Топографическая съёмка", createdAt: new Date().toISOString(), ...overrides });

describe("telegram bot: navigation", () => {
  // Regression: the menu regex was double-escaped and these buttons always answered "Кнопка устарела".
  it("opens the list of new leads from the main menu button", async () => {
    await newLead();
    await handleTelegramUpdate(callback("menu:leads:new:0"));
    expect(texts().some((text) => text.includes("🆕 Новая") && text.includes("Показаны"))).toBe(true);
    expect(texts().some((text) => text.includes("Кнопка устарела"))).toBe(false);
  });

  it("paginates with an exact total", async () => {
    for (let i = 0; i < 12; i += 1) await newLead({ phone: `+7701000${String(i).padStart(4, "0")}`, status: "in_work" });
    await handleTelegramUpdate(callback("menu:leads:in_work:8"));
    expect(texts().find((text) => text.includes("В работе"))).toMatch(/Показаны 9–\d+ из \d+/);
  });

  // Regression: menu/stats/list callbacks were never answered → endless spinner in Telegram clients.
  it.each(["menu:main", "menu:stats", "menu:operators", "menu:leads:new:0", "unknown:button"])("answers the callback query exactly once (%s)", async (data) => {
    await handleTelegramUpdate(callback(data));
    expect(answers()).toHaveLength(1);
  });

  it("answers callbacks for a missing lead with an alert", async () => {
    await handleTelegramUpdate(callback("lead:open:GEO-000000-ZZZZZZ"));
    expect(answers()).toHaveLength(1);
    expect(answers()[0].payload).toMatchObject({ text: "Заявка не найдена", show_alert: true });
  });

  it("sends every message as HTML", async () => {
    await handleTelegramUpdate(message("/start"));
    const sent = calls.filter((call) => call.method === "sendMessage");
    expect(sent.length).toBeGreaterThan(0);
    expect(sent.every((call) => call.payload.parse_mode === "HTML")).toBe(true);
  });
});

describe("telegram bot: access", () => {
  it("ignores buttons from non-operators but answers them", async () => {
    const result = await handleTelegramUpdate(callback("menu:main", "999"));
    expect(result).toEqual({ handled: false, reason: "forbidden" });
    expect(calls.map((call) => call.method)).toEqual(["answerCallbackQuery"]);
  });

  it("tells an unknown user their Telegram ID on /start", async () => {
    await handleTelegramUpdate(message("/start", "555"));
    expect(texts()[0]).toContain("<code>555</code>");
    expect(texts()[0]).toContain("Доступа у вас нет");
  });

  it("stays silent for unknown users' other messages", async () => {
    expect(await handleTelegramUpdate(message("привет", "555"))).toEqual({ handled: false, reason: "forbidden" });
    expect(calls).toHaveLength(0);
  });
});

describe("telegram bot: leads", () => {
  it("takes a lead into work and records history", async () => {
    const lead = await newLead({ phone: "+77010000099", type: "Расчёт объёмов" });
    await handleTelegramUpdate(callback(`lead:take:${lead.id}`));
    const updated = await getLeadById(lead.id);
    expect(updated?.status).toBe("in_work");
    expect(updated?.assignedTo?.id).toBe(OWNER);
    expect(updated?.history?.map((entry) => entry.action)).toEqual(expect.arrayContaining(["created", "status:in_work"]));
  });

  it("reassigns a lead to a configured operator and notifies them", async () => {
    const lead = await newLead({ phone: "+77010000098" });
    await handleTelegramUpdate(callback(`lead:assign:${lead.id}:222`));
    const updated = await getLeadById(lead.id);
    expect(updated?.status).toBe("reassigned");
    expect(updated?.assignedTo).toEqual({ id: "222", name: "Оператор Б" });
    expect(calls.some((call) => call.method === "sendMessage" && call.payload.chat_id === "222")).toBe(true);
  });

  it("finds a lead by phone digits and by /find", async () => {
    const lead = await newLead({ phone: "+77019876543" });
    await handleTelegramUpdate(message("9876543"));
    expect(texts().some((text) => text.includes(lead.id))).toBe(true);
    calls = [];
    await handleTelegramUpdate(message(`/find ${lead.id}`));
    expect(texts().some((text) => text.includes("+77019876543"))).toBe(true);
  });

  it("lists new leads with /new", async () => {
    await newLead();
    await handleTelegramUpdate(message("/new"));
    expect(texts().some((text) => text.includes("🆕 Новая"))).toBe(true);
  });

  it("every inline button fits Telegram's 64-byte callback_data limit", async () => {
    const lead = await newLead({ phone: "+77010000097" });
    for (const data of [`lead:open:${lead.id}`, `lead:assign_menu:${lead.id}`, `lead:status_menu:${lead.id}`, "menu:main"]) {
      calls = [];
      await handleTelegramUpdate(callback(data));
      for (const call of calls) {
        const keyboard = (call.payload.reply_markup as { inline_keyboard?: Array<Array<{ callback_data: string }>> })?.inline_keyboard ?? [];
        for (const button of keyboard.flat()) expect(Buffer.byteLength(button.callback_data)).toBeLessThanOrEqual(64);
      }
    }
  });
});

describe("lead card", () => {
  it("escapes user-supplied text for HTML parse mode", () => {
    expect(escapeHtml(`<b>&"x"</b>`)).toBe(`&lt;b&gt;&amp;"x"&lt;/b&gt;`);
    const card = buildLeadMessage({
      id: "GEO-261117-AAAAAA", phone: "+77010000000", type: "<script>alert(1)</script>", status: "new",
      complexity: ["Лес & <ЛЭП>"], createdAt: "2026-11-17T10:00:00.000Z", history: [],
    });
    expect(card).not.toContain("<script>");
    expect(card).toContain("&lt;script&gt;");
    expect(card).toContain("Лес &amp; &lt;ЛЭП&gt;");
  });

  it("shows Almaty time and warns when the client saw a different price", () => {
    // ru-RU formatting uses non-breaking spaces as thousand separators.
    const card = buildLeadMessage({
      id: "GEO-261117-BBBBBB", phone: "+77010000000", type: "Топографическая съёмка", status: "in_work",
      estimate: { price: 120000, days: 3, clientPrice: 1 }, createdAt: "2026-11-17T10:00:00.000Z",
      assignedTo: { id: "222", name: "Оператор Б" }, history: [{ action: "status:in_work", at: "2026-11-17T10:05:00.000Z", by: "telegram:222" }],
    }).replace(/[  ]/g, " ");
    expect(card).toContain("17.11.2026, 15:00"); // UTC+5
    expect(card).toContain("120 000 ₸");
    expect(card).toContain("Клиенту на сайте показано 1 ₸");
    expect(card).toContain("🛠 В работе");
    expect(card).toContain("статус: В работе (Оператор Б)");
  });
});
