import { describe, expect, it } from "vitest";
import { renderToString } from "react-dom/server";
import { createElement } from "react";
import { Render } from "@puckeditor/core";
import { resolveRoute, safeRedirectPath, studioUrl } from "@/lib/edit-context";
import { linkProblem, safeHref } from "@/components/studio/puck/links";
import { checkPuckPage } from "@/components/studio/puck/publish-checks";
import { FREE_ELEMENT_TYPES } from "@/components/studio/puck/free-layout";
import config, { initialPuckData } from "@/components/studio/puck/config";
import { puckDictionaryRu } from "@/components/studio/puck/dictionary";
import { DEFAULT_LAYOUT } from "@/components/studio/puck/layout";
import type { Case, Service } from "@/lib/data";

describe("edit mode: route resolution", () => {
  it.each([
    ["/", { kind: "puck-page", slug: "home" }],
    ["/services", { kind: "collection", type: "service" }],
    ["/services/topo", { kind: "entity", type: "service", slug: "topo" }],
    ["/cases/karer/", { kind: "entity", type: "case", slug: "karer" }],
    ["/knowledge/rtk?x=1", { kind: "entity", type: "knowledge", slug: "rtk" }],
    ["/partners/x", { kind: "collection", type: "partner" }],
    ["/calculator", { kind: "static" }],
    ["/contacts", { kind: "puck-page", slug: "contacts" }],
    ["/aerofotosemka", { kind: "static" }], // a page made in Puck is found by the API, in the CMS
    ["/services/a/b", { kind: "static" }],
  ])("%s", (path, expected) => {
    expect(resolveRoute(path)).toEqual(expected);
  });

  it("builds Studio deep links", () => {
    expect(studioUrl({ kind: "entity", type: "service", slug: "x" }, "id 1")).toBe("/studio/content?type=service&id=id%201");
    expect(studioUrl({ kind: "puck-page", slug: "home" })).toBe("/studio?engine=puck");
    expect(studioUrl({ kind: "puck-page", slug: "contacts" })).toBe("/studio?engine=puck&page=contacts");
  });

  it("only redirects to same-origin paths", () => {
    expect(safeRedirectPath("/services/x?y=1")).toBe("/services/x?y=1");
    for (const bad of ["https://evil.example", "//evil.example", "/\\evil.example", "javascript:alert(1)", "", null]) {
      expect(safeRedirectPath(bad)).toBe("/");
    }
  });

  // F19: the URL parser drops tabs/newlines, so "/\t/evil.com" resolves to https://evil.com/.
  it("rejects paths that the URL parser would turn into another host", () => {
    for (const bad of ["/\t/evil.com", "/\n/evil.com", "/\r//evil.com"]) {
      expect(new URL(bad, "https://site.kz").host).not.toBe("site.kz");
      expect(safeRedirectPath(bad)).toBe("/");
    }
  });

  // F23: a malformed escape must not throw inside the Edit bar context route.
  it("treats a malformed escape in a slug as a static page", () => {
    expect(resolveRoute("/services/%zz")).toEqual({ kind: "static" });
  });
});

describe("puck: links", () => {
  it("accepts internal, https, mailto and tel links", () => {
    for (const ok of ["/calculator", "#top", "https://example.kz", "mailto:a@b.kz", "tel:+77010000000"]) expect(linkProblem(ok)).toBe("");
  });

  it("rejects unsafe or malformed links and never renders them", () => {
    // "/\\evil.example" and "/\t/evil.example" leave the site in a browser (F18).
    for (const bad of ["javascript:alert(1)", "data:text/html,x", "//evil.example", "calculator", "", "/\\evil.example", "/\t/evil.example"]) {
      expect(linkProblem(bad)).not.toBe("");
      expect(safeHref(bad, "/fallback")).toBe("/fallback");
    }
  });
});

