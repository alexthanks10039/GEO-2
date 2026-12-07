import type { Metadata } from "next";
import { ContactForm } from "@/components/contact-form";
import { PuckSitePage, publishedPuckPage, puckPageMetadata } from "@/components/puck-site-page";

// The page can be rebuilt in Puck (debug list 10): the published Puck version wins, else the version below.
export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  return puckPageMetadata(await publishedPuckPage("contacts"), "/contacts", {
    title: "Контакты — Малая геодезия",
    description: "Геодезические работы в Алматы и по Казахстану: опишите объект и задачу, оставьте телефон — перезвоним и рассчитаем.",
  });
}

export default async function Contacts() {
  const puck = await publishedPuckPage("contacts");
  if (puck) return <PuckSitePage data={puck} />;
  return (
    <>
      <section className="section page-content">
        <div className="page-title">
          <p className="eyebrow">Contact</p>
          <h1>Контакты</h1>
          <p>Для первой оценки достаточно описать объект и задачу. Подробности уточним после заявки.</p>
        </div>
        <div className="detail-grid">
          <div>
            <div className="info-card">
              <p className="eyebrow">География</p>
              <h2>Алматы и проекты по Казахстану</h2>
              <p>Регион работы и выезд определяются на этапе расчёта.</p>
            </div>
          </div>
          <div className="info-card">
            <p className="eyebrow">Расчёт</p>
            <p>Знаете параметры объекта? Калькулятор сразу покажет ориентир по стоимости и сроку.</p>
            <a className="button button-dark" href="/calculator">Открыть калькулятор</a>
          </div>
        </div>
      </section>
      {/* Alternative channel for visitors without exact parameters, and the fallback the
          calculator success screen points to when a lead is not confirmed (UX-5). */}
      <ContactForm
        eyebrow="Обратный звонок"
        title="Не знаете параметры? Перезвоним"
        lead="Оставьте имя и телефон. Если вы уже отправили заявку из калькулятора, укажите её номер в описании задачи."
      />
    </>
  );
}
