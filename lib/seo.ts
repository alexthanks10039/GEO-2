import type { Metadata } from "next";

/**
 * SEO of the public site: the site's address, page metadata with a canonical address and a social preview, and
 * schema.org data. No company phone or street address here: they are not in the project yet — add them to
 * `ORGANIZATION` when the owner gives them, never guess.
 */

export const SITE_NAME = "Малая геодезия";
export const SITE_DESCRIPTION = "Геодезия, 3D и пространственные данные для строительства и проектирования в Алматы и по Казахстану.";
/** The social preview card (public/og.png, 1200 × 630). */
export const OG_IMAGE = { url: "/og.png", width: 1200, height: 630, alt: "Малая геодезия — геодезия, 3D и пространственные данные" };

/**
 * The site's own address, for canonical links, the sitemap and social previews. `SITE_URL` (e.g. https://example.kz)
 * when the owner sets the real domain; else the production address Vercel gives the project
 * (`VERCEL_PROJECT_PRODUCTION_URL`, set by Vercel itself); else this computer.
 */
export function siteUrl(): string {
  const own = process.env.SITE_URL?.trim();
  if (own && /^https?:\/\/[^/\s]+/i.test(own)) return own.replace(/\/+$/, "");
  const vercel = process.env.VERCEL_PROJECT_PRODUCTION_URL?.trim();
  if (vercel) return `https://${vercel.replace(/^https?:\/\//, "").replace(/\/+$/, "")}`;
  return "http://localhost:3000";
}

/** Only the production site is indexed: Vercel previews and local servers say «noindex». */
export function isIndexable(): boolean {
  return process.env.VERCEL_ENV ? process.env.VERCEL_ENV === "production" : process.env.NODE_ENV === "production";
}

type PageSeo = {
  title: string;
  description?: string;
  /** The page's own address, from the site root («/services/topo»). */
  path: string;
  /** A picture of the page for social previews (an absolute URL or a site path); the site card when absent. */
  image?: string;
  type?: "website" | "article";
};

/** Title, description, canonical address and the social preview (Open Graph, Twitter) of a page. */
export function pageMetadata({ title, description = SITE_DESCRIPTION, path, image, type = "website" }: PageSeo): Metadata {
  const images = image ? [{ url: image, alt: title }] : [OG_IMAGE];
  return {
    title,
    description,
    alternates: { canonical: path },
    openGraph: { type, locale: "ru_RU", siteName: SITE_NAME, url: path, title, description, images },
    twitter: { card: "summary_large_image", title, description, images: images.map((item) => item.url) },
  };
}

/** The company, as search engines read it (schema.org). Only what the site states. */
export function organizationJsonLd() {
  const url = siteUrl();
  return {
    "@context": "https://schema.org",
    "@type": "ProfessionalService",
    "@id": `${url}/#organization`,
    name: SITE_NAME,
    url,
    description: SITE_DESCRIPTION,
    image: `${url}${OG_IMAGE.url}`,
    areaServed: [
      { "@type": "City", name: "Алматы" },
      { "@type": "Country", name: "Казахстан" },
    ],
    currenciesAccepted: "KZT",
    knowsAbout: ["топографическая съёмка", "аэрофотосъёмка", "лазерное сканирование", "GNSS", "3D-моделирование"],
  };
}

export function websiteJsonLd() {
  const url = siteUrl();
  return { "@context": "https://schema.org", "@type": "WebSite", "@id": `${url}/#website`, name: SITE_NAME, url, inLanguage: "ru", publisher: { "@id": `${url}/#organization` } };
}

/** A service page: the service, offered by the company in its area. */
export function serviceJsonLd(service: { name: string; description: string; category: string }, path: string) {
  const url = siteUrl();
  return {
    "@context": "https://schema.org",
    "@type": "Service",
    name: service.name,
    description: service.description,
    serviceType: service.category,
    url: `${url}${path}`,
    provider: { "@id": `${url}/#organization` },
    areaServed: { "@type": "Country", name: "Казахстан" },
  };
}

/** «Главная → Раздел → Страница». */
export function breadcrumbJsonLd(items: Array<{ name: string; path: string }>) {
  const url = siteUrl();
  return {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: items.map((item, index) => ({ "@type": "ListItem", position: index + 1, name: item.name, item: `${url}${item.path}` })),
  };
}

/** JSON for a `<script type="application/ld+json">`: «<» escaped, so text from the CMS cannot close the script. */
export function jsonLdText(data: unknown): string {
  return JSON.stringify(data).replace(/</g, "\\u003c");
}
