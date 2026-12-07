import { describe, expect, it } from "vitest";
import { renderToString } from "react-dom/server";
import { createElement } from "react";
import { Render } from "@puckeditor/core";
import config from "@/components/studio/puck/config";
import { moveItem } from "@/components/studio/puck/card-reorder";
import { freeElements } from "@/components/studio/puck/free-elements";
import { checkPuckPage } from "@/components/studio/puck/publish-checks";
import {
  FREE_ELEMENT_TYPES,
  alignBoxes,
  animationAttributes,
  colorCss,
  colorHex,
  contrastRatio,
  lookStyle,
  phoneFontSize,
  sectionIssues,
  textStyle,
  themeColor,
  boxFor,
  boxFromRect,
  phoneBasis,
  phoneOrder,
  positionStyle,
  scaleBox,
  screenForWidth,
  sectionStyle,
  snap,
  withBox,
  withoutScreen,
} from "@/components/studio/puck/free-layout";

describe("free layout (debug list 6): screens and units", () => {
  it("maps widths to the site breakpoints", () => {
    expect([1440, 1025, 1024, 761, 760, 390, 320].map(screenForWidth)).toEqual(["desktop", "desktop", "tablet", "tablet", "mobile", "mobile", "mobile"]);
  });

  it("renders y/height as a share of the section width (artboard), x/width in %", () => {
    const style = positionStyle({ desktop: { x: 10, y: 144, w: 20, h: 72 } }, "button");
    expect(style["--x-d"]).toBe("10%");
    expect(style["--w-d"]).toBe("20%");
    expect(style["--y-d"]).toBe("10cqw"); // 144 / 1440
    expect(style["--h-d"]).toBe("5cqw");
    expect(style["--y-t"]).toBeUndefined(); // tablet = desktop, scaled
  });

  it("uses each screen's reference width for its own boxes", () => {
    const style = positionStyle({ desktop: { x: 0, y: 0, w: 10, h: 40 }, tablet: { x: 5, y: 102.4, w: 10, h: 40 }, mobile: { x: 0, y: 39, w: 50, h: 44 } }, "button");
    expect(style["--y-t"]).toBe("9.961cqw"); // y is kept in whole px: 102 / 1024
    expect(style["--y-m"]).toBe("10cqw"); // 39 / 390
  });

  it("tablet without its own box is the desktop box scaled; phone falls back the same way", () => {
    const desktop = { x: 10, y: 144, w: 20, h: 72 };
    expect(boxFor({ desktop }, "tablet")).toEqual(scaleBox(desktop, "desktop", "tablet"));
    expect(boxFor({ desktop }, "mobile").y).toBeCloseTo(144 * (390 / 1440));
  });

  it("section proportions follow the width; tablet 0 = desktop proportion", () => {
    expect(sectionStyle(480, 0, 0)).toEqual({ "--ar-d": "1440 / 480" });
    expect(sectionStyle(480, 600, 900)).toEqual({ "--ar-d": "1440 / 480", "--ar-t": "1024 / 600", "--ar-m": "390 / 900" });
  });
});

describe("free layout: automatic phone flow", () => {
  it("orders by rows of the desktop layout (top to bottom), then left to right", () => {
    const leftLow = phoneOrder({ x: 5, y: 300, w: 10, h: 52 }, "button");
    const rightHigh = phoneOrder({ x: 80, y: 40, w: 10, h: 52 }, "button");
    const leftHigh = phoneOrder({ x: 5, y: 44, w: 10, h: 52 }, "button");
    expect([leftLow, rightHigh, leftHigh].sort((a, b) => a - b)).toEqual([leftHigh, rightHigh, leftLow]);
  });

  it("narrow shapes go three per row, narrow buttons two, wide elements full width", () => {
    expect(phoneBasis({ x: 0, y: 0, w: 12, h: 0 }, "shape")).toBe("third");
    expect(phoneBasis({ x: 0, y: 0, w: 18, h: 52 }, "button")).toBe("half");
    expect(phoneBasis({ x: 0, y: 0, w: 60, h: 52 }, "button")).toBe("full");
    expect(positionStyle({ desktop: { x: 0, y: 0, w: 18, h: 30 } }, "button")["--pm-h"]).toBe("44px"); // touch target
  });
});

