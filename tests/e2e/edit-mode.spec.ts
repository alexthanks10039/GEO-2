import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";
import { signIn } from "./helpers";

test.describe("edit mode visibility", () => {
  // Regression: the DOM inspector ("DEV"/"EDIT") used to be shipped and shown to every visitor.
  test("visitors see no editor UI and make no editor requests", async ({ page }) => {
    const editorRequests: string[] = [];
    page.on("request", (request) => {
      if (/\/api\/admin\//.test(request.url())) editorRequests.push(request.url());
    });
    await page.goto("/services/topograficheskaya-semka");
    await page.waitForLoadState("networkidle");
    await expect(page.locator(".edit-bar")).toHaveCount(0);
    await expect(page.getByRole("button", { name: /Dev Mode|DEV/ })).toHaveCount(0);
    await expect(page.getByText("EDIT", { exact: true })).toHaveCount(0);
    expect(editorRequests).toEqual([]);
  });

  test("editors get the edit bar on public pages, but not inside Studio", async ({ page }) => {
    await signIn(page);
    await page.goto("/services/topograficheskaya-semka");
    const bar = page.getByRole("toolbar", { name: "Режим редактирования" });
    await expect(bar).toBeVisible();
    await expect(bar.getByRole("link", { name: /Черновик/ })).toHaveAttribute("href", /\/api\/admin\/draft\?enable=1/);
    // E2E runs without a database: the bar must say so instead of offering broken actions.
    await expect(bar).toContainText("База данных не подключена");

    await page.goto("/studio/content");
    await expect(page.locator(".edit-bar")).toHaveCount(0);
  });

  test("the draft switch toggles Next.js draft mode and comes back to the page", async ({ page }) => {
    await signIn(page);
    await page.goto("/cases/topoplan");
    await page.getByRole("toolbar", { name: "Режим редактирования" }).getByRole("link", { name: /Черновик/ }).click();
    await expect(page).toHaveURL(/\/cases\/topoplan$/);
    const cookies = await page.context().cookies();
    expect(cookies.some((cookie) => cookie.name === "__prerender_bypass")).toBe(true);
    await expect(page.getByRole("toolbar", { name: "Режим редактирования" }).getByRole("link", { name: /Сайт/ })).toHaveAttribute("href", /enable=0/);
  });

  test("logging out removes the bar and the draft cookie", async ({ page }) => {
    await signIn(page);
    await page.goto("/knowledge/rtk");
    await page.getByRole("button", { name: "Выйти из редактора" }).click();
    await page.waitForLoadState("networkidle");
    await expect(page.locator(".edit-bar")).toHaveCount(0);
    const names = (await page.context().cookies()).map((cookie) => cookie.name);
    expect(names).not.toContain("malaya_editor");
  });

  test("the edit bar has no serious accessibility violations", async ({ page }) => {
    await signIn(page);
    await page.goto("/services/topograficheskaya-semka");
    await expect(page.locator(".edit-bar")).toBeVisible();
    const results = await new AxeBuilder({ page }).include(".edit-bar").withTags(["wcag2a", "wcag2aa"]).analyze();
    expect(results.violations.filter((violation) => ["serious", "critical"].includes(violation.impact ?? ""))).toEqual([]);
  });

  test("editor APIs refuse anonymous callers", async ({ request }) => {
    expect((await request.get("/api/admin/edit-context?path=/")).status()).toBe(401);
    expect((await request.get("/api/admin/telegram")).status()).toBe(401);
    // CAL-1: calculator prices are editable only with a Studio session.
    expect((await request.get("/api/admin/calculator")).status()).toBe(401);
    expect((await request.put("/api/admin/calculator", { data: { config: {}, expectedVersion: 0 } })).status()).toBe(401);
    expect((await request.post("/api/admin/calculator", { data: { action: "publish", expectedVersion: 0 } })).status()).toBe(401);
    expect((await request.get("/api/admin/draft?enable=1&redirect=/", { maxRedirects: 0 })).status()).toBe(401);
    expect(await (await request.get("/api/admin/session")).json()).toMatchObject({ authenticated: false });
  });
});

test.describe("studio tools", () => {
  test("Puck editor opens full-screen in Russian and explains the missing database", async ({ page, isMobile }) => {
    test.skip(isMobile, "the page builder is a desktop tool");
    await signIn(page);
    await page.goto("/studio?engine=puck");
    await expect(page.getByText("Только в браузере")).toBeVisible({ timeout: 20_000 });
    await expect(page.getByRole("note")).toContainText("База данных не подключена");
    await expect(page.getByText("Опубликовать", { exact: true }).first()).toBeVisible();
    await expect(page.locator(".site-header")).toBeHidden();
  });

  test("Telegram page shows the integration state", async ({ page }) => {
    await signIn(page);
    await page.goto("/studio/telegram");
    await expect(page.getByRole("heading", { name: "Заявки и бот" })).toBeVisible();
    await expect(page.getByText("Не настроен: задайте TG_KEY и OWNER_ID")).toBeVisible();
    await expect(page.getByRole("button", { name: /Подключить webhook/ })).toBeDisabled();
  });
});

test.describe("edit bar and the local style inspector (debug list 25)", () => {
  test("the first «Стили» opens the inspector, and with it open the bar still folds", async ({ page, isMobile }) => {
    test.skip(isMobile, "the inspector is a desktop tool");
    await signIn(page);
    await page.goto("/");
    const bar = page.getByRole("toolbar", { name: "Режим редактирования" });
    await bar.getByRole("button", { name: /Стили|инспектор/i }).first().click();
    await expect(page.locator(".studio-dev-panel")).toBeVisible();
    // The inspector selects what is clicked on the page — but not the editor's own bar.
    await bar.getByRole("button", { name: "Свернуть панель" }).click();
    await expect(page.getByRole("button", { name: "Развернуть панель редактора" })).toBeVisible();
    await expect(page.locator(".studio-dev-panel")).not.toContainText("button button");
  });
});
