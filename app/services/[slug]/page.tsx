import { notFound } from "next/navigation";
import Link from "next/link";
import { ArrowRight, CheckCircle2 } from "lucide-react";
import { getVisibleBySlug } from "@/lib/content-source";
import { toService } from "@/lib/content-model";
import { JsonLd } from "@/components/json-ld";
import { breadcrumbJsonLd, pageMetadata, serviceJsonLd } from "@/lib/seo";

export const dynamic = "force-dynamic";

type Props = { params: Promise<{ slug: string }> };

export async function generateMetadata({ params }: Props) {
  const { slug } = await params;
  const item = await getVisibleBySlug("service", slug);
  if (!item?.publishedData) return { title: "Услуга не найдена — Малая геодезия" };
  const s = toService(item);
  return pageMetadata({ title: `${s.name} — Малая геодезия`, description: s.short || s.description, path: `/services/${slug}` });
}

export default async function Service({ params }: Props) {
  const { slug } = await params;
  const item = await getVisibleBySlug("service", slug);
  if (!item?.publishedData) notFound();
  const s = toService(item);
  const path = `/services/${slug}`;

  return (
    <article className="section page-content">
      <JsonLd
        data={[
          serviceJsonLd({ name: s.name, description: s.short || s.description, category: s.category }, path),
          breadcrumbJsonLd([{ name: "Главная", path: "/" }, { name: "Услуги", path: "/services" }, { name: s.name, path }]),
        ]}
      />
      <div className="detail-hero">
        <div>
          <p className="eyebrow">{s.category}</p>
          <h1 data-edit-field="name">{s.name}</h1>
          <p className="lead" data-edit-field="description" data-edit-multiline hidden={!s.description}>{s.description}</p>
          <Link className="button button-dark" href={`/calculator?type=${encodeURIComponent(s.name)}`}>Рассчитать задачу <ArrowRight size={18} /></Link>
        </div>
        <div className="detail-stat"><span>Результат</span><strong data-edit-field="deliverable">{s.deliverable}</strong></div>
      </div>
      <div className="detail-grid">
        <section>
          <p className="eyebrow">Когда нужна</p>
          <h2 data-edit-field="when" data-edit-multiline hidden={!s.when}>{s.when}</h2>
          <div className="check-list">
            {s.features.map((x) => <div key={x}><CheckCircle2 size={18} /><span>{x}</span></div>)}
          </div>
        </section>
        <aside className="info-card">
          <p className="eyebrow">Технологии</p>
          <div className="tag-row">{s.technologies.map((x) => <span className="tag" key={x}>{x}</span>)}</div>
          <div className="divider" />
          <p className="eyebrow">Форматы</p>
          <p>{s.formats.join(" · ") || "Уточняются под задачу"}</p>
        </aside>
      </div>
      {s.process.length > 0 && (
        <div>
          <p className="eyebrow">Процесс</p>
          <div className="process-list">
            {s.process.map((x, i) => <div className="process-step" key={x}><span>{String(i + 1).padStart(2, "0")}</span><strong>{x}</strong></div>)}
          </div>
        </div>
      )}
    </article>
  );
}
