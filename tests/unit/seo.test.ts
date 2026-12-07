import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import robots from "@/app/robots";
import { breadcrumbJsonLd, isIndexable, jsonLdText, OG_IMAGE, pageMetadata, serviceJsonLd, siteUrl } from "@/lib/seo";

afterEach(() => {
  vi.unstubAllEnvs();
});

function clearSiteEnv() {
  vi.stubEnv("SITE_URL", "");
  vi.stubEnv("VERCEL_PROJECT_PRODUCTION_URL", "");
  vi.stubEnv("VERCEL_ENV", "");
}

describe("siteUrl", () => {
  it("prefers SITE_URL, without a trailing slash", () => {
    clearSiteEnv();
    vi.stubEnv("SITE_URL", "https://geo.example.kz/");
    vi.stubEnv("VERCEL_PROJECT_PRODUCTION_URL", "malaya.vercel.app");
    expect(siteUrl()).toBe("https://geo.example.kz");
  });

  it("ignores a SITE_URL that is not an address", () => {
    clearSiteEnv();
    vi.stubEnv("SITE_URL", "geo.example.kz");
    vi.stubEnv("VERCEL_PROJECT_PRODUCTION_URL", "malaya.vercel.app");
    expect(siteUrl()).toBe("https://malaya.vercel.app");
  });

  it("falls back to this computer", () => {
    clearSiteEnv();
    expect(siteUrl()).toBe("http://localhost:3000");
  });
});

describe("isIndexable", () => {
  it("indexes only Vercel production", () => {
    clearSiteEnv();
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("VERCEL_ENV", "preview");
    expect(isIndexable()).toBe(false);
    vi.stubEnv("VERCEL_ENV", "production");
    expect(isIndexable()).toBe(true);
  });

  it("never indexes a development server", () => {
    clearSiteEnv();
    vi.stubEnv("NODE_ENV", "development");
    expect(isIndexable()).toBe(false);
  });
});

describe("robots.txt", () => {
  it("closes the whole site outside production", () => {
    clearSiteEnv();
    vi.stubEnv("NODE_ENV", "development");
    expect(robots()).toEqual({ rules: { userAgent: "*", disallow: "/" } });
  });

  it("opens the public site in production and closes Studio and the API", () => {
    clearSiteEnv();
    vi.stubEnv("VERCEL_ENV", "production");
    vi.stubEnv("SITE_URL", "https://geo.example.kz");
    const result = robots();
    expect(result.sitemap).toBe("https://geo.example.kz/sitemap.xml");
    const rules = Array.isArray(result.rules) ? result.rules[0] : result.rules;
    expect(rules.allow).toBe("/");
    expect(rules.disallow).toEqual(expect.arrayContaining(["/studio", "/api/"]));
  });
});

describe("pageMetadata", () => {
  it("gives a canonical address and a social preview", () => {
    const meta = pageMetadata({ title: "Услуги — Малая геодезия", description: "Каталог", path: "/services" });
    expect(meta.alternates?.canonical).toBe("/services");
    expect(meta.openGraph).toMatchObject({ url: "/services", title: "Услуги — Малая геодезия", locale: "ru_RU", images: [OG_IMAGE] });
    expect(meta.twitter).toMatchObject({ card: "summary_large_image", images: [OG_IMAGE.url] });
  });

  it("uses the page's own picture when it has one", () => {
    const meta = pageMetadata({ title: "Кейс", path: "/cases/topoplan", image: "/media/plan.jpg", type: "article" });
    expect(meta.openGraph).toMatchObject({ type: "article", images: [{ url: "/media/plan.jpg", alt: "Кейс" }] });
  });

  it("has the social card on disk", () => {
    expect(existsSync(path.join(process.cwd(), "public", OG_IMAGE.url))).toBe(true);
    // PNG: the width and the height are in the IHDR chunk.
    const png = readFileSync(path.join(process.cwd(), "public", OG_IMAGE.url));
    expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([OG_IMAGE.width, OG_IMAGE.height]);
  });
});

describe("schema.org", () => {
  it("escapes «<» so CMS text cannot close the script", () => {
    const text = jsonLdText({ name: "</script><script>alert(1)</script>" });
    expect(text).not.toContain("<");
    expect(JSON.parse(text)).toEqual({ name: "</script><script>alert(1)</script>" });
  });

  it("builds a service and its breadcrumbs with absolute addresses", () => {
    clearSiteEnv();
    vi.stubEnv("SITE_URL", "https://geo.example.kz");
    const service = serviceJsonLd({ name: "Топосъёмка", description: "Рельеф", category: "Съёмка" }, "/services/topo");
    expect(service).toMatchObject({ "@type": "Service", url: "https://geo.example.kz/services/topo", provider: { "@id": "https://geo.example.kz/#organization" } });
    const crumbs = breadcrumbJsonLd([{ name: "Главная", path: "/" }, { name: "Услуги", path: "/services" }]);
    expect(crumbs.itemListElement.map((item) => [item.position, item.item])).toEqual([
      [1, "https://geo.example.kz/"],
      [2, "https://geo.example.kz/services"],
    ]);
  });
});
