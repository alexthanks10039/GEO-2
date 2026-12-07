import type { Metadata } from "next";
import Link from "next/link";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import "@/components/studio/telegram-studio.css";
import "@/components/studio/link-map.css";
import { StudioLogout } from "@/components/studio/studio-logout";
import { isAdminAuthenticated } from "@/lib/admin-auth";
import { getPublishedContent } from "@/lib/cms";
import { toCase, toKnowledge, toService } from "@/lib/content-model";
import { buildLinkMap } from "@/lib/link-map";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Карта ссылок — Malaya Studio",
  robots: { index: false, follow: false },
};

function pageTitle(data: Record<string, unknown> | null, slug: string): string {
  const root = data?.root;
  const props = root && typeof root === "object" && "props" in root ? root.props : null;
  const title = props && typeof props === "object" && "title" in props ? props.title : null;
  return typeof title === "string" && title.trim() ? title.trim() : `/${slug}`;
}

/** Every address of the project in one list (lib/link-map.ts). */
export default async function StudioLinksPage() {
  if (!(await isAdminAuthenticated())) redirect("/studio/login");
  const [services, cases, knowledge, pages] = await Promise.all(
    (["service", "case", "knowledge", "page"] as const).map((type) => getPublishedContent(type).catch(() => [])),
  );
  const sections = buildLinkMap({
    services: services.map(toService).map((item) => ({ slug: item.slug, title: item.name })),
    cases: cases.map(toCase).map((item) => ({ slug: item.slug, title: item.title })),
    knowledge: knowledge.map(toKnowledge).map((item) => ({ slug: item.slug, title: item.title })),
    pages: pages.filter((item) => item.publishedSlug).map((item) => ({ slug: item.publishedSlug ?? item.slug, title: pageTitle(item.publishedData, item.publishedSlug ?? item.slug) })),
  });
  // Full addresses on the host this page is opened on (localhost:3200, a preview, the real domain).
  const head = await headers();
  const host = head.get("x-forwarded-host") ?? head.get("host") ?? "localhost:3000";
  const proto = head.get("x-forwarded-proto") ?? (host.startsWith("localhost") || host.startsWith("127.") ? "http" : "https");
  const origin = `${proto}://${host}`;
  const total = sections.reduce((sum, section) => sum + section.links.length, 0);

  return (
    <div className="ops-studio link-map">
      <header className="ops-head">
        <div>
          <span className="ops-kicker">MALAYA STUDIO</span>
          <h1>Карта ссылок</h1>
          <p className="link-map-lead">Все адреса проекта: {total}, на {origin}. Ссылки открываются в новой вкладке.</p>
        </div>
        <nav aria-label="Studio">
          <a href="/studio/content">CMS</a>
          <a href="/studio?engine=puck">Puck</a>
          <a href="/studio">Studio</a>
          <a href="/" target="_blank" rel="noreferrer">Сайт ↗</a>
          <StudioLogout />
        </nav>
      </header>
      <nav className="link-map-toc" aria-label="Разделы карты">
        {sections.map((section) => (
          <a key={section.id} href={`#${section.id}`}>{section.title} <b>{section.links.length}</b></a>
        ))}
      </nav>
      {sections.map((section) => (
        <section key={section.id} id={section.id} className="link-map-section" aria-labelledby={`${section.id}-title`}>
          <h2 id={`${section.id}-title`}>{section.title}</h2>
          {section.note && <p className="link-map-note">{section.note}</p>}
          {section.links.length > 0 && (
            <ul>
              {section.links.map((link) => (
                <li key={link.href}>
                  <a href={origin + link.href} target="_blank" rel="noreferrer">
                    <span>{link.title}</span>
                    <code>{origin + link.href}</code>
                  </a>
                  {link.note && <small>{link.note}</small>}
                  {link.edit && <Link className="link-map-edit" href={link.edit}>Редактировать</Link>}
                </li>
              ))}
            </ul>
          )}
        </section>
      ))}
    </div>
  );
}
