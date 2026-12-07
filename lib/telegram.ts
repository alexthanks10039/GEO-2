import {
  LEAD_STATUSES,
  getLeadById,
  getLeadStats,
  getLeadsPageByStatus,
  isLeadStatus,
  reassignLead,
  searchLeads,
  updateLeadStatus,
  type LeadRecord,
  type LeadStatus,
} from "@/lib/telegram-leads";

/**
 * Telegram operator bot for leads.
 * - Webhook: app/api/telegram/webhook (secret header, dedup + limited retries in lib/db.ts).
 * - Messages use parse_mode HTML; every user-supplied value goes through escapeHtml().
 * - Every callback query is answered, otherwise Telegram clients keep a loading spinner.
 * - callback_data must stay ≤ 64 bytes (lead ids are 17 chars, see lib/lead-id.ts).
 */

const token = () => process.env.TG_KEY?.trim() || "";
const ownerId = () => process.env.OWNER_ID?.trim() || "";
const TIME_ZONE = "Asia/Almaty";
const PAGE_SIZE = 8;

export type TelegramOperator = { id: string; name: string };

type TelegramApiResponse = { ok?: boolean; description?: string; result?: unknown };
type TelegramUser = { id?: number | string; first_name?: string; username?: string };
type TelegramChat = { id?: number | string; type?: string };
type TelegramMessage = { message_id?: number; text?: string; chat?: TelegramChat; from?: TelegramUser };
type TelegramCallbackQuery = { id?: string; data?: string; from?: TelegramUser; message?: TelegramMessage };
export type TelegramUpdate = { update_id?: number; message?: TelegramMessage; callback_query?: TelegramCallbackQuery };
type Button = { text: string; callback_data: string };
type Keyboard = { inline_keyboard: Button[][] };

export const STATUS_LABELS: Record<LeadStatus, string> = {
  new: "🆕 Новая",
  in_work: "🛠 В работе",
  reassigned: "👤 Передана",
  done: "✅ Выполнена",
  cancelled: "✖️ Отменена",
};

export const BOT_COMMANDS = [
  { command: "menu", description: "Главное меню" },
  { command: "new", description: "Новые заявки" },
  { command: "work", description: "Заявки в работе" },
  { command: "find", description: "Найти заявку: /find 7701… или GEO-…" },
  { command: "stats", description: "Статистика" },
  { command: "help", description: "Справка" },
  { command: "id", description: "Мой Telegram ID" },
] as const;

