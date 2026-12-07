import { getVisibleContent } from "@/lib/content-source";
import { toKnowledge } from "@/lib/content-model";
import { KnowledgeSearch } from "@/components/knowledge-search";
import { pageMetadata } from "@/lib/seo";

export const dynamic = "force-dynamic";

export const metadata = pageMetadata({ title: "Справочник геодезии — Малая геодезия", description: "Термины, технологии, форматы и практические материалы.", path: "/knowledge" });

export default async function Knowledge() {
  const knowledge = (await getVisibleContent("knowledge")).map(toKnowledge);
  return (
    <section className="section page-content">
      <div className="page-title">
        <p className="eyebrow">Knowledge Base</p>
        <h1>Справочник геодезии</h1>
        <p>Термины, технологии, форматы и практические материалы.</p>
      </div>
      <KnowledgeSearch items={knowledge} />
    </section>
  );
}
