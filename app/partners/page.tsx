import { getVisibleContent } from "@/lib/content-source";
import { toPartner } from "@/lib/content-model";
import { pageMetadata } from "@/lib/seo";

export const dynamic = "force-dynamic";

export const metadata = pageMetadata({ title: "Партнёры — Малая геодезия", description: "Экосистема оборудования, ПО и специалистов вокруг геодезического проекта.", path: "/partners" });

export default async function Partners() {
  const partners = (await getVisibleContent("partner")).map(toPartner);
  return (
    <section className="section page-content">
      <div className="page-title">
        <p className="eyebrow">Network</p>
        <h1>Партнёры</h1>
        <p>Экосистема оборудования, ПО и специалистов вокруг геодезического проекта.</p>
      </div>
      <div className="service-grid">
        {partners.map((partner, i) => (
          <div className="service-card" key={partner.slug}>
            <span className="eyebrow">{String(i + 1).padStart(2, "0")}</span>
            <h3>{partner.title}</h3>
            <p>{partner.description}</p>
          </div>
        ))}
      </div>
    </section>
  );
}
