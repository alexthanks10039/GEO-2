import { expect, test } from "@playwright/test";

// Regression, debug list item 12: `overflow-x: hidden` on body silently broke `position: sticky`.
test("the header stays on screen while scrolling", async ({ page }) => {
  await page.addInitScript(() => window.localStorage.setItem("malaya-geodesia-theme", "light"));
  await page.goto("/");
  await page.evaluate(() => window.scrollTo({ top: 900, behavior: "instant" }));
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(500);
  const header = page.locator(".site-header");
  await expect.poll(async () => (await header.boundingBox())!.y).toBe(0);
});
