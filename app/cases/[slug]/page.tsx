import { notFound } from "next/navigation";
import Link from "next/link";
import { ArrowLeft, ArrowRight, Check, Clock3, MapPinned, Ruler, ScanLine } from "lucide-react";
import { getVisibleBySlug, getVisibleContent } from "@/lib/content-source";
import { toCase } from "@/lib/content-model";
import { CaseMediaCarousel } from "@/components/case-media-carousel";
import { JsonLd } from "@/components/json-ld";
import { breadcrumbJsonLd, pageMetadata } from "@/lib/seo";

export const dynamic = "force-dynamic";

type Props = { params: Promise<{ slug: string }> };

export async function generateMetadata({ params }: Props) {
  const { slug } = await params;
  const item = await getVisibleBySlug("case", slug);
  if (!item?.publishedData) return { title: "Кейс не найден — Малая геодезия" };
  const c = toCase(item);
  const image = c.media.find((media) => media.type === "image")?.src;
  return pageMetadata({ title: `${c.title} — Кейсы`, description: c.result || c.task, path: `/cases/${slug}`, image, type: "article" });
}

export default async function CasePage({ params }: Props) {
  const { slug } = await params;
  const [item, all] = await Promise.all([getVisibleBySlug("case", slug), getVisibleContent("case")]);
  if (!item?.publishedData) notFound();
  const c = toCase(item);
  const index = all.findIndex((entry) => entry.id === item.id);
  const nextItem = all.length > 1 ? all[(index + 1) % all.length] : undefined;
  const nextCase = nextItem ? toCase(nextItem) : undefined;

  return (
    <article className="section page-content case-detail">
      <JsonLd data={breadcrumbJsonLd([{ name: "Главная", path: "/" }, { name: "Кейсы", path: "/cases" }, { name: c.title, path: `/cases/${slug}` }])} />
      <Link className="case-back" href="/cases"><ArrowLeft size={15} /> Все кейсы</Link>
      <div className="case-detail-hero">
        <div className="case-detail-copy">
          <p className="eyebrow">{c.category} / case {String(index + 1).padStart(2, "0")}</p>
          <h1 data-edit-field="title">{c.title}</h1>
          <p className="case-detail-result" data-edit-field="result" data-edit-multiline hidden={!c.result}>{c.result}</p>
          <div className="case-detail-tags">
            <span><MapPinned size={14} /> {c.location}</span>
            <span><Ruler size={14} /> {c.area}</span>
            <span><ScanLine size={14} /> {c.technology}</span>
          </div>
        </div>
        <div className="case-detail-stat">
          <span><Clock3 size={14} /> Срок</span>
          <strong data-edit-field="duration">{c.duration}</strong>
          <small>от постановки задачи<br />до выдачи данных</small>
        </div>
      </div>
      <CaseMediaCarousel slug={c.slug} items={c.media} />
      <div className="case-detail-grid">
        <section className="case-story">
          <div className="case-story-block"><p className="eyebrow">01 / Задача</p><h2 data-edit-field="task" data-edit-multiline>{c.task}</h2></div>
          <div className="case-story-block">
            <p className="eyebrow">02 / Метод</p>
            <h2>{c.technology}</h2>
            <p>Съёмка строится вокруг требуемой точности, площади и формата результата. Полевой этап, контроль привязки и камеральная обработка собираются в один рабочий контур.</p>
          </div>
          <div className="case-story-block"><p className="eyebrow">03 / Результат</p><h2>{c.result}</h2></div>
        </section>
        <aside className="case-result-panel">
          <p className="eyebrow">Delivery</p>
          <strong data-edit-field="deliverables">{c.deliverables}</strong>
          <div className="case-result-line"><Check size={15} /> Контроль геометрии</div>
          <div className="case-result-line"><Check size={15} /> Структурированные данные</div>
          <div className="case-result-line"><Check size={15} /> Материалы для следующего этапа</div>
          {/* Previously a <button> with no handler; now leads to the real conversion flow. */}
          <Link className="case-download" href="/calculator"><ArrowRight size={15} /> Обсудить состав выдачи</Link>
        </aside>
      </div>
      {nextCase && (
        <div className="case-next">
          <div><p className="eyebrow">Следующий кейс</p><h2>{nextCase.title}</h2></div>
          <Link className="button button-dark" href={"/cases/" + nextCase.slug}>Открыть кейс <ArrowRight size={17} /></Link>
        </div>
      )}
      <div className="detail-cta">
        <div><h2>Нужна похожая работа?</h2><p>Опишите объект, и система соберёт предварительный расчёт.</p></div>
        <Link className="button button-dark" href="/calculator">Перейти к расчёту <ArrowRight size={18} /></Link>
      </div>
    </article>
  );
}
