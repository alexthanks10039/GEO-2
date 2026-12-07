import { execFileSync } from "node:child_process";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { TELEGRAM_UPDATE_MAX_ATTEMPTS, claimTelegramUpdate, completeTelegramUpdate, failTelegramUpdate, getDb, query } from "@/lib/db";
import { createLeadRecord, getLeadById, reassignLead, searchLeads, updateLeadStatus } from "@/lib/telegram-leads";
import {
  claimNextTelegramNotification,
  enqueueLeadNotification,
  getOutboxBacklog,
  markTelegramNotificationFailed,
} from "@/lib/telegram-outbox";
import { checkRateLimit, pruneRateLimits } from "@/lib/rate-limit";
import {
  createContent,
  getPublishedBySlug,
  getPublishedContent,
  listContentVersions,
  publishContent,
  reorderContent,
  rollbackContent,
  unpublishContent,
  updateContent,
} from "@/lib/cms";
import { POST as postLead } from "@/app/api/leads/route";
import { GET as health } from "@/app/api/health/route";

const root = path.resolve(__dirname, "../..");

function migrate() {
  return execFileSync(process.execPath, ["scripts/db-migrate.mjs"], {
    cwd: root,
    env: { ...process.env, DATABASE_URL: process.env.TEST_DATABASE_URL, DATABASE_SSL: "false" },
    encoding: "utf8",
  });
}

beforeAll(async () => {
  // Fresh schema for every run: this database is disposable by contract (TEST_DATABASE_URL).
  await query("DROP SCHEMA public CASCADE; CREATE SCHEMA public;");
  migrate();
});

afterAll(async () => {
  await getDb().end();
  globalThis.__malayaDbPool = undefined;
});

describe("migrations", () => {
  it("apply all files and are idempotent on re-run", async () => {
    const second = migrate();
    expect(second).toContain("up to date");
    const applied = await query<{ id: string }>("SELECT id FROM cms_migrations ORDER BY id");
    expect(applied.rows.map((row) => row.id)).toEqual([
      "0001_cms.sql", "0002_puck_pages.sql", "0003_cms_versions.sql", "0004_geo_leads.sql",
      "0005_telegram_updates.sql", "0006_lead_idempotency.sql", "0007_telegram_outbox.sql", "0008_api_rate_limits.sql",
      "0009_telegram_update_attempts.sql", "0010_lead_contact_form.sql", "0011_calculator_settings.sql",
      "0012_content_order.sql",
    ]);
  });

  it("are reported healthy by /api/health", async () => {
    const response = await health();
    const body = await response.json();
    expect(response.status).toBe(200);
    expect(body.checks.migrations).toMatchObject({ ok: true, missing: [] });
    expect(body.checks.telegramOutbox).toEqual({ pending: 0, failed: 0, staleProcessing: 0 });
  });
});

describe("leads (PostgreSQL)", () => {
  const base = { phone: "+77010000000", type: "Топографическая съёмка", createdAt: new Date().toISOString() };

  // Regression P0-2: the same id used to overwrite the earlier lead via ON CONFLICT DO UPDATE.
  it("never overwrites an existing lead on id collision", async () => {
    const first = await createLeadRecord({ ...base, id: "GEO-261117-AAAAAA", phone: "+77011111111" });
    const second = await createLeadRecord({ ...base, id: "GEO-261117-AAAAAA", phone: "+77012222222" });
    expect(second.id).not.toBe(first.id);
    expect((await getLeadById(first.id))?.phone).toBe("+77011111111");
    expect((await getLeadById(second.id))?.phone).toBe("+77012222222");
  });

  it("deduplicates by Idempotency-Key, including concurrent requests", async () => {
    const key = "idem-" + Date.now();
    const results = await Promise.all([1, 2, 3].map(() => createLeadRecord({ ...base, idempotencyKey: key })));
    expect(new Set(results.map((lead) => lead.id)).size).toBe(1);
    const count = await query<{ n: string }>("SELECT count(*)::text n FROM geo_leads WHERE idempotency_key=$1", [key]);
    expect(count.rows[0].n).toBe("1");
  });

  // Regression P1: history was rebuilt in JS, concurrent operator actions lost entries.
  it("keeps every history entry under concurrent updates", async () => {
    const lead = await createLeadRecord(base);
    await Promise.all([
      updateLeadStatus({ leadId: lead.id, status: "in_work", by: "telegram:1" }),
      reassignLead({ leadId: lead.id, employeeId: "2", employeeName: "Б", by: "telegram:2" }),
      updateLeadStatus({ leadId: lead.id, status: "done", by: "telegram:3" }),
    ]);
    const stored = await getLeadById(lead.id);
    expect(stored?.history).toHaveLength(4);
    const audit = await query<{ n: string }>("SELECT count(*)::text n FROM cms_audit_log WHERE entity_type='lead' AND entity_id=$1", [lead.id]);
    expect(audit.rows[0].n).toBe("3");
  });

  it("persists a lead through the public API with a server-side price", async () => {
    const response = await postLead(new Request("http://localhost/api/leads", {
      method: "POST",
      headers: { "content-type": "application/json", "x-forwarded-for": "198.51.100.1", "idempotency-key": "api-" + Date.now() },
      body: JSON.stringify({ phone: "+7 701 000 00 01", type: "Топографическая съёмка", area: 1000, complexity: [], output: "DWG", urgency: "Обычный срок", estimate: { price: 5 } }),
    }));
    const body = await response.json();
    expect(body).toMatchObject({ ok: true, persisted: true });
    const row = await query<{ estimate: { price: number; clientPrice: number } }>("SELECT estimate FROM geo_leads WHERE id=$1", [body.leadId]);
    expect(row.rows[0].estimate).toMatchObject({ price: 120000, clientPrice: 5 });
  });
});

