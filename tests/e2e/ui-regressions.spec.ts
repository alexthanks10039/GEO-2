import { expect, test, type Page } from "@playwright/test";

/** WCAG contrast of an element's text against the first opaque background up its ancestors. */
async function contrastOf(page: Page, selector: string) {
  return page.locator(selector).first().evaluate((element) => {
    const parse = (value: string) => (value.match(/[\d.]+/g) ?? []).map(Number);
    const lum = ([r, g, b]: number[]) => {
      const f = (v: number) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
      return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
    };
    let background = [255, 255, 255];
    for (let node: Element | null = element; node; node = node.parentElement) {
      const color = parse(getComputedStyle(node).backgroundColor);
      if (color.length >= 3 && (color[3] ?? 1) > 0.95) { background = color; break; }
    }
    const fg = lum(parse(getComputedStyle(element).color));
    const bg = lum(background);
    return (Math.max(fg, bg) + 0.05) / (Math.min(fg, bg) + 0.05);
  });
}

async function setTheme(page: Page, theme: "light" | "dark") {
  await page.addInitScript((value) => window.localStorage.setItem("malaya-geodesia-theme", value), theme);
}

test.describe("content is never hidden by animations", () => {
  // Regression: Motion rendered opacity:0 into the HTML, so without JS (or before hydration)
  // every section below the hero was invisible.
  test("all homepage sections are visible without JavaScript", async ({ browser }) => {
    const context = await browser.newContext({ javaScriptEnabled: false });
    const page = await context.newPage();
    await page.goto("/");
    for (const text of ["Не знаете, какая геодезия нужна?", "От поля до готовых данных", "Данные начинаются с правильного метода", "Опишите задачу. Остальное соберём в расчёт."]) {
      const heading = page.getByRole("heading", { name: text });
      await expect(heading).toBeVisible();
      expect(await heading.evaluate((el) => {
        let opacity = 1;
        for (let node: Element | null = el; node; node = node.parentElement) opacity *= Number(getComputedStyle(node).opacity);
        return opacity;
      })).toBeGreaterThan(0.95);
    }
    await context.close();
  });

  test("sections jumped over with End are visible when scrolling back", async ({ page }) => {
    await page.goto("/");
    await page.keyboard.press("End");
    await page.waitForTimeout(800);
    const pipeline = page.locator(".section-dark").first();
    await pipeline.scrollIntoViewIfNeeded();
    await expect.poll(() => pipeline.evaluate((el) => Number(getComputedStyle(el).opacity))).toBeGreaterThan(0.95);
  });
});

test.describe("dark theme readability", () => {
  // Regression: .section-dark used var(--paper) for text, which is dark in the dark theme (1.1:1).
  test("pipeline headings are readable in both themes", async ({ page }) => {
    for (const theme of ["light", "dark"] as const) {
      await setTheme(page, theme);
      await page.emulateMedia({ reducedMotion: "reduce" });
      await page.goto("/");
      expect(await contrastOf(page, ".section-dark h2"), `${theme} h2`).toBeGreaterThanOrEqual(4.5);
      expect(await contrastOf(page, ".section-dark .pipeline-item h3"), `${theme} h3`).toBeGreaterThanOrEqual(4.5);
    }
  });

  // Regression: the geospatial index is dark in both themes; its button label and layer counter
  // used theme tokens and disappeared (white on white / dark on dark).
  test("geospatial index button and counter are readable in both themes", async ({ page }) => {
    for (const theme of ["light", "dark"] as const) {
      await setTheme(page, theme);
      await page.emulateMedia({ reducedMotion: "reduce" });
      await page.goto("/");
      expect(await contrastOf(page, ".geo-index-actions .button-light"), `${theme} button`).toBeGreaterThanOrEqual(4.5);
      const counter = await page.locator(".geo-index .photo-hud-bottom strong").evaluate((el) => getComputedStyle(el).color);
      expect(counter, `${theme} counter`).toBe("rgb(241, 245, 237)");
    }
  });
});