export function escapeHtml(value: unknown): string {
  return String(value ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

function formatDate(iso: string | undefined, withYear = true): string {
  if (!iso) return "—";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "—";
  return date.toLocaleString("ru-RU", {
    timeZone: TIME_ZONE,
    day: "2-digit",
    month: "2-digit",
    ...(withYear ? { year: "numeric" } : {}),
    hour: "2-digit",
    minute: "2-digit",
  });
}

const money = (value: unknown) => `${Number(value).toLocaleString("ru-RU")} ₸`;

// ---------- operators ----------
function configuredOperators(): TelegramOperator[] {
  const raw = process.env.TG_OPERATORS?.trim();
  const operators: TelegramOperator[] = [];
  if (raw) {
    try {
      const parsed = JSON.parse(raw) as unknown;
      if (Array.isArray(parsed)) {
        for (const item of parsed as Array<Record<string, unknown>>) {
          const id = String(item?.id ?? item?.telegramId ?? "").trim();
          const name = String(item?.name ?? "").trim().slice(0, 120);
          if (id && name) operators.push({ id, name });
        }
      }
    } catch {
      console.warn("[telegram.operators_invalid] TG_OPERATORS must be valid JSON");
    }
  }
  const owner = ownerId();
  if (owner && !operators.some((operator) => operator.id === owner)) operators.unshift({ id: owner, name: "Владелец" });
  return operators.filter((operator, index, list) => list.findIndex((x) => x.id === operator.id) === index);
}

const getOperator = (userId: string) => configuredOperators().find((operator) => operator.id === userId) || null;
export const getTelegramOperators = () => configuredOperators();

// ---------- Bot API ----------
export async function telegramApi<T = unknown>(method: string, payload: Record<string, unknown> = {}): Promise<{ ok: true; result: T }> {
  const tg = token();
  if (!tg) throw new Error("TG_KEY is not configured");
  const response = await fetch(`https://api.telegram.org/bot${tg}/${method}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
    cache: "no-store",
    signal: AbortSignal.timeout(10_000),
  });
  const data = (await response.json().catch(() => ({}))) as TelegramApiResponse;
  if (!response.ok || !data.ok) throw new Error(data.description || `Telegram ${method} failed (HTTP ${response.status})`);
  return { ok: true, result: data.result as T };
}

export const getBotInfo = () => telegramApi<{ id: number; username?: string; first_name?: string }>("getMe");
export type WebhookInfo = { url: string; pending_update_count: number; last_error_date?: number; last_error_message?: string; max_connections?: number; allowed_updates?: string[] };
export const getWebhookInfo = () => telegramApi<WebhookInfo>("getWebhookInfo");
export const setWebhook = (url: string, secretToken?: string) =>
  telegramApi("setWebhook", { url, secret_token: secretToken || undefined, allowed_updates: ["message", "callback_query"], max_connections: 10 });
export const deleteWebhook = (dropPendingUpdates = false) => telegramApi("deleteWebhook", { drop_pending_updates: dropPendingUpdates });

export const sendMessage = ({ chatId, text, replyMarkup }: { chatId: string; text: string; replyMarkup?: unknown }) =>
  telegramApi<{ message_id?: number }>("sendMessage", { chat_id: chatId, text, parse_mode: "HTML", reply_markup: replyMarkup, link_preview_options: { is_disabled: true } });

export const editMessage = ({ chatId, messageId, text, replyMarkup }: { chatId: string; messageId: number; text: string; replyMarkup?: unknown }) =>
  telegramApi("editMessageText", { chat_id: chatId, message_id: messageId, text, parse_mode: "HTML", reply_markup: replyMarkup, link_preview_options: { is_disabled: true } });

export const answerCallbackQuery = ({ callbackQueryId, text, alert = false }: { callbackQueryId: string; text?: string; alert?: boolean }) =>
  telegramApi("answerCallbackQuery", { callback_query_id: callbackQueryId, text, show_alert: alert });

// ---------- views ----------
export function buildLeadMessage(lead: LeadRecord, heading = "Заявка"): string {
  const estimate = lead.estimate ?? {};
  const facts = [
    lead.area ? `📐 ${Number(lead.area).toLocaleString("ru-RU")} м²` : "",
    lead.output ? `📄 ${escapeHtml(lead.output)}` : "",
    lead.urgency ? `⏱ ${escapeHtml(lead.urgency)}` : "",
  ].filter(Boolean).join(" · ");
  const lines = [
    `<b>${escapeHtml(heading)} ${escapeHtml(lead.id)}</b>`,
    `${STATUS_LABELS[lead.status] ?? escapeHtml(lead.status)}${lead.assignedTo?.name ? ` · 👤 ${escapeHtml(lead.assignedTo.name)}` : ""}`,
    "",
    ...(lead.name ? [`👤 ${escapeHtml(lead.name)}`] : []),
    `📞 <b>${escapeHtml(lead.phone || "не указан")}</b>`,
    ...(lead.kind === "contact" ? [] : [`🛰 ${escapeHtml(lead.type || "Тип работ не указан")}`]),
  ];
  if (lead.message) lines.push("", `📝 <b>Задача:</b> ${escapeHtml(lead.message.length > 900 ? lead.message.slice(0, 900) + "…" : lead.message)}`, "");
  if (facts) lines.push(facts);
  if (lead.complexity?.length) lines.push(`⚠️ Условия: ${escapeHtml(lead.complexity.join(", "))}`);
  if (estimate.price !== undefined && estimate.price !== null) {
    lines.push(`💰 Оценка: <b>${money(estimate.price)}</b>${estimate.days ? ` · 📅 ${escapeHtml(estimate.days)} раб. дн.` : ""}`);
  }
  if (typeof estimate.clientPrice === "number") {
    lines.push(`❗️ Клиенту на сайте показано ${money(estimate.clientPrice)} — проверьте при звонке`);
  }
  if (lead.consentAt) lines.push(`✅ Согласие на обработку ПД: ${formatDate(lead.consentAt)}`);
  lines.push(`🌐 ${escapeHtml(lead.sourcePage || lead.source || "сайт")} · 🕒 ${formatDate(lead.createdAt)}`);
  const history = (lead.history ?? []).slice(-3);
  if (history.length) {
    lines.push("", "<i>История:</i>");
    for (const entry of history) lines.push(`• ${formatDate(entry.at, false)} — ${escapeHtml(describeAction(entry.action))}${entry.by ? ` (${escapeHtml(describeActor(entry.by))})` : ""}`);
  }
  return lines.join("\n");
}

function describeAction(action: string): string {
  if (action === "created") return "создана";
  if (action.startsWith("status:")) {
    const status = action.slice(7);
    return "статус: " + (isLeadStatus(status) ? STATUS_LABELS[status].replace(/^\S+\s/, "") : status);
  }
  if (action.startsWith("reassigned:")) return "передана: " + action.slice(11);
  return action;
}

function describeActor(by: string): string {
  if (by === "website") return "сайт";
  if (by.startsWith("telegram:")) return getOperator(by.slice(9))?.name ?? "Telegram";
  return by;
}

const mainMenu = (stats?: { new: number; inWork: number }): Keyboard => ({
  inline_keyboard: [
    [
      { text: `🆕 Новые${stats ? ` (${stats.new})` : ""}`, callback_data: "menu:leads:new:0" },
      { text: `🛠 В работе${stats ? ` (${stats.inWork})` : ""}`, callback_data: "menu:leads:in_work:0" },
    ],
    [
      { text: "📊 Статистика", callback_data: "menu:stats" },
      { text: "👥 Операторы", callback_data: "menu:operators" },
    ],
  ],
});

const backToMenu: Button[] = [{ text: "🏠 Меню", callback_data: "menu:main" }];

const leadKeyboard = (lead: LeadRecord): Keyboard => {
  const rows: Button[][] = [];
  if (lead.status !== LEAD_STATUSES.IN_WORK) rows.push([{ text: "🛠 Взять в работу", callback_data: `lead:take:${lead.id}` }]);
  rows.push([
    { text: "👤 Передать", callback_data: `lead:assign_menu:${lead.id}` },
    { text: "📌 Статус", callback_data: `lead:status_menu:${lead.id}` },
  ]);
  rows.push([{ text: "🔄 Обновить", callback_data: `lead:open:${lead.id}` }, ...backToMenu]);
  return { inline_keyboard: rows };
};

const statusKeyboard = (lead: LeadRecord): Keyboard => ({
  inline_keyboard: [
    ...(["new", "in_work", "done", "cancelled"] as const)
      .filter((status) => status !== lead.status)
      .map((status) => [{ text: STATUS_LABELS[status], callback_data: `lead:status:${lead.id}:${status}` }]),
    [{ text: "← Назад", callback_data: `lead:open:${lead.id}` }],
  ],
});

const assignmentKeyboard = (lead: LeadRecord): Keyboard => ({
  inline_keyboard: [
    ...configuredOperators().map((operator) => [{
      text: `${lead.assignedTo?.id === operator.id ? "✓ " : "👤 "}${operator.name}`,
      callback_data: `lead:assign:${lead.id}:${operator.id}`,
    }]),
    [{ text: "← Назад", callback_data: `lead:open:${lead.id}` }],
  ],
});

function mainMenuText(name?: string): string {
  return [`<b>Малая геодезия · заявки</b>`, name ? `Здравствуйте, ${escapeHtml(name)}.` : "", "", "Выберите раздел или отправьте телефон / номер заявки для поиска."]
    .filter((line, index) => line || index > 1).join("\n");
}

function statsText(stats: Awaited<ReturnType<typeof getLeadStats>>): string {
  return [
    "<b>📊 Статистика заявок</b>",
    "",
    `Всего: <b>${stats.total}</b>`,
    `${STATUS_LABELS.new}: ${stats.new}`,
    `${STATUS_LABELS.in_work}: ${stats.inWork}`,
    `${STATUS_LABELS.reassigned}: ${stats.reassigned}`,
    `${STATUS_LABELS.done}: ${stats.done}`,
    `${STATUS_LABELS.cancelled}: ${stats.cancelled}`,
  ].join("\n");
}

function helpText(): string {
  return [
    "<b>Как работать с ботом</b>",
    "",
    "• Новая заявка приходит владельцу сразу после отправки с сайта.",
    "• «Взять в работу» назначает заявку на вас.",
    "• «Передать» — другому оператору (он получит уведомление).",
    "• Поиск: отправьте номер телефона (от 4 цифр) или номер заявки GEO-…",
    "",
    ...BOT_COMMANDS.map((command) => `/${command.command} — ${escapeHtml(command.description)}`),
  ].join("\n");
}

const leadButtonText = (lead: LeadRecord) =>
  `${formatDate(lead.createdAt, false)} · ${lead.name ? lead.name.slice(0, 16) + " · " : ""}${lead.phone || lead.id} · ${(lead.kind === "contact" ? "обратная связь" : lead.type || "").slice(0, 22)}`.slice(0, 64);

async function safeEditOrSend(chatId: string, messageId: number | undefined, text: string, replyMarkup?: unknown) {
  if (messageId) {
    try {
      await editMessage({ chatId, messageId, text, replyMarkup });
      return;
    } catch (error) {
      // "message is not modified" and deleted messages are normal here; fall back to a new message.
      if (error instanceof Error && error.message.includes("message is not modified")) return;
      console.warn("[telegram.edit_failed]", error instanceof Error ? error.message : error);
    }
  }
  await sendMessage({ chatId, text, replyMarkup });
}

async function showLeads(chatId: string, messageId: number | undefined, status: LeadStatus, offset = 0) {
  const { leads, total } = await getLeadsPageByStatus(status, Math.max(0, offset), PAGE_SIZE);
  const rows: Button[][] = leads.map((lead) => [{ text: leadButtonText(lead), callback_data: `lead:open:${lead.id}` }]);
  const navigation: Button[] = [];
  if (offset > 0) navigation.push({ text: "⬅️", callback_data: `menu:leads:${status}:${Math.max(0, offset - PAGE_SIZE)}` });
  if (offset + PAGE_SIZE < total) navigation.push({ text: "➡️", callback_data: `menu:leads:${status}:${offset + PAGE_SIZE}` });
  if (navigation.length) rows.push(navigation);
  rows.push(backToMenu);
  const title = `<b>${STATUS_LABELS[status]}</b>`;
  const text = leads.length
    ? `${title}\nПоказаны ${offset + 1}–${Math.min(offset + PAGE_SIZE, total)} из ${total}`
    : `${title}\nЗаявок нет.`;
  await safeEditOrSend(chatId, messageId, text, { inline_keyboard: rows });
}

async function showSearch(chatId: string, query: string) {
  const found = await searchLeads(query, PAGE_SIZE);
  if (!found.length) {
    await sendMessage({ chatId, text: `🔎 По запросу «${escapeHtml(query)}» ничего не найдено.`, replyMarkup: mainMenu() });
    return;
  }
  if (found.length === 1) {
    await sendMessage({ chatId, text: buildLeadMessage(found[0]), replyMarkup: leadKeyboard(found[0]) });
    return;
  }
  await sendMessage({
    chatId,
    text: `🔎 Найдено: ${found.length}`,
    replyMarkup: { inline_keyboard: [...found.map((lead) => [{ text: leadButtonText(lead), callback_data: `lead:open:${lead.id}` }]), backToMenu] },
  });
}

async function notifyAssignedOperator(lead: LeadRecord, event: string, actorId: string) {
  const operatorId = lead.assignedTo?.id;
  if (!operatorId || operatorId === actorId || !getOperator(operatorId)) return;
  try {
    await sendMessage({ chatId: operatorId, text: `🔔 ${escapeHtml(event)}\n\n${buildLeadMessage(lead)}`, replyMarkup: leadKeyboard(lead) });
  } catch (error) {
    console.warn("[telegram.operator_notify_failed]", error instanceof Error ? error.message : error);
  }
}

export async function sendOwnerLeadNotification(lead: LeadRecord) {
  const id = ownerId();
  if (!id) throw new Error("OWNER_ID is not configured");
  const heading = lead.kind === "contact" ? "✉️ Обратная связь с сайта" : "🆕 Новая заявка";
  const response = await sendMessage({ chatId: id, text: buildLeadMessage(lead, heading), replyMarkup: leadKeyboard(lead) });
  return { ok: true, leadId: lead.id, messageId: Number(response.result?.message_id || 0) || undefined };
}

// ---------- update handler ----------
export async function handleTelegramUpdate(update: TelegramUpdate) {
  const message = update?.message;
  const callback = update?.callback_query;
  const chatId = String(message?.chat?.id ?? callback?.message?.chat?.id ?? "");
  const userId = String(message?.from?.id ?? callback?.from?.id ?? "");
  const operator = getOperator(userId);

  if (!chatId) return { handled: false, reason: "no_chat" };

  if (!operator) {
    if (callback?.id) await answerCallbackQuery({ callbackQueryId: String(callback.id), text: "Нет доступа", alert: true }).catch(() => undefined);
    const text = message?.text?.trim() ?? "";
    // Only private chats get the onboarding hint, and only for explicit commands.
    if (message && message.chat?.type !== "group" && message.chat?.type !== "supergroup" && /^\/(start|id)\b/.test(text)) {
      await sendMessage({
        chatId,
        text: `Это рабочий бот «Малой геодезии». Доступа у вас нет.\nВаш Telegram ID: <code>${escapeHtml(userId)}</code> — передайте его владельцу, чтобы он добавил вас в операторы.`,
      });
      return { handled: true, reason: "onboarding" };
    }
    return { handled: false, reason: "forbidden" };
  }

  if (callback) {
    const data = String(callback.data || "");
    const messageId = Number(callback.message?.message_id || 0) || undefined;
    let answered = false;
    const answer = async (text?: string, alert = false) => {
      if (answered || !callback.id) return;
      answered = true;
      await answerCallbackQuery({ callbackQueryId: String(callback.id), text, alert }).catch((error: unknown) => console.warn("[telegram.answer_failed]", error instanceof Error ? error.message : error));
    };

    try {
      if (data === "menu:main") {
        await answer();
        const stats = await getLeadStats();
        return await safeEditOrSend(chatId, messageId, mainMenuText(), mainMenu(stats));
      }
      if (data === "menu:stats") {
        await answer();
        return await safeEditOrSend(chatId, messageId, statsText(await getLeadStats()), { inline_keyboard: [backToMenu] });
      }
      if (data === "menu:operators") {
        await answer();
        const operators = configuredOperators();
        return await safeEditOrSend(chatId, messageId, `<b>👥 Операторы</b>\n\n${operators.map((x) => `• ${escapeHtml(x.name)} — <code>${escapeHtml(x.id)}</code>`).join("\n") || "Не настроены"}`, { inline_keyboard: [backToMenu] });
      }

      const menu = data.match(/^menu:leads:(new|in_work):(\d+)$/);
      if (menu) {
        await answer();
        return await showLeads(chatId, messageId, menu[1] as LeadStatus, Number(menu[2]));
      }

      if (data.startsWith("lead:")) {
        const [, action, id, value] = data.split(":");
        const lead = id ? await getLeadById(id) : null;
        if (!lead) {
          await answer("Заявка не найдена", true);
          return;
        }

        if (action === "open") {
          await answer();
          return await safeEditOrSend(chatId, messageId, buildLeadMessage(lead), leadKeyboard(lead));
        }
        if (action === "assign_menu") {
          await answer();
          return await safeEditOrSend(chatId, messageId, `Кому передать заявку ${escapeHtml(lead.id)}?`, assignmentKeyboard(lead));
        }
        if (action === "status_menu") {
          await answer();
          return await safeEditOrSend(chatId, messageId, `Новый статус для ${escapeHtml(lead.id)}:`, statusKeyboard(lead));
        }
        if (action === "assign") {
          const assignee = value ? getOperator(value) : null;
          if (!assignee) {
            await answer("Оператор больше недоступен", true);
            return await safeEditOrSend(chatId, messageId, buildLeadMessage(lead), leadKeyboard(lead));
          }
          if (lead.assignedTo?.id === assignee.id) {
            await answer(`Уже у ${assignee.name}`);
            return await safeEditOrSend(chatId, messageId, buildLeadMessage(lead), leadKeyboard(lead));
          }
          const updated = await reassignLead({ leadId: lead.id, employeeId: assignee.id, employeeName: assignee.name, by: `telegram:${userId}` });
          if (!updated) return await answer("Заявка не найдена", true);
          await answer(`Передано: ${assignee.name}`);
          await notifyAssignedOperator(updated, `${operator.name} передал(а) вам заявку`, userId);
          return await safeEditOrSend(chatId, messageId, buildLeadMessage(updated), leadKeyboard(updated));
        }
        if (action === "take") {
          if (lead.status === LEAD_STATUSES.IN_WORK && lead.assignedTo?.id && lead.assignedTo.id !== userId) {
            await answer(`Уже в работе у ${lead.assignedTo.name}`, true);
            return await safeEditOrSend(chatId, messageId, buildLeadMessage(lead), leadKeyboard(lead));
          }
          if (lead.assignedTo?.id !== userId) {
            await reassignLead({ leadId: lead.id, employeeId: operator.id, employeeName: operator.name, by: `telegram:${userId}` });
          }
          const updated = await updateLeadStatus({ leadId: lead.id, status: LEAD_STATUSES.IN_WORK, by: `telegram:${userId}` });
          if (!updated) return await answer("Заявка не найдена", true);
          await answer("Заявка взята в работу");
          return await safeEditOrSend(chatId, messageId, buildLeadMessage(updated), leadKeyboard(updated));
        }
        if (action === "status" && isLeadStatus(value)) {
          if (lead.status === value) {
            await answer("Статус уже установлен");
            return await safeEditOrSend(chatId, messageId, buildLeadMessage(lead), leadKeyboard(lead));
          }
          const updated = await updateLeadStatus({ leadId: lead.id, status: value, by: `telegram:${userId}` });
          if (!updated) return await answer("Заявка не найдена", true);
          await answer("Статус изменён");
          await notifyAssignedOperator(updated, `${operator.name}: статус → ${STATUS_LABELS[value]}`, userId);
          return await safeEditOrSend(chatId, messageId, buildLeadMessage(updated), leadKeyboard(updated));
        }
      }

      await answer("Кнопка устарела — откройте меню заново");
      return;
    } catch (error) {
      console.error("[telegram.callback_failed]", { data }, error);
      await answer("Не удалось выполнить действие, попробуйте ещё раз", true);
      throw error;
    } finally {
      await answer();
    }
  }

  if (message) {
    const text = (message.text ?? "").trim();
    const [command, ...rest] = text.split(/\s+/);
    const name = command.toLowerCase().replace(/@.*$/, "");
    if (["/start", "/menu", "/reload", "главное", "меню"].includes(name) || text === "Главное меню") {
      const stats = await getLeadStats();
      return sendMessage({ chatId, text: mainMenuText(operator.name), replyMarkup: mainMenu(stats) });
    }
    if (name === "/new") return showLeads(chatId, undefined, LEAD_STATUSES.NEW, 0);
    if (name === "/work") return showLeads(chatId, undefined, LEAD_STATUSES.IN_WORK, 0);
    if (name === "/stats") return sendMessage({ chatId, text: statsText(await getLeadStats()), replyMarkup: { inline_keyboard: [backToMenu] } });
    if (name === "/help") return sendMessage({ chatId, text: helpText(), replyMarkup: mainMenu() });
    if (name === "/id") return sendMessage({ chatId, text: `Ваш Telegram ID: <code>${escapeHtml(userId)}</code>` });
    if (name === "/find") {
      const query = rest.join(" ");
      if (!query) return sendMessage({ chatId, text: "Укажите телефон или номер заявки: <code>/find 7701</code>" });
      return showSearch(chatId, query);
    }
    // Plain text that looks like a phone or a lead id is treated as a search.
    if (/^(\+?[\d\s()-]{4,}|GEO-[\w-]{3,})$/i.test(text)) return showSearch(chatId, text);
    return sendMessage({ chatId, text: "Не понял команду. /help — справка.", replyMarkup: mainMenu() });
  }

  return { handled: false, reason: "unsupported_update" };
}

// ---------- setup & status (used by /api/admin/telegram) ----------
export function expectedWebhookUrl(baseUrl: string): string {
  return new URL("/api/telegram/webhook", baseUrl).toString();
}

export async function setupTelegram(baseUrl: string) {
  const secret = process.env.TG_WEBHOOK_SECRET?.trim();
  if (!secret) throw new Error("TG_WEBHOOK_SECRET не задан — без него webhook не защищён");
  const url = expectedWebhookUrl(baseUrl);
  if (!url.startsWith("https://")) throw new Error("Telegram принимает webhook только по HTTPS. Настройте его на задеплоенном домене.");
  await setWebhook(url, secret);
  await telegramApi("setMyCommands", { commands: BOT_COMMANDS });
  return url;
}

export async function telegramStatus(baseUrl: string) {
  const configured = Boolean(token() && ownerId());
  if (!token()) return { configured, bot: null, webhook: null, expectedUrl: expectedWebhookUrl(baseUrl), operators: configuredOperators().length };
  const [bot, webhook] = await Promise.all([getBotInfo(), getWebhookInfo()]);
  const info = webhook.result;
  return {
    configured,
    bot: { username: bot.result.username ?? null, name: bot.result.first_name ?? null },
    webhook: {
      url: info.url || null,
      matches: info.url === expectedWebhookUrl(baseUrl),
      pendingUpdates: info.pending_update_count,
      lastError: info.last_error_message ?? null,
      lastErrorAt: info.last_error_date ? new Date(info.last_error_date * 1000).toISOString() : null,
    },
    expectedUrl: expectedWebhookUrl(baseUrl),
    operators: configuredOperators().length,
    webhookSecretConfigured: Boolean(process.env.TG_WEBHOOK_SECRET),
  };
}

export async function sendTelegramTest() {
  const id = ownerId();
  if (!id) throw new Error("OWNER_ID не задан");
  await sendMessage({ chatId: id, text: `✅ <b>Тест из Studio</b>\nБот «Малой геодезии» работает. ${formatDate(new Date().toISOString())} (Алматы)`, replyMarkup: mainMenu() });
}
