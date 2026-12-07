import { isDatabaseConfigured, query } from "@/lib/db";
import { generateLeadId } from "@/lib/lead-id";

export const LEAD_STATUSES = {
  NEW: "new",
  IN_WORK: "in_work",
  REASSIGNED: "reassigned",
  DONE: "done",
  CANCELLED: "cancelled",
} as const;

export type LeadStatus = (typeof LEAD_STATUSES)[keyof typeof LEAD_STATUSES];
export type LeadHistoryEntry = { action: string; at: string; by: string };
export type LeadKind = "calculator" | "contact";

export type LeadRecord = {
  id: string;
  /** "calculator" — 4-step estimate; "contact" — homepage contact form. */
  kind?: LeadKind;
  name?: string;
  message?: string;
  /** ISO time the visitor gave personal-data processing consent (contact form). */
  consentAt?: string | null;
  phone: string;
  type: string;
  area?: number;
  complexity?: string[];
  output?: string;
  urgency?: string;
  estimate?: Record<string, unknown> | null;
  source?: string;
  sourcePage?: string;
  status: LeadStatus;
  assignedTo?: { id: string; name: string } | null;
  history?: LeadHistoryEntry[];
  createdAt: string;
  updatedAt?: string;
  idempotencyKey?: string | null;
};

export type NewLead = Omit<LeadRecord, "id" | "status" | "history"> & { id?: string; status?: LeadStatus };

type LeadRow = {
  id: string;
  kind?: string | null;
  name?: string | null;
  message?: string | null;
  consent_at?: string | Date | null;
  phone: string | null;
  type: string | null;
  area: string | number | null;
  complexity: unknown;
  output: string | null;
  urgency: string | null;
  estimate: unknown;
  source: string | null;
  source_page: string | null;
  status: string | null;
  assigned_to: unknown;
  history: unknown;
  created_at: string | Date | null;
  updated_at: string | Date | null;
  idempotency_key: string | null;
};

// Development fallback only: without DATABASE_URL leads live in instance memory
// and are lost on restart. Production must configure PostgreSQL.
const memory = new Map<string, LeadRecord>();
const statusValues = new Set<string>(Object.values(LEAD_STATUSES));
const MAX_ID_ATTEMPTS = 4;

export function isLeadStatus(value: unknown): value is LeadStatus {
  return typeof value === "string" && statusValues.has(value);
}

function asObject(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : null;
}

function asAssignee(value: unknown): { id: string; name: string } | null {
  const record = asObject(value);
  if (!record || typeof record.id !== "string" || typeof record.name !== "string") return null;
  return { id: record.id, name: record.name };
}

function asHistory(value: unknown): LeadHistoryEntry[] {
  if (!Array.isArray(value)) return [];
  return value
    .map(asObject)
    .filter((entry): entry is Record<string, unknown> => entry !== null)
    .map((entry) => ({ action: String(entry.action ?? ""), at: String(entry.at ?? ""), by: String(entry.by ?? "") }));
}

export function normalizeLeadRow(row: LeadRow): LeadRecord {
  return {
    id: String(row.id),
    kind: row.kind === "contact" ? "contact" : "calculator",
    name: row.name || undefined,
    message: row.message || undefined,
    consentAt: row.consent_at ? new Date(row.consent_at).toISOString() : null,
    phone: String(row.phone || ""),
    type: String(row.type || ""),
    area: row.area == null ? undefined : Number(row.area),
    complexity: Array.isArray(row.complexity) ? row.complexity.filter((item): item is string => typeof item === "string") : [],
    output: row.output || "",
    urgency: row.urgency || "",
    estimate: asObject(row.estimate),
    source: row.source || "website",
    sourcePage: row.source_page || "",
    status: isLeadStatus(row.status) ? row.status : LEAD_STATUSES.NEW,
    assignedTo: asAssignee(row.assigned_to),
    history: asHistory(row.history),
    createdAt: new Date(row.created_at || Date.now()).toISOString(),
    updatedAt: row.updated_at ? new Date(row.updated_at).toISOString() : undefined,
    idempotencyKey: row.idempotency_key || null,
  };
}

function pgCode(error: unknown): string {
  return error && typeof error === "object" && "code" in error ? String((error as { code?: unknown }).code) : "";
}

function fallbackCreate(lead: NewLead): LeadRecord {
  const now = new Date().toISOString();
  if (lead.idempotencyKey) {
    const existing = [...memory.values()].find((item) => item.idempotencyKey === lead.idempotencyKey);
    if (existing) return existing;
  }
  let id = lead.id || generateLeadId();
  while (memory.has(id)) id = generateLeadId();
  const record: LeadRecord = {
    ...lead,
    id,
    status: lead.status || LEAD_STATUSES.NEW,
    history: [{ action: "created", at: now, by: "website" }],
    createdAt: lead.createdAt || now,
  };
  memory.set(record.id, record);
  return record;
}

async function findByIdempotencyKey(key: string): Promise<LeadRecord | null> {
  const existing = await query<LeadRow>("SELECT * FROM geo_leads WHERE idempotency_key=$1 LIMIT 1", [key]);
  return existing.rows[0] ? normalizeLeadRow(existing.rows[0]) : null;
}