describe("puck: publish checks", () => {
  it("passes the default homepage", () => {
    expect(checkPuckPage(initialPuckData).filter((issue) => issue.level === "error")).toEqual([]);
  });

  it("warns when the home or contacts page has no feedback form, or hides it on a screen (debug list 5)", () => {
    const formWarning = (issues: ReturnType<typeof checkPuckPage>) => issues.filter((issue) => /форм/i.test(issue.message));
    expect(formWarning(checkPuckPage(initialPuckData))).toEqual([]);
    const withoutForm = { ...initialPuckData, content: initialPuckData.content.filter((item) => item.type !== "ContactFormBlock") };
    expect(formWarning(checkPuckPage(withoutForm))).toHaveLength(1);
    expect(formWarning(checkPuckPage(withoutForm, "contacts"))).toHaveLength(1);
    expect(formWarning(checkPuckPage(withoutForm, "about"))).toEqual([]); // other pages may go without a form
    // Inside a section's slot it counts; hidden on the phone — a separate warning.
    const nested = { ...withoutForm, content: [...withoutForm.content, { type: "SectionBlock", props: { id: "s", eyebrow: "", title: "", theme: "light", content: [{ type: "ContactFormBlock", props: { id: "f", eyebrow: "", title: "", lead: "" } }] } }] };
    expect(formWarning(checkPuckPage(nested as never))).toEqual([]);
    const hidden = { ...initialPuckData, content: initialPuckData.content.map((item) => (item.type === "ContactFormBlock" ? { ...item, props: { ...item.props, layout: { hide: "mobile" } } } : item)) };
    expect(formWarning(checkPuckPage(hidden as never)).map((issue) => issue.message)).toEqual([expect.stringMatching(/скрыта/)]);
  });

  it("blocks broken links, empty SEO title and images without a file", () => {
    const data = {
      root: { props: { pageTitle: " ", pageDescription: "x".repeat(200) } },
      content: [
        { type: "ButtonBlock", props: { id: "b1", label: "Go", href: "javascript:alert(1)", style: "dark" } },
        { type: "ScenarioGridBlock", props: { id: "s1", eyebrow: "", title: "", link: { label: "a", href: "nope" }, items: [{ title: "x", text: "y", href: "/ok" }] } },
        { type: "ImageBlock", props: { id: "i1", src: "", alt: "", caption: "", ratio: "16/9" } },
      ],
    };
    const issues = checkPuckPage(data as never);
    const errors = issues.filter((issue) => issue.level === "error").map((issue) => issue.message).join(" | ");
    expect(errors).toMatch(/SEO-заголовок/);
    expect(errors).toMatch(/href/);
    expect(errors).toMatch(/link → href/);
    expect(errors).toMatch(/Изображение не выбрано/);
    expect(issues.some((issue) => issue.level === "warning" && /160/.test(issue.message))).toBe(true);
    expect(issues.some((issue) => issue.level === "warning" && /alt/.test(issue.message))).toBe(true);
  });
});

describe("puck: configuration", () => {
  it("every block has a label, defaults for every field and belongs to a category", () => {
    const categorized = new Set(Object.values(config.categories ?? {}).flatMap((category) => category.components ?? []));
    for (const [name, component] of Object.entries(config.components)) {
      expect(component.label, name).toBeTruthy();
      expect(categorized.has(name as never), `${name} is in a category`).toBe(true);
      for (const field of Object.keys(component.fields ?? {})) {
        if ((component.fields as Record<string, { type: string }>)[field].type === "slot") continue;
        expect(component.defaultProps && field in component.defaultProps, `${name}.${field} default`).toBe(true);
      }
    }
  });

  it("initial data mirrors the code homepage sections", () => {
    expect(initialPuckData.content.map((item) => item.type)).toEqual([
      "HeroBlock", "ScenarioGridBlock", "PipelineBlock", "ServiceGridBlock", "GeoIndexBlock", "TechGridBlock", "CaseGridBlock", "ContactFormBlock", "CtaBlock",
    ]);
    expect(initialPuckData.root.props?.pageTitle).toBe("Малая геодезия");
  });

  it("has a Russian UI dictionary", () => {
    expect(puckDictionaryRu["header-publish"]).toBe("Опубликовать");
  });

  it("server-renders the page with CMS catalog data from metadata", () => {
    const cmsService: Service = {
      slug: "cms-only-service", name: "Услуга только из CMS", category: "Топография", short: "", description: "", when: "",
      deliverable: "DWG", technologies: [], formats: [], features: [], process: [],
    };
    const cmsCase: Case = {
      slug: "cms-case", category: "Тест", title: "Кейс только из CMS", location: "Алматы", area: "1 га", technology: "RTK",
      task: "", result: "", deliverables: "", duration: "", media: [],
    };
    const html = renderToString(createElement(Render, { config, data: initialPuckData, metadata: { services: [cmsService], cases: [cmsCase] } } as never));
    expect(html).toContain("Услуга только из CMS");
    expect(html).toContain("Кейс только из CMS");
    expect(html).toContain("Не знаете, какая геодезия нужна?");
    expect(html).not.toContain("javascript:");
  });
});