test.describe("interactive widgets", () => {
  // Regression: the wheel over the 3D scene called preventDefault and zoomed instead of scrolling.
  test("mouse wheel over the 3D hero scrolls the page", async ({ page, isMobile }) => {
    test.skip(isMobile, "no mouse wheel on touch devices");
    await page.goto("/");
    const scene = page.locator(".hero .geo-scene").first();
    // The canvas and the wheel listener are attached in the same effect, so a wheel sent
    // before the canvas exists hits no listener and the hint never shows (flaky on slow CPUs).
    await expect(scene.locator("canvas")).toHaveCount(1);
    const box = await scene.boundingBox();
    expect(box).not.toBeNull();
    await page.mouse.move(box!.x + box!.width / 2, box!.y + box!.height / 2);
    const before = await page.evaluate(() => window.scrollY);
    await page.mouse.wheel(0, 600);
    // The hint lives 1.4 s, so check it before waiting for the scroll to settle.
    await expect(page.locator(".geo-scene-zoom-hint").first()).toBeVisible();
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(before + 200);
  });

  test("3D view modes switch and report state", async ({ page }) => {
    await page.goto("/");
    const modes = page.locator(".hero .geo-scene-modes button");
    // The scene loads after the page, in the browser's idle time (components/geo-scan-scene-lazy.tsx).
    await expect(modes.first()).toBeVisible({ timeout: 20_000 });
    const count = await modes.count();
    expect(count).toBeGreaterThan(1);
    await modes.nth(0).click();
    await expect(modes.nth(0)).toHaveAttribute("aria-pressed", "true");
    await expect(page.locator(".hud-right strong")).toHaveText("HILLSHADE");
  });

  // Regression: the gallery promised "← / →" and swipe but supported neither.
  test("case gallery works with the keyboard", async ({ page }) => {
    await page.goto("/cases/topoplan");
    const counter = page.locator(".case-media-tools span").first();
    await expect(counter).toHaveText("01 / 03");
    await page.locator(".case-carousel").focus();
    await page.keyboard.press("ArrowRight");
    await expect(counter).toHaveText("02 / 03");
    await page.keyboard.press("ArrowLeft");
    await page.keyboard.press("ArrowLeft");
    await expect(counter).toHaveText("03 / 03");
    await page.keyboard.press("Home");
    await expect(counter).toHaveText("01 / 03");
  });

  test("service filters expose their pressed state", async ({ page }) => {
    await page.goto("/services");
    const all = page.getByRole("group", { name: "Фильтр по направлению" }).getByRole("button").first();
    await expect(all).toHaveAttribute("aria-pressed", "true");
    const second = page.getByRole("group", { name: "Фильтр по направлению" }).getByRole("button").nth(1);
    await second.click();
    await expect(second).toHaveAttribute("aria-pressed", "true");
    await expect(all).toHaveAttribute("aria-pressed", "false");
  });

  test("the below-the-fold 3D scene is created only when it comes into view", async ({ page }) => {
    await page.goto("/");
    await page.waitForLoadState("networkidle");
    await expect(page.locator(".geo-index-visual canvas")).toHaveCount(0);
    await page.locator(".geo-index").scrollIntoViewIfNeeded();
    await expect(page.locator(".geo-index-visual canvas")).toHaveCount(1);
  });

  test("geospatial index lists every dataset without clipping", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto("/");
    const list = page.locator(".geo-record-list");
    await list.scrollIntoViewIfNeeded();
    expect(await list.evaluate((el) => el.scrollHeight - el.clientHeight)).toBeLessThanOrEqual(1);
    await expect(page.locator(".geo-record")).toHaveCount(4);
  });
});

