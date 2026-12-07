import { notFound } from "next/navigation";
import { getVisibleBySlug } from "@/lib/content-source";
import { toKnowledge } from "@/lib/content-model";
import { JsonLd } from "@/components/json-ld";
import { breadcrumbJsonLd, pageMetadata } from "@/lib/seo";

export const dynamic = "force-dynamic";

type Props = { params: Promise<{ slug: string }> };

export async function generateMetadata({ params }: Props) {
  const { slug } = await params;
  const item = await getVisibleBySlug("knowledge", slug);
  if (!item?.publishedData) return { title: "Статья не найдена — Малая геодезия" };
  const i = toKnowledge(item);
  return pageMetadata({ title: `${i.title} — Справочник`, description: i.summary || undefined, path: `/knowledge/${slug}`, type: "article" });
}

export default async function KnowledgeDetail({ params }: Props) {
  const { slug } = await params;
  const item = await getVisibleBySlug("knowledge", slug);
  if (!item?.publishedData) notFound();
  const i = toKnowledge(item);

  return (
    <article className="section page-content">
      <JsonLd data={breadcrumbJsonLd([{ name: "Главная", path: "/" }, { name: "Справочник", path: "/knowledge" }, { name: i.title, path: `/knowledge/${slug}` }])} />
      <p className="eyebrow">{i.type}</p>
      <h1 data-edit-field="title">{i.title}</h1>
      <p className="lead" data-edit-field="summary" data-edit-multiline hidden={!i.summary}>{i.summary}</p>
      <div className="article-body">
        <p data-edit-field="body" data-edit-multiline hidden={!i.body}>{i.body}</p>
        {i.related.length > 0 && (
          <>
            <h2>Связанные понятия</h2>
            <div className="tag-row">{i.related.map((x) => <span className="tag" key={x}>{x}</span>)}</div>
          </>
        )}
      </div>
    </article>
  );
}
