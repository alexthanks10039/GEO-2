"use client";

import "@/components/contact-form.css";
import { useId, useRef, useState, type FormEvent, type ReactNode } from "react";
import { ArrowRight, CheckCircle2, Clock, Loader2, RotateCcw, TriangleAlert, type LucideIcon } from "lucide-react";
import { CONTACT_LIMITS, collectContactErrors, validateContactForm, type ContactField } from "@/lib/contact-form";
import { leadDelivery, type LeadDelivery } from "@/lib/lead-delivery";

// Same three outcomes as the calculator (UX-5): never claim a delivery the API did not confirm.
// This form is the fallback the calculator points to, so it must not hide a lost request either.
const SENT_COPY: Record<LeadDelivery, { title: string; text: string; icon: LucideIcon }> = {
  delivered: { title: "Спасибо! Заявка отправлена", text: "Мы свяжемся с вами по указанному номеру.", icon: CheckCircle2 },
  saved: { title: "Заявка сохранена", text: "Специалист увидит её и перезвонит по указанному номеру.", icon: Clock },
  unconfirmed: {
    title: "Заявка не подтверждена",
    text: "Сервер принял заявку, но не подтвердил, что она сохранена и дошла до специалиста. Отправьте её ещё раз немного позже.",
    icon: TriangleAlert,
  },
};

export type ContactFormProps = {
  /** React nodes, not only strings: the Puck canvas wraps inline-editable text. */
  eyebrow?: ReactNode;
  title?: ReactNode;
  lead?: ReactNode;
};

type Errors = Partial<Record<ContactField, string>>;

