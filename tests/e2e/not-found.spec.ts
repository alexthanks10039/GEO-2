import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";

// Debug list item 43: the unique 404 page with the 3D model of Almaty.
const URL_404 = "/no-such-page";
const LINKS = [
  ["На главную", "/"],
  ["Услуги", "/services"],
  ["Рассчитать стоимость", "/calculator"],
] as const;

test("404 answers with its status, explains itself and offers working ways out", async ({ page, request }) => {
  expect((await page.goto(URL_404))?.status()).toBe(404);
  const main = page.locator(".not-found");
  await expect(main.getByRole("heading", { level: 1 })).toContainText("Кажется, вы потерялись");
  for (const [name, href] of LINKS) {
    await expect(main.getByRole("link", { name })).toHaveAttribute("href", href);
    expect((await request.get(href)).status(), href).toBe(200);
  }
});

for (const theme of ["light", "dark"] as const) {
  test(`404 has no serious accessibility violations (${theme})`, async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.addInitScript((value) => window.localStorage.setItem("malaya-geodesia-theme", value), theme);
    await page.goto(URL_404);
    await expect(page.locator("html")).toHaveAttribute("data-theme", theme);
    const results = await new AxeBuilder({ page }).include(".not-found").withTags(["wcag2a", "wcag2aa"]).analyze();
    expect(results.violations.filter((violation) => ["serious", "critical"].includes(violation.impact ?? ""))).toEqual([]);
  });
}

test("404 fits the screen, including the clipped model block", async ({ page }) => {
  await page.goto(URL_404);
  const viewport = page.viewportSize()!.width;
  // The page clips overflow, so a scroll check alone would not notice a model wider than the screen.
  const box = await page.locator(".not-found-stage").boundingBox();
  expect(box!.width).toBeGreaterThan(0);
  expect(Math.ceil(box!.x + box!.width)).toBeLessThanOrEqual(viewport);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(viewport);
});

test("404 text is visible at once with reduced motion", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto(URL_404);
  await expect(page.locator("#not-found-title")).toHaveCSS("opacity", "1");
  await expect(page.locator(".not-found-actions")).toHaveCSS("opacity", "1");
});
