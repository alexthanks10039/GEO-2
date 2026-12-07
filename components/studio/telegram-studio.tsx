"use client";

import "@/components/studio/telegram-studio.css";
import { useCallback, useEffect, useState } from "react";
import { Bot, CheckCircle2, CircleAlert, Inbox, Link2, RefreshCw, Send, Users } from "lucide-react";
import { StudioLogout } from "@/components/studio/studio-logout";
import type { LeadRecord, LeadStatus } from "@/lib/telegram-leads";

type Status = {
  ok: boolean;
  message?: string;
  configured: boolean;
  bot: { username: string | null; name: string | null } | null;
  webhook: { url: string | null; matches: boolean; pendingUpdates: number; lastError: string | null; lastErrorAt: string | null } | null;
  expectedUrl: string;
  operators: number;
  webhookSecretConfigured?: boolean;
  outbox: { pending: number; failed: number; staleProcessing: number } | null;
};
type Stats = { total: number; new: number; inWork: number; done: number; reassigned: number; cancelled: number };

const STATUS_RU: Record<LeadStatus, string> = { new: "Новая", in_work: "В работе", reassigned: "Передана", done: "Выполнена", cancelled: "Отменена" };
const FILTERS: Array<{ value: LeadStatus | ""; label: string; stat: keyof Stats }> = [
  { value: "", label: "Все", stat: "total" },
  { value: "new", label: "Новые", stat: "new" },
  { value: "in_work", label: "В работе", stat: "inWork" },
  { value: "reassigned", label: "Переданы", stat: "reassigned" },
  { value: "done", label: "Выполнены", stat: "done" },
  { value: "cancelled", label: "Отменены", stat: "cancelled" },
];

async function getJson<T>(url: string, init?: RequestInit): Promise<T & { ok?: boolean; message?: string }> {
  const response = await fetch(url, { cache: "no-store", ...init, headers: { "Content-Type": "application/json", ...(init?.headers ?? {}) } });
  const payload = (await response.json().catch(() => ({}))) as T & { ok?: boolean; message?: string };
  if (!response.ok || payload.ok === false) throw new Error(payload.message || `Ошибка ${response.status}`);
  return payload;
}

const when = (iso?: string) => (iso ? new Date(iso).toLocaleString("ru-RU", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }) : "—");