describe("telegram outbox", () => {
  it("reclaims notifications stuck in processing after a crash", async () => {
    const lead = await createLeadRecord({ phone: "+77013333333", type: "x", createdAt: new Date().toISOString() });
    const queued = await enqueueLeadNotification(lead.id);
    expect(queued?.status).toBe("pending");
    const claimed = await claimNextTelegramNotification();
    expect(claimed?.id).toBe(queued?.id);
    // Simulate a function that died mid-send 15 minutes ago (trigger is bypassed for the backdate).
    await query("ALTER TABLE telegram_notifications DISABLE TRIGGER telegram_notifications_updated_at");
    await query("UPDATE telegram_notifications SET updated_at = now() - interval '15 minutes' WHERE id=$1", [claimed!.id]);
    await query("ALTER TABLE telegram_notifications ENABLE TRIGGER telegram_notifications_updated_at");
    expect((await getOutboxBacklog())?.staleProcessing).toBe(1);
    const reclaimed = await claimNextTelegramNotification();
    expect(reclaimed?.id).toBe(claimed?.id);
    expect(reclaimed?.attempts).toBe(2);
  });

  it("backs off failed notifications", async () => {
    const lead = await createLeadRecord({ phone: "+77014444444", type: "x", createdAt: new Date().toISOString() });
    const queued = await enqueueLeadNotification(lead.id);
    const claimed = await claimNextTelegramNotification();
    expect(claimed?.leadId).toBe(lead.id);
    await markTelegramNotificationFailed(queued!.id, new Error("boom"), claimed!.attempts);
    // next_attempt_at is in the future, so it is not claimable right now.
    expect(await claimNextTelegramNotification()).toBeNull();
  });
});

describe("rate limits", () => {
  it("are shared through the database and pruned", async () => {
    const key = "test:" + Date.now();
    // Pin the clock mid-window so the fixed 60 s window cannot roll over during the test.
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-11-17T10:00:30.000Z"));
    try {
      for (let i = 0; i < 3; i += 1) await checkRateLimit(key, 3, 60);
      expect((await checkRateLimit(key, 3, 60)).allowed).toBe(false);
    } finally {
      vi.useRealTimers();
    }
    await query("INSERT INTO api_rate_limits(bucket_key, window_start, request_count) VALUES('old', now() - interval '3 days', 1)");
    expect(await pruneRateLimits(24)).toBeGreaterThanOrEqual(1);
  });
});

