import { expect, test } from "@playwright/test";
import { E2E_ADMIN_PASSWORD } from "../../playwright.config";
import { assignUniqueClientIp, signIn } from "./helpers";

test.describe("studio authentication", () => {
  // Regression P0-1: /studio and /studio/login redirected to each other forever.
  test("anonymous users land on a working login form", async ({ page }) => {
    await page.goto("/studio");
    await expect(page).toHaveURL(/\/studio\/login$/);
    await expect(page.getByRole("heading", { name: "Studio" })).toBeVisible();
    await expect(page.getByLabel("Пароль")).toBeVisible();
  });

  test("rejects a wrong password", async ({ page }) => {
    await assignUniqueClientIp(page);
    await page.goto("/studio/login");
    await page.getByLabel("Пароль").fill("definitely-wrong");
    await page.getByRole("button", { name: "Войти" }).click();
    await expect(page.locator("#studio-login-error")).toContainText("Неверный пароль");
    await expect(page).toHaveURL(/\/studio\/login$/);
  });

  test("signs in, opens Studio and the CMS, then signs out", async ({ page }) => {
    await assignUniqueClientIp(page);
    await page.goto("/studio/login");
    await page.getByLabel("Пароль").fill(E2E_ADMIN_PASSWORD);
    await page.getByRole("button", { name: "Войти" }).click();
    await expect(page).toHaveURL(/\/studio$/);

    // Signed-in users visiting the login page go straight back to Studio.
    await page.goto("/studio/login");
    await expect(page).toHaveURL(/\/studio$/);

    const content = await page.goto("/studio/content");
    expect(content?.status()).toBe(200);
    await expect(page.getByRole("heading", { name: "Контент и публикации" })).toBeVisible();

    const logout = await page.request.post("/api/admin/auth/logout");
    expect(logout.ok()).toBeTruthy();
    await page.goto("/studio");
    await expect(page).toHaveURL(/\/studio\/login$/);
  });

  test("the «Выйти» button of Studio signs out and leads to the login (debug list 29)", async ({ page }) => {
    await signIn(page);
    await page.getByRole("button", { name: "Выйти" }).first().click();
    await expect(page).toHaveURL(/\/studio\/login$/, { timeout: 30_000 });
    // The session is gone: Studio asks for the password again.
    await page.goto("/studio");
    await expect(page).toHaveURL(/\/studio\/login$/);
  });

  test("with the password switched off (development) Studio says so instead of a «Выйти» that bounces back", async ({ page }) => {
    await signIn(page);
    await page.route("**/api/admin/session", (route) => route.fulfill({ json: { ok: true, authenticated: true, draftMode: false, authDisabled: true } }));
    await page.reload();
    await expect(page.getByRole("note", { name: /STUDIO_AUTH_DISABLED/ }).first()).toBeVisible();
    await expect(page.getByRole("button", { name: "Выйти" })).toHaveCount(0);
  });

  test("Studio inside its own preview does not start again, it offers the whole window (debug list 28)", async ({ page }) => {
    await signIn(page);
    const frame = page.locator("iframe[title='Malaya Studio preview']");
    await frame.evaluate((element) => {
      (element as HTMLIFrameElement).src = "/studio?studioPreview=1";
    });
    const inner = page.frameLocator("iframe[title='Malaya Studio preview']");
    await expect(inner.getByRole("link", { name: "Открыть Studio в отдельном окне" })).toHaveAttribute("href", "/studio");
    await expect(inner.locator("iframe")).toHaveCount(0); // no preview inside the preview
  });

  test("admin APIs require a session", async ({ request }) => {
    for (const path of ["/api/admin/content/service", "/api/admin/leads", "/api/admin/files", "/api/admin/audit"]) {
      expect((await request.get(path)).status(), path).toBe(401);
    }
  });

  test("login is rate limited", async ({ request }) => {
    // Fixed 60 s windows: don't start within 15 s of a minute boundary, or the counter
    // may reset mid-test (same flake we reproduced in the unit test). Server and runner share a clock.
    const secondsLeft = 60 - new Date().getSeconds();
    if (secondsLeft < 15) await new Promise((resolve) => setTimeout(resolve, (secondsLeft + 1) * 1000));
    // Unique per project/run so desktop and mobile runs don't share a bucket.
    const headers = { "x-forwarded-for": `203.0.113.${100 + Math.floor(Math.random() * 150)}` };
    const statuses: number[] = [];
    for (let i = 0; i < 7; i += 1) {
      statuses.push((await request.post("/api/admin/auth/login", { headers, data: { password: "nope" } })).status());
    }
    expect(statuses.slice(0, 5).every((status) => status === 401)).toBe(true);
    expect(statuses.at(-1)).toBe(429);
  });
});