/**
 * Inserts a new lead. Never overwrites an existing row: an id collision retries with a
 * fresh id, a repeated Idempotency-Key returns the originally stored lead.
 */
export async function createLeadRecord(lead: NewLead): Promise<LeadRecord> {
  if (!isDatabaseConfigured()) return fallbackCreate(lead);
  if (lead.idempotencyKey) {
    const existing = await findByIdempotencyKey(lead.idempotencyKey);
    if (existing) return existing;
  }

  const createdAt = lead.createdAt || new Date().toISOString();
  const history: LeadHistoryEntry[] = [{ action: "created", at: createdAt, by: "website" }];

  for (let attempt = 0; attempt < MAX_ID_ATTEMPTS; attempt += 1) {
    const id = attempt === 0 && lead.id ? lead.id : generateLeadId();
    try {
      const result = await query<LeadRow>(
        `INSERT INTO geo_leads
          (id,phone,type,area,complexity,output,urgency,estimate,source,source_page,status,history,created_at,idempotency_key,kind,name,message,consent_at)
         VALUES ($1,$2,$3,$4,$5::jsonb,$6,$7,$8::jsonb,$9,$10,$11,$12::jsonb,$13,$14,$15,$16,$17,$18)
         ON CONFLICT (id) DO NOTHING
         RETURNING *`,
        [
          id, lead.phone, lead.type, lead.area ?? null,
          JSON.stringify(lead.complexity || []), lead.output || null, lead.urgency || null,
          JSON.stringify(lead.estimate || null), lead.source || "website", lead.sourcePage || null,
          lead.status || LEAD_STATUSES.NEW, JSON.stringify(history), createdAt, lead.idempotencyKey || null,
          lead.kind || "calculator", lead.name || null, lead.message || null, lead.consentAt || null,
        ],
      );
      if (result.rows[0]) return normalizeLeadRow(result.rows[0]);
      console.warn("[leads.id_collision]", { id, attempt });
    } catch (error) {
      if (pgCode(error) === "23505" && lead.idempotencyKey) {
        const existing = await findByIdempotencyKey(lead.idempotencyKey);
        if (existing) return existing;
      }
      console.error("[leads.db_create_failed]", error);
      throw error;
    }
  }
  throw new Error("Could not allocate a unique lead id");
}

export async function getLeadById(id: string): Promise<LeadRecord | null> {
  if (!isDatabaseConfigured()) return memory.get(id) || null;
  const result = await query<LeadRow>("SELECT * FROM geo_leads WHERE id=$1 LIMIT 1", [id]);
  return result.rows[0] ? normalizeLeadRow(result.rows[0]) : null;
}

export async function listLeads(options: { status?: LeadStatus; limit?: number; offset?: number } = {}) {
  const limit = Math.min(Math.max(options.limit ?? 50, 1), 100);
  const offset = Math.max(options.offset ?? 0, 0);

  if (!isDatabaseConfigured()) {
    let records = [...memory.values()];
    if (options.status) records = records.filter((lead) => lead.status === options.status);
    records.sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
    return records.slice(offset, offset + limit);
  }

  const result = await query<LeadRow>(
    options.status
      ? "SELECT * FROM geo_leads WHERE status=$1 ORDER BY created_at DESC LIMIT $2 OFFSET $3"
      : "SELECT * FROM geo_leads ORDER BY created_at DESC LIMIT $1 OFFSET $2",
    options.status ? [options.status, limit, offset] : [limit, offset],
  );
  return result.rows.map(normalizeLeadRow);
}

/** One page of leads with the exact total, used by the Telegram bot pagination. */
export async function getLeadsPageByStatus(status: LeadStatus, offset: number, pageSize: number) {
  if (!isDatabaseConfigured()) {
    const all = [...memory.values()]
      .filter((lead) => lead.status === status)
      .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
    return { leads: all.slice(offset, offset + pageSize), total: all.length };
  }
  const [page, count] = await Promise.all([
    query<LeadRow>("SELECT * FROM geo_leads WHERE status=$1 ORDER BY created_at DESC LIMIT $2 OFFSET $3", [status, pageSize, offset]),
    query<{ count: string }>("SELECT count(*)::text AS count FROM geo_leads WHERE status=$1", [status]),
  ]);
  return { leads: page.rows.map(normalizeLeadRow), total: Number(count.rows[0]?.count ?? 0) };
}

type LeadStats = { total: number; new: number; inWork: number; done: number; reassigned: number; cancelled: number };

function statsFrom(records: LeadRecord[]): LeadStats {
  return {
    total: records.length,
    new: records.filter((x) => x.status === LEAD_STATUSES.NEW).length,
    inWork: records.filter((x) => x.status === LEAD_STATUSES.IN_WORK).length,
    done: records.filter((x) => x.status === LEAD_STATUSES.DONE).length,
    reassigned: records.filter((x) => x.status === LEAD_STATUSES.REASSIGNED).length,
    cancelled: records.filter((x) => x.status === LEAD_STATUSES.CANCELLED).length,
  };
}

