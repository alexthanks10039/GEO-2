#!/usr/bin/env node
// Local development only: Telegram delivers button presses to HTTPS webhooks, which
// localhost does not have. This script long-polls getUpdates and forwards every update to
// the local webhook exactly like Telegram would (same secret header), so the bot's buttons
// work against `npm run dev`.
//
// Usage: npm run telegram:dev   (reads TG_KEY and TG_WEBHOOK_SECRET from .env.local)
// Refuses to run while a real webhook is set (getUpdates and webhooks are mutually exclusive),
// so it can never steal updates from a deployed bot by accident.
const token = process.env.TG_KEY?.trim();
const secret = process.env.TG_WEBHOOK_SECRET?.trim();
const target = process.env.TELEGRAM_DEV_TARGET || "http://localhost:3000/api/telegram/webhook";

if (!token || !secret) {
  console.error("Set TG_KEY and TG_WEBHOOK_SECRET in .env.local first.");
  process.exit(1);
}

const api = async (method, params = {}) => {
  const response = await fetch(`https://api.telegram.org/bot${token}/${method}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(params),
  });
  const data = await response.json();
  if (!data.ok) throw new Error(`${method}: ${data.description}`);
  return data.result;
};

const info = await api("getWebhookInfo");
if (info.url) {
  console.error(`A webhook is set (${info.url}). Polling would conflict with it — stopping.`);
  process.exit(1);
}

// A dev helper must survive network blips (Wi-Fi, VPN, dev server restarts) instead of exiting.
process.on("unhandledRejection", (reason) => console.error("unhandled:", reason instanceof Error ? reason.message : reason));
process.on("uncaughtException", (error) => console.error("uncaught:", error.message));

const me = await api("getMe");
console.log(`Polling @${me.username} → ${target}  (Ctrl+C to stop)`);
let offset = 0;
for (;;) {
  try {
    const updates = await api("getUpdates", { offset, timeout: 25, allowed_updates: ["message", "callback_query"] });
    for (const update of updates) {
      offset = update.update_id + 1;
      const response = await fetch(target, {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-Telegram-Bot-Api-Secret-Token": secret },
        body: JSON.stringify(update),
      });
      const kind = update.callback_query ? `button ${update.callback_query.data}` : `message ${JSON.stringify(update.message?.text ?? "")}`;
      console.log(`${new Date().toLocaleTimeString("ru-RU")}  #${update.update_id} ${kind} → ${response.status}`);
    }
  } catch (error) {
    const cause = error instanceof Error && error.cause instanceof Error ? ` (${error.cause.message})` : "";
    console.error(`${new Date().toLocaleTimeString("ru-RU")}  ${error instanceof Error ? error.message : String(error)}${cause} — повтор через 3 с`);
    await new Promise((resolve) => setTimeout(resolve, 3000));
  }
}