describe("puck: debug list group B (2026-12-02)", () => {
  const services = (["a", "b", "c"] as const).map((key): Service => ({
    slug: "svc-" + key, name: "Услуга " + key.toUpperCase(), category: "", short: "", description: "", when: "",
    deliverable: "", technologies: [], formats: [], features: [], process: [],
  }));
  const page = (content: unknown[]) => ({ root: { props: { pageTitle: "T", pageDescription: "D" } }, content });
  const render = (content: unknown[], metadata: object = { services }) =>
    renderToString(createElement(Render, { config, data: page(content), metadata } as never)).replaceAll("<!-- -->", "");

  it("renders pages saved before the new props existed (no eyebrow, link, picks, records)", () => {
    const html = render([
      { type: "ServiceGridBlock", props: { id: "s", title: "Старые услуги", limit: 2 } },
      { type: "CaseGridBlock", props: { id: "c", title: "Старые кейсы", limit: 1 } },
      { type: "GeoIndexBlock", props: { id: "g", title: "Старый индекс", description: "Описание" } },
    ]);
    expect(html).toContain("Услуги / 02");
    expect(html).toContain("Все услуги");
    expect(html).toContain("Кейсы / 01");
    expect(html).toContain("GEOSPATIAL DATA / INDEX");
    expect(html).toContain("Участок A-17");
  });

  it("shows hand-picked services in the editor's order and skips unknown slugs", () => {
    const html = render([{ type: "ServiceGridBlock", props: { id: "s", title: "T", limit: 6, picks: [{ slug: "svc-c" }, { slug: "gone" }, { slug: "svc-a" }] } }]);
    expect(html).toContain("Услуги / 02");
    expect(html.indexOf("Услуга C")).toBeLessThan(html.indexOf("Услуга A"));
    expect(html).not.toContain("Услуга B");
  });

  it("uses editable Geospatial Index content and hides an empty secondary link", () => {
    const html = render([{
      type: "GeoIndexBlock",
      props: {
        id: "g", title: "T", description: "D", eyebrow: "МОЙ ИНДЕКС", secondaryLabel: "", secondaryHref: "/knowledge",
        primaryLabel: "Считать", primaryHref: "javascript:alert(1)",
        records: [{ id: "Z-1", name: "Свой участок", type: "UAV", points: "1K", coverage: "90%", coordinates: "0", elevation: "0", note: "n" }],
      },
    }]);
    expect(html).toContain("МОЙ ИНДЕКС");
    expect(html).toContain("Свой участок");
    expect(html).not.toContain("Участок A-17");
    expect(html).not.toContain("Как читаются геоданные");
    expect(html).not.toContain("javascript:");
  });

  it("adaptive layout: all-auto adds no wrapper, settings become data attributes per screen", () => {
    const plain = render([{ type: "TextBlock", props: { id: "t", text: "Абзац", layout: DEFAULT_LAYOUT } }]);
    expect(plain).not.toContain("puck-layout");
    const styled = render([{
      type: "TextBlock",
      props: {
        id: "t", text: "Абзац",
        layout: { ...DEFAULT_LAYOUT, background: "dark", hide: "mobile", desktop: { ...DEFAULT_LAYOUT.desktop, paddingTop: "xl" }, mobile: { ...DEFAULT_LAYOUT.mobile, align: "center" } },
      },
    }]);
    expect(styled).toContain('class="puck-layout"');
    expect(styled).toContain('data-bg="dark"');
    expect(styled).toContain('data-hide="mobile"');
    expect(styled).toContain('data-pt-d="xl"');
    expect(styled).toContain('data-align-m="center"');
    expect(styled).not.toContain("data-editing");
    // Every block gets «Оформление блока», except free-layout elements: they have their own absolute position.
    const free = new Set<string>(FREE_ELEMENT_TYPES);
    const hasLayout = (name: string) => "layout" in (config.components[name as keyof typeof config.components].fields ?? {});
    expect(Object.keys(config.components).filter((name) => !free.has(name)).every(hasLayout)).toBe(true);
    expect(Array.from(free).some(hasLayout)).toBe(false);
  });

  it("a record picked twice is shown once, and publishing warns about repeats and empty rows", () => {
    const html = render([{ type: "ServiceGridBlock", props: { id: "s", title: "T", limit: 6, picks: [{ slug: "svc-b" }, { slug: "svc-b" }, { slug: "" }] } }]);
    expect(html).toContain("Услуги / 01");
    expect(html.split("Услуга B").length - 1).toBe(1);
    const issues = checkPuckPage(page([{ type: "ServiceGridBlock", props: { id: "s", title: "T", limit: 6, picks: [{ slug: "svc-b" }, { slug: "svc-b" }, { slug: "" }] } }]) as never);
    expect(issues.filter((issue) => issue.level === "warning").map((issue) => issue.message).join(" ")).toMatch(/несколько раз.*|пустая строка/);
    expect(issues.filter((issue) => issue.block === "ServiceGridBlock")).toHaveLength(2);
  });

  it("a new pick row starts empty instead of repeating the first record", () => {
    const picks = config.components.ServiceGridBlock.fields?.picks;
    expect(picks && "defaultItemProps" in picks ? picks.defaultItemProps : null).toEqual({ slug: "" });
  });

  it("allows up to 12 pipeline steps", () => {
    const items = config.components.PipelineBlock.fields?.items;
    expect(items && "max" in items ? items.max : 0).toBe(12);
  });

  it("checks the new section links before publishing", () => {
    const issues = checkPuckPage(page([{ type: "ServiceGridBlock", props: { id: "s", title: "T", limit: 1, linkHref: "javascript:x" } }]) as never);
    expect(issues.some((issue) => issue.level === "error")).toBe(true);
  });
});