describe("free layout: editing helpers", () => {
  it("converts a measured rectangle to a design box of the screen", () => {
    expect(boxFromRect({ left: 39, top: 78, width: 195, height: 52 }, 390, "mobile")).toEqual({ x: 10, y: 78, w: 50, h: 52 });
    expect(boxFromRect({ left: 72, top: 50, width: 144, height: 26 }, 720, "desktop")).toEqual({ x: 10, y: 100, w: 20, h: 52 });
  });

  it("writes and removes a screen without touching the others; keeps boxes inside the section", () => {
    const position = withBox({ desktop: { x: 10, y: 10, w: 10, h: 40 } }, "tablet", { x: 95, y: -5, w: 20, h: 40 });
    expect(position.tablet).toEqual({ x: 80, y: 0, w: 20, h: 40 });
    expect(withoutScreen(position, "tablet")).toEqual({ desktop: { x: 10, y: 10, w: 10, h: 40 } });
  });

  it("snaps start, centre or end to the nearest line, else to the grid", () => {
    expect(snap(97, 20, [100], 6)).toEqual({ value: 100, guide: 100 }); // start
    expect(snap(85, 20, [100], 6)).toEqual({ value: 90, guide: 100 }); // centre 95 → 100
    expect(snap(78, 20, [100], 6)).toEqual({ value: 80, guide: 100 }); // end 98 → 100
    expect(snap(53, 20, [200], 6, 10)).toEqual({ value: 50, guide: null }); // grid
  });
});

describe("free layout: server render", () => {
  const render = (content: unknown[]) =>
    renderToString(createElement(Render, { config, data: { root: { props: { pageTitle: "T", pageDescription: "" } }, content } } as never));

  it("a section saved by the prototype (no phone mode) renders in auto phone flow with artboard units", () => {
    const html = render([
      {
        type: "FreeSectionBlock",
        props: {
          id: "s", height: 480, heightTablet: 0, heightMobile: 0, background: "#f4f4f2",
          content: [
            { type: "ShapeElement", props: { id: "a", shape: "circle", color: "#ff375f", position: { desktop: { x: 30, y: 32, w: 12, h: 120 } } } },
            { type: "ButtonElement", props: { id: "b", label: "Заказать", href: "/calculator", style: "dark", position: { desktop: { x: 4, y: 32, w: 18, h: 52 } } } },
          ],
        },
      },
    ]);
    expect(html).toContain('data-mobile="auto"');
    expect(html).toContain("--ar-d:1440 / 480");
    expect(html).toContain("--y-d:2.222cqw");
    expect(html).toContain("--pm-basis:calc((100% - 24px) / 3)");
    expect(html).toContain('href="/calculator"');
    expect(html).not.toContain("pk-resize"); // editor-only handle
  });

  it("javascript: in a free button link never reaches the site", () => {
    const html = render([{ type: "FreeSectionBlock", props: { id: "s", height: 480, heightTablet: 0, heightMobile: 0, background: "", content: [{ type: "ButtonElement", props: { id: "b", label: "x", href: "javascript:alert(1)", style: "dark" } }] } }]);
    expect(html).not.toContain("javascript:");
  });
});

