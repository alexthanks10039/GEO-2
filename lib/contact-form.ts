/**
 * Validation shared by the homepage contact form (client) and POST /api/contact (server),
 * so both give the same messages. Pure: no React, no Node APIs.
 */

export type ContactFormValue = { name: string; phone: string; task: string; sourcePage: string };
export type ContactField = "name" | "phone" | "task" | "consent";
export type ContactValidation =
  | { ok: true; spam: boolean; value: ContactFormValue }
  | { ok: false; code: string; message: string; field?: ContactField };

export const CONTACT_LIMITS = { nameMin: 2, nameMax: 80, taskMin: 5, taskMax: 2000 } as const;

const text = (value: unknown, max: number) => (typeof value === "string" ? value.replace(/\s+/g, " ").trim().slice(0, max) : "");

export function normalizePhone(raw: string): string {
  return raw.replace(/[^+\d]/g, "");
}

export function validateContactForm(input: unknown): ContactValidation {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    return { ok: false, code: "INVALID_REQUEST", message: "Некорректный запрос" };
  }
  const data = input as Record<string, unknown>;
  const name = text(data.name, CONTACT_LIMITS.nameMax);
  const phone = normalizePhone(text(data.phone, 40));
  const task = typeof data.task === "string" ? data.task.trim().slice(0, CONTACT_LIMITS.taskMax) : "";
  const sourcePage = typeof data.sourcePage === "string" && data.sourcePage.startsWith("/") ? data.sourcePage.slice(0, 200) : "/";

  if (name.length < CONTACT_LIMITS.nameMin) return { ok: false, code: "NAME_REQUIRED", message: "Укажите имя", field: "name" };
  if (/[<>{}]|https?:\/\//i.test(name)) return { ok: false, code: "NAME_INVALID", message: "Имя содержит недопустимые символы", field: "name" };
  const digits = phone.replace(/\D/g, "");
  if (!phone) return { ok: false, code: "PHONE_REQUIRED", message: "Укажите номер телефона", field: "phone" };
  if (digits.length < 10 || digits.length > 15) return { ok: false, code: "PHONE_INVALID", message: "Проверьте номер: 10–15 цифр, например +7 701 123 45 67", field: "phone" };
  if (task.length < CONTACT_LIMITS.taskMin) return { ok: false, code: "TASK_REQUIRED", message: "Опишите задачу хотя бы в нескольких словах", field: "task" };
  if (data.consent !== true) return { ok: false, code: "CONSENT_REQUIRED", message: "Нужно согласие на обработку персональных данных", field: "consent" };

  // Honeypot: a field hidden from people; bots tend to fill every input.
  const spam = typeof data.company === "string" && data.company.trim() !== "";
  return { ok: true, spam, value: { name, phone, task, sourcePage } };
}

const FIELD_ORDER: ContactField[] = ["name", "phone", "task", "consent"];

/**
 * All field errors at once (WCAG 3.3.1: people fix everything in one pass instead of
 * discovering errors one by one). Returns fields in on-screen order.
 */
export function collectContactErrors(input: Record<string, unknown>): Array<{ field: ContactField; message: string }> {
  const errors: Array<{ field: ContactField; message: string }> = [];
  const probe = { name: "Имя", phone: "+77010000000", task: "Описание задачи", consent: true } as Record<string, unknown>;
  for (const field of FIELD_ORDER) {
    // Validate one field at a time against otherwise-valid values.
    const result = validateContactForm({ ...probe, [field]: input[field] });
    if (!result.ok && result.field === field) errors.push({ field, message: result.message });
  }
  return errors;
}