function newKey() {
  return typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
    ? crypto.randomUUID()
    : `contact-${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

export function ContactForm({
  eyebrow = "Обратная связь",
  title = "Опишите задачу — перезвоним",
  lead = "Оставьте имя и телефон. Специалист уточнит объект и предложит метод съёмки и сроки.",
}: ContactFormProps) {
  const id = useId();
  const formRef = useRef<HTMLFormElement>(null);
  const [errors, setErrors] = useState<Errors>({});
  const [serverError, setServerError] = useState("");
  const [status, setStatus] = useState<"idle" | "sending" | "sent">("idle");
  const [leadId, setLeadId] = useState<string | null>(null);
  const [delivery, setDelivery] = useState<LeadDelivery>("unconfirmed");
  const keyRef = useRef<string | null>(null);

  const fieldId = (name: string) => `${id}-${name}`;
  const errorId = (name: ContactField) => `${id}-${name}-error`;

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (status === "sending") return;
    const form = event.currentTarget;
    const data = new FormData(form);
    const payload = {
      name: String(data.get("name") ?? ""),
      phone: String(data.get("phone") ?? ""),
      task: String(data.get("task") ?? ""),
      consent: data.get("consent") === "on",
      company: String(data.get("company") ?? ""),
      sourcePage: window.location.pathname,
    };

    setServerError("");
    const fieldErrors = collectContactErrors(payload);
    if (fieldErrors.length) {
      setErrors(Object.fromEntries(fieldErrors.map((error) => [error.field, error.message])));
      form.querySelector<HTMLElement>(`[name="${fieldErrors[0].field}"]`)?.focus();
      return;
    }
    const check = validateContactForm(payload);
    if (!check.ok) {
      setServerError(check.message);
      return;
    }
    setErrors({});
    setStatus("sending");
    keyRef.current ??= newKey();
    try {
      const response = await fetch("/api/contact", {
        method: "POST",
        headers: { "Content-Type": "application/json", "Idempotency-Key": keyRef.current },
        body: JSON.stringify(payload),
      });
      const body = (await response.json().catch(() => ({}))) as { ok?: boolean; message?: string; field?: ContactField; leadId?: string | null; persisted?: unknown; telegram?: unknown };
      if (!response.ok || !body.ok) {
        if (body.field) {
          setErrors({ [body.field]: body.message ?? "Проверьте поле" });
          form.querySelector<HTMLElement>(`[name="${body.field}"]`)?.focus();
        } else {
          setServerError(body.message || "Не удалось отправить. Попробуйте ещё раз.");
        }
        setStatus("idle");
        return;
      }
      setLeadId(body.leadId ?? null);
      setDelivery(leadDelivery(body));
      setStatus("sent");
      keyRef.current = null;
      form.reset();
    } catch {
      setServerError("Нет связи с сервером. Проверьте интернет и отправьте ещё раз — повторная отправка не создаст дубль.");
      setStatus("idle");
    }
  }

  const sent = SENT_COPY[delivery];
  const SentIcon = sent.icon;

  const clearError = (field: ContactField) => {
    if (errors[field]) setErrors((current) => ({ ...current, [field]: undefined }));
  };

  return (
    <section className="section contact-section" aria-labelledby={`${id}-title`} id="contact">
      <div className="contact-copy">
        <p className="eyebrow">{eyebrow}</p>
        <h2 id={`${id}-title`}>{title}</h2>
        <p>{lead}</p>
        <ul className="contact-points">
          <li>Перезвоним в рабочее время</li>
          <li>Подберём метод под задачу и бюджет</li>
          <li>Данные используем только для связи по заявке</li>
        </ul>
      </div>

      <div className="contact-card">
        {status === "sent" ? (
          <div className={`contact-success is-${delivery}`} role="status">
            <SentIcon size={34} aria-hidden="true" />
            <h3>{sent.title}</h3>
            <p>{sent.text}{leadId ? <> Номер обращения: <b>{leadId}</b>.</> : null}</p>
            <button type="button" className="button button-ghost" onClick={() => { setStatus("idle"); setLeadId(null); }}>
              <RotateCcw size={16} /> Отправить ещё
            </button>
          </div>
        ) : (
          <form ref={formRef} className="contact-form" onSubmit={submit} noValidate aria-describedby={`${id}-required`}>
            <p className="contact-required" id={`${id}-required`}>Все поля обязательны для заполнения.</p>
            <div className="contact-field">
              <label htmlFor={fieldId("name")}>Имя</label>
              <input
                id={fieldId("name")} name="name" type="text" autoComplete="name" maxLength={CONTACT_LIMITS.nameMax}
                required aria-invalid={errors.name ? true : undefined} aria-describedby={errors.name ? errorId("name") : undefined}
                onInput={() => clearError("name")} placeholder="Как к вам обращаться"
              />
              {errors.name && <span className="contact-error" id={errorId("name")}>{errors.name}</span>}
            </div>

            <div className="contact-field">
              <label htmlFor={fieldId("phone")}>Телефон</label>
              <input
                id={fieldId("phone")} name="phone" type="tel" inputMode="tel" autoComplete="tel" maxLength={24}
                required aria-invalid={errors.phone ? true : undefined} aria-describedby={errors.phone ? errorId("phone") : undefined}
                onInput={() => clearError("phone")} placeholder="+7 7XX XXX XX XX"
              />
              {errors.phone && <span className="contact-error" id={errorId("phone")}>{errors.phone}</span>}
            </div>

            <div className="contact-field contact-field-wide">
              <label htmlFor={fieldId("task")}>Задача</label>
              <textarea
                id={fieldId("task")} name="task" rows={4} maxLength={CONTACT_LIMITS.taskMax}
                required aria-invalid={errors.task ? true : undefined} aria-describedby={errors.task ? errorId("task") : undefined}
                onInput={() => clearError("task")} placeholder="Например: топосъёмка участка 12 соток под ИЖС в Алматы"
              />
              {errors.task && <span className="contact-error" id={errorId("task")}>{errors.task}</span>}
            </div>

            {/* Honeypot for bots: hidden from people and assistive technology. */}
            <div className="contact-hp" aria-hidden="true">
              <label htmlFor={fieldId("company")}>Компания</label>
              <input id={fieldId("company")} name="company" type="text" tabIndex={-1} autoComplete="off" />
            </div>

            <div className="contact-field contact-field-wide">
              <label className="contact-consent" htmlFor={fieldId("consent")}>
                <input
                  id={fieldId("consent")} name="consent" type="checkbox" required
                  aria-invalid={errors.consent ? true : undefined} aria-describedby={errors.consent ? errorId("consent") : undefined}
                  onChange={() => clearError("consent")}
                />
                <span>Я согласен(-на) на сбор и обработку персональных данных (имя, телефон, описание задачи) для связи со мной по этому обращению.</span>
              </label>
              {errors.consent && <span className="contact-error" id={errorId("consent")}>{errors.consent}</span>}
            </div>

            {serverError && <div className="contact-server-error" role="alert">{serverError}</div>}

            <button type="submit" className="button button-dark contact-submit" disabled={status === "sending"}>
              {status === "sending" ? <><Loader2 size={18} className="spin" /> Отправляем…</> : <>Отправить <ArrowRight size={18} /></>}
            </button>
          </form>
        )}
      </div>
    </section>
  );
}