describe("free layout: colours and look (debug list 6, stage 3)", () => {
  it("a palette colour follows the theme; HEX stays; the dark colour falls back to the light one", () => {
    expect(colorCss("token:ink", "#000000")).toBe("var(--ink)");
    expect(colorCss("#AABBCC", "#000000")).toBe("#AABBCC");
    expect(colorCss("red; background:url(x)", "#000000")).toBe("#000000"); // never raw CSS from the page JSON
    expect([colorHex("token:ink", "light"), colorHex("token:ink", "dark")]).toEqual(["#10130f", "#f1f5ed"]);
    expect(themeColor("token:ink", "", "dark")).toBe("token:ink");
    expect(themeColor("token:ink", "#ffffff", "dark")).toBe("#ffffff");
  });

  it("measures contrast like WCAG", () => {
    expect(contrastRatio("#000000", "#ffffff")).toBe(21);
    expect(contrastRatio("#777777", "#ffffff")).toBeCloseTo(4.48, 1);
  });

  it("look and text become CSS variables; text scales with the artboard, the phone has its own size", () => {
    expect(lookStyle({ radius: 12, borderWidth: 2, borderColor: "token:acid", shadow: "soft", opacity: 60 })).toMatchObject({
      "--pk-radius": "12px",
      "--pk-border": "2px solid var(--acid)",
      "--pk-opacity": "0.6",
    });
    expect(lookStyle({ radius: 0, borderWidth: 0, shadow: "none", opacity: 100 })).toEqual({});
    expect(textStyle({ size: 72, weight: "800", lineHeight: 1.1, align: "center", font: "body" })).toMatchObject({ "--fs-d": "5cqw", "--fs-m": "46px", "--pk-align": "center" });
    expect([phoneFontSize(12), phoneFontSize(18), phoneFontSize(48)]).toEqual([14, 16, 33]);
  });

  it("appearing: only on the site, with its timing", () => {
    const animation = { type: "slide-up" as const, trigger: "view" as const, delay: 200, duration: 900, once: true };
    expect(animationAttributes(animation, true)).toEqual({ className: "", style: {}, data: {} });
    expect(animationAttributes(animation, false)).toMatchObject({ className: " pk-anim", style: { "--pk-delay": "200ms", "--pk-dur": "900ms" }, data: { "data-pk-anim": "slide-up" } });
  });
});

describe("free layout: several elements (stage 2)", () => {
  const items = [
    { box: { x: 10, y: 40, w: 10, h: 50 }, kind: "button" as const },
    { box: { x: 40, y: 100, w: 20, h: 50 }, kind: "button" as const },
    { box: { x: 70, y: 300, w: 10, h: 50 }, kind: "button" as const },
  ];
  it("aligns to the group's edges and middle", () => {
    expect(alignBoxes(items, "left", "desktop").map((box) => box.x)).toEqual([10, 10, 10]);
    expect(alignBoxes(items, "right", "desktop").map((box) => box.x)).toEqual([70, 60, 70]);
    expect(alignBoxes(items, "top", "desktop").map((box) => box.y)).toEqual([40, 40, 40]);
    expect(alignBoxes(items, "vcenter", "desktop").map((box) => box.y)).toEqual([170, 170, 170]);
  });

  it("spaces three and more evenly, keeping the order", () => {
    const spaced = alignBoxes(items, "vspace", "desktop");
    expect(spaced.map((box) => box.y)).toEqual([40, 170, 300]);
    expect(alignBoxes(items.slice(0, 2), "hspace", "desktop").map((box) => box.x)).toEqual([10, 40]); // two: nothing to space
  });
});