describe("CMS", () => {
  it("runs the draft → publish → change → rollback → unpublish lifecycle", async () => {
    const created = await createContent("service", "geodeziya-test", { name: "Тест", title: "Тест", features: ["A"] });
    expect(created.status).toBe("draft");
    expect(await getPublishedBySlug("service", "geodeziya-test")).toBeNull();

    const published = await publishContent(created.id, "service", created.version);
    expect(published.status).toBe("published");
    expect((await getPublishedBySlug("service", "geodeziya-test"))?.publishedData).toMatchObject({ name: "Тест" });

    const changed = await updateContent(created.id, "service", undefined, { name: "Тест 2", title: "Тест 2" }, published.version);
    expect(changed.status).toBe("changes");
    // Public view keeps the published payload until the next publish.
    expect((await getPublishedBySlug("service", "geodeziya-test"))?.publishedData).toMatchObject({ name: "Тест" });

    await expect(updateContent(created.id, "service", undefined, { title: "stale" }, published.version)).rejects.toThrow(/Version conflict/);

    const rolled = await rollbackContent(created.id, "service", created.version, changed.version);
    expect(rolled.data).toMatchObject({ name: "Тест" });
    expect((await listContentVersions(created.id, "service")).length).toBeGreaterThanOrEqual(4);

    await unpublishContent(created.id, "service");
    expect(await getPublishedBySlug("service", "geodeziya-test")).toBeNull();
  });

  it("does not resurrect seed content when CMS_FALLBACK_TO_SEED=false", async () => {
    expect(await getPublishedContent("partner")).toEqual([]);
  });

  it("rejects duplicate URLs", async () => {
    await createContent("case", "dup-case", { title: "A" });
    await expect(createContent("case", "dup-case", { title: "B" })).rejects.toThrow(/URL already exists/);
  });

  it("keeps the editor's site order: saving a record no longer moves it to the top (0012)", async () => {
    const first = await createContent("knowledge", "order-a", { title: "A" });
    const second = await createContent("knowledge", "order-b", { title: "B" });
    await publishContent(first.id, "knowledge");
    await publishContent(second.id, "knowledge");
    await reorderContent("knowledge", [first.id, second.id]);
    await updateContent(second.id, "knowledge", "order-b", { title: "B2" });
    await publishContent(second.id, "knowledge");
    expect((await getPublishedContent("knowledge")).map((item) => item.slug).slice(0, 2)).toEqual(["order-a", "order-b"]);
    await expect(reorderContent("knowledge", ["missing-id"])).rejects.toThrow(/not found/);
    const audit = await query<{ action: string }>("SELECT action FROM cms_audit_log WHERE entity_type='knowledge' AND entity_id='order' ORDER BY created_at DESC LIMIT 1");
    expect(audit.rows[0]?.action).toBe("reorder");
  });
});

describe("telegram updates (webhook dedup + retries)", () => {
  it("processes a new update once and ignores duplicates after success", async () => {
    expect(await claimTelegramUpdate(9001)).toBe(true);
    await completeTelegramUpdate(9001);
    expect(await claimTelegramUpdate(9001)).toBe(false);
  });

  it("does not re-run an update that is still in flight", async () => {
    expect(await claimTelegramUpdate(9002)).toBe(true);
    expect(await claimTelegramUpdate(9002)).toBe(false);
  });

  // Regression TG-2: a failed update used to be answered with `duplicate` forever and the operator's action was lost.
  it("re-claims a failed update on Telegram's retry, up to the attempt limit", async () => {
    expect(await claimTelegramUpdate(9003)).toBe(true);
    for (let attempt = 2; attempt <= TELEGRAM_UPDATE_MAX_ATTEMPTS; attempt += 1) {
      await failTelegramUpdate(9003, new Error("boom " + attempt));
      expect(await claimTelegramUpdate(9003)).toBe(true);
    }
    await failTelegramUpdate(9003, new Error("final"));
    expect(await claimTelegramUpdate(9003)).toBe(false);
    const row = await query<{ attempts: number; last_error: string }>("SELECT attempts, last_error FROM telegram_updates WHERE update_id=9003");
    expect(row.rows[0]).toMatchObject({ attempts: TELEGRAM_UPDATE_MAX_ATTEMPTS, last_error: "final" });
  });
});

describe("lead search (bot /find)", () => {
  it("finds leads by phone digits and by id fragment", async () => {
    const lead = await createLeadRecord({ phone: "+77015554433", type: "Поиск", createdAt: new Date().toISOString() });
    expect((await searchLeads("555 44 33")).map((item) => item.id)).toContain(lead.id);
    expect((await searchLeads(lead.id.slice(-6).toLowerCase())).map((item) => item.id)).toContain(lead.id);
    expect(await searchLeads("12")).not.toContainEqual(expect.objectContaining({ id: lead.id }));
  });
});

describe("contact form leads (migration 0010)", () => {
  it("stores name, task and consent time; calculator leads default to kind=calculator", async () => {
    const consentAt = new Date().toISOString();
    const contact = await createLeadRecord({ kind: "contact", name: "Айгерим", phone: "+77011234567", message: "Топосъёмка 12 соток", consentAt, type: "Обратная связь", createdAt: consentAt });
    const row = await query<{ kind: string; name: string; message: string; consent_at: Date }>("SELECT kind, name, message, consent_at FROM geo_leads WHERE id=$1", [contact.id]);
    expect(row.rows[0]).toMatchObject({ kind: "contact", name: "Айгерим", message: "Топосъёмка 12 соток" });
    expect(new Date(row.rows[0].consent_at).toISOString()).toBe(consentAt);
    const calc = await createLeadRecord({ phone: "+77010000001", type: "Топографическая съёмка", createdAt: consentAt });
    expect((await getLeadById(calc.id))?.kind).toBe("calculator");
    expect((await searchLeads("айгерим")).map((lead) => lead.id)).toContain(contact.id);
  });

  it("rejects unknown lead kinds at the database level", async () => {
    await expect(query("INSERT INTO geo_leads(id, phone, type, kind) VALUES('GEO-X', '1', 't', 'spam')")).rejects.toThrow(/geo_leads_kind_check/);
  });
});
