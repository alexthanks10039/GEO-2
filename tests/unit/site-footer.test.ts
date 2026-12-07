import { existsSync } from "node:fs";
import path from "node:path";
import { createElement } from "react";
import { renderToString } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { FOOTER_LINKS, SiteFooter } from "@/components/site-footer";
import { INTERNAL_ROUTES } from "@/components/studio/puck/links";

// Debug list 21: the logo leads home, every item leads to a section that exists.
describe("site footer", () => {
  const html = renderToString(createElement(SiteFooter));
  const hrefs = [...html.matchAll(/href="([^"]+)"/g)].map((match) => match[1]);

  it("the logo is a link to the home page", () => {
    const logo = /<a[^>]*class="brand footer-brand"[^>]*>/.exec(html)?.[0] ?? "";
    expect(logo).toContain('href="/"');
    expect(logo).not.toContain("aria-label"); // the visible «МАЛАЯ ГЕОДЕЗИЯ» names it (axe: label-content-name-mismatch)
  });

  it("links every section of the site, each to a page of the app", () => {
    expect(hrefs.filter((href) => href !== "/")).toEqual(FOOTER_LINKS.map((route) => route.href));
    expect(FOOTER_LINKS).toHaveLength(INTERNAL_ROUTES.length - 1);
    for (const { href } of FOOTER_LINKS) expect(existsSync(path.join(process.cwd(), "app", href.slice(1), "page.tsx")), href).toBe(true);
  });
});