describe("puck: Hero settings (2026-12-06)", () => {
  const hero = (props: Record<string, unknown>) =>
    renderToString(createElement(Render, { config, data: { root: { props: { pageTitle: "T", pageDescription: "" } }, content: [{ type: "HeroBlock", props: { id: "h", ...props } }] } } as never)).replaceAll("<!-- -->", "");
  const old = { eyebrow: "E", title: "T", accentTitle: "A", lead: "L", primaryLabel: "Go", primaryHref: "/calculator", secondaryLabel: "All", secondaryHref: "/services" };

  it("a Hero saved before the new fields looks as before: three cards, the 3D terrain, both buttons", () => {
    const html = hero(old);
    expect(html).toContain("GNSS · RTK");
    expect(html.match(/class="hero-meta"/g)).toHaveLength(1);
    expect(html).toContain("geo-scene-frame");
    expect(html).toContain("TIAN SHAN / ALMATY REGION");
    expect(html).toMatch(/button-ghost[^>]*>All/);
  });

  it("cards, scene labels and the text-only layout follow the settings; an empty label hides its button", () => {
    const html = hero({ ...old, secondaryLabel: "", accentTitle: "", metaItems: [{ title: "Один", text: "x" }], sceneLabel: "ALMATY", sceneCoordinates: "1° N" });
    expect(html).toContain("Один");
    expect(html).not.toContain("GNSS · RTK");
    expect(html).toContain("--hero-meta-count:1");
    expect(html).toContain("ALMATY");
    expect(html).toContain("1° N");
    expect(html).not.toContain("button-ghost");
    expect(html).not.toMatch(/<h1[^>]*>T\s*<br/);
    const plain = hero({ ...old, visual: "none", metaItems: [] });
    expect(plain).toContain("hero-text-only");
    expect(plain).not.toContain("geo-scene-frame");
    expect(plain).not.toContain("hero-meta");
  });

  it("the 3D settings show only while the 3D terrain is on", async () => {
    const resolve = config.components.HeroBlock.resolveFields;
    if (!resolve) throw new Error("no resolveFields");
    const fields = config.components.HeroBlock.fields ?? {};
    const shown = (visual: string) => resolve({ props: { ...old, id: "h", visual } } as never, { fields, metadata: {} } as never) as Promise<Record<string, { visible?: boolean }>> | Record<string, { visible?: boolean }>;
    expect((await shown("terrain")).sceneMode.visible).toBe(true);
    expect((await shown("none")).sceneMode.visible).toBe(false);
  });
});
