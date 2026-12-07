import { existsSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { buildLinkMap } from "@/lib/link-map";
import { CODE_PAGES } from "@/lib/site-pages";

const sections = buildLinkMap({
  services: [{ slug: "topo", title: "Топосъёмка" }],
  cases: [{ slug: "plan", title: "Топоплан" }],
  knowledge: [{ slug: "rtk", title: "RTK" }],
  pages: [{ slug: "contacts", title: "Контакты" }, { slug: "promo", title: "Акция" }],
});
const links = sections.flatMap((section) => section.links);

// Studio → «Карта ссылок»: every address of the project, each pointing at a page or a file that exists.
describe("link map", () => {
  it("lists every code page, record and new Puck page once", () => {
    const hrefs = links.map((link) => link.href);
    expect(hrefs).toEqual(expect.arrayContaining([...CODE_PAGES.map((page) => page.path), "/services/topo", "/cases/plan", "/knowledge/rtk", "/promo"]));
    expect(new Set(hrefs).size).toBe(hrefs.length);
    // A code page that Puck also holds is not listed again as a new page.
    expect(sections.find((section) => section.id === "puck-pages")?.links.map((link) => link.href)).toEqual(["/promo"]);
  });

  it("opens Puck for pages already in Puck", () => {
    expect(links.find((link) => link.href === "/")?.edit).toBe("/studio?engine=puck");
    expect(links.find((link) => link.href === "/promo")?.edit).toBe("/studio?engine=puck&page=promo");
  });

  it("points only at routes and files that exist", () => {
    const root = process.cwd();
    for (const { href } of links) {
      const pathname = href.split(/[?#]/)[0];
      if (["/", "/404", "/robots.txt", "/sitemap.xml"].includes(pathname)) continue;
      const [first, second] = pathname.slice(1).split("/");
      if (first === "services" || first === "cases" || first === "knowledge" || first === "promo" || CODE_PAGES.some((page) => page.path === pathname)) continue;
      const route = first === "api"
        ? path.join(root, "app", pathname.replace(/\/[^/]+$/, "/[name]"), "route.ts")
        : first === "studio"
          ? path.join(root, "app", "studio", second ?? "", "page.tsx")
          : existsSync(path.join(root, "public", pathname))
            ? path.join(root, "public", pathname)
            : path.join(root, "app", pathname, "page.tsx");
      const exists = existsSync(route) || (first === "api" && existsSync(path.join(root, "app", pathname, "route.ts")));
      expect(exists, `${href} → ${route}`).toBe(true);
    }
  });
});