export function TelegramStudio() {
  const [status, setStatus] = useState<Status | null>(null);
  const [statusError, setStatusError] = useState("");
  const [leads, setLeads] = useState<LeadRecord[]>([]);
  const [stats, setStats] = useState<Stats | null>(null);
  const [filter, setFilter] = useState<LeadStatus | "">("");
  const [busy, setBusy] = useState("");
  const [notice, setNotice] = useState<{ tone: "ok" | "error"; text: string } | null>(null);
  const [open, setOpen] = useState<string | null>(null);

  const loadStatus = useCallback(() => {
    return getJson<Status>("/api/admin/telegram")
      .then((payload) => { setStatus(payload); setStatusError(""); })
      .catch((error: unknown) => setStatusError(error instanceof Error ? error.message : "Telegram недоступен"));
  }, []);

  const loadLeads = useCallback((nextFilter: LeadStatus | "") => {
    return getJson<{ leads: LeadRecord[]; stats: Stats }>(`/api/admin/leads?limit=50${nextFilter ? `&status=${nextFilter}` : ""}`)
      .then((payload) => { setLeads(payload.leads); setStats(payload.stats); })
      .catch((error: unknown) => setNotice({ tone: "error", text: error instanceof Error ? error.message : "Заявки недоступны" }));
  }, []);

  useEffect(() => {
    void loadStatus();
  }, [loadStatus]);
  useEffect(() => {
    void loadLeads(filter);
  }, [filter, loadLeads]);

  const act = async (action: "setup" | "test") => {
    setBusy(action);
    try {
      const payload = await getJson<{ message: string }>("/api/admin/telegram", { method: "POST", body: JSON.stringify({ action }) });
      setNotice({ tone: "ok", text: payload.message });
      await loadStatus();
    } catch (error) {
      setNotice({ tone: "error", text: error instanceof Error ? error.message : "Ошибка" });
    } finally {
      setBusy("");
    }
  };

  const changeStatus = async (lead: LeadRecord, next: LeadStatus) => {
    setBusy(lead.id);
    try {
      await getJson("/api/admin/leads", { method: "PATCH", body: JSON.stringify({ leadId: lead.id, status: next, actor: "studio" }) });
      setNotice({ tone: "ok", text: `${lead.id}: ${STATUS_RU[next]}` });
      await loadLeads(filter);
    } catch (error) {
      setNotice({ tone: "error", text: error instanceof Error ? error.message : "Не удалось изменить статус" });
    } finally {
      setBusy("");
    }
  };

  const webhookOk = Boolean(status?.webhook?.matches && !status.webhook.lastError);
  const outboxProblem = Boolean(status?.outbox && (status.outbox.failed || status.outbox.staleProcessing));

  return (
    <div className="ops-studio">
      <header className="ops-head">
        <div>
          <span className="ops-kicker">MALAYA STUDIO / TELEGRAM</span>
          <h1>Заявки и бот</h1>
        </div>
        <nav aria-label="Studio">
          <a href="/studio/content">CMS</a>
          <a href="/studio?engine=puck">Puck</a>
          <a href="/studio">Studio</a>
          <a href="/studio/links">Карта ссылок</a>
          <a href="/" target="_blank" rel="noreferrer">Сайт ↗</a>
          <StudioLogout />
        </nav>
      </header>

      {notice && (
        <div className={"ops-notice ops-notice-" + notice.tone} role={notice.tone === "error" ? "alert" : "status"}>
          {notice.text}
          <button type="button" onClick={() => setNotice(null)} aria-label="Закрыть">×</button>
        </div>
      )}

      <section className="ops-cards" aria-label="Состояние интеграции">
        <article className="ops-card">
          <Bot size={18} />
          <h2>Бот</h2>
          {statusError ? <p className="ops-bad">{statusError}</p> :
            !status ? <p>Проверка…</p> :
            !status.configured ? <p className="ops-bad">Не настроен: задайте TG_KEY и OWNER_ID в окружении.</p> :
            <p className="ops-good">@{status.bot?.username ?? "—"} · {status.bot?.name}</p>}
        </article>
        <article className="ops-card">
          <Link2 size={18} />
          <h2>Webhook</h2>
          {!status?.webhook ? <p>{status ? "—" : "Проверка…"}</p> : (
            <>
              <p className={webhookOk ? "ops-good" : "ops-bad"}>{status.webhook.url ? (status.webhook.matches ? "Подключён к этому сайту" : "Указывает на другой адрес") : "Не подключён"}</p>
              <small>{status.webhook.url ?? status.expectedUrl}</small>
              {status.webhook.lastError && <small className="ops-bad">Последняя ошибка: {status.webhook.lastError} ({when(status.webhook.lastErrorAt ?? undefined)})</small>}
              {status.webhook.pendingUpdates > 0 && <small>В очереди Telegram: {status.webhook.pendingUpdates}</small>}
              {!status.webhookSecretConfigured && <small className="ops-bad">TG_WEBHOOK_SECRET не задан</small>}
            </>
          )}
        </article>
        <article className="ops-card">
          <Inbox size={18} />
          <h2>Очередь уведомлений</h2>
          {!status?.outbox ? <p>{status ? "БД не подключена" : "Проверка…"}</p> : (
            <p className={outboxProblem ? "ops-bad" : "ops-good"}>
              ожидают {status.outbox.pending} · ошибки {status.outbox.failed} · зависли {status.outbox.staleProcessing}
            </p>
          )}
          <small>Повторная отправка — cron /api/cron/telegram-retry</small>
        </article>
        <article className="ops-card">
          <Users size={18} />
          <h2>Операторы</h2>
          <p>{status ? status.operators : "…"}</p>
          <small>Владелец + TG_OPERATORS. Свой ID оператор узнаёт командой /id.</small>
        </article>
      </section>

      <div className="ops-actions">
        <button type="button" onClick={() => void act("setup")} disabled={!!busy || !status?.configured}><Link2 size={15} /> {busy === "setup" ? "Подключаем…" : "Подключить webhook и меню команд"}</button>
        <button type="button" onClick={() => void act("test")} disabled={!!busy || !status?.configured}><Send size={15} /> {busy === "test" ? "Отправляем…" : "Отправить тест владельцу"}</button>
        <button type="button" onClick={() => { void loadStatus(); void loadLeads(filter); }} disabled={!!busy}><RefreshCw size={15} /> Обновить</button>
      </div>

      <section className="ops-leads" aria-labelledby="ops-leads-title">
        <div className="ops-leads-head">
          <h2 id="ops-leads-title">Заявки</h2>
          <div className="ops-filters" role="tablist" aria-label="Фильтр по статусу">
            {FILTERS.map((item) => (
              <button key={item.label} type="button" role="tab" aria-selected={filter === item.value} className={filter === item.value ? "active" : ""} onClick={() => setFilter(item.value)}>
                {item.label}{stats ? <b>{stats[item.stat]}</b> : null}
              </button>
            ))}
          </div>
        </div>
        {leads.length === 0 ? (
          <p className="ops-empty">Заявок нет{filter ? " с этим статусом" : ""}.</p>
        ) : (
          <div className="ops-table" role="table" aria-label="Список заявок">
            <div className="ops-row ops-row-head" role="row">
              <span role="columnheader">Заявка</span><span role="columnheader">Телефон</span><span role="columnheader">Работа</span><span role="columnheader">Оценка</span><span role="columnheader">Статус</span>
            </div>
            {leads.map((lead) => (
              <div key={lead.id} className="ops-row-group">
                <div className="ops-row" role="row">
                  <span role="cell"><button type="button" className="ops-link" onClick={() => setOpen(open === lead.id ? null : lead.id)} aria-expanded={open === lead.id}>{lead.id}</button><small>{when(lead.createdAt)}</small></span>
                  <span role="cell"><a href={`tel:${lead.phone}`}>{lead.phone}</a></span>
                  <span role="cell">{lead.type}<small>{lead.area ? `${lead.area.toLocaleString("ru-RU")} м²` : ""}</small></span>
                  <span role="cell">{typeof lead.estimate?.price === "number" ? `${lead.estimate.price.toLocaleString("ru-RU")} ₸` : "—"}{typeof lead.estimate?.clientPrice === "number" ? <small className="ops-bad">клиент видел {lead.estimate.clientPrice.toLocaleString("ru-RU")} ₸</small> : null}</span>
                  <span role="cell">
                    <label className="visually-hidden" htmlFor={`status-${lead.id}`}>Статус {lead.id}</label>
                    <select id={`status-${lead.id}`} value={lead.status} disabled={busy === lead.id} onChange={(event) => void changeStatus(lead, event.target.value as LeadStatus)}>
                      {Object.entries(STATUS_RU).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                    </select>
                    {lead.assignedTo?.name ? <small>👤 {lead.assignedTo.name}</small> : null}
                  </span>
                </div>
                {open === lead.id && (
                  <div className="ops-details">
                    <p><b>Условия:</b> {lead.complexity?.join(", ") || "—"} · <b>Формат:</b> {lead.output || "—"} · <b>Срок:</b> {lead.urgency || "—"} · <b>Источник:</b> {lead.sourcePage || lead.source}</p>
                    <ol>{(lead.history ?? []).map((entry, index) => <li key={index}>{when(entry.at)} — {entry.action} <small>{entry.by}</small></li>)}</ol>
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </section>
      <p className="ops-footnote">{webhookOk ? <CheckCircle2 size={14} /> : <CircleAlert size={14} />} Telegram принимает webhook только по HTTPS — подключайте на задеплоенном домене (Preview или Production).</p>
    </div>
  );
}
