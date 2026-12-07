import { expect, test, type ConsoleMessage, type Page } from "@playwright/test";

const PUBLIC_ROUTES = [
  "/",
  "/services",
  "/services/topograficheskaya-semka",
  "/calculator",
  "/cases",
  "/cases/topoplan",
  "/knowledge",
  "/knowledge/rtk",
  "/technologies",
  "/partners",
  "/contacts",
];

// Third-party noise we do not control (elevation tiles may be blocked/offline in CI;
// the hero then falls back to the procedural terrain by design).
const IGNORED_CONSOLE = [/elevation-tiles-prod/, /s3\.amazonaws\.com/, /images\.unsplash\.com/];

function collectErrors(page: Page) {
  const errors: string[] = [];
  page.on("console", (message: ConsoleMessage) => {
    if (message.type() !== "error") return;
    const text = message.text() + " " + (message.location().url ?? "");
    if (!IGNORED_CONSOLE.some((pattern) => pattern.test(text))) errors.push(text);
  });
  page.on("pageerror", (error) => errors.push("pageerror: " + error.message));
  return errors;
}

for (const route of PUBLIC_ROUTES) {
  test(`renders ${route} without errors`, async ({ page }) => {
    const errors = collectErrors(page);
    const response = await page.goto(route);
    expect(response?.status(), `HTTP status for ${route}`).toBe(200);
    await expect(page.locator("h1").first()).toBeVisible();
    await page.waitForLoadState("networkidle").catch(() => undefined);
    expect(errors, `console errors on ${route}`).toEqual([]);
  });

  test(`has no horizontal overflow on ${route}`, async ({ page }) => {
    await page.goto(route);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(overflow, `page wider than viewport on ${route}`).toBeLessThanOrEqual(1);
  });
}

test("unknown pages return 404", async ({ page }) => {
  expect((await page.goto("/services/does-not-exist"))?.status()).toBe(404);
  expect((await page.goto("/no-such-page"))?.status()).toBe(404);
});

test("time-cube is hidden from search engines and navigation (TC-1)", async ({ page }) => {
  await page.goto("/time-cube");
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute("content", /noindex/);
  await page.goto("/");
  await expect(page.locator('a[href="/time-cube"]')).toHaveCount(0);
});

test("sends baseline security headers", async ({ request }) => {
  const response = await request.get("/");
  const headers = response.headers();
  expect(headers["x-content-type-options"]).toBe("nosniff");
  expect(headers["x-frame-options"]).toBe("SAMEORIGIN");
  expect(headers["referrer-policy"]).toBe("strict-origin-when-cross-origin");
  expect(headers["x-powered-by"]).toBeUndefined();
});

test("theme toggle switches and persists across reloads", async ({ page }) => {
  await page.goto("/");
  const html = page.locator("html");
  const initial = await html.getAttribute("data-theme");
  await page.getByRole("button", { name: /тему/i }).first().click();
  const toggled = initial === "dark" ? "light" : "dark";
  await expect(html).toHaveAttribute("data-theme", toggled);
  await page.reload();
  await expect(html).toHaveAttribute("data-theme", toggled);
});

test("primary navigation reaches every section", async ({ page, isMobile }) => {
  await page.goto("/");
  for (const [label, path] of [["Услуги", "/services"], ["Кейсы", "/cases"], ["Справочник", "/knowledge"], ["Калькулятор", "/calculator"]] as const) {
    if (isMobile) {
      await page.getByRole("button", { name: "Открыть меню" }).click();
      await page.getByRole("navigation", { name: "Мобильная навигация" }).getByRole("link", { name: new RegExp(label) }).click();
    } else {
      await page.getByRole("navigation", { name: "Основная навигация" }).getByRole("link", { name: label, exact: true }).click();
    }
    await expect(page).toHaveURL(new RegExp(path + "$"));
  }
});

test("mobile menu closes with Escape and unlocks scrolling", async ({ page, isMobile }) => {
  test.skip(!isMobile, "mobile-only control");
  await page.goto("/");
  await page.getByRole("button", { name: "Открыть меню" }).click();
  await expect(page.getByRole("button", { name: "Закрыть меню" }).first()).toBeVisible();
  expect(await page.evaluate(() => document.body.style.overflow)).toBe("hidden");
  await page.keyboard.press("Escape");
  await expect(page.getByRole("button", { name: "Открыть меню" })).toBeVisible();
  expect(await page.evaluate(() => document.body.style.overflow)).toBe("");
});

// Regression: the menu made main/footer inert and locked scrolling; widening the window hid the
// menu and its toggle by CSS but left the page inert with no way to close it.
test("mobile menu releases the page when the window widens or the page changes", async ({ page, isMobile }) => {
  test.skip(!isMobile, "mobile-only control");
  await page.goto("/");
  await page.getByRole("button", { name: "Открыть меню" }).click();
  await expect(page.locator("main")).toHaveAttribute("inert", "");
  await page.setViewportSize({ width: 1024, height: 800 });
  await expect(page.locator("main")).not.toHaveAttribute("inert", "");
  expect(await page.evaluate(() => document.body.style.overflow)).toBe("");

  // Back is a client-side navigation that never runs a menu link's onClick.
  await page.setViewportSize({ width: 390, height: 800 });
  await page.getByRole("button", { name: "Открыть меню" }).click();
  await page.locator(".mobile-nav").getByRole("link", { name: /Услуги/ }).click();
  await expect(page).toHaveURL(/\/services$/);
  await page.getByRole("button", { name: "Открыть меню" }).click();
  await expect(page.locator("main")).toHaveAttribute("inert", "");
  await page.goBack();
  await expect(page).toHaveURL(/\/$/);
  await expect(page.locator("main")).not.toHaveAttribute("inert", "");
  expect(await page.evaluate(() => document.body.style.overflow)).toBe("");
});

test("public case pages show no editing controls", async ({ page }) => {
  await page.goto("/cases/topoplan");
  await expect(page.getByRole("button", { name: /Добавить/ })).toHaveCount(0);
  await expect(page.getByRole("link", { name: /Обсудить состав выдачи/ })).toHaveAttribute("href", "/calculator");
});

test("knowledge search filters results", async ({ page }) => {
  await page.goto("/knowledge");
  const cards = page.locator(".knowledge-card");
  const total = await cards.count();
  expect(total).toBeGreaterThan(1);
  await page.getByPlaceholder(/RTK/).fill("LiDAR");
  await expect(cards.first()).toContainText(/LiDAR/i);
  expect(await cards.count()).toBeLessThan(total);
  await page.getByPlaceholder(/RTK/).fill("zzzz-nothing");
  await expect(page.getByText("Ничего не найдено.")).toBeVisible();
});

test("health endpoint reports seed mode without leaking internals", async ({ request }) => {
  const response = await request.get("/api/health");
  expect(response.status()).toBe(200);
  const body = await response.json();
  expect(body.ok).toBe(true);
  expect(body.checks.databaseConfigured).toBe(false);
  expect(JSON.stringify(body)).not.toMatch(/password|postgres:\/\//i);
});