describe("free layout: element library (stage 4)", () => {
  const render = (content: unknown[]) =>
    renderToString(createElement(Render, { config, data: { root: { props: { pageTitle: "T", pageDescription: "" } }, content } } as never));

  it("every element of the list is in the library, the palette and the section slot", () => {
    expect(Object.keys(freeElements).sort()).toEqual([...FREE_ELEMENT_TYPES].sort());
    for (const type of FREE_ELEMENT_TYPES) expect(Object.keys(config.components)).toContain(type);
    expect(config.categories?.elements?.components).toEqual(FREE_ELEMENT_TYPES);
  });

  it("renders every element with its defaults; appearing and hiding reach the site", () => {
    const content = FREE_ELEMENT_TYPES.map((type, index) => ({
      type,
      props: {
        id: `e${index}`,
        ...freeElements[type].defaultProps,
        ...(type === "TextElement" ? { animation: { type: "fade", trigger: "view", delay: 0, duration: 600, once: true }, hidden: { mobile: true } } : {}),
        ...(type === "ImageElement" ? { src: "https://example.com/a.jpg", alt: "Участок" } : {}),
      },
    }));
    const html = render([{ type: "FreeSectionBlock", props: { id: "s", height: 480, heightTablet: 0, heightMobile: 0, background: "token:paper", content } }]);
    for (const kind of ["pk-shape", "pk-icon", "pk-button", "pk-text", "pk-heading", "pk-media", "pk-line"]) expect(html).toContain(kind);
    expect(html).toContain("<h2>Заголовок секции</h2>");
    expect(html).toContain('data-pk-anim="fade"');
    expect(html).toContain("data-pk-hide-m");
    expect(html).toContain("--pk-bg:var(--paper)");
    expect(html).toContain('alt="Участок"');
  });
});

describe("free layout: checks before publishing (stage 7)", () => {
  const text = (id: string, box: { x: number; y: number; w: number; h: number }, extra: Record<string, unknown> = {}) => ({
    type: "TextElement",
    props: { id, text: "Короткий текст", size: 18, weight: "400", lineHeight: 1.4, color: "token:ink", position: { desktop: box }, ...extra },
  });

  it("finds elements out of the section, text over text, long text and poor contrast", () => {
    const issues = sectionIssues({
      height: 400,
      background: "token:paper",
      content: [
        text("a", { x: 5, y: 380, w: 30, h: 60 }),
        text("b", { x: 50, y: 40, w: 30, h: 60 }),
        text("c", { x: 60, y: 50, w: 30, h: 60 }),
        text("d", { x: 5, y: 40, w: 10, h: 30 }, { text: "Очень длинный текст, который никак не поместится в маленькую рамку на странице" }),
        text("e", { x: 5, y: 200, w: 30, h: 60 }, { color: "#e6e6e6" }),
      ],
    }).map((issue) => issue.message);
    expect(issues.some((message) => /выходит за нижний край/.test(message) && /1440/.test(message))).toBe(true);
    expect(issues.some((message) => /наезжает/.test(message))).toBe(true);
    expect(issues.some((message) => /может не поместиться/.test(message))).toBe(true);
    expect(issues.some((message) => /контраст .* в светлой теме/.test(message))).toBe(true);
  });

  it("a tidy section has no warnings; a palette text stays readable in both themes", () => {
    expect(sectionIssues({ height: 480, background: "token:paper", content: [text("a", { x: 5, y: 40, w: 40, h: 60 })] })).toEqual([]);
  });

  it("blocks publishing an image or video element without a file", () => {
    const page = {
      root: { props: { pageTitle: "T", pageDescription: "D" } },
      content: [{ type: "FreeSectionBlock", props: { id: "s", height: 480, content: [{ type: "ImageElement", props: { id: "i", src: "", alt: "", position: { desktop: { x: 5, y: 5, w: 20, h: 100 } } } }] } }],
    };
    expect(checkPuckPage(page as never).some((issue) => issue.level === "error" && /Изображение без файла/.test(issue.message))).toBe(true);
  });
});

describe("cards on the canvas (debug list 33)", () => {
  it("moves one item and keeps the rest in order", () => {
    expect(moveItem(["a", "b", "c", "d"], 0, 2)).toEqual(["b", "c", "a", "d"]);
    expect(moveItem(["a", "b", "c"], 2, 0)).toEqual(["c", "a", "b"]);
    expect(moveItem(["a", "b"], 5, 0)).toEqual(["a", "b"]);
  });
});