export async function getLeadStats(): Promise<LeadStats> {
  if (!isDatabaseConfigured()) return statsFrom([...memory.values()]);
  const result = await query<{ status: string; count: string }>(
    "SELECT status, count(*)::text AS count FROM geo_leads GROUP BY status",
  );
  const stats: LeadStats = { total: 0, new: 0, inWork: 0, done: 0, reassigned: 0, cancelled: 0 };
  for (const row of result.rows) {
    const count = Number(row.count);
    stats.total += count;
    if (row.status === "new") stats.new = count;
    if (row.status === "in_work") stats.inWork = count;
    if (row.status === "done") stats.done = count;
    if (row.status === "reassigned") stats.reassigned = count;
    if (row.status === "cancelled") stats.cancelled = count;
  }
  return stats;
}

async function auditLeadAction(action: string, leadId: string, beforeData: LeadRecord | null, afterData: LeadRecord | null, by: string) {
  if (!isDatabaseConfigured()) return;
  await query(
    "INSERT INTO cms_audit_log(entity_type,entity_id,action,actor,before_data,after_data,metadata) VALUES($1,$2,$3,$4,$5::jsonb,$6::jsonb,$7::jsonb)",
    [
      "lead",
      leadId,
      action,
      by || "telegram",
      beforeData ? JSON.stringify(beforeData) : null,
      afterData ? JSON.stringify(afterData) : null,
      JSON.stringify({ source: by.startsWith("telegram") ? "telegram" : "studio" }),
    ],
  );
}

// History is appended in SQL (`history || $n`) so concurrent operators never drop entries.
export async function updateLeadStatus({ leadId, status, by }: { leadId: string; status: LeadStatus; by: string }) {
  if (!isLeadStatus(status)) throw new Error("Invalid lead status");
  const current = await getLeadById(leadId);
  if (!current) return null;
  const entry: LeadHistoryEntry = { action: `status:${status}`, at: new Date().toISOString(), by };
  if (!isDatabaseConfigured()) {
    const next = { ...current, status, updatedAt: entry.at, history: [...(current.history || []), entry] };
    memory.set(leadId, next);
    return next;
  }
  const result = await query<LeadRow>(
    "UPDATE geo_leads SET status=$1, history=history || $2::jsonb WHERE id=$3 RETURNING *",
    [status, JSON.stringify([entry]), leadId],
  );
  if (!result.rows[0]) return null;
  const persisted = normalizeLeadRow(result.rows[0]);
  await auditLeadAction("status_change", leadId, current, persisted, by);
  return persisted;
}

export async function reassignLead({ leadId, employeeId, employeeName, by }: { leadId: string; employeeId: string; employeeName: string; by: string }) {
  const current = await getLeadById(leadId);
  if (!current) return null;
  const assignedTo = { id: employeeId, name: employeeName };
  const entry: LeadHistoryEntry = { action: `reassigned:${employeeName}`, at: new Date().toISOString(), by };
  if (!isDatabaseConfigured()) {
    const next = { ...current, status: LEAD_STATUSES.REASSIGNED, assignedTo, updatedAt: entry.at, history: [...(current.history || []), entry] };
    memory.set(leadId, next);
    return next;
  }
  const result = await query<LeadRow>(
    "UPDATE geo_leads SET status=$1, assigned_to=$2::jsonb, history=history || $3::jsonb WHERE id=$4 RETURNING *",
    [LEAD_STATUSES.REASSIGNED, JSON.stringify(assignedTo), JSON.stringify([entry]), leadId],
  );
  if (!result.rows[0]) return null;
  const persisted = normalizeLeadRow(result.rows[0]);
  await auditLeadAction("reassign", leadId, current, persisted, by);
  return persisted;
}

/** Finds leads by id fragment or phone digits (used by the bot's /find). */
export async function searchLeads(rawQuery: string, limit = 10): Promise<LeadRecord[]> {
  const queryText = rawQuery.trim();
  if (!queryText) return [];
  const digits = queryText.replace(/\D/g, "");
  const idPart = queryText.toUpperCase();
  if (!isDatabaseConfigured()) {
    return [...memory.values()]
      .filter((lead) => lead.id.toUpperCase().includes(idPart) || (digits.length >= 4 && lead.phone.replace(/\D/g, "").includes(digits)) || (queryText.length >= 2 && (lead.name ?? "").toLowerCase().includes(queryText.toLowerCase())))
      .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt))
      .slice(0, limit);
  }
  const result = await query<LeadRow>(
    `SELECT * FROM geo_leads
     WHERE upper(id) LIKE '%' || $1 || '%'
        OR ($2 <> '' AND regexp_replace(phone, '[^0-9]', '', 'g') LIKE '%' || $2 || '%')
        OR ($4 <> '' AND lower(coalesce(name, '')) LIKE '%' || $4 || '%')
     ORDER BY created_at DESC LIMIT $3`,
    [idPart.replace(/[%_]/g, ""), digits.length >= 4 ? digits : "", limit, queryText.length >= 2 ? queryText.toLowerCase().replace(/[%_]/g, "") : ""],
  );
  return result.rows.map(normalizeLeadRow);
}