test.describe("readability", () => {
  test("no public text is smaller than 10px", async ({ page }) => {
    for (const path of ["/", "/services", "/calculator", "/cases", "/cases/topoplan", "/knowledge"]) {
      await page.emulateMedia({ reducedMotion: "reduce" });
      await page.goto(path);
      const tiny = await page.evaluate(() => [...document.querySelectorAll("main *")]
        .filter((el) => [...el.childNodes].some((node) => node.nodeType === 3 && node.textContent?.trim()))
        .filter((el) => el.getBoundingClientRect().width > 0 && parseFloat(getComputedStyle(el).fontSize) < 9.5)
        .map((el) => `${el.tagName.toLowerCase()}.${String(el.className).split(" ")[0]} ${getComputedStyle(el).fontSize}`)
        .slice(0, 5));
      expect(tiny, path).toEqual([]);
    }
  });
});

test.describe("footer and service page (debug list 21, 22)", () => {
  test("the footer logo leads home and every footer link opens a page", async ({ page, request }) => {
    await page.goto("/services");
    const footer = page.locator("footer.site-footer");
    await expect(footer.getByRole("link", { name: /МАЛАЯ\s*ГЕОДЕЗИЯ/ })).toHaveAttribute("href", "/");
    const hrefs = await footer.locator(".footer-links a").evaluateAll((links) => links.map((link) => link.getAttribute("href") ?? ""));
    expect(hrefs).toEqual(["/calculator", "/services", "/cases", "/knowledge", "/technologies", "/partners", "/contacts"]);
    for (const href of hrefs) expect((await request.get(href)).status(), href).toBe(200);
  });

  test("on a service page the list keeps its distance from the heading above it", async ({ page }) => {
    await page.goto("/services/topograficheskaya-semka");
    const gap = await page.locator(".detail-grid > section").first().evaluate((section) => {
      const heading = section.querySelector("h2")?.getBoundingClientRect();
      const list = section.querySelector(".check-list")?.getBoundingClientRect();
      return heading && list ? list.top - heading.bottom : -1;
    });
    expect(gap).toBeGreaterThanOrEqual(20);
  });
});

test.describe("site fonts and headings on phones (debug list 37, 22)", () => {
  test("Inter and JetBrains Mono come from the site itself, from no font service", async ({ page }) => {
    const fontRequests: string[] = [];
    page.on("request", (request) => {
      if (/\.woff2?(\?|$)|fonts\.(googleapis|gstatic)\.com/.test(request.url())) fontRequests.push(new URL(request.url()).pathname + new URL(request.url()).host);
    });
    await page.goto("/calculator");
    await page.evaluate(() => document.fonts.ready);
    expect(await page.evaluate(() => [document.fonts.check("16px Inter", "Геодезия ₸"), document.fonts.check('12px "JetBrains Mono"', "GEOSPATIAL")])).toEqual([true, true]);
    expect(fontRequests.length).toBeGreaterThan(0);
    for (const request of fontRequests) expect(request).toMatch(/^\/fonts\/[a-z-]+\.woff2localhost:\d+$/);
  });

  test("the longest word of a page heading fits the phone screen; a service's «Результат» card stays on it", async ({ page, isMobile }) => {
    test.skip(!isMobile, "phone widths");
    for (const path of ["/calculator", "/services/topograficheskaya-semka", "/knowledge", "/technologies"]) {
      await page.goto(path);
      await page.evaluate(() => document.fonts.ready);
      const fit = await page.locator("h1").first().evaluate((heading) => {
        const style = getComputedStyle(heading);
        const probe = document.createElement("span");
        probe.style.cssText = `font:${style.font};letter-spacing:${style.letterSpacing};white-space:nowrap;position:absolute;visibility:hidden`;
        document.body.append(probe);
        let widest = 0;
        for (const word of (heading.textContent ?? "").split(/\s+/)) {
          probe.textContent = word;
          widest = Math.max(widest, probe.getBoundingClientRect().width);
        }
        probe.remove();
        return widest <= heading.getBoundingClientRect().width + 1 && heading.getBoundingClientRect().right <= window.innerWidth;
      });
      expect(fit, path).toBe(true);
    }
    await page.goto("/services/topograficheskaya-semka");
    const card = await page.locator(".detail-stat").boundingBox();
    expect(card && card.x + card.width).toBeLessThanOrEqual(page.viewportSize()?.width ?? 0);
  });
});
