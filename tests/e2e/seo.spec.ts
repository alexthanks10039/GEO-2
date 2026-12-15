import { expect, test, type Page } from "@playwright/test";

// SEO of the public site: every page has its own canonical address and social preview; the test servers are never
// indexed; robots.txt and sitemap.xml answer; schema.org data is valid JSON.

const PAGES = [
  { path: "/", title: /Малая геодезия/ },
  { path: "/services", title: /Услуги/ },
  { path: "/services/topograficheskaya-semka", title: /Топографическая съёмка/ },
  { path: "/cases/topoplan", title: /Кейсы/ },
  { path: "/knowledge/rtk", title: /Справочник/ },
  { path: "/calculator", title: /Калькулятор/ },
  { path: "/contacts", title: /Контакты/ },
];

async function meta(page: Page, selector: string) {
  return page.locator(selector).first().getAttribute("content");
}

async function jsonLd(page: Page): Promise<unknown[]> {
  const texts = await page.locator('script[type="application/ld+json"]').allTextContents();
  return texts.flatMap((text) => {
    const data: unknown = JSON.parse(text);
    return Array.isArray(data) ? data : [data];
  });
}

function types(items: unknown[]) {
  return items.map((item) => (item && typeof item === "object" && "@type" in item ? item["@type"] : null));
}

for (const { path, title } of PAGES) {
  test(`${path} has a canonical address and a social preview`, async ({ page }) => {
    await page.goto(path);
    await expect(page).toHaveTitle(title);
    const canonical = await page.locator('link[rel="canonical"]').getAttribute("href");
    expect(canonical && new URL(canonical).pathname).toBe(path);
    expect(await meta(page, 'meta[property="og:url"]')).toBe(canonical);
    expect(await meta(page, 'meta[property="og:title"]')).toMatch(title);
    expect(await meta(page, 'meta[property="og:image"]')).toBeTruthy();
    expect(await meta(page, 'meta[name="twitter:card"]')).toBe("summary_large_image");
    expect(await meta(page, 'meta[name="description"]')).toBeTruthy();
    // Test servers are not production: never indexed.
    expect(await meta(page, 'meta[name="robots"]')).toContain("noindex");
  });
}

test("home page describes the company and the site (schema.org)", async ({ page }) => {
  await page.goto("/");
  expect(types(await jsonLd(page))).toEqual(expect.arrayContaining(["ProfessionalService", "WebSite"]));
});

test("service page describes the service and its breadcrumbs (schema.org)", async ({ page }) => {
  await page.goto("/services/topograficheskaya-semka");
  expect(types(await jsonLd(page))).toEqual(expect.arrayContaining(["Service", "BreadcrumbList"]));
});

test("Studio is never indexed", async ({ page }) => {
  await page.goto("/studio");
  expect(await meta(page, 'meta[name="robots"]')).toContain("noindex");
});

test("robots.txt closes a test server and sitemap.xml lists the public pages", async ({ request }) => {
  const robots = await request.get("/robots.txt");
  expect(robots.ok()).toBe(true);
  expect(await robots.text()).toMatch(/Disallow: \/\s*$/m);

  const sitemap = await request.get("/sitemap.xml");
  expect(sitemap.ok()).toBe(true);
  const xml = await sitemap.text();
  const paths = [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map((match) => new URL(match[1]).pathname);
  expect(paths).toEqual(expect.arrayContaining(["/", "/services", "/calculator", "/contacts", "/services/topograficheskaya-semka"]));
  expect(paths.some((item) => item.startsWith("/studio") || item.startsWith("/api"))).toBe(false);
  expect(xml).not.toContain("1970-01-01");
});

test("an unknown address keeps the 404 title after the page has loaded", async ({ page }) => {
  const response = await page.goto("/net-takoi-stranicy");
  expect(response?.status()).toBe(404);
  await page.waitForLoadState("load");
  await expect(page).toHaveTitle(/Страница не найдена/);
  // The client used to put the site's own title back once the page had loaded.
  await page.waitForTimeout(1500);
  await expect(page).toHaveTitle(/Страница не найдена/);
});

test("the social card is served", async ({ request }) => {
  const response = await request.get("/og.png");
  expect(response.ok()).toBe(true);
  expect(response.headers()["content-type"]).toContain("image/png");
});
