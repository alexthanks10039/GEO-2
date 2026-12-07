import { ServicesArchive } from "@/components/services-archive";
import { getVisibleContent } from "@/lib/content-source";
import { toService } from "@/lib/content-model";
import { pageMetadata } from "@/lib/seo";

// Reads published CMS services on every request so Studio publications appear immediately.
export const dynamic = "force-dynamic";

export const metadata = pageMetadata({ title: "Услуги — Малая геодезия", description: "Каталог геодезических работ под задачу, метод и результат.", path: "/services" });

export default async function Services() {
  const services = (await getVisibleContent("service")).map(toService);
  return (
    <section className="section page-content services-page">
      <ServicesArchive services={services} />
    </section>
  );
}
