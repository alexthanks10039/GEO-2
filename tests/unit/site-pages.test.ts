import { describe, expect, it } from "vitest";
import { renderToString } from "react-dom/server";
import { createElement } from "react";
import { Render } from "@puckeditor/core";
import config from "@/components/studio/puck/config";
import { contactsPuckData, newPagePuckData, startingPuckData } from "@/components/studio/puck/page-starters";
import { checkPuckPage } from "@/components/studio/puck/publish-checks";
import { CODE_PAGES, addressFromTitle, newPageProblem, newPageSlugOf, pagePath, puckPageProblem } from "@/lib/site-pages";

describe("site pages in Puck (debug list 10): addresses", () => {
  it("a new page takes a free address of latin letters, digits and «-»", () => {
    expect(newPageProblem("aerofotosemka")).toBe("");
    expect(newPageProblem("lidar-2026")).toBe("");
    for (const bad of ["", "a", "Aero", "aero foto", "aero/foto", "-aero", "aero-", "aero--foto", "x".repeat(61)]) expect(newPageProblem(bad)).not.toBe("");
  });

  it("the site's own routes and files are not free", () => {
    for (const taken of ["studio", "api", "_next", "models", "p", "404", "time-cube", ...CODE_PAGES.map((page) => page.slug)]) {
      expect(newPageProblem(taken), taken).not.toBe("");
    }
  });

  it("Puck holds only pages that are ready: a code page that is not would be replaced by an empty draft", () => {
    expect(puckPageProblem("home")).toBe("");
    expect(puckPageProblem("contacts")).toBe("");
    expect(puckPageProblem("services")).toMatch(/пока собирается кодом/);
    expect(puckPageProblem("aerofotosemka")).toBe("");
    expect(puckPageProblem("studio")).not.toBe("");
  });

  it("suggests an address from a Russian or Kazakh title", () => {
    expect(addressFromTitle("Аэрофотосъёмка")).toBe("aerofotosemka");
    expect(addressFromTitle("  Съёмка участков в Алматы!  ")).toBe("semka-uchastkov-v-almaty");
    expect(addressFromTitle("Қазақстан 2026")).toBe("kazakstan-2026");
  });

  it("reads the address of a possible new page from a path", () => {
    expect(newPageSlugOf("/aerofotosemka/")).toBe("aerofotosemka");
    expect(newPageSlugOf("/services")).toBeNull();
    expect(newPageSlugOf("/a/b")).toBeNull();
    expect([pagePath("home"), pagePath("contacts")]).toEqual(["/", "/contacts"]);
  });
});

describe("site pages in Puck: starting data", () => {
  const render = (data: unknown) => renderToString(createElement(Render, { config, data } as never));

  it("contacts start as they are in code: one H1, the cards, the calculator button and the call-back form", () => {
    const html = render(contactsPuckData);
    expect(html.match(/<h1/g)).toHaveLength(1);
    expect(html).toContain("Контакты</h1>");
    expect(html).toContain("Алматы и проекты по Казахстану");
    expect(html).toContain('href="/calculator"');
    expect(html).toContain("Не знаете параметры? Перезвоним");
    expect(checkPuckPage(contactsPuckData).filter((issue) => issue.level === "error")).toEqual([]);
  });

  it("a new page starts with its title as the H1 and passes the checks", () => {
    const data = newPagePuckData("Аэрофотосъёмка");
    expect(render(data)).toContain("Аэрофотосъёмка</h1>");
    expect(data.root.props?.pageTitle).toBe("Аэрофотосъёмка — Малая геодезия");
    expect(checkPuckPage(data).filter((issue) => issue.level === "error")).toEqual([]);
    expect(startingPuckData("lidar", "LiDAR").content).toHaveLength(1);
  });
});
