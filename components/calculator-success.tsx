import Link from "next/link";
import { CheckCircle2, Clock, PhoneCall, RotateCcw, TriangleAlert, type LucideIcon } from "lucide-react";
import type { CalculatorEstimate } from "@/lib/calculator";
import type { LeadDelivery } from "@/lib/lead-delivery";

// What the visitor is told after submitting, by how far the lead is known to have got (UX-5).
const DELIVERY_COPY: Record<LeadDelivery, { eyebrow: string; lead: string; notice: string; icon: LucideIcon }> = {
  delivered: {
    eyebrow: "Заявка у специалиста",
    lead: "Специалист получил параметры объекта и перезвонит, чтобы уточнить задачу и финальную стоимость.",
    notice: "Уведомление доставлено специалисту.",
    icon: CheckCircle2,
  },
  saved: {
    eyebrow: "Заявка сохранена",
    lead: "Параметры объекта записаны. Специалист свяжется с вами после проверки задачи.",
    notice: "Заявка в базе, уведомление специалисту ещё в очереди. Если вопрос срочный, закажите обратный звонок.",
    icon: Clock,
  },
  unconfirmed: {
    eyebrow: "Заявка отправлена без подтверждения",
    lead: "Сервер принял заявку, но не подтвердил, что она сохранена и дошла до специалиста.",
    notice: "Чтобы расчёт не потерялся, продублируйте заявку через обратный звонок и назовите номер заявки.",
    icon: TriangleAlert,
  },
};

type CalculatorSuccessProps = {
  delivery: LeadDelivery;
  estimate: CalculatorEstimate;
  type: string;
  area: number;
  output: string;
  urgency: string;
  leadId: string;
  onReset: () => void;
};

export function CalculatorSuccess({ delivery, estimate, type, area, output, urgency, leadId, onReset }: CalculatorSuccessProps) {
  const copy = DELIVERY_COPY[delivery];
  const StatusIcon = copy.icon;

  return (
    <div className={`calculator-success calculator-success-rich is-${delivery}`}>
      <div className="success-icon"><StatusIcon size={34} aria-hidden="true" /></div>
      <p className="eyebrow">{copy.eyebrow}</p>
      <h2>Предварительный расчёт готов</h2>
      <p className="success-lead">{copy.lead}</p>

      <div className="success-estimate">
        <div>
          <span>Ориентир по стоимости</span>
          <strong>{estimate.price.toLocaleString("ru-RU")} ₸</strong>
        </div>
        <div>
          <span>Ориентир по сроку</span>
          <strong>{estimate.days} раб. дн.</strong>
        </div>
      </div>

      <div className="success-details">
        <span><b>Работа</b>{type}</span>
        <span><b>Площадь</b>{area.toLocaleString("ru-RU")} м²</span>
        <span><b>Результат</b>{output}</span>
        <span><b>Срок</b>{urgency}</span>
      </div>

      <p className="success-notice" role="status">{copy.notice}</p>

      {leadId && <p className="success-id">Заявка {leadId}</p>}

      <div className="success-actions">
        {delivery !== "delivered" && (
          <Link
            className={delivery === "unconfirmed" ? "button button-dark" : "button button-ghost"}
            href="/contacts#contact"
          >
            <PhoneCall size={16} aria-hidden="true" /> Заказать обратный звонок
          </Link>
        )}
        <button type="button" className="button button-ghost" onClick={onReset}>
          <RotateCcw size={16} aria-hidden="true" /> Новый расчёт
        </button>
      </div>
    </div>
  );
}
